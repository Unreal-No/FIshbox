// main.js: the tank (owner: integrator). Renderer, shared effects, the row of homes along the taskbar
// (with guests visiting in turn), input and the dock. Every creature lives in creatures/<id>/index.js
// (contract: creatures/README.md).
// ?only=<id>[,<id>] loads just those creatures, all at home (what each creature's designer uses to test alone).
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
// Each creature draws into its own layer (its ctx.scene); after create() its home is moved into a
// second layer. For visits the tank offsets the creature layer (sliding it in from / out to the screen
// edge) and scales the home layer about the home's base (growing it out of / sinking it into the
// taskbar), so creatures need no code for it.
const contains = (root, obj) => { for (let o = obj; o; o = o.parent) if (o === root) return true; return false; };
try {
  const mods = await Promise.all(ids.map((id) => import(`../creatures/${id}/index.js`)));
  for (const [i, m] of mods.entries()) {
    const def = m.default;
    const base = new URL(`../creatures/${ids[i]}/`, import.meta.url);
    const layer = new THREE.Group(); layer.name = def.id; scene.add(layer);
    const ctx = { THREE, scene: layer, fx, base, load: (path) => loadModel(new URL(path, base)), meshOf };
    const c = await def.create(ctx);
    const homeLayer = new THREE.Group(); homeLayer.name = def.id + ':home'; scene.add(homeLayer);
    for (const o of [...layer.children]) if (c.pick?.home && contains(o, c.pick.home)) homeLayer.add(o);
    loaded.push({
      def, c, layer, homeLayer, w: def.homeWidth ?? 1.4,
      home: new THREE.Vector3(), slotX: 0, hv: 0, size: 0, // home: bottom-centre on the taskbar (glides to slotX)
      state: 'here', since: 0, t: 0, pin: null, // state: here | arriving | leaving | away; pin: null | 'user' | 'auto'
      homeK: 1, off: new THREE.Vector3(), off0: 0, dur: 1, dir: 1, burst: false,
      self: false, sinkT: -1, // self: the creature walks / swims in or off by itself (actions.arrive / actions.leave)
    });
  }
} catch (e) {
  document.getElementById('loading').textContent = 'โหลดไม่สำเร็จ: ' + (e?.message ?? e);
  throw e;
}
document.getElementById('loading').remove();

