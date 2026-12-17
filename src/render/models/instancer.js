// One InstancedMesh per model part (spec §5.1). Each instance has a root matrix, per-node parameters
// (turret yaw, recoil, wheel spin …), a house colour and a tread scroll value.
import * as THREE from 'three';
import { MAT } from './kit.js';
import { getMaterial, HOUSE_TINTED, depthMaterialFor } from './materials.js';

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const bounds = new THREE.Sphere();
const local = new THREE.Matrix4(), tmp = new THREE.Matrix4(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);

// One byte per hull, shared by all its painted parts. Keep this on the battle's own
// geometry views: icons, previews and other battles use the same cached vertices.
const damageBuffer = (capacity) => new THREE.InstancedBufferAttribute(new Uint8Array(capacity), 1, true).setUsage(THREE.DynamicDrawUsage);
function paintedGeometry(source, damage) {
  const g = new THREE.BufferGeometry();
  Object.assign(g.attributes, source.attributes);
  g.setIndex(source.index);
  g.setAttribute('aDamage', damage);
  g.boundingSphere = source.boundingSphere;
  return g;
}

function release(scene, mesh) {
  const g = mesh.geometry;
  if (g.hasAttribute('aDamage')) {
    // The cached model owns the shared vertex buffers.
    g.setIndex(null);
    for (const name in g.attributes) if (name !== 'aDamage') g.deleteAttribute(name);
    g.dispose();
  }
  scene.remove(mesh);
  mesh.dispose();
}

/** A node's own transform: move to its pivot, then turn, slide or scale by `v`. Part geometry lives in this space. */
export function nodeLocal(node, v, out) {
  out.makeTranslation(node.pivot[0], node.pivot[1], node.pivot[2]);
  if (node.kind === 'rot') out.multiply(tmp.makeRotationAxis(AXES[node.axis], v));
  else if (node.kind === 'trans') { const a = AXES[node.axis]; out.multiply(tmp.makeTranslation(a.x * v, a.y * v, a.z * v)); }
  else if (node.kind === 'scale') out.multiply(tmp.makeScale(v, v, v));
  return out;
}

/** Matrices of every node at rest (default parameters) under `root`; parents are declared before children. */
export function nodeMatricesAtRest(def, root = new THREE.Matrix4()) {
  const out = {};
  for (const [name, node] of Object.entries(def.nodes)) {
    out[name] = node.parent ? new THREE.Matrix4().multiplyMatrices(out[node.parent], nodeLocal(node, node.value, new THREE.Matrix4())) : root.clone();
  }
  return out;
}

export class InstancedModel {
  constructor(def, scene, { capacity = 8, castShadow = true, damageable = false } = {}) {
    this.def = def;
    this.scene = scene;
    this.castShadow = castShadow;
    this.capacity = capacity;
    this.damage = damageable ? damageBuffer(capacity) : null;
    this.count = 0;
    this.handles = [];
    this.nodeNames = Object.keys(def.nodes);
    this.nodeIndex = Object.fromEntries(this.nodeNames.map((n, i) => [n, i]));
    this.nodeMatrices = this.nodeNames.map(() => new THREE.Matrix4());
    this.partNode = def.parts.map((p) => this.nodeIndex[p.node]);
    this.meshes = def.parts.map((part) => this.createMesh(part, capacity));
  }

  createMesh(part, capacity) {
    const painted = part.material === MAT.HOUSE || part.material === MAT.PAINT || part.material === MAT.METAL;
    const geometry = this.damage && painted ? paintedGeometry(part.geometry, this.damage) : part.geometry;
    const mesh = new THREE.InstancedMesh(geometry, getMaterial(part.material), capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = this.castShadow && part.material !== MAT.LIGHT && part.material !== MAT.HOUSE_LIGHT;
    mesh.receiveShadow = true;
    if (HOUSE_TINTED.has(part.material)) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    if (part.material === MAT.TREAD) {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      attr.setUsage(THREE.DynamicDrawUsage);
      part.geometry.setAttribute('aTread', attr);
    }
    if (mesh.castShadow) mesh.customDepthMaterial = depthMaterialFor(mesh);
    this.scene.add(mesh);
    return mesh;
  }

  add() {
    if (this.count === this.capacity) this.grow();
    const handle = { slot: this.count, matrix: new THREE.Matrix4(), params: {}, color: new THREE.Color(1, 1, 1), visible: true };
    this.handles[this.count++] = handle;
    return handle;
  }

  remove(handle) {
    if (handle.slot < 0) return;
    const last = this.handles[this.count - 1];
    if (last !== handle) { last.slot = handle.slot; this.handles[handle.slot] = last; }
    this.handles[--this.count] = undefined;
    handle.slot = -1;
  }

  grow() {
    const capacity = this.capacity * 2;
    if (this.damage) {
      const larger = damageBuffer(capacity);
      larger.array.set(this.damage.array);
      this.damage = larger;
    }
    this.meshes = this.meshes.map((old, i) => {
      const part = this.def.parts[i];
      const oldTread = part.geometry.getAttribute('aTread')?.array ?? null;
      release(this.scene, old);
      const mesh = this.createMesh(part, capacity);
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (old.instanceColor) mesh.instanceColor.array.set(old.instanceColor.array);
      if (oldTread) part.geometry.getAttribute('aTread').array.set(oldTread);
      return mesh;
    });
    this.capacity = capacity;
  }

  // A camera only changes GPU slots. Keep logical handles and fog visibility intact
  // for selection, simulation events, wrecks and the next frame after a camera jump.
  update(frustum = null) {
    const nodes = this.def.nodes;
    let changed = false, drawn = 0;
    for (let i = 0; i < this.count; i++) {
      const h = this.handles[i];
      if (frustum) {
        if (!h.visible) continue;
        bounds.center.setFromMatrixPosition(h.matrix);
        // Allow for projecting parts and shadows cast into view, including from aircraft.
        bounds.radius = 2 * (this.def.radius ?? 1) + 1 + Math.max(0, bounds.center.y);
        if (!frustum.intersectsSphere(bounds)) continue;
      }
      const s = drawn++;
      if (this.damage) {
        const amount = Math.round(255 * (h.params.damage ?? 0));
        if (this.damage.array[s] !== amount) { this.damage.array[s] = amount; changed = true; }
      }
      if (!h.visible) { for (const mesh of this.meshes) mesh.setMatrixAt(s, hidden); continue; }
      for (let n = 0; n < this.nodeNames.length; n++) {
        const node = nodes[this.nodeNames[n]];
        const out = this.nodeMatrices[n];
        if (!node.parent) { out.copy(h.matrix); continue; }
        nodeLocal(node, h.params[node.param] ?? node.value, local);
        out.multiplyMatrices(this.nodeMatrices[this.nodeIndex[node.parent]], local);
      }
      for (let p = 0; p < this.meshes.length; p++) {
        const mesh = this.meshes[p];
        mesh.setMatrixAt(s, this.nodeMatrices[this.partNode[p]]);
        if (mesh.instanceColor) mesh.setColorAt(s, h.color);
        const tread = mesh.geometry.attributes.aTread;
        if (tread) tread.array[s] = h.params.tread ?? 0;
      }
    }
    if (changed) this.damage.needsUpdate = true;
    for (let p = 0; p < this.meshes.length; p++) {
      const mesh = this.meshes[p];
      mesh.count = drawn;
      if (!drawn) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const tread = mesh.geometry.attributes.aTread;
      if (tread) tread.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of this.meshes) release(this.scene, mesh);
  }
}
