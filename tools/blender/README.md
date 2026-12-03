# PHAGOO Blender asset pipeline

`build_assets.py` builds every 3D model for the game procedurally with headless
Blender (bpy 5.x), bakes the procedural shader detail into textures with
Cycles (CPU) and exports one `.glb` per asset into `public/models/`.
Nothing is hand-modelled; re-running the script reproduces the files exactly
(fixed random seeds). The look is **hand-painted gouache / storybook**: flat
colour blocks, visible brush strokes, painted light and shadow, matte
materials - not photoreal noise.

## Requirements

* Either the `bpy` Python module (`pip install bpy` - needs the matching Python,
  e.g. 3.13 for bpy 5.x) plus `numpy` and `pillow`, or a Blender 4.2+/5.x
  binary (its bundled Python already has numpy; pillow is needed for the
  image compression step: `blender -b --python-expr "import ensurepip"` then
  pip-install pillow into Blender's Python).
* CPU only. No GPU, EEVEE or display needed.

## Run

```bash
# all 26 assets (build + bake + export + preview render)
python tools/blender/build_assets.py

# just some
python tools/blender/build_assets.py rbc crab boss_plaque

# options
python tools/blender/build_assets.py --list            # asset names + object names
python tools/blender/build_assets.py --no-preview rbc  # skip the preview render
python tools/blender/build_assets.py --preview-only rbc  # re-render preview of existing glb

# with a Blender binary instead of the bpy module
blender -b -P tools/blender/build_assets.py -- rbc crab
```

`PHAGOO_THREADS=2` limits Cycles threads (useful to run two builds side by
side). A full build + previews takes roughly 10 min on 4 cores; the hero
assets (boss_plaque, cancer, muscle, crab) are the slow ones.

Outputs:

* `public/models/<asset>.glb` - the game asset.
* `tools/blender/previews/<asset>.png` - 512px Cycles render of the
  re-imported glb with warm ambient, top-left key, reddish rim and Freestyle
  ink outlines (sanity check; also logs object names and triangle counts, and
  an `ERROR` line if an expected object is missing). Some assets get extra
  renders with the parts pulled apart (`wbc_body_parts.png`,
  `clinic_room_props.png`).

## How an asset is made

1. **Geometry** - primitives / lathes / swept tubes / rounded boxes, often
   fused with `union_remesh` (voxel remesh + smooth + decimate to the
   triangle budget). Cute, chunky proportions.
2. **Masks** - per-vertex colour attributes `mask` / `mask2` tag regions
   (blebs, pustules, teeth, glass ...) for the material recipe.
3. **Recipe** - a node-group "recipe" (`rec_*`) designs the *flat local
   colour* from object-space position + masks (colour blocks, washes of a
   second hue, a few painted motifs), then hands it to the painter:
   * `brush()` - brush-stroke fields: iso-bands of anisotropic noise along two
     stroke directions (each band = one stroke with its own random value),
     fine bristle streaks, a soft low-frequency wash field.
   * `paint()` / `finish()` - lays the colour down like a painter: 3-4 soft
     value bands toward the fixed top-left key light (`LIGHT`, the game's key
     light), cool violet shadow side, deeper core shadow + warm bounce, warm
     light side, small brushed glints on glossy bits, per-stroke value/hue
     jitter. Painted occlusion comes from the AO bake.
   * `C('#hex')` converts sRGB palette colours to linear shader values.
4. **Bake** (`BakeGroup`) - UVs (direct UVs for swept tubes, smart-project for
   the rest, packed into one atlas per group), then Cycles bakes the painted
   colour (float), AO, an AO weight, and emission / alpha where used. numpy
   composes: AO blurred and multiplied in as a painted violet crevice tint,
   then a small Kuwahara filter (paint-dab smoothing). Textures are JPEG
   (4:4:4), PNG with alpha only for glass / slime / membranes.
5. **Material** (`final_material`) - glTF Principled BSDF with **base colour
   (+ emissive / alpha) only**: constant high roughness, metallic 0, **no
   normal map, no ORM texture**. Glass/slime/sheets use alpha BLEND.
6. **Export** - glTF binary, +Y up, transforms applied (identity rotation and
   scale), object origins = requested pivots, no Draco/meshopt.

Texture sizes: 1024 px for big hero bodies (wbc body, crab, cancer, muscle,
nurse, boss), 768 px for the big clinic props (cabinet, corkboard, wall,
chart), 512 px for most assets, 64-256 px for small props / glass.
`public/models` totals ~9 MB (budget 12 MB; `clinic_room.glb` ~1.1 MB, budget
1.5 MB).

## Conventions

* Blender space while modelling: Z up, characters face **-Y**. The exporter
  converts this to glTF **+Y up, facing +Z** (toward the game camera).
* `_L` parts sit on Blender **+X** (= glTF +X), `_R` on -X.
* Faces are not modelled: the front-centre ~70 deg cone of every character body
  is kept smooth (geometry and paint calmed) for a face decal.
* Every asset is one `.glb`; the named meshes listed in `--list` are separate
  root nodes (except `pincer_L` / `pincer_R`, which are children of
  `claw_L` / `claw_R` so they follow the claw; their local position is the
  hinge).
* A few meshes carry more than one material (three.js loads them as a `Group`
  with one child mesh per material): `biofilm` (slime + rods/polyps),
  `syringe` (glass + fluid/steel), `barrier` (translucent sheet),
  clinic `cabinet` (`M_cabinet_glass` doors), `lightbox`
  (`M_lightbox_glow` = emissive white face).
* `wbc_body`: `body` (ruffled membrane, alpha BLEND 0.5), `nucleus`
  (3-lobed C-shaped, purple-magenta), `granules` (30 small violet / pink /
  yellow-green spheres); the front +Z face area is kept free of both.
* `magnifying_glass`: `frame` (brass ring + neck), `handle` (wood, toward
  glTF -Y), `lens` (bulged glass disc, alpha BLEND, faces glTF +Z); all
  origins at the lens centre.
* `clinic_room`: ten independent props, each a root node with its own origin:
  `exam_table`, `cabinet`, `stool` (origin on the floor, centred);
  `lightbox`, `corkboard`, `chart`, `wall_panel` (origin at the centre, face
  glTF +Z); `petri_dish` (origin at the base centre, opening toward +Z);
  `lamp` (origin at the centre of the shade rim); `floor_tile` (6 x 6 slab, origin at the
  top-surface centre). `floor_tile` (4 x 4 checker) and `wall_panel`
  (stripes / beadboard) are periodic across their width so copies tile.

## Adding / changing an asset

Write a `build_<name>()` function that returns the list of finished objects,
then `register()` it in `_registry()` with the exact object names it must
export. Helpers worth reusing: `union_remesh`, `sweep`, `lathe_obj`,
`ruffle_paths` / `ruffle_mesh`, `bumps_on`, `surface_walk`, `rbox`, `cyl`,
`BakeGroup`, `finalize`, `finalize_multi`, `bake_sets` (several atlases /
materials joined into one object). For a new material write a `rec_*` that
designs flat colour and ends with `finish()`; `rec_paint` covers simple
props (`c` colour, `c2`/`c3` light/dark washes, `edge`, `stripe`, `glint`,
`emit`, `alpha`). Always look at the preview: if it reads as noise or
plastic, simplify the colour design rather than adding detail.