/* ---------- the home row and visiting ---------- */
// Homes sit right to left along the taskbar, right of the dock. Only as many as fit at a comfortable
// size live there; the others are away visiting. Every few minutes a guest swims in from the screen
// edge while its home grows up out of the taskbar (the row glides apart to make room), and the
// resident who has been home longest waves, swims off and its home sinks away. Pinned creatures
// (ticked in the dock) always stay. With visiting off, exactly the ticked creatures live here.
let time = 0;
const V = { on: !only, next: 0, cool: 0, cap: loaded.length, size: 1 };
const VISIT_EVERY = [130, 210]; // seconds between visits
const present = (L) => L.state === 'here' || L.state === 'arriving';
const row = []; // the homes on the taskbar, right to left (arriving and leaving ones included)
const pxToWorldY = (px) => env.hh - (px / innerHeight) * 2 * env.hh;
const GAP = 0.4;
const slot = (L) => L.w + GAP;
// world.dock: the dock's rectangle in world units {x0, x1, y0, y1} (y0 bottom, y1 top), or null while it
// is hidden. Measured whenever the layout changes (resize, hide / show, the "more" section).
let dockBox = null;
function measureDock() {
  const dock = document.getElementById('dock');
  if (dock.hidden) { dockBox = null; return; }
  const r = dock.getBoundingClientRect();
  if (!r.width || !r.height) { dockBox = null; return; }
  const wx = (px) => (px / innerWidth * 2 - 1) * env.hw;
  dockBox = { x0: wx(r.left), x1: wx(r.right), y0: pxToWorldY(r.bottom), y1: pxToWorldY(r.top) };
}
// world-x span available for the home row: from the dock's right edge (or the screen edge) to the right.
// When the dock floats above the homes (narrow screens lift it), the whole width is free.
function rowSpace() {
  const dock = document.getElementById('dock');
  const r = (dock.hidden ? document.getElementById('show') : dock).getBoundingClientRect(); // the dock or its "show" pill
  const homeTopPx = innerHeight - env.barH - (1.7 * S.size / (2 * env.hh)) * innerHeight;
  const leftPx = r && r.bottom > homeTopPx ? r.right + 12 : 0;
  const left = (leftPx / innerWidth * 2 - 1) * env.hw;
  return Math.max(0.5, env.hw - 0.6 - left);
}
// widest-first sum of n slots: the worst case, so the shared size does not change with who is home
const worst = (n) => loaded.map(slot).sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
// residents that fit at ≥ 92 % size, keeping one spare slot for a guest arriving during a swap
function capacity() {
  let n = 0;
  while (n < loaded.length && worst(n + 1) * S.size * 0.92 <= rowSpace()) n++;
  return Math.max(1, V.on && n < loaded.length ? n - 1 : n);
}
// target x of every home in the row, and the one size they all share. Homes never go under the dock:
// when more are home than fit (e.g. all ticked), they all shrink until the row fits right of it. The
// row keeps a gap at its left end too, and a little slack because some homes are drawn a touch wider
// than their homeWidth (and pop slightly past full size as they grow in).
const HOME_SLACK = 1.02;
function layout(snap = false) {
  measureDock();
  V.cap = capacity();
  const need = Math.max(worst(Math.min(loaded.length, V.cap + (V.on ? 1 : 0))), row.reduce((a, L) => a + slot(L), 0)) + GAP;
  V.size = S.size * Math.min(1, rowSpace() / (need * S.size * HOME_SLACK));
  const y = pxToWorldY(innerHeight - env.barH) + 0.02;
  let x = env.hw - 0.6;
  for (const L of row) {
    const w = L.w * V.size;
    x -= w / 2 + GAP * V.size;
    L.slotX = x;
    x -= w / 2;
    if (snap || L.size === 0) { L.home.x = L.slotX; L.hv = 0; }
    L.home.y = y; L.size = V.size;
    L.c.setHome(L.home, L.size);
  }
}
// homes glide to their new slots when the row changes: a critically damped spring per home (its own
// velocity L.hv), so a home (and whoever sits in it) eases into motion instead of jumping to full speed
const HOME_W = 3; // spring rate (1/s): settles in about 1.5 s
function slideHomes(dt) {
  for (const L of row) {
    const d = L.slotX - L.home.x;
    if (d === 0 && !L.hv) continue;
    if (Math.abs(d) < 0.002 && Math.abs(L.hv) < 0.01) { L.home.x = L.slotX; L.hv = 0; }
    else {
      // exact step of x'' = w²·d − 2w·x' over dt (stable at any frame rate)
      const w = HOME_W, e = Math.exp(-w * dt), c = L.hv + w * -d; // in terms of y = x − slot: y(t) = (y0 + c·t)·e^(−wt)
      const y = (-d + c * dt) * e;
      L.hv = (L.hv - w * c * dt) * e;
      L.home.x = L.slotX + y;
    }
    L.c.setHome(L.home, L.size);
  }
}
// arrivals and departures use the right edge, or the left one when the dock is hidden and it is nearer
const edgeDir = (x) => (document.getElementById('dock').hidden && x < 0 ? -1 : 1);
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const outQuad = (x) => 1 - (1 - x) * (1 - x);
const outBack = (x) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);

