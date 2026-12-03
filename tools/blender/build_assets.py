#!/usr/bin/env python3
"""
PHAGOO asset builder (headless Blender / bpy 5.3).

Builds every 3D game asset procedurally, bakes procedural shader detail
(base color, normal, roughness, AO, emissive, alpha) to textures with Cycles
and exports one .glb per asset into public/models/.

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


def make_bake_material(part, idx):
    ng = build_recipe_group('R_%s_%d' % (part.ob.name, idx), part.recipe, part.params)
    bump = ng['bump']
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
    ao.samples = 16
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
            rgb.save(path, quality=quality, subsampling=0 if path.endswith('_nrm.jpg') else 2, optimize=True)
    return path


def dilate_np(arr, mask, iters=8):
    """Push colours outward from covered texels into the gutters (cheap edge padding)."""
    a = arr.copy()
    m = mask.copy()
    for _ in range(iters):
        if m.all():
            break
        acc = np.zeros_like(a)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sm = np.roll(m, (dy, dx), (0, 1))
            sa = np.roll(a, (dy, dx), (0, 1))
            acc += sa * sm[..., None]
            cnt += sm
        grow = (~m) & (cnt > 0)
        a[grow] = acc[grow] / cnt[grow][..., None]
        m = m | grow
    return a


class BakeGroup:
    """A set of parts sharing one texture atlas."""

    def __init__(self, name, parts, res=HERO, passes=('color', 'rough', 'normal', 'ao'),
                 ao_albedo=0.35, ao_orm=0.8, uv_angle=75.0, uv_margin=None, uv='smart',
                 jpeg_q=84, alpha=False, emit=False, res_h=None):
        self.name = name
        self.parts = parts
        self.res = res
        self.res_h = res_h or res
        self.passes = list(passes)
        if emit and 'emit' not in self.passes:
            self.passes.append('emit')
        if alpha and 'alpha' not in self.passes:
            self.passes.append('alpha')
        self.ao_albedo = ao_albedo
        self.ao_orm = ao_orm
        self.uv_angle = uv_angle
        self.uv_margin = uv_margin if uv_margin is not None else (5.0 / res)
        self.uv = uv
        self.jpeg_q = jpeg_q
        self.alpha = alpha
        self.emit = emit
        self.tex = {}

    def bake(self):
        t0 = time.time()
        objs = [p.ob for p in self.parts]
        if self.uv in ('smart', 'unwrap'):
            uv_unwrap(objs, self.uv_angle, self.uv_margin, self.uv)
        mats = [make_bake_material(p, i) for i, p in enumerate(self.parts)]
        sc = bpy.context.scene
        sc.render.bake.margin = 3 if self.res >= 512 else 2
        sc.render.bake.margin_type = 'EXTEND'
        sc.render.bake.use_clear = True
        sc.render.bake.target = 'IMAGE_TEXTURES'
        results = {}
        w, h = self.res, self.res_h
        extra = ['metal'] + (['aow'] if 'ao' in self.passes else [])
        for pas in self.passes + extra:
            noncolor = pas not in ('color', 'emit')
            img = bpy.data.images.new('%s_%s' % (self.name, pas), w, h, alpha=False,
                                      float_buffer=pas in ('normal',))
            img.colorspace_settings.name = 'Non-Color' if noncolor else 'sRGB'
            img.generated_color = (0, 0, 0, 0)
            for m in mats:
                wire_pass(m, pas, img)
            select(objs, objs[0])
            if pas == 'normal':
                sc.cycles.samples = 2
                sc.render.bake.normal_space = 'TANGENT'
                bpy.ops.object.bake(type='NORMAL', margin=sc.render.bake.margin, use_clear=True)
            else:
                sc.cycles.samples = 6 if pas == 'ao' else 2
                bpy.ops.object.bake(type='EMIT', margin=sc.render.bake.margin, use_clear=True)
            results[pas] = img_to_np(img)
            bpy.data.images.remove(img)
        self.raw = results
        self._compose()
        # restore nothing: final materials are assigned by finalize()
        log('  baked %s (%dx%d) in %.1fs' % (self.name, w, h, time.time() - t0))
        return self

    def _compose(self):
        r = self.raw
        col = r['color'][..., :3].copy()
        ao = r['ao'][..., 0] if 'ao' in r else np.ones(col.shape[:2])
        aow = r['aow'][..., 0] if 'aow' in r else np.ones(col.shape[:2])
        ao = np.clip(ao, 0, 1)
        ao_eff = 1.0 - (1.0 - ao) * np.clip(aow if 'aow' in r else 1.0, 0, 1)
        col = col * (1.0 - self.ao_albedo * (1.0 - ao_eff))[..., None]
        rough = np.clip(r['rough'][..., 0], 0.02, 1.0)
        metal = np.clip(r['metal'][..., 0], 0, 1)
        orm = np.stack([1.0 - self.ao_orm * (1.0 - ao_eff), rough, metal], -1)
        base = os.path.join(TMP, self.name)
        tex = {}
        if self.alpha:
            alpha = np.clip(r['alpha'][..., 0], 0, 1)
            rgba = np.concatenate([col, alpha[..., None]], -1)
            tex['color'] = save_np(rgba, base + '_col.png')
        else:
            tex['color'] = save_np(col, base + '_col.jpg', self.jpeg_q)
        tex['orm'] = save_np(orm, base + '_orm.jpg', self.jpeg_q)
        nrm = r['normal'][..., :3]
        tex['normal'] = save_np(nrm, base + '_nrm.jpg', 86)
        if self.emit:
            em = r['emit'][..., :3]
            if em.max() > 0.004:
                tex['emit'] = save_np(em, base + '_emi.jpg', self.jpeg_q)
        self.tex = tex
        self.metal_max = float(metal.max())


def gltf_output_group():
    ng = bpy.data.node_groups.get('glTF Material Output')
    if ng is None:
        ng = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        ng.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        ng.nodes.new('NodeGroupInput')
    return ng


def final_material(name, grp, alpha_mode='OPAQUE', emissive_strength=1.0, coat=0.0, coat_rough=0.08,
                   double_sided=False, alpha_scale=1.0, normal_strength=1.0, rough_mul=1.0, sheen=0.0):
    tex = grp.tex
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

    c = img_node(tex['color'], False)
    nb.link(c.outputs['Color'], bsdf.inputs['Base Color'])
    if alpha_mode == 'BLEND':
        nb.link(c.outputs['Alpha'], bsdf.inputs['Alpha'])
        mat.surface_render_method = 'BLENDED'
    else:
        mat.surface_render_method = 'DITHERED'
    o = img_node(tex['orm'], True)
    sepn = nb.node('ShaderNodeSeparateColor')
    nb.link(o.outputs['Color'], sepn.inputs['Color'])
    nb.link(sepn.outputs['Green'], bsdf.inputs['Roughness'])
    nb.link(sepn.outputs['Blue'], bsdf.inputs['Metallic'])
    g = nb.node('ShaderNodeGroup')
    g.node_tree = gltf_output_group()
    nb.link(sepn.outputs['Red'], g.inputs['Occlusion'])
    n = img_node(tex['normal'], True)
    nm = nb.node('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = normal_strength
    nb.link(n.outputs['Color'], nm.inputs['Color'])
    nb.link(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'emit' in tex:
        e = img_node(tex['emit'], False)
        nb.link(e.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    if coat > 0:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = coat_rough
    if sheen > 0:
        bsdf.inputs['Sheen Weight'].default_value = sheen
    mat.use_backface_culling = not double_sided
    return mat


def finalize(grp, mat_specs=None, **mat_kw):
    """Assign final glTF materials to all parts of a group.
    mat_specs: optional dict object_name -> list of (material, face_selector) for multi-material."""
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
    """White-blood-cell membrane: cobbled granules, worm-like micro ruffles, pores,
    lavender mottling, wet gloss.  mask R = ruffle/microvilli, G = extra lavender tint."""
    ruf, lav, _ = nb.mask_rgb()
    fm = nb.front_mask(P, p.get('face_in', 30), p.get('face_out', 52)) if p.get('face', True) else 0.0
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    Pw = nb.warp(Ps, 0.18, 2.5)
    mott = nb.nfac(Pw, 2.2, 4, 0.55)
    mott2 = nb.nfac(Ps, 9.0, 3, 0.55)
    cd = nb.voronoi(Pw, p.get('cell', 15.0), 'SMOOTH_F1', smooth=0.45).outputs['Distance']
    gran = nb.inv(nb.sstep(0.05, 0.6, cd))
    # worm-like micro ruffles from noise iso-lines
    wn = nb.nfac(nb.warp(Ps, 0.35, 3.0), p.get('worm', 5.0), 2, 0.5)
    ridge = nb.inv(nb.mul(nb.absf(nb.sub(wn, 0.5)), 2.0))
    worm = nb.sstep(0.84, 0.97, ridge)
    wmask = nb.sstep(0.42, 0.58, nb.nfac(nb.vadd(Ps, (5.3, 1.1, 7.7)), 3.2, 2))
    worm = nb.mul(worm, wmask)
    pores_v = nb.voronoi(Ps, 48.0, 'F1', rand=0.9).outputs['Distance']
    pores = nb.inv(nb.sstep(0.05, 0.15, pores_v))
    fine = nb.nfac(Ps, 40.0, 2, 0.5)
    calm = nb.sub(1.0, nb.mul(fm, 0.75))
    h_body = nb.add(nb.mul(gran, 0.55), nb.mul(worm, p.get('worm_amt', 0.75)))
    h_body = nb.add(h_body, nb.mul(mott2, 0.25))
    h_body = nb.add(h_body, nb.add(nb.mul(pores, -0.45), nb.mul(fine, 0.1)))
    h_body = nb.mul(h_body, calm)
    h_ruf = nb.add(nb.mul(mott2, 0.5), nb.mul(fine, 0.25))
    height = nb.lerp(h_body, h_ruf, ruf)
    base = p.get('base', (0.8, 0.79, 0.86))
    lavc = p.get('lav', (0.5, 0.42, 0.74))
    crev = p.get('crev', (0.42, 0.37, 0.56))
    tint = nb.mrange(mott, 0.36, 0.7, 0.0, p.get('lav_amt', 0.5))
    tint = nb.add(tint, nb.mul(lav, p.get('lavk', 0.35)))
    col = nb.mixc(tint, base, lavc)
    col = nb.mixc(nb.mul(nb.inv(gran), nb.mul(0.4, calm)), col, crev)
    col = nb.mixc(nb.mul(worm, 0.6), col, p.get('ruf', (0.9, 0.9, 0.95)))
    col = nb.mixc(nb.mul(pores, 0.5), col, (0.36, 0.28, 0.5))
    rufcol = nb.mixc(nb.mrange(mott2, 0.3, 0.8, 0.0, 0.3), p.get('ruf', (0.9, 0.9, 0.95)), lavc)
    col = nb.mixc(ruf, col, rufcol)
    wet = nb.nfac(Ps, 3.5, 3, 0.6)
    rough = nb.mrange(wet, 0.35, 0.7, p.get('r0', 0.1), p.get('r1', 0.42))
    rough = nb.add(rough, nb.mul(pores, 0.15))
    rough = nb.lerp(rough, 0.12, ruf)
    return dict(color=col, rough=rough, height=height, bump=p.get('bump', 0.016))


# ---------------------------------------------------------------------------
# ASSETS
# ---------------------------------------------------------------------------

def seed(n):
    random.seed(n)
    noise.seed_set(n)
    return random.Random(n)


# ---- 5. red blood cell ------------------------------------------------------

def rec_rbc(nb, P, p):
    x, y, z = nb.sep(P)
    r = nb.vlen(nb.comb(x, 0.0, z))
    rn = nb.div(r, 0.8)
    n1 = nb.nfac(P, 5.0, 4, 0.6)
    n2 = nb.nfac(P, 30.0, 3, 0.5)
    vor = nb.voronoi(nb.warp(P, 0.1, 4.0), 18.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']
    col = nb.ramp(rn, [(0.0, (0.10, 0.002, 0.006)), (0.45, (0.17, 0.004, 0.009)),
                       (0.8, (0.36, 0.014, 0.02)), (1.0, (0.26, 0.008, 0.014))])
    col = nb.mixc(nb.mrange(n1, 0.3, 0.75, 0.0, 0.3), col, (0.42, 0.03, 0.03))
    col = nb.mixc(nb.mul(nb.inv(nb.sstep(0.0, 0.5, vor)), 0.18), col, (0.15, 0.0, 0.01))
    height = nb.add(nb.mul(n2, 0.3), nb.mul(nb.inv(nb.sstep(0.0, 0.55, vor)), 0.7))
    rough = nb.mrange(n1, 0.3, 0.7, 0.12, 0.3)
    return dict(color=col, rough=rough, height=height, bump=0.005)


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
    # slight organic wobble so instances don't look machined
    displace(ob, lambda c, nn: 0.012 * fbm(c * 2.2 + Vector((3, 1, 2)), 2))
    set_smooth(ob)
    grp = BakeGroup('rbc', [Part(ob, rec_rbc)], res=SMALL, ao_albedo=0.2).bake()
    finalize(grp)
    return [ob]


# ---- 1. white blood cell body -------------------------------------------------

def rec_nucleus(nb, P, p):
    Pw = nb.warp(P, 0.2, 5.0)
    chrom = nb.nfac(Pw, 9.0, 4, 0.6)
    blot = nb.voronoi(Pw, 14.0, 'SMOOTH_F1', smooth=0.8).outputs['Distance']
    col = nb.ramp(chrom, [(0.3, (0.12, 0.05, 0.28)), (0.55, (0.32, 0.17, 0.58)), (0.75, (0.52, 0.36, 0.78))])
    col = nb.mixc(nb.mul(nb.inv(nb.sstep(0.0, 0.4, blot)), 0.4), col, (0.09, 0.03, 0.2))
    height = nb.add(nb.mul(chrom, 0.6), nb.mul(nb.inv(nb.sstep(0.0, 0.5, blot)), 0.4))
    rough = nb.mrange(chrom, 0.3, 0.7, 0.18, 0.4)
    return dict(color=col, rough=rough, height=height, bump=0.01)


def build_nucleus(name='nucleus', radius=0.5, tris=1100):
    k = radius / 0.5
    pieces = []
    lobes = [(-64, 0.07, 1.0), (0, -0.05, 1.12), (64, 0.05, 0.95)]
    cen = []
    for i, (ang, dz, sz) in enumerate(lobes):
        a = math.radians(ang)
        c = Vector((math.sin(a) * 0.29, -math.cos(a) * 0.13 + 0.05, dz)) * k
        cen.append(c)
        q = Quaternion(UP, a) @ Quaternion((1, 0, 0), math.radians(15 * (i - 1)))
        pieces.append(ellipsoid('lobe%d' % i, c, (0.2 * k * sz, 0.16 * k * sz, 0.185 * k * sz), q))
    for i in range(2):
        pieces.append(capsule('br%d' % i, cen[i], cen[i + 1], 0.085 * k, sides=10))
    ob = union_remesh(name, pieces, voxel=0.012 * k, smooth_iter=8, smooth=0.8)
    displace(ob, lambda c, n: 0.014 * k * fbm(c * 6.0 / k + Vector((2, 7, 1)), 2))
    decimate_to(ob, tris)
    set_smooth(ob)
    return ob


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


def build_wbc_body():
    rng = seed(1)
    body = ico('body', 1.0, 4)
    off1, off2 = Vector((1.7, 4.2, -2.3)), Vector((-5.1, 0.7, 3.3))

    def lump(c, n):
        fw = front_weight(c, 28, 55)
        big = fbm(c * 1.5 + off1, 3) * 0.085
        small = fbm(c * 3.6 + off2, 2) * 0.035
        return (big + small) * (1 - 0.8 * fw)
    displace(body, lump)
    bvh = bvh_of(body)
    paths = ruffle_paths(bvh, rng, 170, face_cone=34.0, flat_cone=48.0, rad_rng=(0.045, 0.065),
                         len_rng=(0.26, 0.5), height=(0.05, 0.11), curl_rho=(0.07, 0.12), arch_pts=7, curl_pts=6)
    ruf = ruffle_mesh('ruffles', paths, sides=5)
    set_mask(body, (0, 0, 0))
    set_mask(ruf, (1, 0, 0))
    body = join([body, ruf], 'body')
    nuc = build_nucleus('nucleus', 0.5, 1100)
    set_mask(nuc, (0, 0, 0))
    grp = BakeGroup('wbc_body', [Part(body, rec_membrane, dict(bump=0.016), ao_dist=0.22),
                                 Part(nuc, rec_nucleus, ao_local=True, ao_dist=0.15)],
                    res=HERO, ao_albedo=0.4).bake()
    finalize(grp, coat=0.45, coat_rough=0.07)
    return [body, nuc]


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
    ob = union_remesh('hand', mitten_pieces(), voxel=0.0045, smooth_iter=6, smooth=0.6)
    displace(ob, lambda c, n: 0.003 * fbm(c * 25.0, 2))
    decimate_to(ob, 1450)
    set_smooth(ob)
    set_mask(ob, (0, 0, 0))
    grp = BakeGroup('hand', [Part(ob, rec_membrane, dict(bump=0.007, face=False, scale=0.4, cell=15.0))],
                    res=SMALL, ao_albedo=0.35).bake()
    finalize(grp, coat=0.45, coat_rough=0.07)
    set_origin(ob, (0, 0, 0))
    return [ob]



# ---- 3. propeller beanie ----------------------------------------------------------

HAT_COLS = [(0.75, 0.03, 0.025), (0.95, 0.62, 0.02), (0.02, 0.16, 0.7), (0.06, 0.5, 0.1)]


def rec_hat(nb, P, p):
    """mask R: 0 cap gores, 1 visor; G: stem/hub metal-ish plastic; B: blade id (0/1)."""
    mr, mg, mb = nb.mask_rgb()
    x, y, z = nb.sep(P)
    az = nb.math('ARCTAN2', y, x)
    g = nb.mul(nb.add(az, math.pi), 4.0 / math.pi)       # 0..8 gores
    gi = nb.math('FLOOR', g)
    gf = nb.sub(g, gi)
    idx = nb.math('MODULO', gi, 4.0)
    cols = [nb.rgb(c) for c in HAT_COLS]
    c01 = nb.mixc(nb.math('GREATER_THAN', idx, 0.5), cols[0], cols[1])
    c23 = nb.mixc(nb.math('GREATER_THAN', idx, 2.5), cols[2], cols[3])
    gore = nb.mixc(nb.math('GREATER_THAN', idx, 1.5), c01, c23)
    seam = nb.mul(nb.sstep(0.0, 0.06, gf), nb.sstep(1.0, 0.94, gf))     # 0 at seams
    stitch_line = nb.mul(nb.sstep(0.06, 0.09, gf), nb.sstep(0.14, 0.11, gf))
    stitch_line = nb.add(stitch_line, nb.mul(nb.sstep(0.94, 0.91, gf), nb.sstep(0.86, 0.89, gf)))
    zz = nb.wave(P, 60.0, 'BANDS', 'Z', 'SIN')
    stitch = nb.mul(stitch_line, nb.sstep(0.55, 0.75, zz))
    weave = nb.mul(nb.wave(nb.vscale(P, 1.0), 220.0, 'BANDS', 'X', 'SIN'),
                   nb.wave(nb.vscale(P, 1.0), 220.0, 'BANDS', 'Y', 'SIN'))
    fuzz = nb.nfac(P, 30.0, 3, 0.6)
    vis_col = nb.rgb(HAT_COLS[0])
    col = nb.mixc(mr, gore, vis_col)
    col = nb.mixc(nb.mul(stitch, 0.85), col, (0.9, 0.86, 0.75))
    col = nb.mixc(nb.mrange(fuzz, 0.3, 0.7, 0.0, 0.18), col, (0.02, 0.02, 0.02))
    # plastic parts
    blade = nb.mixc(mb, nb.rgb(HAT_COLS[2]), nb.rgb(HAT_COLS[0]))
    plast = nb.mixc(mg, blade, (0.95, 0.7, 0.04))
    is_plastic = nb.math('MAXIMUM', mg, nb.math('GREATER_THAN', nb.add(mg, mb), 0.5))
    plastic_sel = nb.attr('plastic').outputs['Fac']
    col = nb.mixc(plastic_sel, col, plast)
    h_cap = nb.add(nb.mul(seam, 0.6), nb.add(nb.mul(weave, 0.12), nb.mul(stitch, 0.35)))
    h_cap = nb.add(h_cap, nb.mul(fuzz, 0.1))
    height = nb.lerp(h_cap, nb.mul(fuzz, 0.05), plastic_sel)
    rough = nb.lerp(nb.mrange(fuzz, 0.3, 0.7, 0.42, 0.6), 0.16, plastic_sel)
    return dict(color=col, rough=rough, height=height, bump=0.006)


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
        return 0.012 * math.sin(math.pi * f) * math.sin(math.pi * min(1, h * 1.1)) ** 0.5
    displace(cap, puff)
    vis = visor('visor', R * 0.97, 0.19, 118, 0.03, 0.022, seg=18, rows=4, z=0.012)
    set_mask(vis, (1, 0, 0))
    set_mask(cap, (0, 0, 0))
    cap = join([cap, vis], 'cap')
    set_attr(cap, 'plastic', 0.0)
    # stem
    stem = lathe_obj('stem', [(0.06, H - 0.03), (0.06, H + 0.005), (0.028, H + 0.02), (0.022, H + 0.1),
                              (0.034, H + 0.105), (0.034, H + 0.125), (0.0, H + 0.125)], seg=16)
    set_mask(stem, (0, 1, 0))
    set_attr(stem, 'plastic', 1.0)
    # propeller
    hz = H + 0.15
    hub = ellipsoid('hub', (0, 0, hz), (0.045, 0.045, 0.035), seg=16, rings=8)
    set_mask(hub, (0, 1, 0))
    blades = []
    for k, sgn in enumerate((1, -1)):
        n = 12
        pts = [Vector((sgn * (0.02 + 0.32 * i / (n - 1)), 0, hz)) for i in range(n)]
        rad = [0.02 + 0.05 * math.sin(math.pi * min(1.0, (i / (n - 1)) * 0.8 + 0.12)) ** 0.8 for i in range(n)]
        v, f, _, _ = sweep(pts, rad, 10, cap_end=True, round_cap=0.6, start_dir=(0, 0, 1),
                           aspect=(0.16, 1.0), twist=lambda i, s=sgn: s * math.radians(14) * (i / 11.0))
        b = mesh_obj('blade%d' % k, v, f)
        set_mask(b, (0, 0, float(k)))
        blades.append(b)
    prop = join([hub] + blades, 'propeller')
    set_attr(prop, 'plastic', 1.0)
    grp = BakeGroup('heli_hat', [Part(cap, rec_hat), Part(stem, rec_hat), Part(prop, rec_hat)],
                    res=HERO, ao_albedo=0.3).bake()
    finalize(grp, coat=0.25, coat_rough=0.1)
    set_origin(cap, (0, 0, 0))
    set_origin(stem, (0, 0, H))
    set_origin(prop, (0, 0, hz))
    return [cap, stem, prop]


# ---- 4. lollipop -------------------------------------------------------------------

LOLLI_C = 0.98


def rec_lollipop(nb, P, p):
    stick, _, _ = nb.mask_rgb()
    q = nb.vsub(P, (0.0, 0.0, LOLLI_C))
    x, y, z = nb.sep(q)
    r = nb.vlen(nb.comb(x, z, 0.0))
    th = nb.math('ARCTAN2', z, x)
    arms = 2.0
    band = nb.sin(nb.sub(nb.mul(th, arms), nb.mul(r, 70.0)))
    sw = nb.sstep(-0.25, 0.25, band)
    sw2 = nb.sstep(0.55, 0.85, nb.sin(nb.sub(nb.mul(th, arms), nb.add(nb.mul(r, 70.0), 1.6))))
    n1 = nb.nfac(P, 18.0, 3, 0.5)
    pink = (0.95, 0.12, 0.35)
    col = nb.mixc(sw, pink, (0.95, 0.9, 0.88))
    col = nb.mixc(nb.mul(sw2, 0.85), col, (0.55, 0.02, 0.2))
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 0.12), col, (1.0, 0.6, 0.7))
    sugar = nb.voronoi(P, 140.0, 'F1').outputs['Distance']
    h_c = nb.add(nb.mul(nb.sstep(-0.6, 0.6, band), 0.6), nb.mul(nb.inv(nb.sstep(0.0, 0.3, sugar)), 0.08))
    stick_col = nb.mixc(nb.mrange(n1, 0.2, 0.8, 0.0, 1.0), (0.85, 0.83, 0.78), (0.7, 0.68, 0.62))
    paper = nb.wave(P, 30.0, 'BANDS', 'Z', 'SIN', distortion=2.0)
    col = nb.mixc(stick, col, stick_col)
    height = nb.lerp(h_c, nb.mul(paper, 0.3), stick)
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.05, 0.16), 0.6, stick)
    return dict(color=col, rough=rough, height=height, bump=0.004)


def build_lollipop():
    seed(4)
    R = 0.28
    T = 0.045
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
    # slight swirl relief so the spiral catches light
    def relief(c, n):
        q = c - Vector((0, 0, LOLLI_C))
        r = math.hypot(q.x, q.z)
        th = math.atan2(q.z, q.x)
        return 0.004 * math.sin(2 * th - r * 70.0) * min(1.0, r / 0.05) * (1 if r < R * 0.85 else 0.3)
    displace(disc, relief)
    set_mask(disc, (0, 0, 0))
    stick = lathe_obj('stick', [(0.0, 0.0), (0.019, 0.0), (0.022, 0.008), (0.022, 0.4), (0.022, LOLLI_C - 0.05),
                                (0.0, LOLLI_C - 0.05)], seg=14)
    set_mask(stick, (1, 0, 0))
    ob = join([disc, stick], 'lollipop')
    grp = BakeGroup('lollipop', [Part(ob, rec_lollipop)], res=SMALL, ao_albedo=0.25).bake()
    finalize(grp, coat=1.0, coat_rough=0.03)
    return [ob]


# ---- 6. staph cluster ------------------------------------------------------------------

def rec_coccus(nb, P, p):
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    knob = nb.voronoi(nb.warp(Ps, 0.06, 6.0), 26.0, 'SMOOTH_F1', smooth=0.35).outputs['Distance']
    kn = nb.inv(nb.sstep(0.0, 0.55, knob))
    n1 = nb.nfac(Ps, 4.0, 4, 0.6)
    fine = nb.nfac(Ps, 60.0, 2, 0.5)
    sept, _, _ = nb.mask_rgb()
    col = nb.ramp(n1, [(0.25, (0.5, 0.2, 0.006)), (0.5, (0.8, 0.42, 0.015)), (0.75, (0.95, 0.66, 0.06))])
    col = nb.mixc(nb.mul(nb.inv(kn), 0.5), col, (0.3, 0.09, 0.004))
    col = nb.mixc(nb.mul(kn, 0.22), col, (1.0, 0.82, 0.25))
    col = nb.mixc(nb.mul(sept, 0.6), col, (0.4, 0.16, 0.01))
    height = nb.add(nb.mul(kn, 0.7), nb.add(nb.mul(fine, 0.15), nb.mul(sept, -0.6)))
    rough = nb.mrange(n1, 0.3, 0.7, 0.22, 0.45)
    rough = nb.add(rough, nb.mul(nb.inv(kn), 0.12))
    return dict(color=col, rough=rough, height=height, bump=0.008 * sc)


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
                    res=HERO, ao_albedo=0.45).bake()
    finalize(grp, coat=0.35, coat_rough=0.1)
    return [staph, single]


# ---- 7. rod bacillus ---------------------------------------------------------------

def rec_rod(nb, P, p):
    pil, _, _ = nb.mask_rgb()
    Pw = nb.warp(P, 0.15, 2.0)
    n1 = nb.nfac(Pw, 2.5, 4, 0.6)
    hue = nb.nfac(nb.vadd(P, (7.0, 3.0, 1.0)), 1.2, 2, 0.5)
    folds = nb.voronoi(nb.warp(P, 0.3, 2.5), 5.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    fold = nb.mul(nb.inv(nb.sstep(0.0, 0.12, folds)), nb.sstep(0.45, 0.6, nb.nfac(P, 2.0, 2)))
    knob = nb.voronoi(Pw, 16.0, 'SMOOTH_F1', smooth=0.5).outputs['Distance']
    kn = nb.inv(nb.sstep(0.0, 0.5, knob))
    rings = nb.sstep(0.55, 0.9, nb.wave(nb.warp(P, 0.08, 3.0), 1.6, 'BANDS', 'X', 'SIN', distortion=1.0, detail=2))
    pores = nb.inv(nb.sstep(0.03, 0.09, nb.voronoi(P, 34.0, 'F1').outputs['Distance']))
    base = nb.mixc(nb.sstep(0.35, 0.65, hue), (0.27, 0.33, 0.2), (0.2, 0.32, 0.3))
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 0.4), base, (0.4, 0.45, 0.3))
    col = nb.mixc(nb.mul(kn, 0.25), col, (0.46, 0.5, 0.38))
    col = nb.mixc(nb.mul(rings, 0.35), col, (0.14, 0.2, 0.17))
    col = nb.mixc(nb.mul(fold, 0.45), col, (0.1, 0.14, 0.1))
    col = nb.mixc(nb.mul(pores, 0.6), col, (0.08, 0.1, 0.06))
    col = nb.mixc(pil, col, (0.42, 0.46, 0.34))
    height = nb.add(nb.mul(fold, -0.35), nb.add(nb.mul(kn, 0.55), nb.mul(pores, -0.4)))
    height = nb.add(height, nb.mul(rings, -0.25))
    height = nb.mul(height, nb.inv(pil))
    rough = nb.mrange(n1, 0.3, 0.7, 0.16, 0.4)
    rough = nb.add(rough, nb.mul(fold, 0.2))
    return dict(color=col, rough=rough, height=height, bump=0.014)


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
    displace(body, lambda c, n: 0.025 * fbm(c * 1.8 + Vector((4, 2, 9)), 3))
    set_mask(body, (0, 0, 0))
    bvh = bvh_of(body)
    pili = hairs('pili', bvh, Vector((0, 0, 0)), rng, 48, length=(0.14, 0.26), r0=0.026, sides=4, npts=4)
    set_mask(pili, (1, 0, 0))
    rod = join([body, pili], 'rod')
    grp = BakeGroup('rod', [Part(rod, rec_rod, ao_dist=0.2)], res=HERO, ao_albedo=0.4).bake()
    finalize(grp, coat=0.3, coat_rough=0.1)
    return [rod]


# ---- 8. spirochete ------------------------------------------------------------------

def rec_spiro(nb, P, p):
    u, c, s = nb.mask_rgb()
    ang = nb.math('ARCTAN2', s, c)
    stripes = nb.sin(nb.add(nb.mul(ang, 3.0), nb.mul(u, 90.0)))
    st = nb.sstep(0.2, 0.9, stripes)
    seg = nb.sstep(0.6, 0.95, nb.sin(nb.mul(u, 260.0)))
    n1 = nb.nfac(P, 3.0, 4, 0.6)
    fine = nb.nfac(P, 40.0, 2, 0.5)
    col = nb.ramp(n1, [(0.3, (0.32, 0.62, 0.7)), (0.6, (0.55, 0.85, 0.9)), (0.8, (0.72, 0.95, 0.95))])
    col = nb.mixc(nb.mul(st, 0.35), col, (0.85, 1.0, 1.0))
    col = nb.mixc(nb.mul(seg, 0.2), col, (0.2, 0.45, 0.55))
    height = nb.add(nb.mul(st, 0.5), nb.add(nb.mul(seg, -0.3), nb.mul(fine, 0.2)))
    rough = nb.mrange(n1, 0.3, 0.7, 0.12, 0.3)
    return dict(color=col, rough=rough, height=height, bump=0.006)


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
    grp = BakeGroup('spirochete', [Part(ob, rec_spiro, ao_dist=0.3)], res=HERO, ao_albedo=0.3).bake()
    finalize(grp, coat=0.5, coat_rough=0.06)
    return [ob]


# ---- 17. platelet -----------------------------------------------------------------------

def rec_platelet(nb, P, p):
    Pw = nb.warp(P, 0.05, 6.0)
    n1 = nb.nfac(Pw, 6.0, 4, 0.6)
    gran = nb.voronoi(Pw, 24.0, 'F1', rand=1.0).outputs['Distance']
    g = nb.inv(nb.sstep(0.2, 0.36, gran))
    canal = nb.inv(nb.mul(nb.absf(nb.sub(nb.nfac(Pw, 7.0, 2), 0.5)), 2.0))
    cl = nb.sstep(0.88, 0.97, canal)
    x, y, z = nb.sep(P)
    r = nb.vlen(nb.comb(x, z, 0.0))
    center = nb.inv(nb.sstep(0.1, 0.22, nb.add(r, nb.mul(n1, 0.08))))
    g = nb.mul(g, nb.add(0.2, nb.mul(center, 0.8)))
    col = nb.ramp(n1, [(0.3, (0.86, 0.64, 0.58)), (0.7, (0.98, 0.86, 0.8))])
    col = nb.mixc(nb.mul(center, 0.6), col, (0.66, 0.42, 0.68))
    col = nb.mixc(nb.mul(g, 0.9), col, (0.3, 0.06, 0.38))
    col = nb.mixc(nb.mul(cl, 0.4), col, (0.99, 0.93, 0.9))
    height = nb.add(nb.mul(g, 0.5), nb.add(nb.mul(n1, 0.5), nb.mul(cl, -0.4)))
    rough = nb.mrange(n1, 0.3, 0.7, 0.22, 0.42)
    return dict(color=col, rough=rough, height=height, bump=0.005)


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
        y = d.y * th + 0.006 * fbm(d * 4 + off * 2, 2)
        return Vector((d.x * rim, y, d.z * rim))
    warp(ob, shape)
    set_smooth(ob)
    grp = BakeGroup('platelet', [Part(ob, rec_platelet)], res=SMALL, ao_albedo=0.3).bake()
    finalize(grp, coat=0.3)
    return [ob]


# ---- 15. glucose crystal block ---------------------------------------------------------------

def rec_glucose(nb, P, p):
    """Sugar cube: packed sparkling sugar grains (each grain a tilted facet), white-gold, warm glow in the seams."""
    gv = nb.voronoi(nb.warp(P, 0.02, 6.0), 10.0, 'F1')
    rnd = nb.vsub(gv.outputs['Color'], (0.5, 0.5, 0.5))
    rel = nb.vsub(nb.vscale(P, 10.0), gv.outputs['Position'])
    tilt = nb.dot(rel, rnd)
    rx, ry, rz = nb.sep(gv.outputs['Color'])
    seam = nb.voronoi(nb.warp(P, 0.02, 6.0), 10.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    groove = nb.inv(nb.sstep(0.0, 0.06, seam))
    cloud = nb.nfac(P, 2.5, 4, 0.6)
    sparkle = nb.sstep(0.84, 0.92, ry)
    edge = nb.sstep(0.52, 0.6, nb.pointiness())
    col = nb.mixc(nb.mul(rx, 0.7), (0.99, 0.97, 0.93), (1.0, 0.8, 0.42))
    col = nb.mixc(nb.mrange(cloud, 0.45, 0.75, 0.0, 0.35), col, (1.0, 0.78, 0.36))
    col = nb.mixc(nb.mul(groove, 0.7), col, (0.88, 0.62, 0.26))
    col = nb.mixc(nb.mul(edge, 0.5), col, (1.0, 0.99, 0.97))
    em = nb.mixc(nb.mrange(cloud, 0.3, 0.8, 0.0, 1.0), (0.1, 0.06, 0.015), (0.3, 0.18, 0.05))
    em = nb.mixc(nb.mul(groove, 0.85), em, (1.0, 0.58, 0.12))
    em = nb.mixc(nb.mul(sparkle, 0.8), em, (1.0, 0.95, 0.8))
    height = nb.add(nb.mul(tilt, 0.6), nb.mul(groove, -0.5))
    rough = nb.mrange(rz, 0.0, 1.0, 0.03, 0.18)
    rough = nb.lerp(rough, 0.45, groove)
    return dict(color=col, rough=rough, height=height, bump=0.009, emit=em)


def build_glucose_block():
    rng = seed(15)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.07, segments=2, affect='EDGES', profile=0.5)
    # very shallow pyramids on the six main faces -> 4 big facets each catch the light separately
    big = sorted(bm.faces[:], key=lambda f: -f.calc_area())[:6]
    res = bmesh.ops.poke(bm, faces=big)
    for v in res['verts']:
        n = Vector([round(a * 2) for a in v.co])
        v.co = v.co + n * rng.uniform(0.015, 0.03) + Vector([0 if n[i] else rng.uniform(-0.05, 0.05) for i in range(3)])
    # two chipped corners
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
    grp = BakeGroup('glucose_block', [Part(ob, rec_glucose, ao_dist=0.12)], res=SMALL, ao_albedo=0.15,
                    emit=True, uv_angle=40.0).bake()
    finalize(grp, coat=1.0, coat_rough=0.03, emissive_strength=1.0)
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
    """Cancerous shell: black-violet lumps, magenta glowing cracks/pores.
    mask R pustule, G vein, B spike/bone; mask2 R eye, G glow boost."""
    pus, vein, spike = nb.mask_rgb()
    eye, boost, _ = nb.mask_rgb('mask2')
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    Pw = nb.warp(Ps, 0.25, 1.5)
    n1 = nb.nfac(Pw, 2.0, 5, 0.62)
    lump = nb.inv(nb.sstep(0.0, 0.6, nb.voronoi(Pw, 6.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']))
    cr = nb.voronoi(nb.warp(Ps, 0.35, 2.5), 3.5, 'DISTANCE_TO_EDGE').outputs['Distance']
    crack = nb.mul(nb.inv(nb.sstep(0.0, 0.03, cr)), nb.sstep(0.52, 0.66, nb.nfac(Ps, 1.5, 2)))
    crack = nb.mul(crack, p.get('crack', 1.0))
    pv = nb.voronoi(Ps, 16.0, 'F1').outputs['Distance']
    pore = nb.mul(nb.inv(nb.sstep(0.05, 0.12, pv)), nb.sstep(0.5, 0.64, nb.nfac(nb.vadd(Ps, (3, 1, 2)), 2.5, 2)))
    wn = nb.nfac(nb.warp(Ps, 0.3, 2.0), 3.0, 2)
    rv = nb.mul(nb.sstep(0.9, 0.98, nb.inv(nb.mul(nb.absf(nb.sub(wn, 0.5)), 2.0))),
                nb.sstep(0.4, 0.6, nb.nfac(Ps, 2.2, 2)))
    fine = nb.nfac(Ps, 30.0, 2, 0.5)
    col = nb.ramp(n1, [(0.25, (0.006, 0.002, 0.012)), (0.5, (0.03, 0.009, 0.045)), (0.75, (0.1, 0.03, 0.13))])
    col = nb.mixc(nb.mul(lump, 0.4), col, (0.13, 0.04, 0.16))
    col = nb.mixc(nb.mul(rv, 0.7), col, (0.35, 0.03, 0.18))
    col = nb.mixc(nb.mul(nb.add(crack, pore), 0.8), col, (0.7, 0.08, 0.42))
    hot = (1.0, 0.06, 0.5)
    gl = p.get('glow', 1.0)
    em = nb.mixc(nb.mul(nb.add(nb.mul(crack, 0.4), nb.mul(pore, 0.9)), gl), (0, 0, 0), hot)
    em = nb.mixc(nb.mul(rv, 0.12 * gl), em, hot)
    # pustules
    pn = nb.nfac(Ps, 18.0, 3, 0.6)
    pcol = nb.ramp(pn, [(0.3, (0.55, 0.03, 0.3)), (0.7, (1.0, 0.35, 0.75))])
    col = nb.mixc(pus, col, pcol)
    em = nb.mixc(pus, em, nb.mixc(nb.sstep(0.3, 0.7, pn), (0.7, 0.02, 0.35), (1.0, 0.3, 0.75)))
    # veins
    vcol = nb.mixc(nb.sstep(0.3, 0.7, pn), (0.28, 0.02, 0.12), (0.5, 0.05, 0.25))
    col = nb.mixc(vein, col, vcol)
    em = nb.mixc(nb.mul(vein, 0.35 * gl), em, hot)
    # spikes / bone tips
    col = nb.mixc(spike, col, nb.mixc(nb.sstep(0.3, 0.7, n1), (0.25, 0.2, 0.24), (0.55, 0.48, 0.5)))
    em = nb.mixc(spike, em, (0, 0, 0))
    # eyes (iris glow + pupil slit computed from eye-local coords)
    if 'eye_c' in p:
        q = nb.vsub(P, p['eye_c'])
        qx, qy, qz = nb.sep(q)
        slit = nb.mul(nb.inv(nb.sstep(0.012, 0.025, nb.absf(qx))), nb.sstep(0.0, -0.05, qy))
        iris = nb.inv(nb.sstep(0.06, 0.11, nb.vlen(nb.comb(qx, 0.0, qz))))
        iris = nb.mul(iris, nb.sstep(0.0, -0.06, qy))
        ecol = nb.mixc(iris, (0.6, 0.75, 0.05), (1.0, 0.95, 0.3))
        ecol = nb.mixc(slit, ecol, (0.0, 0.0, 0.0))
        col = nb.mixc(eye, col, ecol)
        eem = nb.mixc(slit, nb.mixc(iris, (0.35, 0.5, 0.0), (1.0, 0.9, 0.2)), (0, 0, 0))
        em = nb.mixc(eye, em, eem)
    em = nb.mixc(boost, em, nb.mixc(0.5, em, hot))
    height = nb.add(nb.mul(lump, 0.5), nb.add(nb.mul(n1, 0.3), nb.mul(crack, -0.5)))
    height = nb.add(height, nb.add(nb.mul(pore, -0.6), nb.mul(fine, 0.12)))
    height = nb.add(height, nb.mul(rv, 0.35))
    height = nb.lerp(height, nb.mul(pn, 0.4), nb.math('MAXIMUM', pus, eye))
    rough = nb.mrange(n1, 0.3, 0.7, p.get('r0', 0.2), p.get('r1', 0.5))
    rough = nb.lerp(rough, 0.08, nb.math('MAXIMUM', pus, eye))
    rough = nb.lerp(rough, 0.5, spike)
    return dict(color=col, rough=rough, height=height, bump=p.get('bump', 0.02) * sc, emit=em)


def rec_fat(nb, P, p):
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    Pw = nb.warp(Ps, 0.12, 2.0)
    n1 = nb.nfac(Pw, 1.6, 4, 0.6)
    cl = nb.voronoi(Pw, 4.5, 'DISTANCE_TO_EDGE').outputs['Distance']
    cell = nb.mul(nb.inv(nb.sstep(0.0, 0.025, cl)), 0.5)
    wn = nb.nfac(nb.warp(Ps, 0.25, 2.0), 2.4, 2)
    capi = nb.mul(nb.sstep(0.93, 0.985, nb.inv(nb.mul(nb.absf(nb.sub(wn, 0.5)), 2.0))),
                  nb.sstep(0.45, 0.6, nb.nfac(nb.vadd(Ps, (4, 4, 1)), 2.0, 2)))
    speck = nb.inv(nb.sstep(0.0, 0.12, nb.voronoi(Ps, 30.0, 'F1').outputs['Distance']))
    col = nb.ramp(n1, [(0.25, (0.62, 0.3, 0.02)), (0.5, (0.9, 0.62, 0.1)), (0.78, (1.0, 0.85, 0.38))])
    col = nb.mixc(nb.mul(cell, 0.45), col, (1.0, 0.93, 0.62))
    col = nb.mixc(nb.mul(capi, p.get('capi', 0.8)), col, (0.55, 0.03, 0.03))
    col = nb.mixc(nb.mul(speck, 0.3), col, (1.0, 0.96, 0.8))
    height = nb.add(nb.mul(cell, -0.4), nb.add(nb.mul(n1, 0.35), nb.mul(capi, 0.35)))
    height = nb.add(height, nb.mul(speck, 0.15))
    rough = nb.mrange(n1, 0.3, 0.7, 0.06, 0.2)
    return dict(color=col, rough=rough, height=height, bump=0.01 * sc)


def rec_bone(nb, P, p):
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    n1 = nb.nfac(nb.warp(Ps, 0.1, 2.0), 3.0, 5, 0.6)
    pits = nb.inv(nb.sstep(0.03, 0.1, nb.voronoi(Ps, 28.0, 'F1').outputs['Distance']))
    grain = nb.wave(nb.warp(Ps, 0.05, 6.0), 14.0, 'BANDS', 'X', 'SIN', distortion=3.0, detail=3)
    col = nb.ramp(n1, [(0.3, (0.55, 0.46, 0.32)), (0.6, (0.82, 0.76, 0.6)), (0.8, (0.92, 0.9, 0.8))])
    col = nb.mixc(nb.mul(pits, 0.6), col, (0.35, 0.26, 0.16))
    col = nb.mixc(nb.mul(nb.sstep(0.5, 1.0, grain), 0.15), col, (0.95, 0.93, 0.86))
    height = nb.add(nb.mul(n1, 0.4), nb.add(nb.mul(pits, -0.5), nb.mul(grain, 0.15)))
    rough = nb.mrange(n1, 0.3, 0.7, 0.35, 0.6)
    return dict(color=col, rough=rough, height=height, bump=0.006 * sc)


def rec_tendon(nb, P, p):
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    ax = p.get('axis', 'Z')
    stretch = {'X': (1.0, 12.0, 12.0), 'Y': (12.0, 1.0, 12.0), 'Z': (12.0, 12.0, 1.0)}[ax]
    fib = nb.nfac(nb.vmul(Ps, stretch), 2.0, 3, 0.6)
    n1 = nb.nfac(Ps, 3.0, 3)
    col = nb.ramp(fib, [(0.3, (0.55, 0.36, 0.34)), (0.55, (0.82, 0.68, 0.62)), (0.75, (0.95, 0.88, 0.82))])
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 0.3), col, (0.7, 0.3, 0.32))
    height = nb.add(nb.mul(fib, 0.8), nb.mul(n1, 0.2))
    rough = nb.mrange(fib, 0.3, 0.7, 0.18, 0.38)
    return dict(color=col, rough=rough, height=height, bump=0.006 * sc)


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
        ec = top + Vector((0, -0.02, 0.07))
        ball = ellipsoid('eye', ec, (0.12, 0.11, 0.115), seg=16, rings=10)
        set_mask(ball, (0, 0, 0))
        set_mask(ball, (1, 0, 0), name='mask2')
        lid = ellipsoid('lid', ec + Vector((0, 0.025, 0.035)), (0.135, 0.12, 0.1),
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
    parts = [Part(car, rec_tumor, dict(bump=0.02, crack=0.45), ao_dist=0.3)]
    parts += [Part(o, rec_tumor, dict(bump=0.016, crack=0.3), ao_dist=0.25) for o in (claw_L, claw_R, pincer_L, pincer_R)]
    parts += [Part(l, rec_tumor, dict(bump=0.01, crack=0.3), ao_dist=0.2) for l, _ in legs]
    parts += [Part(e, rec_tumor, dict(bump=0.01, eye_c=tuple(ec)), ao_dist=0.15, ao_local=True) for e, _, ec in eyes]
    grp = BakeGroup('crab', parts, res=HERO, ao_albedo=0.4, emit=True).bake()
    finalize(grp, coat=0.6, coat_rough=0.08, emissive_strength=2.5)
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
    parts = [Part(body, rec_tumor, dict(scale=3.0, bump=0.022, r0=0.3, r1=0.6), ao_dist=1.0)]
    parts += [Part(t, rec_tumor, dict(scale=1.5, bump=0.02, r0=0.3, r1=0.6), ao_dist=0.6) for t, _ in tendrils]
    grp = BakeGroup('cancer', parts, res=HERO, ao_albedo=0.45, emit=True).bake()
    finalize(grp, coat=0.25, coat_rough=0.15, emissive_strength=2.5)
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
    grp = BakeGroup('fat_deposit', [Part(ob, rec_fat, ao_dist=0.4)], res=HERO, ao_albedo=0.4).bake()
    finalize(grp, coat=0.8, coat_rough=0.05)
    return [ob]


# ---- 24. cotton puff hair bun -----------------------------------------------------------------

def rec_puff(nb, P, p):
    fib = nb.nfac(nb.warp(P, 0.04, 30.0), 60.0, 4, 0.7)
    n1 = nb.nfac(P, 9.0, 3)
    curl = nb.wave(nb.warp(P, 0.03, 20.0), 40.0, 'RINGS', 'X', 'SIN', distortion=8.0, detail=4,
                   rings_dir='SPHERICAL')
    tuft = nb.voronoi(nb.warp(P, 0.03, 12.0), 28.0, 'SMOOTH_F1', smooth=0.8).outputs['Distance']
    tuft = nb.inv(nb.sstep(0.0, 0.7, tuft))
    col = nb.ramp(n1, [(0.3, (0.74, 0.58, 0.82)), (0.7, (0.95, 0.88, 0.97))])
    col = nb.mixc(nb.mul(nb.inv(tuft), 0.35), col, (0.62, 0.46, 0.72))
    col = nb.mixc(nb.mul(nb.sstep(0.4, 0.8, fib), 0.4), col, (1.0, 0.98, 1.0))
    col = nb.mixc(nb.mul(nb.sstep(0.6, 0.9, curl), 0.2), col, (0.85, 0.62, 0.8))
    height = nb.add(nb.mul(fib, 0.5), nb.add(nb.mul(curl, 0.3), nb.mul(tuft, 0.6)))
    rough = nb.mrange(fib, 0.3, 0.7, 0.45, 0.75)
    return dict(color=col, rough=rough, height=height, bump=0.008)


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
    grp = BakeGroup('puff', [Part(ob, rec_puff, ao_dist=0.1)], res=SMALL, ao_albedo=0.6).bake()
    finalize(grp, sheen=0.8)
    return [ob]



# ---- 11. muscle cell (firefighter gym-bro) -----------------------------------------------

def rec_muscle(nb, P, p):
    sc = p.get('scale', 1.0)
    Ps = nb.vscale(P, 1.0 / sc)
    fm = nb.front_mask(nb.vsub(P, p.get('face_c', (0, 0, 0))), 26, 44) if p.get('face') else 0.0
    Pw = nb.warp(Ps, 0.08, 1.5)
    fib = nb.nfac(nb.vmul(Pw, (9.0, 9.0, 0.9)), 1.5, 4, 0.6)
    bund = nb.voronoi(nb.vmul(Pw, (2.0, 2.0, 0.55)), 1.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    groove = nb.inv(nb.sstep(0.0, 0.028, bund))
    stri = nb.wave(nb.warp(Ps, 0.03, 4.0), p.get('stri', 30.0), 'BANDS', 'Z', 'SIN', distortion=1.2, detail=2)
    n1 = nb.nfac(Ps, 1.4, 4, 0.6)
    calm = nb.sub(1.0, nb.mul(fm, 0.7))
    col = nb.ramp(fib, [(0.25, (0.3, 0.018, 0.025)), (0.5, (0.55, 0.07, 0.07)), (0.75, (0.82, 0.24, 0.24))])
    col = nb.mixc(nb.mrange(n1, 0.3, 0.75, 0.0, 0.35), col, (0.85, 0.32, 0.36))
    col = nb.mixc(nb.mul(nb.sstep(0.5, 0.9, stri), nb.mul(0.14, calm)), col, (0.22, 0.01, 0.02))
    col = nb.mixc(nb.mul(groove, nb.mul(0.6, calm)), col, (0.28, 0.02, 0.035))
    height = nb.add(nb.mul(fib, 0.45), nb.mul(stri, nb.mul(0.14, calm)))
    height = nb.add(height, nb.mul(groove, -0.6))
    height = nb.mul(height, nb.add(0.4, nb.mul(calm, 0.6)))
    rough = nb.mrange(n1, 0.3, 0.7, 0.14, 0.34)
    rough = nb.add(rough, nb.mul(groove, 0.12))
    return dict(color=col, rough=rough, height=height, bump=p.get('bump', 0.02) * sc)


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
    parts = [Part(torso, rec_muscle, dict(scale=2.0, face=True, face_c=(0, 0, -0.3), bump=0.012), ao_dist=0.6)]
    parts += [Part(a, rec_muscle, dict(scale=2.0, bump=0.012), ao_dist=0.5) for a, _ in arms]
    parts += [Part(f, rec_muscle, dict(scale=1.0, bump=0.008, stri=34.0), ao_dist=0.25) for f, _ in fists]
    grp = BakeGroup('muscle', parts, res=HERO, ao_albedo=0.4).bake()
    finalize(grp, coat=0.5, coat_rough=0.08)
    for a, S in arms:
        set_origin(a, S)
    for f, W in fists:
        set_origin(f, W)
    return [torso] + [a for a, _ in arms] + [f for f, _ in fists]


# ---- 12. firefighter helmet ------------------------------------------------------------

def rec_helmet(nb, P, p):
    liner, gold, _ = nb.mask_rgb()
    n1 = nb.nfac(P, 2.0, 4, 0.6)
    scr = nb.wave(nb.warp(P, 0.4, 3.0), 18.0, 'BANDS', 'X', 'SAW', distortion=10.0, detail=3)
    scratch = nb.mul(nb.sstep(0.97, 1.0, scr), nb.sstep(0.55, 0.7, nb.nfac(P, 3.0, 2)))
    dent = nb.nfac(P, 4.0, 2, 0.5)
    edge = nb.sstep(0.52, 0.6, nb.pointiness())
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 1.0), (0.42, 0.012, 0.008), (0.62, 0.03, 0.02))
    col = nb.mixc(nb.mul(edge, 0.4), col, (0.85, 0.12, 0.08))
    col = nb.mixc(nb.mul(scratch, 0.5), col, (0.75, 0.55, 0.5))
    col = nb.mixc(liner, col, nb.mixc(nb.sstep(0.3, 0.7, n1), (0.02, 0.018, 0.016), (0.07, 0.05, 0.04)))
    # gold badge with relief emblem (badge-local coords: x right, z up, faces -Y)
    q = nb.vsub(P, p.get('badge_c', (0, 0, 0)))
    bx, by, _ = nb.sep(q)
    bz = nb.dot(q, p.get('badge_up', (0.0, 0.0, 1.0)))
    rad = nb.vlen(nb.comb(bx, bz, 0.0))
    ax, az = nb.absf(bx), nb.absf(bz)
    # cross pattee: four arms widening outward
    c1 = nb.mul(nb.inv(nb.sstep(0.0, 0.012, nb.sub(ax, nb.add(0.035, nb.mul(az, 0.32))))),
                nb.inv(nb.sstep(0.0, 0.012, nb.sub(az, 0.27))))
    c2 = nb.mul(nb.inv(nb.sstep(0.0, 0.012, nb.sub(az, nb.add(0.035, nb.mul(ax, 0.32))))),
                nb.inv(nb.sstep(0.0, 0.012, nb.sub(ax, 0.27))))
    cross = nb.math('MAXIMUM', c1, c2)
    ring = nb.mul(nb.sstep(0.32, 0.34, rad), nb.sstep(0.4, 0.38, rad))
    hub = nb.inv(nb.sstep(0.06, 0.075, rad))
    relief = nb.add(nb.mul(cross, 0.6), nb.add(nb.mul(ring, 0.5), nb.mul(hub, 0.3)))
    gcol = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 1.0), (0.8, 0.5, 0.1), (1.0, 0.74, 0.26))
    gcol = nb.mixc(nb.mul(ring, 0.5), gcol, (0.45, 0.25, 0.04))
    gcol = nb.mixc(nb.mul(cross, nb.inv(hub)), gcol, (0.62, 0.02, 0.015))
    col = nb.mixc(gold, col, gcol)
    height = nb.add(nb.mul(dent, 0.3), nb.mul(scratch, -0.4))
    height = nb.lerp(height, nb.mul(relief, 1.0), gold)
    rough = nb.add(nb.mrange(n1, 0.3, 0.7, 0.1, 0.24), nb.mul(scratch, 0.3))
    rough = nb.lerp(rough, 0.7, liner)
    rough = nb.lerp(rough, nb.mrange(n1, 0.3, 0.7, 0.18, 0.32), gold)
    metal = nb.mul(gold, nb.mul(nb.inv(cross), 0.75))
    return dict(color=col, rough=rough, height=height, bump=0.006, metal=metal)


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
                    res=HERO, ao_albedo=0.35).bake()
    finalize(grp, coat=1.0, coat_rough=0.04)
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
                    res=HERO, ao_albedo=0.4).bake()
    finalize(grp, coat=0.6, coat_rough=0.06)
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
    grp = BakeGroup('dumbbell', [Part(db, rec_combo, combo, ao_dist=0.15)], res=SMALL, ao_albedo=0.4).bake()
    finalize(grp, coat=0.5, coat_rough=0.08)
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
    grp = BakeGroup('hammer', [Part(ham, rec_membrane, dict(face=False, bump=0.008, scale=0.8, lavk=0.9,
                                                             lav=(0.5, 0.36, 0.78)), ao_dist=0.2)],
                    res=HERO, ao_albedo=0.45).bake()
    finalize(grp, coat=0.45, coat_rough=0.07)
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
    grp = BakeGroup('needle', [Part(ob, rec_membrane, dict(face=False, bump=0.008, scale=0.6, lav=(0.56, 0.32, 0.64),
                                                           base=(0.86, 0.8, 0.88)), ao_dist=0.1)],
                    res=SMALL, ao_albedo=0.4).bake()
    finalize(grp, coat=0.6, coat_rough=0.05)
    return [ob]



# ---- 13. bone-marrow nurse -------------------------------------------------------------------

def rec_soft(nb, P, p):
    """Smooth pastel membrane with tiny soft bumps (nurse)."""
    fm = nb.front_mask(P, 28, 50)
    calm = nb.sub(1.0, nb.mul(fm, 0.7))
    Pw = nb.warp(P, 0.1, 2.0)
    n1 = nb.nfac(Pw, 2.0, 4, 0.55)
    bumps = nb.inv(nb.sstep(0.05, 0.6, nb.voronoi(Pw, 26.0, 'SMOOTH_F1', smooth=0.6).outputs['Distance']))
    big = nb.inv(nb.sstep(0.1, 0.7, nb.voronoi(Pw, 7.0, 'SMOOTH_F1', smooth=0.8).outputs['Distance']))
    fine = nb.nfac(P, 50.0, 2)
    col = nb.ramp(n1, [(0.3, (0.66, 0.42, 0.64)), (0.55, (0.84, 0.6, 0.78)), (0.8, (0.95, 0.78, 0.9))])
    col = nb.mixc(nb.mul(nb.inv(bumps), 0.3), col, (0.56, 0.34, 0.58))
    col = nb.mixc(nb.mul(big, 0.15), col, (0.98, 0.9, 0.95))
    height = nb.add(nb.mul(bumps, 0.55), nb.add(nb.mul(big, 0.4), nb.mul(fine, 0.08)))
    height = nb.mul(height, calm)
    rough = nb.mrange(n1, 0.3, 0.7, 0.2, 0.4)
    return dict(color=col, rough=rough, height=height, bump=0.012)


def rec_cloth(nb, P, p):
    weave = nb.mul(nb.wave(P, 260.0, 'BANDS', 'X', 'SIN'), nb.wave(P, 260.0, 'BANDS', 'Z', 'SIN'))
    n1 = nb.nfac(P, 6.0, 3)
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 1.0), (0.82, 0.82, 0.84), (0.95, 0.95, 0.96))
    q = nb.vsub(P, p.get('cross_c', (0, 0, 0)))
    qx, qy, qz = nb.sep(q)
    w, l = 0.045, 0.13
    bar1 = nb.mul(nb.inv(nb.sstep(w - 0.005, w, nb.absf(qx))), nb.inv(nb.sstep(l - 0.005, l, nb.absf(qz))))
    bar2 = nb.mul(nb.inv(nb.sstep(w - 0.005, w, nb.absf(qz))), nb.inv(nb.sstep(l - 0.005, l, nb.absf(qx))))
    front = nb.sstep(0.3, 0.6, nb.dot(nb.geom().outputs['Normal'], (0.0, -1.0, 0.0)))
    cross = nb.mul(nb.math('MAXIMUM', bar1, bar2), front)
    col = nb.mixc(cross, col, (0.75, 0.02, 0.03))
    height = nb.add(nb.mul(weave, 0.3), nb.mul(cross, 0.5))
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.45, 0.6), 0.3, cross)
    return dict(color=col, rough=rough, height=height, bump=0.003)


def rec_leather(nb, P, p):
    trim, metal, _ = nb.mask_rgb()
    n1 = nb.nfac(P, 5.0, 4, 0.6)
    grain = nb.voronoi(P, 70.0, 'F1').outputs['Distance']
    wr = nb.nfac(nb.warp(P, 0.1, 4.0), 12.0, 3)
    col = nb.ramp(n1, [(0.3, (0.42, 0.03, 0.08)), (0.7, (0.75, 0.12, 0.22))])
    q = nb.vsub(P, p.get('cross_c', (0, 0, 0)))
    qx, qy, qz = nb.sep(q)
    w, l = 0.03, 0.085
    bar1 = nb.mul(nb.inv(nb.sstep(w - 0.004, w, nb.absf(qx))), nb.inv(nb.sstep(l - 0.004, l, nb.absf(qz))))
    bar2 = nb.mul(nb.inv(nb.sstep(w - 0.004, w, nb.absf(qz))), nb.inv(nb.sstep(l - 0.004, l, nb.absf(qx))))
    cross = nb.mul(nb.math('MAXIMUM', bar1, bar2), nb.sstep(0.3, 0.6, nb.dot(nb.geom().outputs['Normal'], (0.0, -1.0, 0.0))))
    col = nb.mixc(cross, col, (0.95, 0.93, 0.9))
    col = nb.mixc(trim, col, nb.mixc(nb.sstep(0.3, 0.7, n1), (0.85, 0.75, 0.78), (0.97, 0.92, 0.94)))
    col = nb.mixc(metal, col, (0.95, 0.75, 0.35))
    height = nb.add(nb.mul(grain, 0.3), nb.add(nb.mul(wr, 0.4), nb.mul(cross, 0.3)))
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.3, 0.5), 0.25, metal)
    return dict(color=col, rough=rough, height=height, bump=0.003, metal=nb.mul(metal, 0.8))


def rec_syringe(nb, P, p):
    glass, fluid, steel = nb.mask_rgb()
    n1 = nb.nfac(P, 6.0, 3)
    x, y, z = nb.sep(P)
    marks = nb.mul(nb.sstep(0.82, 0.92, nb.wave(P, 18.0, 'BANDS', 'X', 'SIN')), nb.sstep(0.0, -0.03, y))
    marks = nb.mul(marks, nb.sstep(0.0, 0.04, z))
    col = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 1.0), (0.85, 0.55, 0.72), (0.98, 0.8, 0.9))
    gcol = nb.mixc(marks, (0.85, 0.93, 1.0), (0.3, 0.12, 0.35))
    col = nb.mixc(glass, col, gcol)
    fcol = nb.mixc(nb.mrange(n1, 0.3, 0.7, 0.0, 1.0), (0.95, 0.15, 0.5), (1.0, 0.45, 0.75))
    col = nb.mixc(fluid, col, fcol)
    col = nb.mixc(steel, col, (0.85, 0.86, 0.9))
    alpha = nb.lerp(1.0, nb.add(0.22, nb.mul(marks, 0.7)), glass)
    em = nb.mixc(fluid, (0, 0, 0), (0.5, 0.05, 0.25))
    rough = nb.lerp(nb.lerp(0.3, 0.04, glass), 0.2, steel)
    rough = nb.lerp(rough, 0.1, fluid)
    height = nb.mul(n1, 0.2)
    return dict(color=col, rough=rough, height=height, bump=0.002, alpha=alpha, metal=steel, emit=em)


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
                   res=HERO, ao_albedo=0.35).bake()
    finalize(g1, coat=0.35, coat_rough=0.1)
    g2 = BakeGroup('nurse_syringe', [Part(syr, rec_syringe, ao_dist=0.05, ao_local=True)], res=SMALL, ao_albedo=0.2,
                   alpha=True, emit=True).bake()
    finalize_multi(g2, [('', dict(coat=0.3)), ('_glass', dict(alpha_mode='BLEND', coat=0.0))])
    set_origin(body, (0, 0, 0))
    set_origin(cap, cap_base)
    set_origin(syr, syr_pos)
    set_origin(bag, bag_m @ Vector((0, 0, 0.34)))
    return [body, cap, syr, bag]


# ---- 14. Gingivore, the Plaque Titan ----------------------------------------------------------

def rec_plaque(nb, P, p):
    sc = p.get('scale', 4.0)
    Ps = nb.vscale(P, 1.0 / sc)
    Pw = nb.warp(Ps, 0.2, 1.5)
    n1 = nb.nfac(Pw, 2.0, 5, 0.6)
    hue = nb.nfac(nb.vadd(Ps, (4, 2, 9)), 1.0, 3, 0.5)
    colony = nb.inv(nb.sstep(0.0, 0.55, nb.voronoi(Pw, 9.0, 'SMOOTH_F1', smooth=0.5).outputs['Distance']))
    pv = nb.voronoi(nb.warp(Ps, 0.05, 5.0), 7.0, 'F1').outputs['Distance']
    pore = nb.mul(nb.inv(nb.sstep(0.05, 0.11, pv)), nb.sstep(0.4, 0.55, nb.nfac(nb.vadd(Ps, (1, 1, 1)), 2.0, 2)))
    prim = nb.mul(nb.mul(nb.sstep(0.09, 0.12, pv), nb.inv(nb.sstep(0.12, 0.17, pv))),
                  nb.sstep(0.4, 0.55, nb.nfac(nb.vadd(Ps, (1, 1, 1)), 2.0, 2)))
    streak = nb.sstep(0.55, 0.8, nb.wave(nb.warp(Ps, 0.3, 2.0), 3.0, 'BANDS', 'Z', 'SIN', distortion=5.0, detail=3))
    base = nb.mixc(nb.sstep(0.35, 0.65, hue), (0.34, 0.4, 0.05), (0.28, 0.17, 0.04))
    col = nb.mixc(nb.mrange(n1, 0.3, 0.75, 0.0, 0.5), base, (0.62, 0.62, 0.15))
    col = nb.mixc(nb.mul(colony, 0.3), col, (0.72, 0.7, 0.25))
    col = nb.mixc(nb.mul(streak, 0.3), col, (0.55, 0.65, 0.12))
    col = nb.mixc(nb.mul(prim, 0.7), col, (0.8, 0.72, 0.3))
    col = nb.mixc(pore, col, (0.05, 0.03, 0.01))
    if 'mouth_c' in p:
        q = nb.vsub(P, p['mouth_c'])
        qx, qy, qz = nb.sep(q)
        mm = nb.inv(nb.sstep(0.7, 1.0, nb.vlen(nb.comb(nb.div(qx, 2.3), nb.div(qy, 1.5), nb.div(qz, 0.75)))))
        col = nb.mixc(mm, col, nb.mixc(nb.sstep(0.3, 0.7, n1), (0.06, 0.008, 0.01), (0.2, 0.02, 0.03)))
    height = nb.add(nb.mul(colony, 0.45), nb.add(nb.mul(n1, 0.35), nb.mul(pore, -0.7)))
    height = nb.add(height, nb.mul(prim, 0.25))
    rough = nb.mrange(n1, 0.3, 0.7, 0.18, 0.45)
    rough = nb.lerp(rough, 0.06, streak)
    return dict(color=col, rough=rough, height=height, bump=0.03 * sc / 4.0)


def rec_tartar(nb, P, p):
    sc = p.get('scale', 2.0)
    Ps = nb.vscale(P, 1.0 / sc)
    Pw = nb.warp(Ps, 0.15, 2.0)
    n1 = nb.nfac(Pw, 3.0, 6, 0.65)
    crust = nb.inv(nb.sstep(0.0, 0.5, nb.voronoi(Pw, 14.0, 'SMOOTH_F1', smooth=0.3).outputs['Distance']))
    cr = nb.voronoi(nb.warp(Ps, 0.2, 3.0), 4.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    crack = nb.inv(nb.sstep(0.0, 0.03, cr))
    pits = nb.inv(nb.sstep(0.03, 0.1, nb.voronoi(Ps, 30.0, 'F1').outputs['Distance']))
    stain = nb.nfac(nb.vadd(Ps, (7, 1, 3)), 1.2, 3)
    strata = nb.sstep(0.5, 0.9, nb.wave(nb.warp(Ps, 0.1, 3.0), 9.0, 'RINGS', 'X', 'SIN', distortion=3.0, detail=2,
                                         rings_dir='SPHERICAL'))
    col = nb.ramp(n1, [(0.25, (0.32, 0.21, 0.05)), (0.5, (0.6, 0.45, 0.17)), (0.75, (0.8, 0.67, 0.36))])
    col = nb.mixc(nb.mul(nb.sstep(0.5, 0.75, stain), 0.65), col, (0.34, 0.2, 0.05))
    col = nb.mixc(nb.mul(strata, 0.22), col, (0.92, 0.85, 0.62))
    col = nb.mixc(nb.mul(crust, 0.2), col, (0.88, 0.76, 0.46))
    col = nb.mixc(nb.mul(nb.add(crack, pits), 0.8), col, (0.16, 0.1, 0.03))
    height = nb.add(nb.mul(crust, 0.5), nb.add(nb.mul(n1, 0.4), nb.mul(nb.add(crack, pits), -0.6)))
    height = nb.add(height, nb.mul(strata, 0.2))
    rough = nb.mrange(n1, 0.3, 0.7, 0.55, 0.85)
    return dict(color=col, rough=rough, height=height, bump=0.02 * sc / 2.0)


def rec_gum(nb, P, p):
    tooth, _, _ = nb.mask_rgb()
    Pw = nb.warp(P, 0.1, 2.0)
    n1 = nb.nfac(Pw, 3.0, 4, 0.6)
    vein = nb.sstep(0.92, 0.98, nb.inv(nb.mul(nb.absf(nb.sub(nb.nfac(nb.warp(P, 0.2, 2), 2.0, 2), 0.5)), 2.0)))
    col = nb.ramp(n1, [(0.3, (0.35, 0.03, 0.06)), (0.6, (0.6, 0.1, 0.14)), (0.8, (0.85, 0.35, 0.4))])
    col = nb.mixc(nb.mul(vein, 0.6), col, (0.25, 0.0, 0.05))
    # teeth: yellowed enamel, brown plaque at the root, cavities
    q = p.get('root_z', None)
    tn = nb.nfac(nb.warp(P, 0.05, 6.0), 6.0, 4)
    cav = nb.mul(nb.inv(nb.sstep(0.03, 0.08, nb.voronoi(P, 8.0, 'F1').outputs['Distance'])), nb.sstep(0.55, 0.65, tn))
    tcol = nb.ramp(tn, [(0.3, (0.55, 0.42, 0.15)), (0.6, (0.85, 0.78, 0.5)), (0.8, (0.95, 0.92, 0.78))])
    tcol = nb.mixc(cav, tcol, (0.08, 0.05, 0.02))
    col = nb.mixc(tooth, col, tcol)
    height = nb.add(nb.mul(n1, 0.5), nb.mul(vein, 0.3))
    height = nb.lerp(height, nb.add(nb.mul(tn, 0.3), nb.mul(cav, -0.6)), tooth)
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.1, 0.3), nb.mrange(tn, 0.3, 0.7, 0.2, 0.45), tooth)
    return dict(color=col, rough=rough, height=height, bump=0.02)


def rec_pili(nb, P, p):
    u, _, _ = nb.mask_rgb()
    n1 = nb.nfac(P, 1.5, 4, 0.6)
    seg = nb.sstep(0.6, 0.95, nb.sin(nb.mul(u, p.get('segs', 14) * math.pi * 2)))
    fib = nb.nfac(nb.vscale(P, 3.0), 3.0, 3)
    col = nb.ramp(n1, [(0.3, (0.22, 0.2, 0.04)), (0.6, (0.42, 0.42, 0.08)), (0.8, (0.6, 0.6, 0.18))])
    col = nb.mixc(nb.mul(seg, 0.5), col, (0.75, 0.72, 0.35))
    height = nb.add(nb.mul(seg, 0.5), nb.mul(fib, 0.4))
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.1, 0.3), 0.4, seg)
    return dict(color=col, rough=rough, height=height, bump=0.03)


def rec_core(nb, P, p):
    q = nb.vsub(P, p.get('c', (0, 0, 0)))
    Pw = nb.warp(q, 0.3, 2.0)
    vor = nb.voronoi(Pw, 3.5, 'DISTANCE_TO_EDGE').outputs['Distance']
    vein = nb.inv(nb.sstep(0.0, 0.06, vor))
    n1 = nb.nfac(Pw, 3.0, 5, 0.6)
    col = nb.ramp(n1, [(0.3, (0.9, 0.25, 0.02)), (0.6, (1.0, 0.55, 0.08)), (0.8, (1.0, 0.85, 0.4))])
    col = nb.mixc(nb.mul(vein, 0.75), col, (0.3, 0.04, 0.0))
    em = nb.mixc(nb.mrange(n1, 0.3, 0.8, 0.0, 1.0), (0.9, 0.25, 0.02), (1.0, 0.7, 0.25))
    em = nb.mixc(nb.mul(vein, 0.85), em, (0.15, 0.02, 0.0))
    height = nb.add(nb.mul(vein, -0.6), nb.mul(n1, 0.3))
    return dict(color=col, rough=0.15, height=height, bump=0.02, emit=em)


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
                   res=HERO, ao_albedo=0.45).bake()
    finalize(g1, coat=0.6, coat_rough=0.08)
    g2 = BakeGroup('boss_armor', [Part(pl, rec_tartar, dict(scale=2.0), ao_dist=0.5) for pl, _ in plates],
                   res=HERO, ao_albedo=0.35).bake()
    finalize(g2)
    g4 = BakeGroup('boss_core', [Part(core, rec_core, dict(c=tuple(core_c)), ao_local=True, ao_dist=0.2)],
                   res=SMALL, ao_albedo=0.1, emit=True).bake()
    finalize(g4, emissive_strength=2.4, coat=1.0, coat_rough=0.03)
    g3 = BakeGroup('boss_limbs', [Part(jaw_upper, rec_gum, ao_dist=0.4), Part(jaw_lower, rec_gum, ao_dist=0.4)] +
                   [Part(te, rec_pili, dict(segs=13), ao_dist=0.5) for te, _ in tents],
                   res=HERO, ao_albedo=0.4).bake()
    finalize(g3, coat=0.5, coat_rough=0.08)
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
    slime, rod, polyp = nb.mask_rgb()
    head, _, _ = nb.mask_rgb('mask2')
    Pw = nb.warp(P, 0.1, 2.0)
    n1 = nb.nfac(Pw, 2.5, 4, 0.6)
    bub = nb.inv(nb.sstep(0.05, 0.15, nb.voronoi(P, 14.0, 'F1').outputs['Distance']))
    streak = nb.sstep(0.6, 0.85, nb.wave(nb.warp(P, 0.2, 3.0), 4.0, 'BANDS', 'Z', 'SIN', distortion=4.0))
    core = nb.ramp(n1, [(0.3, (0.03, 0.08, 0.02)), (0.6, (0.1, 0.22, 0.04)), (0.8, (0.25, 0.35, 0.06))])
    scol = nb.ramp(n1, [(0.3, (0.12, 0.45, 0.08)), (0.7, (0.4, 0.85, 0.2))])
    scol = nb.mixc(nb.mul(bub, 0.5), scol, (0.75, 1.0, 0.6))
    scol = nb.mixc(nb.mul(streak, 0.25), scol, (0.6, 0.9, 0.3))
    rcol = nb.mixc(nb.sstep(0.3, 0.7, n1), (0.45, 0.5, 0.12), (0.7, 0.75, 0.25))
    pcol = nb.mixc(nb.sstep(0.3, 0.7, n1), (0.6, 0.7, 0.35), (0.85, 0.9, 0.55))
    spots = nb.inv(nb.sstep(0.1, 0.25, nb.voronoi(P, 30.0, 'F1').outputs['Distance']))
    hcol = nb.mixc(spots, (0.55, 0.1, 0.45), (0.95, 0.75, 0.3))
    col = nb.mixc(slime, core, scol)
    col = nb.mixc(rod, col, rcol)
    col = nb.mixc(polyp, col, pcol)
    col = nb.mixc(head, col, hcol)
    alpha = nb.lerp(1.0, nb.add(0.42, nb.mul(bub, 0.3)), slime)
    em = nb.mixc(nb.mul(head, spots), (0, 0, 0), (0.6, 0.4, 0.1))
    height = nb.add(nb.mul(n1, 0.4), nb.mul(bub, 0.4))
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.2, 0.45), 0.04, slime)
    return dict(color=col, rough=rough, height=height, bump=0.008, alpha=alpha, emit=em)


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
    grp = BakeGroup('biofilm', [Part(bio, rec_biofilm, ao_dist=0.2)], res=HERO, ao_albedo=0.3, alpha=True,
                    emit=True).bake()
    finalize_multi(grp, [('', dict(coat=0.4)), ('_slime', dict(alpha_mode='BLEND', coat=0.8, coat_rough=0.03))])
    co = get_co(bio)
    co[:, 2] -= co[:, 2].min()
    set_co(bio, co)
    return [bio]


# ---- 18. membrane barrier --------------------------------------------------------------------

def rec_barrier(nb, P, p):
    sheet, _, _ = nb.mask_rgb()
    Pw = nb.warp(P, 0.08, 2.0)
    n1 = nb.nfac(Pw, 2.0, 4, 0.6)
    e1 = nb.voronoi(nb.warp(P, 0.18, 1.2), 1.4, 'DISTANCE_TO_EDGE').outputs['Distance']
    vein = nb.inv(nb.sstep(0.0, 0.035, e1))
    e2 = nb.voronoi(nb.warp(nb.vadd(P, (3, 3, 3)), 0.12, 2.5), 3.5, 'DISTANCE_TO_EDGE').outputs['Distance']
    vein2 = nb.mul(nb.inv(nb.sstep(0.0, 0.03, e2)), nb.mul(nb.sstep(0.45, 0.6, nb.nfac(P, 1.5, 2)), 0.65))
    vv = nb.math('MAXIMUM', vein, vein2)
    cells = nb.voronoi(Pw, 9.0, 'DISTANCE_TO_EDGE').outputs['Distance']
    cl = nb.mul(nb.inv(nb.sstep(0.0, 0.04, cells)), 0.5)
    col = nb.ramp(n1, [(0.3, (0.5, 0.3, 0.5)), (0.7, (0.8, 0.62, 0.8))])
    col = nb.mixc(nb.mul(cl, 0.5), col, (0.95, 0.82, 0.95))
    col = nb.mixc(vv, col, (0.42, 0.02, 0.14))
    rim = nb.inv(sheet)
    col = nb.mixc(rim, col, nb.mixc(nb.sstep(0.3, 0.7, n1), (0.5, 0.25, 0.45), (0.8, 0.6, 0.78)))
    alpha = nb.lerp(1.0, nb.add(0.26, nb.add(nb.mul(vv, 0.62), nb.mul(cl, 0.18))), sheet)
    em = nb.mixc(nb.mul(vv, sheet), (0, 0, 0), (0.22, 0.02, 0.08))
    height = nb.add(nb.mul(vv, 0.6), nb.add(nb.mul(cl, 0.3), nb.mul(n1, 0.3)))
    rough = nb.lerp(nb.mrange(n1, 0.3, 0.7, 0.15, 0.35), 0.06, sheet)
    return dict(color=col, rough=rough, height=height, bump=0.008, alpha=alpha, emit=em)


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
    grp = BakeGroup('membrane_barrier', [Part(bar, rec_barrier, ao_dist=0.1)], res=HERO, ao_albedo=0.2, alpha=True,
                    emit=True).bake()
    finalize_multi(grp, [('', dict(coat=0.3)), ('_sheet', dict(alpha_mode='BLEND', double_sided=True, emissive_strength=1.0))])
    return [bar]


# ===========================================================================
# MAIN (asset registry, previews, CLI)
# ===========================================================================

# name -> (builder, expected object names)
ASSETS = {}


def register(name, fn, objects):
    ASSETS[name] = (fn, objects)


def _registry():
    register('wbc_body', build_wbc_body, ['body', 'nucleus'])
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
    for k, v in EXTRA_ASSETS:
        register(k, *v)


EXTRA_ASSETS = []

# preview tweaks: separate hidden / overlapping parts so every piece is visible
PREVIEW_LAYOUT = {
    'wbc_body': {'nucleus': (1.75, 0.0, 0.0)},
    'staph': {'coccus': (1.3, 0.0, 0.0)},
}
PREVIEW_VIEW = {}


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
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.render.resolution_x = 512
    sc.render.resolution_y = 512
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    try:
        sc.view_settings.view_transform = 'Khronos PBR Neutral'
    except Exception:
        sc.view_settings.view_transform = 'AgX'
    w = sc.world or bpy.data.worlds.new('W')
    sc.world = w
    nt = w.node_tree
    nt.nodes.clear()
    nb = NB(nt)
    bg = nb.node('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = 1.0
    tc = nb.node('ShaderNodeTexCoord')
    sep = nb.sep(tc.outputs['Window'])
    grad = nb.ramp(sep[1], [(0.0, (0.012, 0.006, 0.01)), (1.0, (0.06, 0.03, 0.045))])
    lp = nb.node('ShaderNodeLightPath')
    # camera sees gradient; lighting gets a soft neutral ambient
    mix = nb.mixc(lp.outputs['Is Camera Ray'], (0.09, 0.085, 0.095), grad)
    nb.link(mix, bg.inputs['Color'])
    out = nb.node('ShaderNodeOutputWorld')
    nb.link(bg.outputs[0], out.inputs['Surface'])

    d = Vector(view.get('dir', (0.55, -1.0, 0.42))).normalized()
    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = 50
    cam = link(bpy.data.objects.new('cam', cam_data))
    fov = 2 * math.atan(18.0 / cam_data.lens)
    dist = radius / math.sin(fov / 2) * view.get('zoom', 1.08)
    cam.location = center + d * dist
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_end = dist * 10
    sc.camera = cam

    def area(name, pos, energy, size, color):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = link(bpy.data.objects.new(name, ld))
        lo.location = center + Vector(pos) * radius
        lo.rotation_euler = (center - lo.location).to_track_quat('-Z', 'Y').to_euler()
        return lo
    e = radius * radius
    k = view.get('light', 1.0)
    area('key', (-2.2, -3.0, 2.6), 420 * e * k, radius * 2.0, (1.0, 0.95, 0.9))
    area('fill', (3.2, -2.0, 0.2), 150 * e * k, radius * 3.0, (0.85, 0.9, 1.0))
    area('rim', (1.0, 3.2, 2.2), 800 * e * k, radius * 1.5, (1.0, 0.85, 0.9))


def render_preview(name):
    reset_scene()
    path = os.path.join(OUT_DIR, name + '.glb')
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    names = sorted(o.name for o in bpy.context.scene.objects)
    lay = PREVIEW_LAYOUT.get(name, {})
    for o in bpy.context.scene.objects:
        if o.name in lay and o.parent is None:
            o.location = o.location + Vector(lay[o.name])
    bpy.context.view_layer.update()
    pts = []
    for o in objs:
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (mn + mx) / 2
    radius = max((p - center).length for p in pts)
    setup_preview_scene(center, radius, PREVIEW_VIEW.get(name, {}))
    os.makedirs(PREV_DIR, exist_ok=True)
    out = os.path.join(PREV_DIR, name + '.png')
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
    total = sum(os.path.getsize(os.path.join(OUT_DIR, f)) for f in os.listdir(OUT_DIR) if f.endswith('.glb'))
    for s in summary:
        log('%-20s %8.1f KB  tris=%6d  %s' % (s['name'], s['size'] / 1024, sum(s['tris'].values()), s['tris']))
    log('models folder total: %.2f MB' % (total / 1024 / 1024))
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
