// TAB screen: rotatable 3D PHAGOO with clickable body parts, per-part skill trees, mutation slots & merges.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, drawIcon, ICONS } from './icons3d.js';
import { CellModel } from '../entities/cellModel.js';
import { applyLook, updateLook } from '../entities/look.js';
import { S, bus, slots, stats, buyNode, canAfford, pay, equip, addMutation, expFor } from '../game/state.js';
import { PARTS, MUTATIONS, MERGES } from '../game/data.js';
import { cellMaterial } from '../gfx/materials.js';
import { clamp, damp, rand } from '../core/math.js';
import { keyify } from './hud.js';
import audio from '../audio/audio.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const icon = (name, px, cls = 'ico') => { const c = h('canvas', cls); const I = ICONS[name] || { w: 48, h: 48 }; c.width = I.w; c.height = I.h; c.style.width = px + 'px'; c.style.height = (px * I.h / I.w) + 'px'; c.dataset.icon = name; c.getContext('2d').drawImage(getIcon(name, 0), 0, 0); return c; };
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const costHtml = (c) => Object.entries(c).map(([k, v]) => `<span class="cost ${(k === 'glucose' ? S.glucose : S.mats[k] || 0) >= v ? '' : 'no'}"><canvas data-mat="${k}" width="48" height="48"></canvas>${v}</span>`).join('');
const ANCHORS = { membrane: [0.98, 0.42, 0.25], arms: [1.45, -0.4, 0.4], shield: [-1.1, -0.05, 0.55], stomach: [0.18, -0.42, 0.85], nucleus: [-0.1, 0.25, 0.9], flagella: [-1.25, -0.3, -0.2] };

