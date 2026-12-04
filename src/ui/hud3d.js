// HUD 3D — the in-game HUD is a bench of real low-poly lab equipment rendered in an overlay scene at UI art-pixel resolution
// (1 world unit = 1 art px), upscaled with image-rendering: pixelated. Cabinet projection (depth recedes up-left at 1:2) keeps
// every front face 1:1 with its hand-pixeled canvas texture, so readouts stay razor crisp while housings show real depth.
// A tiny post pass adds the 1px ink outline around every silhouette.
//   · WeaponUnit (bottom-right): steel counter housing with mechanical drum counters (mag + reserve), label-maker tape name,
//     low / dry indicator lamp, receiver + a real magazine of individual rounds (they strip + eject per shot, the mag drops on
//     reload and a fresh one is seated, swap exchanges magazines), secondary-weapon slot.
//   · Vitals (bottom-left): hex-prism glass specimen tube with specimen fluid (HP) + bubbles + drain trail, HP LCD in the
//     cradle, shield VU meter with a sprung needle, stamped level plate with EXP lamps, glucose LCD.
//   · VialRack: ability vials in a steel rack, cooldown = fluid refill, ready lamps, keys on tape.
// Also: gunSprite() bakes the real gun models into crisp pixel sprites (pause dossier, notes).
import * as THREE from 'three';
import { buildGun } from '../gfx/guns.js';
import { WEAPONS, weaponDef, ammoOf, loadoutIds } from '../game/arsenal.js';
import { S, slots, expFor } from '../game/state.js';
import { MUTATIONS } from '../game/data.js';
import { clamp, damp, rand } from '../core/math.js';
import { C, cv, outline, ramp, hex, mix, mute, shade, rng, paintPlate, pxText, drawDigits, digitsW, DIG6, DIG4, DIG3, screw, fontsReady, SPRITES } from './pix.js';

// ================================================================ shared helpers
const SHEAR = 0.5;
function tex(c) { const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t; }
const MB = new Map();
const mb = (color) => { let m = MB.get(color); if (!m) { m = new THREE.MeshBasicMaterial({ color }); MB.set(color, m); } return m; };
/** box with its origin at the front-bottom-left corner (front face at z = 0). Visible in cabinet view: front, top, left. */
function slab(w, h, d, front, o = {}) {
  const geo = new THREE.BoxGeometry(w, h, d).translate(w / 2, h / 2, -d / 2);
  const fm = front?.isMaterial ? front : typeof front === 'string' ? mb(front) : new THREE.MeshBasicMaterial({ map: front, transparent: !!o.alpha, alphaTest: o.alpha ? 0 : 0.5 });
  const top = mb(o.top ?? '#4b5056'), side = mb(o.side ?? '#1f2225');
  const m = new THREE.Mesh(geo, [side, side, top, side, fm, side]); m.userData.front = fm; return m;
}
/** canvas + texture pair that redraws on demand */
class Face {
  constructor(w, h) { this.c = cv(w, h); this.g = this.c.getContext('2d'); this.t = tex(this.c); this.w = w; this.h = h; }
  done() { this.t.needsUpdate = true; }
}
const LAMB = new Map();
const lamb = (color, o = {}) => { const k = color + JSON.stringify(o); let m = LAMB.get(k); if (!m) { m = new THREE.MeshLambertMaterial({ color, flatShading: true, ...o }); LAMB.set(k, m); } return m; };
function hexPrism(r, h, open = false) { const g = new THREE.CylinderGeometry(r, r, h, 6, 1, open); g.rotateY(Math.PI / 6); return g; }
const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);

// ---------------------------------------------------------------- round sprites (front textures), hand-pixeled per class
// r rim, b brass hi, d brass lo, t/T/u projectile tones (tinted), h/H/k shell hull, c crimp, p/P grenade nose
const ROUND_ART = {
  RIFLE: { rows: ['rbbbbt.', 'rddddTu'], pitch: 1, cols: 2, off: 2 },
  SMG: { rows: ['rbbbt.', 'rdddTu'], pitch: 1, cols: 2, off: 2 },
  SIDEARM: { rows: ['rbbtt', 'rddTu'], pitch: 1, cols: 2, off: 1 },
  MARKSMAN: { rows: ['rbbbbbbbbtt.', 'rddddddddTTu'], pitch: 2, cols: 1, off: 0 },
  SHOTGUN: { rows: ['rbbhhhhhc', 'rbbHHHHHc', 'rddkkkkkc'], pitch: 3, cols: 1, off: 0 },
  LAUNCHER: { rows: ['..bbpp...', '.bbbpppp.', 'rbbbPPPPp', 'rdddPPPP.', '..ddkk...'], pitch: 5, cols: 1, off: 0 },
};
const SPENT = ['rbbb', 'rddd'];
const RTEX = new Map();
function roundTex(cls, col, spent) {
  const k = cls + col + (spent ? 's' : ''); let t = RTEX.get(k); if (t) return t;
  const rp = ramp(col), A = ROUND_ART[cls] || ROUND_ART.RIFLE;
  const pal = { r: C.brassLo, b: C.brassHi, d: C.brass, t: rp.hi, T: rp.c, u: rp.lo, h: rp.hi, H: rp.c, k: rp.lo, c: rp.dk, p: rp.hi, P: rp.c };
  const rows = spent ? (cls === 'SHOTGUN' ? ['rbb', 'rbb', 'rdd'] : SPENT) : A.rows, w = Math.max(...rows.map((r) => r.length)), c = cv(w, rows.length), g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }));
  t = { tex: tex(c), w, h: rows.length }; RTEX.set(k, t); return t;
}
const RGEO = new Map();
function roundMesh(cls, col, spent = false) {
  const T = roundTex(cls, col, spent), k = T.w + 'x' + T.h; let geo = RGEO.get(k); if (!geo) { geo = new THREE.BoxGeometry(T.w, T.h, 2).translate(T.w / 2, T.h / 2, -1); RGEO.set(k, geo); }
  const front = (T.mat ||= new THREE.MeshBasicMaterial({ map: T.tex, alphaTest: 0.5 })), side = mb(C.brassLo), top = mb(cls === 'SHOTGUN' ? ramp(col).lo : C.brass);
  return new THREE.Mesh(geo, [side, side, top, side, front, side]);
}

