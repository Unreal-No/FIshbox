// main.js: the tank (owner: integrator). Renderer, shared effects, home slots along the taskbar,
// input and the dock. Every creature lives in creatures/<id>/index.js (contract: creatures/README.md).
// ?only=<id>[,<id>] loads just those creatures (what each creature's designer uses to test alone).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeFx } from './fx.js';
import { loadModel, meshOf } from './load.js';
import { makeBackdrop } from './backdrop.js';
import { CREATURES } from '../creatures/index.js';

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
const S = { size: 1, energy: 1, auto: true };
const pointer = { active: false, pos: new THREE.Vector3() };
const fx = makeFx(scene);
const backdrop = makeBackdrop({ THREE, scene, renderer, camera });

/* ---------- creatures ---------- */
const params = new URLSearchParams(location.search);
const only = params.get('only')?.split(',').filter(Boolean);
const ids = only ?? CREATURES;
const loaded = [];
try {
  const mods = await Promise.all(ids.map((id) => import(`../creatures/${id}/index.js`)));
  for (const [i, m] of mods.entries()) {
    const def = m.default;
    const base = new URL(`../creatures/${ids[i]}/`, import.meta.url);
    const ctx = { THREE, scene, fx, base, load: (path) => loadModel(new URL(path, base)), meshOf };
    const c = await def.create(ctx);
    loaded.push({ def, c, enabled: true, home: new THREE.Vector3() });
  }
} catch (e) {
  document.getElementById('loading').textContent = 'โหลดไม่สำเร็จ: ' + (e?.message ?? e);
  throw e;
}
document.getElementById('loading').remove();

// home slots: right to left along the taskbar, spaced by each home's footprint
const pxToWorldY = (px) => env.hh - (px / innerHeight) * 2 * env.hh;
function placeHomes() {
  const y = pxToWorldY(innerHeight - env.barH) + 0.02;
  const on = loaded.filter((L) => L.enabled);
  // the row of homes must fit the free part of the screen (right of the dock when it is shown):
  // shrink everything a little when many creatures are on
  const need = on.reduce((a, L) => a + (L.def.homeWidth ?? 1.4) + 0.4, 0);
  const fit = Math.min(1, rowSpace() / (need * S.size));
  const size = S.size * fit;
  let x = env.hw - 0.6;
  for (const L of on) {
    const w = (L.def.homeWidth ?? 1.4) * size;
    x -= w / 2 + 0.4 * size;
    L.home.set(x, y, 0);
    L.c.setHome(L.home, size);
    x -= w / 2;
  }
}
// world-x span available for the home row: from the dock's right edge (or the screen edge) to the right
function rowSpace() {
  const dock = document.getElementById('dock');
  const leftPx = dock && !dock.hidden ? dock.getBoundingClientRect().right + 12 : 0;
  const left = (leftPx / innerWidth * 2 - 1) * env.hw;
  return Math.max(1, env.hw - 0.6 - left);
}
// on first load, show as many creatures as fit at a comfortable size; the rest wait in the roster
function autoSelect() {
  let need = 0;
  for (const L of loaded) {
    need += (L.def.homeWidth ?? 1.4) + 0.4;
    L.enabled = need * S.size * 0.85 <= rowSpace() || L === loaded[0];
    L.c.setVisible(L.enabled);
    L.cb.checked = L.enabled;
  }
  placeHomes();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  env.hh = Math.tan(THREE.MathUtils.degToRad(15)) * 20; env.hw = env.hh * camera.aspect;
  placeHomes();
}

/* ---------- step ---------- */
let time = 0;
function world() {
  return {
    time, size: S.size, energy: S.energy, auto: S.auto, hw: env.hw, hh: env.hh,
    floorY: pxToWorldY(innerHeight - env.barH), sugars: fx.sugars, pointer,
    others: loaded.filter((L) => L.enabled).map((L) => ({ id: L.def.id, pos: L.c.focus() })),
  };
}
function step(dt) {
  time += dt;
  const w = world();
  backdrop.update(dt, { time, hw: env.hw, hh: env.hh, floorY: w.floorY, pointer });
  for (const L of loaded) if (L.enabled) L.c.update(dt, w);
  fx.update(dt, { size: S.size, floorY: w.floorY + 0.5 * S.size, time });
  renderRoster();
}