export class UpgradeScreen {
  constructor(ui) { this.ui = ui; this.el = null; }
  toggle() { if (this.el) this.close(); else this.open(); }
  open(tab = 'body') {
    const g = this.ui.game; if (!g || g.cutscene || this.ui.open) return; g.paused = true; engine.timeScale = 0; engine.skipMain = true; g.hud?.show(false); sfx('ui_open');
    const el = (this.el = h('div', 'upgrade')); this.ui.layer.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    el.innerHTML = `<div class="uleft"><div class="viewer"><i class="pc tl"></i><i class="pc tr"></i><i class="pc bl"></i><i class="pc br"></i><div class="hots"></div><div class="vhelp">Drag to rotate · Scroll to zoom · Click a body part</div></div><div class="ustats"></div></div>
      <div class="uright"><header><nav class="utabs"><button data-t="body">Body</button><button data-t="mut">Mutations</button></nav><div class="res"></div></header><div class="ubody"></div><footer>${keyify('TAB or ESC to close')}</footer></div>`;
    this.viewer = el.querySelector('.viewer'); this.hots = el.querySelector('.hots'); this.body = el.querySelector('.ubody'); this.resEl = el.querySelector('.res'); this.statsEl = el.querySelector('.ustats');
    el.querySelectorAll('.utabs button').forEach((b) => (b.onclick = () => { sfx('ui_click'); this.tab(b.dataset.t); }));
    this.part = this.part || 'membrane'; this.buildScene(); this.tab(tab); this.refresh();
    // orbit controls
    let drag = null; this.viewer.onpointerdown = (e) => { drag = [e.clientX, e.clientY, this.yaw, this.pitch]; this.viewer.setPointerCapture(e.pointerId); this.idle = 0; };
    this.viewer.onpointermove = (e) => { if (!drag) return; this.yawT = drag[2] + (e.clientX - drag[0]) * 0.01; this.pitchT = clamp(drag[3] + (e.clientY - drag[1]) * 0.006, -0.7, 0.7); this.idle = 0; };
    this.viewer.onpointerup = () => (drag = null); this.viewer.onwheel = (e) => { e.preventDefault(); this.distT = clamp(this.distT + Math.sign(e.deltaY) * 0.5, 2.4, 7); this.idle = 0; };
    const prev = engine.portrait; this.prevPortrait = prev; engine.portrait = { render: (r) => { this.render(r); } };
    this.off = engine.on((dt, raw) => { this.update(raw); if (input.hit('Tab') || input.hit('Escape')) this.close(); });
    this.unsub = [bus.on('stats', () => this.refresh()), bus.on('equip', () => this.refresh()), bus.on('node', () => this.refresh())];
  }
  close() {
    if (!this.el) return; const g = this.ui.game; sfx('ui_close'); const el = this.el; this.el = null; el.classList.remove('on'); setTimeout(() => el.remove(), 300);
    this.off(); this.unsub.forEach((f) => f()); engine.portrait = this.prevPortrait; engine.skipMain = false; g.paused = false; engine.timeScale = 1; g.hud?.show(true);
    this.model.dispose(); this.scene = null;
  }
  buildScene() {
    const sc = (this.scene = new THREE.Scene()); sc.environment = engine.scene.environment; this.cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    sc.add(new THREE.HemisphereLight(0xfff0f6, 0x3a0a18, 1.5)); const k = new THREE.DirectionalLight(0xffffff, 3); k.position.set(3, 4, 5); sc.add(k); const r = new THREE.DirectionalLight(0xff7aa0, 4); r.position.set(-4, 1, -3); sc.add(r); const r2 = new THREE.DirectionalLight(0x8ad8ff, 2); r2.position.set(4, -2, -3); sc.add(r2);
    // backdrop: soft radial dome + floating plasma motes
    const bg = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uT: { value: 0 } }, vertexShader: 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 vP; uniform float uT; void main(){ float v=vP.y*0.5+0.5; vec3 c=mix(vec3(0.05,0.008,0.02),vec3(0.24,0.04,0.09),pow(1.-abs(vP.z+0.2),2.)); c+=vec3(0.35,0.06,0.12)*pow(max(0.,1.-length(vP.xy-vec2(0.,0.1))),6.)*0.6; gl_FragColor=vec4(c,1.); }' }));
    sc.add(bg); this.bg = bg;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.02, 8, 90), new THREE.MeshBasicMaterial({ color: 0xff8fb1, transparent: true, opacity: 0.35, toneMapped: false })); ring.rotation.x = Math.PI / 2; ring.position.y = -1.35; sc.add(ring); this.ring = ring;
    const m = (this.model = new CellModel({ R: 1, face: { teeth: true, eyeSize: 1.05 }, scene: sc, opacity: 0.9, core: 0.45, fur: { shells: 30, density: 17 } })); sc.add(m.root);
    const P = this.ui.game.player; if (P?.model.acc.hat) { m.addHat('heli'); m.propBroken = P.model.propBroken; }
    applyLook(m); m.face.set('happy'); m.root.scale.setScalar(S.size);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.25, 28, 16, 0, Math.PI * 2, 0, 0.8), cellMaterial({ color: 0xe8f6ff, sheen: 0x9fd8ff, opacity: 0.55, core: 0.3 })); this.shield.material.side = THREE.DoubleSide; this.shield.rotation.z = Math.PI / 2; this.shield.position.x = -0.15; this.shield.visible = false; m.root.add(this.shield);
    this.yaw = this.yawT = 0.35; this.pitch = this.pitchT = 0.1; this.dist = this.distT = 4.6; this.tgt = new THREE.Vector3(); this.tgtT = new THREE.Vector3(); this.t = 0; this.idle = 0; this.hl = 0;
    // hotspots
    this.hots.innerHTML = ''; this.hotEls = {};
    for (const [k, p] of Object.entries(PARTS)) { const b = h('button', 'hot'); b.appendChild(icon(p.icon, 34)); b.appendChild(h('span', '', p.name)); b.onclick = (e) => { e.stopPropagation(); this.selectPart(k); }; b.onmouseenter = () => sfx('ui_hover'); this.hots.appendChild(b); this.hotEls[k] = b; }
  }
  selectPart(k) {
    this.part = k; sfx('ui_click'); this.hl = 1; const a = ANCHORS[k]; this.tgtT.set(a[0] * 0.5, a[1] * 0.5, 0); this.distT = 3.4; this.idle = 0;
    const m = this.model; m.squash(0.3); if (k === 'arms') m.armState[1].wave = 1.2; m.face.set(k === 'stomach' ? 'yum' : k === 'shield' ? 'determined' : 'happy', 1.2);
    this.tab('body');
  }
  tab(t) { this.curTab = t; this.el.querySelectorAll('.utabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); this.refresh(); }
  refresh() {
    if (!this.el) return; const st = stats(), sl = slots();
    this.resEl.innerHTML = MATS.map((k) => `<span class="rs"><canvas data-mat="${k}" width="48" height="48"></canvas><b>${k === 'glucose' ? S.glucose : S.mats[k] || 0}</b></span>`).join('') + `<span class="rs lv"><small>LV</small><b>${S.level}</b><i style="--p:${clamp(S.exp / expFor(S.level))}"></i></span>`;
    this.statsEl.innerHTML = [['Health', st.maxHp], ['Damage', Math.round(st.dmg * 100) + '%'], ['Reach', Math.round(st.reach * 100) + '%'], ['Speed', Math.round(st.speed * 100) + '%'], ['Shield', Math.round(st.shieldMax)], ['Armor', Math.round(st.armor * 100) + '%'], ['Digest', Math.round(st.digest * 100) + '%'], ['Stomach', st.stomach]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    for (const [k, b] of Object.entries(this.hotEls || {})) b.classList.toggle('on', k === this.part);
    this.body.innerHTML = ''; if (this.curTab === 'body') this.drawTree(); else this.drawMutations();
    this.el.querySelectorAll('canvas[data-mat]').forEach((c) => c.getContext('2d').drawImage(getIcon(c.dataset.mat, 0), 0, 0));
  }
  drawTree() {
    const p = PARTS[this.part]; const head = h('div', 'phead'); head.appendChild(icon(p.icon, 64)); head.appendChild(h('div', '', `<h3>${p.name}</h3><p>${p.desc}</p>`)); this.body.appendChild(head);
    const tree = h('div', 'tree'); this.body.appendChild(tree); const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); tree.appendChild(svg);
    const depth = {}; const dOf = (n) => depth[n.id] ?? (depth[n.id] = n.req ? 1 + Math.max(...n.req.map((r) => dOf(p.nodes.find((x) => x.id === r)))) : 0); p.nodes.forEach(dOf);
    const cols = {}; p.nodes.forEach((n) => (cols[depth[n.id]] ||= []).push(n)); const pos = {}; const CW = 210, RH = 112;
    Object.entries(cols).forEach(([d, list]) => list.forEach((n, i) => (pos[n.id] = [10 + d * CW, 10 + i * RH + (list.length === 1 && d > 0 ? RH * 0.5 : 0)])));
    let maxX = 0, maxY = 0;
    for (const n of p.nodes) {
      const [x, y] = pos[n.id]; maxX = Math.max(maxX, x + 190); maxY = Math.max(maxY, y + 100);
      const own = !!S.nodes[n.id], reqOk = !n.req || n.req.every((r) => S.nodes[r]), afford = canAfford(n.cost);
      const c = h('button', 'node' + (own ? ' own' : !reqOk ? ' locked' : afford ? ' can' : ' poor')); c.style.left = x + 'px'; c.style.top = y + 'px';
      c.innerHTML = `<b>${n.name}</b><p>${n.desc}</p><div class="costs">${own ? '<span class="owned">✦ EVOLVED</span>' : !reqOk ? '<span class="lock">Requires previous</span>' : costHtml(n.cost)}</div>`;
      c.onmouseenter = () => sfx('ui_hover');
      c.onclick = () => { if (own) return; if (!reqOk || !afford) { sfx('ui_error'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); return; } if (buyNode(this.part, n.id)) this.celebrate(c); };
      tree.appendChild(c);
      for (const r of n.req || []) { const [px, py] = pos[r]; const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); const x0 = px + 190, y0 = py + 46, x1 = x, y1 = y + 46; path.setAttribute('d', `M${x0},${y0} C${x0 + 40},${y0} ${x1 - 40},${y1} ${x1},${y1}`); path.setAttribute('class', S.nodes[r] ? (own ? 'on' : 'half') : ''); svg.appendChild(path); }
    }
    svg.setAttribute('width', maxX + 20); svg.setAttribute('height', maxY + 20); tree.style.height = maxY + 20 + 'px'; tree.style.width = maxX + 20 + 'px';
  }
  celebrate(c) {
    sfx('ui_upgrade'); sfx('mutation', { vol: 0.6 }); c.classList.add('bought'); const m = this.model; m.squash(0.8); m.face.set('joy', 1.6); m.flash = 1; this.hl = 1.5; applyLook(m); m.root.scale.setScalar(S.size);
    const r = c.getBoundingClientRect(); for (let i = 0; i < 18; i++) { const s = h('i', 'spark'); s.style.left = r.left + r.width / 2 + 'px'; s.style.top = r.top + r.height / 2 + 'px'; s.style.setProperty('--dx', rand(-120, 120) + 'px'); s.style.setProperty('--dy', rand(-90, 90) + 'px'); this.ui.layer.appendChild(s); setTimeout(() => s.remove(), 800); }
  }
  drawMutations() {
    const sl = slots(); const wrap = h('div', 'muts'); this.body.appendChild(wrap);
    this.sel = this.sel || null; // {kind, i}
    const row = (kind, label, n) => { const r = h('div', 'mslots'); r.appendChild(h('h4', '', label)); const box = h('div', 'mrow'); r.appendChild(box);
      for (let i = 0; i < 3; i++) { const id = S.equipped[kind][i], locked = i >= n; const s = h('button', 'mslot' + (locked ? ' locked' : '') + (this.sel?.kind === kind && this.sel.i === i ? ' sel' : '')); s.appendChild(icon(locked ? 'slot_locked' : id ? MUTATIONS[id].icon : 'slot_empty', 64)); s.appendChild(h('span', '', locked ? 'Locked' : id ? MUTATIONS[id].name : 'Empty')); if (kind === 'active' && !locked) s.appendChild(h('kbd', '', ['Q', '2', '3'][i]));
        s.onclick = () => { if (locked) { sfx('ui_error'); return; } sfx('ui_click'); if (id && this.sel?.kind === kind && this.sel.i === i) { S.equipped[kind][i] = null; bus.emit('equip'); this.sel = null; } else this.sel = { kind, i }; this.refresh(); }; box.appendChild(s); }
      return r; };
    wrap.append(row('active', 'Active Mutations', sl.active), row('passive', 'Passive Mutations', sl.passive));
    wrap.appendChild(h('p', 'mhelp', this.sel ? 'Now pick a mutation below to place it in the selected slot. Click the slot again to unequip.' : 'Click a slot, then a mutation. Eat the same germ again to evolve a mutation (Lv.3 max).'));
    const owned = Object.entries(S.mutations).filter(([, v]) => v.lv > 0);
    const grid = h('div', 'mgrid'); wrap.appendChild(grid);
    if (!owned.length) grid.appendChild(h('p', 'empty', 'No mutations yet. Eat germs to absorb their DNA!'));
    for (const [id, v] of owned) { const d = MUTATIONS[id]; const eq = S.equipped[d.type].includes(id); const c = h('button', 'mcard' + (eq ? ' eq' : '') + (d.merged ? ' merged' : '')); c.appendChild(icon(d.icon, 56)); c.appendChild(h('div', '', `<b>${d.name}</b><small>${d.type.toUpperCase()} · Lv.${v.lv}${d.cd ? ` · ${d.cd}s` : ''}</small><p>${d.desc}</p><div class="pips">${[1, 2, 3].map((i) => `<i class="${i <= v.lv ? 'on' : ''}"></i>`).join('')}${v.lv < 3 ? `<em style="--p:${(v.xp || 0) / v.lv}"></em>` : ''}</div>`));
      c.onclick = () => { const k = d.type; let i = this.sel?.kind === k ? this.sel.i : S.equipped[k].findIndex((x, j) => !x && j < sl[k]); if (i < 0) i = 0; if (i >= sl[k]) { sfx('ui_error'); return; } equip(k, i, id); this.sel = null; sfx('ui_upgrade'); this.model.squash(0.5); this.model.face.set('flex', 1); };
      grid.appendChild(c); }
    // merges
    const mg = h('div', 'merges'); mg.appendChild(h('h4', '', 'Mutation Merges')); wrap.appendChild(mg);
    for (const M of MERGES) { const A = MUTATIONS[M.a], B = MUTATIONS[M.b], O = MUTATIONS[M.out]; const haveA = (S.mutations[M.a]?.lv || 0) >= M.need, haveB = !B || (S.mutations[M.b]?.lv || 0) >= 1, done = !!S.mutations[M.out]?.lv; const ok = haveA && haveB && !done && canAfford(M.cost);
      const r = h('div', 'merge' + (done ? ' done' : ok ? ' can' : '')); r.appendChild(icon(A?.icon || M.a, 40)); r.appendChild(h('span', 'plus', '+')); r.appendChild(icon(B?.icon || M.b, 40)); r.appendChild(h('span', 'plus', '→')); r.appendChild(icon(O.icon, 48));
      r.appendChild(h('div', 'mtxt', `<b>${O.name}</b><small>${A?.name || M.a} Lv.${M.need} + ${B?.name || 'Spin Push'}</small><div class="costs">${done ? '<span class="owned">✦ MERGED</span>' : costHtml(M.cost)}</div>`));
      const b = h('button', 'btn', done ? 'Done' : 'Merge'); b.disabled = !ok; b.onclick = () => { if (!ok) return; pay(M.cost); addMutation(M.out); this.celebrate(r); this.refresh(); }; r.appendChild(b); mg.appendChild(r); }
  }
  update(dt) {
    if (!this.scene) return; this.t += dt; this.idle += dt; const m = this.model;
    if (this.idle > 3) this.yawT += dt * 0.25;
    this.yaw = damp(this.yaw, this.yawT, 8, dt); this.pitch = damp(this.pitch, this.pitchT, 8, dt); this.dist = damp(this.dist, this.distT, 6, dt); this.tgt.lerp(this.tgtT, 1 - Math.exp(-5 * dt));
    m.update(dt, { vx: 0, vy: Math.sin(this.t) * 0.2, aimX: 0.2, aimY: 0.05 }); updateLook(m, dt, 1);
    m.root.rotation.y = this.yaw; this.ring.rotation.z += dt * 0.3; this.ring.material.opacity = 0.25 + Math.sin(this.t * 2) * 0.1;
    this.shield.visible = this.part === 'shield'; this.hl = Math.max(0, this.hl - dt);
    if (m.nucleus) m.nucleus.scale.setScalar((1 + (Object.keys(S.nodes).filter((k) => k.startsWith('nu')).length + (S.flags.bossSlot ? 1 : 0)) * 0.06) * (this.part === 'nucleus' ? 1.15 + Math.sin(this.t * 6) * 0.06 : 1));
    if (this.part === 'arms' && Math.random() < dt * 0.6) m.armState[Math.random() < 0.5 ? 0 : 1].wave = 1;
    m.u.uGlow.value = this.part === 'membrane' ? 0.15 + Math.sin(this.t * 4) * 0.1 + this.hl * 0.3 : this.hl * 0.3; m.u.uGlowC.value.set(0xffc0e0);
    const c = this.cam; c.position.set(this.tgt.x + Math.sin(0) * 0, this.tgt.y + Math.sin(this.pitch) * this.dist, Math.cos(this.pitch) * this.dist); c.lookAt(this.tgt);
    // hotspots follow projected anchors
    const R = this.viewer.getBoundingClientRect(); this.rect = R; c.aspect = R.width / R.height; c.updateProjectionMatrix(); m.root.updateMatrixWorld(true);
    for (const [k, a] of Object.entries(ANCHORS)) { const v = new THREE.Vector3(...a).multiplyScalar(S.size).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw); const behind = v.z < -0.2; v.project(c); const el = this.hotEls[k]; el.style.transform = `translate(${(v.x * 0.5 + 0.5) * R.width}px,${(-v.y * 0.5 + 0.5) * R.height}px) translate(-50%,-50%)`; el.classList.toggle('behind', behind); }
    if ((this._it = (this._it || 0) + dt) > 1 / 6) { this._it = 0; this.el?.querySelectorAll('.hot canvas, .phead canvas, .mslot canvas, .mcard canvas').forEach((cv) => { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); drawIcon(g, cv.dataset.icon, 0, 0, 1, this.t); }); }
  }
  render(r) {
    if (!this.scene || !this.rect) return; const R = this.rect, H = innerHeight;
    r.setScissorTest(true); r.setScissor(R.left, H - R.bottom, R.width, R.height); r.setViewport(R.left, H - R.bottom, R.width, R.height);
    r.clear(true, true); r.render(this.scene, this.cam); r.setScissorTest(false); r.setViewport(0, 0, innerWidth, innerHeight);
  }
}
