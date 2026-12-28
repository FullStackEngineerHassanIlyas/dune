// A single batch of short-lived brass props. No simulation bodies or per-shot meshes.
import * as THREE from 'three';
import { MAT, lathe } from './models/kit.js';
import { getMaterial } from './models/materials.js';

export class Casings {
  constructor(scene, capacity) {
    const brass = lathe([[0, -0.06], [0.027, -0.06], [0.027, -0.048], [0.021, -0.045],
      [0.022, 0.06], [0.016, 0.06], [0.016, 0.025], [0, 0.025]], 8, { color: 0xffb23c, glow: 1.35 });
    const color = brass.attributes.color, pos = brass.attributes.position;
    for (let i = 0; i < color.count; i++) {
      if (pos.getY(i) < -0.048) color.setXYZ(i, 1.6, 0.94, 0.33);
      if (Math.abs(pos.getY(i) - 0.025) < 0.001) color.setXYZ(i, 0.05, 0.02, 0.01);
    }
    const mesh = this.mesh = new THREE.InstancedMesh(brass, getMaterial(MAT.METAL), capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.parts = Array.from({ length: capacity }, () => ({}));
    this.pose = new THREE.Matrix4();
    this.scale = new THREE.Vector3();
    this.rotation = new THREE.Euler();
    this.n = 0;
    scene.add(mesh);
  }

  eject(x, y, z, dir) {
    if (this.n === this.parts.length) return;
    const p = this.parts[this.n++], c = Math.cos(dir), s = Math.sin(dir);
    p.age = 0;
    p.x = x - c * 0.12 - s * 0.19;
    p.y = y;
    p.z = z - s * 0.12 + c * 0.19;
    p.vx = -s * 1.32 - c * 0.52;
    p.vz = c * 1.32 - s * 0.52;
    p.vy = 1.55;
    p.yaw = -dir;
    p.bounced = p.rest = false;
  }

  update(dt, heightAt, seen) {
    if (!dt || !this.n) return;
    const mesh = this.mesh;
    mesh.count = 0;
    for (let i = 0; i < this.n;) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age >= 1.3) {
        this.parts[i] = this.parts[--this.n];
        this.parts[this.n] = p;
        continue;
      }
      i++;
      if (!p.rest) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (p.vy - 4.5 * dt) * dt;
        p.vy -= 9 * dt;
        const floor = heightAt(p.x, p.z) + 0.024;
        if (p.y <= floor) {
          p.y = floor;
          p.rest = p.bounced;
          p.bounced = true;
          p.vy = 0.73; p.vx *= 0.35; p.vz *= 0.35;
        }
      }
      if (!seen(p.x, p.z)) continue;
      const spin = p.bounced ? Math.PI / 2 : p.age * 23;
      this.pose.makeRotationFromEuler(this.rotation.set(0, p.yaw + Math.min(p.age, 0.6) * 5, spin, 'YXZ'));
      this.pose.scale(this.scale.setScalar(Math.min(1, (1.3 - p.age) * 5)));
      mesh.setMatrixAt(mesh.count++, this.pose.setPosition(p.x, p.y, p.z));
    }
    if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.n = 0;
  }
}
