// face.js: the crab's personality layer: blinking, gaze, eyestalk motion, moods, mouth and cheeks.
// It writes the eye part of the pose (stalks, gaze, lids) that rig.js applies, and paints the mouth
// and blush as decals on the front of the shell (they ride the body's squash and tilt).
//
// - Blinks: a quick close and a slower, settling open, at natural random intervals; now and then a
//   double blink; slow, heavy blinks when drowsy. Upper and lower lids meet at the middle.
// - Gaze: the eyes turn toward what holds its attention (the sugar, the cursor when near, where it
//   is walking), otherwise it glances around. Each stalk is a damped spring, so the eyes lag a
//   little behind the body when it scuttles, bob when it lands and perk up when it is curious.
// - Moods: happy (^ ^ eyes, open smile, deeper blush), looking up "o" while waiting for sugar,
//   munching, drowsy then asleep at home (lids close, stalks droop forward, slow breathing).
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { BODY } from './rig.js';
import { PALETTE, canvasTexture, gauss, inkLids } from './materials.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

/* ---------- mouth drawings (128 × 96 canvas, centre at 64, 44) ---------- */
function drawMouth(g, w, h, mode, k) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const ink = PALETTE.ink;
  g.strokeStyle = ink; g.fillStyle = ink;
  const cx = 64, cy = 42;
  if (mode === 'smile') {
    g.lineWidth = 7;
    g.beginPath(); g.moveTo(cx - 17, cy - 3); g.quadraticCurveTo(cx, cy + 15, cx + 17, cy - 3); g.stroke();
  } else if (mode === 'open' || mode === 'munch-open') {
    const s = mode === 'open' ? 1 : 0.78;
    g.beginPath();
    g.moveTo(cx - 20 * s, cy - 6); g.quadraticCurveTo(cx, cy - 1, cx + 20 * s, cy - 6);
    g.quadraticCurveTo(cx + 17 * s, cy + 24 * s, cx, cy + 25 * s); g.quadraticCurveTo(cx - 17 * s, cy + 24 * s, cx - 20 * s, cy - 6);
    g.closePath(); g.fill();
    g.save(); g.clip();
    g.fillStyle = '#ff8aa6'; g.beginPath(); g.ellipse(cx, cy + 24 * s, 13 * s, 10 * s, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  } else if (mode === 'o') {
    g.beginPath(); g.ellipse(cx, cy + 6, 9, 11, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff8aa6'; g.beginPath(); g.ellipse(cx, cy + 12, 5.5, 4, 0, 0, Math.PI * 2); g.fill();
  } else if (mode === 'munch-shut') {
    // cheeks full: a wavy little line
    g.lineWidth = 6.5;
    g.beginPath(); g.moveTo(cx - 16, cy + 2);
    g.quadraticCurveTo(cx - 8, cy + 10, cx, cy + 3); g.quadraticCurveTo(cx + 8, cy + 10, cx + 16, cy + 2); g.stroke();
  } else if (mode === 'sleep') {
    g.lineWidth = 6;
    g.beginPath(); g.ellipse(cx, cy + 5, 6 + 1.5 * k, 4.5 + 2 * k, 0, 0, Math.PI * 2); g.stroke();
  }
}

function decal(shell, center, size, mat) {
  // project from just in front of the surface, along the surface normal of the dome
  const n = new THREE.Vector3(center.x * 0.6, (center.y - 0.25) * 2.4, center.z).normalize();
  const helper = new THREE.Object3D(); helper.position.copy(center); helper.lookAt(center.clone().add(n));
  shell.updateMatrixWorld(true);
  // DecalGeometry works in world space: build it while the shell sits at the origin, then parent it
  const geo = new DecalGeometry(shell, center, helper.rotation, size);
  const inv = new THREE.Matrix4().copy(shell.matrixWorld).invert();
  geo.applyMatrix4(inv);
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 2; m.raycast = () => {};
  shell.add(m);
  return m;
}

/**
 * @param {ReturnType<import('./rig.js').makeRig>} rig
 */
export function makeFace(rig) {
  /* decals: built with the body at rest (identity) */
  const shell = rig.shell;
  const saved = { p: rig.body.position.clone(), r: rig.body.rotation.clone(), s: rig.body.scale.clone(), rp: rig.root.position.clone(), rs: rig.root.scale.clone(), parent: rig.root.parent };
  rig.root.removeFromParent(); rig.root.position.set(0, 0, 0); rig.root.scale.setScalar(1);
  rig.body.position.set(0, 0, 0); rig.body.rotation.set(0, 0, 0); rig.body.scale.setScalar(1);
  rig.root.updateMatrixWorld(true);
  const toShell = (p) => p.clone(); // body space = shell parent space (shell scale is in its matrixWorld)

  let mouthMode = '', mouthK = -1;
  const mouthTex = canvasTexture(128, 96, () => {});
  const mouthMat = new THREE.MeshStandardMaterial({ map: mouthTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.5, emissive: '#ffffff', emissiveMap: mouthTex, emissiveIntensity: 0.12 });
  const mouth = decal(shell, toShell(BODY.mouth), new THREE.Vector3(0.15, 0.115, 0.2), mouthMat);
  mouth.name = 'mouth';
  const cheekTex = canvasTexture(128, 96, (g, w, h) => {
    gauss(g, w / 2, h / 2, w * 0.46, h * 0.4, 0.95, '255,120,150', 0.55);
    // a couple of tiny sugar-glint dots on the blush
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.ellipse(w * 0.36, h * 0.38, 4, 3, -0.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(w * 0.48, h * 0.32, 2.2, 1.8, 0, 0, Math.PI * 2); g.fill();
  });
  const cheekMat = new THREE.MeshBasicMaterial({ map: cheekTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 0.6, toneMapped: false });
  // both cheeks share one geometry (one draw call)
  const cl = new DecalGeometry(shell, BODY.cheek(-1), lookRot(BODY.cheek(-1)), new THREE.Vector3(0.16, 0.12, 0.2));
  const cr = new DecalGeometry(shell, BODY.cheek(1), lookRot(BODY.cheek(1)), new THREE.Vector3(0.16, 0.12, 0.2));
  const inv = new THREE.Matrix4().copy(shell.matrixWorld).invert();
  cl.applyMatrix4(inv); cr.applyMatrix4(inv);
  const cheeks = new THREE.Mesh(mergeTwo(cl, cr), cheekMat);
  cheeks.renderOrder = 2; cheeks.raycast = () => {}; cheeks.name = 'cheeks';
  shell.add(cheeks);
  function lookRot(c) {
    const n = new THREE.Vector3(c.x * 0.75, (c.y - 0.25) * 2.4, c.z).normalize();
    const h = new THREE.Object3D(); h.position.copy(c); h.lookAt(c.clone().add(n)); return h.rotation.clone();
  }

  // restore the rig
  rig.body.position.copy(saved.p); rig.body.rotation.copy(saved.r); rig.body.scale.copy(saved.s);
  rig.root.position.copy(saved.rp); rig.root.scale.copy(saved.rs);
  saved.parent?.add(rig.root);

  function setMouth(mode, k = 0) {
    const kq = Math.round(k * 4) / 4;
    if (mode === mouthMode && kq === mouthK) return;
    mouthMode = mode; mouthK = kq;
    mouthTex.userData.redraw((g, w, h) => drawMouth(g, w, h, mode, kq));
  }
  setMouth('smile');

  const lidU = inkLids(rig.lids.material, PALETTE.ink);

  /* ---------- personality state ---------- */
  const blink = { next: rand(1.2, 3), t: -1, dur: [0.07, 0.04, 0.17], queue: 0, gap: 0 };
  let homeT = 0, quietT = 0, happyAge = 9, curious = 0, lidBase = 0, happyLid = 0, look = { t: rand(1.5, 3), x: 0, y: 0 };
  const stalk = [0, 1].map(() => ({ d: 0, dv: 0, s: 0, sv: 0 }));
  const gz = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)];
  let prevVx = 0, landKick = 0;

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0;
    blink.dur = kind === 'slow' ? [0.22, 0.2, 0.5] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
    if (kind === 'double') blink.queue = 1;
  }
  function blinkValue(dt) {
    if (blink.gap > 0) { blink.gap -= dt; if (blink.gap <= 0) blink.t = 0; }
    if (blink.t < 0) return 0;
    blink.t += dt;
    const [c, h, o] = blink.dur;
    let v;
    if (blink.t < c) { const x = blink.t / c; v = x * x; }
    else if (blink.t < c + h) v = 1;
    else if (blink.t < c + h + o) { const x = (blink.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); }
    else { v = 0; blink.t = -1; if (blink.queue) { blink.queue = 0; blink.gap = rand(0.06, 0.12); } }
    return v;
  }

  /**
   * ctx = {time, C (brain output), events, pointer, size, screen(x, z) → screen-plane x}
   * returns {sleep: 0..1 (drowsy → asleep), asleep: 0..1}
   */
  function update(dt, ctx) {
    const { time, C, events, pointer } = ctx;
    const S = ctx.size;
    dt = Math.min(dt, 0.05);
    for (const e of events) {
      if (e.type === 'happy') { happyAge = 0; quietT = 0; }
      else if (e.type === 'crouch') { startBlink('quick'); quietT = 0; }
      else if (e.type === 'land') { landKick = 1; if (Math.random() < 0.7) startBlink('quick'); for (const st of stalk) st.dv += 2.2 * e.strength; }
      else if (e.type === 'grab') startBlink('quick');
      else if (e.type === 'state') {
        if (e.state === 'home') { homeT = 0; }
        if (e.state === 'chase' || e.state === 'wave') startBlink('quick');
        quietT = Math.min(quietT, 1);
      }
    }
    const atHome = C.state === 'home';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt;
    happyAge += dt;

    // cursor nearness (screen plane)
    const eyeScreen = new THREE.Vector3(ctx.screen(C.root.x, C.root.z), C.root.y * (20 / (20 - C.root.z)) + 0.55 * S, 0);
    let near = 0;
    if (pointer?.active) {
      const d = pointer.pos.distanceTo(eyeScreen);
      near = 1 - smooth(1.5 * S, 3.8 * S, d);
      if (near > 0.1) quietT = Math.min(quietT, 2);
    }
    curious = damp(curious, near > 0.3 && C.state !== 'chase' ? 1 : 0, 2, dt);
    const drowsy = atHome ? smooth(7, 14, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(22, 32, Math.min(homeT, quietT)) : 0;
    const hap = happyAge < 1.6 ? smooth(0, 0.08, happyAge) * (1 - smooth(1.2, 1.6, happyAge)) : 0;
    happyLid = damp(happyLid, hap, 14, dt);

    /* gaze target: what it is busy with, else the cursor when near, else glances */
    let tx = 0, ty = 0, tw = 0; // screen-plane offset from the eyes
    if (C.look) { tx = C.look.x - eyeScreen.x; ty = C.look.y - eyeScreen.y; tw = C.lookW; }
    else if (near > 0.02) { tx = pointer.pos.x - eyeScreen.x; ty = pointer.pos.y - eyeScreen.y; tw = near; }
    look.t -= dt;
    if (look.t <= 0) {
      if (Math.random() < 0.4) { look.x = 0; look.y = 0; look.t = rand(1.5, 4); }
      else { look.x = rand(-0.6, 0.6) * (1 - 0.7 * drowsy); look.y = rand(-0.25, 0.35) * (1 - 0.7 * drowsy); look.t = rand(0.9, 2.4); if (Math.random() < 0.5) startBlink(); }
    }
    // walking: eyes lead toward where it is going
    const walkLook = clamp(C.vx / S * 0.4, -0.5, 0.5);
    const range = 2.5 * S;
    let gx = tw * 0.95 * Math.tanh(tx / range) + (1 - tw) * (look.x + walkLook);
    let gy = tw * 0.8 * Math.tanh(ty / range) + (1 - tw) * look.y;
    if (C.lookUp) gy = Math.max(gy, 0.75);
    gy -= 0.35 * asleep;
    for (let si = 0; si < 2; si++) {
      const s = si ? 1 : -1;
      // a hint of vergence when looking at something close
      const target = new THREE.Vector3(gx - s * 0.05 * tw, gy, 1).normalize();
      gz[si].lerp(target, 1 - Math.exp(-dt * 16)).normalize();
      C.pose.gaze[si].copy(gz[si]);
    }

    /* stalks: springs that lag behind the walk, bounce on landing, droop when sleepy */
    const acc = (C.vx - prevVx) / Math.max(dt, 1e-3) / S; prevVx = C.vx;
    for (let si = 0; si < 2; si++) {
      const s = si ? 1 : -1, st = stalk[si];
      let dT = 0.5 * asleep + 0.25 * drowsy - 0.25 * (C.lookUp ? 1 : 0) - 0.12 * curious;
      dT += 0.06 * Math.sin(time * 0.9 + si * 1.7) * (1 - asleep) * (atHome ? 1 : 0.4);
      let sT = 0.05 * Math.sin(time * 0.7 + si * 2.1) + 0.12 * hap * Math.sin(happyAge * 14 + si * Math.PI) + 0.1 * curious * Math.sign(gx) * s;
      // inertia: the eyes swing back when it sets off and forward when it stops
      st.sv += -s * clamp(acc, -6, 6) * 0.12 * dt * 60 * 0.016;
      st.dv = springV(st.d, st.dv, dT, 9, 0.35, dt); st.d += st.dv * dt;
      st.sv = springV(st.s, st.sv, sT, 10, 0.3, dt); st.s += st.sv * dt;
      st.d = clamp(st.d, -0.5, 1.1); st.s = clamp(st.s, -0.45, 0.45);
      const P = C.pose.stalk[si];
      P.droop = st.d; P.splay = st.s; P.len = 0.1 + 0.02 * curious - 0.02 * asleep;
    }
    landKick = Math.max(0, landKick - dt * 3);

    /* blinking and lids */
    blink.next -= dt;
    if (blink.next <= 0) {
      startBlink(asleep > 0.5 ? 'slow' : drowsy > 0.5 ? 'slow' : Math.random() < 0.15 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3, 6) : Math.exp(rand(Math.log(1.8), Math.log(5.5))) * (1 - 0.3 * (C.excite ?? 0));
    }
    const b = blinkValue(dt);
    const breath = Math.sin(time * Math.PI * 2 / 4.4);
    lidBase = damp(lidBase, clamp(drowsy * 0.45 + asleep * 0.6 - curious * 0.1 - (C.lookUp ? 0.15 : 0), 0, 1), 3, dt);
    // happy: both lids shut, the lash line arched into ^
    const up = clamp(Math.max(lidBase + asleep * (0.4 + 0.03 * breath), b, happyLid), 0, 1);
    const lo = clamp(Math.max(asleep * 1.0, smooth(0.45, 1, b), happyLid, drowsy * 0.12), 0, 1);
    for (let si = 0; si < 2; si++) { C.pose.lidUp[si] = up; C.pose.lidLo[si] = lo; }
    lidU.uLidOn.value = smooth(0.12, 0.35, up);
    lidU.uLidU.value = smooth(0.8, 1, up) * smooth(0.55, 0.95, lo);
    lidU.uLidHappy.value = smooth(0.3, 0.9, happyLid);
    // pupils widen when happy or curious, and when it spots sugar
    C.pose.pupil = damp(C.pose.pupil ?? 0.78, 0.74 + 0.1 * hap + 0.08 * curious + (C.look && C.lookW > 0.5 ? 0.06 : 0), 5, dt);

    /* mouth and cheeks */
    let mode = C.mouth;
    if (asleep > 0.6) mode = 'sleep';
    else if (mode === 'munch') mode = C.munch > 0.35 ? 'munch-open' : 'munch-shut';
    else if (mode === 'smile' && (curious > 0.6 || hap > 0.3)) mode = 'open';
    setMouth(mode, mode === 'sleep' ? 0.5 + 0.5 * breath : 0);
    const blush = clamp(0.5 + 0.4 * hap + 0.2 * curious + (C.mouth === 'munch' ? 0.25 : 0) - 0.15 * asleep, 0, 1);
    cheekMat.opacity = damp(cheekMat.opacity, blush, 4, dt);
    const puff = C.mouth === 'munch' ? 1 + 0.12 * C.munch : 1;
    cheeks.scale.setScalar(1); cheeks.userData.puff = puff;

    return { sleep: Math.max(drowsy * 0.4, asleep), asleep, drowsy };
  }

  return { update, mouth, cheeks };
}

function mergeTwo(a, b) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const A = a.attributes[name], B2 = b.attributes[name];
    const arr = new Float32Array(A.array.length + B2.array.length);
    arr.set(A.array, 0); arr.set(B2.array, A.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(arr, A.itemSize));
  }
  return g;
}
