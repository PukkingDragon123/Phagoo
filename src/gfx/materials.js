import * as THREE from 'three';
import { GLSL_NOISE } from '../core/math.js';
import { tissueTextures, membraneTextures, biomeTextures } from './textures.js';

export const shared = { time: { value: 0 }, beat: { value: 0 } }; // global time + heartbeat pulse 0..1
// pixel-art texel look: nearest magnification, nearest mips (no shimmer)
export function crisp(t) { if (t && !t.userData?.crisp) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapNearestFilter; t.userData = { ...(t.userData || {}), crisp: true }; t.needsUpdate = true; } return t; }

// Triplanar wet tissue for level geometry. Vertex color = AO * tint.
export function tissueMaterial(theme) {
  const T = theme.tex ? biomeTextures(theme.tex) : tissueTextures(); // chapter III biomes swap in their own histology
  Object.values(T).forEach(crisp);
  const m = new THREE.MeshPhysicalMaterial({
    flatShading: true, vertexColors: true, roughness: 0.7, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.6,
    sheen: 0.6, sheenColor: new THREE.Color(theme.sheen ?? 0xff8a8a), sheenRoughness: 0.5, envMapIntensity: 0.45,
  });
  const u = {
    tAlb: { value: T.map }, tNrm: { value: T.normalMap }, tRgh: { value: T.roughnessMap }, tMask: { value: T.mask },
    uScale: { value: theme.texScale ?? 0.16 }, uTint: { value: new THREE.Color(theme.tint ?? 0xffffff) },
    uVein: { value: new THREE.Color(theme.vein ?? 0xff2040) }, uVeinGlow: { value: theme.veinGlow ?? 0.35 },
    uTime: shared.time, uBeat: shared.beat, uHaze: { value: new THREE.Color(theme.haze ?? 0x4a0c14) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix*vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; varying vec3 vWN; uniform sampler2D tAlb, tNrm, tRgh, tMask; uniform float uScale, uVeinGlow, uTime, uBeat; uniform vec3 uTint, uVein, uHaze;
      vec3 fN(){ return normalize(cross(dFdx(vWP), dFdy(vWP))); }
      vec3 triW(){ vec3 w = pow(abs(fN()), vec3(4.0)); return w/(w.x+w.y+w.z); }
      vec4 tri(sampler2D t){ vec3 w = triW(); vec3 p = vWP*uScale; return texture2D(t,p.zy)*w.x + texture2D(t,p.xz)*w.y + texture2D(t,p.xy)*w.z; }`)
      .replace('#include <map_fragment>', `vec4 tA = tri(tAlb); diffuseColor.rgb *= mix(vec3(1.0), tA.rgb * 1.25, 0.8) * uTint;
        float fz = smoothstep(1.4, 4.2, vWP.z); diffuseColor.rgb *= mix(1.0, 0.22, fz);
        float haze = smoothstep(-0.6, -5.0, vWP.z); float side = (1.0 - abs(fN().z)) * (1.0 - smoothstep(0.5, 2.0, abs(vWP.z)));
        diffuseColor.rgb *= (1.0 + side * 0.9) * (1.0 - haze * 0.9);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness * (0.6 + tri(tRgh).g), 0.85, haze);')
      .replace('#include <normal_fragment_maps>', `{
        vec3 w = triW(); vec3 p = vWP*uScale; vec3 n = fN();
        vec3 tx = texture2D(tNrm,p.zy).xyz*2.0-1.0, ty = texture2D(tNrm,p.xz).xyz*2.0-1.0, tz = texture2D(tNrm,p.xy).xyz*2.0-1.0;
        tx.xy *= 0.3; ty.xy *= 0.3; tz.xy *= 0.3; tx = vec3(tx.xy + n.zy, abs(tx.z)*n.x); ty = vec3(ty.xy + n.xz, abs(ty.z)*n.y); tz = vec3(tz.xy + n.xy, abs(tz.z)*n.z);
        vec3 wn = normalize(tx.zyx*w.x + ty.xzy*w.y + tz.xyz*w.z);
        normal = normalize((viewMatrix*vec4(wn,0.0)).xyz); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat *= (1.0 - haze);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + PAINT_GLSL)
      .replace('#include <emissivemap_fragment>', `vec4 tM = tri(tMask); float pulse = 0.55 + uBeat*0.9;
        totalEmissiveRadiance += uVein * (tM.r*uVeinGlow*pulse + tM.g*uVeinGlow*0.35) * (1.0 - fz) * (1.0 - haze*0.5) + uHaze * haze * (0.75 + 0.25*tA.r);`);
  };
  return m;
}

// Soft translucent wet membrane for cell characters. Wobble, hit flash, tint, fresnel alpha.
// Painted light: soft 3-tone ramp on direct diffuse, muted specular (gouache instead of glossy plastic)
export const PAINT_GLSL = `
  { float dl = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)); float q = floor(clamp(dl, 0.0, 1.5) * 2.5 + 0.55) / 2.5;
    reflectedLight.directDiffuse *= mix(1.0, q / max(dl, 1e-4), 0.9);
    reflectedLight.directSpecular *= 0.12; reflectedLight.indirectSpecular *= 0.2; reflectedLight.indirectDiffuse *= 1.18; }`;
export function cellMaterial({ color = 0xf6f2ff, sheen = 0xc9b8ff, map, normalMap, opacity = 0.93, core = 0.55, wobble = 0.035, emissive = 0x000000, rough = 0.32, transmissive = false } = {}) {
  const M = membraneTextures();
  const m = new THREE.MeshPhysicalMaterial({
    flatShading: true, color, map: crisp(map ?? M.map),
    roughness: Math.max(rough, 0.62), metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.8,
    transparent: opacity < 1, opacity: 1, emissive, envMapIntensity: 0.4, depthWrite: true,
  });
  const u = {
    uTime: { value: Math.random() * 10 }, uWob: { value: wobble }, uFlash: { value: 0 }, uTintC: { value: new THREE.Color(0xffffff) },
    uTintA: { value: 0 }, uCore: { value: core }, uOpacity: { value: opacity }, uGlow: { value: 0 }, uGlowC: { value: new THREE.Color(0xffffff) }, uInkRim: { value: 0 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWob;\n' + GLSL_NOISE)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float wn = snoise(position*1.6 + vec3(uTime*0.9, uTime*0.7, 0.0)) + 0.5*snoise(position*3.4 - uTime*1.3);
        transformed += normalize(position + 1e-5) * wn * uWob; // radial (not per-face normal) so faceted meshes never crack`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash, uTintA, uCore, uOpacity, uGlow, uInkRim; uniform vec3 uTintC, uGlowC;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*uTintC*1.4, uTintA);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + PAINT_GLSL)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
        gl_FragColor.rgb += uFlash * vec3(1.0, 0.96, 0.92) + uGlowC * uGlow * (0.4 + fr);
        gl_FragColor.a = uOpacity * mix(uCore, 1.0, smoothstep(0.0, 0.85, fr*fr*1.6));
        float rimI = smoothstep(0.58, 0.8, fr) * uInkRim; gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.165, 0.08, 0.14), rimI); gl_FragColor.a = max(gl_FragColor.a, rimI);`);
  };
  m.customProgramCacheKey = () => 'cellmat';
  return m;
}

// Simple glossy organic material (for enemies/props) with flash + tint support (no transparency)
export function fleshMaterial(opts = {}) {
  const m = cellMaterial({ opacity: 1, core: 1, wobble: opts.wobble ?? 0.02, ...opts });
  m.transparent = false; return m;
}

// Wrap GLB materials: keep baked maps, add flash/tint/wobble uniforms.
export function upgradeMaterial(src, opts = {}) {
  const m = (opts.cell ? cellMaterial : fleshMaterial)({
    color: opts.color ?? 0xffffff, map: src.map ?? null, normalMap: src.normalMap ?? null, rough: opts.rough ?? 0.4,
    emissive: opts.emissive ?? 0x000000, wobble: opts.wobble ?? 0.0, opacity: opts.opacity ?? 1, core: opts.core ?? 1, sheen: opts.sheen ?? 0xffc0c0,
  });
  if (!src.map && src.color) m.color.copy(src.color);
  if (src.roughnessMap) m.roughnessMap = src.roughnessMap;
  if (src.emissiveMap) { m.emissiveMap = src.emissiveMap; m.emissive.set(opts.emissive ?? 0xffffff); m.emissiveIntensity = opts.emissiveIntensity ?? 2; }
  if (src.vertexColors) m.vertexColors = true;
  return m;
}

// Toon gear material (soldier kit, guns, gloves): flat-shaded, 3-step diffuse ramp, hard specular glints, hit flash.
// userData.uvs = box-projected UV units per world unit (see kit.js), userData.u.uFlash = flash 0..1.
export const GEAR_GLSL = `
  { float dl = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)); float q = floor(clamp(dl, 0.0, 1.6) * 3.0 + 0.45) / 3.0;
    reflectedLight.directDiffuse *= mix(1.0, q / max(dl, 1e-4), 0.88);
    float sl = dot(reflectedLight.directSpecular, vec3(0.333)); reflectedLight.directSpecular *= step(0.16, sl) * 0.85;
    reflectedLight.indirectSpecular *= 0.5; reflectedLight.indirectDiffuse *= 1.2; }`;
export function toonMat({ color = 0xffffff, map = null, emissive = 0x000000, ei = 1, rough = 0.72, metal = 0, uvs = 1, side = THREE.FrontSide, env = 0.55 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, map, emissive, emissiveIntensity: ei, roughness: rough, metalness: metal, flatShading: true, side, envMapIntensity: env });
  // same uniform names as cellMaterial (flash / tint / glow) so gear can join an entity's `us` list; uTime is a harmless dummy
  const u = { uFlash: { value: 0 }, uTime: { value: 0 }, uTintC: { value: new THREE.Color(1, 1, 1) }, uTintA: { value: 0 }, uGlow: { value: 0 }, uGlowC: { value: new THREE.Color(1, 1, 1) }, uWob: { value: 0 } };
  m.userData.u = u; m.userData.uvs = uvs; m.userData.toon = true;
  m.onBeforeCompile = (s) => {
    for (const k of ['uFlash', 'uTintC', 'uTintA', 'uGlow', 'uGlowC']) s.uniforms[k] = u[k];
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash, uTintA, uGlow; uniform vec3 uTintC, uGlowC;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uTintC * 1.3, uTintA);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + GEAR_GLSL)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb += uGlowC * uGlow * 0.5; gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.97, 0.94), clamp(uFlash, 0.0, 1.0) * 0.85);');
  };
  m.customProgramCacheKey = () => 'toongear';
  return m;
}
// Unlit HDR glow (bio-ammo strips, lenses, LEDs) — exceeds the bloom threshold.
export function glowMat(color, k = 2.2) { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false }); m.userData.glow = true; m.userData.base = new THREE.Color(color); m.userData.k = k; return m; }
