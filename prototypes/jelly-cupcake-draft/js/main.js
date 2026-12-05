// main.js: wiring only (owner: integrator). Renderer, loading, composition of the modules,
// input and the control dock. Behaviour lives in brain.js, looks in jellyMaterial.js / cupcake.js /
// fx.js / face.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBrain, LABEL } from './brain.js';
import { makeJellyMaterial } from './jellyMaterial.js';
import { makeCupcake, SEAT } from './cupcake.js';
import { makeFx } from './fx.js';
import { makeFace } from './face.js';

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight('#fff6ee', 1.3); key.position.set(-3, 6, 8);
scene.add(key, new THREE.HemisphereLight('#ffffff', '#8aa0c8', 0.6));

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 0, 20);
const env = { hw: 1, hh: 1, barH: 46 };
const S = { size: 1.4, energy: 1, auto: true };

/* ---------- models ---------- */
const loader = new GLTFLoader();
// models ship as glTF JSON with the geometry as base64 (artifacts serve neither .glb nor data: fetches):
// rebuild a GLB in memory and hand it to the loader; the texture loads from media/
async function loadPart(name) {
  const res = await fetch(`media/${name}.gltf.json`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const j = await res.json();
  const raw = atob(j.extras.binBase64); delete j.extras.binBase64;
  const bin = new Uint8Array((raw.length + 3) & ~3);
  for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
  let json = new TextEncoder().encode(JSON.stringify(j));
  const jl = (json.length + 3) & ~3, pad = new Uint8Array(jl).fill(0x20); pad.set(json); json = pad;
  const glb = new ArrayBuffer(12 + 8 + jl + 8 + bin.length), dv = new DataView(glb), u8 = new Uint8Array(glb);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.byteLength, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(json, 20);
  dv.setUint32(20 + jl, bin.length, true); dv.setUint32(24 + jl, 0x004e4942, true); u8.set(bin, 28 + jl);
  return loader.parseAsync(glb, new URL('media/', location.href).href);
}
let jellyGltf, cupGltf;
try {
  [jellyGltf, cupGltf] = await Promise.all([loadPart('jelly'), loadPart('cup')]);
} catch (e) {
  document.getElementById('loading').textContent = 'โหลดโมเดลไม่สำเร็จ: ' + (e?.message ?? e);
  throw e;
}
document.getElementById('loading').remove();
const meshOf = (g) => { let m; g.scene.traverse((o) => { if (o.isMesh) m = o; }); return m; };

/* ---------- composition ---------- */
const cup = makeCupcake(meshOf(cupGltf));
scene.add(cup.group);

const jelly = new THREE.Group();
jelly.rotation.order = 'ZYX';
const jellyMesh = meshOf(jellyGltf);
const jm = makeJellyMaterial(jellyMesh.material);
jellyMesh.material = jm.material;
jelly.add(jellyMesh);
scene.add(jelly);

const fx = makeFx(scene);
const face = makeFace(jelly, jellyMesh, { deformPoint: (p, out) => jm.deformPoint(p, out) });
const brain = createBrain();
const J = brain.J;
const pointer = { active: false, pos: new THREE.Vector3() };

const home = new THREE.Vector3();
const pxToWorldY = (px) => env.hh - (px / innerHeight) * 2 * env.hh;
function placeHome() {
  home.set(env.hw - 2.0 * S.size - 0.6, pxToWorldY(innerHeight - env.barH) + 0.02, 0);
  cup.group.position.copy(home); cup.group.scale.setScalar(S.size);
}
const seat = () => new THREE.Vector3(home.x, home.y + SEAT * S.size * cup.squash, 0);
const world = () => ({
  size: S.size, energy: S.energy, auto: S.auto, seat, floorY: home.y + 0.4 * S.size,
  hw: env.hw, hh: env.hh, sugars: fx.sugars, pointer,
});
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  env.hh = Math.tan(THREE.MathUtils.degToRad(15)) * 20; env.hw = env.hh * camera.aspect;
  placeHome();
}

