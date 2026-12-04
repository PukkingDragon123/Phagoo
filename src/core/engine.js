import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, DepthOfFieldEffect, VignetteEffect, ChromaticAberrationEffect,
  NoiseEffect, ToneMappingEffect, ToneMappingMode, BlendFunction, Effect, EffectAttribute, KernelSize,
} from 'postprocessing';
import { clamp, damp, noise2 } from './math.js';

// Camera-velocity motion blur reconstructed from depth (controlled, subtle)
class MotionBlurEffect extends Effect {
  constructor() {
    super('MotionBlur', /* glsl */`
      uniform mat4 uPrevVP; uniform mat4 uInvVP; uniform float uStrength;
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        vec4 clip = vec4(uv*2.0-1.0, depth*2.0-1.0, 1.0);
        vec4 wp = uInvVP * clip; wp /= wp.w;
        vec4 prev = uPrevVP * wp; prev.xy /= prev.w;
        vec2 vel = (uv - (prev.xy*0.5+0.5)) * uStrength;
        float l = length(vel); if (l > 0.035) vel *= 0.035 / l;
        vec4 acc = inputColor; float w = 1.0;
        for (int i = 1; i < 8; i++) { float t = float(i)/7.0 - 0.5; acc += texture2D(inputBuffer, uv + vel*t); w += 1.0; }
        outputColor = acc / w;
      }`, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map([['uPrevVP', new THREE.Uniform(new THREE.Matrix4())], ['uInvVP', new THREE.Uniform(new THREE.Matrix4())], ['uStrength', new THREE.Uniform(0.6)]]),
    });
  }
}

// Pixel-art pass (runs on the low-res buffer): ordered-dither palette quantise + crisp 1px sel-out outlines from depth.
// Uniform names kept from the old paint pass: uPaint = dither, uInk = outline, uPaper = palette quantise.
class PaintEffect extends Effect {
  constructor() {
    super('Pixel', /* glsl */`
      uniform float uPaint; uniform float uInk; uniform float uPaper; uniform vec3 uInkC; uniform float uLevels; uniform float uEdgeK;
      float b2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
      float bayer4(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
      float vz(vec2 uv){ return -getViewZ(readDepth(uv)); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        vec2 px = floor(uv * resolution);
        vec3 s = pow(max(inputColor.rgb, 0.0), vec3(1.0 / 2.2));
        // outline: pixel sits in front of a much farther neighbour -> darkened rim (classic pixel-art sel-out)
        float z = -getViewZ(depth); vec2 t = texelSize;
        float far = max(max(vz(uv - vec2(t.x, 0.0)), vz(uv + vec2(t.x, 0.0))), max(vz(uv - vec2(0.0, t.y)), vz(uv + vec2(0.0, t.y))));
        float edge = step(uEdgeK * z + 0.35, far - z) * step(z, 120.0) * uInk;
        // palette: quantise each channel with a 4x4 Bayer dither
        float L = uLevels, d = (bayer4(px) - 0.5) * uPaint;
        vec3 q = floor(s * L + 0.5 + d) / L;
        s = mix(s, q, uPaper);
        float lum = dot(s, vec3(0.299, 0.587, 0.114)); s = mix(vec3(lum), s, 1.1);
        s = mix(s, s * 0.22 + uInkC * 0.6, edge);
        outputColor = vec4(pow(max(s, 0.0), vec3(2.2)), inputColor.a);
      }`, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map([['uPaint', new THREE.Uniform(0.55)], ['uInk', new THREE.Uniform(1)], ['uPaper', new THREE.Uniform(1)], ['uInkC', new THREE.Uniform(new THREE.Color(0.12, 0.03, 0.08))], ['uLevels', new THREE.Uniform(10)], ['uEdgeK', new THREE.Uniform(0.18)]]),
    });
  }
}

// rows = virtual render rows; dither = Bayer strength; levels = palette steps per channel; ink = outline strength; edge = outline depth threshold
export const PIX_MODES = {
  hd: { rows: 1080, dither: 0.08, levels: 48, ink: 0.55, edge: 0.12 }, // near-native: clean low-poly look, light outline, almost no dither
  crisp: { rows: 540, dither: 0.32, levels: 16, ink: 0.85, edge: 0.14 },
  retro: { rows: 360, dither: 0.45, levels: 12, ink: 1, edge: 0.17 },
  chunky: { rows: 270, dither: 0.55, levels: 9, ink: 1, edge: 0.2 },
};

