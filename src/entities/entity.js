// Base entity with liquid physics against the room SDF.
import * as THREE from 'three';
const G = [0, 0], FL = [0, 0];
let NEXT = 1;
export class Entity {
  constructor(game, x, y, r = 0.5) {
    this.game = game; this.id = NEXT++; this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.r = r; this.mass = 1;
    this.drag = 3; this.flowK = 0.8; this.bounce = 0.25; this.alive = true; this.team = 'neutral'; this.solid = true;
    this.hp = 1; this.maxHp = 1; this.iframes = 0; this.obj = new THREE.Group(); this.hitIds = new Map(); this.collideWalls = true; this.pushable = true;
    this.onWall = false; this.wallN = [0, 0];
  }
  physics(dt) {
    const room = this.game.room; if (!room) return;
    const k = Math.exp(-this.drag * dt); this.vx *= k; this.vy *= k;
    if (this.flowK) { room.flowAt(this.x, this.y, FL); this.x += FL[0] * this.flowK * dt; this.y += FL[1] * this.flowK * dt; }
    // substep to avoid tunnelling
    const sp = Math.hypot(this.vx, this.vy) * dt, n = Math.min(6, Math.max(1, Math.ceil(sp / (this.r * 0.5))));
    this.onWall = false;
    for (let i = 0; i < n; i++) { this.x += (this.vx * dt) / n; this.y += (this.vy * dt) / n; if (this.collideWalls) this.collide(room.field); }
  }
  collide(F) {
    const sd = F.sample(this.x, this.y), pen = sd + this.r;
    if (pen > 0) {
      F.grad(this.x, this.y, G); this.x -= G[0] * pen; this.y -= G[1] * pen;
      const vn = this.vx * G[0] + this.vy * G[1];
      if (vn > 0) { this.vx -= vn * G[0] * (1 + this.bounce); this.vy -= vn * G[1] * (1 + this.bounce); this.onWallHit?.(vn); }
      this.onWall = true; this.wallN[0] = -G[0]; this.wallN[1] = -G[1];
    }
  }
  push(fx, fy) { this.vx += fx / this.mass; this.vy += fy / this.mass; }
  dist(o) { return Math.hypot(o.x - this.x, o.y - this.y); }
  sync() { this.obj.position.set(this.x, this.y, 0); }
  update(dt) {}
  takeHit(h) { return false; }
  remove() { this.alive = false; this.obj.parent?.remove(this.obj); this.onRemove?.(); }
}