// ================================================================ the rig (renderer + scene + post outline)
export class HudRig {
  constructor(hud, parent) {
    this.hud = hud; this.t = 0; this.ok = true;
    try {
      this.canvas = document.createElement('canvas'); this.canvas.className = 'hud3d'; parent.prepend(this.canvas);
      const r = (this.R = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power', stencil: false }));
      r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.setClearColor(0x000000, 0);
    } catch (e) { console.warn('hud3d: no WebGL', e); this.ok = false; return; }
    const sc = (this.scene = new THREE.Scene());
    sc.add(new THREE.AmbientLight(0xfff6ea, 1.9));
    const key = new THREE.DirectionalLight(0xfff4e6, 3.4); key.position.set(-0.45, 0.85, 0.55); sc.add(key);
    this.cam = new THREE.OrthographicCamera(0, 10, 10, 0, -2000, 2000);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, colorSpace: THREE.SRGBColorSpace, depthBuffer: true });
    this.post = new THREE.ShaderMaterial({
      uniforms: { tCol: { value: this.rt.texture }, res: { value: new THREE.Vector2(4, 4) }, ink: { value: new THREE.Color(C.void) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tCol; uniform vec2 res; uniform vec3 ink; varying vec2 vUv;
        void main(){ vec2 t = 1.0 / res; vec4 c = texture2D(tCol, vUv);
          if (c.a < 0.02) { float n = max(max(texture2D(tCol, vUv + vec2(t.x, 0.0)).a, texture2D(tCol, vUv - vec2(t.x, 0.0)).a), max(texture2D(tCol, vUv + vec2(0.0, t.y)).a, texture2D(tCol, vUv - vec2(0.0, t.y)).a));
            gl_FragColor = n > 0.25 ? vec4(ink, 1.0) : vec4(0.0); }
          else gl_FragColor = c;
          gl_FragColor = linearToOutputTexel(gl_FragColor); }`,
      depthTest: false, depthWrite: false, transparent: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post); this.quad.frustumCulled = false; this.postScene = new THREE.Scene(); this.postScene.add(this.quad); this.postCam = new THREE.Camera();
    this.weapon = new WeaponUnit(this); this.vitals = new Vitals(this); this.rack = new VialRack(this);
    fontsReady.then(() => { this.weapon.dirtyAll(); this.vitals.dirtyAll(); this.rack.dirty = true; });
  }
  layout(px) {
    if (!this.ok) return; this.px = px; const W = Math.max(8, Math.floor(innerWidth / px)), H = Math.max(8, Math.floor(innerHeight / px)); this.W = W; this.H = H;
    this.R.setSize(W, H, false); this.canvas.style.width = W * px + 'px'; this.canvas.style.height = H * px + 'px';
    this.rt.setSize(W, H); this.post.uniforms.res.value.set(W, H);
    const cam = this.cam; cam.left = 0; cam.right = W; cam.top = H; cam.bottom = 0; cam.updateProjectionMatrix();
    cam.projectionMatrix.multiply(new THREE.Matrix4().set(1, 0, SHEAR, 0, 0, 1, -SHEAR, 0, 0, 0, 1, 0, 0, 0, 0, 1)); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    this.weapon.place(W, H); this.vitals.place(W, H); this.rack.place(W, H);
  }
  update(dt, P, calm) {
    if (!this.ok || !P) return; this.t += dt;
    this.weapon.update(dt, P, calm); this.vitals.update(dt, P, calm); this.rack.update(dt, P, calm);
    const r = this.R; r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.cam); r.setRenderTarget(null); r.clear(); r.render(this.postScene, this.postCam);
  }
  dispose() {
    if (!this.ok) return; this.weapon.dispose?.();
    this.scene.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => m.map?.dispose()); });
    this.rt.dispose(); this.post.dispose(); this.R.dispose(); this.R.forceContextLoss?.(); this.canvas.remove();
  }
}

// ================================================================ WEAPON UNIT
// layout (unit-local art px, y up): receiver 0..17 × 40..50, housing 17..69 × 21..50, mag hangs under the receiver,
// secondary slot 21..57 × 6..17. Front planes sit on even z so the cabinet shear moves them by whole pixels.
const HW = 52, HH = 29, TOP = 50;
class WeaponUnit {
  constructor(rig) {
    this.rig = rig; const g = (this.g = new THREE.Group()); rig.scene.add(g);
    this.body = new THREE.Group(); g.add(this.body);
    // receiver (mag well + ejection port)
    this.recF = new Face(17, 10); this.paintReceiver(); this.rec = slab(17, 10, 8, this.recF.t, { top: '#4b5056', side: '#1c1e21' }); this.rec.position.set(0, TOP - 10, 6); this.body.add(this.rec);
    // counter housing
    this.hF = new Face(HW, HH); this.hBase = paintPlate(HW, HH, 'steel', 41, { screws: 'rivets' });
    this.house = slab(HW, HH, 8, this.hF.t, { top: '#50565c', side: '#1c1e21' }); this.house.position.set(17, TOP - HH, 4); this.body.add(this.house);
    // indicator lamp (protrudes)
    this.lampF = new Face(7, 7); this.lamp = slab(7, 7, 4, this.lampF.t, { top: '#646a6f', side: '#26292c' }); this.lamp.position.set(17 + HW - 11, TOP - 11, 8); this.body.add(this.lamp);
    // secondary slot
    this.secG = new THREE.Group(); g.add(this.secG); this.sF = new Face(38, 12); this.sec = slab(38, 12, 6, this.sF.t, { top: '#43484d', side: '#1a1c1f' }); this.sec.position.set(25, 6, 2); this.secG.add(this.sec);
    this.mags = []; this.cases = []; this.cur = null; this.secId = undefined;
    this.drumM = [0, 0]; this.drumMT = [0, 0]; this.drumR = [0, 0, 0]; this.drumRT = [0, 0, 0]; this.shake = 0; this.flash = 0; this.dry = 0; this.kick = 0; this.secY = 0;
    this.dirty = true;
  }
  dirtyAll() { this.dirty = true; this.secDirty = true; this.cur && (this.cur.tapeDirty = true); this.paintReceiver(); }
  place(W) { this.g.position.set(W - 17 - HW - 8, 5, 0); }
  paintReceiver() {
    const f = this.recF, g = f.g; g.clearRect(0, 0, 17, 10); g.drawImage(paintPlate(17, 10, 'steel', 7, { screws: false }), 0, 0);
    g.fillStyle = C.void; g.fillRect(4, 2, 9, 2); g.fillStyle = '#121315'; g.fillRect(5, 3, 7, 1); // ejection port
    g.fillStyle = '#646a6f'; g.fillRect(4, 4, 9, 1); screw(g, 2, 6, rng(3), 3); screw(g, 12, 6, rng(4), 3); f.done();
  }
  // ---------- state
  state(P) {
    const G = P?.gun;
    if (G && (G.def || G.id)) { const def = G.def || weaponDef(G.id); return { id: G.id || def.id, def, mag: G.mag ?? def.mag, reserve: G.reserve ?? def.reserveMax, reloading: !!G.reloading, reloadP: G.reloadP ?? 0, slot: G.slot ?? 0, ids: G.ids || loadoutIds(), switchP: G.switchP ?? 1, armed: G.armed !== false }; }
    const ids = loadoutIds(), slot = S.loadout?.slot ?? 0, id = ids[slot] || 'ab_rifle', def = weaponDef(id), a = ammoOf(id);
    return { id, def, mag: a.mag, reserve: def.reserveMax === Infinity ? Infinity : a.reserve, reloading: false, reloadP: 0, slot, ids, switchP: 1, armed: true };
  }
  // ---------- magazines
  makeMag(def, count) {
    const cls = def.cls, A = ROUND_ART[cls] || ROUND_ART.RIFLE, col = hex(def.color), T = roundTex(cls, col), n = def.mag;
    const stackH = (n - 1) * A.pitch + T.h, w = T.w + A.off + 4, h = stackH + 8, grp = new THREE.Group();
    // magazine body: smoked polymer with a witness window, steel floor plate tinted with the weapon colour
    const f = new Face(w, h), g = f.g, tint = mute(col, 0.55);
    g.fillStyle = C.void; g.fillRect(0, 0, w, h); g.fillStyle = '#34383b'; g.fillRect(1, 0, w - 2, h - 1);
    g.fillStyle = '#4b5056'; g.fillRect(1, 0, 1, h - 4); g.fillStyle = '#26292c'; g.fillRect(w - 2, 0, 1, h - 4);
    g.clearRect(2, 0, w - 4, h - 5); g.fillStyle = 'rgba(14,17,16,0.38)'; g.fillRect(2, 0, w - 4, h - 5);
    g.fillStyle = 'rgba(226,240,236,0.35)'; g.fillRect(2, 2, 1, Math.max(1, h - 9));
    g.fillStyle = C.void; g.fillRect(0, h - 5, w, 1); g.fillStyle = shade(tint, 1.18); g.fillRect(1, h - 4, w - 2, 1); g.fillStyle = tint; g.fillRect(1, h - 3, w - 2, 2); g.fillStyle = shade(tint, 0.6); g.fillRect(1, h - 1, w - 2, 1);
    g.fillStyle = C.void; g.fillRect(0, h - 1, 1, 1); g.fillRect(w - 1, h - 1, 1, 1); f.done();
    const body = slab(w, h, 6, f.t, { alpha: true, top: '#43484d', side: '#202326' }); body.position.set(0, 0, 4); grp.add(body);
    const rounds = [];
    for (let i = 0; i < n; i++) { const m = roundMesh(cls, col); m.visible = i < count; grp.add(m); rounds.push({ m, y: null }); }
    const mag = { grp, def, cls, A, T, n, w, h, stackH, count, rounds, y: 0, vy: 0, state: 'seated', id: def.id, spin: 0 };
    this.layoutRounds(mag, true); this.g.add(grp); this.mags.push(mag); return mag;
  }
  // rounds stack under the feed lips: round j (from the bottom) sits at topY - (count-1-j)·pitch; double stacks alternate columns
  layoutRounds(mag, snap, dt = 0) {
    const { A, T, count } = mag, topY = mag.h - 3 - T.h; // top round rides just under the feed lips (3px inside the receiver)
    for (let j = 0; j < mag.n; j++) {
      const R = mag.rounds[j]; R.m.visible = j < count; if (j >= count) { R.y = null; continue; }
      const ty = topY - (count - 1 - j) * A.pitch, tx = 2 + (A.cols > 1 && j % 2 ? A.off : 0);
      if (R.fresh != null) { R.y = topY + R.fresh; R.fresh = null; } else if (snap || R.y == null) R.y = ty;
      R.y = snap ? ty : damp(R.y, ty, 26, dt); if (Math.abs(R.y - ty) < 0.35) R.y = ty;
      R.m.position.set(tx, Math.round(R.y), 2);
    }
  }
  seatY() { return TOP - 10 + 3; } // magazine top sits 3px inside the receiver
  magPos(mag) { mag.grp.position.set(Math.round((17 - mag.w) / 2), Math.round(this.seatY() - mag.h + mag.y), 0); mag.grp.rotation.z = mag.spin; }
  dropMag(mag) { if (!mag || mag.state === 'drop') return; mag.state = 'drop'; mag.vy = -12; mag.spin = 0; mag.vs = rand(-0.6, 0.6); }
  eject(st) {
    const cls = st.def.cls, m = roundMesh(cls, hex(st.def.color), true); m.position.set(6, TOP - 6, 10); this.g.add(m);
    this.cases.push({ m, x: 6, y: TOP - 6, vx: rand(26, 44), vy: rand(54, 80), r: 0, vr: rand(-14, 14) * (Math.random() < 0.5 ? 1 : -1), t: 0 });
  }
  // ---------- events (from hud.js bus listeners)
  onFire(d) { this.kick = 1; this.flash = 0.05; this.fired = (this.fired || 0) + 1; }
  onDry() { this.dry = 0.45; this.shake = 0.22; }
  onSwitch() { this.swapping = true; }
  // ---------- per frame
  update(dt, P, calm) {
    const st = (this.st = this.state(P)), def = st.def;
    // weapon change (swap / loadout): old mag drops, the new weapon's mag rides up with switchP
    if (!this.cur || this.cur.id !== st.id) {
      if (this.cur) this.dropMag(this.cur.mag);
      const vis = st.reloading && def.fire !== 'pump' ? 0 : clamp(Math.round(st.mag), 0, def.mag), mag = this.makeMag(def, vis);
      const fresh = !this.cur; mag.y = fresh ? 0 : -70; mag.state = fresh ? 'seated' : 'insert';
      this.cur = { id: st.id, def, mag, tapeDirty: true, shown: vis }; this.dirty = true; this.setDrums(vis, st.reserve, true && fresh);
    }
    const cur = this.cur, mag = cur.mag, real = clamp(Math.round(st.mag), 0, def.mag);
    // reload choreography (box mags): drop → empty well → fresh mag slides up → seat
    if (def.fire !== 'pump') {
      if (st.reloading && mag.state === 'seated') { this.dropMag(mag); const nm = this.makeMag(def, Math.min(def.mag, real + (st.reserve === Infinity ? def.mag : Math.max(0, st.reserve)))); nm.y = -70; nm.state = 'wait'; cur.mag = nm; cur.shown = 0; this.setDrums(0, st.reserve); }
      else if (st.reloading && (mag.state === 'wait' || mag.state === 'insert')) { const u = clamp((st.reloadP - 0.42) / 0.45); mag.state = 'insert'; mag.y = -70 + 70 * easeOut(u); }
      else if (!st.reloading && (mag.state === 'wait' || mag.state === 'insert') && !this.swapIn(st, mag)) { mag.y = 0; mag.state = 'seated'; mag.count = real; cur.shown = real; this.kick = 0.6; this.layoutRounds(mag, true); this.setDrums(real, st.reserve); }
    } else if (mag.state !== 'seated' && !this.swapIn(st, mag)) { mag.y = 0; mag.state = 'seated'; }
    if (mag.state === 'insert' && !st.reloading) this.swapIn(st, mag);
    // rounds follow the real magazine while seated: fire strips the top round (ejected), pump reload feeds shells in at the top
    if (mag.state === 'seated') {
      if (real < mag.count) { for (let k = 0; k < mag.count - real; k++) this.eject(st); mag.count = real; }
      else if (real > mag.count) { for (let j = mag.count; j < real; j++) mag.rounds[j].fresh = 7; mag.count = real; }
      if (cur.shown !== real) { cur.shown = real; this.setDrums(real, st.reserve); }
    }
    if (this._res !== st.reserve) { this._res = st.reserve; this.setDrums(cur.shown, st.reserve); }
    this.layoutRounds(mag, false, dt);
    // magazines in flight
    for (const m of this.mags) {
      if (m.state === 'drop') { m.vy -= 520 * dt; m.y += m.vy * dt; m.spin += (m.vs || 0) * dt; if (m.y < -95) { m.dead = true; } }
      this.magPos(m);
    }
    this.mags = this.mags.filter((m) => { if (m.dead) { this.g.remove(m.grp); m.grp.traverse((o) => { if (o.userData.front?.map) { o.userData.front.map.dispose(); o.userData.front.dispose(); } }); return false; } return true; });
    // ejected brass
    for (const c of this.cases) { c.t += dt; c.vy -= 330 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.r += c.vr * dt; c.m.position.set(Math.round(c.x), Math.round(c.y), 10); c.m.rotation.z = Math.round(c.r / (Math.PI / 4)) * (Math.PI / 4); }
    this.cases = this.cases.filter((c) => { if (c.t > 0.9 || c.y < -60) { this.g.remove(c.m); return false; } return true; });
    // drums roll toward their targets (mechanical: quick, slightly springy)
    let rolling = false; const roll = (a, b) => { for (let i = 0; i < a.length; i++) { const d = b[i] - a[i]; if (Math.abs(d) > 0.004) { a[i] += d * Math.min(1, dt * 16); rolling = true; } else a[i] = b[i]; } };
    roll(this.drumM, this.drumMT); roll(this.drumR, this.drumRT);
    // lamp + housing feedback
    this.dry = Math.max(0, this.dry - dt); this.shake = Math.max(0, this.shake - dt); this.kick = Math.max(0, this.kick - dt * 8); this.flash = Math.max(0, this.flash - dt);
    const low = real > 0 && real <= Math.max(1, Math.ceil(def.mag * 0.25)), empty = real === 0 && !st.reloading, out = empty && st.reserve === 0;
    const lamp = this.dry > 0 || empty ? (Math.floor(this.rig.t * 8) % 2 ? 'red' : 'off') : st.reloading ? (Math.floor(this.rig.t * 5) % 2 ? 'amber' : 'off') : low ? 'amber' : 'off';
    if (lamp !== this._lamp) { this._lamp = lamp; this.paintLamp(lamp); }
    const tone = empty || this.dry > 0 ? 'red' : low ? 'amber' : 'ink'; if (tone !== this._tone) { this._tone = tone; this.dirty = true; }
    if (rolling || this.dirty || cur.tapeDirty) this.paintHousing(st, out);
    this.body.position.set(this.shake > 0 ? (Math.floor(this.rig.t * 40) % 2 ? 1 : -1) : 0, -Math.round(this.kick), 0);
    // secondary slot (retracts when calm)
    const other = st.ids?.[st.slot ? 0 : 1] ?? null;
    if (other !== this.secId || this.secDirty) { this.secId = other; this.secDirty = false; this.paintSec(other); }
    if (other) { const a = P?.gun?.ammo?.[other] ?? ammoOf(other), k = a.mag + '/' + a.reserve; if (k !== this._sa) { this._sa = k; this.paintSec(other); } }
    this.secY = damp(this.secY, calm || !other ? -26 : 0, 9, dt); this.secG.position.y = Math.round(this.secY);
    this.swapping = st.switchP < 1;
  }
  swapIn(st, mag) { if (st.switchP >= 1 || mag.state !== 'insert') return false; mag.y = -70 + 70 * easeOut(clamp(st.switchP / 0.9)); if (st.switchP > 0.97) { mag.y = 0; mag.state = 'seated'; this.kick = 0.5; } return true; }
  setDrums(mag, reserve, snap) {
    const m = String(clamp(mag, 0, 99)).padStart(2, '0'), inf = reserve === Infinity, r = inf ? '000' : String(clamp(Math.floor(reserve), 0, 999)).padStart(3, '0');
    this.inf = inf; const go = (cur, tgt, s) => { for (let i = 0; i < s.length; i++) { const d = +s[i], c = Math.round(tgt[i]), cd = ((c % 10) + 10) % 10, delta = ((d - cd + 15) % 10) - 5; tgt[i] = c + delta; if (snap) cur[i] = tgt[i]; } };
    go(this.drumM, this.drumMT, m); go(this.drumR, this.drumRT, r); this.dirty = true;
  }
  paintLamp(state) {
    const f = this.lampF, g = f.g; g.clearRect(0, 0, 7, 7);
    const P = { off: ['#3a2c14', '#2a2010', '#4a3a1c'], amber: ['#ffb648', '#d98a2b', '#ffe0a0'], red: ['#e04034', '#a8261f', '#ff9a88'] }[state];
    g.fillStyle = C.void; g.fillRect(0, 0, 7, 7); g.fillStyle = '#646a6f'; g.fillRect(1, 1, 5, 1); g.fillRect(1, 1, 1, 5); g.fillStyle = '#2e3236'; g.fillRect(5, 2, 1, 4); g.fillRect(2, 5, 4, 1);
    g.fillStyle = P[1]; g.fillRect(2, 2, 3, 3); g.fillStyle = P[0]; g.fillRect(2, 2, 2, 2); g.fillStyle = P[2]; g.fillRect(2, 2, 1, 1); f.done();
  }
  drum(g, x, y, w, h, wheels, F, col, gap) {
    g.fillStyle = C.void; g.fillRect(x, y, w, h); g.fillStyle = '#131416'; g.fillRect(x + 1, y + 1, w - 2, h - 2);
    const period = F.h + 3, ix = x + 1 + Math.floor((w - 2 - digitsW(wheels.length, F, gap)) / 2), iy = y + 1 + Math.floor((h - 2 - F.h) / 2);
    g.save(); g.beginPath(); g.rect(x + 1, y + 1, w - 2, h - 2); g.clip();
    wheels.forEach((v, i) => {
      const fl = Math.floor(v), f = v - fl, d0 = ((fl % 10) + 10) % 10, d1 = (d0 + 1) % 10, off = Math.round(f * period), xx = ix + i * (F.w + gap);
      drawDigits(g, d0, xx, iy - off, col, F); drawDigits(g, d1, xx, iy - off + period, col, F);
      if (i) { g.fillStyle = '#0c0d0e'; g.fillRect(xx - 1 - (gap > 1 ? 0 : 0), y + 1, 1, h - 2); }
    });
    g.restore();
    // drum curvature: top + bottom rows fall into shadow, a dull glint across the upper third
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x + 1, y + 1, w - 2, 1); g.fillRect(x + 1, y + h - 2, w - 2, 1);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x + 1, y + 2, w - 2, 1);
    g.fillStyle = '#5f656a'; g.fillRect(x, y + h, w, 1); // window lip catches light below
  }
  paintHousing(st, out) {
    const f = this.hF, g = f.g, cur = this.cur; g.clearRect(0, 0, HW, HH); g.drawImage(this.hBase, 0, 0);
    // label-maker tape with the weapon name
    if (cur) { const name = cur.def.short || cur.def.name, t = pxText(name, C.ink, 'QuestSquare', 15), tw = t.width + 5;
      g.fillStyle = C.void; g.fillRect(4, 3, tw + 2, 11); g.fillStyle = C.tape; g.fillRect(5, 4, tw, 9); g.fillStyle = '#f6f1df'; g.fillRect(5, 4, tw, 1); g.fillStyle = C.tape2; g.fillRect(5, 12, tw, 1);
      g.fillStyle = C.tape2; g.fillRect(5 + tw - 1, 5, 1, 7); g.drawImage(t, 7, 5 + Math.max(0, Math.floor((7 - t.height) / 2))); cur.tapeDirty = false;
      // fire-mode stencil under the lamp
      const md = pxText({ auto: 'AUTO', semi: 'SEMI', pump: 'PUMP' }[cur.def.fire] || 'SEMI', '#8d9396', 'RuneMono', 12); g.drawImage(md, HW - 4 - md.width, 12); }
    const col = this._tone === 'red' ? '#e86a5a' : this._tone === 'amber' ? C.amber : '#e6e1d3';
    this.drum(g, 4, 15, 16, 12, this.drumM, DIG6, col, 1);
    drawDigits(g, '/', 22, 19, '#8d9396', DIG4);
    if (this.inf) { g.fillStyle = C.void; g.fillRect(28, 18, 17, 9); g.fillStyle = '#131416'; g.fillRect(29, 19, 15, 7); const s = SPRITES.inf; if (s) g.drawImage(s, 29 + Math.floor((15 - s.width) / 2), 19 + Math.floor((7 - s.height) / 2)); g.fillStyle = '#5f656a'; g.fillRect(28, 27, 17, 1); }
    else this.drum(g, 28, 18, 17, 9, this.drumR, DIG4, out ? '#e86a5a' : '#b4ae9e', 1);
    this.dirty = false; f.done();
  }
  paintSec(id) {
    const f = this.sF, g = f.g, W = 38, H = 12; g.clearRect(0, 0, W, H); g.drawImage(paintPlate(W, H, 'dark', 77, { screws: false }), 0, 0);
    const d = id && WEAPONS[id]; if (!d) { f.done(); return; }
    // keycap X
    g.fillStyle = C.void; g.fillRect(2, 2, 8, 8); g.fillStyle = '#f2eee3'; g.fillRect(3, 3, 6, 1); g.fillStyle = '#d8d2c2'; g.fillRect(3, 4, 6, 3); g.fillStyle = '#a39c89'; g.fillRect(3, 7, 6, 1); g.fillStyle = '#6f6a5c'; g.fillRect(3, 8, 6, 1);
    const xk = pxText('X', C.ink, 'RuneMono', 12); g.drawImage(xk, 4 + Math.floor((5 - xk.width) / 2), 4);
    const nm = pxText(d.short, '#b4ae9e', 'RuneMono', 12); g.drawImage(nm, 12, 3);
    const a = this.rig.hud.game?.player?.gun?.ammo?.[id] ?? ammoOf(id), s = d.reserveMax === Infinity ? String(a.mag) : `${a.mag}/${a.reserve}`;
    drawDigits(g, s, W - 3 - digitsW(s.length, DIG3, 1), 4, '#7c776b', DIG3, 1); f.done();
  }
  dispose() {}
}

// ================================================================ VITALS: specimen tube + shield VU + level plate + glucose LCD
const TUBE_H = 36;
class Vitals {
  constructor(rig) {
    this.rig = rig; const g = (this.g = new THREE.Group()); rig.scene.add(g);
    this.inner = new THREE.Group(); g.add(this.inner);
    // cradle with the HP LCD
    this.cF = new Face(20, 12); this.cBase = paintPlate(20, 12, 'steel', 12, { screws: false });
    const cr = slab(20, 12, 12, this.cF.t, { top: '#50565c', side: '#1c1e21' }); cr.position.set(0, 0, 4); this.inner.add(cr);
    // tube: glass hex prism + fluid + drain trail + bubbles + caps
    const cx = 10, cz = -2, base = 12;
    const glassGeo = hexPrism(6, TUBE_H, true);
    this.glass = new THREE.Mesh(glassGeo, new THREE.MeshLambertMaterial({ color: '#a9c8c2', transparent: true, opacity: 0.22, flatShading: true, side: THREE.DoubleSide, depthWrite: false }));
    this.glass.position.set(cx, base + TUBE_H / 2, cz); this.glass.renderOrder = 5;
    this.edges = new THREE.LineSegments(new THREE.EdgesGeometry(hexPrism(6, TUBE_H)), new THREE.LineBasicMaterial({ color: '#d8ebe6', transparent: true, opacity: 0.85 }));
    this.edges.position.copy(this.glass.position); this.edges.renderOrder = 6;
    this.fluidMat = new THREE.MeshLambertMaterial({ color: C.fluid, flatShading: true });
    this.fluid = new THREE.Mesh(hexPrism(4.9, 1), this.fluidMat); this.trailMat = new THREE.MeshLambertMaterial({ color: '#7a3a2a', flatShading: true, transparent: true, opacity: 0.7 });
    this.trail = new THREE.Mesh(hexPrism(4.6, 1), this.trailMat);
    this.inner.add(this.fluid, this.trail, this.glass, this.edges);
    this.bubbles = []; for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mb('#e2f7d0')); b.renderOrder = 4; this.inner.add(b); this.bubbles.push({ m: b, y: rand(0, 1), x: rand(-3, 3), sp: rand(5, 11) }); }
    const capM = lamb('#7d8387'), capT = new THREE.Mesh(hexPrism(7, 3), capM); capT.position.set(cx, base + TUBE_H + 1.5, cz); this.inner.add(capT);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), lamb('#5d6368')); valve.position.set(cx, base + TUBE_H + 4.5, cz); this.inner.add(valve);
    const capB = new THREE.Mesh(hexPrism(7, 2), capM); capB.position.set(cx, base + 1, cz); this.inner.add(capB);
    // low-HP warning lamp on the top cap
    this.ledF = new Face(5, 4); const led = slab(5, 4, 2, this.ledF.t, { top: '#646a6f', side: '#26292c' }); led.position.set(cx + 6, base + TUBE_H - 1, 4); this.inner.add(led);
    // graduated scale strip
    const scF = new Face(4, TUBE_H); { const s = scF.g; s.fillStyle = C.void; s.fillRect(0, 0, 4, TUBE_H); s.fillStyle = '#5d6368'; s.fillRect(0, 1, 3, TUBE_H - 2); s.fillStyle = '#7d8387'; s.fillRect(0, 1, 3, 1);
      for (let k = 0; k <= 8; k++) { const y = TUBE_H - 2 - Math.round((k / 8) * (TUBE_H - 4)); s.fillStyle = C.void; s.fillRect(0, y, k % 2 ? 1 : 2, 1); } scF.done(); }
    const scale = slab(4, TUBE_H, 2, scF.t, { top: '#7d8387', side: '#2e3236' }); scale.position.set(cx + 8, base, 4); this.inner.add(scale);
    // shield VU meter, level plate, glucose LCD
    this.vuF = new Face(30, 19); this.vuBase = this.paintVuBase(); const vu = slab(30, 19, 6, this.vuF.t, { top: '#50565c', side: '#1c1e21' }); vu.position.set(25, 30, 4); this.inner.add(vu);
    this.lvF = new Face(30, 12); this.lvBase = paintPlate(30, 12, 'light', 21, { screws: false }); const lv = slab(30, 12, 4, this.lvF.t, { top: '#7d8387', side: '#2e3236' }); lv.position.set(25, 16, 4); this.inner.add(lv);
    this.gluF = new Face(30, 11); this.gluBase = paintPlate(30, 11, 'dark', 23, { screws: false }); this.gluG = new THREE.Group(); this.inner.add(this.gluG);
    const gl = slab(30, 11, 4, this.gluF.t, { top: '#43484d', side: '#1a1c1f' }); gl.position.set(25, 3, 4); this.gluG.add(gl);
    this.v = 1; this.trailV = 1; this.hold = 0; this.lastPct = 1; this.needle = 0; this.nv = 0; this.sv = 1; this.shake = 0; this.lv = null; this.lvFlash = 0;
    this.dirtyAll();
  }
  dirtyAll() { this.hpDirty = this.lvDirty = this.gluDirty = true; this._hp = null; }
  place() { this.g.position.set(8, 5, 0); }
  paintVuBase() {
    const W = 30, H = 19, c = paintPlate(W, H, 'steel', 31, { screws: false }), g = c.getContext('2d');
    // face window
    g.fillStyle = C.void; g.fillRect(2, 2, W - 4, H - 7); g.fillStyle = '#ddd6c4'; g.fillRect(3, 3, W - 6, H - 9); g.fillStyle = '#c9c1ad'; g.fillRect(3, H - 7, W - 6, 1);
    // arc scale: pivot under the face; red zone at the low end
    const px = 15, py = 19, R = 11;
    for (let k = 0; k <= 10; k++) { const a = (-50 + k * 10) * Math.PI / 180, x = Math.round(px + Math.sin(a) * R), y = Math.round(py - Math.cos(a) * R); g.fillStyle = k < 3 ? C.alarm : C.ink; g.fillRect(x, y, 1, 1); if (k % 5 === 0) { const x2 = Math.round(px + Math.sin(a) * (R - 2)), y2 = Math.round(py - Math.cos(a) * (R - 2)); g.fillRect(x2, y2, 1, 1); } }
    for (let s = -48; s <= 48; s += 3) { const a = s * Math.PI / 180, x = Math.round(px + Math.sin(a) * (R + 1)), y = Math.round(py - Math.cos(a) * (R + 1)); g.fillStyle = s < -22 ? '#b04030' : '#55524a'; g.fillRect(x, y, 1, 1); }
    // cover strip with stencil
    g.fillStyle = C.void; g.fillRect(2, H - 6, W - 4, 1); const t = pxText('SHLD', '#b4ae9e', 'RuneMono', 12); g.drawImage(t, 4, H - 5 + Math.floor((4 - t.height) / 2) + 0);
    return c;
  }
  paintVu(P) {
    const f = this.vuF, g = f.g, W = 30, H = 19; g.clearRect(0, 0, W, H); g.drawImage(this.vuBase, 0, 0);
    const a = (-50 + this.needle * 100) * Math.PI / 180, px = 15, py = 19; g.save(); g.beginPath(); g.rect(3, 3, W - 6, H - 9); g.clip();
    // Bresenham needle
    let x0 = px, y0 = py; const x1 = Math.round(px + Math.sin(a) * 12), y1 = Math.round(py - Math.cos(a) * 12), dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let err = dx + dy;
    for (let i = 0; i < 40; i++) { g.fillStyle = y0 < py - 9 ? C.alarm : C.ink; g.fillRect(x0, y0, 1, 1); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    g.restore();
    // status lamp (green raised, red broken)
    const br = P.shield?.broken, up = P.shield?.up, on = br ? Math.floor(this.rig.t * 6) % 2 === 0 : up;
    g.fillStyle = C.void; g.fillRect(W - 8, H - 5, 4, 3); g.fillStyle = on ? (br ? '#e04034' : '#8fd65a') : '#2a2d22'; g.fillRect(W - 7, H - 4, 2, 1);
    f.done();
  }
  update(dt, P, calm) {
    const pct = clamp(P.hp / P.maxHp), shMax = P.st?.shieldMax || 100;
    if (pct < this.lastPct - 0.001) { this.hold = 0.55; this.shake = 0.28; }
    this.lastPct = pct; this.v = damp(this.v, pct, 12, dt); this.hold = Math.max(0, this.hold - dt); if (this.hold <= 0) this.trailV = damp(this.trailV, this.v, 3, dt); if (this.trailV < this.v) this.trailV = this.v;
    // fluid colour by state
    const stt = P.bulkT > 0 ? 'bulk' : P.poison > 0 ? 'sick' : pct < 0.3 ? 'low' : 'ok';
    const blink = stt === 'low' && Math.floor(this.rig.t * 3) % 2 === 0, col = { ok: C.fluid, low: blink ? '#e04a3a' : '#b0302a', bulk: '#e8b048', sick: '#c4d046' }[stt];
    if (col !== this._fc) { this._fc = col; this.fluidMat.color.set(col); }
    const base = 12 + 2, inner = TUBE_H - 3, fh = Math.max(0.01, this.v * inner), th = Math.max(0.01, (this.trailV - this.v) * inner);
    this.fluid.scale.y = fh; this.fluid.position.set(10, base + fh / 2, -2); this.fluid.visible = this.v > 0.005;
    this.trail.scale.y = th; this.trail.position.set(10, base + fh + th / 2, -2); this.trail.visible = th > 0.5;
    for (const b of this.bubbles) { b.y += (b.sp * dt) / Math.max(4, fh); if (b.y > 1) { b.y = 0; b.x = Math.round(rand(-3, 3)); } const y = base + b.y * (fh - 1); b.m.visible = fh > 3 && b.y < 0.96; b.m.position.set(10 + b.x, Math.round(y), 0); }
    this.shake = Math.max(0, this.shake - dt); this.inner.position.x = this.shake > 0 ? (Math.floor(this.rig.t * 36) % 2 ? 1 : -1) : 0;
    // LCD + LED
    const hpTxt = String(Math.max(0, Math.ceil(P.hp))); const ledOn = stt === 'low' && blink;
    if (hpTxt !== this._hp || stt !== this._stt || ledOn !== this._led) { this._hp = hpTxt; this._stt = stt; this._led = ledOn; this.paintLcd(hpTxt, stt); this.paintLed(ledOn); }
    // shield needle: sprung, overshoots like a real movement
    const sv = P.shield?.broken ? 0 : P.shield ? clamp(P.shield.val / shMax) : 0, tgt = P.shield?.broken ? 0.02 * Math.sin(this.rig.t * 40) : sv;
    this.nv += ((tgt - this.needle) * 160 - this.nv * 14) * dt; this.needle = clamp(this.needle + this.nv * dt, -0.04, 1.04);
    const nk = Math.round(this.needle * 100) + (P.shield?.broken ? 'b' + (Math.floor(this.rig.t * 6) % 2) : P.shield?.up ? 'u' : '');
    if (nk !== this._nk) { this._nk = nk; this.paintVu(P); }
    // level plate + EXP lamps
    const ef = clamp(S.exp / expFor(S.level)), lit = Math.floor(ef * 10 + 1e-6);
    if (S.level !== this.lv) { if (this.lv != null) this.lvFlash = 1.2; this.lv = S.level; this.lvDirty = true; }
    this.lvFlash = Math.max(0, this.lvFlash - dt); const lk = lit + '|' + (this.lvFlash > 0 ? Math.floor(this.lvFlash * 8) % 2 : 'n');
    if (lk !== this._lk || this.lvDirty) { this._lk = lk; this.lvDirty = false; this.paintLv(lit); }
    if (S.glucose !== this._glu || this.gluDirty) { this._glu = S.glucose; this.gluDirty = false; this.paintGlu(); }
  }
  paintLcd(txt, stt) {
    const f = this.cF, g = f.g; g.clearRect(0, 0, 20, 12); g.drawImage(this.cBase, 0, 0);
    g.fillStyle = C.void; g.fillRect(2, 2, 16, 9); g.fillStyle = C.crtBg; g.fillRect(3, 3, 14, 7);
    const col = stt === 'low' ? '#e86a5a' : C.crt, s = txt.slice(-3); g.fillStyle = '#0f2a18'; drawDigits(g, '888'.slice(0, 3), 3 + Math.floor((14 - digitsW(3, DIG4)) / 2), 3, '#0d2416', DIG4);
    drawDigits(g, s.padStart(3, ' '), 3 + Math.floor((14 - digitsW(3, DIG4)) / 2), 3, col, DIG4); g.fillStyle = '#5f656a'; g.fillRect(2, 11, 16, 1); f.done();
  }
  paintLed(on) { const f = this.ledF, g = f.g; g.fillStyle = C.void; g.fillRect(0, 0, 5, 4); g.fillStyle = on ? '#e04034' : '#3a1a16'; g.fillRect(1, 1, 3, 2); if (on) { g.fillStyle = '#ff9a88'; g.fillRect(1, 1, 1, 1); } f.done(); }
  paintLv(lit) {
    const f = this.lvF, g = f.g, W = 30; g.clearRect(0, 0, W, 12); g.drawImage(this.lvBase, 0, 0);
    const t = pxText('LV', '#1d1c18', 'RuneMono', 12); g.drawImage(t, 3, 2); drawDigits(g, String(S.level).padStart(2, '0'), 3 + t.width + 2, 2, '#1d1c18', DIG4);
    // EXP lamps (10)
    const fl = this.lvFlash > 0 && Math.floor(this.lvFlash * 8) % 2;
    for (let i = 0; i < 10; i++) { const x = 3 + i * 2 + Math.floor(i / 5); g.fillStyle = C.void; g.fillRect(x, 8, 2, 2); g.fillStyle = fl ? '#ffe0a0' : i < lit ? C.amber : '#3a3326'; g.fillRect(x, 8, 1, 1); }
    const st = pxText('EXP', '#2e3236', 'RuneMono', 12); g.drawImage(st, W - 3 - st.width, 2); f.done();
  }
  paintGlu() {
    const f = this.gluF, g = f.g, W = 30; g.clearRect(0, 0, W, 11); g.drawImage(this.gluBase, 0, 0);
    g.fillStyle = C.void; g.fillRect(2, 2, W - 4, 8); g.fillStyle = C.amberBg; g.fillRect(3, 3, W - 6, 6);
    // sugar cube glyph
    g.fillStyle = '#ffe0a0'; g.fillRect(4, 4, 4, 1); g.fillStyle = C.amber; g.fillRect(4, 5, 3, 3); g.fillStyle = C.amber2; g.fillRect(7, 5, 1, 3);
    const v = String(clamp(S.glucose | 0, 0, 99999)), s = v.length > 4 ? v : v.padStart(4, '0');
    drawDigits(g, '8'.repeat(s.length), W - 4 - digitsW(s.length, DIG4) + 0, 3 - 1 + 1, '#2a1a08', DIG4);
    drawDigits(g, s, W - 4 - digitsW(s.length, DIG4), 3, C.amber, DIG4); f.done();
  }
}

// ================================================================ VIAL RACK (abilities)
const VIALCOL = { bulk_up: '#e0a040', poison_spit: '#9de06a', corkscrew_drill: '#9fb4c0', toxic_cyclone: '#7cc85a', iron_fist: '#b9bdbd', spore_cloud: '#b8b060', phage_swarm: '#c08a70', mite_pounce: '#c87a50' };
class VialRack {
  constructor(rig) {
    this.rig = rig; const g = (this.g = new THREE.Group()); rig.scene.add(g); this.y = -40; this.dirty = true;
    this.shF = new Face(36, 9); const shelf = slab(36, 9, 14, this.shF.t, { top: '#50565c', side: '#1c1e21' }); shelf.position.set(0, 0, 6); g.add(shelf);
    this.rlF = new Face(36, 5); const rail = slab(36, 5, 2, this.rlF.t, { top: '#7d8387', side: '#2e3236' }); rail.position.set(0, 13, 8); g.add(rail);
    this.vials = [0, 1, 2].map((i) => {
      const x = 6 + i * 12, grp = new THREE.Group(); grp.position.set(x, 9, -1); g.add(grp);
      const glass = new THREE.Mesh(hexPrism(3, 16, true), new THREE.MeshLambertMaterial({ color: '#a9c8c2', transparent: true, opacity: 0.22, flatShading: true, side: THREE.DoubleSide, depthWrite: false })); glass.position.y = 8; glass.renderOrder = 5;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(hexPrism(3, 16)), new THREE.LineBasicMaterial({ color: '#d8ebe6', transparent: true, opacity: 0.8 })); edges.position.y = 8; edges.renderOrder = 6;
      const fm = new THREE.MeshLambertMaterial({ color: '#9de06a', flatShading: true }), fluid = new THREE.Mesh(hexPrism(2.4, 1), fm);
      const stopper = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 5), lamb('#3a3530')); stopper.position.y = 17.5;
      const plug = new THREE.Mesh(hexPrism(3.4, 3), lamb('#5d6368')); plug.position.y = 1.5;
      grp.add(fluid, glass, edges, stopper, plug);
      return { grp, glass, edges, fluid, fm, stopper, plug, id: undefined, lv: 1, was: 0, flash: 0 };
    });
  }
  place(W) { this.g.position.x = 8 + 58; }
  update(dt, P, calm) {
    const sl = slots(); let any = false;
    for (const [i, V] of this.vials.entries()) {
      const locked = i >= sl.active, id = locked ? null : S.equipped.active[i], def = id && MUTATIONS[id];
      if (id !== V.id || locked !== V.locked) { V.id = id; V.locked = locked; this.dirty = true; V.fm.color.set(mute(VIALCOL[id] || '#9de06a', 0.15)); }
      V.glass.visible = V.edges.visible = V.stopper.visible = !locked; V.plug.visible = true;
      if (!def) { V.fluid.visible = false; V.ready = false; continue; } any = true;
      const left = P.cds?.[id] || 0, max = (def.cd || 1) * (1 - (P.st?.cdr || 0)), lv = clamp(1 - left / Math.max(0.01, max));
      if (left <= 0 && V.was > 0) V.flash = 0.5; V.was = left; V.flash = Math.max(0, V.flash - dt);
      V.lv = damp(V.lv, lv, 14, dt); const h = Math.max(0.3, V.lv * 13); V.fluid.visible = true; V.fluid.scale.y = h; V.fluid.position.y = 1.5 + h / 2 + 1;
      const ready = left <= 0, on = id === 'bulk_up' && P.bulkT > 0, st = on ? 'on' + (Math.floor(this.rig.t * 6) % 2) : ready ? (V.flash > 0 ? 'f' + (Math.floor(V.flash * 10) % 2) : 'r') : 'c';
      if (st !== V.st) { V.st = st; this.dirty = true; }
      const hot = ready && V.flash > 0 && Math.floor(V.flash * 10) % 2 === 0; V.fm.emissive?.set(hot ? '#3a4a20' : '#000000');
    }
    if (this.dirty) { this.dirty = false; this.paint(); }
    this.y = damp(this.y, calm || !any ? -40 : 0, 9, dt); this.g.position.y = Math.round(5 + this.y); this.g.visible = this.y > -39;
  }
  paint() {
    const f = this.shF, g = f.g, W = 36; g.clearRect(0, 0, W, 9); g.drawImage(paintPlate(W, 9, 'steel', 51, { screws: false }), 0, 0);
    const keys = ['Q', '2', '3'];
    this.vials.forEach((V, i) => { if (V.locked) return; const x = 6 + i * 12, t = pxText(keys[i], C.ink, 'RuneMono', 12), tw = 7; g.fillStyle = C.void; g.fillRect(x - 4, 2, tw + 2, 7); g.fillStyle = C.tape; g.fillRect(x - 3, 3, tw, 5); g.fillStyle = '#f6f1df'; g.fillRect(x - 3, 3, tw, 1); g.drawImage(t, x - 3 + Math.floor((tw - t.width) / 2), 3 + Math.floor((5 - t.height) / 2)); });
    f.done();
    const r = this.rlF, rg = r.g; rg.clearRect(0, 0, W, 5); rg.drawImage(paintPlate(W, 5, 'light', 53, { screws: false, cham: 1 }), 0, 0);
    this.vials.forEach((V, i) => { const x = 6 + i * 12; rg.fillStyle = C.void; rg.fillRect(x - 1, 1, 3, 3); const s = V.st || 'c', on = V.id && !V.locked && (s === 'r' || s === 'f0' || s === 'on0'); rg.fillStyle = !V.id || V.locked ? '#2a2d31' : s.startsWith('on') ? (on ? C.amber : '#5a3a12') : on ? '#8fd65a' : s === 'f1' ? '#2a3a1e' : '#3a2a12'; rg.fillRect(x, 2, 1, 1); });
    r.done();
  }
}

// ================================================================ gun sprites (pause dossier, notes, loadout)
const SS = 4;
let GR = null, failed = false;
const cache = new Map();
const v3 = new THREE.Vector3();
function renderer(w, h) {
  if (failed) return null;
  if (!GR) {
    try {
      const c = document.createElement('canvas');
      GR = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      GR.setPixelRatio(1); GR.outputColorSpace = THREE.SRGBColorSpace; GR.toneMapping = THREE.NoToneMapping; GR.setClearColor(0x000000, 0);
    } catch (e) { failed = true; console.warn('gun studio: no WebGL', e); return null; }
  }
  if (GR.domElement.width !== w || GR.domElement.height !== h) GR.setSize(w, h, false);
  return GR;
}
/** pixel sprite of a gun. opts: { w, h } art-px box (default 84 × 30), yaw (3/4 turn) */
export function gunSprite(id, look = S.look, { w = 84, h = 30, yaw = 0.42 } = {}) {
  const key = `${id}|${look ? Object.values(look).join(',') : ''}|${w}x${h}|${yaw}`;
  let c = cache.get(key); if (c) return c;
  try { c = bake(id, look, w, h, yaw); } catch (e) { console.warn('gunSprite', id, e); c = null; }
  if (!c) c = fallback(id, w, h);
  cache.set(key, c); if (cache.size > 48) cache.delete(cache.keys().next().value); return c;
}
export function clearGunSprites() { cache.clear(); }
function bake(id, look, W, H, yaw) {
  const r = renderer(W * SS, H * SS); if (!r) return null;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xf2eee6, 0x2a2622, 1.7));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6); key.position.set(2, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xc8ccd0, 1.2); rim.position.set(-4, 2, -5); scene.add(rim);
  const gun = buildGun(id, look); const root = new THREE.Group(); root.add(gun); scene.add(root);
  root.rotation.set(0.16, -yaw, 0.04); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gun); if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const pad = 1.1, aspect = W / H; let hw = (size.x * pad) / 2, hh = (size.y * pad) / 2; if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 100); cam.position.set(ctr.x, ctr.y, ctr.z + 20); cam.lookAt(ctr);
  r.clear(); r.render(scene, cam);
  const c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, W, H);
  const id2 = g.getImageData(0, 0, W, H), d = id2.data, on = new Uint8Array(W * H), q = (v) => Math.round((v / 255) * 11) * (255 / 11);
  for (let k = 0; k < W * H; k++) { if (d[k * 4 + 3] > 90) { on[k] = 1; for (let j = 0; j < 3; j++) d[k * 4 + j] = q(d[k * 4 + j]); d[k * 4 + 3] = 255; } else d[k * 4 + 3] = 0; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (!on[k]) continue; const e = (X, Y) => X < 0 || Y < 0 || X >= W || Y >= H || !on[Y * W + X];
    if (e(x, y + 1) || e(x + 1, y)) { d[k * 4] *= 0.45; d[k * 4 + 1] *= 0.45; d[k * 4 + 2] *= 0.45; }
    else if (e(x, y - 1)) { d[k * 4] = Math.min(255, d[k * 4] * 1.2 + 28); d[k * 4 + 1] = Math.min(255, d[k * 4 + 1] * 1.2 + 26); d[k * 4 + 2] = Math.min(255, d[k * 4 + 2] * 1.2 + 24); }
  }
  g.putImageData(id2, 0, 0);
  const out = outline(c, C.void);
  const mz = gun.userData?.muzzle; if (mz) { mz.getWorldPosition(v3); v3.project(cam); out.muzzle = { x: Math.round((v3.x * 0.5 + 0.5) * W) + 1, y: Math.round((-v3.y * 0.5 + 0.5) * H) + 1 }; }
  else out.muzzle = { x: W, y: Math.round(H * 0.4) };
  r.renderLists.dispose();
  return out;
}
function fallback(id, W, H) {
  const w = WEAPONS[id] || WEAPONS.ab_rifle, rp = ramp(w.color), c = cv(W, H), g = c.getContext('2d');
  const L = Math.round(W * ({ SIDEARM: 0.45, SMG: 0.65, RIFLE: 0.85, SHOTGUN: 0.85, MARKSMAN: 0.98, LAUNCHER: 0.8 }[w.cls] || 0.8)), x0 = Math.round((W - L) / 2), y0 = Math.round(H * 0.3);
  g.fillStyle = '#2a2c30'; g.fillRect(x0, y0, L, 6); g.fillRect(x0 + 4, y0 + 6, 5, 9); g.fillRect(x0 + Math.round(L * 0.45), y0 + 6, 4, 8);
  g.fillStyle = rp.c; g.fillRect(x0 + 10, y0 + 1, Math.round(L * 0.55), 2); g.fillStyle = '#4b5056'; g.fillRect(x0, y0, L, 1);
  const out = outline(c, C.void); out.muzzle = { x: x0 + L + 1, y: y0 + 3 }; return out;
}
export const gunColor = (id) => hex((WEAPONS[id] || WEAPONS.ab_rifle).color);
