#!/usr/bin/env python3
"""
PHAGOO asset builder (headless Blender / bpy 5.3).

Builds every 3D game asset procedurally, paints it with a procedural
"gouache" recipe (flat colour blocks, brush strokes, painted light / shadow,
painted AO), bakes that to a base-colour texture with Cycles and exports one
.glb per asset into public/models/.

Usage (see README.md):
    python tools/blender/build_assets.py                # build + preview all
    python tools/blender/build_assets.py rbc crab       # build + preview some
    python tools/blender/build_assets.py --no-preview rbc
    python tools/blender/build_assets.py --preview-only crab
    python tools/blender/build_assets.py --list
or  blender -b -P tools/blender/build_assets.py -- rbc crab

Coordinate notes: modelling happens in Blender space (Z up, characters face -Y).
The glTF exporter converts to +Y up, so Blender -Y becomes glTF +Z (toward the
game camera).  All objects keep identity rotation/scale; their location is the
requested origin/pivot.
"""
import sys
import os
import math
import random
import time
import tempfile
import shutil

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion, noise
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(REPO, 'public', 'models')
PREV_DIR = os.path.join(HERE, 'previews')
TMP = tempfile.mkdtemp(prefix='phagoo_bake_')

FRONT = Vector((0.0, -1.0, 0.0))   # Blender -Y == glTF +Z (camera side)
UP = Vector((0.0, 0.0, 1.0))
TAU = math.tau

HERO = 512
SMALL = 256


def log(*a):
    print('[phagoo]', *a, flush=True)


# ---------------------------------------------------------------------------
# scene / object utilities
# ---------------------------------------------------------------------------

def reset_scene():
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials,
                 bpy.data.images, bpy.data.metaballs, bpy.data.curves,
                 bpy.data.node_groups, bpy.data.lights, bpy.data.cameras,
                 bpy.data.worlds, bpy.data.textures):
        for d in list(coll):
            coll.remove(d)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    w = bpy.data.worlds.new('World')
    w.color = (0.05, 0.05, 0.05)
    sc.world = w
    sc.unit_settings.scale_length = 1.0
    bpy.context.view_layer.update()


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def deselect_all():
    for o in bpy.context.scene.objects:
        if o is not None:
            o.select_set(False)


def select(objs, active=None):
    deselect_all()
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def mesh_obj(name, verts, faces, smooth=True, uvs=None):
    """uvs: optional per-face list of per-corner (u, v); picked up automatically from the last sweep()."""
    if uvs is None and SWEEP_INFO.get('faces_ref') is faces:
        uvs = SWEEP_INFO['uv']
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if uvs is not None and len(uvs) == len(me.polygons):
        lay = me.uv_layers.new(name='UVMap')
        flat = [c for face in uvs for uv in face for c in uv]
        lay.data.foreach_set('uv', flat)
        att = me.attributes.new('uvdone', 'INT', 'FACE')
        att.data.foreach_set('value', [1] * len(me.polygons))
    me.validate(clean_customdata=False)
    me.update()
    ob = link(bpy.data.objects.new(name, me))
    set_smooth(ob, smooth)
    return ob


def bm_obj(name, bm, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = link(bpy.data.objects.new(name, me))
    set_smooth(ob, smooth)
    return ob


def set_smooth(ob, smooth=True, sharp_angle=None):
    me = ob.data
    if smooth:
        me.shade_smooth()
    else:
        me.shade_flat()
    if sharp_angle is not None:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(sharp_angle))


def get_co(ob):
    n = len(ob.data.vertices)
    a = np.empty(n * 3, np.float32)
    ob.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3).astype(np.float64)


def set_co(ob, a):
    ob.data.vertices.foreach_set('co', np.asarray(a, np.float32).ravel())
    ob.data.update()


def get_vn(ob):
    me = ob.data
    n = len(me.vertices)
    a = np.empty(n * 3, np.float32)
    me.vertex_normals.foreach_get('vector', a)
    return a.reshape(-1, 3).astype(np.float64)


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def add_mod(ob, kind, **kw):
    m = ob.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def decimate_to(ob, target):
    t = tri_count(ob)
    if t > target:
        add_mod(ob, 'DECIMATE', ratio=max(0.01, target / t), use_collapse_triangulate=True)
        apply_modifiers(ob)
    return ob


def triangulate(ob):
    add_mod(ob, 'TRIANGULATE', quad_method='BEAUTY', ngon_method='BEAUTY')
    apply_modifiers(ob)


def join(objs, name=None):
    objs = [o for o in objs if o is not None]
    if len(objs) == 1:
        if name:
            objs[0].name = name
        return objs[0]
    select(objs, objs[0])
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    if name:
        ob.name = name
    return ob


def set_origin(ob, point):
    """Move object origin to world point without moving geometry."""
    point = Vector(point)
    delta = point - ob.location
    ob.data.transform(Matrix.Translation(-delta))
    ob.location = point
    ob.data.update()


def transform_obj(ob, mat):
    ob.data.transform(mat)
    ob.data.update()


def remove_obj(ob):
    me = ob.data
    bpy.data.objects.remove(ob)
    if me is not None and getattr(me, 'users', 1) == 0:
        if isinstance(me, bpy.types.Mesh):
            bpy.data.meshes.remove(me)


def set_mask(ob, rgb=(0, 0, 0), name='mask', per_vertex=None):
    """Per-vertex float colour attribute used to drive the bake recipes."""
    me = ob.data
    attr = me.color_attributes.get(name) or me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    n = len(me.vertices)
    if per_vertex is None:
        arr = np.tile(np.array(list(rgb) + [1.0], np.float32), n)
    else:
        pv = np.asarray(per_vertex, np.float32).reshape(n, -1)
        arr = np.ones((n, 4), np.float32)
        arr[:, :pv.shape[1]] = pv
        arr = arr.ravel()
    attr.data.foreach_set('color', arr)
    return attr


def get_mask(ob, name='mask'):
    me = ob.data
    attr = me.color_attributes.get(name)
    n = len(me.vertices)
    if attr is None:
        return np.zeros((n, 4))
    a = np.empty(n * 4, np.float32)
    attr.data.foreach_get('color', a)
    return a.reshape(n, 4).astype(np.float64)


# ---------------------------------------------------------------------------
# geometry builders
# ---------------------------------------------------------------------------

def nz(v, basis='PERLIN_NEW'):
    return noise.noise(Vector(v), noise_basis=basis)


def fbm(v, octaves=3, lac=2.0, gain=0.5, basis='PERLIN_NEW'):
    v = Vector(v)
    s, a, f, norm = 0.0, 1.0, 1.0, 0.0
    for _ in range(octaves):
        s += a * noise.noise(v * f, noise_basis=basis)
        norm += a
        a *= gain
        f *= lac
    return s / norm


def ridged(v, octaves=3):
    v = Vector(v)
    s, a, f, norm = 0.0, 1.0, 1.0, 0.0
    for _ in range(octaves):
        s += a * (1.0 - abs(noise.noise(v * f, noise_basis='PERLIN_NEW')))
        norm += a
        a *= 0.5
        f *= 2.0
    return s / norm


def displace(ob, fn):
    """fn(co: Vector, n: Vector) -> float offset along vertex normal."""
    co = get_co(ob)
    vn = get_vn(ob)
    out = co.copy()
    for i in range(len(co)):
        c = Vector(co[i])
        n = Vector(vn[i])
        out[i] = co[i] + vn[i] * fn(c, n)
    set_co(ob, out)


def warp(ob, fn):
    """fn(co: Vector) -> Vector new position."""
    co = get_co(ob)
    out = np.array([tuple(fn(Vector(c))) for c in co])
    set_co(ob, out)


def ico(name, radius=1.0, subdiv=3, smooth=True):
    """Icosphere; bmesh subdivisions=1 is the bare icosahedron (20 faces): 3->320, 4->1280, 5->5120 tris."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    return bm_obj(name, bm, smooth)


def uvsphere(name, radius=1.0, seg=24, rings=12, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=radius)
    return bm_obj(name, bm, smooth)


def frames_along(pts):
    """Parallel-transport frames along a polyline. Returns tangents, normals, binormals."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    T = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-9:
            t = T[-1].copy() if T else Vector((1, 0, 0))
        T.append(t.normalized())
    ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = [T[0].cross(ref).cross(T[0]).normalized()]
    for i in range(1, n):
        a, b = T[i - 1], T[i]
        ax = a.cross(b)
        if ax.length < 1e-9:
            N.append(N[-1].copy())
        else:
            ang = a.angle(b)
            N.append((Quaternion(ax.normalized(), ang) @ N[-1]).normalized())
    B = [T[i].cross(N[i]).normalized() for i in range(n)]
    return T, N, B


SWEEP_INFO = {}


def sweep(pts, radii, sides=8, cap_start=False, cap_end=True, round_cap=0.9,
          rot=0.0, profile=None, ring_fn=None, start_dir=None, aspect=(1.0, 1.0), twist=None):
    """Tube along polyline. Returns (verts, faces, ring_index_per_vert, u_per_vert).
    profile(j, theta) -> radial multiplier; ring_fn(i, theta, r) -> extra offset vector."""
    pts = [Vector(p) for p in pts]
    T, N, B = frames_along(pts)
    if start_dir is not None:
        # rotate frames so N[0] aligns with start_dir projected
        sd = Vector(start_dir)
        sd = (sd - T[0] * sd.dot(T[0]))
        if sd.length > 1e-6:
            sd.normalize()
            ang = math.atan2(sd.dot(B[0]), sd.dot(N[0]))
            rot += ang
    verts, faces, ringid, us = [], [], [], []
    thetas = []
    n = len(pts)
    ax, ay = aspect
    for i in range(n):
        r = radii[i] if hasattr(radii, '__len__') else radii
        tw = twist(i) if twist else 0.0
        Ni = N[i] * math.cos(tw) + B[i] * math.sin(tw)
        Bi = B[i] * math.cos(tw) - N[i] * math.sin(tw)
        N[i], B[i] = Ni, Bi
        for j in range(sides):
            th = rot + TAU * j / sides
            thetas.append(TAU * j / sides)
            m = profile(i, th) if profile else 1.0
            off = (N[i] * math.cos(th) * ax + B[i] * math.sin(th) * ay) * r * m
            p = pts[i] + off
            if ring_fn:
                p = p + ring_fn(i, th, r)
            verts.append(p)
            ringid.append(i)
            us.append(i / (n - 1))
    # arc length + circumference for world-scaled UVs (one seam per tube)
    sl = [0.0]
    for i in range(1, n):
        sl.append(sl[-1] + (pts[i] - pts[i - 1]).length)
    rmean = sum((radii[i] if hasattr(radii, '__len__') else radii) for i in range(n)) / n
    circ = TAU * rmean * (ax + ay) / 2
    uvs = []
    # long tubes are cut into several UV islands so packing stays efficient
    chunk = max(circ * 2.5, 1e-6)
    for i in range(n - 1):
        k = int(sl[i] / chunk)
        v0, v1 = sl[i] - k * chunk, sl[i + 1] - k * chunk
        uo = k * circ * 1.5
        for j in range(sides):
            a = i * sides + j
            b = i * sides + (j + 1) % sides
            c = (i + 1) * sides + (j + 1) % sides
            d = (i + 1) * sides + j
            faces.append((a, b, c, d))
            u0, u1 = uo + circ * j / sides, uo + circ * (j + 1) / sides
            uvs.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))

    def cap(i_ring, direction, sign):
        r = radii[i_ring] if hasattr(radii, '__len__') else radii
        base = i_ring * sides
        if round_cap and round_cap > 0:
            # one intermediate ring + apex
            c0 = pts[i_ring]
            mid_idx = len(verts)
            for j in range(sides):
                th = rot + TAU * j / sides
                off = (N[i_ring] * math.cos(th) * ax + B[i_ring] * math.sin(th) * ay) * r * 0.72
                verts.append(c0 + off + direction * r * 0.62 * round_cap)
                ringid.append(i_ring)
                us.append(us[base])
                thetas.append(TAU * j / sides)
            apex = len(verts)
            verts.append(c0 + direction * r * round_cap)
            ringid.append(i_ring)
            us.append(us[base])
            thetas.append(0.0)
            kk = int(sl[max(i_ring - 1, 0)] / chunk)
            uo = kk * circ * 1.5
            v0 = sl[i_ring] - kk * chunk
            v1 = v0 + sign * r * 0.62 * round_cap
            v2 = v0 + sign * r * round_cap
            for j in range(sides):
                a = base + j
                b = base + (j + 1) % sides
                c = mid_idx + (j + 1) % sides
                d = mid_idx + j
                u0, u1 = uo + circ * j / sides, uo + circ * (j + 1) / sides
                q = ((u0, v0), (u1, v0), ((u1 - uo) * 0.86 + 0.07 * circ + uo, v1), ((u0 - uo) * 0.86 + 0.07 * circ + uo, v1))
                if sign > 0:
                    faces.append((a, b, c, d))
                    uvs.append(q)
                else:
                    faces.append((d, c, b, a))
                    uvs.append(tuple(reversed(q)))
                f2 = (mid_idx + j, mid_idx + (j + 1) % sides, apex)
                q2 = (q[3], q[2], (uo + circ * (j + 0.5) / sides * 0.6 + 0.2 * circ, v2))
                if sign > 0:
                    faces.append(f2)
                    uvs.append(q2)
                else:
                    faces.append(tuple(reversed(f2)))
                    uvs.append(tuple(reversed(q2)))
        else:
            ring = [base + j for j in range(sides)]
            q = tuple((circ / 2 + r * math.cos(TAU * j / sides), sl[i_ring] + sign * r * (1 + math.sin(TAU * j / sides)))
                      for j in range(sides))
            if sign > 0:
                faces.append(tuple(ring))
                uvs.append(q)
            else:
                faces.append(tuple(reversed(ring)))
                uvs.append(tuple(reversed(q)))

    if cap_end:
        cap(n - 1, T[-1], 1)
    if cap_start:
        cap(0, -T[0], -1)
    SWEEP_INFO['theta'] = thetas
    SWEEP_INFO['frames'] = (T, N, B)
    SWEEP_INFO['uv'] = uvs
    SWEEP_INFO['faces_ref'] = faces
    return verts, faces, ringid, us


def tube_obj(name, pts, radii, sides=8, **kw):
    v, f, _, _ = sweep(pts, radii, sides, **kw)
    return mesh_obj(name, v, f)


def lathe(profile, seg=32, axis='Z', close_top=True, close_bottom=True, phase=0.0, rfn=None):
    """Surface of revolution. profile: list of (r, h) from bottom to top.
    rfn(theta, idx, r, h) -> (r, h) for per-angle modulation."""
    verts, faces = [], []
    np_ = len(profile)
    for k in range(seg):
        th = phase + TAU * k / seg
        for i, (r, h) in enumerate(profile):
            if rfn:
                r, h = rfn(th, i, r, h)
            x, y = r * math.cos(th), r * math.sin(th)
            if axis == 'Z':
                verts.append((x, y, h))
            elif axis == 'Y':
                verts.append((x, h, y))
            else:
                verts.append((h, x, y))
    for k in range(seg):
        k2 = (k + 1) % seg
        for i in range(np_ - 1):
            a = k * np_ + i
            b = k2 * np_ + i
            c = k2 * np_ + i + 1
            d = k * np_ + i + 1
            faces.append((a, b, c, d))
    # poles: if r==0 at ends, collapse handled by merge later
    if close_bottom and profile[0][0] > 1e-6:
        faces.append(tuple(reversed([k * np_ for k in range(seg)])))
    if close_top and profile[-1][0] > 1e-6:
        faces.append(tuple([k * np_ + np_ - 1 for k in range(seg)]))
    if axis == 'Y':
        faces = [tuple(reversed(f)) for f in faces]
    return verts, faces


def lathe_obj(name, profile, seg=32, axis='Z', smooth=True, **kw):
    v, f = lathe(profile, seg, axis, **kw)
    ob = mesh_obj(name, v, f, smooth)
    merge_doubles(ob, 1e-5)
    return ob


