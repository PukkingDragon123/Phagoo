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

// Storybook paint pass: Kuwahara brush smoothing + soft value banding + wobbly ink outlines from depth + paper grain
class PaintEffect extends Effect {
  constructor() {
    super('Paint', /* glsl */`
      uniform float uPaint; uniform float uInk; uniform float uPaper; uniform vec3 uInkC;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      float lz(vec2 uv){ return -getViewZ(readDepth(uv)); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
        vec2 px = uv * resolution;
        vec2 wob = (vec2(vn(px*0.045), vn(px*0.045+31.7)) - 0.5) * texelSize * 2.2;
        vec3 col = inputColor.rgb;
        if (uPaint > 0.0) {
          // anisotropic Kuwahara: quadrants rotated along a slowly-swirling brush direction, inverse-variance blended (no blocks)
          float th = vn(px*0.006)*6.2831 + vn(px*0.025+7.3)*1.4; vec2 cs = vec2(cos(th), sin(th));
          vec3 m0=vec3(0),m1=vec3(0),m2=vec3(0),m3=vec3(0), s0=vec3(0),s1=vec3(0),s2=vec3(0),s3=vec3(0);
          for (int j=-3;j<=3;j++) for (int i=-3;i<=3;i++){
            vec2 q = vec2(float(i)*1.55, float(j)*0.7); vec2 d = vec2(q.x*cs.x - q.y*cs.y, q.x*cs.y + q.y*cs.x);
            vec3 c = texture2D(inputBuffer, uv + wob + d*texelSize).rgb;
            if (i<=0 && j<=0){ m0+=c; s0+=c*c; } if (i>=0 && j<=0){ m1+=c; s1+=c*c; }
            if (i<=0 && j>=0){ m2+=c; s2+=c*c; } if (i>=0 && j>=0){ m3+=c; s3+=c*c; }
          }
          const float n = 16.0; m0/=n; m1/=n; m2/=n; m3/=n;
          vec4 v = vec4(dot(s0/n-m0*m0,vec3(1)), dot(s1/n-m1*m1,vec3(1)), dot(s2/n-m2*m2,vec3(1)), dot(s3/n-m3*m3,vec3(1)));
          vec4 w = 1.0 / pow(max(v, vec4(0.0)) * 60.0 + 0.002, vec4(2.0));
          vec3 k = (m0*w.x + m1*w.y + m2*w.z + m3*w.w) / (w.x+w.y+w.z+w.w);
          col = mix(col, k, uPaint);
        }
        // soft value banding (painted light/shadow shapes) + richer pigment
        float L = dot(col, vec3(0.299,0.587,0.114)); float b = L*4.0; float Lq = (floor(b) + smoothstep(0.3,0.7,fract(b)))/4.0;
        col *= mix(1.0, Lq / max(L, 1e-3), 0.32 * uPaint); L = dot(col, vec3(0.299,0.587,0.114)); col = mix(vec3(L), col, 1.14);
        // ink: depth silhouettes + colour creases, wobbly, fading with distance
        float z = lz(uv), w = 1.25 + vn(px*0.02)*0.9;
        vec2 o = texelSize * w;
        float zl = lz(uv+wob+vec2(-o.x,0.0)), zr = lz(uv+wob+vec2(o.x,0.0)), zu = lz(uv+wob+vec2(0.0,o.y)), zd = lz(uv+wob+vec2(0.0,-o.y));
        float dz = (abs(zl-zr) + abs(zu-zd)) / max(z, 0.5);
        float edge = smoothstep(0.035, 0.09, dz);
        vec3 cl = texture2D(inputBuffer, uv+vec2(-o.x,0.0)).rgb, cr = texture2D(inputBuffer, uv+vec2(o.x,0.0)).rgb, cu = texture2D(inputBuffer, uv+vec2(0.0,o.y)).rgb, cd = texture2D(inputBuffer, uv+vec2(0.0,-o.y)).rgb;
        float dl = length(cl-cr) + length(cu-cd);
        edge = max(edge, smoothstep(0.28, 0.6, dl) * 0.45);
        edge *= (1.0 - smoothstep(22.0, 55.0, min(z, min(zl, zr)))) * (0.75 + vn(px*0.11)*0.5) * uInk;
        col = mix(col, uInkC * (0.6 + 0.4*col), clamp(edge, 0.0, 0.92));
        // paper tooth + pigment pooling
        float paper = vn(px*0.35)*0.5 + vn(px*0.09)*0.35 + vn(px*1.3)*0.15;
        col *= 1.0 - uPaper * (0.10 * paper - 0.03);
        col += uPaper * 0.025 * vec3(1.0, 0.92, 0.8) * (1.0 - L);
        outputColor = vec4(col, inputColor.a);
      }`, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map([['uPaint', new THREE.Uniform(1)], ['uInk', new THREE.Uniform(1)], ['uPaper', new THREE.Uniform(1)], ['uInkC', new THREE.Uniform(new THREE.Color(0.16, 0.035, 0.06))]]),
    });
  }
}

class Engine {
  init(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    r.setSize(innerWidth, innerHeight);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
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
    const geo = new THREE.SphereGeometry(10, 32, 16);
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
    const c = (this.composer = new EffectComposer(this.renderer, { multisampling: 4, frameBufferType: THREE.HalfFloatType }));
    this.renderPass = new RenderPass(this.scene, this.camera);
    c.addPass(this.renderPass);
    this.dof = new DepthOfFieldEffect(this.camera, { worldFocusDistance: 18, worldFocusRange: 7, bokehScale: 1.4, resolutionScale: 0.5 });
    this.dofTarget = new THREE.Vector3(); this.dof.target = this.dofTarget;
    this.bloom = new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.86, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.6 });
    this.motion = new MotionBlurEffect();
    this.chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0006, 0.0004), radialModulation: true, modulationOffset: 0.35 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.5 }); this.paint = new PaintEffect();
    this.grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SOFT_LIGHT }); this.grain.blendMode.opacity.value = 0.18;
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX ?? ToneMappingMode.ACES_FILMIC });
    this.passDof = new EffectPass(this.camera, this.dof, this.bloom);
    this.passMotion = new EffectPass(this.camera, this.motion);
    this.passFinal = new EffectPass(this.camera, this.vignette, this.tone);
    this.passPaint = new EffectPass(this.camera, this.paint);
    c.addPass(this.passDof); c.addPass(this.passMotion); c.addPass(this.passFinal); c.addPass(this.passPaint);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
    this.dofAmount = 1;
  }
  setQuality(q) {
    this.quality = q;
    const hi = q === 'high';
    this.renderer.setPixelRatio(hi ? Math.min(devicePixelRatio, 1.5) : 0.85);
    this.passMotion.enabled = hi; this.paint.uniforms.get('uPaint').value = hi ? 1 : 0; this.renderer.shadowMap.enabled = true;
    this.key.castShadow = hi; this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h); this.composer.setSize(w, h);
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
