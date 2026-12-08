// face.js: the turtle's personality: blinking, gaze, moods and the expression the rig shows.
// It reads the brain's state and events and returns an expression (lids, gaze, mouth, blush) plus
// where the head looks (a world point) and how much, and the drowsy / asleep moods.
//
// Expression vocabulary (rig.js draws it):
//   lidU / lidL   upper / lower lid, 0 open .. 1 closed; lidL > 1 pushes the lower lid up into a
//                 happy ∩ crescent
//   gaze, gazeAmt world point the eyes turn toward, and how much
//   eyeWide       0..1 eyes a touch bigger (shy, curious)
//   mouthO        0..1 a little "o" (about to eat, munching, curious, breathing)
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
  const sp = { happy: spring(120), lid: spring(12), wide: spring(60, 0.6), look: spring(14) };
  const blink = { next: rand(1.5, 3), t: -1, dur: [0.08, 0.04, 0.18], amt: 1, queue: 0, gap: 0 };
  let homeT = 0, quietT = 0, happyT = 9, shyT = 9, eatT = 9, breathT = 9, lastState = 'home';
  const look = { t: rand(2, 4), x: 0, y: 0, hold: 0 };
  const gazeP = new THREE.Vector3(), tmp = new THREE.Vector3(), eyeW = new THREE.Vector3();
  const expr = { lidU: 0, lidL: 0, gaze: new THREE.Vector3(0, 0, 10), gazeAmt: 0, eyeWide: 0, mouthO: 0, smile: 0.7, blush: 0.45, munch: 0 };
  let mouthO = 0, smile = 0.7, blush = 0.45, gazeAmt = 0;

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.28, 0.25, 0.6] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.08, 0.04, rand(0.16, 0.22)];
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

  function update(dt, { time, J, pointer, events, size, sugars, headPos }) {
    const S = size || 1;
    dt = Math.min(dt, 0.05);
    for (const e of events) {
      if (e.type === 'happy') { happyT = 0; quietT = 0; }
      else if (e.type === 'shy') { shyT = 0; quietT = 0; startBlink('quick'); }
      else if (e.type === 'peek') { look.t = 0; look.force = true; }
      else if (e.type === 'eat') { eatT = 0; }
      else if (e.type === 'breath') { breathT = 0; }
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
    quietT += dt; happyT += dt; shyT += dt; eatT += dt; breathT += dt;
    if (J.shy !== 'none') quietT = 0;

    eyeW.copy(headPos);
    let near = 0;
    if (pointer?.active) {
      near = 1 - smooth(1.6 * S, 4.2 * S, tmp.copy(pointer.pos).sub(eyeW).length());
      if (near > 0.05) quietT = Math.min(quietT, 2);
    }

    /* moods */
    const drowsy = atHome ? smooth(7, 14, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(22, 34, Math.min(homeT, quietT)) : 0;
    const hap = clamp(sp.happy.step(dt, happyT < 1.6 || J.trick ? 1 : 0), 0, 1.05);
    const hiding = J.shy === 'hide' ? 1 : 0, peeking = J.shy === 'peek' ? 1 : 0;
    const breath = breathT < 2.2 ? Math.sin(Math.PI * smooth(0, 2.2, breathT)) : 0;
    const munch = J.munch ?? 0, eating = (J.munchT ?? 9) < 2.0 ? 1 - smooth(1.6, 2.0, J.munchT) : 0;
    const curious = J.curious ?? 0;

    /* gaze: sugar when chasing, the cursor when it is near (and while peeking), idle glances */
    let gw = 0;
    const live = sugars?.filter((s) => !s.eaten);
    if (J.state === 'chase' && live?.length) {
      const s = live.reduce((a, b) => (a.pos.distanceToSquared(eyeW) < b.pos.distanceToSquared(eyeW) ? a : b));
      gazeP.copy(s.pos); gw = 1;
    } else if (pointer?.active && (near > 0.02 || peeking)) { gazeP.copy(pointer.pos); gw = Math.max(near, peeking); }
    look.t -= dt * (1 + 2 * curious);
    if (look.t <= 0) {
      const force = look.force; look.force = false;
      if (!force && (look.hold > 0 || Math.random() < 0.4)) { look.x = 0; look.y = 0; look.hold = 0; look.t = rand(1.8, 4.5); }
      else {
        look.x = rand(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1) * S; look.y = rand(-0.6, 1.2) * S;
        look.hold = 1; look.t = rand(1.2, 2.8);
        if (Math.random() < 0.5) startBlink();
      }
    }
    if (gw < 0.5) {
      const k = 1 - gw * 2;
      tmp.set(eyeW.x + look.x, eyeW.y + look.y, 6 * S);
      gazeP.lerp(tmp, k);
    }
    gazeAmt = damp(gazeAmt, (gw > 0 ? 0.6 + 0.4 * gw : look.hold ? 0.8 : 0.35) * (1 - asleep) * (1 - hiding), 5, dt);
    expr.gaze.lerp(gazeP, 1 - Math.exp(-dt * 8));
    expr.gazeAmt = gazeAmt;
    // the head follows the eyes (slower), mostly when it faces you
    const headLook = sp.look.step(dt, gazeAmt * (0.35 + 0.65 * (J.front ?? 1)) * (1 - 0.8 * drowsy));

    /* blinking */
    blink.next -= dt;
    if (blink.next <= 0) {
      if (asleep > 0.6) startBlink('slow');
      else startBlink(drowsy > 0.5 ? 'slow' : Math.random() < 0.16 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2.2), Math.log(6.5))) * (1 - 0.3 * (J.excite ?? 0));
    }
    const b = blinkValue(dt);
    const lidRest = sp.lid.step(dt, clamp(drowsy * 0.4 + asleep * 0.7 + breath * 0.75 + hiding * 0.25 - 0.12 * curious, 0, 1));
    const sleepBreath = Math.sin(time * Math.PI * 2 / 5.5);
    expr.lidU = clamp(Math.max(lidRest + asleep * 0.03 * sleepBreath, b), 0, 1);
    expr.lidL = Math.max(smooth(0.45, 1, expr.lidU), asleep * 0.9, hap * 1.3, eating * 1.25, breath * 1.1);
    expr.eyeWide = sp.wide.step(dt, clamp(0.5 * peeking + 0.35 * curious + 0.3 * Math.exp(-shyT * 2), 0, 1));

    /* mouth and blush */
    const moT = Math.max(J.mouthOpen ?? 0, 0.75 * munch, 0.25 * curious, 0.35 * breath, 0.14 * asleep);
    mouthO = damp(mouthO, moT, eating > 0 ? 14 : 8, dt);
    smile = damp(smile, clamp(0.78 + 0.4 * hap - 0.3 * drowsy - 0.3 * hiding, 0, 1.2), 5, dt);
    expr.mouthO = mouthO; expr.smile = smile; expr.munch = munch;
    blush = damp(blush, clamp(0.55 + 0.35 * hap + 0.2 * curious + 0.35 * (hiding + peeking) + 0.2 * eating, 0, 1), 4, dt);
    expr.blush = blush;

    return { expr, headLook, drowsy, asleep };
  }
  return { update };
}
