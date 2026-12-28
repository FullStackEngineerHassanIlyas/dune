// Shots with a body (spec §5.4): rockets, mini-rockets and Deviator gas rockets fly as a small rocket model
// (docs/research/raw/visual-units.md: slim orange rockets with white noses and small fins), the Death Hand
// as its missile; each rides its arc nose along its path — up the climb, down the fall — spinning about
// its axis as it goes. shotPoint and arcHeight are the one path the bodies and the trails (shot-fx.js) share.
import * as THREE from 'three';
import { HOUSES } from '../../data/houses.js';
import { InstancedModel } from '../models/instancer.js';
import { modelDef } from '../models/index.js';
import { poseMatrix } from './pose.js';

/** Height above the straight line at fraction t of a flight `total` tiles long: rockets arc a little, the Death Hand climbs high. */
export function arcHeight(kind, t, total) {
  if (kind === 'deathHand') return 4 * t * (1 - t) * Math.max(3, total * 0.4);
  if (kind === 'rocket' || kind === 'gas') return 4 * t * (1 - t) * Math.min(1.2, 0.15 + total * 0.06);
  return 0;
}

/** How high above the ground under it shot `p` leaves its gun: 0.35 (the Death Hand 0.5) plus the gun's altitude. */
export const launchLift = (p) => (p.projectile === 'deathHand' ? 0.5 : 0.35) + (p.fromAlt ?? 0);

/**
 * Where shot `p` is at `alpha` between ticks, written into `out`: its position (x, y, z), the unit vector
 * of its flight (dx, dy, dz) and its speed along that path. If the launch was unseen or skipped,
 * use the default lift. A drawn barrel supplies its own position and elevation.
 */
export function shotPoint(p, alpha, heightAt, out, launch, unit) {
  const x = p.px + (p.x - p.px) * alpha, z = p.py + (p.y - p.py) * alpha;
  const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1;
  const t = Math.min(1, Math.hypot(x - p.sx, z - p.sy) / total);
  // Blend out the barrel offset over the original flight. Only a visible unit already
  // guaranteed a direct hit contributes an offset at the other end. Never move p.
  const ox = launch ? launch.mx - p.sx : 0, oz = launch ? launch.mz - p.sy : 0;
  const ex = unit ? unit.x - p.tx : 0, ez = unit ? unit.y - p.ty : 0;
  out.x = x + ox * (1 - t) + ex * t;
  out.z = z + oz * (1 - t) + ez * t;
  const from = launch ? launch.lift : launchLift(p), to = (p.projectile === 'deathHand' ? 0.5 : 0.2) + (p.toAlt ?? 0);
  out.y = heightAt(out.x, out.z) + from + (to - from) * t + arcHeight(p.projectile, t, total);
  let gx = p.x - p.px, gz = p.y - p.py;   // this tick's step, which follows a homing shot's turns
  if (gx === 0 && gz === 0) { gx = p.tx - p.sx; gz = p.ty - p.sy; }
  const step = Math.hypot(gx, gz) || 1;
  gx = gx / step * total + ex - ox;
  gz = gz / step * total + ez - oz;
  const g = Math.hypot(gx, gz) || 1;
  // d/dt of the quadratic arc. A clamped central difference halved the slope at each end.
  const rise = (to - from + 4 * (1 - 2 * t) * arcHeight(p.projectile, 0.5, total)) / g;
  const n = Math.hypot(1, rise);
  out.dx = gx / g / n;
  out.dz = gz / g / n;
  out.dy = rise / n;
  out.speed = (p.speed ?? 0) * n;
  out.travelled = t * total;
  return out;
}

/** Shots that fly as a model, and how big: Troopers' and Ornithopters' mini-rockets are smaller. */
const BODIES = new Set(['rocket', 'gas', 'deathHand']);
const SCALE = { miniRocket: 0.72, trooperRocket: 0.72, turretRocket: 1.1 };
const scale = new THREE.Vector3(), roll = new THREE.Matrix4(), up = { x: 0, y: 1, z: 0 };

export class MissileViews {
  constructor(scene) {
    this.scene = scene;
    this.model = null;     // the Death Hand
    this.rockets = null;   // every other rocket
    this.handles = new Map();
    this.pt = { x: 0, y: 0, z: 0, dx: 1, dy: 0, dz: 0, speed: 0, travelled: 0 };
  }

  sync(world, alpha, heightAt, seen = () => true, trails) {
    for (const p of world.projectiles.values()) {
      if (!BODIES.has(p.projectile)) continue;
      const dh = p.projectile === 'deathHand';
      let h = this.handles.get(p.id);
      if (!h) {
        const model = dh ? (this.model ??= new InstancedModel(modelDef('deathHandMissile'), this.scene))
          : (this.rockets ??= new InstancedModel(modelDef('rocket'), this.scene, { capacity: 16 }));
        h = model.add();
        h.model = model;
        h.size = dh ? 1 : SCALE[p.weapon] ?? 1;
        h.spin = Math.random() * Math.PI * 2;
        h.color.set(HOUSES[p.house]?.color ?? 0xffffff);
        this.handles.set(p.id, h);
      }
      const s = shotPoint(p, alpha, heightAt, this.pt, trails?.get(p.id));
      const heading = Math.atan2(s.dz, s.dx), pitch = Math.atan2(s.dy, Math.hypot(s.dx, s.dz));
      up.x = -Math.cos(heading) * Math.sin(pitch);
      up.y = Math.cos(pitch);
      up.z = -Math.sin(heading) * Math.sin(pitch);
      poseMatrix(h.matrix, s.x, s.y, s.z, heading, up);   // nose up the climb, down the fall
      h.matrix.multiply(roll.makeRotationX(h.spin + s.travelled * (dh ? 0.8 : 3)));
      if (h.size !== 1) h.matrix.scale(scale.setScalar(h.size));
      h.visible = seen(s.x, s.z);
    }
    for (const [id, h] of this.handles) if (!world.projectiles.has(id)) { h.model.remove(h); this.handles.delete(id); }
    this.model?.update();
    this.rockets?.update();
  }

  /** Frees the missile and rocket meshes (the models' shared geometry and materials stay). */
  dispose() {
    this.model?.dispose();
    this.rockets?.dispose();
    this.model = this.rockets = null;
    this.handles.clear();
  }
}