// creatures that provide actions.arrive(dir, fromEdge) / actions.leave(dir) travel by themselves
const own = (L, k) => typeof L.c.actions?.[k] === 'function';
function show(L, v) {
  L.layer.visible = v; L.homeLayer.visible = v; L.c.setVisible(v);
  if (!v) fx.releaseAll(L.def.id);
}
// a guest swims in from the edge; its home grows in beside `near` (or in roster order)
function arrive(L, near) {
  if (present(L)) return;
  if (!row.includes(L)) {
    let at = near ? row.indexOf(near) : -1;
    if (at < 0) { const i = loaded.indexOf(L); at = row.findIndex((o) => loaded.indexOf(o) > i); if (at < 0) at = row.length; }
    row.splice(at, 0, L);
    L.size = 0; L.homeK = 0; L.burst = false;
    layout();
    show(L, true);
    L.dir = edgeDir(L.home.x);
    L.self = own(L, 'arrive');
    if (L.self) { L.c.actions.arrive(L.dir, true); L.off0 = 0; L.layer.visible = false; L.reveal = true; } // it starts just off screen and comes home itself (shown after its first update there)
    else {
      L.c.actions.go();
      L.off0 = L.dir * (env.hw + 1.8 * L.size) - L.c.focus().x;
      if (Math.sign(L.off0) !== L.dir) L.off0 = L.dir * 1.8 * L.size;
    }
  } else {
    // called back while leaving: turn round from where it is
    L.off0 = L.off.x; L.burst = L.homeK > 0;
    if (L.self && own(L, 'arrive')) L.c.actions.arrive(L.dir, false);
    else { L.self = false; L.c.actions.go(); }
  }
  L.dur = Math.min(7, Math.max(3.2, Math.abs(L.off0) / 2.4));
  L.off.set(L.off0, 0, 0);
  L.state = 'arriving'; L.t = 0; L.since = time; L.sinkT = -1;
  V.cool = 1.5;
}
// a resident waves goodbye, swims off and its home sinks away
function leave(L) {
  if (!present(L)) return;
  L.state = 'leaving'; L.t = 0; L.since = time; L.sinkT = -1; L.self = own(L, 'leave');
  L.dir = edgeDir(L.c.focus().x + L.off.x);
  L.c.actions.happy();
  V.cool = 1.5;
}
function gone(L) {
  L.state = 'away'; L.since = time; L.off.set(0, 0, 0); L.layer.position.set(0, 0, 0);
  L.c.actions.home(); // so it is not mid-chase when it next visits
  show(L, false);
  row.splice(row.indexOf(L), 1);
  layout();
}
function stepVisits(dt) {
  for (const L of [...row]) {
    L.t += dt;
    if (L.state === 'arriving' && L.self) {
      // it comes in by itself; its home grows up while it is on the way. (A slide left over from a
      // leave that was called back eases away.) It is 'here' once the home stands; it lands on its own.
      L.off.x *= Math.exp(-dt * 1.2);
      if (L.t > 0.3) {
        if (!L.burst) { L.burst = true; fx.burst(L.home.clone().add(new THREE.Vector3(0, 0.25 * L.size, 0.3)), L.size); }
        L.homeK = Math.min(1, L.homeK + dt / 1.4);
      }
      if (L.homeK >= 1 && Math.abs(L.off.x) < 0.01 * L.size) { L.off.x = 0; L.state = 'here'; }
    } else if (L.state === 'arriving') {
      // carried in on a current: quick while off screen, easing to a stop near its home
      const k = Math.min(1, L.t / L.dur);
      L.off.x = L.off0 * (1 - outQuad(k));
      if (k > 0.45) {
        if (!L.burst) { L.burst = true; fx.burst(L.home.clone().add(new THREE.Vector3(0, 0.25 * L.size, 0.3)), L.size); }
        L.homeK = Math.min(1, L.homeK + dt / 1.4);
      }
      if (k >= 1 && L.homeK >= 1) { L.state = 'here'; L.c.actions.home(); }
    } else if (L.state === 'leaving') {
      if (L.t > 0.8 && L.t - dt <= 0.8) { if (L.self) L.c.actions.leave(L.dir); else L.c.actions.go(); } // after the little wave
      // its own walk / swim off; the slide only helps if it has not made it out after a long while
      const t0 = L.self ? 14 : 1, v = 3.4 * L.size * Math.pow(Math.min(1, Math.max(0, L.t - t0) / 2.2), 2);
      L.off.x += L.dir * v * dt;
      const fx0 = L.c.focus().x;
      // the home sinks once it has left it (well clear of it, or after a while)
      if (L.sinkT < 0 && (L.self ? L.t > 1.2 && (Math.abs(fx0 + L.off.x - L.home.x) > 1.4 * L.size || L.t > 6) : L.t > 1.8)) L.sinkT = L.t;
      if (L.sinkT >= 0) L.homeK = Math.max(0, L.homeK - dt / 1.2);
      const x = fx0 + L.off.x, out = L.dir > 0 ? x > env.hw + 1.8 * L.size : x < -env.hw - 1.8 * L.size;
      if ((out && L.homeK <= 0) || L.t > (L.self ? 24 : 16)) { gone(L); continue; }
    }
    // the home grows out of / sinks into the taskbar about its base; the creature layer slides
    const a = L.state === 'arriving' ? outBack(smooth(L.homeK)) : smooth(L.homeK);
    const sc = Math.max(1e-3, a);
    L.homeLayer.scale.setScalar(sc);
    L.homeLayer.position.set(L.home.x * (1 - sc), L.home.y * (1 - sc) - Math.max(0, 1 - a) * 0.12 * L.size, 0);
    L.homeLayer.visible = a > 0.01;
    L.layer.position.copy(L.off);
  }
  // keep the right number at home; a guest swaps in every few minutes
  V.cool -= dt;
  if (V.cool > 0) return;
  const called = loaded.find((L) => L.pin && !present(L));
  if (called) { arrive(called); return; }
  const here = loaded.filter(present);
  const leaver = () => here.filter((L) => !L.pin && L.state === 'here').sort((a, b) => a.since - b.since)[0];
  const guest = () => loaded.filter((L) => !L.pin && L.state === 'away').sort((a, b) => a.since - b.since)[0];
  if (here.length > V.cap) { const L = leaver(); if (L) leave(L); return; }
  if (!V.on) return;
  if (here.length < V.cap) { const g = guest(); if (g) arrive(g); return; }
  if (time > V.next && !row.some((L) => L.state !== 'here')) visitNow();
}
function visitNow() {
  const L = loaded.filter((o) => !o.pin && o.state === 'here').sort((a, b) => a.since - b.since)[0];
  const g = loaded.filter((o) => !o.pin && o.state === 'away').sort((a, b) => a.since - b.since)[0];
  if (L && g) { arrive(g, L); leave(L); }
  V.next = time + VISIT_EVERY[0] + Math.random() * (VISIT_EVERY[1] - VISIT_EVERY[0]);
  return !!(L && g);
}
function setVisiting(on) {
  V.on = on;
  // with visiting off, whoever is home now stays (ticked); turning it back on releases them
  for (const L of loaded) {
    if (!on && present(L) && !L.pin) L.pin = 'auto';
    if (on && L.pin === 'auto') L.pin = null;
  }
  V.next = Math.max(V.next, time + 30);
  layout();
}
// first load: the first ones that fit are home already, the rest are away (no animation)
function initialResidents() {
  V.cap = capacity();
  for (const [i, L] of loaded.entries()) {
    if (!V.on || i < V.cap) { row.push(L); if (!V.on) L.pin = 'auto'; }
    else { L.state = 'away'; L.since = -1 - i; show(L, false); }
  }
  V.next = VISIT_EVERY[0] * 0.6;
  layout(true);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  env.hh = Math.tan(THREE.MathUtils.degToRad(15)) * 20; env.hw = env.hh * camera.aspect;
  layout(true);
}

