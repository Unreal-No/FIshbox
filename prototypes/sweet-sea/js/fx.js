// fx.js: bubbles, sugar stars and other small effects (owner: scene agent).
// Everything is drawn once into small canvas textures and shown with pooled sprites, so effects cost
// a handful of draw calls and no per-frame allocation. Colours carry a mid-tone rim or outline so they
// read on the light pastel desktop and on the dark sea alike.
//
// API: makeFx(scene) → { sugars, bubble(pos, size), burst(pos, size),
//   dropSugar(pos, size) → {pos, eaten, heldBy}, eat(sugar), hold(sugar, ownerId), release(sugar),
//   releaseAll(ownerId), free(ownerId?), update(dt, {size, floorY, time, hw, hh}) }
//   bubble  a tiny glassy bubble that wobbles up and pops with a little glint
//   burst   a happy cluster of bubbles and two glints (jelly clicked / ate)
//   sugar   a puffy pastel sugar star (with a deeper outline and halo so it reads on the light desk)
//           that pops in, drifts down like a snowflake (about 0.35 u/s at size 1: some 12 s from
//           mid-screen to the taskbar), settles on the floor with a soft bounce and twinkles.
//           Creatures read .pos / .eaten / .heldBy / .landed. sugar.landed is true while it rests on
//           the floor (set by fx when it touches down; false again when it is picked up or let go).
//           A sugar left off screen (e.g. after a resize) is brought back inside the screen edges
//           (update's hw / hh); one that ends up far below the screen is dropped.
//   eat     the star pops away into a ring of sparkles and a couple of hearts that float up and fade
//           (works on a falling, landed or held star)
//   hold    a creature picks a star up: it stops falling, sugar.heldBy = ownerId, and other creatures
//           should leave it alone (the tank hides it from their world.sugars). The holder moves
//           sugar.pos itself (e.g. to a claw tip every frame) and then calls eat() or release().
//           Returns false if it is already eaten or held by someone else.
//   release the star is let go and drifts down again from where it is
//   free    the stars nobody holds or ate (plus the ones ownerId holds, when given)
import * as THREE from 'three';

const SUGAR = ['#ffb3c7', '#ffe08a', '#b9f3d0', '#c9b8ff', '#9fe7ff'];
// deeper twins of the sugar colours for glows, outlines and sparkles (legible on light backgrounds)
const DEEP = { '#ffb3c7': '#ff7fa6', '#ffe08a': '#ffc23d', '#b9f3d0': '#5fd79c', '#c9b8ff': '#9f86ff', '#9fe7ff': '#4fc6f0' };
const AQUA = '#7fd3f2';

/* ---------- textures ---------- */
function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const srgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