/* ---------- input ---------- */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function hit(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  ray.setFromCamera(ndc, camera);
  let best = null;
  for (const L of loaded) {
    if (!L.enabled) continue;
    for (const part of ['creature', 'home']) {
      const obj = L.c.pick?.[part]; if (!obj) continue;
      const h = ray.intersectObject(obj, true)[0];
      if (h && (!best || h.distance < best.d)) best = { L, part, d: h.distance };
    }
  }
  return best;
}
const toWorld = (e) => new THREE.Vector3((e.clientX / innerWidth * 2 - 1) * env.hw, (1 - e.clientY / innerHeight * 2) * env.hh, 0);
function dropSugar(p) {
  if (fx.sugars.filter((s) => !s.eaten).length >= 12) return;
  fx.dropSugar(p, S.size);
  for (const L of loaded) if (L.enabled) L.c.onSugar?.(p);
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
  if (h) h.L.c.onClick(h.part);
  else dropSugar(toWorld(e));
});

/* ---------- dock ---------- */
const $ = (id) => document.getElementById(id);
const roster = $('roster');
const rows = loaded.map((L) => {
  const row = document.createElement('label'); row.className = 'row';
  const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
  L.cb = cb;
  cb.setAttribute('aria-label', 'แสดง ' + L.def.label);
  const name = document.createElement('b'); name.textContent = L.def.label;
  const st = document.createElement('span');
  row.append(cb, name, st); roster.append(row);
  cb.onchange = () => { L.enabled = cb.checked; L.c.setVisible(cb.checked); placeHomes(); };
  return st;
});
let lastRoster = 0;
function renderRoster() {
  if (time - lastRoster < 0.25) return; lastRoster = time;
  loaded.forEach((L, i) => { const t = L.enabled ? L.c.status() : 'พักอยู่'; if (rows[i].textContent !== t) rows[i].textContent = t; });
}
$('go').onclick = () => loaded.forEach((L) => L.enabled && L.c.actions.go());
$('home').onclick = () => loaded.forEach((L) => L.enabled && L.c.actions.home());
$('auto').onchange = (e) => { S.auto = e.target.checked; };
$('size').oninput = (e) => { S.size = e.target.value / 100; $('sizeVal').textContent = e.target.value + '%'; placeHomes(); };
$('energy').oninput = (e) => { S.energy = e.target.value / 100; $('energyVal').textContent = e.target.value + '%'; };
// background chips: CSS backdrops (desk, sea, grey) plus any painted worlds from backdrop.js
for (const m of backdrop.modes) {
  const b = Object.assign(document.createElement('button'), { className: 'chip', type: 'button', textContent: m.label });
  b.dataset.bg = m.id; b.dataset.world = '1'; b.setAttribute('aria-pressed', 'false');
  $('bgs').append(b);
}
function setBackground(id) {
  for (const c of $('bgs').children) c.setAttribute('aria-pressed', String(c.dataset.bg === id));
  const world = backdrop.modes.some((m) => m.id === id);
  for (const k of ['desk', 'sea', 'grey']) $('bg-' + k).hidden = world || k !== id;
  backdrop.setMode(world ? id : 'none');
}
$('bgs').onclick = (e) => { const b = e.target.closest('[data-bg]'); if (b) setBackground(b.dataset.bg); };
if (params.get('bg')) setBackground(params.get('bg'));
$('hide').onclick = () => { $('dock').hidden = true; $('show').hidden = false; placeHomes(); };
$('show').onclick = () => { $('dock').hidden = false; $('show').hidden = true; placeHomes(); };

/* ---------- loop ---------- */
addEventListener('resize', resize);
resize();
if (!only) autoSelect();
for (const L of loaded) L.c.start?.();
const closeCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
let closeup = null; // null | {id, part: 'creature'|'home'}
function viewCamera() {
  if (!closeup) return camera;
  const L = loaded.find((x) => x.def.id === closeup.id) ?? loaded[0];
  closeCam.aspect = camera.aspect; closeCam.updateProjectionMatrix();
  const t = closeup.part === 'home' ? L.home.clone().add(new THREE.Vector3(0, 0.6 * S.size, 0)) : L.c.focus().clone();
  closeCam.position.set(t.x, t.y + 0.15 * S.size, 4.2 * S.size); closeCam.lookAt(t);
  return closeCam;
}
let last = performance.now();
const manual = params.has('manual');
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!manual) step(dt);
  renderer.render(scene, viewCamera());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// for automated review: advance the simulation deterministically and reach every creature
window.sea = {
  step: (sec, fps = 60) => { for (let i = 0; i < sec * fps; i++) step(1 / fps); renderer.render(scene, viewCamera()); },
  creatures: Object.fromEntries(loaded.map((L) => [L.def.id, L.c])),
  closeup: (id, part = 'creature') => { closeup = id ? { id, part } : null; renderer.render(scene, viewCamera()); },
  dropSugar: (x, y) => dropSugar(new THREE.Vector3(x, y, 0)),
  pointer: (x, y) => { pointer.active = x !== undefined; if (pointer.active) pointer.pos.set(x, y, 0); },
  env, scene, camera, renderer, S, backdrop, setBackground,
};