def merge_doubles(ob, dist=1e-5):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def recalc_normals(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


_mb_counter = [0]


def metaball_obj(name, elems, resolution=0.05, threshold=0.6, target_tris=None):
    """elems: list of dicts {co, r, type='BALL', size=(x,y,z), rot=Quaternion, stiff=2, neg=False}"""
    _mb_counter[0] += 1
    mb = bpy.data.metaballs.new('MB%03d' % _mb_counter[0])
    mb.resolution = resolution
    mb.render_resolution = resolution
    mb.threshold = threshold
    mbo = link(bpy.data.objects.new('MBX%03d' % _mb_counter[0], mb))
    for e in elems:
        el = mb.elements.new()
        el.type = e.get('type', 'BALL')
        el.co = Vector(e['co'])
        el.radius = e['r']
        el.stiffness = e.get('stiff', 2.0)
        el.use_negative = e.get('neg', False)
        if 'size' in e:
            el.size_x, el.size_y, el.size_z = e['size']
        if 'rot' in e:
            el.rotation = e['rot']
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(mbo.evaluated_get(dg))
    me.name = name
    bpy.data.objects.remove(mbo)
    bpy.data.metaballs.remove(mb)
    ob = link(bpy.data.objects.new(name, me))
    merge_doubles(ob, resolution * 0.05)
    set_smooth(ob, True)
    if target_tris:
        decimate_to(ob, target_tris)
    return ob


def ellipsoid(name, center, radii, rot=None, seg=20, rings=10):
    ob = uvsphere(name, 1.0, seg, rings)
    m = Matrix.Diagonal(Vector(radii)).to_4x4()
    if rot is not None:
        q = rot if isinstance(rot, Quaternion) else Quaternion(rot)
        m = q.to_matrix().to_4x4() @ m
    ob.data.transform(Matrix.Translation(Vector(center)) @ m)
    return ob


def capsule(name, a, b, r, r2=None, sides=14, n=6):
    a, b = Vector(a), Vector(b)
    r2 = r if r2 is None else r2
    pts = [a.lerp(b, i / (n - 1)) for i in range(n)]
    rad = [r + (r2 - r) * i / (n - 1) for i in range(n)]
    v, f, _, _ = sweep(pts, rad, sides, cap_start=True, cap_end=True, round_cap=1.0)
    return mesh_obj(name, v, f)


def union_remesh(name, objs, voxel=0.02, smooth_iter=6, smooth=0.6, target=None, adapt=0.0):
    """Boolean-like union of overlapping closed pieces via voxel remesh + laplacian smoothing."""
    ob = join(objs, name)
    add_mod(ob, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=adapt, use_smooth_shade=True)
    if smooth_iter:
        add_mod(ob, 'LAPLACIANSMOOTH', iterations=smooth_iter, lambda_factor=smooth,
                use_volume_preserve=True, use_normalized=True)
    apply_modifiers(ob)
    if target:
        decimate_to(ob, target)
    set_smooth(ob)
    ob.name = name
    return ob


def rot_between(a, b):
    return Vector(a).rotation_difference(Vector(b))


def look_quat(direction, up=UP):
    """Quaternion rotating +X onto direction."""
    return Vector((1, 0, 0)).rotation_difference(Vector(direction).normalized())


def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def front_weight(p, inner=28.0, outer=48.0, center=(0, 0, 0)):
    """1 inside the face cone around FRONT, 0 outside."""
    d = (Vector(p) - Vector(center))
    if d.length < 1e-9:
        return 0.0
    ang = math.degrees(d.normalized().angle(FRONT))
    return 1.0 - smoothstep(inner, outer, ang)


def fib_sphere(n, jitter=0.0, rng=None):
    pts = []
    ga = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        r = math.sqrt(max(0, 1 - z * z))
        th = ga * i
        p = Vector((r * math.cos(th), r * math.sin(th), z))
        if jitter and rng:
            p = (p + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter).normalized()
        pts.append(p)
    return pts


def any_perp(v):
    v = Vector(v).normalized()
    a = Vector((0, 0, 1)) if abs(v.z) < 0.9 else Vector((1, 0, 0))
    return v.cross(a).normalized()


def bvh_of(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.transform(ob.matrix_world)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def surface_point(bvh, center, direction, far=50.0):
    """Ray from outside toward center along -direction; returns (loc, normal)."""
    d = Vector(direction).normalized()
    origin = Vector(center) + d * far
    hit = bvh.ray_cast(origin, -d, far * 2)
    if hit[0] is None:
        return Vector(center), d
    return hit[0], hit[1]


# ---------------------------------------------------------------------------
# shader node builder
# ---------------------------------------------------------------------------

class NB:
    """Tiny helper for building Cycles node graphs inside a node tree."""

    def __init__(self, nt):
        self.nt = nt

    def node(self, kind, **kw):
        n = self.nt.nodes.new(kind)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def set(self, sock, val):
        if isinstance(val, bpy.types.NodeSocket):
            self.link(val, sock)
        elif val is not None:
            try:
                sock.default_value = val
            except (TypeError, ValueError):
                if hasattr(val, '__len__') and len(val) == 3:
                    sock.default_value = tuple(val) + (1.0,)
                else:
                    raise

    # --- scalar math
    def math(self, op, a, b=None, clamp=False):
        n = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.set(n.inputs[0], a)
        if b is not None:
            self.set(n.inputs[1], b)
        return n.outputs[0]

    def add(self, a, b): return self.math('ADD', a, b)
    def sub(self, a, b): return self.math('SUBTRACT', a, b)
    def mul(self, a, b): return self.math('MULTIPLY', a, b)
    def div(self, a, b): return self.math('DIVIDE', a, b)
    def pow(self, a, b): return self.math('POWER', a, b)
    def mn(self, a, b): return self.math('MINIMUM', a, b)
    def mx(self, a, b): return self.math('MAXIMUM', a, b)
    def absf(self, a): return self.math('ABSOLUTE', a)
    def sin(self, a): return self.math('SINE', a)
    def clamp01(self, a): return self.math('ADD', a, 0.0, clamp=True)
    def inv(self, a): return self.math('SUBTRACT', 1.0, a)

    def madd(self, a, b, c):
        n = self.node('ShaderNodeMath', operation='MULTIPLY_ADD')
        self.set(n.inputs[0], a)
        self.set(n.inputs[1], b)
        self.set(n.inputs[2], c)
        return n.outputs[0]

    def lerp(self, a, b, t):
        # a + (b-a)*t
        return self.add(a, self.mul(self.sub(b, a), t))

    def mrange(self, x, fmin, fmax, tmin=0.0, tmax=1.0, interp='LINEAR', clamp=True):
        n = self.node('ShaderNodeMapRange', interpolation_type=interp, clamp=clamp)
        self.set(n.inputs['Value'], x)
        self.set(n.inputs['From Min'], fmin)
        self.set(n.inputs['From Max'], fmax)
        self.set(n.inputs['To Min'], tmin)
        self.set(n.inputs['To Max'], tmax)
        return n.outputs['Result']

    def sstep(self, e0, e1, x):
        return self.mrange(x, e0, e1, 0.0, 1.0, 'SMOOTHSTEP')

    # --- vectors
    def vmath(self, op, a, b=None, scale=None):
        n = self.node('ShaderNodeVectorMath', operation=op)
        self.set(n.inputs[0], a)
        if b is not None:
            self.set(n.inputs[1], b)
        if scale is not None:
            self.set(n.inputs['Scale'], scale)
        out = n.outputs['Value'] if op in ('DOT_PRODUCT', 'LENGTH', 'DISTANCE') else n.outputs['Vector']
        return out

    def vadd(self, a, b): return self.vmath('ADD', a, b)
    def vsub(self, a, b): return self.vmath('SUBTRACT', a, b)
    def vmul(self, a, b): return self.vmath('MULTIPLY', a, b)
    def vscale(self, a, s): return self.vmath('SCALE', a, scale=s)
    def vnorm(self, a): return self.vmath('NORMALIZE', a)
    def vlen(self, a): return self.vmath('LENGTH', a)
    def dot(self, a, b): return self.vmath('DOT_PRODUCT', a, b)

    def sep(self, v):
        n = self.node('ShaderNodeSeparateXYZ')
        self.set(n.inputs[0], v)
        return n.outputs['X'], n.outputs['Y'], n.outputs['Z']

    def comb(self, x, y, z):
        n = self.node('ShaderNodeCombineXYZ')
        self.set(n.inputs[0], x)
        self.set(n.inputs[1], y)
        self.set(n.inputs[2], z)
        return n.outputs[0]

    def warp(self, P, amount, scale=2.0, detail=2.0):
        """Domain-warp a coordinate with noise."""
        c = self.noise(P, scale, detail).outputs['Color']
        c = self.vsub(c, (0.5, 0.5, 0.5))
        return self.vadd(P, self.vscale(c, amount))

    # --- textures
    def noise(self, P, scale=5.0, detail=2.0, rough=0.5, distortion=0.0, lac=2.0, ntype='FBM'):
        n = self.node('ShaderNodeTexNoise')
        n.noise_type = ntype
        self.set(n.inputs['Vector'], P)
        self.set(n.inputs['Scale'], scale)
        self.set(n.inputs['Detail'], detail)
        self.set(n.inputs['Roughness'], rough)
        self.set(n.inputs['Distortion'], distortion)
        self.set(n.inputs['Lacunarity'], lac)
        return n

    def nfac(self, P, scale=5.0, detail=2.0, rough=0.5, distortion=0.0, **kw):
        return self.noise(P, scale, detail, rough, distortion, **kw).outputs['Factor']

    def voronoi(self, P, scale=5.0, feature='F1', rand=1.0, metric='EUCLIDEAN', smooth=1.0, detail=0.0):
        n = self.node('ShaderNodeTexVoronoi')
        n.feature = feature
        n.distance = metric
        self.set(n.inputs['Vector'], P)
        self.set(n.inputs['Scale'], scale)
        self.set(n.inputs['Randomness'], rand)
        self.set(n.inputs['Detail'], detail)
        if feature == 'SMOOTH_F1':
            self.set(n.inputs['Smoothness'], smooth)
        return n

    def wave(self, P, scale=5.0, kind='BANDS', direction='X', profile='SIN', distortion=0.0,
             detail=2.0, dscale=1.0, phase=0.0, rings_dir='SPHERICAL'):
        n = self.node('ShaderNodeTexWave')
        n.wave_type = kind
        n.bands_direction = direction
        n.rings_direction = rings_dir
        n.wave_profile = profile
        self.set(n.inputs['Vector'], P)
        self.set(n.inputs['Scale'], scale)
        self.set(n.inputs['Distortion'], distortion)
        self.set(n.inputs['Detail'], detail)
        self.set(n.inputs['Detail Scale'], dscale)
        self.set(n.inputs['Phase Offset'], phase)
        return n.outputs['Factor'] if 'Factor' in n.outputs else n.outputs['Fac']

    def ramp(self, fac, stops, interp='LINEAR'):
        n = self.node('ShaderNodeValToRGB')
        cr = n.color_ramp
        cr.interpolation = interp
        while len(cr.elements) > 1:
            cr.elements.remove(cr.elements[-1])
        for i, (pos, col) in enumerate(stops):
            col = tuple(col) + ((1.0,) if len(col) == 3 else ())
            if i == 0:
                cr.elements[0].position = pos
                cr.elements[0].color = col
            else:
                e = cr.elements.new(pos)
                e.color = col
        self.set(n.inputs['Fac'], fac)
        return n.outputs['Color']

    def mixc(self, fac, a, b, blend='MIX', clamp=True):
        n = self.node('ShaderNodeMix', data_type='RGBA', blend_type=blend, clamp_result=clamp)
        self.set(n.inputs['Factor_Float'] if 'Factor_Float' in n.inputs else n.inputs[0], fac)
        self.set(n.inputs['A_Color'] if 'A_Color' in n.inputs else n.inputs[6], a)
        self.set(n.inputs['B_Color'] if 'B_Color' in n.inputs else n.inputs[7], b)
        return n.outputs[2]

    def rgb(self, c):
        n = self.node('ShaderNodeRGB')
        n.outputs[0].default_value = tuple(c) + ((1.0,) if len(c) == 3 else ())
        return n.outputs[0]

    def hsv(self, col, h=0.5, s=1.0, v=1.0):
        n = self.node('ShaderNodeHueSaturation')
        self.set(n.inputs['Hue'], h)
        self.set(n.inputs['Saturation'], s)
        self.set(n.inputs['Value'], v)
        self.set(n.inputs['Color'], col)
        return n.outputs['Color']

    def attr(self, name='mask'):
        n = self.node('ShaderNodeAttribute', attribute_name=name, attribute_type='GEOMETRY')
        return n

    def mask_rgb(self, name='mask'):
        a = self.attr(name)
        return self.sep(a.outputs['Vector'])

    def geom(self):
        return self.node('ShaderNodeNewGeometry')

    def front_mask(self, P, inner=28.0, outer=48.0, center=(0, 0, 0)):
        d = self.vnorm(self.vsub(P, center))
        c = self.dot(d, tuple(FRONT))
        return self.mrange(c, math.cos(math.radians(outer)), math.cos(math.radians(inner)), 0, 1, 'SMOOTHSTEP')

    def pointiness(self):
        return self.geom().outputs['Pointiness']

    def img(self, path, vec, extension='CLIP', interp='Linear', noncolor=False):
        """Sample an image (e.g. a PIL-drawn decal) at vector `vec` (u, v in 0..1)."""
        im = bpy.data.images.load(path, check_existing=True)
        im.colorspace_settings.name = 'Non-Color' if noncolor else 'sRGB'
        n = self.node('ShaderNodeTexImage')
        n.image = im
        n.extension = extension
        n.interpolation = interp
        self.set(n.inputs['Vector'], vec)
        return n


# ---------------------------------------------------------------------------
# painterly finish ("gouache" look)
# ---------------------------------------------------------------------------
# Every recipe first designs flat local colour blocks, then `paint()` lays them
# down like a painter would: soft 3-4 value bands toward a fixed top-left key
# light (warm, lighter light side; cool, saturated shadow side), band borders
# broken up by elongated brush dabs, per-dab value/hue jitter and bristle
# streaks.  Painted ambient occlusion (hue-shifted, soft) is added after the
# bake in BakeGroup._compose.  No photoreal micro detail / normal maps.

LIGHT = Vector((-0.36, -0.58, 0.73)).normalized()   # game key light (three.js (-6, 12, 14)) in Blender space
VIEW = Vector((0.0, -1.0, 0.0))                      # game camera looks at the +Z (glTF) / -Y (Blender) side
SHADOW_TINT = (0.52, 0.44, 0.8)                      # cool violet shadow side
HI_TINT = (1.0, 0.78, 0.42)                          # warm (yellowish) light side
AO_TINT = (0.40, 0.26, 0.52)                         # painted crevice colour (multiplied)


def C(h, k=1.0):
    """sRGB hex ('#rrggbb') or 0..1 sRGB tuple -> linear tuple for shader constants (optionally value-scaled)."""
    if isinstance(h, str):
        h = h.lstrip('#')
        h = tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    out = []
    for c in h[:3]:
        c = min(1.0, max(0.0, c * k))
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def _aniso(nb, P, direction, stretch):
    """Compress coordinates along `direction` so features become `stretch` x longer along it."""
    D = Vector(direction).normalized()
    proj = nb.dot(P, tuple(D))
    return nb.vsub(P, nb.vscale(tuple(D), nb.mul(proj, 1.0 - 1.0 / stretch)))


def _hash(nb, x, k=0.0):
    """Pseudo-random 0..1 from a (quantised) value."""
    return nb.math('FRACT', nb.mul(nb.sin(nb.add(nb.mul(x, 12.9898), k)), 43758.5453))


def brush(nb, P, p):
    """Brush-stroke fields shared by a material.
    Strokes = iso-bands of an anisotropic noise (elongated along two stroke directions, crisp curved edges),
    each band gets its own random value.
    r: stroke value 0..1; bristle: fine streaks along the strokes (0..1); sel: stroke-direction patch mask;
    low: soft low-frequency wash field (0..1)."""
    key = ('brush', id(P)) + tuple(repr(p.get(k)) for k in ('scale', 'dab', 'stretch', 'bands_k', 'sdir', 'sdir2',
                                                             'dab_warp', 'dir_patch', 'wash'))
    cache = getattr(nb, '_cache', None)
    if cache is None:
        cache = nb._cache = {}
    if key in cache:
        return cache[key]
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    s = p.get('dab', 3.0)
    st = p.get('stretch', 5.0)
    K = p.get('bands_k', 9.0)
    d1 = Vector(p.get('sdir', (0.62, 0.2, 0.76))).normalized()
    d2 = Vector(p.get('sdir2', (-0.72, 0.35, 0.6))).normalized()
    Pw = nb.warp(Ps, p.get('dab_warp', 0.12), 1.4)
    n1 = nb.nfac(_aniso(nb, Pw, d1, st), s, 1.0, 0.5)
    n2 = nb.nfac(nb.vadd(_aniso(nb, Pw, d2, st), (11.3, 4.7, 2.9)), s, 1.0, 0.5)
    sel = nb.math('GREATER_THAN', nb.nfac(nb.vadd(Ps, (3.1, 7.7, 1.3)), p.get('dir_patch', 1.0), 1), 0.5)
    r1 = _hash(nb, nb.math('FLOOR', nb.mul(n1, K)), 0.31)
    r2 = _hash(nb, nb.math('FLOOR', nb.mul(n2, K)), 7.17)
    r = nb.lerp(r1, r2, sel)
    b1 = nb.nfac(_aniso(nb, Ps, d1, 18.0), s * 7.0, 2, 0.5)
    b2 = nb.nfac(nb.vadd(_aniso(nb, Ps, d2, 18.0), (5.0, 1.0, 3.0)), s * 7.0, 2, 0.5)
    bristle = nb.mrange(nb.lerp(b1, b2, sel), 0.25, 0.75)
    low = nb.mrange(nb.nfac(nb.warp(Ps, 0.35, 0.9), p.get('wash', 1.3), 2, 0.5), 0.25, 0.75)
    out = dict(r=r, bristle=bristle, sel=sel, low=low, Ps=Ps)
    cache[key] = out
    return out


def dab_mask(nb, B, x, soft=0.12, dither=0.35):
    """Turn a 0..1 field into a painted mask: threshold at 0.5 dithered per brush dab (stroke-shaped border)."""
    xx = nb.add(x, nb.mul(nb.sub(B['r'], 0.5), dither))
    xx = nb.add(xx, nb.mul(nb.sub(B['bristle'], 0.5), dither * 0.5))
    return nb.sstep(0.5 - soft, 0.5 + soft, xx)


def wash(nb, B, col, col2, amt=0.35, lo=0.45, hi=0.75):
    """Colour bleed: a second hue washed in over soft low-frequency patches (dab-dithered borders)."""
    m = nb.mrange(nb.add(B['low'], nb.mul(nb.sub(B['r'], 0.5), 0.12)), lo, hi, 0.0, amt)
    return nb.mixc(m, col, col2)


def paint(nb, P, p, col, tone=None, B=None, gmask=None):
    """Lay the flat local colour `col` down with painted light & shadow.
    tone: optional socket added to the light value (-1..1, e.g. painted occlusion of a region).
    gmask: optional 0..1 socket limiting where the painted glint may appear."""
    B = B or brush(nb, P, p)
    N = nb.geom().outputs['Normal']
    lam = nb.dot(N, tuple(LIGHT))
    nz_ = nb.sep(N)[2]
    T = nb.add(0.5, nb.mul(nb.add(nb.mul(lam, 0.6), nb.mul(nz_, 0.4)), p.get('contrast', 0.62)))
    if tone is not None:
        T = nb.add(T, tone)
    k = p.get('bands', 4)
    Tq = nb.div(nb.math('FLOOR', nb.add(nb.mul(nb.clamp01(T), k - 1), nb.mul(B['r'], 0.98))), k - 1)
    T2 = nb.lerp(T, Tq, p.get('band', 0.5))
    T2 = nb.add(T2, nb.mul(nb.sub(B['bristle'], 0.5), p.get('bristle', 0.16)))
    T2 = nb.clamp01(T2)
    shade = p.get('shade', 1.0)
    st = p.get('shadow', SHADOW_TINT)
    st = tuple(1.0 - (1.0 - c) * shade for c in st)
    shadow = nb.mixc(1.0, col, st, 'MULTIPLY')
    # core shadow: a slightly deeper, more saturated band just past the terminator; bounce light below it
    core = p.get('core', 0.14) * shade
    if core:
        cm = nb.mul(nb.sstep(0.06, 0.2, T2), nb.sstep(0.42, 0.26, T2))
        shadow = nb.mixc(nb.mul(cm, core * 4.0), shadow, nb.mixc(1.0, shadow, (0.78, 0.7, 0.86), 'MULTIPLY'))
        shadow = nb.mixc(nb.mul(nb.sstep(0.1, 0.0, T2), 0.35 * shade), shadow, nb.mixc(0.35, col, p.get('bounce', (1.0, 0.55, 0.45))))
    hm = p.get('hi_mul', (1.34, 1.22, 1.02))
    hm = tuple(1.0 + (c - 1.0) * shade for c in hm)
    lit = nb.mixc(p.get('hi_amt', 0.08) * shade, nb.mixc(1.0, col, hm, 'MULTIPLY'), p.get('hi', HI_TINT))
    lo_ = nb.mixc(nb.clamp01(nb.mul(T2, 2.0)), shadow, col)
    out = nb.mixc(nb.clamp01(nb.sub(nb.mul(T2, 2.0), 1.0)), lo_, lit)
    # painted glint (glossy things): a soft brushed highlight shape facing the key light
    g = p.get('glint', 0.0)
    if g:
        H = (LIGHT + VIEW * 0.6).normalized()
        nh = nb.dot(N, tuple(H))
        nh = nb.add(nh, nb.mul(nb.sub(B['bristle'], 0.5), 0.016))
        # small comma-like highlight: thresholds are tightened so the glint stays a dab, never a white blotch
        glo = 1.0 - (1.0 - p.get('glint_lo', 0.9)) * p.get('glint_k', 0.42)
        gl = nb.sstep(glo, glo + p.get('glint_w', 0.012), nh)
        if gmask is not None:
            gl = nb.mul(gl, gmask)
        out = nb.mixc(nb.mul(gl, g), out, p.get('glint_c', (1.0, 0.97, 0.9)))
    # stroke jitter: each stroke a slightly different value / hue
    jit = p.get('jit', 0.1)
    out = nb.hsv(out, nb.add(0.5, nb.mul(nb.sub(B['r'], 0.5), p.get('hue_jit', 0.016))), 1.0,
                 nb.add(1.0, nb.mul(nb.sub(B['r'], 0.5), jit)))
    return out


def finish(nb, P, p, col, **extra):
    """Standard recipe tail: painted colour + matte, no height."""
    out = dict(color=paint(nb, P, p, col, extra.pop('tone', None), gmask=extra.pop('gmask', None)))
    out.update(extra)
    return out


# ---------------------------------------------------------------------------
# bake pipeline
# ---------------------------------------------------------------------------

OUT_KEYS = [('Color', 'NodeSocketColor'), ('Rough', 'NodeSocketFloat'), ('Height', 'NodeSocketFloat'),
            ('Emit', 'NodeSocketColor'), ('Alpha', 'NodeSocketFloat'), ('Metal', 'NodeSocketFloat'),
            ('AOW', 'NodeSocketFloat')]


def build_recipe_group(name, recipe, params):
    ng = bpy.data.node_groups.new(name, 'ShaderNodeTree')
    ng.interface.new_socket('Vector', in_out='INPUT', socket_type='NodeSocketVector')
    for k, t in OUT_KEYS:
        ng.interface.new_socket(k, in_out='OUTPUT', socket_type=t)
    gi = ng.nodes.new('NodeGroupInput')
    go = ng.nodes.new('NodeGroupOutput')
    nb = NB(ng)
    res = recipe(nb, gi.outputs['Vector'], params or {})
    defaults = {'Color': (0.8, 0.8, 0.8, 1), 'Rough': 0.5, 'Height': 0.0, 'Emit': (0, 0, 0, 1),
                'Alpha': 1.0, 'Metal': 0.0, 'AOW': 1.0}
    for k, _ in OUT_KEYS:
        v = res.get(k.lower(), defaults[k])
        if isinstance(v, bpy.types.NodeSocket):
            ng.links.new(v, go.inputs[k])
        else:
            if isinstance(v, (tuple, list)) and len(v) == 3:
                v = tuple(v) + (1.0,)
            go.inputs[k].default_value = v
    # remember the bump amplitude
    ng['bump'] = float(res.get('bump', 0.0))
    return ng


class Part:
    """An object + its procedural recipe inside a bake group."""

    def __init__(self, ob, recipe, params=None, ao_local=False, ao_dist=0.3):
        self.ob = ob
        self.recipe = recipe
        self.params = params or {}
        self.ao_local = ao_local
        self.ao_dist = ao_dist


def make_bake_material(part, idx, want_normal=False):
    ng = build_recipe_group('R_%s_%d' % (part.ob.name, idx), part.recipe, part.params)
    bump = ng['bump'] if want_normal else 0.0
    mat = bpy.data.materials.new('BAKE_%s_%d' % (part.ob.name, idx))
    nt = mat.node_tree
    nt.nodes.clear()
    nb = NB(nt)
    tc = nb.node('ShaderNodeTexCoord')
    P = tc.outputs['Object']
    g0 = nb.node('ShaderNodeGroup')
    g0.node_tree = ng
    nb.link(P, g0.inputs['Vector'])
    geo = nb.geom()
    N = geo.outputs['Normal']
    if bump > 0:
        eps = 0.0015 * part.params.get('eps_scale', 1.0)
        hs = []
        for ax in range(3):
            off = [0.0, 0.0, 0.0]
            off[ax] = eps
            gi = nb.node('ShaderNodeGroup')
            gi.node_tree = ng
            nb.link(nb.vadd(P, tuple(off)), gi.inputs['Vector'])
            hs.append(nb.mul(nb.sub(gi.outputs['Height'], g0.outputs['Height']), bump / eps))
        G = nb.comb(*hs)
        Gt = nb.vsub(G, nb.vscale(N, nb.dot(G, N)))
        Nb = nb.vnorm(nb.vsub(N, Gt))
    else:
        Nb = N
    bsdf = nb.node('ShaderNodeBsdfPrincipled')
    nb.link(Nb, bsdf.inputs['Normal'])
    nb.link(g0.outputs['Color'], bsdf.inputs['Base Color'])
    em = nb.node('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    ao = nb.node('ShaderNodeAmbientOcclusion')
    ao.samples = part.params.get('ao_samples', 24)
    ao.only_local = part.ao_local
    ao.inputs['Distance'].default_value = part.ao_dist
    out = nb.node('ShaderNodeOutputMaterial')
    out.target = 'CYCLES'
    img = nb.node('ShaderNodeTexImage')
    nt.nodes.active = img
    mat['_g0'] = g0.name
    mat['_em'] = em.name
    mat['_bsdf'] = bsdf.name
    mat['_ao'] = ao.name
    mat['_out'] = out.name
    mat['_img'] = img.name
    part.ob.data.materials.clear()
    part.ob.data.materials.append(mat)
    return mat


def wire_pass(mat, pas, image):
    nt = mat.node_tree
    g0 = nt.nodes[mat['_g0']]
    em = nt.nodes[mat['_em']]
    bsdf = nt.nodes[mat['_bsdf']]
    ao = nt.nodes[mat['_ao']]
    out = nt.nodes[mat['_out']]
    img = nt.nodes[mat['_img']]
    for l in list(em.inputs['Color'].links):
        nt.links.remove(l)
    if pas == 'normal':
        nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    else:
        src = {'color': g0.outputs['Color'], 'rough': g0.outputs['Rough'], 'emit': g0.outputs['Emit'],
               'alpha': g0.outputs['Alpha'], 'metal': g0.outputs['Metal'], 'ao': ao.outputs['AO'],
               'aow': g0.outputs['AOW']}[pas]
        nt.links.new(src, em.inputs['Color'])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
    img.image = image
    nt.nodes.active = img


def uv_unwrap(objs, angle=66.0, margin=0.008, method='smart'):
    """Smart-project faces lacking pre-made (swept) UVs, then equalise texel density and pack all."""
    select(objs, objs[0])
    for o in objs:
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    need = 0
    for o in objs:
        bm = bmesh.from_edit_mesh(o.data)
        lay = bm.faces.layers.int.get('uvdone')
        for f in bm.faces:
            sel = (lay is None) or (f[lay] == 0)
            f.select_set(sel)
            need += sel
        bmesh.update_edit_mesh(o.data)
    if need:
        if method == 'smart':
            bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin,
                                     area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        elif method == 'unwrap':
            bpy.ops.uv.unwrap(method='CONFORMAL', margin=margin)
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def img_to_np(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def save_np(arr, path, quality=88):
    from PIL import Image
    a = np.clip(arr, 0, 1)
    a = (a * 255.0 + 0.5).astype(np.uint8)
    a = a[::-1]  # blender rows bottom-up
    if a.shape[2] == 4 and path.lower().endswith('.png'):
        im = Image.fromarray(a, 'RGBA')
        im = im.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
        im.save(path, optimize=True)
    else:
        rgb = Image.fromarray(a[..., :3], 'RGB')
        if path.lower().endswith('.png'):
            rgb.save(path, optimize=True)
        else:
            rgb.save(path, quality=quality, subsampling=0, optimize=True)
    return path


def blur_np(a, sigma):
    """Separable gaussian blur (wraps at the borders - fine for texture atlases with gutters)."""
    if sigma <= 0.05:
        return a
    r = max(1, int(math.ceil(sigma * 2.5)))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = a.astype(np.float32)
    for ax in (0, 1):
        acc = np.zeros_like(out)
        for i, w in enumerate(k):
            acc += np.roll(out, i - r, axis=ax) * w
        out = acc
    return out


def kuwahara_np(img, r=2):
    """Classic 4-quadrant Kuwahara filter (oil-paint flattening) on an HxWx3 float image."""
    if r <= 0:
        return img
    H, W, _ = img.shape
    pad = np.pad(img, ((r, r), (r, r), (0, 0)), mode='wrap')
    lum = pad @ np.array([0.299, 0.587, 0.114], np.float32)

    def box(a):
        c = np.cumsum(np.cumsum(np.pad(a, [(1, 0), (1, 0)] + [(0, 0)] * (a.ndim - 2)), 0), 1)
        return c
    S = box(pad)
    S2 = box(lum ** 2)
    S1 = box(lum)

    def region(Cs, y0, x0):
        # sum over window [y0, y0+r], [x0, x0+r] for every output pixel
        ys = np.arange(H)[:, None] + y0
        xs = np.arange(W)[None, :] + x0
        a = Cs[ys + r + 1, xs + r + 1] - Cs[ys, xs + r + 1] - Cs[ys + r + 1, xs] + Cs[ys, xs]
        return a
    n = float((r + 1) ** 2)
    best = None
    bestv = None
    for (y0, x0) in ((0, 0), (0, r), (r, 0), (r, r)):
        m = region(S, y0, x0) / n
        ml = region(S1, y0, x0) / n
        v = region(S2, y0, x0) / n - ml ** 2
        if best is None:
            best, bestv = m, v
        else:
            sel = v < bestv
            best = np.where(sel[..., None], m, best)
            bestv = np.where(sel, v, bestv)
    return best


class BakeGroup:
    """A set of parts sharing one painted texture atlas (base colour, optional emissive / alpha)."""

    def __init__(self, name, parts, res=512, ao_amt=0.7, ao_tint=AO_TINT, ao_gamma=0.85, ao_gain=1.25,
                 ao_blur=1.2, uv_angle=66.0, uv_margin=None, uv='smart', jpeg_q=88, alpha=False, emit=False,
                 res_h=None, normal=False, kuwahara=1, ao_samples=6):
        self.name = name
        self.parts = parts
        self.res = res
        self.res_h = res_h or res
        self.passes = ['color', 'ao', 'aow']
        if emit:
            self.passes.append('emit')
        if alpha:
            self.passes.append('alpha')
        if normal:
            self.passes.append('normal')
        self.ao_amt = ao_amt
        self.ao_tint = np.array(ao_tint, np.float32)
        self.ao_gamma = ao_gamma
        self.ao_gain = ao_gain
        self.ao_blur = ao_blur
        self.ao_samples = ao_samples
        self.uv_angle = uv_angle
        self.uv_margin = uv_margin if uv_margin is not None else (6.0 / res)
        self.uv = uv
        self.jpeg_q = jpeg_q
        self.alpha = alpha
        self.emit = emit
        self.normal = normal
        self.kuwahara = kuwahara
        self.tex = {}

    def bake(self):
        t0 = time.time()
        objs = [p.ob for p in self.parts]
        if self.uv in ('smart', 'unwrap'):
            uv_unwrap(objs, self.uv_angle, self.uv_margin, self.uv)
        mats = [make_bake_material(p, i, self.normal) for i, p in enumerate(self.parts)]
        sc = bpy.context.scene
        sc.render.bake.margin = max(2, int(self.res / 128))
        sc.render.bake.margin_type = 'EXTEND'
        sc.render.bake.use_clear = True
        sc.render.bake.target = 'IMAGE_TEXTURES'
        results = {}
        w, h = self.res, self.res_h
        for pas in self.passes:
            img = bpy.data.images.new('%s_%s' % (self.name, pas), w, h, alpha=False,
                                      float_buffer=pas in ('normal', 'color'))
            img.colorspace_settings.name = {'color': 'Linear Rec.709', 'emit': 'sRGB'}.get(pas, 'Non-Color')
            img.generated_color = (0, 0, 0, 0)
            for m in mats:
                wire_pass(m, pas, img)
            select(objs, objs[0])
            if pas == 'normal':
                sc.cycles.samples = 2
                sc.render.bake.normal_space = 'TANGENT'
                bpy.ops.object.bake(type='NORMAL', margin=sc.render.bake.margin, use_clear=True)
            else:
                sc.cycles.samples = self.ao_samples if pas == 'ao' else 3
                bpy.ops.object.bake(type='EMIT', margin=sc.render.bake.margin, use_clear=True)
            results[pas] = img_to_np(img)
            bpy.data.images.remove(img)
        self.raw = results
        self._compose()
        log('  baked %s (%dx%d) in %.1fs' % (self.name, w, h, time.time() - t0))
        return self

    def _compose(self):
        r = self.raw
        col = r['color'][..., :3].copy()
        # float 'color' bake is linear: convert to sRGB display values
        col = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(np.clip(col, 0, None), 1 / 2.4) - 0.055)
        ao = blur_np(np.clip(r['ao'][..., 0], 0, 1), self.ao_blur * self.res / 512.0)
        aow = np.clip(r['aow'][..., 0], 0, 1)
        occ = np.clip((1.0 - ao) * aow * self.ao_gain, 0, 1) ** self.ao_gamma
        a = (occ * self.ao_amt)[..., None]
        col = col * (1.0 - a) + col * self.ao_tint[None, None, :] * a
        if self.kuwahara:
            col = kuwahara_np(col.astype(np.float32), int(self.kuwahara * max(1, self.res // 512)))
        base = os.path.join(TMP, self.name)
        tex = {}
        if self.alpha:
            alpha = np.clip(r['alpha'][..., 0], 0, 1)
            rgba = np.concatenate([col, alpha[..., None]], -1)
            tex['color'] = save_np(rgba, base + '_col.png')
        else:
            tex['color'] = save_np(col, base + '_col.jpg', self.jpeg_q)
        if self.normal:
            tex['normal'] = save_np(r['normal'][..., :3], base + '_nrm.jpg', 86)
        if self.emit:
            em = r['emit'][..., :3]
            if em.max() > 0.004:
                tex['emit'] = save_np(em, base + '_emi.jpg', self.jpeg_q)
        self.tex = tex


def final_material(name, grp=None, alpha_mode='OPAQUE', emissive_strength=1.0, rough=0.85, alpha=1.0,
                   double_sided=False, metal=0.0, color=None, normal_strength=0.5, emit_color=None):
    """Matte glTF material: painted base colour (+ emissive / alpha); constant roughness, no metal by default.
    grp=None -> untextured material using `color`."""
    tex = grp.tex if grp is not None else {}
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    nb = NB(nt)
    out = nb.node('ShaderNodeOutputMaterial')
    bsdf = nb.node('ShaderNodeBsdfPrincipled')
    nb.link(bsdf.outputs[0], out.inputs['Surface'])

    def img_node(path, noncolor):
        im = bpy.data.images.load(path, check_existing=True)
        im.colorspace_settings.name = 'Non-Color' if noncolor else 'sRGB'
        n = nb.node('ShaderNodeTexImage')
        n.image = im
        return n

    if 'color' in tex:
        c = img_node(tex['color'], False)
        nb.link(c.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = tuple(color or (0.8, 0.8, 0.8)) + (1.0,)
    if alpha_mode == 'BLEND':
        if grp is not None and grp.alpha and 'color' in tex:
            nb.link(c.outputs['Alpha'], bsdf.inputs['Alpha'])
        else:
            bsdf.inputs['Alpha'].default_value = alpha
        mat.surface_render_method = 'BLENDED'
    else:
        mat.surface_render_method = 'DITHERED'
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if 'normal' in tex:
        n = img_node(tex['normal'], True)
        nm = nb.node('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = normal_strength
        nb.link(n.outputs['Color'], nm.inputs['Color'])
        nb.link(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'emit' in tex:
        e = img_node(tex['emit'], False)
        nb.link(e.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    elif emit_color is not None:
        bsdf.inputs['Emission Color'].default_value = tuple(emit_color) + (1.0,)
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    mat.use_backface_culling = not double_sided
    return mat


def finalize(grp, mat_specs=None, **mat_kw):
    """Assign one final glTF material to all parts of a group."""
    mat = final_material('M_' + grp.name, grp, **mat_kw)
    for p in grp.parts:
        me = p.ob.data
        old = list(me.materials)
        me.materials.clear()
        me.materials.append(mat)
        for m in old:
            if m and m.users == 0:
                bpy.data.materials.remove(m)
    return mat


def cleanup_for_export(objs):
    for o in objs:
        me = o.data
        for a in list(me.color_attributes):
            me.color_attributes.remove(a)
        for nm in ('uvdone', 'plastic', 'matid'):
            if nm in me.attributes:
                me.attributes.remove(me.attributes[nm])
        me.name = o.name
        # keep only first uv map
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])


def export_glb(name, objs):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, name + '.glb')
    allobjs = []
    for o in objs:
        allobjs.append(o)
        allobjs.extend(o.children_recursive)
    cleanup_for_export(allobjs)
    select(allobjs, allobjs[0])
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_yup=True, export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials='EXPORT', export_image_format='AUTO', export_vertex_color='NONE',
        export_animations=False, export_skins=False, export_morph=False, export_cameras=False,
        export_lights=False, export_extras=False, export_attributes=False, export_jpeg_quality=88)
    size = os.path.getsize(path)
    tris = {o.name: tri_count(o) for o in allobjs}
    log('  exported %s  %.1f KB  tris=%d  %s' % (path, size / 1024, sum(tris.values()), tris))
    return path, tris, size


# ---------------------------------------------------------------------------
# shared material recipes
# ---------------------------------------------------------------------------
# A recipe is f(nb, P, params) -> dict with sockets/values for
# color, rough, height (0..1-ish), bump (world-space amplitude), emit, alpha, metal, aow.

def rec_membrane(nb, P, p):
    """Painted white-blood-cell membrane: milky white with lavender / pink washes.
    mask R = bleb / ruffle height (lighter tops), G = extra lavender tint."""
    bleb, lav, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    fm = nb.front_mask(P, p.get('face_in', 30), p.get('face_out', 50)) if p.get('face', True) else 0.0
    col = nb.rgb(C(p.get('base', '#f3edf9')))
    col = wash(nb, B, col, C(p.get('lav', '#d6c4f0')), p.get('lav_amt', 0.55), 0.35, 0.8)
    col = nb.mixc(nb.mul(lav, p.get('lavk', 0.6)), col, C(p.get('lav2', '#c2a9e8')))
    # warm pink bleed on the lower half (colour bleeding from the blood around)
    low_side = nb.sstep(0.1, -0.7, nb.sep(nb.vnorm(P))[2])
    col = nb.mixc(nb.mul(low_side, p.get('pink_amt', 0.35)), col, C(p.get('pink', '#f2c9dc')))
    # bleb tops catch light, bleb roots stay lavender
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.mrange(bleb, 0.15, 0.85), 0.2, 0.3), p.get('bleb_hi', 0.55)), col,
                  C(p.get('top', '#fffaf6')))
    col = nb.mixc(nb.mul(nb.sstep(0.35, 0.0, bleb), nb.mul(p.get('bleb_lo', 0.35), nb.sub(1.0, fm))), col,
                  C(p.get('root', '#c9b2ea')))
    pp = dict(p)
    pp.setdefault('jit', 0.08)
    out = paint(nb, P, pp, col)
    if p.get('face', True):
        # face region: calm, flat, so the face decal reads
        calm = paint(nb, P, dict(pp, jit=0.03, bristle=0.06, band=0.2), col)
        out = nb.mixc(nb.mul(fm, 0.7), out, calm)
    return dict(color=out)


# ---------------------------------------------------------------------------
# ASSETS
# ---------------------------------------------------------------------------

def seed(n):
    random.seed(n)
    noise.seed_set(n)
    return random.Random(n)


# ---- 5. red blood cell ------------------------------------------------------

def rec_rbc(nb, P, p):
    B = brush(nb, P, p)
    x, y, z = nb.sep(P)
    r = nb.div(nb.vlen(nb.comb(x, 0.0, z)), 0.8)          # disc axis = Y
    rim = dab_mask(nb, B, nb.mrange(r, 0.45, 0.85), soft=0.18)
    col = nb.mixc(rim, C('#b0122b'), C('#e0333a'))
    col = wash(nb, B, col, C('#ef5a4a'), 0.3)
    dimple = dab_mask(nb, B, nb.mrange(r, 0.48, 0.12), soft=0.22, dither=0.25)
    col = nb.mixc(nb.mul(dimple, 0.7), col, C('#7a0c2c'))
    return finish(nb, P, dict(p, hi=(1.0, 0.55, 0.4)), col, gmask=nb.sstep(0.62, 0.75, r))


def build_rbc():
    seed(5)
    R = 0.8
    C0, C2, C4 = 0.2, 2.1, -1.122762
    n = 9
    rho = [math.sin(0.5 * math.pi * i / n) for i in range(n + 1)]
    bottom = [(R * q, -0.5 * R * math.sqrt(max(0, 1 - q * q)) * (C0 + C2 * q * q + C4 * q ** 4)) for q in rho]
    top = [(r, -h) for (r, h) in reversed(bottom[:-1])]
    prof = bottom + top
    ob = lathe_obj('rbc', prof, seg=32, axis='Y')
    displace(ob, lambda c, nn: 0.006 * fbm(c * 1.6 + Vector((3, 1, 2)), 2))
    set_smooth(ob)
    grp = BakeGroup('rbc', [Part(ob, rec_rbc, dict(dab=7.0, glint=0.75, glint_lo=0.93))], res=512).bake()
    finalize(grp, rough=0.6)
    return [ob]


# ---- 1. white blood cell body -------------------------------------------------

def ruffle_paths(bvh, rng, count, center=Vector((0, 0, 0)), face_cone=42.0, scale=1.0,
                 arch_frac=0.55, len_rng=(0.22, 0.42), rad_rng=(0.036, 0.052), height=(0.05, 0.1),
                 curl_rho=(0.06, 0.11), exclude=None, arch_pts=6, curl_pts=6, flat_cone=0.0):
    """Generate curled worm-like microvilli paths on a closed body (BVH)."""
    cands = fib_sphere(int(count * 2.4), jitter=0.05, rng=rng)
    rng.shuffle(cands)
    out = []
    for d in cands:
        if len(out) >= count:
            break
        if face_cone and math.degrees(d.angle(FRONT)) < face_cone:
            continue
        if exclude and exclude(d):
            continue
        p0, n0 = surface_point(bvh, center, d)
        t = any_perp(n0)
        t = (Quaternion(n0, rng.uniform(0, TAU)) @ t).normalized()
        b = n0.cross(t).normalized()
        ang_f = math.degrees(d.angle(FRONT))
        flat = ang_f < flat_cone
        kind = 'arch' if (flat or rng.random() < arch_frac) else 'curl'
        r0 = rng.uniform(*rad_rng) * scale * (0.8 if flat else 1.0)
        if kind == 'arch':
            L = rng.uniform(*len_rng) * scale
            npts = arch_pts
            H = rng.uniform(*height) * scale * (0.5 if flat else 1.0)
            kappa = rng.uniform(-6, 6) / scale
            pts, rad = [], []
            dcur = (p0 - center).normalized()
            head = t.copy()
            step = L / (npts - 1)
            for i in range(npts):
                s = i / (npts - 1)
                ps, ns = surface_point(bvh, center, dcur)
                h = H * math.sin(math.pi * s) ** 0.8 - 0.6 * r0
                pts.append(ps + ns * h)
                rad.append(r0 * (0.85 + 0.25 * math.sin(math.pi * s)))
                # advance along surface
                axis = dcur.cross(head)
                if axis.length < 1e-6:
                    axis = any_perp(dcur)
                ang = step / max(0.2, (ps - center).length)
                dcur = (Quaternion(axis.normalized(), ang) @ dcur).normalized()
                head = (Quaternion(dcur, kappa * step) @ head)
                head = (head - dcur * head.dot(dcur)).normalized()
            out.append(('arch', pts, rad))
        else:
            rho = rng.uniform(*curl_rho) * scale
            thmax = rng.uniform(0.75, 1.55) * math.pi
            drift = rng.uniform(-0.25, 0.25) * rho
            pts, rad = [], []
            pts.append(p0 - t * rho * 0.6 - n0 * r0 * 0.8)
            rad.append(r0)
            m = curl_pts
            for i in range(m):
                th = thmax * i / (m - 1)
                rr = rho * (1.0 - 0.45 * th / thmax)
                loc = t * (rr * math.sin(th)) + n0 * (rr * (1 - math.cos(th)) - r0 * 0.3) + b * (drift * th)
                pts.append(p0 + loc)
                rad.append(r0 * (1.0 - 0.35 * i / (m - 1)))
            out.append(('curl', pts, rad))
    return out


def ruffle_mesh(name, paths, sides=5):
    V, F, U = [], [], []
    for kind, pts, rad in paths:
        v, f, _, _ = sweep(pts, rad, sides, cap_end=(kind == 'curl'), cap_start=False, round_cap=0.95)
        off = len(V)
        V.extend(v)
        F.extend([tuple(i + off for i in face) for face in f])
        U.extend(SWEEP_INFO['uv'])
    return mesh_obj(name, V, F, uvs=U)


def rec_nucleus(nb, P, p):
    """Segmented neutrophil nucleus: magenta-purple lobes, darker plum lobe rims and strands, chromatin mottles.
    mask R = lobe rim (seen from the front), G = connecting strand, B = lobe id (0, .5, 1)."""
    rim, strand, lobe = nb.mask_rgb()
    B = brush(nb, P, p)
    col = nb.mixc(nb.sstep(0.25, 0.0, lobe), C('#c24aa2'), C('#a94ab4'))        # lobe 0 more violet
    col = nb.mixc(nb.sstep(0.75, 1.0, lobe), col, C('#d24c94'))                   # lobe 2 more magenta
    col = wash(nb, B, col, C('#e07cc4'), 0.4, 0.4, 0.8)                           # pink bloom in the middle
    mott = dab_mask(nb, B, nb.mrange(nb.nfac(nb.warp(P, 0.15, 3.0), 7.0, 2, 0.5), 0.5, 0.68), 0.15, 0.4)
    col = nb.mixc(nb.mul(mott, 0.45), col, C('#8a2f8c'))                          # chromatin clumps
    col = nb.mixc(nb.mul(dab_mask(nb, B, rim, 0.18, 0.35), 0.85), col, C('#5e1d6e'))
    col = nb.mixc(nb.mul(strand, 0.9), col, C('#6e2478'))
    return finish(nb, P, dict(p, glint=0.55, glint_lo=0.92), col, gmask=nb.inv(nb.math('MAXIMUM', rim, strand)))


def rec_granule(nb, P, p):
    """Cytoplasmic granules. mask R violet-blue, G pink-magenta, B tiny yellow-green."""
    vb, pm, yg = nb.mask_rgb()
    col = nb.rgb(C('#5b50e0'))
    col = nb.mixc(pm, col, C('#ee3d98'))
    col = nb.mixc(yg, col, C('#c6ea32'))
    return finish(nb, P, dict(p, glint=0.6, glint_lo=0.9, glint_k=0.3, contrast=0.7, jit=0.05,
                              hi_mul=(1.15, 1.1, 1.02)), col)


def build_nucleus(name='nucleus', tris=1400, y0=0.1):
    """Three bean lobes on a C-shaped arc in the XZ plane (facing the camera), joined by thin strands."""
    lobes = [(68.0, 1.0), (178.0, 1.1), (286.0, 0.94)]
    R0 = 0.34
    pieces, info = [], []
    for i, (ang, sz) in enumerate(lobes):
        a = math.radians(ang)
        c = Vector((math.cos(a) * R0, y0 + 0.03 * (i - 1), math.sin(a) * R0))
        tng = Vector((-math.sin(a), 0, math.cos(a)))
        rad = Vector((math.cos(a), 0, math.sin(a)))
        rt, rr, ry = 0.25 * sz, 0.2 * sz, 0.17 * sz
        m = Matrix((tng, Vector((0, 1, 0)), rad)).transposed().to_4x4()
        ob = uvsphere('lobe%d' % i, 1.0, 24, 12)
        ob.data.transform(Matrix.Translation(c) @ m @ Matrix.Diagonal((rt, ry, rr, 1.0)))
        pieces.append(ob)
        info.append((c, tng, rad, rt, rr, ry))
    for i in range(2):
        a0, a1 = math.radians(lobes[i][0]), math.radians(lobes[i + 1][0])
        if a1 < a0 - math.pi:
            a1 += TAU
        pts = []
        for k in range(7):
            t = k / 6
            aa = a0 + (a1 - a0) * t
            pts.append(Vector((math.cos(aa) * R0 * 0.97, y0 + 0.01 * math.sin(t * 3), math.sin(aa) * R0 * 0.97)))
        v, f, _, _ = sweep(pts, [0.085, 0.075, 0.066, 0.062, 0.066, 0.075, 0.085], 10, cap_start=True, cap_end=True)
        pieces.append(mesh_obj('strand%d' % i, v, f))
    ob = union_remesh(name, pieces, voxel=0.011, smooth_iter=8, smooth=0.7)
    displace(ob, lambda c, n: 0.008 * fbm(c * 4.0 + Vector((2, 7, 1)), 2))
    decimate_to(ob, tris)
    set_smooth(ob)
    # masks: rim (front-view lobe outline), strand, lobe id
    co = get_co(ob)
    m = np.zeros((len(co), 3))
    for vi, c in enumerate(co):
        c = Vector(c)
        best, bi, rim = 9.0, 0, 0.0
        for i, (lc, tng, rad, rt, rr, ry) in enumerate(info):
            d = c - lc
            e3 = math.sqrt((d.dot(tng) / rt) ** 2 + (d.dot(rad) / rr) ** 2 + (d.y / ry) ** 2)
            if e3 < best:
                best, bi = e3, i
                e2 = math.sqrt((d.dot(tng) / rt) ** 2 + (d.dot(rad) / rr) ** 2)
                rim = smoothstep(0.62, 0.98, e2)
        m[vi] = (rim, smoothstep(1.15, 1.6, best), bi / 2.0)
    set_mask(ob, per_vertex=m)
    return ob


def build_granules(nuc, rng, count=30, y_face=-0.42):
    bvh = bvh_of(nuc)
    kinds = [(0, 13, (0.055, 0.09)), (1, 10, (0.05, 0.082)), (2, 7, (0.038, 0.05))]
    placed = []
    objs = []
    for kind, n, (ra, rb) in kinds:
        made, tries = 0, 0
        while made < n and tries < 6000:
            tries += 1
            r = rng.uniform(ra, rb)
            p = Vector((rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7)))
            if p.length + r > 0.7:
                continue
            # keep the face area (front, centre) clear
            if p.y - r < y_face and abs(p.x) < 0.5 + r and abs(p.z) < 0.45 + r:
                continue
            hit = bvh.find_nearest(p)
            if hit[0] is not None:
                outside = (p - hit[0]).dot(hit[1]) > 0
                if not outside or hit[3] < r + 0.03:
                    continue
            if any((p - q).length < r + rq + 0.025 for q, rq in placed):
                continue
            placed.append((p, r))
            g = ico('gr', 1.0, 2)
            q = Quaternion(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized(),
                           rng.uniform(0, TAU))
            g.data.transform(Matrix.Translation(p) @ q.to_matrix().to_4x4() @
                             Matrix.Diagonal((r, r * rng.uniform(0.85, 1.0), r * rng.uniform(0.8, 0.95), 1.0)))
            set_mask(g, [(1, 0, 0), (0, 1, 0), (0, 0, 1)][kind])
            objs.append(g)
            made += 1
    gr = join(objs, 'granules')
    set_smooth(gr)
    log('  granules placed: %d' % len(placed))
    return gr


def build_wbc_body():
    rng = seed(1)
    base_r = lambda d: 0.875 + 0.085 * front_weight(d, 26, 52)
    core = ico('core', 1.0, 5)
    warp(core, lambda c: c.normalized() * base_r(c.normalized()))
    pieces = [core]
    # rounded blebs all around the silhouette (smaller toward the face, none on it)
    for d in fib_sphere(120, jitter=0.07, rng=rng):
        ang = math.degrees(d.angle(FRONT))
        if ang < 40:
            continue
        k = smoothstep(40, 68, ang)
        r = rng.uniform(0.095, 0.145) * (0.55 + 0.45 * k)
        pieces.append(ellipsoid('bleb', d * (base_r(d) + r * 0.05), (r, r, r * 0.85), rot_between((0, 0, 1), d), 12, 6))
    # short soft membrane folds lying on the surface
    for d in fib_sphere(34, jitter=0.2, rng=rng):
        if math.degrees(d.angle(FRONT)) < 55:
            continue
        t = (Quaternion(d, rng.uniform(0, TAU)) @ any_perp(d)).normalized()
        L = rng.uniform(0.12, 0.2)
        c = d * (base_r(d) + 0.035)
        a = (c - t * L).normalized() * (base_r(d) + 0.03)
        b = (c + t * L).normalized() * (base_r(d) + 0.03)
        pieces.append(capsule('fold', a, b, rng.uniform(0.05, 0.065), sides=10, n=5))
    body = union_remesh('body', pieces, voxel=0.016, smooth_iter=5, smooth=0.6)
    decimate_to(body, 10500)
    set_smooth(body)
    co = get_co(body)
    m = np.zeros((len(co), 3))
    for i, c in enumerate(co):
        v = Vector(c)
        d = v.normalized()
        m[i, 0] = min(1.0, max(0.0, (v.length - base_r(d)) / 0.12))
        m[i, 1] = 0.5 + 0.5 * fbm(d * 1.4 + Vector((2, 5, 1)), 2)
    set_mask(body, per_vertex=m)
    nuc = build_nucleus('nucleus', 1400)
    gran = build_granules(nuc, rng, 30)
    g1 = BakeGroup('wbc_body', [Part(body, rec_membrane, dict(dab=3.2), ao_dist=0.25)], res=1024,
                   ao_amt=0.6, ao_tint=(0.6, 0.48, 0.78)).bake()
    finalize(g1, alpha_mode='BLEND', alpha=0.5, rough=0.7)
    g2 = BakeGroup('wbc_nucleus', [Part(nuc, rec_nucleus, dict(dab=4.0), ao_local=True, ao_dist=0.12),
                                   Part(gran, rec_granule, dict(dab=9.0), ao_local=True, ao_dist=0.05)],
                   res=512, ao_amt=0.55).bake()
    finalize(g2, rough=0.6)
    return [body, nuc, gran]



# ---- 2. hand ------------------------------------------------------------------

def mitten_pieces(L=0.38, bulk=1.0):
    """Cartoon mitten fist along +X from the wrist at origin; thumb up (+Z)."""
    s = L / 0.38
    P = []
    P.append(capsule('wrist', (-0.012 * s, 0, 0), (0.07 * s, 0, 0), 0.062 * s * bulk, 0.075 * s * bulk, sides=14))
    P.append(ellipsoid('palm', (0.165 * s, 0, -0.005 * s), (0.125 * s, 0.098 * s * bulk, 0.118 * s * bulk)))
    for i, z in enumerate((0.068, 0.0, -0.066)):
        P.append(ellipsoid('fing%d' % i, (0.262 * s, 0.0, (z - 0.01) * s),
                           (0.088 * s, 0.092 * s * bulk, 0.052 * s * bulk),
                           Quaternion((0, 1, 0), math.radians(-8 + 10 * i))))
    P.append(capsule('thumb', (0.135 * s, -0.025 * s, 0.07 * s), (0.215 * s, -0.04 * s, 0.13 * s),
                     0.05 * s * bulk, 0.044 * s * bulk, sides=12))
    return P


def build_hand():
    seed(2)
    ob = union_remesh('hand', mitten_pieces(), voxel=0.0045, smooth_iter=7, smooth=0.6)
    decimate_to(ob, 1450)
    set_smooth(ob)
    set_mask(ob, (0, 0, 0))
    grp = BakeGroup('hand', [Part(ob, rec_membrane, dict(face=False, scale=0.4, pink_amt=0.2, bleb_lo=0.0))],
                    res=512, ao_amt=0.6, ao_tint=(0.6, 0.48, 0.78)).bake()
    finalize(grp, rough=0.7)
    set_origin(ob, (0, 0, 0))
    return [ob]


# ---- 3. propeller beanie ----------------------------------------------------------

HAT_COLS = ['#e2372c', '#f7c52a', '#2e6fd8', '#3cae4c']


def rec_hat(nb, P, p):
    """mask R: visor; G: yellow plastic (stem/hub); B: blade id; attr 'plastic' = plastic parts."""
    mr, mg, mb = nb.mask_rgb()
    plastic = nb.attr('plastic').outputs['Fac']
    B = brush(nb, P, p)
    x, y, z = nb.sep(P)
    az = nb.math('ARCTAN2', y, x)
    az = nb.add(az, nb.mul(nb.sub(B['bristle'], 0.5), 0.035))
    g = nb.mul(nb.add(az, math.pi), 4.0 / math.pi)       # 0..8 gores
    gi = nb.math('FLOOR', g)
    gf = nb.sub(g, gi)
    idx = nb.math('MODULO', gi, 4.0)
    cols = [nb.rgb(C(c)) for c in HAT_COLS]
    c01 = nb.mixc(nb.math('GREATER_THAN', idx, 0.5), cols[0], cols[1])
    c23 = nb.mixc(nb.math('GREATER_THAN', idx, 2.5), cols[2], cols[3])
    gore = nb.mixc(nb.math('GREATER_THAN', idx, 1.5), c01, c23)
    gore = wash(nb, B, gore, (1.0, 0.92, 0.75), 0.18)
    seam = nb.math('MAXIMUM', nb.sstep(0.07, 0.0, gf), nb.sstep(0.93, 1.0, gf))
    col = nb.mixc(nb.mul(seam, 0.7), gore, nb.mixc(1.0, gore, (0.45, 0.4, 0.5), 'MULTIPLY'))
    # hand-stitched dashes either side of every seam
    st_line = nb.math('MAXIMUM', nb.mul(nb.sstep(0.09, 0.12, gf), nb.sstep(0.17, 0.14, gf)),
                      nb.mul(nb.sstep(0.91, 0.88, gf), nb.sstep(0.83, 0.86, gf)))
    dash = nb.sstep(0.1, 0.5, nb.wave(P, 26.0, 'BANDS', 'Z', 'SIN'))
    col = nb.mixc(nb.mul(nb.mul(st_line, dash), nb.mul(nb.inv(mr), 0.9)), col, C('#fff4dc'))
    # visor: red with a cream piping along its outer edge
    rr = nb.vlen(nb.comb(x, y, 0.0))
    vis = nb.mixc(nb.sstep(0.58, 0.6, rr), nb.rgb(C('#d8332c')), C('#ffe7c2'))
    col = nb.mixc(mr, col, vis)
    # plastic propeller parts
    blade = nb.mixc(mb, nb.rgb(C('#2f74dc')), C('#e23b30'))
    plast = nb.mixc(mg, blade, C('#ffcc2e'))
    col = nb.mixc(plastic, col, plast)
    return finish(nb, P, dict(p, glint=0.9, glint_lo=0.9), col, gmask=nb.add(nb.mul(plastic, 0.9), 0.1))


def set_attr(ob, name, value):
    me = ob.data
    a = me.attributes.get(name) or me.attributes.new(name, 'FLOAT', 'POINT')
    n = len(me.vertices)
    vals = value if hasattr(value, '__len__') else [value] * n
    a.data.foreach_set('value', np.asarray(vals, np.float32))


def visor(name, r_in, width, arc_deg, droop, thick, seg=20, rows=4, z=0.0, front=FRONT):
    """Crescent brim on the front side."""
    verts, faces = [], []
    base_ang = math.atan2(front.y, front.x)
    half = math.radians(arc_deg) / 2
    for i in range(seg + 1):
        u = -1 + 2 * i / seg
        a = base_ang + u * half
        wmax = width * max(0.0, math.cos(u * math.pi / 2)) ** 0.7
        for j in range(rows + 1):
            t = j / rows
            r = r_in - 0.01 + t * (wmax + 0.01)
            verts.append((math.cos(a) * r, math.sin(a) * r, z - droop * t * t))
    for i in range(seg):
        for j in range(rows):
            a0 = i * (rows + 1) + j
            faces.append((a0, a0 + rows + 1, a0 + rows + 2, a0 + 1))
    ob = mesh_obj(name, verts, faces)
    add_mod(ob, 'SOLIDIFY', thickness=thick, offset=0.0, use_even_offset=True)
    apply_modifiers(ob)
    merge_doubles(ob, 1e-4)
    return ob


def build_heli_hat():
    seed(3)
    R = 0.45
    H = 0.40
    prof = []
    for i in range(11):
        a = (math.pi / 2) * i / 10
        prof.append((R * math.cos(a), H * math.sin(a) ** 0.92))
    prof = [(R * 1.02, -0.01), (R * 1.035, 0.012)] + prof[1:]
    cap = lathe_obj('cap', prof, seg=40, axis='Z')
    # puffy gores: bulge between seams
    def puff(c, n):
        az = math.atan2(c.y, c.x)
        g = (az + math.pi) * 4 / math.pi
        f = g - math.floor(g)
        h = max(0.0, c.z) / H
        return 0.016 * math.sin(math.pi * f) * math.sin(math.pi * min(1, h * 1.1)) ** 0.5
    displace(cap, puff)
    vis = visor('visor', R * 0.97, 0.2, 118, 0.03, 0.026, seg=18, rows=4, z=0.012)
    set_mask(vis, (1, 0, 0))
    set_mask(cap, (0, 0, 0))
    cap = join([cap, vis], 'cap')
    set_attr(cap, 'plastic', 0.0)
    stem = lathe_obj('stem', [(0.06, H - 0.03), (0.06, H + 0.005), (0.028, H + 0.02), (0.022, H + 0.1),
                              (0.034, H + 0.105), (0.034, H + 0.125), (0.0, H + 0.125)], seg=16)
    set_mask(stem, (0, 1, 0))
    set_attr(stem, 'plastic', 1.0)
    hz = H + 0.15
    hub = ellipsoid('hub', (0, 0, hz), (0.05, 0.05, 0.04), seg=16, rings=8)
    set_mask(hub, (0, 1, 0))
    blades = []
    for k, sgn in enumerate((1, -1)):
        n = 12
        pts = [Vector((sgn * (0.02 + 0.32 * i / (n - 1)), 0, hz)) for i in range(n)]
        rad = [0.022 + 0.056 * math.sin(math.pi * min(1.0, (i / (n - 1)) * 0.8 + 0.12)) ** 0.8 for i in range(n)]
        v, f, _, _ = sweep(pts, rad, 10, cap_end=True, round_cap=0.6, start_dir=(0, 0, 1),
                           aspect=(0.18, 1.0), twist=lambda i, s=sgn: s * math.radians(14) * (i / 11.0))
        b = mesh_obj('blade%d' % k, v, f)
        set_mask(b, (0, 0, float(k)))
        blades.append(b)
    prop = join([hub] + blades, 'propeller')
    set_attr(prop, 'plastic', 1.0)
    grp = BakeGroup('heli_hat', [Part(cap, rec_hat, ao_dist=0.12), Part(stem, rec_hat, ao_dist=0.05),
                                 Part(prop, rec_hat, ao_dist=0.05)], res=512, ao_amt=0.6).bake()
    finalize(grp, rough=0.6)
    set_origin(cap, (0, 0, 0))
    set_origin(stem, (0, 0, H))
    set_origin(prop, (0, 0, hz))
    return [cap, stem, prop]


# ---- 4. lollipop -------------------------------------------------------------------

LOLLI_C = 0.98


def rec_lollipop(nb, P, p):
    stick, _, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    q = nb.vsub(P, (0.0, 0.0, LOLLI_C))
    x, y, z = nb.sep(q)
    r = nb.vlen(nb.comb(x, z, 0.0))
    th = nb.math('ARCTAN2', z, x)
    band = nb.sin(nb.sub(nb.mul(th, 2.0), nb.mul(r, 46.0)))
    band = nb.add(band, nb.mul(nb.sub(B['bristle'], 0.5), 0.25))
    sw = nb.sstep(-0.12, 0.12, band)
    col = nb.mixc(sw, nb.rgb(C('#ff4d8d')), C('#fff3ec'))
    edge = nb.sstep(0.28, 0.0, nb.absf(band))
    col = nb.mixc(nb.mul(edge, 0.55), col, C('#e0306f'))
    col = nb.mixc(nb.mul(nb.sstep(0.2, 0.26, r), 0.7), col, C('#ff86b0'))          # soft outer ring
    col = nb.mixc(nb.mul(nb.sstep(0.05, 0.0, r), 0.6), col, C('#ff86b0'))          # centre dot
    stick_col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#fbf4e6'), C('#efe3cf'))
    col = nb.mixc(stick, col, stick_col)
    return finish(nb, P, dict(p, glint=1.0, glint_lo=0.86, contrast=0.55), col, gmask=nb.inv(stick))


def build_lollipop():
    seed(4)
    R = 0.28
    T = 0.05
    prof = [(0.0, T * 1.05)]
    for i in range(1, 7):
        rr = R * 0.86 * i / 6
        prof.append((rr, T * (1.05 - 0.15 * (i / 6) ** 2)))
    for i in range(1, 8):
        a = math.pi / 2 - math.pi * i / 8
        prof.append((R * 0.86 + R * 0.14 * math.cos(a) * 1.0, T * 0.9 * math.sin(a)))
    prof += [(rr, -h) for (rr, h) in reversed(prof[:7])]
    disc = lathe_obj('disc', prof, seg=32, axis='Y')
    disc.data.transform(Matrix.Translation((0, 0, LOLLI_C)))
    set_mask(disc, (0, 0, 0))
    stick = lathe_obj('stick', [(0.0, 0.0), (0.019, 0.0), (0.022, 0.008), (0.022, 0.4), (0.022, LOLLI_C - 0.05),
                                (0.0, LOLLI_C - 0.05)], seg=14)
    set_mask(stick, (1, 0, 0))
    ob = join([disc, stick], 'lollipop')
    grp = BakeGroup('lollipop', [Part(ob, rec_lollipop, dict(dab=6.0))], res=512, ao_amt=0.5).bake()
    finalize(grp, rough=0.45)
    return [ob]


# ---- 6. staph cluster ------------------------------------------------------------------

def rec_coccus(nb, P, p):
    """Golden staph: warm gold balls, darker division waist, soft lighter freckles. mask R = waist."""
    sept, _, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    sc = p.get('scale', 1.0)
    col = nb.rgb(C('#f0a536'))
    col = wash(nb, B, col, C('#ffd46e'), 0.45, 0.4, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#e8862e'), 0.3, 0.45, 0.8)
    fr = nb.voronoi(nb.vscale(P, 1.0 / sc), 7.0, 'F1', rand=0.8)
    dots = nb.mul(nb.sstep(0.2, 0.12, fr.outputs['Distance']), nb.sstep(0.55, 0.7, nb.sep(fr.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(dots, 0.5), col, C('#ffe39a'))
    col = nb.mixc(nb.mul(nb.sstep(0.25, 0.75, sept), 0.6), col, C('#c46a28'))
    return finish(nb, P, dict(p, glint=0.6, glint_lo=0.91), col, gmask=nb.inv(sept))


def coccus_mesh(name, center, r, rng, seg=14, rings=10, waist=True):
    ob = uvsphere(name, r, seg, rings)
    ax = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
    off = Vector((rng.uniform(-9, 9), rng.uniform(-9, 9), rng.uniform(-9, 9)))
    co = get_co(ob)
    sep_mask = np.zeros((len(co), 3))
    for i, c in enumerate(co):
        v = Vector(c)
        d = v.normalized()
        k = 1.0 + 0.05 * fbm(d * 2.0 + off, 2)
        w = 0.0
        if waist:
            w = math.exp(-(d.dot(ax) / 0.16) ** 2)
            k -= 0.07 * w
        co[i] = tuple(d * r * k)
        sep_mask[i, 0] = w
    set_co(ob, co)
    ob.data.transform(Matrix.Translation(Vector(center)))
    set_mask(ob, per_vertex=sep_mask)
    return ob


def build_staph():
    rng = seed(6)
    r = 0.3
    centers = [Vector((0, 0, 0))]
    while len(centers) < 9:
        best = None
        for _ in range(400):
            base = rng.choice(centers)
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
            c = base + d * (2 * r * 0.9)
            if min((c - o).length for o in centers) < 2 * r * 0.86:
                continue
            score = c.length + 0.35 * abs(c.y) + rng.uniform(0, 0.05)
            if best is None or score < best[0]:
                best = (score, c)
        centers.append(best[1])
    cm = sum(centers, Vector()) / len(centers)
    parts = []
    for i, c in enumerate(centers):
        rr = r * rng.uniform(0.9, 1.08)
        parts.append(coccus_mesh('c%d' % i, c - cm, rr, rng, waist=rng.random() < 0.55))
    staph = join(parts, 'staph')
    single = coccus_mesh('coccus', (0, 0, 0), 0.35, rng, seg=22, rings=14, waist=True)
    grp = BakeGroup('staph', [Part(staph, rec_coccus, ao_dist=0.25), Part(single, rec_coccus, ao_dist=0.25)],
                    res=512, ao_amt=0.75, ao_tint=(0.55, 0.25, 0.3)).bake()
    finalize(grp, rough=0.6)
    return [staph, single]


# ---- 7. rod bacillus ---------------------------------------------------------------

def rec_rod(nb, P, p):
    """Minty bacillus with painted ring bands and soft spots; pale yellow pili. mask R = pili."""
    pil, _, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    x, y, z = nb.sep(P)
    col = nb.rgb(C('#7fcf8c'))
    col = wash(nb, B, col, C('#bfe89b'), 0.45, 0.4, 0.8)
    col = nb.mixc(nb.mul(nb.sstep(0.62, 0.95, nb.absf(x)), 0.55), col, C('#57b3a0'))      # teal ends
    rings = nb.sstep(0.55, 0.8, nb.sin(nb.add(nb.mul(x, 7.5), nb.mul(nb.sub(B['r'], 0.5), 0.8))))
    col = nb.mixc(nb.mul(rings, 0.4), col, C('#4f9c6c'))
    sp = nb.voronoi(nb.vadd(P, (2.0, 1.0, 3.0)), 3.2, 'F1', rand=0.9)
    spots = nb.mul(nb.sstep(0.24, 0.16, sp.outputs['Distance']), nb.sstep(0.5, 0.6, nb.sep(sp.outputs['Color'])[1]))
    col = nb.mixc(nb.mul(spots, 0.5), col, C('#4e9466'))
    col = nb.mixc(pil, col, nb.mixc(nb.mrange(B['low'], 0.3, 0.7), C('#efe7a2'), C('#d9e48e')))
    return finish(nb, P, dict(p, glint=0.45, glint_lo=0.92), col, gmask=nb.inv(pil))


def capsule_x(name, length, radius, seg=24, cap_rings=6, body_rings=10):
    half = length / 2 - radius
    prof = []
    for i in range(cap_rings + 1):
        a = -math.pi / 2 + (math.pi / 2) * i / cap_rings
        prof.append((radius * math.cos(a), -half + radius * math.sin(a)))
    for i in range(1, body_rings):
        prof.append((radius, -half + 2 * half * i / body_rings))
    for i in range(cap_rings + 1):
        a = (math.pi / 2) * i / cap_rings
        prof.append((radius * math.cos(a), half + radius * math.sin(a)))
    return lathe_obj(name, prof, seg=seg, axis='X')


def hairs(name, bvh, center, rng, count, length=(0.12, 0.22), r0=0.018, sides=4, npts=4, bend=0.4,
          dirs=None, filt=None):
    V, F, U = [], [], []
    made = 0
    tries = 0
    while made < count and tries < count * 20:
        tries += 1
        d = dirs[made] if dirs else Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        p0, n0 = surface_point(bvh, center, d)
        if filt and not filt(p0, n0):
            continue
        L = rng.uniform(*length)
        side = any_perp(n0)
        side = Quaternion(n0, rng.uniform(0, TAU)) @ side
        pts = []
        for i in range(npts):
            t = i / (npts - 1)
            pts.append(p0 - n0 * r0 * 1.5 + n0 * (L * t) + side * (bend * L * t * t))
        rad = [r0 * (1 - 0.6 * i / (npts - 1)) for i in range(npts)]
        v, f, _, _ = sweep(pts, rad, sides, cap_end=True, round_cap=0.8)
        off = len(V)
        V.extend(v)
        F.extend([tuple(i + off for i in face) for face in f])
        U.extend(SWEEP_INFO['uv'])
        made += 1
    return mesh_obj(name, V, F, uvs=U)


def build_rod():
    rng = seed(7)
    body = capsule_x('rodbody', 2.0, 0.42, seg=24, cap_rings=6, body_rings=12)
    def bend(c):
        k = c.x / 1.0
        return Vector((c.x, c.y + 0.0, c.z + 0.07 * (1 - k * k)))
    warp(body, bend)
    displace(body, lambda c, n: 0.02 * fbm(c * 1.5 + Vector((4, 2, 9)), 2))
    set_mask(body, (0, 0, 0))
    bvh = bvh_of(body)
    pili = hairs('pili', bvh, Vector((0, 0, 0)), rng, 40, length=(0.14, 0.24), r0=0.03, sides=5, npts=4)
    set_mask(pili, (1, 0, 0))
    rod = join([body, pili], 'rod')
    grp = BakeGroup('rod', [Part(rod, rec_rod, ao_dist=0.2)], res=512, ao_amt=0.65, ao_tint=(0.3, 0.42, 0.5)).bake()
    finalize(grp, rough=0.65)
    return [rod]


# ---- 8. spirochete ------------------------------------------------------------------

def rec_spiro(nb, P, p):
    """Candy-striped teal corkscrew. mask = (u along body, cos, sin of tube angle)."""
    u, c, s = nb.mask_rgb()
    B = brush(nb, P, p)
    ang = nb.math('ARCTAN2', s, c)
    stripes = nb.sin(nb.add(nb.mul(ang, 2.0), nb.mul(u, 70.0)))
    stripes = nb.add(stripes, nb.mul(nb.sub(B['bristle'], 0.5), 0.3))
    col = nb.rgb(C('#3fb6c9'))
    col = wash(nb, B, col, C('#6fd6c4'), 0.4)
    col = nb.mixc(nb.sstep(0.25, 0.45, stripes), col, C('#b8f2f0'))
    col = nb.mixc(nb.mul(nb.sstep(0.8, 0.95, nb.sin(nb.mul(u, 2 * math.pi * 11.0))), 0.35), col, C('#2585a0'))
    ends = nb.math('MAXIMUM', nb.sstep(0.05, 0.0, u), nb.sstep(0.95, 1.0, u))
    col = nb.mixc(nb.mul(ends, 0.6), col, C('#f28bb5'))
    return finish(nb, P, dict(p, glint=0.6, glint_lo=0.92), col)


def build_spirochete():
    seed(8)
    L, Rc, rt, turns = 4.0, 0.5, 0.18, 3.5
    n = 150
    pts, rad = [], []
    for i in range(n):
        t = i / (n - 1)
        x = -L / 2 + 0.22 + (L - 0.44) * t
        a = TAU * turns * t
        env = min(1.0, t / 0.08, (1 - t) / 0.08)
        rc = Rc * (0.35 + 0.65 * smoothstep(0, 1, min(1.0, t / 0.12, (1 - t) / 0.12)))
        pts.append(Vector((x, rc * math.cos(a), rc * math.sin(a))))
        rad.append(rt * (0.55 + 0.45 * smoothstep(0, 1, env)))
    v, f, ring, us = sweep(pts, rad, 10, cap_start=True, cap_end=True, round_cap=1.0)
    th = SWEEP_INFO['theta']
    ob = mesh_obj('spirochete', v, f)
    mask = np.array([[us[i], math.cos(th[i]) * 0.5 + 0.5, math.sin(th[i]) * 0.5 + 0.5] for i in range(len(v))])
    mask[:, 1:] = mask[:, 1:] * 2 - 1
    set_mask(ob, per_vertex=mask)
    grp = BakeGroup('spirochete', [Part(ob, rec_spiro, dict(dab=4.0), ao_dist=0.3)], res=512, ao_amt=0.6,
                    ao_tint=(0.3, 0.35, 0.6)).bake()
    finalize(grp, rough=0.55)
    return [ob]


# ---- 17. platelet -----------------------------------------------------------------------

def rec_platelet(nb, P, p):
    """Peach plate, lighter rim, lilac centre with a cluster of purple granule dots."""
    B = brush(nb, P, p)
    x, y, z = nb.sep(P)
    r = nb.vlen(nb.comb(x, z, 0.0))
    col = nb.rgb(C('#f6c3a1'))
    col = wash(nb, B, col, C('#ffd9c0'), 0.5)
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.mrange(r, 0.2, 0.28), 0.15, 0.3), 0.7), col, C('#fff0e2'))
    center = dab_mask(nb, B, nb.mrange(nb.add(r, nb.mul(nb.sub(B['low'], 0.5), 0.06)), 0.17, 0.09), 0.2, 0.3)
    col = nb.mixc(nb.mul(center, 0.75), col, C('#d6a3dc'))
    gv = nb.voronoi(P, 30.0, 'F1', rand=0.8)
    dots = nb.mul(nb.sstep(0.3, 0.2, gv.outputs['Distance']), nb.sstep(0.35, 0.5, nb.sep(gv.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(dots, nb.mul(center, 0.95)), col, C('#7a3a9c'))
    return finish(nb, P, dict(p, glint=0.4, glint_lo=0.93), col)


def build_platelet():
    seed(17)
    ob = uvsphere('platelet', 1.0, 32, 12)
    ob.data.transform(Matrix.Rotation(math.radians(90), 4, 'X'))   # poles on the disc faces, rings along the rim
    off = Vector((3.1, 7.2, 1.5))
    pods = [0.3, 1.9, 3.2, 4.6, 5.5]

    def shape(c):
        d = c.normalized()
        ang = math.atan2(d.z, d.x)
        pod = sum(math.exp(-(math.atan2(math.sin(ang - a), math.cos(ang - a)) / 0.28) ** 2) for a in pods)
        rim = 0.27 * (1 + 0.08 * math.sin(3 * ang + 0.5) + 0.04 * math.sin(5 * ang + 2) + 0.03 * fbm(d * 2 + off, 2)
                      + 0.14 * pod * (1 - abs(d.y)) ** 2)
        th = 0.085 * (1 + 0.18 * fbm(d * 3 + off, 2))
        y = d.y * th
        return Vector((d.x * rim, y, d.z * rim))
    warp(ob, shape)
    set_smooth(ob)
    grp = BakeGroup('platelet', [Part(ob, rec_platelet, dict(dab=9.0))], res=256, ao_amt=0.5).bake()
    finalize(grp, rough=0.65)
    return [ob]


# ---- 15. glucose crystal block ---------------------------------------------------------------

def rec_glucose(nb, P, p):
    """Painted sugar cube: flat cream facets (top light / left mid / right warm shadow like the UI icon),
    soft crystal patches, sugar-grain sparkles, painted light edges, warm inner glow."""
    B = brush(nb, P, p)
    N = nb.geom().outputs['Normal']
    nx, ny, nz = nb.sep(N)
    fid = nb.add(nb.add(nb.math('ROUND', nb.mul(nx, 3.0)), nb.mul(nb.math('ROUND', nb.mul(ny, 3.0)), 9.0)),
                 nb.mul(nb.math('ROUND', nb.mul(nz, 3.0)), 81.0))
    fv = _hash(nb, fid, 3.3)
    cv = nb.voronoi(nb.warp(P, 0.04, 3.0), 5.0, 'F1')
    cr = nb.sep(cv.outputs['Color'])[0]
    col = nb.mixc(nb.mul(fv, 0.6), C('#f8ead0'), C('#e6c48e'))
    # sugar crystals: a mosaic of chunky grains, each its own value, with soft warm gaps
    Pg = nb.warp(P, 0.03, 4.0)
    gc = nb.voronoi(Pg, 8.0, 'F1')
    gval = nb.sep(gc.outputs['Color'])[0]
    col = nb.mixc(nb.mul(gval, 0.55), col, C('#fffbf2'))
    gap = nb.sstep(0.07, 0.025, nb.voronoi(Pg, 8.0, 'DISTANCE_TO_EDGE').outputs['Distance'])
    col = nb.mixc(nb.mul(dab_mask(nb, B, gap, 0.15, 0.2), 0.22), col, C('#c9a47a'))
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.sstep(0.45, 0.85, cr), 0.15, 0.3), 0.3), col, C('#fff1d6'))
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#dcb47a'), 0.35, 0.5, 0.85)
    gv = nb.voronoi(P, 16.0, 'F1')
    grain = nb.mul(nb.sstep(0.16, 0.08, gv.outputs['Distance']), nb.sstep(0.7, 0.74, nb.sep(gv.outputs['Color'])[1]))
    col = nb.mixc(nb.mul(grain, 0.6), col, (1.0, 1.0, 1.0))
    col = nb.mixc(nb.mul(grain, nb.sstep(0.9, 0.95, nb.sep(gv.outputs['Color'])[2])), col, C('#cdb48c'))
    spark = nb.mul(nb.sstep(0.09, 0.03, cv.outputs['Distance']), nb.sstep(0.8, 0.84, cr))
    col = nb.mixc(spark, col, (1.0, 1.0, 1.0))
    pt = nb.sstep(0.5, 0.56, nb.pointiness())
    col = nb.mixc(nb.mul(pt, 0.5), col, C('#fffaf0'))
    em = nb.mixc(nb.mul(nb.sstep(0.3, 0.9, cr), 0.6), C('#1e1206'), C('#4a2a0c'))
    em = nb.mixc(nb.math('MAXIMUM', spark, nb.mul(grain, 0.5)), em, C('#ffe6a0'))
    return finish(nb, P, dict(p, contrast=0.9, bands=3, band=0.75, shadow=(0.6, 0.5, 0.7), core=0.06,
                              hi_mul=(1.06, 1.04, 1.0)), col, emit=em)


def build_glucose_block():
    rng = seed(15)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.08, segments=2, affect='EDGES', profile=0.5)
    big = sorted(bm.faces[:], key=lambda f: -f.calc_area())[:6]
    res = bmesh.ops.poke(bm, faces=big)
    for v in res['verts']:
        n = Vector([round(a * 2) for a in v.co])
        v.co = v.co + n * rng.uniform(0.015, 0.03) + Vector([0 if n[i] else rng.uniform(-0.05, 0.05) for i in range(3)])
    for _ in range(2):
        corner = Vector([rng.choice((-1, 1)) * 0.5 for _ in range(3)])
        nrm = (corner.normalized() + Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3),
                                             rng.uniform(-0.3, 0.3)))).normalized()
        dist = corner.dot(nrm) - rng.uniform(0.1, 0.14)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        r = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=nrm * dist, plane_no=nrm, clear_outer=True)
        edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = bm_obj('glucose', bm, smooth=False)
    set_smooth(ob, sharp_angle=35)
    co = get_co(ob)
    ext = co.max(0) - co.min(0)
    set_co(ob, (co - (co.max(0) + co.min(0)) / 2) / ext.max())
    grp = BakeGroup('glucose_block', [Part(ob, rec_glucose, dict(dab=4.0), ao_dist=0.12)], res=512, ao_amt=0.4,
                    emit=True, uv_angle=40.0).bake()
    finalize(grp, rough=0.5, emissive_strength=1.0)
    return [ob]


