// face.js: the cheesecake whale's personality layer: blinking, eyelids, gaze (a head turn), blush,
// moods. It drives the face uniforms of material.js (the eyes are painted there) and returns a head
// turn plus the sleepy amounts that index.js uses for the pose, the breathing and the song.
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

/**
 * @param {object} U the material uniforms (uLid, uLow, uLine, uHappy, uBlush)
 * update(dt, {time, J, pointer, events, size, sugars, eyeWorld: Vector3, facing: -1..1})
 *   → {headYaw, headPitch, drowsy, asleep, wiggle}
 */
export function makeFace(U) {
  const sp = { yaw: spring(30), pitch: spring(26), happy: spring(140), lid: spring(14) };
  const blink = { next: rand(1.2, 3), t: -1, dur: [0.07, 0.04, 0.17], amt: 1, queue: 0, gap: 0 };
  const look = { t: rand(2, 4), yaw: 0, pitch: 0 };
  let homeT = 0, quietT = 0, happyT = 9, happyAge = 9, lastState = 'home';
  const prevPtr = new THREE.Vector3(), ptrVel = new THREE.Vector3(), tmp = new THREE.Vector3();
  let ptrWas = false;

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.22, 0.18, 0.5] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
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

  function update(dt, ctx) {
    const { time, J, pointer, events, size: S = 1 } = ctx;
    dt = Math.min(dt, 0.05);
    for (const e of events ?? []) {
      if (e.type === 'happy') { happyT = e.small ? 1.0 : 0; happyAge = 0; quietT = 0; }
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
    quietT += dt;

    /* pointer */
    const eye = ctx.eyeWorld;
    let near = 0;
    if (pointer?.active) {
      if (ptrWas) ptrVel.lerp(tmp.copy(pointer.pos).sub(prevPtr).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 18));
      prevPtr.copy(pointer.pos);
      near = 1 - smooth(1.6 * S, 4.5 * S, pointer.pos.distanceTo(eye));
      if (near > 0.05) quietT = Math.min(quietT, 2);
    }
    ptrWas = !!pointer?.active;

    const drowsy = atHome ? smooth(6, 12, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(20, 30, Math.min(homeT, quietT)) : 0;
    happyT += dt; happyAge += dt;
    const hap = clamp(sp.happy.step(dt, happyT < 1.6 ? 1 : 0), 0, 1.05);

    /* gaze: a head turn toward the sugar it chases, the cursor, or an idle glance */
    let gx = 0, gy = 0, gw = 0;
    const sug = ctx.sugars?.filter((s) => !s.eaten);
    if (J.state === 'chase' && sug?.length) {
      const s = sug.reduce((a, b) => (a.pos.distanceToSquared(eye) < b.pos.distanceToSquared(eye) ? a : b));
      gx = s.pos.x - eye.x; gy = s.pos.y - eye.y; gw = 1;
    } else if (near > 0.01) { gx = pointer.pos.x - eye.x; gy = pointer.pos.y - eye.y; gw = near; }
    look.t -= dt;
    if (look.t <= 0) {
      if (look.yaw !== 0 || Math.random() < 0.35) { look.yaw = 0; look.pitch = 0; look.t = rand(2, 5); }
      else { look.yaw = rand(0.12, 0.3) * (Math.random() < 0.5 ? -1 : 1); look.pitch = rand(-0.05, 0.12); look.t = rand(1.2, 2.6); if (Math.random() < 0.5) startBlink(); }
    }
    // the head turns toward +Z (the viewer side) for targets ahead of the screen plane; in the plane,
    // a target ahead of the snout turns it a little toward that side, above/below pitches it
    const f = ctx.facing ?? 1;
    const lookW = (1 - gw) * (atHome ? 1 : 0.4) * (1 - asleep);
    let yawT = gw * 0.25 * Math.tanh((gx * f) / (2 * S)) * 0.6 + gw * 0.18 + lookW * look.yaw;
    let pitchT = gw * 0.35 * Math.tanh(gy / (2 * S)) + lookW * look.pitch;
    if (atHome) { pitchT += 0.1 * (1 - asleep) - 0.08 * asleep; yawT += 0.22 - 0.12 * asleep; } // awake: head up off the cake
    if (J.breachT >= 0) { yawT *= 0.2; pitchT *= 0.2; }
    pitchT += 0.12 * (J.mouth ?? 0) + 0.06 * (J.sing ?? 0); // the head tips up a little to open wide / to sing
    // happy: a little head waggle that dies away
    const wig = happyAge < 1.6 ? Math.exp(-happyAge * 2.4) * Math.sin(happyAge * Math.PI * 2 * 3.0) * smooth(0, 0.2, happyAge) : 0;
    yawT += 0.18 * wig;
    const breath = Math.sin(time * Math.PI * 2 / 4.8);
    pitchT += asleep * 0.025 * breath;
    const headYaw = sp.yaw.step(dt, clamp(yawT, -0.4, 0.45));
    const headPitch = sp.pitch.step(dt, clamp(pitchT, -0.35, 0.5));

    /* blinking and lids */
    blink.next -= dt;
    if (blink.next <= 0) {
      startBlink(asleep > 0.6 || drowsy > 0.5 ? 'slow' : Math.random() < 0.16 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2), Math.log(6))) * (1 - 0.3 * (J.excite ?? 0));
    }
    const b = blinkValue(dt);
    const wide = (J.state === 'chase' || J.state === 'wave' ? 0.08 : 0);
    // the gulp: eyes squeezed into happy crescents while it swallows; singing: soft half-closed eyes
    if (J.gulpT >= 0.6) { happyT = Math.min(happyT, 0.6); }
    if ((J.sing ?? 0) > 0.3) happyT = Math.min(happyT, 0.6); // sings with content ^ ^ eyes
    const singLid = 0;
    const lidRest = sp.lid.step(dt, clamp(drowsy * 0.35 + asleep * 0.72 - wide + singLid, 0, 1));
    const lid = clamp(Math.max(lidRest + asleep * 0.04 * breath, b, hap), 0, 1);
    const h = clamp(hap, 0, 1);
    U.uLid.value = lid;
    U.uLow.value = smooth(0.62, 1.0, lid);
    U.uLine.value.set(-0.28 + 0.62 * h, 0.3 - 1.0 * h);
    U.uHappy.value = h;
    const blushT = clamp(0.5 + 0.45 * hap + 0.2 * near + 0.15 * (J.excite ?? 0) + 0.1 * asleep, 0, 1);
    U.uBlush.value = damp(U.uBlush.value, blushT, 4, dt);

    return { headYaw, headPitch, drowsy, asleep, wiggle: wig };
  }
  return { update };
}
