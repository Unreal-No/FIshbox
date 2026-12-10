// face.js: the pufferfish's personality: blinking, gaze, moods and the expression the rig shows.
// It reads the brain's state and events, and returns an expression (lids, gaze, mouth, blush) plus
// small head offsets that index.js adds on top of the brain's pose.
//
// Expression vocabulary (rig.js draws it):
//   lidU / lidL   upper / lower lid, 0 open .. 1 closed at the middle; lidL > 1 pushes the lower lid
//                 up over the eye into a happy ∩ crescent
//   gaze, gazeAmt world point the eyeballs turn toward, and how much
//   eyeWide       0..1 eyes a touch bigger (startled, curious)
//   mouthO        0..1 a little "o" (curious, about to eat, puffed pucker, sigh)
//   smile         0..1 the resting smile
//   blush         0..1 cheek blush opacity
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

function spring(k, zeta = 1) {
  const w = Math.sqrt(k);
  return {
    x: 0, v: 0,
    step(dt, target) {
      const n = Math.ceil(dt / 0.008), h = dt / n;
      for (let i = 0; i < n; i++) { this.v += (k * (target - this.x) - 2 * zeta * w * this.v) * h; this.x += this.v * h; }
      return this.x;
    },
  };
}

export function makeFace() {
  const sp = { yaw: spring(18), pitch: spring(16), roll: spring(26, 0.8), happy: spring(120), lid: spring(14), wide: spring(60, 0.6) };
  const blink = { next: rand(1.5, 3), t: -1, dur: [0.07, 0.04, 0.17], amt: 1, queue: 0, gap: 0 };
  let homeT = 0, quietT = 0, happyT = 9, startleT = 9, sighT = 9, eatT = 9, lastState = 'home';
  const look = { t: rand(2, 4), x: 0, y: 0, hold: 0 };
  const gazeP = new THREE.Vector3(), tmp = new THREE.Vector3(), eyeW = new THREE.Vector3();
  const expr = { lidU: 0, lidL: 0, gaze: new THREE.Vector3(), gazeAmt: 0, eyeWide: 0, mouthO: 0, smile: 0.7, blush: 0.4 };
  let mouthO = 0, smile = 0.7, blush = 0.4, gazeAmt = 0;

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.24, 0.2, 0.55] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
    if (kind === 'double') blink.queue = 1;
  }
  function blinkValue(dt) {
    if (blink.gap > 0) { blink.gap -= dt; if (blink.gap <= 0) { blink.t = 0; blink.amt = 0.85; } }
    if (blink.t < 0) return 0;
    blink.t += dt;
    const [c, h, o] = blink.dur;
    let v;
    if (blink.t < c) { const x = blink.t / c; v = x * x; }
    else if (blink.t < c + h) v = 1;
    else if (blink.t < c + h + o) { const x = (blink.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); }
    else { v = 0; blink.t = -1; if (blink.queue) { blink.queue = 0; blink.gap = rand(0.06, 0.12); } }
    return v * blink.amt;
  }

  function update(dt, { time, J, pointer, events, size, sugars }) {
    const S = size || 1;
    dt = Math.min(dt, 0.05);
    for (const e of events) {
      if (e.type === 'happy') { happyT = 0; quietT = 0; }
      else if (e.type === 'startle') { startleT = 0; quietT = 0; blink.t = -1; blink.next = 0.6; }
      else if (e.type === 'sigh') { sighT = 0; }
      else if (e.type === 'eat') { eatT = 0; }
      else if (e.type === 'crouch' || e.type === 'touchdown') { quietT = 0; startBlink('quick'); }
      else if (e.type === 'curious') { look.t = 0; look.force = true; }
      else if (e.type === 'state') {
        if (e.state === 'home') { homeT = 0; if (Math.random() < 0.7) startBlink(); }
        if (e.state === 'chase' && lastState !== 'chase') startBlink('quick');
        if (e.state === 'launch') quietT = 0;
        lastState = e.state;
      }
    }
    const atHome = J.state === 'home' || J.state === 'land';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt; happyT += dt; startleT += dt; sighT += dt; eatT += dt;
    if (J.puffPhase !== 'none') quietT = 0;

    eyeW.set(J.pos.x, J.pos.y + 0.05 * S, 0);
    let near = 0;
    if (pointer?.active) {
      near = 1 - smooth(1.6 * S, 4.2 * S, tmp.copy(pointer.pos).sub(eyeW).length());
      if (near > 0.05) quietT = Math.min(quietT, 2);
    }

    /* moods */
    const drowsy = atHome ? smooth(7, 14, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(24, 36, Math.min(homeT, quietT)) : 0;
    const hap = clamp(sp.happy.step(dt, happyT < 1.5 ? 1 : 0), 0, 1.05);
    const startled = startleT < 0.9 ? 1 - smooth(0.4, 0.9, startleT) : 0;
    const sigh = sighT < 2.2 ? Math.sin(Math.PI * smooth(0, 2.2, sighT)) : 0;
    const puffK = clamp(J.puff, 0, 1);
    const curious = J.curious ?? 0;

    /* gaze: sugar when chasing, the cursor when it is near, idle glances otherwise */
    let gw = 0;
    const live = sugars?.filter((s) => !s.eaten);
    if (J.state === 'chase' && live?.length) {
      const s = live.reduce((a, b) => (a.pos.distanceToSquared(eyeW) < b.pos.distanceToSquared(eyeW) ? a : b));
      gazeP.copy(s.pos); gw = 1;
    } else if (near > 0.02 && startleT > 0.5) { gazeP.copy(pointer.pos); gw = near; }
    look.t -= dt * (1 + 2 * curious);
    if (look.t <= 0) {
      const force = look.force; look.force = false;
      if (!force && (look.hold > 0 || Math.random() < 0.35)) { look.x = 0; look.y = 0; look.hold = 0; look.t = rand(1.5, 4); }
      else {
        look.x = rand(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1) * S; look.y = rand(-0.8, 1.2) * S;
        look.hold = 1; look.t = rand(0.9, 2.4);
        if (Math.random() < 0.5) startBlink();
      }
    }
    if (gw < 0.5) { // idle: look at a spot around the face (straight out toward the viewer when 0)
      const k = 1 - gw * 2;
      tmp.set(eyeW.x + look.x, eyeW.y + look.y, 6 * S);
      gazeP.lerp(tmp, k);
    }
    gazeAmt = damp(gazeAmt, (gw > 0 ? 0.6 + 0.4 * gw : look.hold ? 0.8 : 0.3) * (1 - asleep) * (1 - 0.6 * startled), 6, dt);
    expr.gaze.lerp(gazeP, 1 - Math.exp(-dt * 10)); // the eyes travel quickly but not instantly
    expr.gazeAmt = gazeAmt;

    /* head offsets: turn toward what it looks at (only when mostly facing you) */
    const front = J.front ?? 1;
    const gx = expr.gaze.x - eyeW.x, gy = expr.gaze.y - eyeW.y;
    let yawT = front * (gw > 0 ? 0.32 * Math.tanh(gx / (3 * S)) * gw : look.hold ? 0.22 * Math.tanh(look.x / (2 * S)) : 0) * (1 - asleep);
    let pitchT = front * (gw > 0 ? 0.2 * Math.tanh(gy / (3 * S)) * gw : look.hold ? 0.12 * Math.tanh(look.y / (2 * S)) : 0) * (1 - asleep);
    let rollT = curious * 0.14 * (Math.sign(gx) || 1) + near * 0.06 * (Math.sign(gx) || 1) * (1 - curious);
    rollT += drowsy * 0.04 * Math.sin(time * 0.5) + asleep * 0.05 * Math.sin(time * 0.3);
    pitchT -= asleep * 0.12; // chin down, dozing
    if (startled > 0) { yawT *= 0.3; pitchT += 0.1 * startled; }
    const yaw = sp.yaw.step(dt, clamp(yawT, -0.4, 0.4));
    const pitch = sp.pitch.step(dt, clamp(pitchT, -0.25, 0.25));
    const roll = sp.roll.step(dt, rollT);

    /* blinking */
    blink.next -= dt;
    if (blink.next <= 0) {
      if (asleep > 0.6) startBlink('slow');
      else startBlink(drowsy > 0.5 ? 'slow' : Math.random() < 0.16 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2), Math.log(6))) * (1 - 0.3 * (J.excite ?? 0));
    }
    const b = startled > 0.3 ? 0 : blinkValue(dt);
    const breath = Math.sin(time * Math.PI * 2 / 4.8);
    const lidRest = sp.lid.step(dt, clamp(drowsy * 0.38 + asleep * 0.7 + sigh * 0.5 - 0.1 * curious, 0, 1));
    expr.lidU = clamp(Math.max(lidRest + asleep * 0.03 * breath, b), 0, 1) * (1 - startled);
    expr.lidL = Math.max(smooth(0.45, 1, expr.lidU), asleep * 0.9, hap * 1.3, eatT < 0.8 ? 1.3 * Math.sin(Math.PI * eatT / 0.8) : 0);
    expr.eyeWide = sp.wide.step(dt, clamp(startled + 0.35 * curious + 0.25 * puffK, 0, 1));

    /* mouth and blush */
    const moT = Math.max(J.mouthOpen ?? 0, 0.55 * startled, 0.32 * puffK, 0.7 * sigh, 0.25 * curious, 0.18 * asleep);
    mouthO = damp(mouthO, moT, 9, dt);
    smile = damp(smile, clamp(0.75 + 0.45 * hap - 0.35 * drowsy, 0, 1.2), 5, dt);
    expr.mouthO = mouthO; expr.smile = smile;
    blush = damp(blush, clamp(0.55 + 0.4 * hap + 0.2 * curious + 0.3 * puffK + 0.15 * Math.exp(-startleT * 2), 0, 1), 4, dt);
    expr.blush = blush;

    return { expr, yaw, pitch, roll, drowsy, asleep };
  }
  return { update };
}