# ---------------------------------------------------------------------------
# more shared recipes
# ---------------------------------------------------------------------------

def _val(nb, v, kind):
    return v


def combine(nb, layers, base_bump):
    """layers: list of (result_dict, mask_socket_or_None). First is the base.
    Heights are rescaled so a single bump amplitude (max) can be used."""
    bmax = max(r.get('bump', 0.0) for r, _ in layers) or 1e-6
    out = {}
    for i, (r, m) in enumerate(layers):
        h = r.get('height', 0.0)
        k = r.get('bump', 0.0) / bmax
        h = nb.mul(h, k) if isinstance(h, bpy.types.NodeSocket) else h * k
        col = r.get('color', (0.8, 0.8, 0.8))
        rough = r.get('rough', 0.5)
        emit = r.get('emit', (0.0, 0.0, 0.0))
        alpha = r.get('alpha', 1.0)
        metal = r.get('metal', 0.0)
        aow = r.get('aow', 1.0)
        if i == 0:
            out = dict(color=col, rough=rough, height=h, emit=emit, alpha=alpha, metal=metal, aow=aow)
        else:
            out['color'] = nb.mixc(m, out['color'], col)
            out['emit'] = nb.mixc(m, out['emit'], emit)
            for key, v in (('rough', rough), ('height', h), ('alpha', alpha), ('metal', metal), ('aow', aow)):
                out[key] = nb.lerp(out[key], v, m)
    out['bump'] = bmax
    return out