const statusEl = document.getElementById('status');
let time = 0, lastBurst = -9;
function step(dt) {
  time += dt;
  const events = brain.step(dt, world());
  for (const e of events) {
    if (e.type === 'state') statusEl.textContent = LABEL[e.state] ?? e.state;
    else if (e.type === 'pulse') {
      const n = Math.random() < 0.85 ? Math.max(1, Math.round((e.strength ?? 1) * 1.5)) : 0;
      for (let i = 0; i < n; i++) fx.bubble(e.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3 * S.size, -0.1 * S.size, 0.2)), S.size);
    }
    else if (e.type === 'crouch') cup.bump(0.4);
    else if (e.type === 'happy') { if (time - lastBurst > 0.3) { fx.burst(J.pos, S.size); lastBurst = time; } }
    else if (e.type === 'eat') fx.eat(e.sugar);
    else if (e.type === 'cupBump') cup.bump(e.amount);
  }
  cup.update(dt, { jellyHome: J.state === 'home', time, jellyPos: J.pos });
  const extra = face.update(dt, { time, J, pointer, events, size: S.size, sugars: fx.sugars });
  jm.update({ time, pulse: J.pulse, phase: J.phase, lag: J.lag, squash: J.squash * extra.squash, yaw: J.yaw + extra.yaw, glide: J.glide ?? 0 });
  jelly.position.copy(J.pos);
  jelly.rotation.set(0, J.yaw + extra.yaw, J.tilt + extra.tilt);
  jelly.scale.setScalar(S.size);
  fx.update(dt, { size: S.size, floorY: home.y + 0.5 * S.size, time });
}

/* ---------- input ---------- */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function hit(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  ray.setFromCamera(ndc, camera);
  if (ray.intersectObject(jelly, true).length) return 'jelly';
  if (ray.intersectObject(cup.group, true).length) return 'cup';
  return null;
}
const toWorld = (e) => new THREE.Vector3((e.clientX / innerWidth * 2 - 1) * env.hw, (1 - e.clientY / innerHeight * 2) * env.hh, 0);
function dropSugar(p) {
  if (fx.sugars.filter((s) => !s.eaten).length >= 12) return; // keep the screen tidy
  fx.dropSugar(p, S.size);
  if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch();
}
let hoverCheck = 0;
canvas.addEventListener('pointermove', (e) => {
  pointer.active = true; pointer.pos.copy(toWorld(e));
  if (performance.now() - hoverCheck < 80) return; hoverCheck = performance.now();
  canvas.classList.toggle('hot', !!hit(e));
});
canvas.addEventListener('pointerleave', () => { pointer.active = false; });
canvas.addEventListener('pointerdown', (e) => {
  const h = hit(e);
  if (h === 'jelly') { if (J.state === 'home') brain.launch(); else brain.happy(); }
  else if (h === 'cup') { cup.bump(2); brain.goHome(); }
  else dropSugar(toWorld(e));
});

/* ---------- dock ---------- */
const $ = (id) => document.getElementById(id);
$('go').onclick = () => brain.launch();
$('home').onclick = () => brain.goHome();
$('auto').onchange = (e) => { S.auto = e.target.checked; };
$('size').oninput = (e) => { S.size = e.target.value / 100; $('sizeVal').textContent = e.target.value + '%'; placeHome(); };
$('energy').oninput = (e) => { S.energy = e.target.value / 100; $('energyVal').textContent = e.target.value + '%'; };
$('bgs').onclick = (e) => {
  const b = e.target.closest('[data-bg]'); if (!b) return;
  for (const c of $('bgs').children) c.setAttribute('aria-pressed', String(c === b));
  for (const k of ['desk', 'sea', 'grey']) $('bg-' + k).hidden = k !== b.dataset.bg;
};
$('hide').onclick = () => { $('dock').hidden = true; $('show').hidden = false; };
$('show').onclick = () => { $('dock').hidden = false; $('show').hidden = true; };

/* ---------- loop ---------- */
addEventListener('resize', resize);
resize();
brain.placeAt(seat());
let last = performance.now();
const manual = new URLSearchParams(location.search).has('manual');
// review close-up: a camera that follows the jelly (or the cupcake) at a tight framing
const closeCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
let closeup = null; // null | 'jelly' | 'cup'
function viewCamera() {
  if (!closeup) return camera;
  closeCam.aspect = camera.aspect; closeCam.updateProjectionMatrix();
  const t = closeup === 'cup' ? home.clone().add(new THREE.Vector3(0, 0.6 * S.size, 0)) : J.pos.clone().add(new THREE.Vector3(0, 0.25 * S.size, 0));
  closeCam.position.set(t.x, t.y + 0.15 * S.size, 4.2 * S.size); closeCam.lookAt(t);
  return closeCam;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!manual) step(dt);
  renderer.render(scene, viewCamera());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// for automated review: advance the simulation deterministically
window.jellyDraft = {
  step: (sec, fps = 60) => { for (let i = 0; i < sec * fps; i++) step(1 / fps); renderer.render(scene, viewCamera()); },
  closeup: (what = 'jelly') => { closeup = what; renderer.render(scene, viewCamera()); },
  J, launch: brain.launch, goHome: brain.goHome, happy: brain.happy,
  dropSugar: (x, y) => dropSugar(new THREE.Vector3(x, y, 0)),
  pointer: (x, y) => { pointer.active = x !== undefined; if (pointer.active) pointer.pos.set(x, y, 0); },
  env, scene, camera, renderer,
};
