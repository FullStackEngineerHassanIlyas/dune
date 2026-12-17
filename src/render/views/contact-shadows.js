// Short-range occlusion directly under the tracks and boots, even on Low with the sun
// shadow map off. All visible figures share one draw, independent of the unit types.
import * as THREE from 'three';

export class ContactShadows {
  constructor(scene) {
    this.scene = scene;
    this.geometry = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 offset;
        void main() {
          offset = uv * 2.0 - 1.0;
          // The normally unused last row holds the footprint radius.
          vec3 p = position * vec3(2.5, 1.0, 2.1) * instanceMatrix[0].w;
          vec3 world = mat3(instanceMatrix) * p + instanceMatrix[3].xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(world + vec3(0.0, 0.008, 0.0), 1.0);
        }`,
      fragmentShader: `
        varying vec2 offset;
        void main() {
          vec2 d = max(abs(offset) - vec2(0.32, 0.27), 0.0);
          gl_FragColor = vec4(0.026, 0.012, 0.006, 0.58 * (1.0 - smoothstep(0.0, 0.67, length(d))));
        }`,
    });
    this.reserve(64);
  }

  reserve(capacity) {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = this.mesh?.count ?? 0;
    if (this.mesh) {
      mesh.instanceMatrix.array.set(this.mesh.instanceMatrix.array);
      this.scene.remove(this.mesh);
      this.mesh.dispose();
    }
    this.scene.add(mesh);
    this.mesh = mesh;
  }

  add(pose, radius) {
    if (this.mesh.count === this.mesh.instanceMatrix.count) this.reserve(this.mesh.count * 2);
    const slot = this.mesh.count++;
    this.mesh.setMatrixAt(slot, pose);
    this.mesh.instanceMatrix.array[slot * 16 + 3] = radius;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
