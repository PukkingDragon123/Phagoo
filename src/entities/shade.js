// SHADE HUSK (Hollow-Knight shade): when PHAGOO pops, all carried glucose stays behind in a dark, hollow copy of his cell —
// low-poly ink body, pale eyes, his own helmet as a black silhouette. Swim back and pop it to get the glucose back; die
// again first and it is gone for good. It drifts after you and lunges (telegraphed: it swells + its eyes flare) for 1 mask.
// Spawned by game.populate() when S.shade.room === the room. Recovering emits bus 'shade:recover' {glucose}.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { particles } from '../gfx/particles.js';
import { shockwave, screenFlash } from '../gfx/fx.js';
import { helmetGear } from '../gfx/gear.js';
import { engine } from '../core/engine.js';
import { S, bus, save } from '../game/state.js';
import { clamp, damp, rand, TAU } from '../core/math.js';

const INK = 0x1b1924, RIM = 0xd9d4e6, EYE = 0xf4f1ff;
let _mats = null;
const mats = () => (_mats ||= {
  body: new THREE.MeshLambertMaterial({ color: INK, flatShading: true, emissive: 0x0d0b14 }),
  rim: new THREE.MeshBasicMaterial({ color: RIM, side: THREE.BackSide, transparent: true, opacity: 0.55, depthWrite: false }),
  helm: new THREE.MeshLambertMaterial({ color: 0x121019, flatShading: true }),
  eye: new THREE.MeshBasicMaterial({ color: EYE, toneMapped: false }),
});