class Engine {
  init(canvas) {
    this.pixMode = this.pixMode || 'hd';
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true }));
    r.setPixelRatio(this.pixRatio());
    r.setSize(innerWidth, innerHeight);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.BasicShadowMap; canvas.style.imageRendering = 'pixelated';
    r.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a0306);
    this.scene.fog = new THREE.FogExp2(0x2a0508, 0.028);
    this.camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.3, 220);
    this.camera.position.set(0, 0, 18);
    this.time = 0; this.dt = 0; this.timeScale = 1; this.hitstop = 0; this.updaters = new Set(); this.lateUpdaters = new Set();
    this.quality = 'high';
    this.setupLights();
    this.setupEnv();
    this.setupPost();
    this.rig = { x: 0, y: 0, z: 18, tx: 0, ty: 0, tz: 18, lookX: 0, lookY: 0, trauma: 0, follow: null, bounds: null, lead: 0.0, override: null, zoomPunch: 0, roll: 0, tRoll: 0 };
    this.portrait = null; this.clock = new THREE.Clock();
    addEventListener('resize', () => this.resize());
    this.resize();
  }
  setupLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffc7c0, 0x3a0710, 1.1); s.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight(0xfff1e6, 2.4));
    key.position.set(-6, 12, 14); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
    const sc = key.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 60;
    s.add(key, key.target);
    this.rim = new THREE.DirectionalLight(0xff4a5a, 1.6); this.rim.position.set(8, -4, -10); s.add(this.rim);
    this.fill = new THREE.PointLight(0xffd9d0, 18, 30, 1.6); this.fill.position.set(0, 2, 9); s.add(this.fill);
  }
  setupEnv() {
    // Procedural wet-flesh environment for reflections
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(10, 10, 7);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `varying vec3 vp; void main(){ vec3 d = normalize(vp); float up = d.y*0.5+0.5;
        vec3 c = mix(vec3(0.12,0.01,0.02), vec3(0.9,0.35,0.35), pow(up,1.6));
        c += vec3(1.6,1.3,1.2) * pow(max(0.0, dot(d, normalize(vec3(-0.4,0.8,0.6)))), 24.0) * 3.0;
        c += vec3(1.0,0.5,0.5) * pow(max(0.0, dot(d, normalize(vec3(0.6,0.2,0.7)))), 10.0);
        c += vec3(0.7,0.2,0.3) * smoothstep(0.6,1.0, sin(d.x*14.0)*sin(d.z*11.0)) * 0.4;
        gl_FragColor = vec4(c,1.0); }`,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = 0.45;
    pm.dispose();
  }
  setupPost() {
    const c = (this.composer = new EffectComposer(this.renderer, { multisampling: 2, frameBufferType: THREE.HalfFloatType }));
    this.renderPass = new RenderPass(this.scene, this.camera);
    c.addPass(this.renderPass);
    this.dof = new DepthOfFieldEffect(this.camera, { worldFocusDistance: 18, worldFocusRange: 7, bokehScale: 1.4, resolutionScale: 0.5 });
    this.dofTarget = new THREE.Vector3(); this.dof.target = this.dofTarget;
    this.bloom = new BloomEffect({ intensity: 0.45, luminanceThreshold: 0.9, luminanceSmoothing: 0.1, mipmapBlur: true, radius: 0.45 });
    this.motion = new MotionBlurEffect();
    this.chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0006, 0.0004), radialModulation: true, modulationOffset: 0.35 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.5 }); this.paint = new PaintEffect();
    this.grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SOFT_LIGHT }); this.grain.blendMode.opacity.value = 0.18;
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX ?? ToneMappingMode.ACES_FILMIC });
    this.passDof = new EffectPass(this.camera, this.bloom); // no DOF: pixel art stays crisp at every depth
    this.passMotion = new EffectPass(this.camera, this.motion);
    this.passFinal = new EffectPass(this.camera, this.vignette, this.tone);
    this.passPaint = new EffectPass(this.camera, this.paint);
    this.setPixelMode(this.pixMode);
    c.addPass(this.passDof); c.addPass(this.passMotion); c.addPass(this.passFinal); c.addPass(this.passPaint);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
    this.dofAmount = 1;
  }
  setQuality(q) {
    this.quality = q;
    const hi = q === 'high';
    this.renderer.setPixelRatio(this.pixRatio());
    this.passMotion.enabled = false; this.renderer.shadowMap.enabled = true;
    this.key.castShadow = hi; this.resize();
  }
  // Pixel size: integer upscale of a low-res buffer. 'crisp' ~540 rows (2x at 1080p), 'retro' ~360, 'chunky' ~270; low quality goes one step chunkier.
  // The pixel pass is tuned per mode: finer buffers get a lighter dither and more palette levels so they read clean, not noisy.
  pixRatio() { const rows = PIX_MODES[this.pixMode || 'hd']?.rows ?? 540; const s = Math.max(1, Math.round(innerHeight / rows)) + (this.quality === 'low' ? 1 : 0); this.pix = s; return 1 / s; }
  setPixelMode(mode = 'hd') {
    if (!PIX_MODES[mode]) mode = 'hd'; this.pixMode = mode; const M = PIX_MODES[mode];
    if (this.paint) { const u = this.paint.uniforms; u.get('uPaint').value = M.dither; u.get('uLevels').value = M.levels; u.get('uInk').value = M.ink; u.get('uEdgeK').value = M.edge; }
    if (this.renderer) this.resize();
    return mode;
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.pixRatio()); this.renderer.setSize(w, h); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  on(f) { this.updaters.add(f); return () => this.updaters.delete(f); }
  onLate(f) { this.lateUpdaters.add(f); return () => this.lateUpdaters.delete(f); }
  shake(t) { this.rig.trauma = Math.min(1, this.rig.trauma + t * (this.shakeMul ?? 1)); }
  freeze(s) { this.hitstop = Math.max(this.hitstop, s); }
  updateCamera(dt) {
    const R = this.rig, cam = this.camera;
    if (R.override) {
      const o = R.override; cam.position.set(o.x, o.y, o.z);
      cam.lookAt(o.lx, o.ly, o.lz ?? 0);
    } else {
      if (R.follow) { R.tx = R.follow.x + R.lookX; R.ty = R.follow.y + R.lookY; }
      let tx = R.tx, ty = R.ty;
      const B = R.bounds;
      if (B) {
        const hh = Math.tan((cam.fov * Math.PI) / 360) * R.z, hw = hh * cam.aspect;
        tx = B.w > hw * 2 ? clamp(tx, B.x + hw, B.x + B.w - hw) : B.x + B.w / 2;
        ty = B.h > hh * 2 ? clamp(ty, B.y + hh, B.y + B.h - hh) : B.y + B.h / 2;
      }
      R.x = damp(R.x, tx, 4.2, dt); R.y = damp(R.y, ty, 4.2, dt); R.z = damp(R.z, R.tz, 2.5, dt);
      R.zoomPunch = damp(R.zoomPunch, 0, 6, dt);
      cam.position.set(R.x, R.y + 0.6, R.z - R.zoomPunch);
      cam.lookAt(R.x, R.y, 0);
    }
    R.roll = damp(R.roll, R.tRoll, 3, dt);
    // trauma shake
    R.trauma = Math.max(0, R.trauma - dt * 1.6);
    const s = R.trauma * R.trauma, t = this.time * 28;
    cam.position.x += noise2(t, 1.3) * 0.45 * s; cam.position.y += noise2(t, 7.7) * 0.45 * s;
    cam.rotation.z += noise2(t, 3.1) * 0.035 * s + R.roll;
  }
  snapCamera() { const R = this.rig; if (R.follow) { R.tx = R.follow.x + R.lookX; R.ty = R.follow.y + R.lookY; } R.x = R.tx; R.y = R.ty; R.z = R.tz; this.updateCamera(0.0001); }
  tick() {
    const rawDt = Math.min(this.clock.getDelta(), 1 / 20);
    this.realDt = rawDt;
    let dt = rawDt * this.timeScale;
    if (this.hitstop > 0) { this.hitstop -= rawDt; dt *= 0.03; }
    this.dt = dt; this.time += dt;
    for (const f of this.updaters) f(dt, rawDt);
    this.updateCamera(rawDt);
    for (const f of this.lateUpdaters) f(dt, rawDt);
    // shadow camera follows view
    const cp = this.camera.position;
    this.key.position.set(cp.x - 6, cp.y + 12, 14); this.key.target.position.set(cp.x, cp.y, 0);
    this.fill.position.set(cp.x, cp.y + 2, 9);
    // DOF focus on gameplay plane
    this.dofTarget.set(this.rig.follow ? this.rig.follow.x : this.rig.x, this.rig.follow ? this.rig.follow.y : this.rig.y, this.focusZ ?? 0);
    if (this.rig.override?.focus) this.dofTarget.copy(this.rig.override.focus);
    this.camera.updateMatrixWorld();
    this.vp.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const u = this.motion.uniforms; u.get('uPrevVP').value.copy(this.prevVP); u.get('uInvVP').value.copy(this.vp).invert();
    this.prevVP.copy(this.vp);
    if (this.skipMain) { const c = this.renderer.getClearColor(_cc), a = this.renderer.getClearAlpha(); this.renderer.setClearColor(0x0b0207, 1); this.renderer.clear(); this.renderer.setClearColor(c, a); }
    else { this.renderer.clear(); this.composer.render(rawDt); }
    if (this.portrait) this.portrait.render(this.renderer);
  }
  start() { const loop = () => { requestAnimationFrame(loop); this.tick(); }; loop(); }
}
const _cc = new THREE.Color();
export const engine = new Engine();
export { THREE };
