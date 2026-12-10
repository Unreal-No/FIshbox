// face.js: the crepe manta's personality: blinking, gaze, sleepy lids, happy ^ eyes, blush and the
// smile. Reads the brain's state and events; returns the expression for eyes.js and the body paint.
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
  const sp = { happy: spring(90), lid: spring(12), gaze: spring(20), wide: spring(60, 0.6) };
  const blink = { next: rand(1.5, 3), t: -1, dur: [0.08, 0.04, 0.18], amt: 1, queue: 0, gap: 0 };
  const look = { t: rand(2, 4), p: new THREE.Vector3(), on: false };
  const expr = { lidU: 0, lidL: 0, gaze: new THREE.Vector3(), gazeAmt: 0, eyeWide: 0, blush: 0.5, smile: 1, mouthO: 0 };
  let homeT = 0, quietT = 0, happyT = 9, lastState = 'home';

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.26, 0.2, 0.6] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.08, 0.04, rand(0.16, 0.22)];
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

  /** update(dt, {time, J, pointer, events, size, sugars, eyeWorld}) → expr (+ drowsy, asleep) */
  function update(dt, { time, J, pointer, events, size: S = 1, sugars, eyeWorld }) {
    dt = Math.min(dt, 0.05);
    for (const e of events) {
      if (e.type === 'happy') { happyT = e.small ? 0.8 : 0; quietT = 0; }
      else if (e.type === 'touchdown') { if (Math.random() < 0.8) startBlink('quick'); }
      else if (e.type === 'state') {
        quietT = Math.min(quietT, 1);
        if (e.state === 'launch' || (e.state === 'chase' && lastState !== 'chase')) startBlink('quick');
        if (e.state === 'home') { homeT = 0; if (Math.random() < 0.7) startBlink(); }
        lastState = e.state;
      }
    }
    const atHome = J.state === 'home';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt; happyT += dt;

    let near = 0;
    if (pointer?.active) {
      near = 1 - smooth(1.4 * S, 4 * S, pointer.pos.distanceTo(eyeWorld));
      if (near > 0.05) quietT = Math.min(quietT, 2);
    }
    const drowsy = atHome ? smooth(6, 12, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(16, 26, Math.min(homeT, quietT)) : 0;
    const hap = clamp(sp.happy.step(dt, happyT < 1.8 || J.looping ? 1 : 0), 0, 1.05);

    /* gaze: the sugar it is after, the cursor, or a look around */
    let gw = 0;
    const sug = sugars?.filter((s) => !s.eaten);
    if (J.state === 'chase' && sug?.length) {
      const s = sug.reduce((a, b) => (a.pos.distanceToSquared(eyeWorld) < b.pos.distanceToSquared(eyeWorld) ? a : b));
      expr.gaze.lerp(s.pos, 1 - Math.exp(-dt * 10)); gw = 1;
    } else if (near > 0.02) { expr.gaze.lerp(pointer.pos, 1 - Math.exp(-dt * 10)); gw = near; }
    else {
      look.t -= dt;
      if (look.t <= 0) {
        look.on = !look.on && Math.random() < 0.7;
        look.p.set(eyeWorld.x + rand(-2, 2) * S, eyeWorld.y + rand(-0.6, 1.2) * S, 2 * S);
        look.t = look.on ? rand(1, 2.4) : rand(2, 4.5);
        if (look.on && Math.random() < 0.5) startBlink();
      }
      if (look.on) { expr.gaze.lerp(look.p, 1 - Math.exp(-dt * 6)); gw = 0.8 * (1 - asleep); }
    }
    expr.gazeAmt = sp.gaze.step(dt, gw);

    /* lids */
    blink.next -= dt;
    if (blink.next <= 0) {
      startBlink(asleep > 0.6 || drowsy > 0.5 ? 'slow' : Math.random() < 0.15 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2), Math.log(6)));
    }
    const b = blinkValue(dt);
    const breath = Math.sin(time * Math.PI * 2 / 5.2);
    const wide = sp.wide.step(dt, J.state === 'chase' ? 0.7 : 0);
    const lidRest = sp.lid.step(dt, clamp(drowsy * 0.4 + asleep * 0.66 - wide * 0.15, 0, 1));
    const h = clamp(hap, 0, 1);
    expr.lidU = clamp(Math.max(lidRest + asleep * 0.03 * breath, b) * (1 - 0.6 * h), 0, 1);
    expr.lidL = Math.max(asleep * 0.42, b * 0.15) + h * 1.28;
    expr.eyeWide = wide;
    expr.blush = damp(expr.blush, clamp(0.5 + 0.45 * hap + 0.25 * near + 0.1 * asleep, 0, 1), 4, dt);
    expr.smile = damp(expr.smile, 1 + 0.5 * h - 0.3 * asleep, 5, dt);
    expr.mouthO = damp(expr.mouthO, J.mouth ?? 0, 10, dt);
    expr.drowsy = drowsy; expr.asleep = asleep;
    return expr;
  }
  return { update };
}