export class Husk extends Entity {
  constructor(game, x, y, glucose) {
    super(game, x, y, 0.62);
    this.team = 'enemy'; this.isHusk = true; this.glucose = glucose; this.maxHp = this.hp = 36; this.dmg = 1; this.mass = 1.4; this.drag = 3; this.flowK = 0.15;
    this.home = [x, y]; this.t = rand(0, 9); this.state = 'idle'; this.atkCd = 2.2; this.flashT = 0; this.sq = 0; this.def = { name: 'Your Husk' };
    const M = mats(), g = (this.model = new THREE.Group());
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), M.body); g.add(body); this.body = body;
    const rim = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 1), M.rim); g.add(rim); this.rim = rim; // pale toon outline
    this.eyes = [-1, 1].map((s) => { const e = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.17, 0.04), M.eye); e.position.set(s * 0.17, 0.06, 0.58); g.add(e); return e; });
    try { // PHAGOO's own helmet, blacked out into a silhouette
      const hl = helmetGear(S.look?.helmet || 'helmet', S.look?.camo || 'olive');
      hl.traverse((o) => { if (o.isMesh) { o.material = M.helm; o.castShadow = false; } });
      hl.scale.setScalar(0.6); hl.position.set(0, 0.3, 0.02); g.add(hl); this.helm = hl;
    } catch { /* no gear: bare husk */ }
    this.light = new THREE.PointLight(0xb8b0d8, 3, 4, 2); this.light.position.set(0, 0, 1.2); g.add(this.light);
    this.obj.add(g); game.scene.add(this.obj); this.sync();
  }
  update(dt) {
    this.t += dt; this.atkCd -= dt; this.flashT = Math.max(0, this.flashT - dt); this.sq = damp(this.sq, 0, 8, dt);
    const g = this.game, P = g.player, dx = P ? P.x - this.x : 0, dy = P ? P.y - this.y : 0, d = Math.hypot(dx, dy) || 1, near = P && !P.dead && d < 8.5 && !g.cutscene;
    if (this.state === 'wind') {
      this.vx *= 0.85; this.vy *= 0.85; this.sq = -0.25 * clamp((this.t - this.wind0) / 0.55);
      if (this.t - this.wind0 > 0.55) { this.state = 'lunge'; this.lunge0 = this.t; const a = Math.atan2(dy, dx); this.ldir = [Math.cos(a), Math.sin(a)]; this.vx = this.ldir[0] * 12; this.vy = this.ldir[1] * 12; g.sfx('dash', { pitch: 0.55, vol: 0.6 }); }
    } else if (this.state === 'lunge') {
      if (Math.random() < 0.7) particles.spawn('smoke', { x: this.x, y: this.y, z: 0.2, vx: -this.vx * 0.1, vy: -this.vy * 0.1, life: 0.4, size: 0.5, size1: 0.9, color: 0x2a2636, alpha: 0.6 });
      if (P && !P.dead && d < this.r + P.r * 0.9) P.takeHit({ dmg: 10, masks: 1, kx: dx / d, ky: dy / d, knock: 10, from: [this.x, this.y] }, this);
      if (this.t - this.lunge0 > 0.45) { this.state = 'idle'; this.atkCd = rand(1.8, 2.6); }
    } else {
      // drift: hover at home, lean toward PHAGOO when he's close
      const tx = near ? P.x - (dx / d) * 2.6 : this.home[0] + Math.sin(this.t * 0.6) * 0.8, ty = near ? P.y - (dy / d) * 2.6 : this.home[1] + Math.cos(this.t * 0.8) * 0.5;
      this.vx += (tx - this.x) * dt * (near ? 2.2 : 0.9); this.vy += (ty - this.y) * dt * (near ? 2.2 : 0.9);
      if (near && this.atkCd <= 0 && d < 6.5) { this.state = 'wind'; this.wind0 = this.t; g.sfx('enemy_alert', { pitch: 0.45, vol: 0.5 }); }
    }
    if (Math.random() < dt * 7) particles.spawn('smoke', { x: this.x + rand(-0.4, 0.4), y: this.y + rand(-0.2, 0.5), z: rand(-0.2, 0.3), vy: rand(0.3, 0.8), life: 1.1, size: 0.35, size1: 0.8, color: 0x26222f, alpha: 0.55 });
    if (Math.random() < dt * 2) particles.spawn('sparkle', { x: this.x + rand(-0.5, 0.5), y: this.y + rand(-0.5, 0.5), z: 0.9, life: 0.5, size: 0.22, add: true, color: 0xfff0b0 }); // glints of the glucose inside
    this.physics(dt);
    // look
    const wind = this.state === 'wind', bob = Math.sin(this.t * 2.2) * 0.08, s = 1 + this.sq;
    this.model.position.y = bob; this.model.scale.set(s * (wind ? 1 + Math.sin(this.t * 50) * 0.03 : 1), 2 - s, 1);
    this.model.rotation.z = Math.sin(this.t * 1.1) * 0.08 + (wind ? Math.sin(this.t * 40) * 0.06 : 0);
    const look = P ? clamp(dx / 6, -1, 1) : 0; for (const e of this.eyes) { e.position.x = Math.sign(e.position.x) * 0.17 + look * 0.09; e.scale.y = wind ? 1.5 : this.flashT > 0 ? 0.4 : 1; }
    this.mats = mats(); this.mats.rim.opacity = 0.4 + (wind ? 0.45 : 0) + this.flashT * 2;
    this.light.intensity = 2.5 + (wind ? 5 : 0) + Math.sin(this.t * 3) * 0.6;
    this.sync();
  }
  takeHit(h, src) {
    if (!this.alive) return false;
    const P = this.game.player; if (!src || src !== P) return false; // only PHAGOO can pop his own husk (no acid pools, no stray germ spit)
    this.hp -= h.dmg; this.flashT = 0.12; this.sq = 0.3;
    const kx = h.radial ? this.x - (h.from?.[0] ?? this.x) : h.kx ?? 0, ky = h.radial ? this.y - (h.from?.[1] ?? this.y) : h.ky ?? 0, kl = Math.hypot(kx, ky) || 1;
    this.vx += (kx / kl) * (h.knock ?? 5) * 0.5; this.vy += (ky / kl) * (h.knock ?? 5) * 0.5; if (this.state === 'wind' && h.heavy) this.state = 'idle';
    particles.burst('smoke', this.x, this.y, 5, { speed: [2, 5], life: 0.45, size: 0.35, size1: 0.8, color: 0x2a2636, alpha: 0.7 });
    particles.burst('sparkle', this.x, this.y, 3, { speed: [2, 5], life: 0.35, size: 0.26, add: true, color: 0xfff0b0 });
    this.game.sfx('membrane_tear', { pitch: rand(0.6, 0.75), vol: 0.45 }); this.game.damageNumber?.(this.x, this.y + this.r, h.dmg, h.heavy);
    if (this.hp <= 0) this.pop();
    return true;
  }
  pop() {
    if (!this.alive) return; const g = this.game, P = g.player, n = this.glucose;
    S.shade = null; S.glucose += n; bus.emit('glucose', n); bus.emit('stats'); bus.emit('shade:recover', { glucose: n });
    g.sfx('shade_pop'); engine.freeze(0.12); engine.shake(0.45); screenFlash('#fff6dc', 0.25, 0.25);
    shockwave(g.scene, this.x, this.y, 0.3, 3.2, 0.45, 0xfff0c0); shockwave(g.scene, this.x, this.y, 0.2, 2.2, 0.35, 0xffffff, 0.3);
    particles.burst('shard', this.x, this.y, 18, { speed: [4, 10], life: 0.7, size: 0.4, color: 0x2a2636, spin: true, grav: -7 });
    particles.burst('smoke', this.x, this.y, 12, { speed: [1, 4], life: 1, size: 0.6, size1: 1.4, color: 0x2a2636, alpha: 0.6 });
    // the glucose streams back into PHAGOO
    if (P) for (let i = 0; i < 16; i++) { const a = rand(0, TAU), s = rand(3, 7); particles.spawn('sparkle', { x: this.x, y: this.y, z: 1, vx: Math.cos(a) * s + (P.x - this.x) * 1.4, vy: Math.sin(a) * s + (P.y - this.y) * 1.4, life: 0.6, size: 0.34, add: true, drag: 2, color: 0xffe28a }); }
    g.floatText(this.x, this.y + 1.1, `+${n} GLUCOSE`, '#ffe08a', { big: true });
    g.removeEntity(this); save();
  }
  dispose() { this.obj.parent?.remove(this.obj); }
}
