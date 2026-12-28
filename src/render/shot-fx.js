// Shots in flight (spec §5.4): each frame, every projectile the viewer can see leaves its trace along the
// one path it shares with its body (views/missile-views.js shotPoint) — a tracer for bullets, a glowing
// streak for shells, the sonic ripple — and rockets, Deviator gas and the Death Hand an exhaust flare and a
// smoke trail laid evenly from the launcher on, whatever the frame rate, that lingers for seconds,
// spreading and drifting (docs/research/raw/units.md "Projectiles": the rocket family's smoke-trail frames).
// Trail records are pooled, so a shot allocates nothing.
import { shotPoint, launchLift } from './views/missile-views.js';

const SMOKY = new Set(['rocket', 'gas', 'deathHand']);
const TRAIL_SCALE = { miniRocket: 0.65, trooperRocket: 0.65 };

// Never join two glimpses across a hidden patch, including a whole flight between frames.
function visibleSpan(x0, z0, x1, z1, seen) {
  if (!Number.isFinite(x0 + z0 + x1 + z1)) return false;
  // Check only the fog cells the line occupies. At a corner it crosses both edges at once.
  let x = Math.floor(x0), z = Math.floor(z0);
  const endX = Math.floor(x1), endZ = Math.floor(z1), dx = x1 - x0, dz = z1 - z0;
  const sx = Math.sign(dx), sz = Math.sign(dz);
  while (seen(x, z)) {
    if (x === endX && z === endZ) return true;
    const across = x === endX ? Infinity : (x + (sx > 0 ? 1 : 0) - x0) / dx;
    const down = z === endZ ? Infinity : (z + (sz > 0 ? 1 : 0) - z0) / dz;
    if (across <= down) x += sx;
    if (down <= across) z += sz;
  }
  return false;
}

export class ShotFx {
  constructor(effects) {
    this.effects = effects;
    this.trails = new Map();   // shot id → muzzle and last visible trace
    this.spare = [];
    this.frame = 0;
    this.pt = { x: 0, y: 0, z: 0, dx: 1, dy: 0, dz: 0, speed: 0, travelled: 0 };
    this.sweep = (r, id) => { if (r.frame !== this.frame) { this.trails.delete(id); this.spare.push(r); } };   // landed shots' records back to the pool
  }

  start(id, x, y, z, lift) {
    const r = this.spare.pop() ?? {};
    r.x = r.mx = x;
    r.z = r.mz = z;
    r.y = y;
    r.lift = lift;
    r.visible = true;
    r.frame = this.frame;
    this.trails.set(id, r);
    return r;
  }

  // The sim removes the shot before its last sample can be rendered. Complete that
  // segment now, even if both launch and contact arrived in the same frame.
  finish(e, x, y, z, seen) {
    const r = this.trails.get(e.shotId);
    if (!r?.visible || !visibleSpan(r.x, r.z, x, z, seen)) return;
    const dx = x - r.x, dy = y - r.y, dz = z - r.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.001) return;
    if (SMOKY.has(e.projectile)) {
      this.effects.rocketTrail(e.projectile, r.x, r.y, r.z, x, y, z, dx / d, dy / d, dz / d, 0, TRAIL_SCALE[e.weapon] ?? 1);
    } else this.effects.tracer(x, y, z, dx, dy, dz, e.weapon, e.projectile, 1);
  }

  /** alpha: between the last two ticks; heightAt(x, z): the ground; seen(x, z): whether the viewer sees that spot. */
  update(world, alpha, heightAt, seen) {
    const fx = this.effects, s = this.pt, frame = ++this.frame;
    for (const p of world.projectiles.values()) {
      let r = this.trails.get(p.id);
      const smoky = SMOKY.has(p.projectile);
      const u = !smoky && p.target?.kind === 'unit' ? world.units.get(p.target.id) : null;
      shotPoint(p, alpha, heightAt, s, r, u && !u.inside && seen(u.x, u.y) ? u : null);
      const visible = seen(s.x, s.z);
      if (p.projectile === 'sonic') {
        if (visible) fx.sonic(s.x, s.y, s.z, Math.atan2(s.dz, s.dx));
        continue;
      }
      if (!r && smoky) {
        const lift = launchLift(p);
        r = this.start(p.id, p.sx, heightAt(p.sx, p.sy) + lift, p.sy, lift);
        r.visible = seen(p.sx, p.sy);
      }
      if (r) r.frame = frame;
      if (!smoky) {
        if (visible) {
          const span = r ? Math.hypot(s.x - r.x, s.y - r.y, s.z - r.z) : 0;
          const flown = Math.hypot(s.x - (r?.mx ?? p.sx), s.z - (r?.mz ?? p.sy));
          const len = Math.min(Math.max(span, p.projectile === 'shell' ? 0.95 : 0.55), flown);
          const tail = r?.visible !== false && visibleSpan(s.x - s.dx * len, s.z - s.dz * len, s.x, s.z, seen) ? len : 0;
          fx.tracer(s.x, s.y, s.z, s.dx * tail, s.dy * tail, s.dz * tail, p.weapon, p.projectile, 1);
        }
        if (r) { r.x = s.x; r.y = s.y; r.z = s.z; r.visible = visible; }
        continue;
      }
      if (!visible || !r.visible || !visibleSpan(r.x, r.z, s.x, s.z, seen)) {
        r.x = s.x; r.y = s.y; r.z = s.z; r.visible = visible;
        continue;
      }
      const d = Math.hypot(s.x - r.x, s.y - r.y, s.z - r.z);
      const laid = fx.rocketTrail(p.projectile, r.x, r.y, r.z, s.x, s.y, s.z, s.dx, s.dy, s.dz, s.speed, TRAIL_SCALE[p.weapon] ?? 1);
      const f = d > 0 ? Math.min(1, laid / d) : 0;
      r.x += (s.x - r.x) * f;
      r.y += (s.y - r.y) * f;
      r.z += (s.z - r.z) * f;
    }
    this.trails.forEach(this.sweep);
  }
}