def rec_combo(nb, P, p):
    """p['subs'] = [(recipe, params), ...]; layer i>0 is selected by mask channel i-1
    (mask attribute p.get('mask','mask'): R,G,B then mask2 R,G,B)."""
    chans = list(nb.mask_rgb('mask')) + list(nb.mask_rgb('mask2'))
    layers = []
    for i, (rec, prm) in enumerate(p['subs']):
        r = rec(nb, P, prm)
        layers.append((r, None if i == 0 else chans[i - 1]))
    return combine(nb, layers, 0)


def rec_tumor(nb, P, p):
    """Storybook villain flesh: deep violet with plum washes, a few glowing magenta cracks, candy-pink pustules,
    raised berry veins, pale bone spikes, yellow slit eyes.
    mask R pustule, G vein, B spike/bone; mask2 R eye, G glow boost."""
    pus, vein, spike = nb.mask_rgb()
    eye, boost, _ = nb.mask_rgb('mask2')
    B = brush(nb, P, p)
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    col = nb.rgb(C(p.get('base', '#4e2468')))
    col = wash(nb, B, col, C(p.get('wash1', '#7a3384')), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#2f1442'), 0.45, 0.45, 0.85)
    # soft lighter lumps (painted "form" spots)
    lump = nb.inv(nb.sstep(0.0, 0.55, nb.voronoi(nb.warp(Ps, 0.2, 1.5), 3.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']))
    col = nb.mixc(nb.mul(dab_mask(nb, B, lump, 0.2, 0.3), 0.35), col, C('#8d58a6'))
    # sparse glowing spots (round, painted: dark halo, hot body, pale centre) instead of a crack network
    sv = nb.voronoi(nb.warp(Ps, 0.12, 2.0), p.get('spot_scale', 3.2), 'F1', rand=0.85)
    sd = sv.outputs['Distance']
    pick = nb.sstep(0.6, 0.64, nb.sep(sv.outputs['Color'])[0])
    sd = nb.add(sd, nb.mul(nb.sub(B['r'], 0.5), 0.03))
    crack = nb.mul(nb.mul(nb.sstep(0.2, 0.16, sd), pick), p.get('crack', 1.0))
    halo = nb.mul(nb.mul(nb.sstep(0.29, 0.21, sd), pick), p.get('crack', 1.0))
    core_ = nb.mul(nb.sstep(0.1, 0.05, sd), crack)
    col = nb.mixc(nb.mul(halo, 0.7), col, C('#2a0f3c'))
    col = nb.mixc(crack, col, C('#ff4fb4'))
    col = nb.mixc(core_, col, C('#ffc2e6'))
    hot = C('#ff2e9a')
    gl = p.get('glow', 1.0)
    em = nb.mixc(nb.mul(crack, 0.9 * gl), (0, 0, 0), hot)
    em = nb.mixc(core_, em, nb.mixc(0.6 * gl, (0, 0, 0), C('#ff9ad6')))
    # pustules
    pcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#ff6fb5'), C('#ff9ccb'))
    col = nb.mixc(pus, col, pcol)
    em = nb.mixc(pus, em, nb.mixc(0.5, (0, 0, 0), C('#ff3fa0')))
    # veins
    col = nb.mixc(vein, col, C('#c42d7e'))
    em = nb.mixc(nb.mul(vein, 0.3 * gl), em, hot)
    # spikes / bone tips
    col = nb.mixc(spike, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#e9d7ee'), C('#f7ecdf')))
    em = nb.mixc(spike, em, (0, 0, 0))
    gmask = nb.math('MAXIMUM', pus, eye)
    if 'eye_c' in p:
        q = nb.vsub(P, p['eye_c'])
        qx, qy, qz = nb.sep(q)
        slit = nb.mul(nb.inv(nb.sstep(0.016, 0.03, nb.absf(qx))), nb.sstep(0.0, -0.05, qy))
        rr = nb.vlen(nb.comb(qx, 0.0, qz))
        iris = nb.mul(nb.inv(nb.sstep(0.1, 0.13, rr)), nb.sstep(0.0, -0.06, qy))
        ecol = nb.mixc(iris, C('#fff3c4'), C('#ffd23a'))
        ecol = nb.mixc(nb.mul(nb.sstep(0.07, 0.11, rr), iris), ecol, C('#f29a1e'))
        ecol = nb.mixc(slit, ecol, C('#1a0a12'))
        col = nb.mixc(eye, col, ecol)
        eem = nb.mixc(slit, nb.mixc(iris, (0.05, 0.04, 0.0), C('#ffb000')), (0, 0, 0))
        em = nb.mixc(eye, em, nb.mixc(0.5, (0, 0, 0), eem))
    em = nb.mixc(boost, em, nb.mixc(0.5, em, hot))
    return finish(nb, P, dict(p, glint=0.85, glint_lo=0.9), col, emit=em, gmask=gmask, aow=nb.inv(nb.mul(crack, 0.8)))


def rec_fat(nb, P, p):
    """Buttery fat: yellow globules, cream highlights, orange shadow washes, a few red capillary squiggles."""
    B = brush(nb, P, p)
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    col = nb.rgb(C('#f5c446'))
    col = wash(nb, B, col, C('#ffe28c'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#ee9b34'), 0.4, 0.45, 0.85)
    blob = nb.inv(nb.sstep(0.05, 0.42, nb.voronoi(nb.warp(Ps, 0.15, 2.0), 2.6, 'SMOOTH_F1', smooth=0.7).outputs['Distance']))
    col = nb.mixc(nb.mul(dab_mask(nb, B, blob, 0.18, 0.3), 0.4), col, C('#fff0b4'))
    wn = nb.nfac(nb.warp(Ps, 0.25, 2.0), 1.8, 2)
    capi = nb.mul(nb.sstep(0.955, 0.985, nb.inv(nb.mul(nb.absf(nb.sub(wn, 0.5)), 2.0))),
                  nb.sstep(0.5, 0.62, nb.nfac(nb.vadd(Ps, (4, 4, 1)), 1.6, 2)))
    col = nb.mixc(nb.mul(capi, p.get('capi', 0.8)), col, C('#d8443a'))
    return finish(nb, P, dict(p, glint=0.45, glint_lo=0.92, shadow=(0.62, 0.44, 0.62)), col)


def rec_bone(nb, P, p):
    B = brush(nb, P, p)
    sc = p.get('scale', 1.0)
    col = nb.rgb(C('#f2e4c2'))
    col = wash(nb, B, col, C('#fff7e2'), 0.5)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#dcc39a'), 0.35, 0.5, 0.85)
    pv = nb.voronoi(nb.vscale(P, 1.0 / sc), 9.0, 'F1', rand=0.9)
    pits = nb.mul(nb.sstep(0.14, 0.08, pv.outputs['Distance']), nb.sstep(0.7, 0.8, nb.sep(pv.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(pits, 0.5), col, C('#b89a70'))
    return finish(nb, P, dict(p, shadow=(0.66, 0.56, 0.78)), col)


def rec_tendon(nb, P, p):
    ax = p.get('axis', 'Z')
    d = {'X': (1.0, 0.0, 0.0), 'Y': (0.0, 1.0, 0.0), 'Z': (0.0, 0.0, 1.0)}[ax]
    pp = dict(p, sdir=d, sdir2=d, stretch=9.0)
    B = brush(nb, P, pp)
    col = nb.rgb(C('#f1c7b6'))
    col = wash(nb, B, col, C('#fde5d8'), 0.5)
    stripes = nb.mrange(B['bristle'], 0.6, 0.9)
    col = nb.mixc(nb.mul(stripes, 0.45), col, C('#d48f86'))
    return finish(nb, P, pp, col)


def assign_faces(ob, attr, channel, mat_index, thresh=0.5):
    """Tag faces (by vertex mask channel) for material slot mat_index; stored in a 'matid' face attribute."""
    m = get_mask(ob, attr)[:, channel]
    me = ob.data
    a = me.attributes.get('matid') or me.attributes.new('matid', 'INT', 'FACE')
    vals = [0] * len(me.polygons)
    a.data.foreach_get('value', vals)
    for poly in me.polygons:
        if np.mean([m[v] for v in poly.vertices]) > thresh:
            vals[poly.index] = mat_index
    a.data.foreach_set('value', vals)


def finalize_multi(grp, specs):
    """specs: list of (suffix, mat_kwargs). Material slot i of every part = specs[i]."""
    mats = [final_material('M_%s%s' % (grp.name, suf), grp, **kw) for suf, kw in specs]
    for p in grp.parts:
        me = p.ob.data
        att = me.attributes.get('matid')
        idx = [0] * len(me.polygons)
        if att is not None:
            att.data.foreach_get('value', idx)
        old = list(me.materials)
        me.materials.clear()
        for m in mats:
            me.materials.append(m)
        for poly, i in zip(me.polygons, idx):
            poly.material_index = i
        for m in old:
            if m and m.users == 0:
                bpy.data.materials.remove(m)
    return mats


def on_surface(bvh, center, d, embed=0.0):
    p, n = surface_point(bvh, center, d)
    return p - n * embed, n


def surface_walk(bvh, center, d0, length, npts, rng, kappa=3.0, lift=0.0):
    """Random meandering path over a closed surface; returns points and normals."""
    p0, n0 = surface_point(bvh, center, d0)
    head = (Quaternion(n0, rng.uniform(0, TAU)) @ any_perp(n0)).normalized()
    pts, nrm = [], []
    dcur = (p0 - center).normalized()
    step = length / (npts - 1)
    k = rng.uniform(-kappa, kappa)
    for i in range(npts):
        ps, ns = surface_point(bvh, center, dcur)
        pts.append(ps + ns * lift)
        nrm.append(ns)
        axis = dcur.cross(head)
        if axis.length < 1e-6:
            axis = any_perp(dcur)
        dist = max(0.2, (ps - center).length)
        dcur = (Quaternion(axis.normalized(), step / dist) @ dcur).normalized()
        if rng.random() < 0.15:
            k = rng.uniform(-kappa, kappa)
        head = Quaternion(dcur, k * step) @ head
        head = (head - dcur * head.dot(dcur)).normalized()
    return pts, nrm


def bumps_on(bvh, center, rng, count, rad=(0.05, 0.1), embed=0.45, seg=8, rings=5, filt=None, dirs=None):
    """Small half-embedded spheres (pustules etc.) as one mesh."""
    objs = []
    tries = 0
    while len(objs) < count and tries < count * 30:
        tries += 1
        d = dirs[len(objs)] if dirs else Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        p, n = surface_point(bvh, center, d)
        if filt and not filt(p, n):
            continue
        r = rng.uniform(*rad)
        objs.append(ellipsoid('bump', p - n * r * embed, (r, r, r * 0.85), rot_between((0, 0, 1), n), seg, rings))
    return join(objs)


def mirror_x(ob, name):
    """Duplicate an object mirrored across X (location mirrored too)."""
    me = ob.data.copy()
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    me.name = name
    o2 = link(bpy.data.objects.new(name, me))
    o2.location = Vector((-ob.location.x, ob.location.y, ob.location.z))
    return o2


# ---- 9. carcino-crab ------------------------------------------------------------------------

def leg_path(hip, knee, tip, n=12):
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = hip.lerp(knee, t)
        b = knee.lerp(tip, t)
        pts.append(a.lerp(b, t))
    return pts


def teeth_row(name, base_pts, direction, length, r0, sides=5):
    objs = []
    for i, bp in enumerate(base_pts):
        bp = Vector(bp)
        L = length * (0.75 + 0.5 * ((i * 37) % 7) / 7.0)
        v, f, _, _ = sweep([bp - direction * r0, bp + direction * L * 0.5, bp + direction * L],
                           [r0, r0 * 0.6, r0 * 0.15], sides, cap_end=True, round_cap=0.4)
        objs.append(mesh_obj(name + str(i), v, f))
    return join(objs)


def crab_claw(rng, side=1):
    s = side
    S = Vector((0.78 * s, -0.12, 0.02))
    E = Vector((1.05 * s, -0.24, 0.24))
    W = Vector((1.24 * s, -0.28, 0.3))
    C = Vector((1.55 * s, -0.3, 0.34))
    pieces = [capsule('merus', S, E, 0.18, 0.16, sides=12), capsule('carpus', E, W, 0.16, 0.2, sides=12),
              ellipsoid('palm', C + Vector((0.06 * s, 0, 0)), (0.5, 0.35, 0.39), rot_between((1, 0, 0), (s, -0.05, 0.1)))]
    for k in range(6):
        d = Vector((rng.uniform(-0.6, 0.6) * s, rng.uniform(-0.3, 0.6), rng.uniform(0.4, 1))).normalized()
        pieces.append(ellipsoid('lump', C + Vector((d.x * 0.34, d.y * 0.22, d.z * 0.3)), (0.13, 0.13, 0.11)))
    # fixed finger (pollex), lower
    fp = [C + Vector((0.36 * s, 0, -0.15)), C + Vector((0.62 * s, 0, -0.16)), C + Vector((0.84 * s, 0, -0.08)),
          C + Vector((0.98 * s, 0, 0.06))]
    v, f, _, _ = sweep(fp, [0.19, 0.15, 0.1, 0.035], 10, cap_end=True, round_cap=0.5, aspect=(1.0, 0.75))
    pieces.append(mesh_obj('pollex', v, f))
    claw = union_remesh('claw', pieces, voxel=0.018, smooth_iter=4, smooth=0.5)
    displace(claw, lambda c, n: 0.02 * fbm(c * 5 + Vector((s * 3, 1, 2)), 2))
    decimate_to(claw, 1150)
    set_mask(claw, (0, 0, 0))
    # spikes on top of the palm & arm
    spikes = []
    bvh = bvh_of(claw)
    for k in range(7):
        t = k / 6
        base = S.lerp(C, 0.25 + 0.75 * t) + Vector((0, rng.uniform(-0.05, 0.05), 0.0))
        p, n = surface_point(bvh, base, Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.2, 0.4), 1)).normalized())
        L = rng.uniform(0.08, 0.16)
        v, f, _, _ = sweep([p - n * 0.03, p + n * L * 0.6, p + n * L + Vector((s * 0.03, 0, 0))],
                           [0.035, 0.022, 0.006], 5, cap_end=True, round_cap=0.3)
        spikes.append(mesh_obj('sp', v, f))
    sp = join(spikes)
    set_mask(sp, (0, 0, 1))
    teeth = teeth_row('t', [fp[1] + Vector((0, 0, 0.09)), fp[2] + Vector((0, 0, 0.075)), fp[2].lerp(fp[3], 0.5) + Vector((0, 0, 0.05))],
                      Vector((0, 0, 1)), 0.1, 0.036)
    set_mask(teeth, (0, 0, 1))
    claw = join([claw, sp, teeth], 'claw_%s' % ('L' if s > 0 else 'R'))
    # movable jaw (dactyl), upper; hinge at top of palm end
    H = C + Vector((0.38 * s, 0.0, 0.2))
    dp = [H, H + Vector((0.3 * s, 0, 0.1)), H + Vector((0.56 * s, 0, 0.05)), H + Vector((0.76 * s, 0, -0.1))]
    v, f, _, _ = sweep(dp, [0.16, 0.13, 0.09, 0.032], 10, cap_end=True, round_cap=0.5, cap_start=True,
                       aspect=(1.0, 0.75))
    jaw = mesh_obj('pincer', v, f)
    displace(jaw, lambda c, n: 0.012 * fbm(c * 8, 2))
    set_mask(jaw, (0, 0, 0))
    jt = teeth_row('jt', [dp[1] + Vector((0, 0, -0.085)), dp[2] + Vector((0, 0, -0.065)), dp[2].lerp(dp[3], 0.5) + Vector((0, 0, -0.045))],
                   Vector((0, 0, -1)), 0.09, 0.034)
    set_mask(jt, (0, 0, 1))
    pincer = join([jaw, jt], 'pincer_%s' % ('L' if s > 0 else 'R'))
    return claw, pincer, S, H


def build_crab():
    rng = seed(9)
    pieces = [ellipsoid('shell', (0, 0, 0.0), (1.0, 0.74, 0.42), seg=32, rings=16),
              ellipsoid('belly', (0, 0.02, -0.12), (0.84, 0.62, 0.27), seg=24, rings=12)]
    for s in (1, -1):
        pieces.append(ellipsoid('brow', (0.3 * s, -0.56, 0.2), (0.26, 0.16, 0.13),
                                Quaternion((0, 1, 0), math.radians(-18 * s))))
    tum = []
    for d in fib_sphere(60, 0.15, rng):
        if d.z < 0.05 or math.degrees(d.angle(FRONT)) < 50 or rng.random() < 0.55:
            continue
        r = rng.uniform(0.1, 0.24)
        c = Vector((d.x * 0.95, d.y * 0.7, d.z * 0.42))
        tum.append((c, r))
        pieces.append(ellipsoid('tumor', c, (r, r, r * 0.8), seg=14, rings=8))
    # rim spikes
    for k in range(9):
        a = math.radians(200 + 140 * k / 8)
        d = Vector((math.cos(a), math.sin(a) * 0.74 + 0.0, 0.0))
        base = Vector((d.x * 0.92, -abs(d.y) * 0.0 + math.sin(a) * 0.7, 0.05))
        tip = base + Vector((d.x, math.sin(a), 0.25)).normalized() * rng.uniform(0.18, 0.3)
        v, f, _, _ = sweep([base * 0.95, base.lerp(tip, 0.5), tip], [0.09, 0.05, 0.012], 7, cap_end=True,
                           round_cap=0.3)
        pieces.append(mesh_obj('spike', v, f))
    car = union_remesh('carapace', pieces, voxel=0.022, smooth_iter=4, smooth=0.5)
    displace(car, lambda c, n: 0.03 * fbm(c * 3.2 + Vector((1, 2, 3)), 3) * (1 - 0.6 * front_weight(c, 25, 45)))
    decimate_to(car, 3000)
    set_smooth(car)
    set_mask(car, (0, 0, 0))
    bvh = bvh_of(car)
    pus = bumps_on(bvh, Vector((0, 0, -0.1)), rng, 16, rad=(0.045, 0.1), embed=0.4,
                   filt=lambda p, n: n.z > 0.15 and math.degrees((p - Vector((0, 0, 0))).angle(FRONT)) > 38)
    set_mask(pus, (1, 0, 0))
    car = join([car, pus], 'carapace')
    claw_L, pincer_L, SL, HL = crab_claw(rng, 1)
    claw_R, pincer_R, SR, HR = crab_claw(rng, -1)
    legs = []
    for side, tag in ((1, 'L'), (-1, 'R')):
        for i, y in enumerate((-0.28, 0.06, 0.38)):
            hip = Vector((0.62 * side, y, -0.16))
            knee = Vector((1.15 * side, y * 1.25 - 0.04, 0.3))
            tip = Vector((1.5 * side, y * 1.45, -0.74))
            pts = leg_path(hip, knee, tip, 13)
            rad = []
            for k in range(13):
                t = k / 12
                rr = 0.105 * (1 - t) + 0.02 * t
                rr *= 1 + 0.28 * math.exp(-((t - 0.36) / 0.06) ** 2) + 0.2 * math.exp(-((t - 0.68) / 0.05) ** 2)
                rad.append(rr)
            v, f, _, _ = sweep(pts, rad, 8, cap_end=True, round_cap=0.4, cap_start=True)
            lg = mesh_obj('leg_%s%d' % (tag, i + 1), v, f)
            displace(lg, lambda c, n: 0.008 * fbm(c * 9, 2))
            m = np.zeros((len(lg.data.vertices), 3))
            co = get_co(lg)
            for vi, c in enumerate(co):
                if (Vector(c) - tip).length < 0.22:
                    m[vi, 2] = 1.0
            set_mask(lg, per_vertex=m)
            legs.append((lg, hip))
    eyes = []
    for side, tag in ((1, 'L'), (-1, 'R')):
        p0, n0 = surface_point(bvh, Vector((0, 0, 0)), Vector((0.32 * side, -0.85, 0.55)).normalized())
        top = p0 + Vector((0.1 * side, -0.1, 0.5))
        pts = [p0 - n0 * 0.05, p0.lerp(top, 0.35) + Vector((0.03 * side, 0, 0)), p0.lerp(top, 0.7), top]
        v, f, _, _ = sweep(pts, [0.07, 0.055, 0.05, 0.05], 8, cap_end=False)
        stalk = mesh_obj('stalk', v, f)
        set_mask(stalk, (0, 0, 0))
        ec = top + Vector((0, -0.03, 0.1))
        ball = ellipsoid('eye', ec, (0.165, 0.15, 0.16), seg=16, rings=10)
        set_mask(ball, (0, 0, 0))
        set_mask(ball, (1, 0, 0), name='mask2')
        lid = ellipsoid('lid', ec + Vector((0, 0.03, 0.045)), (0.18, 0.165, 0.135),
                        Quaternion((0, 1, 0), math.radians(-22 * side)) @ Quaternion((1, 0, 0), math.radians(25)),
                        seg=14, rings=7)
        # keep only the upper/back half of the lid
        bm = bmesh.new()
        bm.from_mesh(lid.data)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=ec + Vector((0, 0, 0.02)),
                               plane_no=Vector((0.25 * side, 0.3, -1)).normalized(), clear_outer=True)
        bm.to_mesh(lid.data)
        bm.free()
        set_mask(lid, (0, 0, 0))
        eye = join([stalk, ball, lid], 'eyestalk_%s' % tag)
        eyes.append((eye, p0, ec))
    for o in [claw_L, claw_R, pincer_L, pincer_R] + [l for l, _ in legs] + [e for e, _, _ in eyes]:
        if 'mask2' not in o.data.color_attributes:
            set_mask(o, (0, 0, 0), name='mask2')
    set_mask(car, (0, 0, 0), name='mask2')
    parts = [Part(car, rec_tumor, dict(crack=0.8, dab=3.0), ao_dist=0.3)]
    parts += [Part(o, rec_tumor, dict(crack=0.9, dab=3.5), ao_dist=0.25) for o in (claw_L, claw_R, pincer_L, pincer_R)]
    parts += [Part(l, rec_tumor, dict(crack=0.0, dab=4.0), ao_dist=0.2) for l, _ in legs]
    parts += [Part(e, rec_tumor, dict(crack=0.0, eye_c=tuple(ec), dab=5.0), ao_dist=0.15, ao_local=True)
              for e, _, ec in eyes]
    grp = BakeGroup('crab', parts, res=1024, ao_amt=0.75, ao_tint=(0.3, 0.12, 0.35), emit=True).bake()
    finalize(grp, rough=0.6, emissive_strength=2.5)
    set_origin(car, (0, 0, 0))
    set_origin(claw_L, SL)
    set_origin(claw_R, SR)
    set_origin(pincer_L, HL)
    set_origin(pincer_R, HR)
    for l, hip in legs:
        set_origin(l, hip)
    for e, p0, _ in eyes:
        set_origin(e, p0)
    # pincers ride on their claws
    for pin, cl in ((pincer_L, claw_L), (pincer_R, claw_R)):
        pin.parent = cl
        pin.location = pin.location - cl.location
    return [car, claw_L, claw_R] + [l for l, _ in legs] + [e for e, _, _ in eyes]


# ---- 10. giant cancer cell ---------------------------------------------------------------

def build_cancer():
    rng = seed(10)
    R = 3.5
    pieces = [uvsphere('core', R, 48, 24)]
    for d in fib_sphere(46, 0.12, rng):
        fa = math.degrees(d.angle(FRONT))
        if rng.random() < 0.3:
            continue
        r = rng.uniform(0.5, 1.5) * (0.55 if fa < 32 else 1.0)
        c = d * (R * 0.9 + r * (0.2 if fa < 32 else 0.38))
        sq = rng.uniform(0.75, 1.0)
        pieces.append(ellipsoid('bleb', c, (r, r * sq, r * rng.uniform(0.8, 1.1)), rot_between((0, 0, 1), d),
                                seg=20, rings=10))
    body = union_remesh('cancer', pieces, voxel=0.08, smooth_iter=9, smooth=0.8)
    displace(body, lambda c, n: (0.3 * fbm(c * 0.32 + Vector((2, 8, 1)), 2) + 0.14 * fbm(c * 0.8 + Vector((5, 1, 3)), 3))
             * (1 - 0.5 * front_weight(c, 22, 40)))
    decimate_to(body, 8800)
    set_smooth(body)
    set_mask(body, (0, 0, 0))
    bvh = bvh_of(body)
    C = Vector((0, 0, 0))
    veins = []
    for k in range(13):
        while True:
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
            if math.degrees(d.angle(FRONT)) > 42:
                break
        pts, nrm = surface_walk(bvh, C, d, rng.uniform(3.0, 5.5), 22, rng, kappa=0.6)
        rr = rng.uniform(0.07, 0.13)
        rad = [rr * (0.35 + 0.65 * math.sin(math.pi * i / 21) ** 0.5) * (1 + 0.25 * math.sin(i * 1.7)) for i in range(22)]
        pts = [p + n * (rad[i] * 0.25) for i, (p, n) in enumerate(zip(pts, nrm))]
        v, f, _, _ = sweep(pts, rad, 6, cap_end=True, cap_start=True, round_cap=0.5)
        veins.append(mesh_obj('vein', v, f))
    vn = join(veins)
    set_mask(vn, (0, 1, 0))
    pus = bumps_on(bvh, C, rng, 22, rad=(0.12, 0.32), embed=0.45,
                   filt=lambda p, n: math.degrees(p.angle(FRONT)) > 36)
    set_mask(pus, (1, 0, 0))
    body = join([body, vn, pus], 'cancer')
    tendrils = []
    angs = [(-140, 12), (-95, -28), (-40, 30), (40, -22), (95, 26), (140, -12)]
    for i, (az, el) in enumerate(angs):
        a, e = math.radians(az), math.radians(el)
        d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e) * 0.6 + 0.35, math.sin(e))).normalized()
        p0, n0 = surface_point(bvh, C, d)
        out = (n0 * 0.6 + Vector((d.x, d.y, 0)).normalized() * 0.6).normalized()
        side = out.cross(UP).normalized()
        n = 30
        pts, rad = [], []
        L = rng.uniform(3.0, 3.5)
        curl = rng.uniform(1.5, 2.1) * rng.choice((-1, 1))
        lift = (1.0 if e > 0 else -1.0) * rng.uniform(0.6, 1.0)
        for k in range(n):
            t = k / (n - 1)
            bend = Vector((0, 0, lift * t * t)) + side * (curl * t ** 2.0)
            pts.append(p0 - n0 * 0.35 + out * (L * t) + bend + side * (0.25 * math.sin(t * 5.0)))
            rad.append((0.86 * (1 - t) ** 0.8 + 0.13 + 0.07 * math.exp(-((t - 0.94) / 0.05) ** 2))
                       * (1 + 0.1 * math.sin(t * 30.0)))
        v, f, _, _ = sweep(pts, rad, 11, cap_end=True, round_cap=0.6)
        td = mesh_obj('tendril_%d' % (i + 1), v, f)
        displace(td, lambda c, nn: 0.04 * fbm(c * 2.5, 2))
        set_mask(td, (0, 0, 0))
        tendrils.append((td, p0))
    for o in [body] + [t for t, _ in tendrils]:
        set_mask(o, (0, 0, 0), name='mask2')
    parts = [Part(body, rec_tumor, dict(scale=3.0, base='#55246e', crack=0.8), ao_dist=1.0)]
    parts += [Part(t, rec_tumor, dict(scale=1.5, base='#5a2a74', crack=0.75), ao_dist=0.6) for t, _ in tendrils]
    grp = BakeGroup('cancer', parts, res=1024, ao_amt=0.75, ao_tint=(0.3, 0.12, 0.35), emit=True).bake()
    finalize(grp, rough=0.65, emissive_strength=2.5)
    for t, p0 in tendrils:
        set_origin(t, p0)
    return [body] + [t for t, _ in tendrils]


# ---- 16. fat deposit -------------------------------------------------------------------

def build_fat_deposit():
    rng = seed(16)
    pieces = []
    for k in range(24):
        a = rng.uniform(0, TAU)
        rr = math.sqrt(rng.random())
        x, y = math.cos(a) * rr * 1.15, math.sin(a) * rr * 0.75
        r = rng.uniform(0.32, 0.62) * (1.15 - 0.45 * rr)
        z = r * 0.6 + (1 - rr) * rng.uniform(0.2, 0.75)
        pieces.append(ellipsoid('g', (x, y, z), (r, r, r * 0.92), seg=20, rings=10))
    ob = union_remesh('fat', pieces, voxel=0.03, smooth_iter=3, smooth=0.5)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0.04),
                               plane_no=(0, 0, -1), clear_outer=True)
    edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(ob.data)
    bm.free()
    displace(ob, lambda c, n: 0.012 * fbm(c * 6, 2) if c.z > 0.06 else 0.0)
    decimate_to(ob, 5800)
    set_smooth(ob)
    co = get_co(ob)
    co[:, 2] -= co[:, 2].min()
    set_co(ob, co)
    grp = BakeGroup('fat_deposit', [Part(ob, rec_fat, dict(dab=2.5), ao_dist=0.4)], res=512, ao_amt=0.75,
                    ao_tint=(0.62, 0.3, 0.28)).bake()
    finalize(grp, rough=0.55)
    return [ob]


