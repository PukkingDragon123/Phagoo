// Game manager: rooms, entities, combat resolution, abilities, transitions, death (shade husk) & benches (nurse checkpoints).
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { Room, THEMES } from '../world/level.js';
import { ROOMS } from '../world/rooms.js';
import { BloodFlow } from '../gfx/bloodflow.js';
import { particles } from '../gfx/particles.js';
import { updateFx, clearFx, shockwave, glowBall, screenFlash } from '../gfx/fx.js';
import { shared } from '../gfx/materials.js';
import { Player } from '../entities/player.js';
import { Enemy, Projectile } from '../entities/enemies.js';
import { GlucoseBlock, Pickup, Blocker, MemoryBubble, AirBubble } from '../entities/props.js';
import { Nurse } from '../entities/npc.js';
import { Dialogue } from './dialogue.js';
import { S, stats, bus, save, trophy, settings } from './state.js';
import { SKILL_INFO } from './data.js';
import { Husk } from '../entities/shade.js';
import { clamp, rand, TAU, damp, lerp, ease } from '../core/math.js';
import audio from '../audio/audio.js';
import { initGunFx, updateGunFx, clearGunFx } from './gun.js';

const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), mv = new THREE.Vector2(), hitP = new THREE.Vector3();
function segDist(px, py, x0, y0, x1, y1) { const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-6; const t = clamp(((px - x0) * dx + (py - y0) * dy) / l2); const qx = x0 + dx * t, qy = y0 + dy * t; return [Math.hypot(px - qx, py - qy), qx, qy]; }

