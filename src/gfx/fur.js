// Shell-fur coat: one instanced draw, N shells pushed out along the normal. Noise-clumped fibres give a soft plush / cotton look.
// Shares the body's uniform block (time, wobble, flash, tint, glow, opacity) so the coat breathes and flashes with the cell.
import * as THREE from 'three';
import { GLSL_NOISE } from '../core/math.js';

export function makeFur(geo, bodyU, { shells = 14, length = 0.17, density = 15, color = 0xffffff, root = 0xcabcf2, sheen = 0xf0e6ff, opacity = 1, faceClear = true } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.9, metalness: 0, sheen: 1, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.3, transparent: true, depthWrite: false });
  const u = { uLen: { value: length }, uShells: { value: shells }, uDen: { value: density }, uRoot: { value: new THREE.Color(root) }, uWind: { value: new THREE.Vector3() }, uFurOp: { value: opacity }, uFace: { value: faceClear ? 1 : 0 } };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, bodyU);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWob, uLen, uShells; uniform vec3 uWind; varying float vH; varying vec3 vBase;\n' + GLSL_NOISE)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float wn = snoise(position*1.6 + vec3(uTime*0.9, uTime*0.7, 0.0)) + 0.5*snoise(position*3.4 - uTime*1.3);
        transformed += normal * wn * uWob;
        float h = (float(gl_InstanceID) + 1.0) / uShells; vH = h; vBase = position;
        transformed += normal * h * uLen + uWind * h * h;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDen, uFurOp, uFace, uFlash, uTintA, uOpacity, uGlow; uniform vec3 uRoot, uTintC, uGlowC; varying float vH; varying vec3 vBase;\n' + GLSL_NOISE)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        vec3 nb = normalize(vBase);
        float fib = snoise(vBase * uDen) * 0.5 + 0.5;
        float clump = snoise(vBase * uDen * 0.3 + 4.7) * 0.5 + 0.5;
        float fine = snoise(vBase * uDen * 3.3 + 1.3) * 0.5 + 0.5;
        float n = fib * 0.5 + clump * 0.32 + fine * 0.18;
        float th = 0.1 + 0.8 * pow(vH, 1.7);
        float faceK = uFace * smoothstep(0.66, 0.93, nb.z) * (1.0 - smoothstep(0.6, 0.92, nb.y));
        float maxH = 1.0 - faceK * 0.8;
        if (vH > maxH || n < th) discard;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(uRoot, diffuseColor.rgb, smoothstep(0.0, 0.75, vH));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uTintC * 1.4, uTintA);
        diffuseColor.rgb *= mix(0.78, 1.04, vH);`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
        gl_FragColor.rgb += uFlash * vec3(1.0, 0.96, 0.92) + uGlowC * uGlow * (0.3 + fr) + vec3(1.0, 0.97, 1.0) * fr * fr * 0.22;
        gl_FragColor.a = uFurOp * min(1.0, uOpacity * 1.15) * (1.0 - vH * 0.55) * smoothstep(0.0, 0.1, n - th + 0.015);`);
  };
  m.customProgramCacheKey = () => 'furshell';
  const mesh = new THREE.InstancedMesh(geo, m, shells);
  const I = new THREE.Matrix4(); for (let i = 0; i < shells; i++) mesh.setMatrixAt(i, I);
  mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.castShadow = false;
  return mesh;
}
