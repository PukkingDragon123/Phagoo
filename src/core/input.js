// Keyboard + mouse state with per-frame edges
class Input {
  constructor() {
    this.down = new Set(); this.pressed = new Set(); this.released = new Set();
    this.mouse = { x: 0, y: 0, nx: 0, ny: 0, l: false, r: false, lp: false, rp: false, lr: false, rr: false, wheel: 0, moved: false, ui: false };
    this.enabled = true; this.listeners = [];
    addEventListener('keydown', (e) => {
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code) || e.code === 'Space') e.preventDefault();
      if (e.repeat) return; this.down.add(e.code); this.pressed.add(e.code);
      for (const f of this.listeners) f(e.code, e);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.released.add(e.code); });
    addEventListener('blur', () => { this.down.clear(); this.mouse.l = this.mouse.r = false; });
    addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.moved = true;
      this.mouse.nx = (e.clientX / innerWidth) * 2 - 1; this.mouse.ny = -(e.clientY / innerHeight) * 2 + 1;
    });
    addEventListener('mousedown', (e) => {
      // mouse.ui: this press landed on an interactive DOM control (HUD button, menu, choice) — gameplay (gun trigger) ignores it
      this.mouse.ui = !!e.target?.closest?.('button, a, input, select, textarea, label, [data-ui], .btn, .wt-choice');
      if (e.button === 0) { this.mouse.l = true; this.mouse.lp = true; }
      if (e.button === 2) { this.mouse.r = true; this.mouse.rp = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouse.l = false; this.mouse.lr = true; }
      if (e.button === 2) { this.mouse.r = false; this.mouse.rr = true; }
    });
    addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  onKey(f) { this.listeners.push(f); return () => (this.listeners = this.listeners.filter((g) => g !== f)); }
  key(c) { return this.enabled && this.down.has(c); }
  hit(c) { return this.enabled && this.pressed.has(c); }
  up(c) { return this.enabled && this.released.has(c); }
  get lmb() { return this.enabled && this.mouse.l; } get rmb() { return this.enabled && this.mouse.r; }
  get lmbHit() { return this.enabled && this.mouse.lp; } get rmbHit() { return this.enabled && this.mouse.rp; }
  get lmbUp() { return this.enabled && this.mouse.lr; } get rmbUp() { return this.enabled && this.mouse.rr; }
  axis() {
    if (!this.enabled) return [0, 0];
    let x = 0, y = 0;
    if (this.down.has('KeyA') || this.down.has('ArrowLeft')) x -= 1;
    if (this.down.has('KeyD') || this.down.has('ArrowRight')) x += 1;
    if (this.down.has('KeyW') || this.down.has('ArrowUp')) y += 1;
    if (this.down.has('KeyS') || this.down.has('ArrowDown')) y -= 1;
    const l = Math.hypot(x, y); return l > 0 ? [x / l, y / l] : [0, 0];
  }
  endFrame() { this.pressed.clear(); this.released.clear(); const m = this.mouse; m.lp = m.rp = m.lr = m.rr = false; m.wheel = 0; m.moved = false; }
}
export const input = new Input();