/* ---------- step ---------- */
const focusOf = (L) => L.c.focus().clone().add(L.off);
function world() {
  return {
    time, size: S.size, energy: S.energy, auto: S.auto, hw: env.hw, hh: env.hh,
    floorY: pxToWorldY(innerHeight - env.barH), sugars: fx.sugars, pointer, dock: dockBox,
    others: row.map((L) => ({ id: L.def.id, pos: focusOf(L) })), // away creatures are not here
  };
}
function step(dt) {
  time += dt;
  const w = world();
  backdrop.update(dt, { time, hw: env.hw, hh: env.hh, floorY: w.floorY, pointer });
  slideHomes(dt);
  // a sugar someone holds (fx.hold) is only in its holder's world.sugars
  const held = fx.sugars.some((s) => s.heldBy && !s.eaten);
  for (const L of row) { // away creatures are not in the row: they cost nothing
    w.sugars = held ? fx.free(L.def.id) : fx.sugars;
    L.c.update(dt, w);
    if (L.reveal) { L.reveal = false; L.layer.visible = true; }
  }
  stepVisits(dt);
  fx.update(dt, { size: S.size, floorY: w.floorY + 0.5 * S.size, time, hw: env.hw, hh: env.hh });
  renderRoster();
}

/* ---------- input ---------- */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function hit(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
  ray.setFromCamera(ndc, camera);
  let best = null;
  for (const L of row) {
    if (L.state === 'leaving') continue;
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
  for (const L of row) if (L.state === 'here') L.c.onSugar?.(p);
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
// what the chip's tooltip says: the creature's own status() whenever it is the one acting (at home, or
// walking / swimming in by itself); the tank's words while it waves goodbye (the first 0.8 s of a leave),
// is on its way out, is carried in, or is away
function stateText(L) {
  if (L.state === 'away') return 'ไปเที่ยวที่อื่น';
  if (L.state === 'leaving') return L.t < 0.8 ? 'โบกมือลา' : 'กำลังไปเที่ยว';
  if (L.state === 'arriving' && !L.self) return 'กำลังมาเยี่ยม';
  return L.c.status();
}
for (const L of loaded) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pet' });
  const dot = document.createElement('i'); dot.className = 'dot'; dot.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span'); name.className = 'nm'; name.textContent = L.def.label;
  const pin = document.createElement('i'); pin.className = 'pin'; pin.setAttribute('aria-hidden', 'true');
  b.append(dot, name, pin); roster.append(b);
  b.onclick = () => {
    if (L.pin) { L.pin = null; if (!V.on) leave(L); }
    else L.pin = 'user'; // stepVisits brings it home now if it is away
    V.cool = 0; lastRoster = -1; renderRoster();
  };
  L.chip = b;
}
let lastRoster = -1;
function renderRoster() {
  if (lastRoster >= 0 && time - lastRoster < 0.25) return; lastRoster = time;
  let home = 0, away = 0;
  for (const L of loaded) {
    const st = stateText(L);
    const tip = `${L.def.label}: ${st}` + (L.pin ? ' · ติ๊กไว้ อยู่บ้านตลอด' : ' · แตะเพื่อให้อยู่บ้านตลอด');
    const b = L.chip;
    if (b.title !== tip) { b.title = tip; b.setAttribute('aria-label', tip); }
    if (b.dataset.state !== L.state) b.dataset.state = L.state;
    const pressed = String(!!L.pin);
    if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    if (present(L)) home++; else away++;
  }
  const mins = Math.max(1, Math.round((V.next - time) / 60));
  const sum = `อยู่บ้าน ${home} · ไปเที่ยว ${away}` + (V.on && away ? ` · แขกคนต่อไปอีก ~${mins} นาที` : '');
  if ($('rosterSum').textContent !== sum) $('rosterSum').textContent = sum;
}
$('go').onclick = () => row.forEach((L) => L.state === 'here' && L.c.actions.go());
$('home').onclick = () => row.forEach((L) => L.state === 'here' && L.c.actions.home());
$('auto').onchange = (e) => { S.auto = e.target.checked; };
$('visit').checked = V.on; $('visit').disabled = !!only;
$('visit').onchange = (e) => { setVisiting(e.target.checked); lastRoster = -1; };
$('size').oninput = (e) => { S.size = e.target.value / 100; $('sizeVal').textContent = e.target.value + '%'; layout(true); };
$('energy').oninput = (e) => { S.energy = e.target.value / 100; $('energyVal').textContent = e.target.value + '%'; };
// background chips: CSS backdrops (desk, sea, grey) plus any painted worlds from backdrop.js
for (const m of backdrop.modes) {
  const b = Object.assign(document.createElement('button'), { className: 'chip', type: 'button', textContent: m.label });
  b.dataset.bg = m.id; b.dataset.world = '1'; b.setAttribute('aria-pressed', 'false');
  $('bgs').append(b);
}
function setBackground(id) {
  for (const c of $('bgs').children) c.setAttribute('aria-pressed', String(c.dataset.bg === id));
  const isWorld = backdrop.modes.some((m) => m.id === id);
  for (const k of ['desk', 'sea', 'grey']) $('bg-' + k).hidden = isWorld || k !== id;
  backdrop.setMode(isWorld ? id : 'none');
}
$('bgs').onclick = (e) => { const b = e.target.closest('[data-bg]'); if (b) setBackground(b.dataset.bg); };
if (params.get('bg')) setBackground(params.get('bg'));
$('hide').onclick = () => { $('dock').hidden = true; $('show').hidden = false; layout(); };
$('show').onclick = () => { $('dock').hidden = false; $('show').hidden = true; layout(); };
$('more').addEventListener('toggle', () => layout()); // (the dock's width does not change, but be safe)

/* ---------- loop ---------- */
addEventListener('resize', resize);
resize();
initialResidents();
for (const L of loaded) L.c.start?.();
const closeCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
let closeup = null; // null | {id, part: 'creature'|'home'}
function viewCamera() {
  if (!closeup) return camera;
  const L = loaded.find((x) => x.def.id === closeup.id) ?? loaded[0];
  closeCam.aspect = camera.aspect; closeCam.updateProjectionMatrix();
  const t = closeup.part === 'home' ? L.home.clone().add(new THREE.Vector3(0, 0.6 * S.size, 0)) : focusOf(L);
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
  // (world matrices are refreshed after every sub-step, as a real frame's render would, so creatures that
  // read matrixWorld / getWorldPosition see where things are now, not where they were at the last render)
  step: (sec, fps = 60) => { for (let i = 0; i < sec * fps; i++) { step(1 / fps); scene.updateMatrixWorld(); } renderer.render(scene, viewCamera()); },
  creatures: Object.fromEntries(loaded.map((L) => [L.def.id, L.c])),
  closeup: (id, part = 'creature') => { closeup = id ? { id, part } : null; renderer.render(scene, viewCamera()); },
  dropSugar: (x, y) => dropSugar(new THREE.Vector3(x, y, 0)),
  pointer: (x, y) => { pointer.active = x !== undefined; if (pointer.active) pointer.pos.set(x, y, 0); },
  // visiting: swap a guest in now; who is where
  visit: () => visitNow(),
  roster: () => loaded.map((L) => ({ id: L.def.id, state: L.state, pin: L.pin, x: +L.home.x.toFixed(2) })),
  pin: (id) => loaded.find((L) => L.def.id === id)?.chip.click(),
  world, env, scene, camera, renderer, S, V, backdrop, setBackground, fx,
};