export class Game {
  constructor(ui) {
    this.ui = ui; this.scene = engine.scene; this.entities = []; this.room = null; this.flow = null; this.player = null;
    this.cutscene = false; this.paused = false; this.mood = 'neutral'; this.busy = false; this.roomCache = {}; this.story = null;
    this.dialogue = new Dialogue(ui.root, this); this.hud = null; this.transitioning = false; this.beatT = 0; this.abilities = {}; this.gone = {};
    particles.init(this.scene); initGunFx(this.scene);
    this.offUpdate = engine.on((dt, raw) => this.update(dt, raw));
    this.offSkill = bus.on('skill', (id) => this.onSkill(id));
    try { Object.defineProperty(window, '__S', { get: () => S, configurable: true }); } catch {} // debug/test hook
  }
  // ---- audio wrappers ----
  sfx(n, o) { try { audio.play(SFX_ALIAS[n] ?? n, o); } catch {} }
  loop(n) { try { return audio.loop(n); } catch { return null; } }
  music(m, o) { try { audio.music(m, o); } catch {} }
  amb(a, o) { try { audio.ambience(a, o); } catch {} }
  voice(c, t) { try { return audio.voice(c, t); } catch { return t.length * 0.04; } }
  // ---- UI wrappers ----
  floatText(x, y, t, c, o) { this.dialogue.float(x, y, t, c, o); }
  damageNumber(x, y, n, h) { if (this.numSink) return this.numSink(x, y, n, h); this.dialogue.number(x, y, n, h); } // gun.js merges pellet/SMG streams via numSink
  speedLines(a) { this.hud?.speedLines(a); }
  damageFlash() { this.hud?.damageFlash(); }
  prompt(kind, target) { this.hud?.setPrompt(kind, target); }
  say(sp, t, o) { return this.dialogue.say(sp, t, o); }
  choose(sp, opts, o) { return this.dialogue.choose(sp, opts, o); }
  bark(sp, t, o) { this.dialogue.bark(sp, t, o); }
  wait(s) { return new Promise((r) => { let t = 0; const off = engine.on((dt, raw) => { t += raw; if (t >= s) { off(); r(); } }); }); }
  waitUntil(f) { return new Promise((r) => { const off = engine.on(() => { if (f()) { off(); r(); } }); }); }
  // ---- coordinates ----
  mouseWorld() {
    mv.set(input.mouse.nx, input.mouse.ny); ray.setFromCamera(mv, engine.camera);
    if (ray.ray.intersectPlane(plane, hitP)) return hitP; return hitP.set(this.player?.x ?? 0, this.player?.y ?? 0, 0);
  }
  // ---- rooms ----
  async loadRoom(id, door = null, o = {}) {
    const def = ROOMS[id]; if (!def) { console.warn('no room', id); return; }
    if (!o.instant) await this.hud?.transition(true, o.wipe);
    // clean old
    for (const e of [...this.entities]) if (e !== this.player) this.removeEntity(e);
    this.entities = this.player ? [this.player] : [];
    this.flow?.dispose(); this.flow = null; particles.clear(); clearFx(); clearGunFx(); this.dialogue.clear();
    this.room?.dispose(this.scene); this.acidY = null; this.rs = null; if (this.hud?.bossRef) this.hud.bossBar(null);
    const room = (this.room = new Room(def)); room.build(this.scene);
    const T = room.theme; this.scene.fog.color.set(T.fog); this.scene.fog.density = def.fogD ?? T.fogD; this.scene.background.set(T.bg);
    engine.hemi.color.set(T.hemiTop); engine.hemi.groundColor.set(T.hemiBot); engine.key.color.set(T.key); engine.rim.color.set(T.rim);
    engine.hemi.intensity = def.light ?? 1.1; engine.key.intensity = (def.light ?? 1.1) * 2.2;
    this.flow = new BloodFlow(this.scene, room, def.rbc ?? {});
    S.room = id; S.visited[id] = true;
    if (Object.keys(ROOMS).filter((k) => ROOMS[k].region === 'bloodstream').every((k) => S.visited[k])) trophy('explorer');
    if (def.region === 'crossroads' && Object.keys(ROOMS).filter((k) => ROOMS[k].region === 'crossroads').every((k) => S.visited[k])) trophy('crossroads');
    // spawn player
    let px, py;
    if (o.at) [px, py] = o.at;
    else if (door && room.doors[door]) { const d = room.doors[door], inset = 1.8; px = d.edge === 'L' ? d.x1 + inset : d.edge === 'R' ? d.x0 - inset : d.cx; py = d.edge === 'D' ? d.y1 + inset : d.edge === 'U' ? d.y0 - inset : d.cy; }
    else { const sp = room.spawns.find((s) => s.ch === 'P'); px = sp ? sp.x : room.W / 2; py = sp ? sp.y : room.H / 2; }
    if (!this.player) { this.player = new Player(this, px, py); this.entities.push(this.player); }
    else { this.player.x = px; this.player.y = py; if (o.keepVel) { } else { this.player.vx *= 0.3; this.player.vy *= 0.3; } this.player.model.cape && (this.player.model.cape.init = false); }
    this.populate(room);
    engine.rig.follow = this.player; engine.rig.bounds = def.noBounds ? null : room.bounds; engine.rig.tz = def.camZ ?? 17; engine.rig.lookX = 0; engine.rig.lookY = 0; engine.rig.override = null; engine.snapCamera();
    if (def.music !== undefined && !o.keepMusic) this.music(def.music); if (def.amb !== undefined) this.amb(def.amb);
    this.hud?.areaTitle(def);
    const first = !S.flags['seen_' + id]; S.flags['seen_' + id] = true;
    if (!o.instant) this.hud?.transition(false, o.wipe);
    this.triggers = (def.triggers || []).map((t) => ({ ...t, fired: false }));
    def.enter?.(this, first, o);
    bus.emit('room', id);
  }
  populate(room) {
    const id = room.id, G = (this.gone[id] ||= { ...(S.flags['gone_' + id] || {}) }); // copy: enemy kills must not leak into the saved glucose flags (benches respawn germs)
    const enemyCh = { s: 'staph', c: 'strep', e: 'ecoli', t: 'toxin', z: 'spiro', x: 'crab', b: 'biofilm', K: 'shadow', d: 'dummy', p: 'spore', v: 'virus', h: 'pylori' };
    room.spawns.forEach((sp, i) => {
      const key = sp.ch + i; if (G[key]) return;
      let e = null;
      if (enemyCh[sp.ch]) e = this.spawnEnemy(enemyCh[sp.ch], sp.x, sp.y, { variant: (room.def.variants || {})[i] || (Math.random() < (room.def.glowChance ?? 0.06) ? 'glow' : Math.random() < (room.def.rotChance ?? 0.06) ? 'rotten' : null), path: room.def.shadowPath });
      else if (sp.ch === 'g' || sp.ch === 'G') { e = new GlucoseBlock(this, sp.x, sp.y, { big: sp.ch === 'G' }); this.entities.push(e); }
      else if (sp.ch === 'F' || sp.ch === 'C' || sp.ch === 'M') { const kind = { F: 'fat', C: 'clot', M: 'membrane' }[sp.ch]; if (S.flags['open_' + id + key]) return; e = new Blocker(this, kind, sp.x, sp.y, { key: id + key, r: kind === 'membrane' ? 0.6 : 1.5, h: 4 }); this.entities.push(e); }
      else if (sp.ch === 'm') { const mid = id + ':' + i; if (S.collect[mid]) return; e = new MemoryBubble(this, sp.x, sp.y, { id: mid, n: room.def.memories?.[0], mem: room.def.memText }); this.entities.push(e); }
      else if (sp.ch === 'o') { e = new AirBubble(this, sp.x, sp.y); this.entities.push(e); }
      else if (sp.ch === 'N') { e = new Nurse(this, sp.x, sp.y); this.entities.push(e); this.nurse = e; }
      if (e) e.spawnKey = key;
    });
    for (const x of room.def.spawns || []) { if (x.flag && S.flags[x.flag]) continue; this.spawnEnemy(x.t, x.x, x.y, x); }
    // your shade husk waits where you fell (glucose inside)
    const sh = S.shade; if (sh && sh.room === id && sh.glucose > 0) this.husk = this.add(new Husk(this, sh.x, sh.y, sh.glucose));
  }
  markGone(e) { if (!e.spawnKey || !this.room) return; const id = this.room.id; (this.gone[id] ||= {})[e.spawnKey] = 1; if (e instanceof GlucoseBlock) (S.flags['gone_' + id] ||= {})[e.spawnKey] = 1; }
  spawnEnemy(type, x, y, o = {}) { const e = new Enemy(this, type, x, y, o); this.entities.push(e); return e; }
  spawnProjectile(owner, x, y, vx, vy, o) { const p = new Projectile(this, owner, x, y, vx, vy, o); this.entities.push(p); return p; }
  dropAmmo() { return null; } // ammo crates retired: the AB-47's reserve is infinite (reload is the commitment)
  onEnemyKilled(e) {} // hook kept for enemies.js
  onWeak(e) { e.weakTime = engine.time; }
  dropGlucose(x, y, n) { const k = Math.min(n, 8); for (let i = 0; i < k; i++) { const p = new Pickup(this, x, y, Math.max(1, Math.round(n / k))); this.entities.push(p); } }
  add(e) { this.entities.push(e); return e; }
  removeEntity(e, keepModel) {
    const i = this.entities.indexOf(e); if (i >= 0) this.entities.splice(i, 1);
    if (e.alive) { e.alive = false; if (!keepModel) { e.obj.parent?.remove(e.obj); e.onRemove?.(); e.dispose?.(); } }
    if (e.team === 'enemy' && e.spawnKey) this.markGone(e);
  }
  toxinCloud(x, y, owner) {
    for (let i = 0; i < 3; i++) particles.spawn('smoke', { x: x + rand(-0.6, 0.6), y: y + rand(-0.6, 0.6), z: rand(-0.2, 0.5), vx: rand(-0.5, 0.5), vy: rand(0, 0.6), life: 2.2, size: 0.8, size1: 1.8, color: 0x8cff5a, alpha: 0.55 });
    const P = this.player; if (P && Math.hypot(P.x - x, P.y - y) < 1.6) P.poison = Math.max(P.poison, 1.5);
  }
  blastRBC(x, y, r, force) { this.rbcPush.push({ x, y, r, force, t: 0.15 }); }
  // ---- combat ----
  // shape: {x,y,r} circle | {x0,y0,x1,y1,r} capsule. returns targets hit (with hit point x,y)
  // o (optional): { pre(e, hit) -> 'skip' | 'block' | replacement hit | undefined, first: n } — `first` = only the n nearest
  // targets along a capsule, in order (bullets); a target that refuses the hit (or pre 'block') stops it: out.blocked = {e, x, y}
  attack(src, shape, hit, isProj, o) {
    if (o?.first) return this.attackFirst(src, shape, hit, o);
    const out = [];
    for (const e of this.entities) {
      if (!e.alive || e === src || e.team === src.team || e.team === 'pickup' || e.team === 'npc' || (src.owner && e === src.owner)) continue;
      if (src.team === 'enemy' && e.team === 'prop') continue;
      if (src.team === 'player' && e.team === 'enemy' && e.grabbed) continue;
      let d, qx, qy, rr = e.r;
      if (e.blocks) { const b = e.blocks({ x: shape.x ?? shape.x1, y: shape.y ?? shape.y1 }); rr = b[2]; }
      if (shape.x0 !== undefined) { [d, qx, qy] = segDist(e.x, e.y, shape.x0, shape.y0, shape.x1, shape.y1); }
      else { d = Math.hypot(e.x - shape.x, e.y - shape.y); qx = shape.x; qy = shape.y; }
      if (e.blocks && e.kind === 'membrane') { const by = clamp((shape.y ?? shape.y1) - e.y, -e.h / 2, e.h / 2); d = shape.x0 !== undefined ? segDist(e.x, e.y + by, shape.x0, shape.y0, shape.x1, shape.y1)[0] : Math.hypot(e.x - shape.x, e.y + by - shape.y); }
      if (d > rr + shape.r) continue;
      if (hit.id && e.hitIds.get(hit.id)) continue;
      let h = hit; if (o?.pre) { const r = o.pre(e, hit); if (r === 'skip') continue; if (r === 'block') { out.blocked ||= { e, x: e.x, y: e.y }; continue; } if (r && typeof r === 'object') h = r; }
      if (hit.id) { e.hitIds.set(hit.id, true); if (e.hitIds.size > 40) e.hitIds.delete(e.hitIds.keys().next().value); }
      const ok = e.takeHit?.(h, src.owner ?? src);
      if (ok !== false) { const k = rr / Math.max(0.001, d); out.push({ e, x: e.x + (qx - e.x) * Math.min(1, k), y: e.y + (qy - e.y) * Math.min(1, k), alive: e.alive, takeHit: (h, s) => e.takeHit(h, s) }); }
    }
    return out;
  }
  attackFirst(src, s, hit, o) {
    const out = [], dx = s.x1 - s.x0, dy = s.y1 - s.y0, L = Math.hypot(dx, dy) || 1e-6, ux = dx / L, uy = dy / L, cand = [];
    for (const e of this.entities) {
      if (!e.alive || e === src || e.team === src.team || e.team === 'pickup' || e.team === 'npc' || (src.owner && e === src.owner)) continue;
      if (src.team === 'player' && e.team === 'enemy' && e.grabbed) continue;
      let cx = e.x, cy = e.y, rr = e.r;
      if (e.blocks) { const q = segDist(e.x, e.y, s.x0, s.y0, s.x1, s.y1); [cx, cy, rr] = e.blocks({ x: q[1], y: q[2] }); }
      const px = cx - s.x0, py = cy - s.y0, proj = px * ux + py * uy, R = rr + s.r, perp2 = px * px + py * py - proj * proj;
      if (perp2 > R * R) continue; const hw = Math.sqrt(R * R - perp2); if (proj + hw < 0 || proj - hw > L) continue;
      const t = Math.max(0, proj - hw); cand.push({ e, t, x: s.x0 + ux * t, y: s.y0 + uy * t });
    }
    cand.sort((a, b) => a.t - b.t);
    for (const c of cand) {
      const e = c.e; if (!e.alive || (hit.id && e.hitIds.get(hit.id))) continue;
      let h = hit; if (o.pre) { const r = o.pre(e, hit); if (r === 'skip') continue; if (r === 'block') { out.blocked = c; break; } if (r && typeof r === 'object') h = r; }
      if (hit.id) { e.hitIds.set(hit.id, true); if (e.hitIds.size > 40) e.hitIds.delete(e.hitIds.keys().next().value); }
      const ok = e.takeHit?.(h, src.owner ?? src);
      if (ok === false) { out.blocked = c; break; }
      out.push({ e, x: c.x, y: c.y, alive: e.alive, crit: h.crit, takeHit: (hh, ss) => e.takeHit(hh, ss) });
      if (out.length >= o.first) break;
    }
    return out;
  }
  resolveCollisions() {
    const E = this.entities;
    for (let i = 0; i < E.length; i++) {
      const a = E[i]; if (!a.alive || a.solid === false) continue;
      for (let j = i + 1; j < E.length; j++) {
        const b = E[j]; if (!b.alive || b.solid === false) continue;
        if (a.team === 'pickup' || b.team === 'pickup') continue;
        let bx = b.x, by = b.y, br = b.r, ax = a.x, ay = a.y, ar = a.r;
        if (b.blocks) [bx, by, br] = b.blocks(a); if (a.blocks) [ax, ay, ar] = a.blocks(b);
        const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy), rr = ar + br;
        if (d >= rr || d < 1e-5) continue;
        if (a.grabbed || b.grabbed) continue;
        if ((a === this.player && (this.player.drillT > 0) && b.kind === 'membrane') || (b === this.player && this.player.drillT > 0 && a.kind === 'membrane')) continue;
        // phase dash ('phase' skill): slip through germs and phase membranes (entities flagged .phase / kind 'phase')
        if (this.player?.phasing && (a === this.player || b === this.player)) { const o = a === this.player ? b : a; if (o.team === 'enemy' || o.phase || o.kind === 'phase') continue; }
        const pen = rr - d, nx = dx / d, ny = dy / d, ma = a.blocks ? 1e9 : a.mass, mb = b.blocks ? 1e9 : b.mass, tot = ma + mb;
        const fa = mb / tot, fb = ma / tot;
        a.x -= nx * pen * fa; a.y -= ny * pen * fa; b.x += nx * pen * fb; b.y += ny * pen * fb;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (rv < 0) { const imp = -rv * 1.2; a.vx -= nx * imp * fa; a.vy -= ny * imp * fa; b.vx += nx * imp * fb; b.vy += ny * imp * fb; }
      }
    }
  }
  nearestTalkable(p) { if (this.busy || this.cutscene) return null; let best = null, bd = 2.8; for (const e of this.entities) if (e.talkable && e.alive) { const d = Math.hypot(e.x - p.x, e.y - p.y) - (e.r ?? 0.5); if (d < bd) { bd = d; best = e; } } return best; }
  // ---- main loop ----
  update(dt, raw) {
    if (!this.room || this.paused) { this.dialogue.update(raw); return; }
    shared.time.value += dt;
    const bt = (shared.time.value * (this.bpm ?? 72) / 60) % 1; shared.beat.value = Math.pow(1 - bt, 6) + Math.pow(Math.max(0, 1 - Math.abs(bt - 0.22) * 6), 3) * 0.6;
    if (S) S.playTime += raw;
    this.rbcPush = this.rbcPush || [];
    for (const e of [...this.entities]) if (e.alive) e.update(dt);
    this.resolveCollisions();
    const P = this.player;
    const pushers = this.rbcPush.filter((p) => (p.t -= dt) > 0); this.rbcPush = pushers;
    const pl = P && !P.dead ? [{ x: P.x, y: P.y, r: P.r + 0.2, force: 10 + Math.hypot(P.vx, P.vy) * 2 }, ...pushers] : pushers;
    this.flow?.update(dt, pl);
    particles.update(dt); updateFx(dt); updateGunFx(this, dt);
    this.dialogue.update(raw);
    if (P && !this.cutscene && !this.transitioning && !P.dead) this.checkDoors(P);
    if (this.triggers && P) for (const t of this.triggers) if (!t.fired && P.x > t.x && P.x < t.x + t.w && P.y > t.y && P.y < t.y + t.h) { if (t.once !== false) t.fired = true; t.fn(this); }
    this.room.def.update?.(this, dt);
    // camera look-ahead toward aim
    if (P && !this.cutscene) { engine.rig.lookX = damp(engine.rig.lookX, P.aim[0] * 1.6 + P.vx * 0.12, 2, raw); engine.rig.lookY = damp(engine.rig.lookY, P.aim[1] * 0.9 + P.vy * 0.08, 2, raw); }
    this.hud?.update(raw);
    // talk prompt
    const tk = P && !this.cutscene ? this.nearestTalkable(P) : null; this.hud?.setTalk(tk);
    if (this.loadoutOpen) return; // the loadout screen owns the keyboard while it is up
    if (input.hit('Escape') && !this.cutscene) this.ui.pause?.();
    if ((input.hit('Tab')) && !this.cutscene && !P?.dead) this.ui.openUpgrade?.();
    if (input.hit('KeyM') && !this.cutscene) this.ui.openMap?.();
  }
  checkDoors(P) {
    const R = this.room;
    for (const d of Object.values(R.doors)) {
      const inY = P.y > d.y0 - 0.5 && P.y < d.y1 + 0.5, inX = P.x > d.x0 - 0.5 && P.x < d.x1 + 0.5;
      const out = (d.edge === 'L' && P.x < 0.7 && inY) || (d.edge === 'R' && P.x > R.W - 0.7 && inY) || (d.edge === 'D' && P.y < 0.7 && inX) || (d.edge === 'U' && P.y > R.H - 0.7 && inX);
      if (!out) continue;
      const ex = R.def.exits?.[d.id]; if (!ex) continue;
      if (ex[2] && !S.flags[ex[2]]) { if (!this._lockMsg || engine.time - this._lockMsg > 2) { this._lockMsg = engine.time; this.floatText(P.x, P.y + 1.2, ex[3] || 'The way is blocked...', '#ffd0a0'); } P.vx = d.edge === 'L' ? 4 : d.edge === 'R' ? -4 : P.vx; continue; }
      this.transitioning = true; const keep = { vx: P.vx, vy: P.vy };
      this.loadRoom(ex[0], ex[1], { wipe: d.edge }).then(() => { this.transitioning = false; P.vx = keep.vx * 0.5; P.vy = keep.vy * 0.5; });
      return;
    }
  }
  // ---- death (HK shade) & benches ----
  // where the husk floats: out of walls and above acid, inside the room
  shadeSpot(P) {
    let x = P.x, y = P.y; const R = this.room, F = R?.field, g = [0, 0];
    if (F) for (let i = 0; i < 12; i++) { const sd = F.sample(x, y); if (sd < -0.8) break; F.grad(x, y, g); x -= g[0] * (sd + 0.9); y -= g[1] * (sd + 0.9); }
    if (this.acidY != null) y = Math.max(y, this.acidY + 1.6);
    return [clamp(x, 1.2, (R?.W ?? x + 2) - 1.2), clamp(y, 1.2, (R?.H ?? y + 2) - 1.2)];
  }
  async onPlayerDeath() {
    const P = this.player; this.cutscene = true; S.deaths++;
    // SHADE: every gram of glucose stays behind in a husk where you fell; an unrecovered older husk is lost for good
    const lostOld = S.shade?.glucose > 0 ? S.shade.glucose : 0, carried = S.glucose, [sx, sy] = this.shadeSpot(P);
    S.shade = carried > 0 ? { room: this.room.id, x: sx, y: sy, glucose: carried } : null; S.glucose = 0;
    bus.emit('shade:drop', { room: this.room.id, x: sx, y: sy, glucose: carried, lost: lostOld }); bus.emit('glucose', 0); bus.emit('stats');
    engine.timeScale = 0.3; this.music(null, { fade: 1 }); await this.wait(1.2); engine.timeScale = 1;
    await this.hud.deathScreen();
    this.gone = {}; // dying is a reset: the world's germs grow back (bosses stay beaten)
    const cp = S.checkpoint || { room: 'clinic', x: 0, y: 0 };
    await this.loadRoom(cp.room, null, { at: [cp.x + 1.8, cp.y], instant: false });
    P.revive(cp.x + 1.8, cp.y); P.gun?.refill?.(); this.sfx('revive'); save();
    this.cutscene = true; P.control = false;
    const N = this.nurse;
    if (N) {
      await this.wait(0.6); N.play('heal');
      await this.say(N, S.deaths === 1 ? 'Oh! You popped! Don\'t worry, sweetie, marrow magic fixes everything~' : pickLine(['Back again? Your membrane is my favorite patient!', 'Pop, revive, repeat! You\'re doing great!', 'Shh shh, all patched up. Now go get \'em!']), { expr: 'joy' });
      if (carried > 0) await this.say(N, S.deaths === 1 || !S.flags.shadeTold ? `Your glucose stayed behind in a hollow husk of you. ${carried} of it! Swim back and POP it before you pop again, or it's gone forever.` : pickLine([`Your husk is still out there with ${carried} glucose. Go pop it!`, 'Your shade is waiting where you fell. Bring that sugar home!', `${carried} glucose, floating in a sad little husk. Go get it, cutie!`]), { expr: 'shock' });
      if (lostOld > 0) await this.say(N, `Oh no... your old husk dissolved. ${lostOld} glucose, gone. Doctor's orders: don't die twice!`, { expr: 'sad' });
      S.flags.shadeTold = true;
    }
    P.control = true; this.cutscene = false; this.music(this.room.def.music);
  }
  teardown() {
    this.offUpdate?.(); for (const e of [...this.entities]) this.removeEntity(e); this.player?.dispose?.(); this.player?.model?.dispose?.(); this.player = null; this.entities = [];
    this.flow?.dispose(); this.flow = null; particles.clear(); clearFx(); this.dialogue.clear(); this.dialogue.el.remove(); this.room?.dispose(this.scene); this.room = null;
    this.hud?.dispose(); this.hud = null; engine.rig.follow = null; engine.rig.override = null; engine.timeScale = 1; this.offSkill?.(); this._skillOff?.();
  }
  // BENCH (nurse checkpoint): rest = masks refilled, magazine topped up, every room's germs grow back (bosses stay beaten), saved
  setCheckpoint(nurse) {
    const P = this.player; S.checkpoint = { room: this.room.id, x: nurse.x, y: nurse.y };
    if (P && !P.dead) { P.restoreMasks?.(); P.poison = 0; P.gun?.refill?.(); }
    this.gone = {}; S.hp = P?.maxHp ?? S.hp; S.masks = P?.maxMasks ?? null;
    if (P) { particles.burst('sparkle', P.x, P.y + 0.4, 10, { speed: [1, 3], life: 0.8, size: 0.36, add: true, color: 0xe8fff2 }); this.floatText(P.x, P.y + 1.4, 'RESTED', '#e8fff2'); }
    bus.emit('bench', { room: this.room.id }); save();
  }
  // permanent skill unlocked (grantSkill -> bus 'skill'): the big moment — slow-mo, ring burst, chord; the HUD shows the card
  onSkill(id) {
    const P = this.player, info = SKILL_INFO[id]; if (!P) return;
    this.sfx('skill_get'); engine.freeze(0.25); engine.shake(0.6); engine.rig.zoomPunch = 2.4; screenFlash('#ffffff', 0.5, 0.45); this.speedLines(1);
    for (let i = 0; i < 3; i++) shockwave(this.scene, P.x, P.y, 0.3 + i * 0.4, 4 + i * 2.2, 0.6 + i * 0.2, i === 1 ? 0xfff2c8 : 0xe8fff6);
    particles.burst('sparkle', P.x, P.y, 36, { speed: [3, 11], life: 1, size: 0.5, add: true, color: 0xfff6d8 });
    particles.burst('star', P.x, P.y, 8, { speed: [4, 9], life: 0.5, size: 0.8, add: true });
    P.model.face.set('joy', 2.5); P.model.flash = 1; this.blastRBC(P.x, P.y, 6, 80);
    this._skillOff?.(); engine.timeScale = 0.25; let t = 0;
    this._skillOff = engine.on((dt, raw) => { t += raw; if (t > 1.1) engine.timeScale = Math.min(1, 0.25 + (t - 1.1) * 1.5); if (t > 1.6) { engine.timeScale = 1; this._skillOff(); this._skillOff = null; } });
    if (info) setTimeout(() => { if (this.player && !this.player.dead) this.hud?.hint(info.desc, 6); }, 4200);
  }
  collectMemory(o) { S.collect[o.id] = true; this.hud?.memory(o); const c = this.hud?.center; if (o.mem && c) { const b = c.querySelector('b'), p = c.querySelector('p'); if (b) b.textContent = o.mem.title; if (p) p.textContent = o.mem.text; } save(); }
}
const SFX_ALIAS = { transition_whoosh: 'current_whoosh', area_title: 'sparkle', chapter: 'trophy', radio: 'ui_open', cutin: 'shockwave', boss_title: 'boss_slam', unlock: 'mutation', death_sting: 'death', memory: 'sparkle', boss_hurt: 'armor_break', ui_upgrade: 'ui_upgrade' };
function pickLine(a) { return a[(Math.random() * a.length) | 0]; }
