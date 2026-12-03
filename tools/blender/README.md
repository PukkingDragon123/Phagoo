# PHAGOO Blender asset pipeline

`build_assets.py` builds every 3D model for the game procedurally with headless
Blender (bpy 5.x), bakes the procedural shader detail into textures with
Cycles (CPU) and exports one `.glb` per asset into `public/models/`.
Nothing is hand-modelled; re-running the script reproduces the files exactly
(fixed random seeds).

## Requirements

* Either the `bpy` Python module (`pip install bpy` - needs the matching Python,
  e.g. 3.13 for bpy 5.x) plus `numpy` and `pillow`, or a Blender 4.2+/5.x
  binary (its bundled Python already has numpy; pillow is needed for the
  image compression step: `blender -b --python-expr "import ensurepip"` then
  pip-install pillow into Blender's Python).
* CPU only. No GPU, EEVEE or display needed.

## Run

```bash
# all 24 assets (build + bake + export + preview render)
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
* `tools/blender/previews/<asset>.png` - 512px 3-point-lit Cycles render of
  the re-imported glb (sanity check; also logs object names and triangle
  counts, and an `ERROR` line if an expected object is missing).

## How an asset is made

1. **Geometry** - primitives / lathes / swept tubes, often fused with
   `union_remesh` (voxel remesh + smooth + decimate to the triangle budget).
2. **Masks** - per-vertex colour attributes `mask` / `mask2` tag regions
   (ruffles, pustules, teeth, glass ...) for the material recipe.
3. **Recipe** - a node-group "recipe" (`rec_*`) returns colour, roughness,
   height, metal, emission and alpha from object-space position + masks.
4. **Bake** (`BakeGroup`) - UVs (direct UVs for swept tubes, smart-project for
   the rest, packed into one atlas per asset), then Cycles bakes base colour,
   tangent-space normal (height gradient done by finite differences, because
   the Bump node bakes flat), roughness, metal, AO, emission and alpha.
   numpy composes them: AO multiplied into base colour, ORM packed as
   R=AO, G=roughness, B=metal. Textures are JPEG (PNG-8 palette when the
   asset needs alpha).
5. **Material** - a plain glTF-friendly Principled BSDF (base colour,
   ORM, normal map, emissive + `KHR_materials_emissive_strength`,
   clearcoat for wet gloss, sheen for the puff, alpha blend where needed).
6. **Export** - glTF binary, +Y up, transforms applied (identity rotation and
   scale), object origins = requested pivots, no Draco/meshopt.

Texture sizes: 512 px for hero / character assets, 256 px for small props.

## Conventions

* Blender space while modelling: Z up, characters face **-Y**. The exporter
  converts this to glTF **+Y up, facing +Z** (toward the game camera).
* `_L` parts sit on Blender **+X** (= glTF +X), `_R` on -X.
* Faces are not modelled: the front-centre ~70 deg cone of every character body
  is kept smooth (geometry and normal map calmed) for a face decal.
* Every asset is one `.glb`; the named meshes listed in `--list` are separate
  root nodes (except `pincer_L` / `pincer_R`, which are children of
  `claw_L` / `claw_R` so they follow the claw; their local position is the
  hinge).
* A few meshes carry more than one material (three.js loads them as a `Group`
  with one child mesh per material): `biofilm` (slime + rods/polyps),
  `syringe` (glass + fluid/steel), `barrier` (translucent sheet).

## Adding / changing an asset

Write a `build_<name>()` function that returns the list of finished objects,
then `register()` it in `_registry()` with the exact object names it must
export. Helpers worth reusing: `union_remesh`, `sweep`, `lathe_obj`,
`ruffle_paths` / `ruffle_mesh`, `bumps_on`, `surface_walk`, `BakeGroup`,
`finalize`, `finalize_multi`.