# ---- 24. cotton puff hair bun -----------------------------------------------------------------

def rec_puff(nb, P, p):
    """Cotton-candy puff: candy pink with lighter curls, lavender hollows and curly painted strokes."""
    B = brush(nb, P, p)
    col = nb.rgb(C('#ffc4dd'))
    col = wash(nb, B, col, C('#ff9fc8'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#ffe0ee'), 0.5, 0.45, 0.85)
    curl = nb.wave(nb.warp(P, 0.05, 6.0), 9.0, 'RINGS', 'X', 'SIN', distortion=6.0, detail=1, rings_dir='SPHERICAL')
    col = nb.mixc(nb.mul(nb.sstep(0.75, 0.95, curl), 0.45), col, C('#fff2f8'))
    col = nb.mixc(nb.mul(nb.sstep(0.25, 0.05, curl), 0.35), col, C('#d99ad8'))
    return finish(nb, P, dict(p, shadow=(0.7, 0.58, 0.88)), col)


def build_puff():
    rng = seed(24)
    pieces = [ellipsoid('c', (0, 0, 0), (0.355, 0.355, 0.34), seg=32, rings=16)]
    for d in fib_sphere(40, 0.35, rng):
        r = rng.uniform(0.09, 0.12)
        pieces.append(ellipsoid('b', d * (0.35 - r * 0.45) * Vector((1, 1, 0.96)), (r, r, r), seg=12, rings=6))
    ob = union_remesh('puff', pieces, voxel=0.006, smooth_iter=12, smooth=0.75)
    off = Vector((2, 3, 4))
    # soft wispy tufts
    displace(ob, lambda c, n: 0.012 * fbm(c * 7 + off, 3) + 0.005 * fbm(c * 26, 2))
    decimate_to(ob, 2900)
    ob.data.validate()
    set_smooth(ob)
    grp = BakeGroup('puff', [Part(ob, rec_puff, dict(dab=7.0), ao_dist=0.1)], res=512, ao_amt=0.8,
                    ao_tint=(0.62, 0.45, 0.75)).bake()
    finalize(grp, rough=0.9)
    return [ob]



# ---- 11. muscle cell (firefighter gym-bro) -----------------------------------------------

def rec_muscle(nb, P, p):
    """Gym-bro muscle: coral-red with strokes along the fibres, lighter fibre streaks, darker bundle grooves."""
    sc = p.get('scale', 1.0)
    pp = dict(p, sdir=(0.08, 0.1, 1.0), sdir2=(-0.15, 0.05, 1.0), stretch=7.0, dab=p.get('dab', 2.6))
    B = brush(nb, P, pp)
    Ps = nb.vscale(P, 1.0 / sc)
    fm = nb.front_mask(nb.vsub(P, p.get('face_c', (0, 0, 0))), 26, 44) if p.get('face') else 0.0
    calm = nb.sub(1.0, nb.mul(fm, 0.8))
    col = nb.rgb(C('#dc5148'))
    col = wash(nb, B, col, C('#f07a5e'), 0.5, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#b83246'), 0.45, 0.45, 0.85)
    fib = nb.mrange(B['bristle'], 0.62, 0.92)
    col = nb.mixc(nb.mul(fib, nb.mul(0.4, calm)), col, C('#ff9a80'))
    bund = nb.voronoi(nb.vmul(nb.warp(Ps, 0.06, 1.5), (2.0, 2.0, 0.5)), 1.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    groove = nb.sstep(0.05, 0.015, bund)
    col = nb.mixc(nb.mul(groove, nb.mul(0.55, calm)), col, C('#8e2338'))
    return finish(nb, P, dict(pp, glint=0.35, glint_lo=0.93), col, gmask=calm)


def orient_matrix(xdir, zhint):
    x = Vector(xdir).normalized()
    z = Vector(zhint)
    z = (z - x * z.dot(x)).normalized()
    y = z.cross(x).normalized()
    m = Matrix((x, y, z)).transposed()
    return m.to_4x4()


def build_muscle():
    rng = seed(11)
    P = [ellipsoid('chest', (0, 0, 0.55), (2.2, 1.45, 1.4), seg=32, rings=16),
         ellipsoid('mid', (0, 0.03, -0.35), (1.7, 1.25, 1.05), seg=28, rings=14),
         ellipsoid('waist', (0, 0.05, -1.05), (1.2, 1.02, 0.78), seg=28, rings=14)]
    for s in (1, -1):
        P.append(ellipsoid('trap', (0.95 * s, 0.25, 1.72), (0.9, 0.7, 0.5), Quaternion((0, 1, 0), math.radians(-25 * s))))
        P.append(ellipsoid('delt', (2.1 * s, 0.05, 1.0), (0.74, 0.76, 0.72)))
        P.append(ellipsoid('lat', (1.38 * s, 0.32, -0.2), (0.62, 0.72, 1.15), Quaternion((0, 1, 0), math.radians(-24 * s))))
        P.append(ellipsoid('pec', (1.02 * s, -1.12, 0.32), (0.88, 0.46, 0.6), Quaternion((0, 1, 0), math.radians(14 * s))))
    torso = union_remesh('torso', P, voxel=0.045, smooth_iter=6, smooth=0.6)
    displace(torso, lambda c, n: 0.03 * fbm(c * 1.5, 2))
    decimate_to(torso, 6000)
    set_smooth(torso)
    arms, fists = [], []
    for s, tag in ((1, 'L'), (-1, 'R')):
        S = Vector((2.05 * s, 0.0, 0.95))
        E = Vector((2.78 * s, -0.12, -0.45))
        W = Vector((2.98 * s, -0.32, -1.62))
        up = (E - S).normalized()
        q_up = rot_between((0, 0, 1), up)
        fo = (W - E).normalized()
        q_fo = rot_between((0, 0, 1), fo)
        A = [ellipsoid('dl', S, (0.66, 0.66, 0.66)),
             capsule('ua', S, E, 0.52, 0.42, sides=14),
             ellipsoid('bi', S.lerp(E, 0.5) + Vector((0.05 * s, -0.36, 0.05)), (0.55, 0.5, 0.78), q_up),
             ellipsoid('tri', S.lerp(E, 0.45) + Vector((0.08 * s, 0.3, 0)), (0.45, 0.42, 0.66), q_up),
             ellipsoid('el', E, (0.42, 0.42, 0.42)),
             capsule('fa', E, W, 0.46, 0.34, sides=14),
             ellipsoid('fab', E.lerp(W, 0.3) + Vector((0.08 * s, -0.08, 0)), (0.55, 0.5, 0.72), q_fo)]
        arm = union_remesh('arm_%s' % tag, A, voxel=0.035, smooth_iter=6, smooth=0.6)
        displace(arm, lambda c, n: 0.02 * fbm(c * 2.0, 2))
        decimate_to(arm, 2700)
        set_smooth(arm)
        arms.append((arm, S))
        fp = mitten_pieces(L=1.3, bulk=1.2)
        fist = union_remesh('fist_%s' % tag, fp, voxel=0.012, smooth_iter=6, smooth=0.6)
        m = orient_matrix(fo, Vector((0, -1, 0.3)))
        fist.data.transform(Matrix.Translation(W - fo * 0.06) @ m)
        decimate_to(fist, 1500)
        set_smooth(fist)
        fists.append((fist, W))
    parts = [Part(torso, rec_muscle, dict(scale=2.0, face=True, face_c=(0, 0, -0.3)), ao_dist=0.6)]
    parts += [Part(a, rec_muscle, dict(scale=2.0), ao_dist=0.5) for a, _ in arms]
    parts += [Part(f, rec_muscle, dict(scale=1.0), ao_dist=0.25) for f, _ in fists]
    grp = BakeGroup('muscle', parts, res=1024, ao_amt=0.75, ao_tint=(0.45, 0.16, 0.3)).bake()
    finalize(grp, rough=0.6)
    for a, S in arms:
        set_origin(a, S)
    for f, W in fists:
        set_origin(f, W)
    return [torso] + [a for a, _ in arms] + [f for f, _ in fists]


# ---- 12. firefighter helmet ------------------------------------------------------------

def rec_helmet(nb, P, p):
    """Glossy fire-engine red helmet, painted glints, dark liner, gold shield with a red cross."""
    liner, gold, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    col = nb.rgb(C('#da2c27'))
    col = wash(nb, B, col, C('#ef4a34'), 0.45)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#b51e2e'), 0.35, 0.45, 0.85)
    edge = nb.sstep(0.51, 0.56, nb.pointiness())
    col = nb.mixc(nb.mul(edge, 0.6), col, C('#ff7a5c'))
    col = nb.mixc(liner, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#2b1b18'), C('#43302a')))
    q = nb.vsub(P, p.get('badge_c', (0, 0, 0)))
    bx, by, _ = nb.sep(q)
    bz = nb.dot(q, p.get('badge_up', (0.0, 0.0, 1.0)))
    rad = nb.vlen(nb.comb(bx, bz, 0.0))
    ax, az = nb.absf(bx), nb.absf(bz)
    c1 = nb.mul(nb.inv(nb.sstep(0.0, 0.012, nb.sub(ax, nb.add(0.04, nb.mul(az, 0.32))))),
                nb.inv(nb.sstep(0.0, 0.012, nb.sub(az, 0.27))))
    c2 = nb.mul(nb.inv(nb.sstep(0.0, 0.012, nb.sub(az, nb.add(0.04, nb.mul(ax, 0.32))))),
                nb.inv(nb.sstep(0.0, 0.012, nb.sub(ax, 0.27))))
    cross = nb.math('MAXIMUM', c1, c2)
    ring = nb.mul(nb.sstep(0.32, 0.34, rad), nb.sstep(0.41, 0.39, rad))
    hub = nb.inv(nb.sstep(0.06, 0.075, rad))
    gcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#f0b23a'), C('#ffd76a'))
    gcol = nb.mixc(nb.mul(ring, 0.75), gcol, C('#a8651c'))
    gcol = nb.mixc(nb.mul(cross, nb.inv(hub)), gcol, C('#cc2128'))
    gcol = nb.mixc(hub, gcol, C('#ffe08a'))
    col = nb.mixc(gold, col, gcol)
    return finish(nb, P, dict(p, glint=1.0, glint_lo=0.88), col, gmask=nb.inv(nb.math('MAXIMUM', liner, gold)))


def build_fire_helmet():
    seed(12)
    R, Hh, ey = 1.48, 1.34, 1.12

    def dome_profile(n, r, h):
        return [(r * math.cos(0.5 * math.pi * i / n), h * math.sin(0.5 * math.pi * i / n) ** 0.9) for i in range(n + 1)]
    outer = lathe_obj('dome', dome_profile(12, R, Hh), seg=40, axis='Z')
    outer.data.transform(Matrix.Diagonal((1, ey, 1, 1)))
    displace(outer, lambda c, n: 0.012 * fbm(c * 1.8, 2))
    set_smooth(outer)
    set_mask(outer, (0, 0, 0))
    bvh = bvh_of(outer)
    # combs: arcs from the front base over the crown to the back base, converging at both ends
    ribs = []
    for phi in (-58, -29, 0, 29, 58):
        ph = math.radians(phi)
        pts, rad = [], []
        n = 22
        r0 = 0.075 if phi == 0 else 0.055
        for i in range(n):
            sa = 0.16 + (math.pi - 0.32) * i / (n - 1)
            d = Vector((math.sin(sa) * math.sin(ph), -math.cos(sa), math.sin(sa) * math.cos(ph)))
            p, nn = surface_point(bvh, Vector((0, 0, 0)), d)
            if nn.dot(d) < 0:
                nn = -nn
            w = math.sin(sa) ** 0.6
            rr = r0 * (0.45 + 0.55 * w)
            pts.append(p + nn * rr * 0.25)
            rad.append(rr)
        v, f, _, _ = sweep(pts, rad, 5, cap_end=True, cap_start=True, round_cap=0.5, aspect=(1.0, 0.8))
        ribs.append(mesh_obj('rib', v, f))
    rib = join(ribs)
    set_mask(rib, (0, 0, 0))
    inner = lathe_obj('liner', dome_profile(8, R * 0.955, Hh - 0.07), seg=24, axis='Z')
    inner.data.transform(Matrix.Diagonal((1, ey, 1, 1)))
    inner.data.flip_normals()
    set_mask(inner, (1, 0, 0))
    # brim: short front, long sloping back, upturned lip
    seg, rows = 48, 4
    verts, faces = [], []
    for k in range(seg):
        a = TAU * k / seg
        fb = -math.sin(a)          # +1 front (-Y), -1 back
        w = 0.24 + 0.2 * (1 - abs(fb)) + (0.66 * (-fb) if fb < 0 else 0.0)
        droop = 0.0 + (0.42 * (-fb) ** 1.5 if fb < 0 else -0.04 * fb)
        for j in range(rows + 1):
            t = j / rows
            rr = (R - 0.12) + t * (w + 0.12)
            z = 0.04 - droop * t * t + (0.07 * smoothstep(0.7, 1.0, t))
            verts.append((math.cos(a) * rr, math.sin(a) * rr * ey, z))
    for k in range(seg):
        k2 = (k + 1) % seg
        for j in range(rows):
            faces.append((k * (rows + 1) + j, k2 * (rows + 1) + j, k2 * (rows + 1) + j + 1, k * (rows + 1) + j + 1))
    brim = mesh_obj('brim', verts, faces)
    add_mod(brim, 'SOLIDIFY', thickness=0.06, offset=-1.0, use_even_offset=True)
    apply_modifiers(brim)
    set_smooth(brim)
    set_mask(brim, (0, 0, 0))
    helmet = join([outer, rib, inner, brim], 'helmet')
    # badge: big gold shield lying on the front slope of the dome
    tilt = math.radians(30)
    bc = Vector((0, -1.56, 0.66))
    out = []
    for i in range(40):
        t = TAU * i / 40
        x, z = math.sin(t), math.cos(t)
        rr = 0.5 * (1 + 0.12 * max(0.0, math.cos(2 * t)) ** 4)
        if z < 0:
            rr *= 1 + 0.25 * (-z) ** 2
        pt = Vector((x * rr * 0.95, 0, z * rr * (1.1 if z < 0 else 0.92)))
        if z < -0.2:
            pt.x *= 1 - 0.35 * (-z - 0.2)
        out.append(pt)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in out]
    f = bm.faces.new(vs)
    bmesh.ops.reverse_faces(bm, faces=[f])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=nv, vec=(0, -0.06, 0))
    top = [e for e in r['geom'] if isinstance(e, bmesh.types.BMFace)]
    bmesh.ops.inset_region(bm, faces=top, thickness=0.05, depth=0.018)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    badge = bm_obj('badge', bm, smooth=False)
    set_smooth(badge, sharp_angle=40)
    co = get_co(badge)
    for i, c in enumerate(co):
        co[i][1] += 0.34 * (c[0] ** 2)
    set_co(badge, co)
    badge.data.transform(Matrix.Translation(bc) @ Matrix.Rotation(-tilt, 4, 'X'))
    # bracket holding the shield's top against the dome
    top = bc + Vector((0, 0.32 * math.sin(tilt), 0.32 * math.cos(tilt)))
    dp, dn = surface_point(bvh, Vector((0, 0, 0)), Vector((0, -0.75, 0.66)).normalized())
    bracket = capsule('bracket', top + Vector((0, 0.02, 0)), dp - (dp - top).normalized() * 0.04, 0.055, 0.07, sides=8)
    badge = join([badge, bracket], 'badge')
    set_mask(badge, (0, 1, 0))
    params = dict(badge_c=tuple(bc), badge_up=(0.0, math.sin(tilt), math.cos(tilt)))
    grp = BakeGroup('fire_helmet', [Part(helmet, rec_helmet, params, ao_dist=0.4), Part(badge, rec_helmet, params, ao_dist=0.1)],
                    res=512, ao_amt=0.75, ao_tint=(0.4, 0.15, 0.3)).bake()
    finalize(grp, rough=0.45)
    set_origin(helmet, (0, 0, 0))
    set_origin(badge, bc)
    return [helmet, badge]


# ---- 21. punching bag ------------------------------------------------------------------

def build_punching_bag():
    rng = seed(21)
    top_z, z0, z1, rb = -0.78, -1.05, -2.8, 0.58
    zc, hb, ht = z0 - 0.25, 0.34, 0.4      # cylinder top, bottom/top dome heights
    prof = [(rb * math.sin(0.5 * math.pi * i / 5), z1 + hb * (1 - math.cos(0.5 * math.pi * i / 5))) for i in range(6)]
    for i in range(1, 8):
        prof.append((rb * (1.0 + 0.02 * math.sin(i * 1.3)), z1 + hb + (zc - z1 - hb) * i / 8))
    prof += [(rb * math.cos(0.5 * math.pi * i / 6) ** 0.8, zc + ht * math.sin(0.5 * math.pi * i / 6)) for i in range(7)]
    prof[-1] = (0.0, prof[-1][1])
    bag = lathe_obj('bagbody', prof, seg=30, axis='Z')
    glob = [(Vector((math.cos(a) * rb, math.sin(a) * rb, rng.uniform(z1 + 0.3, z0 - 0.3))), rng.uniform(0.18, 0.3))
            for a in [rng.uniform(0, TAU) for _ in range(16)]]

    def lump(c, n):
        h = 0.0
        for g, r in glob:
            d = (c - g).length
            h += 0.07 * math.exp(-(d / r) ** 2)
        return h + 0.01 * fbm(c * 5, 2)
    displace(bag, lump)
    set_smooth(bag)
    set_mask(bag, (0, 0, 0))
    # tendon band + straps
    zb = zc - 0.06
    ring = [Vector((math.cos(TAU * i / 28) * (rb + 0.035), math.sin(TAU * i / 28) * (rb + 0.035), zb)) for i in range(29)]
    v, f, _, _ = sweep(ring, 0.06, 6, cap_end=False, aspect=(0.45, 1.6), start_dir=(0, 0, 1))
    band = mesh_obj('band', v, f)
    merge_doubles(band, 1e-4)
    straps = []
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        pts = []
        for i in range(8):
            t = i / 7
            rr = (rb + 0.03) * (1 - t) + 0.05 * t
            zl = (zb + 0.05) * (1 - t) + (top_z - 0.02) * t
            zd = zc + ht * math.sqrt(max(0.0, 1 - min(1.0, rr / (rb + 0.03)) ** 2.5)) + 0.04
            pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, max(zl, zd))))
        v, f, _, _ = sweep(pts, 0.035, 4, cap_end=True, cap_start=True, round_cap=0.3, aspect=(0.5, 1.4),
                           start_dir=(math.cos(a), math.sin(a), 0))
        straps.append(mesh_obj('strap', v, f))
    knot = ellipsoid('knot', (0, 0, top_z), (0.1, 0.1, 0.08), seg=12, rings=6)
    harness = join([band] + straps + [knot])
    set_mask(harness, (1, 0, 0))
    bagobj = join([bag, harness], 'bag')
    # twisted tendon cord
    strands = []
    for k in range(2):
        pts = []
        for i in range(26):
            t = i / 25
            a = k * math.pi + t * TAU * 2.2
            pts.append(Vector((math.cos(a) * 0.035, math.sin(a) * 0.035, 0.02 + (top_z + 0.02 - 0.02) * t)))
        v, f, _, _ = sweep(pts, 0.04, 6, cap_end=True, cap_start=True, round_cap=0.6)
        strands.append(mesh_obj('strand', v, f))
    hook = capsule('hook', (0, 0, 0.06), (0, 0, -0.02), 0.06, sides=10)
    cord = join(strands + [hook], 'cord')
    set_mask(cord, (1, 0, 0))
    combo = dict(subs=[(rec_fat, dict(scale=1.0, capi=0.6)), (rec_tendon, dict(axis='Z'))])
    grp = BakeGroup('punching_bag', [Part(bagobj, rec_combo, combo, ao_dist=0.25), Part(cord, rec_combo, combo, ao_dist=0.1)],
                    res=512, ao_amt=0.75, ao_tint=(0.6, 0.3, 0.3)).bake()
    finalize(grp, rough=0.6)
    set_origin(bagobj, (0, 0, 0))
    set_origin(cord, (0, 0, 0))
    return [bagobj, cord]


# ---- 22. bone dumbbell -----------------------------------------------------------------

def build_dumbbell():
    rng = seed(22)
    L = 1.15
    bp = [capsule('shaft', (-L, 0, 0), (L, 0, 0), 0.085, sides=12, n=8)]
    for sx in (1, -1):
        bp.append(capsule('mid', (sx * 0.2, 0, 0), (sx * 0.85, 0, 0), 0.075, 0.1, sides=12))
        for sz in (1, -1):
            bp.append(ellipsoid('cond', (sx * (L + 0.02), 0, sz * 0.085), (0.13, 0.12, 0.12)))
    bone = union_remesh('bone', bp, voxel=0.014, smooth_iter=6, smooth=0.6)
    decimate_to(bone, 900)
    set_smooth(bone)
    set_mask(bone, (0, 0, 0))
    weights = []
    for sx in (1, -1):
        gp = [ellipsoid('gc', (sx * 0.68, 0, 0), (0.16, 0.3, 0.3))]
        for k in range(7):
            a = TAU * k / 7 + rng.uniform(-0.2, 0.2)
            r = rng.uniform(0.17, 0.22)
            gp.append(ellipsoid('g', (sx * (0.68 + rng.uniform(-0.04, 0.04)), math.cos(a) * 0.3, math.sin(a) * 0.3), (r * 0.85, r, r)))
        w = union_remesh('w', gp, voxel=0.014, smooth_iter=3, smooth=0.5)
        decimate_to(w, 760)
        set_smooth(w)
        set_mask(w, (1, 0, 0))
        weights.append(w)
        ring = [Vector((sx * 0.47, math.cos(TAU * i / 14) * 0.11, math.sin(TAU * i / 14) * 0.11)) for i in range(15)]
        v, f, _, _ = sweep(ring, 0.045, 6, cap_end=False)
        col = mesh_obj('collar', v, f)
        merge_doubles(col, 1e-4)
        set_mask(col, (0, 1, 0))
        weights.append(col)
    db = join([bone] + weights, 'dumbbell')
    combo = dict(subs=[(rec_bone, {}), (rec_fat, dict(scale=0.5, capi=0.5)), (rec_tendon, dict(axis='Y', scale=0.4))])
    grp = BakeGroup('dumbbell', [Part(db, rec_combo, combo, ao_dist=0.15)], res=512, ao_amt=0.75,
                    ao_tint=(0.55, 0.32, 0.36)).bake()
    finalize(grp, rough=0.6)
    return [db]


# ---- 19. membrane hammer -----------------------------------------------------------------

def build_hammer():
    rng = seed(19)
    hx = 1.6
    # drum head (axis Z) with rolled membrane rims at both striking faces
    drum = lathe_obj('drum', [(0.0, -0.5), (0.36, -0.5), (0.42, -0.44), (0.46, -0.2), (0.47, 0.0), (0.46, 0.2),
                              (0.42, 0.44), (0.36, 0.5), (0.0, 0.5)], seg=28, axis='Z')
    drum.data.transform(Matrix.Translation((hx, 0, 0)))
    hp = [drum]
    for sz in (1, -1):
        hp.append(ellipsoid('face', (hx, 0, sz * 0.5), (0.36, 0.36, 0.07), seg=20, rings=8))
        # rolled membrane rim: a ring of overlapping blobs that fuse into a scalloped torus
        nr = 22
        for k in range(nr):
            a = TAU * (k + 0.5 * (sz > 0)) / nr
            r = 0.12 + 0.02 * math.sin(k * 2.3 + sz)
            hp.append(ellipsoid('rim', (hx + math.cos(a) * 0.43, math.sin(a) * 0.43, sz * (0.47 + 0.012 * math.sin(k * 1.9))),
                                (r, r, r * 0.9), seg=10, rings=6))
    # thin rolled band around the waist
    for k in range(26):
        a = TAU * k / 26
        hp.append(ellipsoid('band', (hx + math.cos(a) * 0.465, math.sin(a) * 0.465, 0.025 * math.sin(k * 0.9)),
                            (0.055, 0.055, 0.055), seg=8, rings=4))
    hp.append(ellipsoid('cuff', (hx - 0.47, 0, 0), (0.14, 0.15, 0.15), seg=14, rings=8))
    head = union_remesh('head', hp, voxel=0.016, smooth_iter=5, smooth=0.6)
    displace(head, lambda c, n: 0.01 * fbm(c * 4, 2))
    decimate_to(head, 2150)
    set_smooth(head)
    co = get_co(head)
    m = np.zeros((len(co), 3))
    m[:, 1] = np.clip((np.abs(co[:, 2]) - 0.36) / 0.16, 0, 1) * 0.85
    set_mask(head, per_vertex=m)
    hpts = [Vector((0.0 + 1.25 * t, 0.025 * math.sin(t * 7.0), 0.03 * math.sin(t * 4.0 + 1)))
            for t in [i / 13 for i in range(14)]]
    hrad = [0.08 + 0.02 * t + 0.008 * math.sin(t * 20) for t in [i / 13 for i in range(14)]]
    v, f, _, _ = sweep(hpts, hrad, 10, cap_end=False, cap_start=False)
    handle = mesh_obj('handle', v, f)
    knob = ellipsoid('knob', (0.0, 0, 0), (0.13, 0.135, 0.135), seg=14, rings=8)
    for o in (handle, knob):
        set_mask(o, (0, 0.6, 0))
    ham = join([head, handle, knob], 'hammer')
    grp = BakeGroup('hammer', [Part(ham, rec_membrane, dict(face=False, scale=0.8, lavk=1.0, bleb_lo=0.0,
                                                             base='#eadff9', lav='#bfa6ee', lav2='#9273d4',
                                                             pink='#f4a8cc', pink_amt=0.45, root='#8f6cc8'),
                                     ao_dist=0.2)],
                    res=512, ao_amt=0.7, ao_tint=(0.55, 0.42, 0.75)).bake()
    finalize(grp, rough=0.65)
    set_origin(ham, (0, 0, 0))
    return [ham]


# ---- 20. membrane needle ---------------------------------------------------------------------

def build_needle():
    seed(20)
    L = 2.2
    n = 40
    pts, rad = [], []
    for i in range(n):
        t = i / (n - 1)
        pts.append(Vector((L * t, 0, 0.1 * t * t - 0.02 * math.sin(t * 3))))
        r = 0.19 * (1 - t) ** 1.1 + 0.004
        r *= 1 + 0.3 * math.exp(-((t - 0.04) / 0.05) ** 2)
        rad.append(r)
    v, f, _, _ = sweep(pts, rad, 12, cap_end=True, cap_start=True, round_cap=0.4,
                       profile=lambda i, th: 1 + 0.2 * max(0.0, math.sin(3 * th + i * 0.42)) ** 1.5 - 0.06)
    shaft = mesh_obj('shaft', v, f)
    ring = [Vector((0.1, math.cos(TAU * k / 14) * 0.235, math.sin(TAU * k / 14) * 0.235)) for k in range(15)]
    v, f, _, _ = sweep(ring, 0.055, 6, cap_end=False)
    collar = mesh_obj('collar', v, f)
    merge_doubles(collar, 1e-4)
    ob = join([shaft, collar], 'needle')
    set_mask(ob, per_vertex=[(0, min(1.0, max(0.0, (Vector(c).x / L - 0.45) / 0.45)), 0) for c in get_co(ob)])
    grp = BakeGroup('needle', [Part(ob, rec_membrane, dict(face=False, scale=0.6, bleb_lo=0.0, pink_amt=0.35,
                                                           base='#f1e8fb', lav='#c9a6ea', lav2='#a06ad0',
                                                           pink='#f6a6cf', lavk=1.0), ao_dist=0.1)],
                    res=256, ao_amt=0.6, ao_tint=(0.55, 0.42, 0.75)).bake()
    finalize(grp, rough=0.6)
    return [ob]



# ---- 13. bone-marrow nurse -------------------------------------------------------------------