const bubbleTex = () => canvasTex(128, (g, S) => {
  const c = S / 2;
  let gr = g.createRadialGradient(c, c, 0, c, c, c);
  gr.addColorStop(0, 'rgba(215,245,255,0.06)'); gr.addColorStop(0.7, 'rgba(190,235,252,0.14)');
  gr.addColorStop(0.84, 'rgba(150,215,242,0.55)'); gr.addColorStop(0.93, 'rgba(110,190,228,0.7)');
  gr.addColorStop(0.97, 'rgba(110,190,228,0.35)'); gr.addColorStop(1, 'rgba(110,190,228,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  // soft key-light glint (upper-left) and a faint bounce crescent (lower-right)
  g.save(); g.translate(c * 0.66, c * 0.6); g.rotate(-0.7); g.scale(1, 0.62);
  gr = g.createRadialGradient(0, 0, 0, 0, 0, c * 0.3); gr.addColorStop(0, 'rgba(255,255,255,0.98)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, c * 0.3, 0, Math.PI * 2); g.fill(); g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = S * 0.035; g.lineCap = 'round';
  g.beginPath(); g.arc(c, c, c * 0.72, 0.15 * Math.PI, 0.42 * Math.PI); g.stroke();
});

const glowTex = () => canvasTex(64, (g, S) => {
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 8; i++) { const x = i / 8; gr.addColorStop(x, `rgba(255,255,255,${(Math.exp(-x * x * 5) * (1 - x)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
});

function sparklePath(g, c, R, pinch) { // 4-point twinkle with soft concave sides
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 - Math.PI / 2, b = a + Math.PI / 4, n = a + Math.PI / 2;
    if (!i) g.moveTo(c + Math.cos(a) * R, c + Math.sin(a) * R);
    g.quadraticCurveTo(c + Math.cos(b) * pinch, c + Math.sin(b) * pinch, c + Math.cos(n) * R, c + Math.sin(n) * R);
  }
  g.closePath();
}
const sparkleTex = (hex) => canvasTex(64, (g, S) => {
  const c = S / 2;
  let gr = g.createRadialGradient(c, c, 0, c, c, c * 0.62);
  gr.addColorStop(0, srgba(hex, 0.55)); gr.addColorStop(1, srgba(hex, 0));
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  sparklePath(g, c, c * 0.96, c * 0.12);
  gr = g.createRadialGradient(c, c, 0, c, c, c * 0.9);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, '#ffffff'); gr.addColorStop(1, srgba(hex, 0.95));
  g.fillStyle = gr; g.fill();
  g.lineWidth = 1.4; g.strokeStyle = srgba(hex, 0.7); g.stroke();
});

const heartTex = (hex) => canvasTex(64, (g, S) => {
  const path = () => {
    g.beginPath(); g.moveTo(32, 54);
    g.bezierCurveTo(14, 42, 6, 31, 9, 21); g.bezierCurveTo(12, 11, 26, 9, 32, 19);
    g.bezierCurveTo(38, 9, 52, 11, 55, 21); g.bezierCurveTo(58, 31, 50, 42, 32, 54); g.closePath();
  };
  path();
  const gr = g.createLinearGradient(14, 12, 46, 52);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, srgba(hex, 1)); gr.addColorStop(1, srgba(DEEP[hex] ?? hex, 1));
  g.fillStyle = gr; g.fill();
  g.lineWidth = 2.5; g.strokeStyle = srgba(DEEP[hex] ?? hex, 0.9); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.ellipse(21, 22, 5, 3.2, -0.6, 0, Math.PI * 2); g.fill();
});

/* ---------- the sugar star mesh ---------- */
function puffyStar() {
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.5 : 1; pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)); }
  // straight-ish edges with softly rounded tips and inner corners (each corner is a quadratic control point)
  const sh = new THREE.Shape(), toward = (a, b, k) => a.clone().lerp(b, k);
  sh.moveTo(...toward(pts[0], pts[9], 0.3).toArray());
  for (let i = 0; i < 10; i++) {
    const p = pts[i], n = pts[(i + 1) % 10], k = i % 2 ? 0.22 : 0.3;
    sh.quadraticCurveTo(p.x, p.y, ...toward(p, n, k).toArray());
    sh.lineTo(...toward(n, p, (i + 1) % 2 ? 0.22 : 0.3).toArray());
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.26, bevelSize: 0.13, bevelSegments: 5 });
  geo.center(); geo.computeVertexNormals();
  geo.scale(0.135, 0.135, 0.135);
  return geo;
}
// a slightly bigger, inverted shell drawn behind the star: a soft deeper outline on any background
function outlineMat(hex) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(DEEP[hex]).multiplyScalar(0.82), side: THREE.BackSide, transparent: true, opacity: 0.9, toneMapped: false });
}

/**
 * @returns {{sugars: [{pos, eaten, heldBy}], bubble(pos, size), burst(pos, size), dropSugar(pos, size), eat(sugar),
 *   hold(sugar, ownerId): boolean, release(sugar), releaseAll(ownerId), free(ownerId?), update(dt, {size, floorY, time})}}
 */
export function makeFx(scene) {
  const T = { bubble: bubbleTex(), glow: glowTex(), spark: {}, heart: {} };
  const spark = (hex) => (T.spark[hex] ??= sparkleTex(hex));
  const heart = (hex) => (T.heart[hex] ??= heartTex(hex));
  const starGeo = puffyStar();
  const starMats = {};
  const lineMats = {};
  const lineMat = (hex) => (lineMats[hex] ??= outlineMat(hex));
  const starMat = (hex) => (starMats[hex] ??= new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hex).lerp(new THREE.Color(DEEP[hex]), 0.6), emissive: hex, emissiveIntensity: 0.22, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.25,
    sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.5, envMapIntensity: 0.8,
  }));

  /* sprite pool */
  const free = [];
  function sprite(map, opacity = 1) {
    const s = free.pop() ?? new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    s.material.map = map; s.material.color.set('#ffffff'); s.material.opacity = opacity; s.material.rotation = 0;
    s.renderOrder = 10; s.visible = true; scene.add(s);
    return s;
  }
  function release(s) { scene.remove(s); free.push(s); }

  /* particles: one list, a few kinds */
  const parts = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  function add(p) { parts.push({ age: 0, vel: new THREE.Vector3(), drag: 0, rise: 0, spin: 0, ...p }); return p; }

  function bubble(pos, size) {
    const d = (0.032 + 0.1 * Math.pow(Math.random(), 2.2)) * size; // many tiny, a few bigger
    const s = sprite(T.bubble, 0); s.position.copy(pos); s.scale.set(d, d, 1);
    add({ kind: 'bubble', s, d, size, life: rnd(1.6, 2.8), ph: rnd(0, 6.3), w: rnd(8, 12) + 0.06 * size / d, speed: (0.3 + 2.4 * d / size) * size });
  }
  function glint(pos, size, hex, scale = 1, life = 0.35) {
    const s = sprite(spark(hex), 0); s.position.copy(pos);
    add({ kind: 'glint', s, d: 0.11 * size * scale, life, spin: rnd(-2, 2) });
  }
  function burst(pos, size) {
    for (let i = 0; i < 5; i++) bubble(pos.clone().add(new THREE.Vector3(rnd(-0.28, 0.28) * size, rnd(0.05, 0.3) * size, 0.3)), size);
    for (let i = 0; i < 2; i++) glint(pos.clone().add(new THREE.Vector3(rnd(-0.35, 0.35) * size, rnd(0.2, 0.45) * size, 0.4)), size, AQUA, 0.8, 0.5);
  }

  /* sugar stars */
  const sugars = [];
  function dropSugar(p, size) {
    const col = SUGAR[Math.floor(Math.random() * SUGAR.length)];
    const m = new THREE.Mesh(starGeo, starMat(col));
    const line = new THREE.Mesh(starGeo, lineMat(col)); line.scale.set(1.13, 1.13, 1.05); m.add(line);
    m.position.copy(p); m.scale.setScalar(0.001); scene.add(m);
    const halo = sprite(T.glow, 0); halo.material.color.set(DEEP[col]); halo.renderOrder = 1;
    const s = { m, pos: m.position, col, halo, size, t: 0, ph: rnd(0, 6.3), eaten: false, heldBy: null, gone: 0, vy: 0, squash: 0, sv: 0, landed: false, nextTwinkle: rnd(0.4, 1) };
    sugars.push(s);
    for (let i = 0; i < 4; i++) { // a little "plink" as it appears
      const a = i * Math.PI / 2 + rnd(-0.3, 0.3);
      const g = sprite(spark(DEEP[col]), 0); g.position.copy(p);
      add({ kind: 'spark', s: g, d: 0.09 * size, life: 0.55, vel: new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.6 * size), drag: 5, spin: rnd(-3, 3) });
    }
    return s;
  }
  let time = 0;
  function hold(s, owner) {
    if (!s || s.eaten || s.gone || (s.heldBy && s.heldBy !== owner)) return false;
    s.heldBy = owner ?? 'someone'; s.landed = false; s.vy = 0; s.squash = 0; s.sv = 0;
    return true;
  }
  function releaseSugar(s) {
    if (!s || !s.heldBy) return;
    s.heldBy = null; s.landed = false; s.vy = 0;
  }
  function releaseAll(owner) { for (const s of sugars) if (s.heldBy === owner && !s.eaten) releaseSugar(s); }
  const freeSugars = (owner) => sugars.filter((s) => !s.eaten && (!s.heldBy || s.heldBy === owner));
  function eat(s) {
    if (!s || s.gone) return;
    s.eaten = true; s.heldBy = null; s.gone = time + 0.28;
    const at = s.pos.clone(); at.z += 0.35 * s.size;
    const size = s.size, n = 8, a0 = rnd(0, 1);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * Math.PI * 2, v = rnd(0.7, 1.05) * size;
      const g = sprite(spark(i % 3 === 2 ? '#ffffff' : DEEP[s.col]), 0); g.position.copy(at);
      add({ kind: 'spark', s: g, d: rnd(0.07, 0.11) * size, life: rnd(0.55, 0.8), vel: new THREE.Vector3(Math.cos(a) * v, Math.sin(a) * v + 0.15 * size, 0), drag: 4.5, rise: 0.25 * size, spin: rnd(-4, 4) });
    }
    const hearts = [s.col, '#ffb3c7', SUGAR[Math.floor(Math.random() * SUGAR.length)]].slice(0, 2 + (Math.random() < 0.5));
    hearts.forEach((hex, i) => {
      const h = sprite(heart(hex), 0); h.position.copy(at).add(new THREE.Vector3((i - (hearts.length - 1) / 2) * 0.16 * size, 0.05 * size, 0.02 * i));
      add({ kind: 'heart', s: h, d: rnd(0.15, 0.2) * size, life: rnd(1.2, 1.6), delay: i * 0.12, vel: new THREE.Vector3((i - (hearts.length - 1) / 2) * 0.12 * size, 0.42 * size, 0), drag: 1.2, rise: 0.05 * size, ph: rnd(0, 6.3), size });
    });
  }

  const eOut = (x) => 1 - Math.pow(1 - x, 3);
  const elastic = (x) => x >= 1 ? 1 : 1 - Math.pow(2, -9 * x) * Math.cos(x * Math.PI * 2.6);

  function update(dt, { size, floorY, hw = Infinity, hh = Infinity }) {
    time += dt;
    /* sugars */
    for (const s of sugars) {
      s.t += dt; const m = s.m, t = s.t;
      let sc = s.size * elastic(t / 0.5);
      if (s.eaten) {
        const k = 1 - (s.gone - time) / 0.28; // a quick swell, then gone
        sc = s.size * (1 + 0.35 * Math.sin(Math.min(1, k) * Math.PI)) * Math.max(0, 1 - k * k);
        m.rotation.z += dt * 9;
      } else if (s.heldBy) {
        // held: the holder moves s.pos; it just settles upright with a small happy wobble
        m.rotation.x *= Math.exp(-dt * 6); m.rotation.y *= Math.exp(-dt * 6);
        m.rotation.z = m.rotation.z * Math.exp(-dt * 6) + Math.sin(t * 6 + s.ph) * 0.08 * (1 - Math.exp(-dt * 6));
      } else if (!s.landed) {
        // snowflake drift: a gentle fall that eases in, sideways sway, tilting into the sway
        s.vy = Math.min(s.vy + dt * 1.1, 1);
        const sway = Math.sin(t * 1.5 + s.ph);
        m.position.y -= (0.25 + 0.09 * (1 + Math.cos(t * 3 + s.ph))) * size * s.vy * dt;
        m.position.x += sway * 0.2 * size * dt;
        m.rotation.set(Math.sin(t * 1.1 + s.ph) * 0.16, Math.sin(t * 0.8 + s.ph) * 0.3, -sway * 0.35 + Math.sin(t * 0.37) * 0.2);
        if (m.position.y <= floorY) { m.position.y = floorY; s.landed = true; s.sv = -2.2; } // resting: creatures may read s.landed
      } else {
        m.position.y = floorY;
        s.sv += (-s.squash * 260 - s.sv * 9) * dt; s.squash += s.sv * dt; // soft settle bounce
        m.rotation.x *= Math.exp(-dt * 4); m.rotation.y += (Math.sin(t * 0.7 + s.ph) * 0.25 - m.rotation.y) * dt * 2; m.rotation.z *= Math.exp(-dt * 4);
      }
      // keep free stars on screen (a resize can leave one outside); drop one far below the screen
      if (!s.heldBy && !s.eaten) {
        const mx = hw - 0.3 * s.size;
        if (Math.abs(m.position.x) > mx) m.position.x = Math.sign(m.position.x) * mx;
        if (m.position.y > hh + 0.5 * s.size) m.position.y = hh + 0.5 * s.size;
        if (m.position.y < -hh - 1) { s.eaten = true; s.gone = time; }
      }
      const sq = 1 + (s.landed && !s.eaten ? s.squash : 0);
      m.scale.set(sc / Math.sqrt(sq), sc * sq, sc / Math.sqrt(sq));
      // halo breathes; twinkles now and then
      const h = s.halo; h.position.copy(m.position); h.position.z -= 0.05 * s.size;
      const hs = 0.74 * s.size * (1 + 0.06 * Math.sin(t * 2.3 + s.ph)) * Math.min(1, sc / s.size + 0.001);
      h.scale.set(hs, hs, 1); h.material.opacity = 0.78 * Math.min(1, t * 3) * (s.eaten ? Math.max(0, (s.gone - time) / 0.28) : 1);
      if (!s.eaten && t > s.nextTwinkle) {
        s.nextTwinkle = t + rnd(0.7, 1.8);
        const a = rnd(0, Math.PI * 2), r = rnd(0.05, 0.1) * s.size;
        glint(m.position.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.12 * s.size)), s.size, Math.random() < 0.5 ? '#ffffff' : DEEP[s.col], rnd(0.55, 0.85), rnd(0.45, 0.6));
      }
    }
    for (let i = sugars.length - 1; i >= 0; i--) {
      const s = sugars[i];
      if (s.eaten && time > s.gone) { scene.remove(s.m); release(s.halo); sugars.splice(i, 1); }
    }

    /* particles */
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], s = p.s;
      if (p.delay > 0) { p.delay -= dt; s.material.opacity = 0; continue; }
      p.age += dt; const k = p.age / p.life;
      if (k >= 1) {
        if (p.kind === 'bubble') glint(s.position, p.size, AQUA, 0.45 + p.d / p.size * 2, 0.22); // pop
        release(s); parts.splice(i, 1); continue;
      }
      p.vel.multiplyScalar(Math.exp(-p.drag * dt)); p.vel.y += p.rise * dt;
      s.position.addScaledVector(p.vel, dt);
      if (p.kind === 'bubble') {
        const up = p.speed * Math.min(1, 0.45 + p.age * 1.4);
        s.position.y += up * dt;
        s.position.x += Math.sin(p.age * 2.7 + p.ph) * 0.12 * p.size * dt;
        const popK = Math.max(0, (k - 0.94) / 0.06); // the last moment: swell a touch and vanish
        const wob = Math.sin(p.age * p.w + p.ph) * 0.07 * (1 - popK);
        const d = p.d * (1 + 0.25 * popK) * Math.min(1, 0.6 + p.age * 4);
        s.scale.set(d * (1 + wob), d * (1 - wob), 1);
        s.material.opacity = Math.min(1, p.age * 6) * (1 - popK) * (0.85 + 0.15 * Math.sin(p.age * 5 + p.ph));
      } else if (p.kind === 'glint') {
        const e = Math.sin(Math.PI * Math.min(1, k)); // grow and shrink
        s.scale.set(p.d * e, p.d * e, 1); s.material.opacity = Math.min(1, e * 1.4);
        s.material.rotation += p.spin * dt;
      } else if (p.kind === 'spark') {
        const d = p.d * (k < 0.2 ? eOut(k / 0.2) : 1 - 0.6 * (k - 0.2) / 0.8);
        s.scale.set(d, d, 1); s.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        s.material.rotation += p.spin * dt;
      } else if (p.kind === 'heart') {
        s.position.x += Math.sin(p.age * 3.2 + p.ph) * 0.1 * p.size * dt;
        const pop = k < 0.15 ? elastic(k / 0.15 * 0.7) : 1;
        const d = p.d * pop * (1 + 0.04 * Math.sin(p.age * 7));
        s.scale.set(d, d, 1); s.material.rotation = Math.sin(p.age * 3.2 + p.ph) * 0.22;
        s.material.opacity = k < 0.6 ? Math.min(1, k * 10) : 1 - (k - 0.6) / 0.4;
      }
    }
  }
  return { sugars, bubble, burst, dropSugar, eat, hold, release: releaseSugar, releaseAll, free: freeSugars, update };
}
