// cupcake.js: the jelly's home (owner: scene agent).
// Cupcake local frame: base at y=0, cup wrapper up to y≈0.55, the GLB's frosting was cut at y≈0.64
// and the hole is covered by procedural cream. The jelly's origin sits at y=SEAT when home.
import * as THREE from 'three';

export const SEAT = 0.87;

export function softMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.55, metalness: 0, envMapIntensity: 0.55 });
  m.emissiveMap = src.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.28;
  return m;
}

/**
 * @param {THREE.Mesh} cupMesh the cupcake mesh from the GLB
 * @returns {{group, squash: number, bump(amount), update(dt, {jellyHome: bool, time})}}
 *   squash: 1 = rest; main.js scales the seat height by it.
 */
export function makeCupcake(cupMesh) {
  const group = new THREE.Group();
  const body = new THREE.Group(); // squashes; the shadow does not
  cupMesh.material = softMaterial(cupMesh.material);
  body.add(cupMesh);
  const creamMat = new THREE.MeshStandardMaterial({ color: '#f6f1ea', roughness: 0.75, envMapIntensity: 0.5, emissive: '#f6f1ea', emissiveIntensity: 0.12 });
  const cream = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), creamMat);
  cream.scale.set(0.5, 0.2, 0.5); cream.position.set(0, 0.6, 0);
  const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 16, 48), creamMat);
  swirl.rotation.x = Math.PI / 2; swirl.position.set(0, 0.74, 0); swirl.scale.set(1, 1, 0.8);
  const dollop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), creamMat);
  dollop.position.set(0, 0.84, 0); dollop.scale.set(1, 0.85, 1);
  body.add(cream, swirl, dollop);
  group.add(body);

  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(20,30,60,0.38)'); gr.addColorStop(1, 'rgba(20,30,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005; shadow.scale.set(1, 0.7, 1);
  group.add(shadow);

  const api = {
    group, squash: 1, v: 0,
    bump(amount) { api.v -= amount; },
    update(dt) {
      api.v += (-(api.squash - 1) * 70 - api.v * 8) * dt; api.squash += api.v * dt;
      body.scale.set(1 / Math.sqrt(api.squash), api.squash, 1 / Math.sqrt(api.squash));
    },
  };
  return api;
}
