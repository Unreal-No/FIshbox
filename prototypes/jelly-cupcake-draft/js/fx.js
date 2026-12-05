// fx.js: bubbles, sugar stars and other small effects (owner: scene agent).
import * as THREE from 'three';

const SUGAR = ['#ffb3c7', '#ffe08a', '#b9f3d0', '#c9b8ff', '#9fe7ff'];

/**
 * @returns {{sugars: [{pos, eaten}], bubble(pos, size), burst(pos, size), dropSugar(pos, size), eat(sugar), update(dt, {size, floorY, time})}}
 */
export function makeFx(scene) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(26, 24, 2, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.35, 'rgba(210,245,255,0.35)'); gr.addColorStop(0.85, 'rgba(170,230,255,0.25)'); gr.addColorStop(1, 'rgba(170,230,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  const bubbleTex = new THREE.CanvasTexture(c);
  const bubbles = [];
  const sugars = [];
  const sugarGeo = new THREE.OctahedronGeometry(0.075, 0);

  function bubble(p, size) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthWrite: false }));
    s.position.copy(p); const r = (0.05 + Math.random() * 0.07) * size; s.scale.set(r, r, r);
    scene.add(s); bubbles.push({ s, age: 0, life: 2.2 + Math.random(), ph: Math.random() * 6, size });
  }
  function burst(p, size) {
    for (let i = 0; i < 4; i++) bubble(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5 * size, 0.2 * size, 0.3)), size);
  }
  function dropSugar(p, size) {
    const col = SUGAR[Math.floor(Math.random() * SUGAR.length)];
    const m = new THREE.Mesh(sugarGeo, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.5, roughness: 0.35 }));
    m.position.copy(p); m.scale.setScalar(size); scene.add(m);
    const s = { m, pos: m.position, t: 0, ph: Math.random() * 6, eaten: false, gone: 0 };
    sugars.push(s);
    return s;
  }
  let time = 0;
  function eat(s) { s.eaten = true; s.gone = time + 0.4; }

  function update(dt, { size, floorY }) {
    time += dt;
    for (const s of sugars) {
      s.t += dt;
      s.m.rotation.set(s.t * 1.3, s.t * 0.9, 0);
      if (s.eaten) { s.m.scale.multiplyScalar(Math.exp(-dt * 12)); continue; }
      s.m.position.y = Math.max(floorY, s.m.position.y - 0.12 * size * dt);
      s.m.position.x += Math.sin(s.t * 1.7 + s.ph) * 0.12 * size * dt;
    }
    for (let i = sugars.length - 1; i >= 0; i--) if (sugars[i].eaten && time > sugars[i].gone) { scene.remove(sugars[i].m); sugars[i].m.material.dispose(); sugars.splice(i, 1); }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i]; b.age += dt;
      b.s.position.y += 0.45 * b.size * dt; b.s.position.x += Math.sin(b.age * 3 + b.ph) * 0.1 * b.size * dt;
      b.s.material.opacity = Math.min(1, b.age * 4) * (1 - b.age / b.life);
      if (b.age > b.life) { scene.remove(b.s); b.s.material.dispose(); bubbles.splice(i, 1); }
    }
  }
  return { sugars, bubble, burst, dropSugar, eat, update };
}