def rec_soft(nb, P, p):
    """Nurse: soft candy-pink membrane, lighter pillows, lilac washes, calm face area."""
    B = brush(nb, P, p)
    fm = nb.front_mask(P, 28, 50)
    calm = nb.sub(1.0, nb.mul(fm, 0.8))
    col = nb.rgb(C('#f5b3d2'))
    col = wash(nb, B, col, C('#ffd3e6'), 0.6, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#d39ede'), 0.4, 0.5, 0.85)
    big = nb.inv(nb.sstep(0.1, 0.7, nb.voronoi(nb.warp(P, 0.1, 2.0), 2.6, 'SMOOTH_F1', smooth=0.8).outputs['Distance']))
    col = nb.mixc(nb.mul(dab_mask(nb, B, big, 0.2, 0.3), nb.mul(0.4, calm)), col, C('#ffe4f0'))
    low_side = nb.sstep(0.1, -0.7, nb.sep(nb.vnorm(P))[2])
    col = nb.mixc(nb.mul(low_side, 0.35), col, C('#e783b6'))
    pp = dict(p, jit=0.08)
    out = paint(nb, P, pp, col, B=B)
    flat = paint(nb, P, dict(pp, jit=0.03, bristle=0.06, band=0.2), col, B=B)
    return dict(color=nb.mixc(nb.mul(fm, 0.7), out, flat))


def _cross(nb, q, w, l, soft=0.006):
    qx, _, qz = nb.sep(q)
    b1 = nb.mul(nb.inv(nb.sstep(w - soft, w, nb.absf(qx))), nb.inv(nb.sstep(l - soft, l, nb.absf(qz))))
    b2 = nb.mul(nb.inv(nb.sstep(w - soft, w, nb.absf(qz))), nb.inv(nb.sstep(l - soft, l, nb.absf(qx))))
    front = nb.sstep(0.3, 0.6, nb.dot(nb.geom().outputs['Normal'], (0.0, -1.0, 0.0)))
    return nb.mul(nb.math('MAXIMUM', b1, b2), front)


def rec_cloth(nb, P, p):
    """Starched white nurse cap: warm white, cool blue-lilac folds, bold painted red cross."""
    B = brush(nb, P, dict(p, dab=6.0))
    col = nb.rgb(C('#fbf6f0'))
    col = wash(nb, B, col, C('#e6e4f6'), 0.5, 0.4, 0.85)
    q = nb.vsub(P, p.get('cross_c', (0, 0, 0)))
    q = nb.vadd(q, nb.vscale(nb.comb(nb.sub(B['r'], 0.5), 0.0, nb.sub(B['bristle'], 0.5)), 0.006))
    cross = _cross(nb, q, 0.048, 0.135, 0.008)
    col = nb.mixc(cross, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#e0242c'), C('#f04a3c')))
    return finish(nb, P, dict(p, dab=6.0, shadow=(0.7, 0.72, 0.92), contrast=0.7), col)


def rec_leather(nb, P, p):
    """Red doctor bag: glossy cherry red, cream piping, gold clasp, white cross."""
    trim, metal, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    col = nb.rgb(C('#d4303a'))
    col = wash(nb, B, col, C('#ee5546'), 0.5, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#a01c36'), 0.4, 0.45, 0.85)
    cross = _cross(nb, nb.vsub(P, p.get('cross_c', (0, 0, 0))), 0.045, 0.125, 0.008)
    col = nb.mixc(cross, col, C('#fff6ea'))
    col = nb.mixc(trim, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#f2dcc8'), C('#fff3e6')))
    col = nb.mixc(metal, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#e9a334'), C('#ffd46a')))
    return finish(nb, P, dict(p, glint=0.8, glint_lo=0.9), col, gmask=nb.inv(nb.math('MAXIMUM', trim, cross)))


def rec_syringe(nb, P, p):
    """Toy syringe: pale blue glass with lilac graduation marks, glowing candy-pink fluid, pink plastic, steel."""
    glass, fluid, steel = nb.mask_rgb()
    B = brush(nb, P, dict(p, dab=8.0))
    x, y, z = nb.sep(P)
    marks = nb.mul(nb.sstep(0.82, 0.9, nb.wave(P, 18.0, 'BANDS', 'X', 'SIN')), nb.sstep(0.0, -0.03, y))
    marks = nb.mul(marks, nb.sstep(0.0, 0.04, z))
    col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#ef8fbd'), C('#ffc6df'))
    gcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#cfe6ff'), C('#f2f8ff'))
    gcol = nb.mixc(marks, gcol, C('#6a3a8a'))
    col = nb.mixc(glass, col, gcol)
    fcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#ff3d96'), C('#ff8cc4'))
    col = nb.mixc(fluid, col, fcol)
    col = nb.mixc(steel, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#b9bfd2'), C('#eef0f8')))
    alpha = nb.lerp(1.0, nb.add(0.3, nb.mul(marks, 0.65)), glass)
    em = nb.mixc(fluid, (0, 0, 0), C('#a01250'))
    return finish(nb, P, dict(p, dab=8.0, glint=0.9, glint_lo=0.88), col, alpha=alpha, emit=em)


def build_nurse():
    rng = seed(13)
    body = ico('nurse_body', 1.0, 5)
    off = Vector((3, 1, 7))

    pillows = [d for d in fib_sphere(14, 0.2, rng) if math.degrees(d.angle(FRONT)) > 55]

    def shape(c):
        d = c.normalized()
        pil = sum(math.exp(-((d - q).length / 0.32) ** 2) for q in pillows)
        r = 1.1 * (1 + 0.035 * fbm(d * 1.6 + off, 2) * (1 - 0.6 * front_weight(d, 25, 50)) + 0.035 * pil)
        v = d * r
        v.z *= 0.95
        if v.z < 0:
            v.x *= 1 + 0.06 * (-d.z)
            v.y *= 1 + 0.06 * (-d.z)
        return v
    warp(body, shape)
    decimate_to(body, 4200)
    set_smooth(body)
    # nurse cap
    seg = 36
    verts, faces = [], []
    rows = 3
    for k in range(seg):
        a = TAU * k / seg
        fb = -math.sin(a)
        h = 0.2 + 0.14 * max(0.0, fb)
        for j in range(rows + 1):
            t = j / rows
            rx, ry = 0.5 + 0.06 * t, 0.36 + 0.03 * t
            verts.append((math.cos(a) * rx, math.sin(a) * ry, h * t))
    for k in range(seg):
        k2 = (k + 1) % seg
        for j in range(rows):
            faces.append((k * (rows + 1) + j, k2 * (rows + 1) + j, k2 * (rows + 1) + j + 1, k * (rows + 1) + j + 1))
    top = [k * (rows + 1) + rows for k in range(seg)]
    faces.append(tuple(top))
    cap = mesh_obj('nurse_cap', verts, faces)
    add_mod(cap, 'SOLIDIFY', thickness=0.03, offset=-1.0, use_even_offset=True)
    apply_modifiers(cap)
    recalc_normals(cap)
    cap_base = Vector((0, 0.05, 0.98))
    cap_m = Matrix.Translation(cap_base) @ Matrix.Rotation(math.radians(-16), 4, 'X')
    cap.data.transform(cap_m)
    set_smooth(cap, sharp_angle=50)
    cross_c = cap_m @ Vector((0, -0.375, 0.17))
    # medical bag
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.5, 0.28, 0.34), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.07, segments=3, affect='EDGES', profile=0.5)
    bag_body = bm_obj('bagbody', bm)
    co = get_co(bag_body)
    for i, c in enumerate(co):
        co[i][0] *= 1 - 0.12 * (c[2] / 0.17 + 1) / 2
    set_co(bag_body, co)
    set_mask(bag_body, (0, 0, 0))
    hpts = [Vector((-0.16 + 0.32 * t, 0, 0.17 + 0.17 * math.sin(math.pi * t))) for t in [i / 10 for i in range(11)]]
    v, f, _, _ = sweep(hpts, 0.032, 6, cap_end=True, cap_start=True, round_cap=0.5)
    handle = mesh_obj('handle', v, f)
    set_mask(handle, (1, 0, 0))
    trim = []
    for zz in (0.17,):
        ring = [Vector((math.cos(TAU * i / 24) * 0.25, math.sin(TAU * i / 24) * 0.145, zz)) for i in range(25)]
        v, f, _, _ = sweep(ring, 0.022, 5, cap_end=False)
        tr = mesh_obj('trim', v, f)
        merge_doubles(tr, 1e-4)
        set_mask(tr, (1, 0, 0))
        trim.append(tr)
    clasp = ellipsoid('clasp', (0, -0.148, 0.12), (0.05, 0.02, 0.035), seg=10, rings=6)
    set_mask(clasp, (0, 1, 0))
    bag = join([bag_body, handle, clasp] + trim, 'bag')
    bag_pos = Vector((1.5, -0.3, -0.82))
    bag_m = Matrix.Translation(bag_pos) @ Matrix.Rotation(math.radians(-20), 4, 'Z') @ Matrix.Scale(1.45, 4)
    bag.data.transform(bag_m)
    bag_cross = bag_m @ Vector((0, -0.14, -0.02))
    # syringe (along +X, needle at +X)
    sp = []
    barrel = lathe_obj('barrel', [(0.0, -0.45), (0.15, -0.45), (0.15, 0.42), (0.11, 0.5), (0.05, 0.56), (0.0, 0.565)],
                       seg=20, axis='X')
    set_mask(barrel, (1, 0, 0))
    fluid = lathe_obj('fluid', [(0.0, -0.22), (0.128, -0.22), (0.128, 0.41), (0.09, 0.47), (0.0, 0.48)], seg=16, axis='X')
    set_mask(fluid, (0, 1, 0))
    stopper = lathe_obj('stopper', [(0.0, -0.3), (0.13, -0.3), (0.135, -0.27), (0.13, -0.24), (0.135, -0.22), (0.0, -0.22)],
                        seg=16, axis='X')
    set_mask(stopper, (0, 0, 0))
    rod = lathe_obj('rod', [(0.0, -0.78), (0.045, -0.78), (0.045, -0.3), (0.0, -0.3)], seg=10, axis='X')
    set_mask(rod, (0, 0, 0))
    pad = lathe_obj('pad', [(0.0, -0.84), (0.15, -0.84), (0.17, -0.81), (0.15, -0.78), (0.0, -0.78)], seg=20, axis='X')
    set_mask(pad, (0, 0, 0))
    flange = ellipsoid('flange', (-0.43, 0, 0), (0.03, 0.3, 0.2), seg=16, rings=6)
    set_mask(flange, (0, 0, 0))
    hub = lathe_obj('hub', [(0.0, 0.55), (0.05, 0.55), (0.04, 0.62), (0.0, 0.62)], seg=10, axis='X')
    set_mask(hub, (0, 0, 0))
    needle = lathe_obj('ndl', [(0.0, 0.6), (0.016, 0.6), (0.016, 0.84), (0.008, 0.88), (0.0, 0.885)], seg=8, axis='X')
    set_mask(needle, (0, 0, 1))
    syr = join([barrel, fluid, stopper, rod, pad, flange, hub, needle], 'syringe')
    syr_pos = Vector((-1.62, -0.25, 0.05))
    syr_rot = Matrix.Rotation(math.radians(-105), 4, 'Y') @ Matrix.Rotation(math.radians(-20), 4, 'X')
    syr.data.transform(Matrix.Translation(syr_pos) @ syr_rot)
    assign_faces(syr, 'mask', 0, 1)
    for o in (body, cap):
        set_mask(o, (0, 0, 0))
    g1 = BakeGroup('nurse', [Part(body, rec_soft, ao_dist=0.3), Part(cap, rec_cloth, dict(cross_c=tuple(cross_c)), ao_dist=0.1),
                             Part(bag, rec_leather, dict(cross_c=tuple(bag_cross)), ao_dist=0.1)],
                   res=1024).bake()
    finalize(g1, rough=0.75)
    g2 = BakeGroup('nurse_syringe', [Part(syr, rec_syringe, ao_dist=0.05, ao_local=True)], res=256, ao_amt=0.4,
                   alpha=True, emit=True).bake()
    finalize_multi(g2, [('', dict(rough=0.55)), ('_glass', dict(alpha_mode='BLEND', rough=0.3))])
    set_origin(body, (0, 0, 0))
    set_origin(cap, cap_base)
    set_origin(syr, syr_pos)
    set_origin(bag, bag_m @ Vector((0, 0, 0.34)))
    return [body, cap, syr, bag]


# ---- 14. Gingivore, the Plaque Titan ----------------------------------------------------------

def rec_plaque(nb, P, p):
    """Plaque Titan hide: grubby mustard / pea-green plaque, lighter colony lumps, brown stains, a few dark pores,
    deep maroon mouth cavity."""
    sc = p.get('scale', 4.0)
    B = brush(nb, P, p)
    Ps = nb.vscale(P, 1.0 / sc)
    col = nb.rgb(C('#b5b23c'))
    col = wash(nb, B, col, C('#d9cf5e'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#7f8f2e'), 0.5, 0.45, 0.85)
    colony = nb.inv(nb.sstep(0.05, 0.5, nb.voronoi(nb.warp(Ps, 0.2, 1.5), 3.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']))
    col = nb.mixc(nb.mul(dab_mask(nb, B, colony, 0.2, 0.3), 0.45), col, C('#ece27e'))
    stain = nb.sstep(0.58, 0.68, nb.nfac(nb.warp(nb.vadd(Ps, (4, 2, 9)), 0.2, 1.0), 1.1, 2))
    col = nb.mixc(nb.mul(dab_mask(nb, B, stain, 0.2, 0.3), 0.55), col, C('#9b6a2c'))
    pv = nb.voronoi(nb.warp(Ps, 0.05, 5.0), 5.0, 'F1', rand=0.9)
    pore = nb.mul(nb.sstep(0.13, 0.08, pv.outputs['Distance']), nb.sstep(0.72, 0.76, nb.sep(pv.outputs['Color'])[0]))
    ring = nb.mul(nb.mul(nb.sstep(0.1, 0.13, pv.outputs['Distance']), nb.sstep(0.2, 0.15, pv.outputs['Distance'])),
                  nb.sstep(0.72, 0.76, nb.sep(pv.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(ring, 0.7), col, C('#f2e8a0'))
    col = nb.mixc(pore, col, C('#3e2a12'))
    tone = None
    if 'mouth_c' in p:
        q = nb.vsub(P, p['mouth_c'])
        qx, qy, qz = nb.sep(q)
        mm = nb.inv(nb.sstep(0.7, 1.0, nb.vlen(nb.comb(nb.div(qx, 2.3), nb.div(qy, 1.5), nb.div(qz, 0.75)))))
        col = nb.mixc(mm, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#3a0816'), C('#6a1228')))
        tone = nb.mul(mm, -0.3)
    return finish(nb, P, dict(p, glint=0.5, glint_lo=0.93), col, tone=tone, gmask=nb.sub(1.0, pore),
                  aow=nb.sub(1.0, nb.mul(pore, 0.5)))


def rec_tartar(nb, P, p):
    """Tartar armour: chunky cream-tan crust, painted lighter strata bands, ochre stains, sparse pits."""
    sc = p.get('scale', 2.0)
    B = brush(nb, P, p)
    Ps = nb.vscale(P, 1.0 / sc)
    col = nb.rgb(C('#dcc184'))
    col = wash(nb, B, col, C('#f3e2b2'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#b18a4c'), 0.5, 0.45, 0.85)
    strata = nb.wave(nb.warp(Ps, 0.1, 3.0), 4.5, 'RINGS', 'X', 'SIN', distortion=2.0, detail=1, rings_dir='SPHERICAL')
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.sstep(0.55, 0.8, strata), 0.15, 0.3), 0.5), col, C('#fff3cf'))
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.sstep(0.2, 0.05, strata), 0.15, 0.3), 0.35), col, C('#a2733a'))
    pv = nb.voronoi(Ps, 9.0, 'F1', rand=0.9)
    pits = nb.mul(nb.sstep(0.14, 0.08, pv.outputs['Distance']), nb.sstep(0.75, 0.8, nb.sep(pv.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(pits, 0.8), col, C('#6a4a22'))
    edge = nb.sstep(0.52, 0.58, nb.pointiness())
    col = nb.mixc(nb.mul(edge, 0.55), col, C('#fff7e0'))
    return finish(nb, P, dict(p, shadow=(0.62, 0.5, 0.7)), col)


def rec_gum(nb, P, p):
    """Gum jaws: juicy pink-red gums with darker gum line; teeth = yellowed enamel, brown roots, a few cavities."""
    tooth, _, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    col = nb.rgb(C('#d84a66'))
    col = wash(nb, B, col, C('#f07a90'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#9e2648'), 0.45, 0.45, 0.85)
    tcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#f6eab8'), C('#fff8de'))
    tcol = wash(nb, dict(B, low=nb.inv(B['low'])), tcol, C('#d6b25c'), 0.6, 0.45, 0.8)
    cv = nb.voronoi(P, 6.0, 'F1', rand=0.9)
    cav = nb.mul(nb.sstep(0.12, 0.07, cv.outputs['Distance']), nb.sstep(0.82, 0.86, nb.sep(cv.outputs['Color'])[0]))
    tcol = nb.mixc(cav, tcol, C('#4a2c14'))
    col = nb.mixc(tooth, col, tcol)
    return finish(nb, P, dict(p, glint=0.7, glint_lo=0.9), col, gmask=nb.sub(1.0, cav))


def rec_pili(nb, P, p):
    """Segmented olive tentacles: alternating lighter rings along the length (mask R = u along the tentacle)."""
    u, _, _ = nb.mask_rgb()
    B = brush(nb, P, p)
    col = nb.rgb(C('#8b9a32'))
    col = wash(nb, B, col, C('#b0b84a'), 0.5, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#5e7026'), 0.45, 0.45, 0.85)
    seg = nb.sstep(0.45, 0.8, nb.sin(nb.mul(u, p.get('segs', 14) * math.pi * 2)))
    col = nb.mixc(nb.mul(dab_mask(nb, B, seg, 0.15, 0.25), 0.6), col, C('#dcd876'))
    groove = nb.sstep(-0.75, -0.95, nb.sin(nb.mul(u, p.get('segs', 14) * math.pi * 2)))
    col = nb.mixc(nb.mul(groove, 0.55), col, C('#3f4a1a'))
    tip = nb.sstep(0.85, 0.97, u)
    col = nb.mixc(nb.mul(tip, 0.7), col, C('#d6a640'))
    return finish(nb, P, dict(p, glint=0.5, glint_lo=0.92), col, aow=nb.sub(1.0, nb.mul(groove, 0.4)))


def rec_core(nb, P, p):
    """Glowing weak-point core: hot yellow centre facing out, orange body, ruby rim, soft swirls, painted glint."""
    q = nb.vsub(P, p.get('c', (0, 0, 0)))
    B = brush(nb, q, dict(p, dab=4.0))
    N = nb.geom().outputs['Normal']
    face = nb.clamp01(nb.dot(N, tuple(Vector(p.get('n', (0, -1, 0.4))).normalized())))
    sw = nb.wave(nb.warp(q, 0.25, 2.0), 3.0, 'RINGS', 'X', 'SIN', distortion=3.0, detail=1, rings_dir='SPHERICAL')
    col = nb.mixc(nb.sstep(0.2, 0.9, face), C('#e2421c'), C('#ff9a26'))
    col = nb.mixc(nb.mul(nb.sstep(0.7, 1.0, face), 0.9), col, C('#ffe27a'))
    col = nb.mixc(nb.mul(nb.sstep(0.6, 0.9, sw), 0.35), col, C('#ffd06a'))
    em = nb.mixc(nb.sstep(0.2, 0.95, face), C('#8a1a04'), C('#ff8a1e'))
    em = nb.mixc(nb.mul(nb.sstep(0.75, 1.0, face), 0.8), em, C('#ffd36a'))
    return finish(nb, q, dict(p, dab=4.0, glint=1.0, glint_lo=0.86, contrast=0.4, shade=0.6), col, emit=em)


def armor_plate(name, bvh, center, d, ang, thick, rng, segs=30, rings=6, base_h=0.0):
    n = Vector(d).normalized()
    t1 = any_perp(n)
    t2 = n.cross(t1)
    offs = [rng.uniform(-0.5, 0.5) for _ in range(6)]
    verts, faces = [], []
    top_idx = []
    for j in range(rings + 1):
        fr = j / rings
        row = []
        for k in range(segs if j > 0 else 1):
            ph = TAU * k / segs
            edge = 1 + 0.16 * math.sin(3 * ph + offs[0]) + 0.1 * math.sin(5 * ph + offs[1]) + 0.06 * math.sin(9 * ph + offs[2])
            edge += 0.05 * (1 if math.sin(13 * ph + offs[3]) > 0 else -1)
            a = ang * fr * edge
            axis = (t1 * math.cos(ph) + t2 * math.sin(ph))
            rot_ax = n.cross(axis).normalized() if j > 0 else t1
            dd = (Quaternion(rot_ax, a) @ n) if j > 0 else n
            ps, ns = surface_point(bvh, center, dd)
            h = base_h + thick * (1 - fr ** 6) * (0.9 + 0.2 * fbm(ps * 0.9 + Vector(offs[:3]), 2)) + 0.08
            row.append(len(verts))
            verts.append(ps + ns * h)
        top_idx.append(row)
    # bottom ring (sunk into the body)
    bot = []
    for k in range(segs):
        p_edge = Vector(verts[top_idx[-1][k]])
        ps, ns = surface_point(bvh, center, (p_edge - center).normalized())
        bot.append(len(verts))
        verts.append(ps - ns * 0.15)
    for k in range(segs):
        k2 = (k + 1) % segs
        faces.append((top_idx[0][0], top_idx[1][k], top_idx[1][k2]))
        for j in range(1, rings):
            faces.append((top_idx[j][k], top_idx[j + 1][k], top_idx[j + 1][k2], top_idx[j][k2]))
        faces.append((top_idx[rings][k], bot[k], bot[k2], top_idx[rings][k2]))
    ob = mesh_obj(name, verts, faces)
    recalc_normals(ob)
    return ob


def build_boss_plaque():
    rng = seed(14)
    C = Vector((0, 0, 0))
    P = [ellipsoid('main', (0, 0, 0), (5.0, 4.2, 4.5), seg=48, rings=24)]
    for d in fib_sphere(40, 0.15, rng):
        if rng.random() < 0.4:
            continue
        r = rng.uniform(1.0, 2.1)
        c = Vector((d.x * 4.6, d.y * 3.8, d.z * 4.1)) * 0.92
        if d.y < -0.6 and d.z < 0.1:
            r *= 0.6
        P.append(ellipsoid('lump', c, (r, r, r * rng.uniform(0.8, 1.0)), seg=20, rings=10))
    body = union_remesh('boss_body', P, voxel=0.11, smooth_iter=7, smooth=0.7)
    displace(body, lambda c, n: 0.3 * fbm(c * 0.25 + Vector((3, 3, 1)), 2) + 0.1 * fbm(c * 0.9, 3))
    decimate_to(body, 15000)
    set_smooth(body)
    bvh = bvh_of(body)
    mouth_c = Vector((0, -4.0, -1.9))
    # core weak point: front upper
    core_c, core_n = surface_point(bvh, C, Vector((0, -1, 0.42)))
    core_c = core_c + core_n * 0.25
    core = ico('core', 0.95, 4)
    core.data.transform(Matrix.Translation(core_c))
    # fleshy socket lip around the core
    t1 = any_perp(core_n)
    t2 = core_n.cross(t1)
    sock_c = core_c - core_n * 0.12
    ring = [sock_c + (t1 * math.cos(TAU * k / 24) + t2 * math.sin(TAU * k / 24)) * 0.98 for k in range(25)]
    v, f, _, _ = sweep(ring, [0.26 + 0.04 * math.sin(k * 2.1) for k in range(25)], 8, cap_end=False)
    sock = mesh_obj('socket', v, f)
    merge_doubles(sock, 1e-4)
    body = join([body, sock], 'boss_body')
    # armor plates
    dirs = [(0, 0.15, 1), (-0.75, -0.45, 0.55), (0.75, -0.45, 0.55), (-1, 0.15, -0.05), (1, 0.15, -0.05), (0, 0.85, 0.35)]
    plates = []
    for i, d in enumerate(dirs):
        ang = math.radians(rng.uniform(27, 33))
        th = rng.uniform(0.34, 0.42)
        tier1 = armor_plate('a', bvh, C, d, ang, th, rng, segs=32, rings=5)
        d2 = (Vector(d).normalized() + any_perp(Vector(d).normalized()) * rng.uniform(-0.1, 0.1)).normalized()
        tier2 = armor_plate('b', bvh, C, d2, ang * rng.uniform(0.5, 0.6), th * 0.75, rng, segs=26, rings=4,
                            base_h=th * 0.8)
        pl = join([tier1, tier2], 'armor_%d' % (i + 1))
        displace(pl, lambda c, n: 0.035 * fbm(c * 1.6, 2))
        set_smooth(pl, sharp_angle=50)
        pc, pn = surface_point(bvh, C, Vector(d))
        plates.append((pl, pc + pn * 0.3))
    # jaws (hinge behind the mouth)
    H = Vector((0, -2.6, -1.85))
    def arc(z, ry, rx, y0, n=20, a0=78):
        return [Vector((rx * math.sin(math.radians(a)), y0 - ry * math.cos(math.radians(a)), z))
                for a in [(-a0 + 2 * a0 * i / (n - 1)) for i in range(n)]]
    up_arc = arc(-1.2, 1.0, 2.4, -3.35)
    v, f, _, _ = sweep(up_arc, [0.3 + 0.06 * math.sin(math.pi * i / 19) for i in range(20)], 10, cap_end=True,
                       cap_start=True, round_cap=0.7, aspect=(1.0, 1.2))
    ulip = mesh_obj('ulip', v, f)
    set_mask(ulip, (0, 0, 0))
    teeth = []
    for k in range(11):
        t = (k + 0.5) / 11
        bp = up_arc[int(t * 19)]
        L = rng.uniform(0.85, 1.25) * (1.3 if k in (1, 9) else 1.0)
        tip = bp + Vector((0, -0.25, -L))
        v, f, _, _ = sweep([bp + Vector((0, 0.05, 0.15)), bp.lerp(tip, 0.45) + Vector((0, -0.05, 0)), tip],
                           [0.27, 0.18, 0.035], 7, cap_end=True, round_cap=0.4)
        tt = mesh_obj('tooth', v, f)
        set_mask(tt, (1, 0, 0))
        teeth.append(tt)
    jaw_upper = join([ulip] + teeth, 'jaw_upper')
    lo_arc = arc(-2.55, 1.2, 2.2, -3.25)
    v, f, _, _ = sweep(lo_arc, [0.36 + 0.08 * math.sin(math.pi * i / 19) for i in range(20)], 10, cap_end=True,
                       cap_start=True, round_cap=0.7, aspect=(1.0, 1.2))
    llip = mesh_obj('llip', v, f)
    chin = ellipsoid('chin', (0, -3.6, -2.95), (1.9, 1.0, 0.6), seg=20, rings=10)
    lower = union_remesh('lower', [llip, chin], voxel=0.07, smooth_iter=4, smooth=0.6)
    decimate_to(lower, 1400)
    set_mask(lower, (0, 0, 0))
    lteeth = []
    for k in range(10):
        t = (k + 0.5) / 10
        bp = lo_arc[int(t * 19)]
        L = rng.uniform(0.7, 1.05) * (1.35 if k in (1, 8) else 1.0)
        tip = bp + Vector((0, -0.2, L))
        v, f, _, _ = sweep([bp - Vector((0, -0.05, 0.15)), bp.lerp(tip, 0.45) + Vector((0, -0.05, 0)), tip],
                           [0.25, 0.17, 0.035], 7, cap_end=True, round_cap=0.4)
        tt = mesh_obj('tooth', v, f)
        set_mask(tt, (1, 0, 0))
        lteeth.append(tt)
    jaw_lower = join([lower] + lteeth, 'jaw_lower')
    # tentacles: thick segmented pili
    tents = []
    tdirs = [(-0.92, 0.2, -0.35), (0.92, 0.2, -0.35), (-0.65, 0.45, 0.6), (0.65, 0.45, 0.6)]
    for i, d in enumerate(tdirs):
        d = Vector(d).normalized()
        p0, n0 = surface_point(bvh, C, d)
        side = n0.cross(UP).normalized()
        n = 60
        L = rng.uniform(5.4, 6.0)
        pts, rad, us = [], [], []
        ph = rng.uniform(0, TAU)
        for k in range(n):
            t = k / (n - 1)
            wv = side * (1.6 * math.sin(t * 4.6 + ph) * t) + UP * (1.9 * t * t * (1 if d.z > 0 else 0.6))
            pts.append(p0 - n0 * 0.5 + n0 * (L * t) + wv)
            base = 0.85 * (1 - t) ** 1.1 + 0.3 + 0.08 * math.exp(-((t - 0.95) / 0.04) ** 2)
            rad.append(base * (1 + 0.17 * max(0.0, math.sin(t * 13 * math.pi)) ** 0.6))
        v, f, _, uu = sweep(pts, rad, 12, cap_end=True, round_cap=0.7)
        te = mesh_obj('tentacle_%d' % (i + 1), v, f)
        set_mask(te, per_vertex=[(x, 0, 0) for x in uu])
        tents.append((te, p0))
    for o in (body, core):
        set_mask(o, (0, 0, 0))
    g1 = BakeGroup('boss_body', [Part(body, rec_plaque, dict(scale=4.0, mouth_c=tuple(mouth_c)), ao_dist=1.2)],
                   res=1024, ao_amt=0.75).bake()
    finalize(g1, rough=0.7)
    g2 = BakeGroup('boss_armor', [Part(pl, rec_tartar, dict(scale=2.0), ao_dist=0.5) for pl, _ in plates],
                   res=512).bake()
    finalize(g2, rough=0.85)
    g4 = BakeGroup('boss_core', [Part(core, rec_core, dict(c=tuple(core_c), n=tuple(core_n)), ao_local=True,
                                      ao_dist=0.2)], res=256, ao_amt=0.3, emit=True).bake()
    finalize(g4, emissive_strength=2.4, rough=0.35)
    g3 = BakeGroup('boss_limbs', [Part(jaw_upper, rec_gum, ao_dist=0.4), Part(jaw_lower, rec_gum, ao_dist=0.4)] +
                   [Part(te, rec_pili, dict(segs=13), ao_dist=0.5) for te, _ in tents],
                   res=1024).bake()
    finalize(g3, rough=0.65)
    for pl, pc in plates:
        set_origin(pl, pc)
    set_origin(core, core_c)
    set_origin(jaw_upper, H)
    set_origin(jaw_lower, H)
    for te, p0 in tents:
        set_origin(te, p0)
    return [body] + [pl for pl, _ in plates] + [core, jaw_upper, jaw_lower] + [te for te, _ in tents]


# ---- 23. biofilm ---------------------------------------------------------------------------------

def rec_biofilm(nb, P, p):
    """Biofilm: translucent lime slime with pale bubbles over a dark moss core, olive rods, sage polyps with
    magenta heads and glowing yellow spots.  mask R slime, G rod, B polyp; mask2 R polyp head."""
    slime, rod, polyp = nb.mask_rgb()
    head, _, _ = nb.mask_rgb('mask2')
    B = brush(nb, P, dict(p, dab=4.0))
    core = nb.rgb(C('#356a22'))
    core = wash(nb, B, core, C('#4f8a2a'), 0.55, 0.35, 0.8)
    core = wash(nb, dict(B, low=nb.inv(B['low'])), core, C('#1f4a1c'), 0.45, 0.45, 0.85)
    bv = nb.voronoi(P, 5.0, 'F1', rand=0.9)
    bub = nb.mul(nb.sstep(0.24, 0.18, bv.outputs['Distance']), nb.sstep(0.5, 0.55, nb.sep(bv.outputs['Color'])[0]))
    bd = nb.vsub(nb.vscale(P, 5.0), bv.outputs['Position'])
    bhi = nb.mul(bub, nb.sstep(0.07, 0.04, nb.vlen(nb.vadd(bd, (0.06, 0.06, -0.09)))))
    scol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#78c83a'), C('#a8e45a'))
    scol = nb.mixc(nb.mul(bub, 0.55), scol, C('#d4f69a'))
    scol = nb.mixc(bhi, scol, C('#f6ffe6'))
    rcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#b4ac38'), C('#dcd462'))
    pcol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#a6c878'), C('#d0e6a4'))
    sv = nb.voronoi(P, 22.0, 'F1')
    spots = nb.sstep(0.3, 0.2, sv.outputs['Distance'])
    hcol = nb.mixc(spots, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#a42c8e'), C('#d04ab0')), C('#ffd84a'))
    col = nb.mixc(slime, core, scol)
    col = nb.mixc(rod, col, rcol)
    col = nb.mixc(polyp, col, pcol)
    col = nb.mixc(head, col, hcol)
    alpha = nb.lerp(1.0, nb.add(0.5, nb.mul(bub, 0.3)), slime)
    em = nb.mixc(nb.mul(head, spots), (0, 0, 0), C('#c08a10'))
    return finish(nb, P, dict(p, dab=4.0, glint=0.9, glint_lo=0.88), col, alpha=alpha, emit=em, gmask=head)


def build_biofilm():
    rng = seed(23)
    blobs = []
    for k in range(11):
        a = rng.uniform(0, TAU)
        rr = math.sqrt(rng.random()) * 0.75
        x, y = math.cos(a) * rr, math.sin(a) * rr * 0.75
        r = rng.uniform(0.45, 0.7) * (1.1 - 0.35 * rr)
        blobs.append(((x, y, r * 0.35 + (0.75 - rr) * 0.35), (r, r * 0.95, r * rng.uniform(0.55, 0.75))))
    def mound(name, k, tris, vox):
        pcs = [ellipsoid('b', Vector(c) * Vector((1, 1, 1)), Vector(rad) * k, seg=20, rings=10) for c, rad in blobs]
        pcs.append(ellipsoid('base', (0, 0, 0.05), (1.25 * k, 0.95 * k, 0.25 * k)))
        ob = union_remesh(name, pcs, voxel=vox, smooth_iter=5, smooth=0.6)
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0.0),
                                   plane_no=(0, 0, -1), clear_outer=True)
        edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.to_mesh(ob.data)
        bm.free()
        decimate_to(ob, tris)
        set_smooth(ob)
        return ob
    slime = mound('slime', 1.0, 2600, 0.03)
    displace(slime, lambda c, n: 0.02 * fbm(c * 4, 2) if c.z > 0.03 else 0.0)
    core = mound('core', 0.72, 1100, 0.04)
    sb = bvh_of(slime)
    cb = bvh_of(core)
    rods = []
    for k in range(22):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0.15, 1))).normalized()
        ps, ns = surface_point(sb, Vector((0, 0, 0.1)), d)
        pc, _ = surface_point(cb, Vector((0, 0, 0.1)), d)
        c = pc.lerp(ps, rng.uniform(0.45, 1.05))
        ax = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        L = rng.uniform(0.1, 0.16)
        v, f, _, _ = sweep([c - ax * L, c, c + ax * L], 0.05, 6, cap_start=True, cap_end=True, round_cap=1.0)
        rods.append(mesh_obj('r', v, f))
    rodm = join(rods)
    set_mask(rodm, (0, 1, 0))
    polyps = []
    for k in range(8):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-0.8, 0.8), rng.uniform(0.6, 1.4))).normalized()
        ps, ns = surface_point(sb, Vector((0, 0, 0.1)), d)
        L = rng.uniform(0.2, 0.4)
        top = ps + (ns + Vector((0, 0, 0.6))).normalized() * L
        v, f, _, _ = sweep([ps - ns * 0.1, ps.lerp(top, 0.5) + Vector((rng.uniform(-0.04, 0.04), 0, 0)), top],
                           [0.045, 0.03, 0.035], 6, cap_end=False)
        st = mesh_obj('stalk', v, f)
        set_mask(st, (0, 0, 1))
        hr = rng.uniform(0.07, 0.11)
        hd = ellipsoid('head', top + Vector((0, 0, hr * 0.6)), (hr, hr, hr * 0.8), seg=10, rings=6)
        set_mask(hd, (0, 0, 1))
        set_mask(hd, (1, 0, 0), name='mask2')
        polyps += [st, hd]
    pm = join(polyps)
    set_mask(core, (0, 0, 0))
    set_mask(slime, (1, 0, 0))
    for o in (core, slime, rodm):
        set_mask(o, (0, 0, 0), name='mask2')
    st_ = [o for o in [pm] if 'mask2' not in o.data.color_attributes]
    for o in st_:
        set_mask(o, (0, 0, 0), name='mask2')
    bio = join([core, rodm, pm, slime], 'biofilm')
    assign_faces(bio, 'mask', 0, 1)
    grp = BakeGroup('biofilm', [Part(bio, rec_biofilm, ao_dist=0.2)], res=512, ao_amt=0.6, alpha=True,
                    emit=True).bake()
    finalize_multi(grp, [('', dict(rough=0.7)), ('_slime', dict(alpha_mode='BLEND', rough=0.35))])
    co = get_co(bio)
    co[:, 2] -= co[:, 2].min()
    set_co(bio, co)
    return [bio]


# ---- 18. membrane barrier --------------------------------------------------------------------

def rec_barrier(nb, P, p):
    """Membrane barrier: translucent rose sheet, lighter cell blobs, hand-drawn magenta capillaries that glow,
    deeper pink rolled rims.  mask R = sheet."""
    sheet, _, _ = nb.mask_rgb()
    B = brush(nb, P, dict(p, dab=4.0))
    col = nb.rgb(C('#f2a2c6'))
    col = wash(nb, B, col, C('#ffc8de'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#d48ad6'), 0.4, 0.45, 0.85)
    cells = nb.inv(nb.sstep(0.05, 0.45, nb.voronoi(nb.warp(P, 0.08, 2.0), 4.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']))
    col = nb.mixc(nb.mul(dab_mask(nb, B, cells, 0.2, 0.3), 0.5), col, C('#ffe2ee'))
    nv = nb.voronoi(nb.warp(P, 0.08, 2.0), 4.0, 'F1')
    nuc = nb.sstep(0.16, 0.11, nv.outputs['Distance'])
    col = nb.mixc(nb.mul(nuc, 0.45), col, C('#c98ad8'))
    def capillary(off, sc, w):
        n = nb.nfac(nb.warp(nb.vadd(P, off), 0.2, 2.0), sc, 2)
        return nb.sstep(1.0 - w, 1.0 - w * 0.4, nb.inv(nb.mul(nb.absf(nb.sub(n, 0.5)), 2.0)))
    v1 = nb.mul(capillary((0, 0, 0), 0.8, 0.028), nb.sstep(0.35, 0.5, nb.nfac(nb.vadd(P, (2, 5, 1)), 0.9, 2)))
    v2 = nb.mul(capillary((3, 3, 3), 1.8, 0.022), nb.sstep(0.55, 0.65, nb.nfac(nb.vadd(P, (7, 1, 2)), 1.2, 2)))
    vv = nb.math('MAXIMUM', v1, nb.mul(v2, 0.8))
    col = nb.mixc(vv, col, C('#d23a78'))
    rim = nb.inv(sheet)
    col = nb.mixc(rim, col, nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#d8628e'), C('#f08ab0')))
    alpha = nb.lerp(1.0, nb.add(0.34, nb.add(nb.mul(vv, 0.55), nb.mul(cells, 0.12))), sheet)
    em = nb.mixc(nb.mul(vv, sheet), (0, 0, 0), C('#9a0c48'))
    return finish(nb, P, dict(p, dab=4.0), col, alpha=alpha, emit=em)


def build_membrane_barrier():
    rng = seed(18)
    nx, nz = 8, 30
    W, Ht = 1.0, 4.0
    verts, faces = [], []
    def surf(x, z):
        return Vector((x, -0.16 * math.cos(math.pi * x / W) * (1 - 0.25 * (2 * z / Ht) ** 2) + 0.025 * math.sin(z * 2.7 + x * 3),
                       z))
    for j in range(nz + 1):
        for i in range(nx + 1):
            x = -W / 2 + W * i / nx
            z = -Ht / 2 + Ht * j / nz
            verts.append(surf(x, z))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    sheet = mesh_obj('sheet', verts, faces)
    set_mask(sheet, (1, 0, 0))
    rims = []
    for x in (-W / 2, W / 2):
        pts = [surf(x, -Ht / 2 - 0.02 + (Ht + 0.04) * k / 24) for k in range(25)]
        rad = [0.06 * (1 + 0.15 * math.sin(k * 1.3)) for k in range(25)]
        v, f, _, _ = sweep(pts, rad, 6, cap_start=True, cap_end=True, round_cap=0.8)
        rims.append(mesh_obj('rim', v, f))
    for z in (-Ht / 2, Ht / 2):
        pts = [surf(-W / 2 + W * k / 8, z) for k in range(9)]
        v, f, _, _ = sweep(pts, 0.05, 6, cap_start=False, cap_end=False)
        rims.append(mesh_obj('rim', v, f))
    rimo = join(rims)
    set_mask(rimo, (0, 0, 0))
    bar = join([sheet, rimo], 'barrier')
    assign_faces(bar, 'mask', 0, 1)
    grp = BakeGroup('membrane_barrier', [Part(bar, rec_barrier, ao_dist=0.1)], res=512, ao_amt=0.5, alpha=True,
                    emit=True).bake()
    finalize_multi(grp, [('', dict(rough=0.6)), ('_sheet', dict(alpha_mode='BLEND', double_sided=True, rough=0.4,
                                                          emissive_strength=1.0))])
    return [bar]


# ---- 25. magnifying glass (clinic intro prop) -------------------------------------------------

def rec_paint(nb, P, p):
    """Generic painted prop: flat local colour p['c'] + optional washes c2 (light patches) / c3 (dark patches),
    painted light edges, optional glint, constant emit / alpha."""
    B = brush(nb, P, p)
    col = nb.rgb(C(p['c']))
    if p.get('c2'):
        col = wash(nb, B, col, C(p['c2']), p.get('w2', 0.5), 0.35, 0.8)
    if p.get('c3'):
        col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C(p['c3']), p.get('w3', 0.4), 0.45, 0.85)
    if p.get('edge'):
        e = nb.sstep(0.51, 0.57, nb.pointiness())
        col = nb.mixc(nb.mul(e, p['edge']), col, C(p.get('edge_c', '#fffaf0')))
    if p.get('stripe'):
        # soft painted stripe band along an axis: (axis index, centre, half width, colour)
        ax, c0, hw, sc = p['stripe']
        x = nb.sep(P)[ax]
        band = nb.sstep(hw + 0.01, hw - 0.01, nb.absf(nb.sub(x, c0)))
        col = nb.mixc(dab_mask(nb, B, band, 0.1, 0.15), col, C(sc))
    extra = {}
    if 'emit' in p:
        extra['emit'] = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C(p['emit'], 0.85), C(p['emit']))
    if 'alpha' in p:
        extra['alpha'] = p['alpha']
    return finish(nb, P, p, col, **extra)


def rec_glass(nb, P, p):
    """Painted glass: pale tint, two diagonal cartoon glint strokes, brighter rim; mostly transparent.
    p: c (tint), alpha, axes=(i, j) plane of the glint strokes, c0 centre, size."""
    B = brush(nb, P, dict(p, dab=6.0))
    i, j = p.get('axes', (0, 2))
    q = nb.vsub(P, p.get('c0', (0.0, 0.0, 0.0)))
    comps = nb.sep(q)
    a, b = comps[i], comps[j]
    s = p.get('size', 0.36)
    u = nb.mul(nb.add(a, b), 0.7071 / s)
    v = nb.mul(nb.sub(b, a), 0.7071 / s)
    v = nb.add(v, nb.mul(nb.sub(B['bristle'], 0.5), 0.03))
    g1 = nb.mul(nb.sstep(0.1, 0.07, nb.absf(nb.sub(v, 0.5))), nb.sstep(0.36, 0.28, nb.absf(u)))
    g2 = nb.mul(nb.sstep(0.045, 0.025, nb.absf(nb.sub(v, 0.68))), nb.sstep(0.22, 0.16, nb.absf(u)))
    gl = nb.math('MAXIMUM', g1, g2)
    col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C(p.get('c', '#cfeaff')), C(p.get('c2', '#eef8ff')))
    rim = nb.sstep(p.get('rim0', 0.8), p.get('rim1', 0.97), nb.div(nb.vlen(nb.comb(a, b, 0.0)), s))
    col = nb.mixc(nb.mul(rim, 0.5), col, C(p.get('rim_c', '#9fc8ec')))
    col = nb.mixc(gl, col, (1.0, 1.0, 1.0))
    alpha = nb.add(p.get('alpha', 0.28), nb.add(nb.mul(gl, 0.7), nb.mul(rim, 0.25)))
    return dict(color=col, alpha=nb.clamp01(alpha))


def bake_sets(name, sets):
    """Bake several part sets, each into its own atlas + final material 'M_<group>', then join every part into one
    object called `name`.  sets: [(group_name, parts, BakeGroup kwargs, final material kwargs), ...]"""
    objs = []
    for gname, parts, gkw, mkw in sets:
        grp = BakeGroup(gname, parts, **gkw).bake()
        finalize(grp, **mkw)
        objs += [p.ob for p in parts]
    return join(objs, name)


BRASS = dict(c='#dc9226', c2='#f8c34c', c3='#9e5212', w3=0.55, edge=0.5, edge_c='#ffe08a', glint=1.0, glint_lo=0.88,
             shadow=(0.56, 0.36, 0.46), contrast=0.75)


def build_magnifying_glass():
    seed(25)
    R, rt = 0.42, 0.08                                     # ring centre-line radius, tube radius -> outer ~0.5
    def torus(name, R_, r_, sides, seg, y0=0.0, ky=1.25):
        prof = [(R_ + r_ * math.cos(TAU * j / sides), y0 + ky * r_ * math.sin(TAU * j / sides)) for j in range(sides + 1)]
        ob = lathe_obj(name, prof, seg=seg, axis='Y', close_top=False, close_bottom=False)
        recalc_normals(ob)
        return ob
    ringo = torus('ring', R, rt, 14, 56)
    lipo = torus('lip', R - 0.07, 0.022, 6, 40, y0=0.035, ky=1.0)
    neck = lathe_obj('neck', [(0.0, -0.66), (0.075, -0.66), (0.085, -0.635), (0.075, -0.61), (0.058, -0.6),
                              (0.05, -0.54), (0.062, -0.5), (0.0, -0.46)], seg=18, axis='Z')
    stud = ellipsoid('stud', (0.0, -0.03, R + rt * 0.75), (0.045, 0.045, 0.04), seg=10, rings=6)
    frame_parts = [Part(o, rec_paint, dict(BRASS), ao_dist=0.08) for o in (ringo, lipo, neck, stud)]
    # chunky cartoon wooden handle (pointing down = glTF -Y)
    prof = [(0.0, -0.64), (0.062, -0.64), (0.066, -0.7), (0.078, -0.8), (0.088, -0.93), (0.086, -1.04),
            (0.074, -1.14), (0.068, -1.2), (0.084, -1.24), (0.094, -1.28), (0.086, -1.32), (0.05, -1.345), (0.0, -1.35)]
    prof = list(reversed(prof))
    handle = lathe_obj('handle', prof, seg=22, axis='Z')
    hparts = [Part(handle, rec_paint, dict(c='#b8562c', c2='#d9773e', c3='#8a3a22', w3=0.5, sdir=(0.05, 0.0, 1.0),
                                           sdir2=(-0.05, 0.1, 1.0), stretch=10.0, edge=0.3, edge_c='#f0a060',
                                           stripe=(2, -1.215, 0.018, '#ffe2a8'), glint=0.6, glint_lo=0.92),
                   ao_dist=0.08)]
    # bulged lens disc (faces -Y in Blender = glTF +Z)
    lens = lathe_obj('lens', [(0.0, -0.045), (0.2, -0.036), (0.31, -0.016), (0.355, 0.0), (0.31, 0.016),
                              (0.2, 0.036), (0.0, 0.045)], seg=40, axis='Y')
    recalc_normals(lens)
    for o in (ringo, lipo, neck, stud, handle, lens):
        set_smooth(o)
    g1 = BakeGroup('magnifying_glass', frame_parts + hparts, res=512, ao_amt=0.6).bake()
    finalize(g1, rough=0.45)
    frame = join([ringo, lipo, neck, stud], 'frame')
    g2 = BakeGroup('magnifying_lens', [Part(lens, rec_glass, dict(axes=(0, 2), size=0.36, c='#bfe6ff', c2='#e4f6ff',
                                                                   alpha=0.3), ao_dist=0.02)],
                   res=128, ao_amt=0.0, alpha=True, kuwahara=0).bake()
    finalize(g2, alpha_mode='BLEND', rough=0.15)
    for o in (frame, handle, lens):
        set_origin(o, (0, 0, 0))
    return [frame, handle, lens]


# ---- 26. clinic room props (cute cartoon cell-doctor office) --------------------------------------------

def rbox(name, size, bevel=0.05, segs=2, center=(0, 0, 0), taper=None):
    """Rounded box (bevelled cube) of full size (sx, sy, sz) at center."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.49), segments=segs,
                        affect='EDGES', profile=0.5)
    if taper:
        for v in bm.verts:
            k = 1.0 + taper * (v.co.z / size[2])
            v.co.x *= k
            v.co.y *= k
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    ob = bm_obj(name, bm)
    set_smooth(ob, sharp_angle=60)
    return ob


def cyl(name, r, z0, z1, seg=24, axis='Z', bevel=0.3, center=(0, 0, 0)):
    """Rounded-edge cylinder via lathe (bevel = fraction of radius used for the rounded rim)."""
    b = min(r * bevel, (z1 - z0) * 0.45)
    prof = [(0.0, z0), (r - b, z0), (r - b * 0.3, z0 + b * 0.3), (r, z0 + b), (r, z1 - b), (r - b * 0.3, z1 - b * 0.3),
            (r - b, z1), (0.0, z1)]
    ob = lathe_obj(name, prof, seg=seg, axis=axis)
    ob.data.transform(Matrix.Translation(Vector(center)))
    recalc_normals(ob)
    set_smooth(ob, sharp_angle=70)
    return ob


CREAM = dict(c='#fbead2', c2='#fff6e8', c3='#e6c9a8', edge=0.55)
MINT = dict(c='#9edbc8', c2='#c2efdf', c3='#6fb8a8', edge=0.5, edge_c='#e8fff6')
TEAL = dict(c='#4fbcab', c2='#7ed8c6', c3='#2f8f86', edge=0.45, edge_c='#c8fff0')
PINK = dict(c='#f59ab8', c2='#ffc0d4', c3='#d8678e', edge=0.5, edge_c='#ffe6ee')
GOLD = dict(BRASS, c='#f2bb44', c2='#ffe07a')
CHROME = dict(c='#d6dae8', c2='#f4f6fc', c3='#9aa0ba', edge=0.6, edge_c='#ffffff', glint=1.0, glint_lo=0.86,
              shadow=(0.6, 0.6, 0.85))
INK = dict(c='#3a2a3a', c2='#5a4058', glint=0.6, glint_lo=0.9)
WOOD = dict(c='#c0743e', c2='#dc9654', c3='#94502c', w3=0.5, stretch=9.0, edge=0.4, edge_c='#f4b878')


def wood_dir(axis):
    d = {'X': (1.0, 0.05, 0.05), 'Y': (0.05, 1.0, 0.05), 'Z': (0.05, 0.05, 1.0)}[axis]
    return dict(WOOD, sdir=d, sdir2=d)


def build_exam_table():
    P_ = []
    P_.append(Part(rbox('base', (2.5, 1.15, 0.98), 0.09, center=(0, 0, 0.6)), rec_paint, dict(CREAM), ao_dist=0.3))
    P_.append(Part(rbox('kick', (2.3, 1.0, 0.12), 0.04, center=(0, 0, 0.06)), rec_paint,
                   dict(c='#c9786a', c2='#e0968a', c3='#a85a54', edge=0.3), ao_dist=0.2))
    for x in (-0.6, 0.6):
        for z in (0.83, 0.4):
            P_.append(Part(rbox('drawer', (1.0, 0.07, 0.34), 0.045, center=(x, -0.58, z)), rec_paint, dict(PINK),
                           ao_dist=0.1))
            P_.append(Part(ellipsoid('knob', (x, -0.64, z), (0.065, 0.05, 0.065), seg=12, rings=6), rec_paint,
                           dict(GOLD), ao_dist=0.05))
    # big pillowy cushion with tufting buttons
    P_.append(Part(rbox('cushion', (3.1, 1.45, 0.34), 0.15, segs=4, center=(0, 0, 1.25)), rec_paint,
                   dict(TEAL, sdir=(1.0, 0.1, 0.1)), ao_dist=0.25))
    for i in range(5):
        for y in (-0.45, 0.45):
            P_.append(Part(ellipsoid('button', (-1.2 + i * 0.6, y, 1.418), (0.045, 0.045, 0.02), seg=8, rings=4),
                           rec_paint, dict(c='#2a7a72', c2='#3a948a'), ao_dist=0.04))
    # paper sheet + rolled pillow
    P_.append(Part(rbox('paper', (2.25, 0.98, 0.025), 0.01, segs=1, center=(-0.28, 0.0, 1.43)), rec_paint,
                   dict(c='#fffdf8', c2='#eef0fb', c3='#e4e0f4', w3=0.3, shadow=(0.7, 0.72, 0.92)), ao_dist=0.05))
    pil = cyl('pillow', 0.14, -0.55, 0.55, seg=20, axis='Y', bevel=0.6, center=(1.12, 0.0, 1.5))
    P_.append(Part(pil, rec_paint, dict(c='#fff8f2', c2='#ffffff', c3='#f2dce6', stripe=(1, 0.0, 0.16, '#f59ab8'),
                                        shadow=(0.7, 0.68, 0.9)), ao_dist=0.1))
    ob = bake_sets('exam_table', [('exam_table', P_, dict(res=512, ao_amt=0.7), dict(rough=0.75))])
    set_origin(ob, (0, 0, 0))
    return ob


def jar(name, x, y, z0, r, h, rng):
    body = lathe_obj(name, [(0.0, z0), (r * 0.92, z0), (r, z0 + 0.04), (r, z0 + h * 0.82), (r * 0.8, z0 + h * 0.92),
                            (r * 0.78, z0 + h), (0.0, z0 + h)], seg=14, axis='Z')
    body.data.transform(Matrix.Translation((x, y, 0)))
    lid = cyl(name + '_lid', r * 0.86, z0 + h * 0.96, z0 + h * 1.12, seg=14, bevel=0.5, center=(x, y, 0))
    return body, lid


def build_cabinet():
    """Low, wide glass-front medicine cabinet (fits the clinic bench box 4.6 x 1.5 x 1.6): three glass doors with
    candy-coloured jars inside, three mint drawers below, gold knobs."""
    rng = seed(26)
    W, D = 4.6, 1.5
    P_ = []
    car = [rbox('plinth', (4.4, 1.36, 0.1), 0.03, center=(0, 0.02, 0.05)),
           rbox('lower', (W, D, 0.68), 0.06, center=(0, 0, 0.43)),
           rbox('back', (W - 0.1, 0.1, 0.74), 0.03, segs=2, center=(0, D / 2 - 0.06, 1.13)),
           rbox('top', (W + 0.12, D + 0.08, 0.13), 0.05, center=(0, 0, 1.54))]
    for x in (-W / 2 + 0.07, W / 2 - 0.07):
        car.append(rbox('side', (0.14, D, 0.76), 0.04, center=(x, 0, 1.12)))
    for x in (-0.76, 0.76):
        car.append(rbox('divider', (0.08, D - 0.1, 0.74), 0.02, center=(x, 0.0, 1.12)))
    P_ += [Part(o, rec_paint, dict(MINT, c='#bfe8da') if o.name.startswith('back') else dict(CREAM),
                ao_dist=0.12 if o.name.startswith(('back', 'divider', 'side')) else 0.3) for o in car]
    # shelves' contents: jars
    cols = [('#ff7aa8', '#ffb3cc'), ('#ffd04a', '#ffe8a0'), ('#6ec6ff', '#b8e4ff'), ('#b48cff', '#dcc8ff'),
            ('#7ee08a', '#c0f2c6'), ('#ff9a5a', '#ffc8a0')]
    lidc = ['#f59ab8', '#4fbcab', '#f2bb44', '#ffffff']
    ji = 0
    for bx in (-1.52, 0.0, 1.52):
        xs = [bx - 0.45, bx - 0.02, bx + 0.42]
        for k, x in enumerate(xs):
            r = rng.uniform(0.13, 0.19)
            h = rng.uniform(0.32, 0.5)
            body, lid = jar('jar', x + rng.uniform(-0.04, 0.04), rng.uniform(-0.45, -0.22), 0.77, r, h, rng)
            c1, c2 = cols[ji % len(cols)]
            ji += 1
            P_.append(Part(body, rec_paint, dict(c=c1, c2=c2, c3=c1, edge=0.4, glint=1.0, glint_lo=0.86,
                                                 stripe=(2, 0.77 + h * 0.45, h * 0.16, '#fff8ec')), ao_dist=0.15))
            P_.append(Part(lid, rec_paint, dict(c=lidc[ji % 4], c2='#ffffff', w2=0.3, edge=0.5), ao_dist=0.05))
    # door frames, knobs, drawers
    for bx in (-1.52, 0.0, 1.52):
        fr = [rbox('df', (1.44, 0.07, 0.08), 0.03, center=(bx, -D / 2 - 0.02, 1.45)),
              rbox('df', (1.44, 0.07, 0.08), 0.03, center=(bx, -D / 2 - 0.02, 0.8)),
              rbox('df', (0.08, 0.07, 0.73), 0.03, center=(bx - 0.68, -D / 2 - 0.02, 1.125)),
              rbox('df', (0.08, 0.07, 0.73), 0.03, center=(bx + 0.68, -D / 2 - 0.02, 1.125))]
        P_ += [Part(o, rec_paint, dict(MINT), ao_dist=0.1) for o in fr]
        P_.append(Part(ellipsoid('knob', (bx + 0.55, -D / 2 - 0.08, 1.12), (0.05, 0.04, 0.05), seg=10, rings=6),
                       rec_paint, dict(GOLD), ao_dist=0.05))
        P_.append(Part(rbox('drawer', (1.36, 0.07, 0.5), 0.05, center=(bx, -D / 2 - 0.02, 0.43)), rec_paint,
                       dict(MINT), ao_dist=0.1))
        P_.append(Part(rbox('pull', (0.36, 0.06, 0.07), 0.03, center=(bx, -D / 2 - 0.08, 0.5)), rec_paint,
                       dict(GOLD), ao_dist=0.05))
        # tiny red cross label on each drawer
        P_.append(Part(rbox('lbl', (0.26, 0.03, 0.15), 0.02, segs=2, center=(bx, -D / 2 - 0.065, 0.33)), rec_paint,
                       dict(c='#fff8ec', c2='#ffffff'), ao_dist=0.03))
    glass = [rbox('glass', (1.3, 0.025, 0.58), 0.01, segs=1, center=(bx, -D / 2 - 0.02, 1.125)) for bx in (-1.52, 0.0, 1.52)]
    gparts = [Part(o, rec_glass, dict(axes=(0, 2), c0=(bx, 0.0, 1.125), size=0.6, alpha=0.08, rim0=2.0, rim1=3.0,
                                      c='#e4f4ff', c2='#ffffff'),
                   ao_dist=0.02) for o, bx in zip(glass, (-1.52, 0.0, 1.52))]
    ob = bake_sets('cabinet', [('cabinet', P_, dict(res=768, ao_amt=0.6, jpeg_q=84), dict(rough=0.7)),
                               ('cabinet_glass', gparts, dict(res=128, ao_amt=0.0, alpha=True, kuwahara=0),
                                dict(alpha_mode='BLEND', rough=0.15))])
    set_origin(ob, (0, 0, 0))
    return ob


def rec_glow(nb, P, p):
    """Lightbox face: painted cool white, faint brush streaks; emits white."""
    B = brush(nb, P, dict(p, dab=5.0))
    col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#eef6ff'), C('#ffffff'))
    col = nb.mixc(nb.mul(nb.mrange(B['bristle'], 0.6, 0.9), 0.25), col, C('#dce9fb'))
    em = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#e6f0ff'), C('#ffffff'))
    return dict(color=col, emit=em)


def build_lightbox():
    W, H, D = 2.7, 1.85, 0.2
    fr = [rbox('bar', (W, D, 0.15), 0.05, center=(0, 0, H / 2 - 0.075)),
          rbox('bar', (W, D, 0.2), 0.05, center=(0, 0, -H / 2 + 0.1)),
          rbox('bar', (0.15, D, H - 0.2), 0.05, center=(-W / 2 + 0.075, 0, 0.025)),
          rbox('bar', (0.15, D, H - 0.2), 0.05, center=(W / 2 - 0.075, 0, 0.025)),
          rbox('backplate', (W - 0.1, 0.1, H - 0.1), 0.03, center=(0, 0.05, 0))]
    P_ = [Part(o, rec_paint, dict(c='#f6efe6', c2='#fffaf2', c3='#e0d2c4', edge=0.5), ao_dist=0.12) for o in fr]
    P_.append(Part(cyl('switch', 0.06, -0.035, 0.0, seg=14, axis='Y', bevel=0.6, center=(W / 2 - 0.35, -D / 2 - 0.0, -H / 2 + 0.1)),
                   rec_paint, dict(c='#ff5a6e', c2='#ff8a96', glint=1.0, glint_lo=0.86), ao_dist=0.03))
    P_.append(Part(ellipsoid('led', (W / 2 - 0.55, -D / 2 - 0.005, -H / 2 + 0.1), (0.025, 0.012, 0.025), seg=8, rings=4),
                   rec_paint, dict(c='#7ee08a', c2='#c0f2c6', emit='#3ac050'), ao_dist=0.02))
    glow = rbox('glow', (W - 0.28, 0.03, H - 0.33), 0.01, segs=1, center=(0, -0.02, 0.025))
    ob = bake_sets('lightbox', [('lightbox', P_, dict(res=256, ao_amt=0.6, emit=True), dict(rough=0.6)),
                                ('lightbox_glow', [Part(glow, rec_glow, ao_dist=0.02)],
                                 dict(res=64, ao_amt=0.0, emit=True, kuwahara=0),
                                 dict(rough=0.4, emissive_strength=1.0))])
    set_origin(ob, (0, 0, 0))
    return ob


def rec_cork(nb, P, p):
    """Cork: warm tan with dabbed darker / lighter granules (painted speckle, not noise)."""
    B = brush(nb, P, dict(p, dab=5.0))
    col = nb.rgb(C('#cf9858'))
    col = wash(nb, B, col, C('#e2b072'), 0.55, 0.35, 0.8)
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#b07840'), 0.45, 0.45, 0.85)
    v1 = nb.voronoi(P, 22.0, 'F1')
    d1 = nb.mul(nb.sstep(0.32, 0.2, v1.outputs['Distance']), nb.sstep(0.62, 0.66, nb.sep(v1.outputs['Color'])[0]))
    col = nb.mixc(nb.mul(d1, 0.6), col, C('#8e5a2e'))
    v2 = nb.voronoi(nb.vadd(P, (3, 1, 7)), 16.0, 'F1')
    d2 = nb.mul(nb.sstep(0.3, 0.18, v2.outputs['Distance']), nb.sstep(0.7, 0.74, nb.sep(v2.outputs['Color'])[1]))
    col = nb.mixc(nb.mul(d2, 0.55), col, C('#f2c98e'))
    return finish(nb, P, dict(p, dab=5.0, contrast=0.4), col)


def build_corkboard():
    W, H = 5.0, 3.5
    t = 0.24
    P_ = [Part(rbox('cork', (W - 0.3, 0.1, H - 0.3), 0.02, segs=1, center=(0, 0.02, 0)), rec_cork, {}, ao_dist=0.2)]
    bars = [(rbox('frame_t', (W, 0.2, t), 0.08, center=(0, 0, H / 2 - t / 2)), 'X'),
            (rbox('frame_b', (W, 0.2, t), 0.08, center=(0, 0, -H / 2 + t / 2)), 'X'),
            (rbox('frame_l', (t, 0.2, H - 2 * t + 0.02), 0.08, center=(-W / 2 + t / 2, 0, 0)), 'Z'),
            (rbox('frame_r', (t, 0.2, H - 2 * t + 0.02), 0.08, center=(W / 2 - t / 2, 0, 0)), 'Z')]
    P_ += [Part(o, rec_paint, wood_dir(ax), ao_dist=0.15) for o, ax in bars]
    pins = [('#ff4a5e', (-2.2, 1.45)), ('#3cae4c', (2.2, 1.45)), ('#2e6fd8', (-2.2, -1.45)), ('#f7c52a', (2.2, -1.45))]
    for c, (x, z) in pins:
        x = x * 0.93
        z = z * 0.88
        P_.append(Part(ellipsoid('pin', (x, -0.075, z), (0.07, 0.05, 0.07), seg=12, rings=6), rec_paint,
                       dict(c=c, c2='#ffffff', w2=0.2, glint=1.0, glint_lo=0.85), ao_dist=0.05))
    ob = bake_sets('corkboard', [('corkboard', P_, dict(res=768, ao_amt=0.6, jpeg_q=84), dict(rough=0.85))])
    set_origin(ob, (0, 0, 0))
    return ob


def build_petri_dish():
    R = 0.6
    prof = [(0.0, -0.025), (R - 0.05, -0.025), (R - 0.035, -0.04), (R - 0.03, -0.165), (R - 0.012, -0.18),
            (R + 0.006, -0.17), (R + 0.01, -0.02), (R - 0.01, 0.0), (0.0, 0.0)]
    dish = lathe_obj('petri_dish', prof, seg=40, axis='Y')
    recalc_normals(dish)
    set_smooth(dish)
    grp = BakeGroup('petri_dish', [Part(dish, rec_glass, dict(axes=(0, 2), size=R, alpha=0.3, rim0=0.88, rim1=0.98,
                                                              c='#d8efff', c2='#f4fbff'), ao_dist=0.05)],
                    res=256, ao_amt=0.3, alpha=True, kuwahara=0).bake()
    finalize(grp, alpha_mode='BLEND', rough=0.15)
    return dish


def build_lamp():
    # dome exam-lamp head on a short jointed arm (hangs from the ceiling cord in the game)
    shade = lathe_obj('shade', [(0.0, 0.42), (0.13, 0.42), (0.26, 0.36), (0.38, 0.22), (0.46, 0.05), (0.475, 0.0),
                                (0.455, -0.015), (0.43, 0.0), (0.36, 0.17), (0.25, 0.3), (0.12, 0.35), (0.0, 0.35)],
                      seg=36, axis='Z')
    recalc_normals(shade)
    co = get_co(shade)
    oz = np.array([0.0, 0.05, 0.22, 0.36, 0.42])
    orr = np.array([0.475, 0.46, 0.38, 0.26, 0.13])
    rr = np.hypot(co[:, 0], co[:, 1])
    m = np.zeros((len(co), 3))
    m[:, 0] = ((rr < np.interp(co[:, 2], oz, orr) - 0.01) & (co[:, 2] < 0.4)).astype(float)
    set_mask(shade, per_vertex=m)
    bulb = ellipsoid('bulb', (0, 0, 0.12), (0.16, 0.16, 0.17), seg=16, rings=8)
    collar = cyl('collar', 0.15, 0.4, 0.5, seg=18, bevel=0.4)
    knuckle = ellipsoid('knuckle', (0, 0, 0.57), (0.075, 0.075, 0.075), seg=12, rings=6)
    v, f, _, _ = sweep([Vector((0, 0, 0.57)), Vector((0.05, 0, 0.66)), Vector((0.12, 0, 0.72))], 0.04, 8,
                       cap_start=True, cap_end=True, round_cap=0.9)
    arm = mesh_obj('arm', v, f)
    knuckle2 = ellipsoid('knuckle2', (0.12, 0, 0.72), (0.06, 0.06, 0.06), seg=12, rings=6)
    P_ = [Part(shade, rec_lamp_shade, dict(PINK), ao_dist=0.15),
          Part(bulb, rec_paint, dict(c='#fff3c0', c2='#ffffff', emit='#ffe6a0', contrast=0.2, shade=0.3), ao_dist=0.02),
          Part(collar, rec_paint, dict(GOLD), ao_dist=0.05),
          Part(knuckle, rec_paint, dict(GOLD), ao_dist=0.05),
          Part(arm, rec_paint, dict(CHROME), ao_dist=0.05),
          Part(knuckle2, rec_paint, dict(GOLD), ao_dist=0.05)]
    ob = bake_sets('lamp', [('lamp', P_, dict(res=256, ao_amt=0.5, emit=True), dict(rough=0.6, emissive_strength=2.0))])
    set_origin(ob, (0, 0, 0))
    return ob


def rec_lamp_shade(nb, P, p):
    inner, _, _ = nb.mask_rgb()
    out = rec_paint(nb, P, p)
    B = brush(nb, P, p)
    icol = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#fff0d0'), C('#fffbe8'))
    em = nb.mixc(inner, (0, 0, 0), C('#c89a50'))
    out['color'] = nb.mixc(inner, out['color'], icol)
    out['emit'] = em
    return out


def build_stool():
    seat = cyl('seat', 0.5, 0.86, 1.05, seg=32, bevel=0.5)
    button = ellipsoid('tuft', (0, 0, 1.05), (0.06, 0.06, 0.025), seg=10, rings=4)
    rim = lathe_obj('rim', [(0.0, 0.8), (0.42, 0.8), (0.44, 0.84), (0.42, 0.87), (0.0, 0.87)], seg=28, axis='Z')
    post = cyl('post', 0.05, 0.2, 0.82, seg=12, bevel=0.2)
    sleeve = cyl('sleeve', 0.075, 0.18, 0.5, seg=14, bevel=0.3)
    hub = cyl('hub', 0.12, 0.14, 0.24, seg=16, bevel=0.5)
    legs, wheels = [], []
    for i in range(5):
        a = TAU * i / 5 + 0.3
        d = Vector((math.cos(a), math.sin(a), 0))
        v, f, _, _ = sweep([Vector((0, 0, 0.19)), d * 0.25 + Vector((0, 0, 0.15)), d * 0.44 + Vector((0, 0, 0.1))],
                           [0.045, 0.04, 0.035], 8, cap_start=True, cap_end=True, round_cap=0.8)
        legs.append(mesh_obj('leg', v, f))
        wheels.append(ellipsoid('wheel', d * 0.45 + Vector((0, 0, 0.055)), (0.06, 0.06, 0.055), seg=12, rings=6))
    P_ = [Part(seat, rec_paint, dict(PINK, sdir=(1, 0.2, 0.1)), ao_dist=0.15),
          Part(button, rec_paint, dict(c='#d8678e', c2='#f59ab8'), ao_dist=0.03),
          Part(rim, rec_paint, dict(TEAL), ao_dist=0.08),
          Part(post, rec_paint, dict(CHROME), ao_dist=0.08),
          Part(sleeve, rec_paint, dict(c='#3a2a3a', c2='#5a4058', edge=0.4, edge_c='#8a7090'), ao_dist=0.08),
          Part(hub, rec_paint, dict(CHROME), ao_dist=0.08)]
    P_ += [Part(o, rec_paint, dict(CHROME), ao_dist=0.08) for o in legs]
    P_ += [Part(o, rec_paint, dict(INK), ao_dist=0.05) for o in wheels]
    ob = bake_sets('stool', [('stool', P_, dict(res=256, ao_amt=0.6), dict(rough=0.6))])
    set_origin(ob, (0, 0, 0))
    return ob


def draw_eye_chart(path, W=600, H=840):
    """Eye chart with goofy cell letters: blobby coloured letters with googly eyes and a nucleus freckle."""
    from PIL import Image, ImageDraw, ImageFont
    import random
    rnd = random.Random(7)
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def font(sz):
        for fp in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
                   '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
                   '/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf',
                   '/Library/Fonts/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf'):
            if os.path.exists(fp):
                return ImageFont.truetype(fp, sz)
        try:
            return ImageFont.load_default(size=sz)
        except TypeError:
            return ImageFont.load_default()

    # header band
    d.rounded_rectangle((40, 28, W - 40, 112), 22, fill=(236, 74, 98, 255))
    f = font(52)
    txt = 'EYE TEST'
    tw = d.textlength(txt, font=f)
    d.text(((W - tw) / 2, 40), txt, font=f, fill=(255, 246, 236, 255))
    rows = ['E', 'P O', 'T Z C', 'L E D O', 'P E C F D']
    sizes = [210, 120, 86, 62, 46]
    pal = [(150, 92, 214), (236, 92, 150), (64, 176, 160), (246, 150, 60), (90, 140, 230)]
    y = 140
    for row, sz in zip(rows, sizes):
        f = font(sz)
        letters = row.split(' ')
        widths = [d.textlength(ch, font=f) for ch in letters]
        gap = sz * 0.35
        x = (W - (sum(widths) + gap * (len(letters) - 1))) / 2
        for ch, w in zip(letters, widths):
            col = pal[rnd.randrange(len(pal))]
            L = Image.new('RGBA', (int(sz * 1.6), int(sz * 1.6)), (0, 0, 0, 0))
            ld = ImageDraw.Draw(L)
            ox, oy = sz * 0.3, sz * 0.1
            # thick soft outline + body
            ld.text((ox, oy), ch, font=f, fill=(58, 34, 64, 255), stroke_width=max(2, sz // 14),
                    stroke_fill=(58, 34, 64, 255))
            ld.text((ox, oy), ch, font=f, fill=col + (255,))
            bb = ld.textbbox((ox, oy), ch, font=f)
            cx, cy = (bb[0] + bb[2]) / 2, bb[1] + (bb[3] - bb[1]) * 0.33
            er = max(3, sz * 0.085)
            for s in (-1, 1):
                ex = cx + s * er * 1.25
                ld.ellipse((ex - er, cy - er, ex + er, cy + er), fill=(255, 255, 255, 255), outline=(58, 34, 64, 255),
                           width=max(1, sz // 40))
                pr = er * 0.5
                px, py = ex + rnd.uniform(-0.3, 0.3) * er, cy + rnd.uniform(-0.1, 0.35) * er
                ld.ellipse((px - pr, py - pr, px + pr, py + pr), fill=(30, 16, 34, 255))
            nr = max(2, sz * 0.05)
            nx, ny = cx + rnd.uniform(-0.2, 0.2) * (bb[2] - bb[0]), bb[1] + (bb[3] - bb[1]) * 0.72
            ld.ellipse((nx - nr, ny - nr, nx + nr, ny + nr), fill=tuple(int(c * 0.7) for c in col) + (255,))
            L = L.rotate(rnd.uniform(-9, 9), resample=Image.BICUBIC)
            img.alpha_composite(L, (int(x - ox), int(y - oy)))
            x += w + gap
        y += sz * 1.08 + 6
    # little red line + tiny print
    d.line((70, H - 70, W - 70, H - 70), fill=(236, 74, 98, 255), width=5)
    f = font(22)
    txt = 'Dr. PHAGOO - cells only!'
    d.text(((W - d.textlength(txt, font=f)) / 2, H - 58), txt, font=f, fill=(120, 90, 120, 255))
    img.save(path)
    return path


def rec_chart(nb, P, p):
    """Paper eye chart: the PIL-drawn letters decal on cream paper (front face only)."""
    B = brush(nb, P, dict(p, dab=5.0))
    x, y, z = nb.sep(P)
    u = nb.add(nb.div(x, p['w']), 0.5)
    v = nb.add(nb.div(nb.sub(z, p.get('z0', 0.0)), p['h']), 0.5)
    im = nb.img(p['img'], nb.comb(u, v, 0.0))
    front = nb.sstep(0.3, 0.6, nb.dot(nb.geom().outputs['Normal'], (0.0, -1.0, 0.0)))
    a = nb.mul(im.outputs['Alpha'], front)
    col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#fbf3e2'), C('#fffaf0'))
    col = wash(nb, dict(B, low=nb.inv(B['low'])), col, C('#eadcc4'), 0.35, 0.5, 0.85)
    col = nb.mixc(a, col, im.outputs['Color'])
    return finish(nb, P, dict(p, dab=5.0, contrast=0.35, jit=0.05), col)


def build_chart():
    W, H = 0.95, 1.33
    path = draw_eye_chart(os.path.join(TMP, 'eye_chart.png'))
    paper = rbox('paper', (W, 0.035, H), 0.03, segs=2, center=(0, 0, 0))
    bm = bmesh.new()
    bm.from_mesh(paper.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y > 0.9], context='FACES')
    bm.to_mesh(paper.data)
    bm.free()
    bar = rbox('hanger', (W + 0.1, 0.07, 0.08), 0.03, center=(0, -0.01, H / 2 + 0.02))
    bar2 = rbox('hanger_b', (W + 0.1, 0.07, 0.07), 0.03, center=(0, -0.01, -H / 2 - 0.015))
    nail = ellipsoid('nail', (0, -0.02, H / 2 + 0.17), (0.035, 0.03, 0.035), seg=10, rings=5)
    v, f, _, _ = sweep([Vector((-W / 2 + 0.06, -0.02, H / 2 + 0.05)), Vector((0, -0.03, H / 2 + 0.17)),
                        Vector((W / 2 - 0.06, -0.02, H / 2 + 0.05))], 0.012, 5, cap_start=True, cap_end=True)
    string = mesh_obj('string', v, f)
    P_ = [Part(paper, rec_chart, dict(img=path, w=W - 0.04, h=H - 0.04), ao_dist=0.05),
          Part(bar, rec_paint, wood_dir('X'), ao_dist=0.05),
          Part(bar2, rec_paint, wood_dir('X'), ao_dist=0.05),
          Part(nail, rec_paint, dict(GOLD), ao_dist=0.02),
          Part(string, rec_paint, dict(c='#d8567a', c2='#f08aa6'), ao_dist=0.02)]
    ob = bake_sets('chart', [('chart', P_, dict(res=768, ao_amt=0.5, kuwahara=0), dict(rough=0.85, double_sided=True))])
    set_origin(ob, (0, 0, 0))
    return ob


def rec_floor(nb, P, p):
    """Checker floor: mint / cream tiles (each its own painted value), soft grout, painted sheen streaks.
    Periodic over the 6 x 6 slab (4 x 4 tiles) so slabs tile seamlessly; grout sits on the slab edges."""
    B = brush(nb, P, dict(p, dab=2.5))
    x, y, z = nb.sep(P)
    t = p.get('tile', 1.5)
    gx = nb.div(nb.add(x, 3.0), t)
    gy = nb.div(nb.add(y, 3.0), t)
    ix, iy = nb.math('FLOOR', gx), nb.math('FLOOR', gy)
    chk = nb.math('FLOORED_MODULO', nb.add(ix, iy), 2.0)
    tv = _hash(nb, nb.add(ix, nb.mul(iy, 7.0)), 1.7)
    fx = nb.absf(nb.sub(nb.math('FRACT', gx), 0.5))
    fy = nb.absf(nb.sub(nb.math('FRACT', gy), 0.5))
    e = nb.math('MAXIMUM', fx, fy)
    grout = nb.sstep(0.47, 0.49, nb.add(e, nb.mul(nb.sub(B['bristle'], 0.5), 0.01)))
    c_a = nb.mixc(nb.mul(tv, 0.6), C('#a6dccb'), C('#8ccfba'))
    c_b = nb.mixc(nb.mul(tv, 0.6), C('#fff1dc'), C('#f6e0c2'))
    col = nb.mixc(chk, c_b, c_a)
    col = wash(nb, B, col, (1.0, 1.0, 1.0), 0.18, 0.5, 0.85)
    # painted sheen: a diagonal light streak on each tile
    sh = nb.sstep(0.06, 0.0, nb.absf(nb.sub(nb.add(nb.math('FRACT', gx), nb.math('FRACT', gy)), 0.75)))
    col = nb.mixc(nb.mul(nb.mul(sh, nb.sstep(0.42, 0.3, e)), 0.35), col, C('#ffffff'))
    col = nb.mixc(nb.mul(nb.sstep(0.38, 0.47, e), 0.25), col, C('#fffaf0'))
    col = nb.mixc(grout, col, C('#c9b6ae'))
    return finish(nb, P, dict(p, dab=2.5, contrast=0.3, jit=0.06), col, aow=nb.sub(1.0, nb.mul(grout, 0.5)))


def build_floor_tile():
    S = 6.0
    slab = rbox('floor_tile', (S, S, 0.16), 0.0, segs=0, center=(0, 0, -0.08))
    grp = BakeGroup('floor_tile', [Part(slab, rec_floor, ao_dist=0.05)], res=512, ao_amt=0.0, uv_angle=30.0).bake()
    finalize(grp, rough=0.6)
    set_origin(slab, (0, 0, 0))
    return slab


def rec_wall(nb, P, p):
    """Wall: soft peach wallpaper with lighter vertical stripes and a few painted cell doodles; mint beadboard
    wainscot below.  Periodic across the 6-unit panel width so panels tile; doodles stay off the side edges."""
    B = brush(nb, P, dict(p, dab=2.0))
    x, y, z = nb.sep(P)
    zw = p.get('wainscot', -1.38)
    # wallpaper
    st = nb.math('FRACT', nb.div(nb.add(x, 3.0), 0.5))
    col = nb.mixc(nb.mrange(B['low'], 0.2, 0.8), C('#f7d2c6'), C('#fbdcd0'))
    col = nb.mixc(nb.mul(dab_mask(nb, B, nb.sstep(0.2, 0.26, nb.absf(nb.sub(st, 0.5))), 0.1, 0.15), 0.55), col,
                  C('#fde8df'))
    # cell doodles (pre-placed, away from the panel side edges)
    for (cx, cz, r, c) in p.get('doodles', []):
        q = nb.vlen(nb.comb(nb.sub(x, cx), 0.0, nb.sub(z, cz)))
        q = nb.add(q, nb.mul(nb.sub(B['r'], 0.5), 0.012))
        ring = nb.mul(nb.sstep(r + 0.02, r, q), nb.sstep(r - 0.05, r - 0.03, q))
        body = nb.sstep(r, r - 0.02, q)
        nuc = nb.sstep(r * 0.35, r * 0.3, nb.vlen(nb.comb(nb.sub(x, cx + r * 0.2), 0.0, nb.sub(z, cz - r * 0.1))))
        col = nb.mixc(nb.mul(body, 0.35), col, C(c))
        col = nb.mixc(nb.mul(ring, 0.7), col, C(c, 0.8))
        col = nb.mixc(nb.mul(nuc, 0.55), col, C(c, 0.75))
    # beadboard wainscot
    pl = nb.math('FRACT', nb.div(nb.add(x, 3.0), 0.3))
    groove = nb.sstep(0.06, 0.02, nb.math('MINIMUM', pl, nb.sub(1.0, pl)))
    wcol = nb.mixc(nb.mul(_hash(nb, nb.math('FLOOR', nb.div(nb.add(x, 3.0), 0.3)), 2.1), 0.5), C('#a4dcc8'), C('#8ccfb8'))
    wcol = nb.mixc(nb.mul(groove, 0.7), wcol, C('#5e9e90'))
    lw = nb.sstep(zw + 0.01, zw - 0.01, z)
    col = nb.mixc(lw, col, wcol)
    return finish(nb, P, dict(p, dab=2.0, contrast=0.35, jit=0.06, sdir=(0.05, 0.05, 1.0), sdir2=(0.1, 0.0, 1.0)),
                  col, aow=nb.sub(1.0, nb.mul(groove, nb.mul(lw, 0.5))))


def build_wall_panel():
    W, H, D = 6.0, 4.0, 0.1
    rng = seed(27)
    wall = rbox('wall', (W, D, H), 0.0, segs=0, center=(0, 0, 0))
    doodles = []
    cs = ['#e89ab8', '#b8a0e8', '#f4b87a', '#9ed6c8']
    for k in range(7):
        for _ in range(30):
            cx, cz, r = rng.uniform(-2.5, 2.5), rng.uniform(-0.9, 1.75), rng.uniform(0.1, 0.17)
            if all((cx - a) ** 2 + (cz - b) ** 2 > (r + rr + 0.35) ** 2 for a, b, rr, _ in doodles):
                doodles.append((cx, cz, r, cs[k % 4]))
                break
    zw = -1.38
    rail = rbox('rail', (W, 0.16, 0.12), 0.04, segs=2, center=(0, -0.08, zw))
    rail.data.transform(Matrix.Scale(1.0, 4))
    base = rbox('baseboard', (W, 0.12, 0.24), 0.04, segs=2, center=(0, -0.06, -H / 2 + 0.12))
    for o in (rail, base):
        # flatten the x ends so neighbouring panels butt together cleanly
        co = get_co(o)
        co[:, 0] = np.clip(co[:, 0], -W / 2, W / 2)
        set_co(o, co)
    P_ = [Part(wall, rec_wall, dict(doodles=doodles, wainscot=zw), ao_dist=0.15),
          Part(rail, rec_paint, dict(c='#fff6ee', c2='#ffffff', c3='#ecdccc', edge=0.4, sdir=(1, 0, 0.05),
                                     sdir2=(1, 0.1, 0.0)), ao_dist=0.08),
          Part(base, rec_paint, dict(c='#c9786a', c2='#de968a', c3='#a85a54', edge=0.4, sdir=(1, 0, 0.05),
                                     sdir2=(1, 0.1, 0.0)), ao_dist=0.08)]
    ob = bake_sets('wall_panel', [('wall_panel', P_, dict(res=768, ao_amt=0.5, uv_angle=30.0, jpeg_q=84),
                                   dict(rough=0.85))])
    set_origin(ob, (0, 0, 0))
    return ob


def build_clinic_room():
    objs = []
    for i, fn in enumerate((build_exam_table, build_cabinet, build_lightbox, build_corkboard, build_petri_dish,
                            build_lamp, build_stool, build_chart, build_floor_tile, build_wall_panel)):
        ob = fn()
        # every prop is modelled at the origin: park finished ones far away so they don't occlude later AO bakes
        ob.location.x += 60.0 * (i + 1)
        objs.append(ob)
    for i, ob in enumerate(objs):
        ob.location.x -= 60.0 * (i + 1)
    return objs


# ===========================================================================
# MAIN (asset registry, previews, CLI)
# ===========================================================================

# name -> (builder, expected object names)
ASSETS = {}


def register(name, fn, objects):
    ASSETS[name] = (fn, objects)


def _registry():
    register('wbc_body', build_wbc_body, ['body', 'nucleus', 'granules'])
    register('hand', build_hand, ['hand'])
    register('heli_hat', build_heli_hat, ['cap', 'stem', 'propeller'])
    register('lollipop', build_lollipop, ['lollipop'])
    register('rbc', build_rbc, ['rbc'])
    register('staph', build_staph, ['staph', 'coccus'])
    register('rod', build_rod, ['rod'])
    register('spirochete', build_spirochete, ['spirochete'])
    register('glucose_block', build_glucose_block, ['glucose'])
    register('platelet', build_platelet, ['platelet'])
    register('crab', build_crab, ['carapace', 'claw_L', 'claw_R', 'pincer_L', 'pincer_R', 'leg_L1', 'leg_L2',
                                  'leg_L3', 'leg_R1', 'leg_R2', 'leg_R3', 'eyestalk_L', 'eyestalk_R'])
    register('cancer', build_cancer, ['cancer'] + ['tendril_%d' % i for i in range(1, 7)])
    register('fat_deposit', build_fat_deposit, ['fat'])
    register('puff', build_puff, ['puff'])
    register('muscle', build_muscle, ['torso', 'arm_L', 'arm_R', 'fist_L', 'fist_R'])
    register('fire_helmet', build_fire_helmet, ['helmet', 'badge'])
    register('punching_bag', build_punching_bag, ['bag', 'cord'])
    register('dumbbell', build_dumbbell, ['dumbbell'])
    register('hammer', build_hammer, ['hammer'])
    register('needle', build_needle, ['needle'])
    register('nurse', build_nurse, ['nurse_body', 'nurse_cap', 'syringe', 'bag'])
    register('boss_plaque', build_boss_plaque, ['boss_body'] + ['armor_%d' % i for i in range(1, 7)] +
             ['core', 'jaw_upper', 'jaw_lower'] + ['tentacle_%d' % i for i in range(1, 5)])
    register('biofilm', build_biofilm, ['biofilm'])
    register('membrane_barrier', build_membrane_barrier, ['barrier'])
    register('magnifying_glass', build_magnifying_glass, ['frame', 'handle', 'lens'])
    register('clinic_room', build_clinic_room, CLINIC_OBJECTS)
    for k, v in EXTRA_ASSETS:
        register(k, *v)


EXTRA_ASSETS = []
CLINIC_OBJECTS = ['exam_table', 'cabinet', 'lightbox', 'corkboard', 'petri_dish', 'lamp', 'stool', 'chart',
                  'floor_tile', 'wall_panel']

# preview tweaks: separate hidden / overlapping parts so every piece is visible
PREVIEW_LAYOUT = {
    'staph': {'coccus': (1.3, 0.0, 0.0)},
    # a little staged corner of the clinic: floor + wall, lightbox and chart on the wall, table, stool, lamp
    'clinic_room': {'floor_tile': (0.0, 0.0, 0.0), 'wall_panel': (0.0, 3.05, 2.0), 'lightbox': (-0.5, 2.88, 2.75),
                    'chart': (1.85, 2.94, 2.45), 'exam_table': (-0.6, 1.5, 0.0), 'stool': (1.7, 0.4, 0.0),
                    'lamp': (-0.9, 1.3, 2.55), 'petri_dish': (1.7, 0.33, 1.66), 'cabinet': None, 'corkboard': None},
}
PREVIEW_VIEW = {'clinic_room': {'res': 768, 'dir': (0.25, -1.0, 0.42)}}
# extra preview renders: asset -> [(png name, layout offsets, view)]
PREVIEW_EXTRA = {
    'wbc_body': [('wbc_body_parts', {'body': (-1.15, 0.0, 0.0), 'nucleus': (1.05, 0.0, 0.0),
                                     'granules': (1.05, 0.0, 0.0)}, {})],
    # every clinic prop side by side (wall / floor left out)
    'clinic_room': [('clinic_room_props', {
        'corkboard': (-2.6, 2.0, 3.0), 'lightbox': (1.6, 2.0, 3.0), 'chart': (3.8, 2.0, 2.9),
        'cabinet': (-2.6, -0.6, 0.0), 'exam_table': (1.6, -0.6, 0.0), 'stool': (3.9, -0.8, 0.0),
        'lamp': (3.9, -0.6, 1.75), 'petri_dish': (5.2, -0.7, 0.62), 'floor_tile': None, 'wall_panel': None},
        {'res': 1024, 'dir': (0.15, -1.0, 0.2), 'zoom': 0.8})],
}


def build(name):
    fn, expected = ASSETS[name]
    reset_scene()
    t0 = time.time()
    log('building', name)
    objs = fn()
    for o in objs:
        if o.name not in expected:
            log('  WARNING unexpected object name', o.name)
    path, tris, size = export_glb(name, objs)
    log('  %s done in %.1fs' % (name, time.time() - t0))
    return dict(name=name, path=path, tris=tris, size=size)


def setup_preview_scene(center, radius, view):
    """Game-like look: warm hemisphere ambient, top-left key, reddish back rim, dark ink outlines (Freestyle)."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 40
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.transparent_max_bounces = 16
    sc.render.resolution_x = view.get('res', 512)
    sc.render.resolution_y = view.get('res', 512)
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    w = sc.world or bpy.data.worlds.new('W')
    sc.world = w
    nt = w.node_tree
    nt.nodes.clear()
    nb = NB(nt)
    bg = nb.node('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = 1.0
    tc = nb.node('ShaderNodeTexCoord')
    sep = nb.sep(tc.outputs['Window'])
    grad = nb.ramp(sep[1], [(0.0, (0.012, 0.004, 0.006)), (1.0, (0.04, 0.016, 0.024))])
    lp = nb.node('ShaderNodeLightPath')
    gz = nb.sep(tc.outputs['Generated'])[2]
    amb = nb.ramp(nb.mrange(gz, -1.0, 1.0), [(0.0, (0.07, 0.02, 0.03)), (0.55, (0.32, 0.24, 0.26)),
                                             (1.0, (0.62, 0.5, 0.48))])
    mix = nb.mixc(lp.outputs['Is Camera Ray'], amb, grad)
    nb.link(mix, bg.inputs['Color'])
    out = nb.node('ShaderNodeOutputWorld')
    nb.link(bg.outputs[0], out.inputs['Surface'])

    d = Vector(view.get('dir', (0.3, -1.0, 0.28))).normalized()
    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = 50
    cam = link(bpy.data.objects.new('cam', cam_data))
    fov = 2 * math.atan(18.0 / cam_data.lens)
    dist = radius / math.sin(fov / 2) * view.get('zoom', 1.02)
    cam.location = center + d * dist
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_end = dist * 10
    sc.camera = cam

    def sun(name, direction, energy, color, angle=8.0):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = energy
        ld.color = color
        ld.angle = math.radians(angle)
        lo = link(bpy.data.objects.new(name, ld))
        lo.rotation_euler = (-Vector(direction)).to_track_quat('-Z', 'Y').to_euler()
        return lo
    k = view.get('light', 1.0)
    sun('key', LIGHT, 3.2 * k, (1.0, 0.95, 0.9), 12.0)
    sun('rim', Vector((0.6, 0.75, -0.25)).normalized(), 1.6 * k, (1.0, 0.45, 0.5), 20.0)
    # ink outlines
    sc.render.use_freestyle = True
    sc.render.line_thickness_mode = 'ABSOLUTE'
    sc.render.line_thickness = 1.6
    vl = sc.view_layers[0]
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = math.radians(view.get('crease', 120))
    ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new('ink')
    ls.select_by_visibility = True
    ls.select_silhouette = True
    ls.select_border = True
    ls.select_crease = view.get('crease_lines', False)
    ls.select_external_contour = True
    lst = ls.linestyle
    lst.color = (0.025, 0.004, 0.01)
    lst.thickness = 2.4
    lst.alpha = 1.0


def render_preview(name, out_name=None, layout=None, view=None):
    reset_scene()
    path = os.path.join(OUT_DIR, name + '.glb')
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    names = sorted(o.name for o in bpy.context.scene.objects)
    lay = PREVIEW_LAYOUT.get(name, {}) if layout is None else layout
    hidden = []
    for o in bpy.context.scene.objects:
        if o.name in lay and o.parent is None:
            if lay[o.name] is None:       # None = leave this part out of the render
                hidden.append(o)
                continue
            o.location = o.location + Vector(lay[o.name])
    for o in hidden:
        for c in [o] + list(o.children_recursive):
            c.hide_render = True
    bpy.context.view_layer.update()
    pts = []
    for o in objs:
        if o.hide_render:
            continue
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (mn + mx) / 2
    radius = max((p - center).length for p in pts)
    setup_preview_scene(center, radius, PREVIEW_VIEW.get(name, {}) if view is None else view)
    os.makedirs(PREV_DIR, exist_ok=True)
    out = os.path.join(PREV_DIR, (out_name or name) + '.png')
    bpy.context.scene.render.filepath = out
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs}
    log('  preview %s (%.1fs) objects=%s tris=%s' % (out, time.time() - t0, names, tris))
    expected = ASSETS[name][1]
    missing = [e for e in expected if e not in names]
    if missing:
        log('  ERROR missing objects after reimport:', missing)
    return names, tris


def main():
    argv = sys.argv
    args = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
    flags = {a for a in args if a.startswith('--')}
    names = [a for a in args if not a.startswith('--')]
    _registry()
    if '--list' in flags:
        for k, (fn, objs) in ASSETS.items():
            print(k, objs)
        return
    if not names:
        names = list(ASSETS.keys())
    bad = [n for n in names if n not in ASSETS]
    if bad:
        raise SystemExit('unknown assets: %s (use --list)' % bad)
    threads = os.environ.get('PHAGOO_THREADS')
    if threads:
        bpy.context.scene.render.threads_mode = 'FIXED'
        bpy.context.scene.render.threads = int(threads)
    summary = []
    for n in names:
        if '--preview-only' not in flags:
            summary.append(build(n))
        if '--no-preview' not in flags:
            render_preview(n)
            for out_name, lay, view in PREVIEW_EXTRA.get(n, []):
                render_preview(n, out_name, lay, view)
    total = sum(os.path.getsize(os.path.join(OUT_DIR, f)) for f in os.listdir(OUT_DIR) if f.endswith('.glb'))
    for s in summary:
        log('%-20s %8.1f KB  tris=%6d  %s' % (s['name'], s['size'] / 1024, sum(s['tris'].values()), s['tris']))
    log('models folder total: %.2f MB' % (total / 1024 / 1024))
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
