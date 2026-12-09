// face.js: the starfish's personality layer: blinking, gaze, moods, mouth and cheeks.
// It writes the eye part of the pose (gaze, lids, pupils) that rig.js applies, and paints the mouth
// and blush as decals on the icing in the middle of the star (they ride every roll and squash).
//
// - Blinks: a quick close and a slower, settling open at natural random intervals; now and then a
//   double blink; slow, heavy blinks when drowsy.
// - Gaze: what it is busy with (sugar, the cursor it waves at, where it creeps), else glances.
//   The gaze is worked out on screen and turned into the body's frame, so the eyes keep looking at
//   the cursor even while the star is upside down in a cartwheel.
// - Moods: happy (^ ^ eyes, open smile, deeper blush), "o" looking up at falling sugar, munching
//   with full cheeks, a dizzy little wobble after a cartwheel, drowsy then asleep at home.
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { FACE } from './rig.js';
import { PALETTE, canvasTexture, gauss, inkLids } from './materials.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

/* ---------- mouth drawings (128 × 96 canvas, centre at 64, 42) ---------- */
function drawMouth(g, w, h, mode, k) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = PALETTE.ink; g.fillStyle = PALETTE.ink;
  const cx = 64, cy = 40;
  if (mode === 'smile') {
    g.lineWidth = 7.5;
    g.beginPath(); g.moveTo(cx - 15, cy - 2); g.quadraticCurveTo(cx, cy + 14, cx + 15, cy - 2); g.stroke();
  } else if (mode === 'open' || mode === 'munch-open') {
    const s = mode === 'open' ? 1 : 0.75;
    g.beginPath();
    g.moveTo(cx - 18 * s, cy - 5); g.quadraticCurveTo(cx, cy, cx + 18 * s, cy - 5);
    g.quadraticCurveTo(cx + 15 * s, cy + 22 * s, cx, cy + 23 * s); g.quadraticCurveTo(cx - 15 * s, cy + 22 * s, cx - 18 * s, cy - 5);
    g.closePath(); g.fill();
    g.save(); g.clip();
    g.fillStyle = '#ff7f9e'; g.beginPath(); g.ellipse(cx, cy + 22 * s, 12 * s, 9 * s, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  } else if (mode === 'o') {
    g.beginPath(); g.ellipse(cx, cy + 6, 8.5, 10.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff7f9e'; g.beginPath(); g.ellipse(cx, cy + 11, 5, 3.6, 0, 0, Math.PI * 2); g.fill();
  } else if (mode === 'munch-shut') {
    g.lineWidth = 6.5;
    g.beginPath(); g.moveTo(cx - 15, cy + 2);
    g.quadraticCurveTo(cx - 7.5, cy + 10, cx, cy + 3); g.quadraticCurveTo(cx + 7.5, cy + 10, cx + 15, cy + 2); g.stroke();
  } else if (mode === 'wavy') { // dizzy
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(cx - 16, cy + 4);
    for (let i = 1; i <= 4; i++) g.quadraticCurveTo(cx - 16 + (i - 0.5) * 8, cy + (i % 2 ? -3 : 11), cx - 16 + i * 8, cy + 4);
    g.stroke();
  } else if (mode === 'sleep') {
    g.lineWidth = 6;
    g.beginPath(); g.ellipse(cx, cy + 5, 5.5 + 1.5 * k, 4 + 2 * k, 0, 0, Math.PI * 2); g.stroke();
  }
}

function dirOn(c) { return new THREE.Vector3(c.x * 2.2, c.y * 2.2, 1).normalize(); }
function lookRot(c) { const h = new THREE.Object3D(); h.position.copy(c); h.lookAt(c.clone().add(dirOn(c))); return h.rotation.clone(); }

/**
 * @param {ReturnType<import('./rig.js').makeRig>} rig
 */
export function makeFace(rig) {
  /* decals: built with the body at rest (identity) */
  const saved = { parent: rig.root.parent, p: rig.root.position.clone(), s: rig.root.scale.clone() };
  rig.root.removeFromParent(); rig.root.position.set(0, 0, 0); rig.root.scale.setScalar(1);
  rig.squash.scale.setScalar(1); rig.body.rotation.set(0, 0, 0);
  rig.root.updateMatrixWorld(true);
  const cookie = rig.cookie;

  let mouthMode = '', mouthK = -1;
  const mouthTex = canvasTexture(128, 96, () => {});
  const mouthMat = new THREE.MeshStandardMaterial({ map: mouthTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.5, emissive: '#ffffff', emissiveMap: mouthTex, emissiveIntensity: 0.12 });
  const mouthGeo = new DecalGeometry(cookie, FACE.mouth, lookRot(FACE.mouth), new THREE.Vector3(0.1, 0.075, 0.1));
  const mouth = new THREE.Mesh(mouthGeo, mouthMat);
  mouth.renderOrder = 2; mouth.raycast = () => {}; mouth.name = 'mouth';
  cookie.add(mouth);

  const cheekTex = canvasTexture(128, 96, (g, w, h) => {
    gauss(g, w / 2, h / 2, w * 0.46, h * 0.4, 0.95, '255,110,145', 0.55);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath(); g.ellipse(w * 0.36, h * 0.38, 4, 3, -0.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(w * 0.48, h * 0.32, 2.2, 1.8, 0, 0, Math.PI * 2); g.fill();
  });
  const cheekMat = new THREE.MeshBasicMaterial({ map: cheekTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 0.6, toneMapped: false });
  const cs = new THREE.Vector3(0.085, 0.064, 0.1);
  const cheeks = new THREE.Mesh(mergeTwo(new DecalGeometry(cookie, FACE.cheek(-1), lookRot(FACE.cheek(-1)), cs), new DecalGeometry(cookie, FACE.cheek(1), lookRot(FACE.cheek(1)), cs)), cheekMat);
  cheeks.renderOrder = 2; cheeks.raycast = () => {}; cheeks.name = 'cheeks';
  cookie.add(cheeks);

  rig.root.position.copy(saved.p); rig.root.scale.copy(saved.s);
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
  let homeT = 0, quietT = 0, happyAge = 9, curious = 0, lidBase = 0, happyLid = 0, dizzy = 0;
  const look = { t: rand(1.5, 3), x: 0, y: 0 };
  const gz = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)];
  const inv = new THREE.Quaternion(), dir = new THREE.Vector3(), eyeW = new THREE.Vector3();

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
   * ctx = {time, C (brain), events, pointer, size, screen(p) → screen-plane point of a world point}
   * returns {sleep: 0..1 (drowsy → asleep), asleep: 0..1}
   */
  function update(dt, ctx) {
    const { time, C, events, pointer } = ctx;
    const S = ctx.size;
    dt = Math.min(dt, 0.05);
    for (const e of events) {
      if (e.type === 'happy') { happyAge = 0; quietT = 0; }
      else if (e.type === 'crouch' || e.type === 'grab') { startBlink('quick'); quietT = 0; }
      else if (e.type === 'land') { if (Math.random() < 0.7) startBlink('quick'); }
      else if (e.type === 'cartwheelEnd') { dizzy = 1; }
      else if (e.type === 'state') {
        if (e.state === 'home') homeT = 0;
        if (e.state === 'chase' || e.state === 'wave') startBlink('quick');
        quietT = Math.min(quietT, 1);
      }
    }
    const atHome = C.state === 'home';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt; happyAge += dt;
    dizzy = Math.max(0, dizzy - dt / 1.6);

    // the face on screen
    rig.root.updateMatrixWorld(true);
    eyeW.set(0, 0.03, 0.1).applyMatrix4(rig.body.matrixWorld);
    const eyeScreen = ctx.screen(eyeW);
    let near = 0;
    if (pointer?.active) {
      near = 1 - smooth(1.4 * S, 3.6 * S, pointer.pos.distanceTo(eyeScreen));
      if (near > 0.1) quietT = Math.min(quietT, 2);
    }
    curious = damp(curious, near > 0.3 && C.state !== 'chase' ? 1 : 0, 2, dt);
    const drowsy = atHome ? smooth(7, 14, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(22, 32, Math.min(homeT, quietT)) : 0;
    const hap = happyAge < 1.6 ? smooth(0, 0.08, happyAge) * (1 - smooth(1.2, 1.6, happyAge)) : 0;
    happyLid = damp(happyLid, hap, 14, dt);

    /* gaze: a screen-plane target turned into a direction in the body frame */
    let tx = 0, ty = 0, tw = 0;
    if (C.look) { tx = C.look.x - eyeScreen.x; ty = C.look.y - eyeScreen.y; tw = C.lookW; }
    else if (near > 0.02) { tx = pointer.pos.x - eyeScreen.x; ty = pointer.pos.y - eyeScreen.y; tw = near; }
    look.t -= dt;
    if (look.t <= 0) {
      if (Math.random() < 0.4) { look.x = 0; look.y = 0; look.t = rand(1.5, 4); }
      else { look.x = rand(-0.6, 0.6) * (1 - 0.7 * drowsy); look.y = rand(-0.3, 0.35) * (1 - 0.7 * drowsy); look.t = rand(0.9, 2.4); if (Math.random() < 0.5) startBlink(); }
    }
    const walkLook = clamp(C.vx / S * 0.8, -0.5, 0.5);
    const range = 2.4 * S;
    let gx = tw * 0.95 * Math.tanh(tx / range) + (1 - tw) * (look.x + walkLook);
    let gy = tw * 0.8 * Math.tanh(ty / range) + (1 - tw) * look.y;
    if (C.lookUp) gy = Math.max(gy, 0.75);
    gy -= 0.35 * asleep;
    if (dizzy > 0) { gx += 0.45 * dizzy * Math.cos(time * 9); gy += 0.35 * dizzy * Math.sin(time * 9); }
    rig.body.getWorldQuaternion(inv).invert();
    for (let si = 0; si < 2; si++) {
      const s = si ? 1 : -1;
      dir.set(gx - s * 0.05 * tw, gy, 1).normalize().applyQuaternion(inv);
      if (dir.z < 0.35) { dir.z = 0.35; dir.normalize(); } // never roll the pupils into the cookie
      gz[si].lerp(dir, 1 - Math.exp(-dt * 16)).normalize();
      C.pose.gaze[si].copy(gz[si]);
    }

    /* blinking and lids */
    blink.next -= dt;
    if (blink.next <= 0) {
      startBlink(asleep > 0.5 ? 'slow' : drowsy > 0.5 ? 'slow' : Math.random() < 0.15 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3, 6) : Math.exp(rand(Math.log(1.8), Math.log(5.5))) * (1 - 0.3 * (C.excite ?? 0));
    }
    const b = blinkValue(dt);
    const breath = Math.sin(time * Math.PI * 2 / 4.6);
    lidBase = damp(lidBase, clamp(drowsy * 0.45 + asleep * 0.6 - curious * 0.1 - (C.lookUp ? 0.15 : 0) + 0.2 * dizzy, 0, 1), 3, dt);
    // happy: both lids shut, the lash line arched into ^
    C.pose.lidUp = clamp(Math.max(lidBase + asleep * (0.4 + 0.03 * breath), b, happyLid), 0, 1);
    C.pose.lidLo = clamp(Math.max(asleep, smooth(0.45, 1, b), happyLid, drowsy * 0.12), 0, 1);
    lidU.uLidOn.value = smooth(0.12, 0.35, C.pose.lidUp);
    lidU.uLidU.value = smooth(0.8, 1, C.pose.lidUp) * smooth(0.55, 0.95, C.pose.lidLo);
    lidU.uLidHappy.value = smooth(0.3, 0.9, happyLid);
    C.pose.pupil = damp(C.pose.pupil ?? 0.8, 0.76 + 0.1 * hap + 0.08 * curious + (C.look && C.lookW > 0.5 ? 0.06 : 0) - 0.1 * dizzy, 5, dt);

    /* mouth and cheeks */
    let mode = C.mouth;
    if (asleep > 0.6) mode = 'sleep';
    else if (mode === 'munch') mode = C.munch > 0.35 ? 'munch-open' : 'munch-shut';
    else if (dizzy > 0.3 && mode === 'smile') mode = 'wavy';
    else if (mode === 'smile' && (curious > 0.6 || hap > 0.3)) mode = 'open';
    setMouth(mode, mode === 'sleep' ? 0.5 + 0.5 * breath : 0);
    const blush = clamp(0.55 + 0.4 * hap + 0.2 * curious + (C.mouth === 'munch' ? 0.25 : 0) - 0.15 * asleep, 0, 1);
    cheekMat.opacity = damp(cheekMat.opacity, blush, 4, dt);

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
