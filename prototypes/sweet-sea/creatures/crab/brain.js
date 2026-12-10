// brain.js: the macaron crab's behaviour, walking gait and body pose (pure simulation, no meshes).
//
// Motion model (reference: small shore crabs, made chunky and toy-like)
// - It walks sideways. Speed follows a soft accelerate / cruise / settle profile, never snapping.
// - Legs step procedurally: every foot stays planted in the world until it lags too far behind its
//   rest spot, then lifts and swings ahead on an arc. Legs work in two alternating sets of three
//   (L1 R2 L3 / R1 L2 R3), so there is always a tripod on the ground. Each footfall nudges a body
//   spring, giving a small bob per step; the body rolls a touch toward the planted set and leans
//   into the walk. When it stops, the feet that are off their spots take a last settling step.
// - Claws sway against the steps; the leading claw rides a little higher.
// - Jumps (down from the tower, back up, a happy hop, catching sugar) are ballistic arcs with a
//   crouch before and a squash on landing; legs gather in the air and replant on touchdown.
// - Its home is the top of a macaron tower. It walks on the taskbar in a lane just in front of the
//   homes (z > 0), so it passes in front of the other creatures' homes, never through them.
//   Positions in that lane are corrected for perspective so its feet sit on the taskbar line.
import { dockFloorEdge } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นั่งอยู่บนบ้าน', leave: 'กระโดดลงจากบ้าน', walk: 'เดินเล่น', pause: 'หยุดมองรอบ ๆ',
  wave: 'โบกก้ามทักทาย', chase: 'วิ่งไปหาเม็ดน้ำตาล', wait: 'รอเม็ดน้ำตาลตกลงมา', eat: 'กินน้ำตาล',
  happy: 'ดีใจ ปรบก้าม', return: 'เดินกลับบ้าน', climb: 'กระโดดขึ้นบ้าน', sleep: 'หลับ',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const rampT = (t, r = 0.1) => (t < r ? t * t / (2 * r) : t - r / 2); // time with a soft start (eases a push in)
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
const CAM_Z = 20;              // the tank's camera distance (main.js)
const persp = (z) => CAM_Z / (CAM_Z - z); // screen-plane scale of a point at depth z

// body units (× size)
const LIFT = { walk: 0.12, tiptoe: 0.21, crouch: 0.05, home: 0.0, air: 0.1 };
const LANE = 0.95;          // how far in front of the homes it walks
const REACH = 0.6;          // highest point the claws grab from the ground (above the taskbar)
const HOP_REACH = 1.3;      // highest point it will jump for
const REST = [[0.6, 0.3], [0.67, 0.02], [0.6, -0.25]]; // foot rest spots [|x|, z] per leg row
// legs: 0 L-front, 1 L-mid, 2 L-back, 3 R-front, 4 R-mid, 5 R-back → alternating set
// (set 0 = L-front, R-mid, L-back; set 1 = R-front, L-mid, R-back)
const GROUP = [0, 1, 0, 1, 0, 1];

export function createBrain() {
  const C = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    root: new THREE.Vector3(), vx: 0, z: 0, zV: 0,
    homeCall: false, sleep: 0,
    excite: 0, lookUp: 0, look: null, lookW: 0,
    mouth: 'smile', munch: 0, happyT: 9, lastClap: -1, waveSide: 1, cheeks: 0,
    held: null, heldPos: new THREE.Vector3(),
    pose: {
      body: { y: 0, pitch: 0.1, yaw: 0, roll: 0, squash: 1 },
      feet: Array.from({ length: 6 }, () => new THREE.Vector3()),
      wrist: [new THREE.Vector3(), new THREE.Vector3()], clawDir: [new THREE.Vector3(), new THREE.Vector3()],
      clawUp: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)], open: [0, 0],
      stalk: [{ droop: 0, splay: 0, len: 0.15 }, { droop: 0, splay: 0, len: 0.15 }],
      gaze: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)], lidUp: [0, 0], lidLo: [0, 0],
      shadow: { opacity: 1, scale: 1 },
    },
  };
  let events = [];
  const B = { // body springs
    lift: 0, liftV: 0, bob: 0, bobV: 0, roll: 0, rollV: 0, yaw: 0, yawV: 0, pitch: 0.1, pitchV: 0,
    sq: 1, sqV: 0,
  };
  // feet: world-space plant points, swing state
  const feet = Array.from({ length: 6 }, () => ({ p: new THREE.Vector3(), from: new THREE.Vector3(), t: -1, dur: 0.2, h: 0.05 }));
  let grounded = 0, groundedV = 0, planted = false, landV = 0;
  // claws: per side wrist (body space) on a spring, direction eased
  const claw = [0, 1].map(() => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), dir: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), open: 0, openV: 0 }));
  // jump
  const J = { on: false, t: 0, dur: 0.7, from: new THREE.Vector3(), to: new THREE.Vector3(), h: 0.5, crouch: 0, phase: 'crouch', then: 'walk', kind: 'leave' };
  // wander and timers
  let target = 0, outT = 0, outDur = rand(26, 40), waveCool = 0, waveT = 0, snapT = 0, lastHappy = -9, clock = 0, bubbleT = rand(3, 7);
  let sugar = null, eatT = 0, eatPhase = '', leaveDir = -1, pending = null;
  let W = null, S = 1;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  function setState(s, dur = 0) { if (C.state !== s) events.push({ type: 'state', state: s, from: C.state }); C.state = s; C.t = 0; C.stateDur = dur; }
  const groundY = (z) => W.floorY / persp(z) + 0.012 * S;
  // world x at depth z that appears at screen x
  const laneX = (xs, z) => xs / persp(z);
  const screenX = (x, z) => x * persp(z);
  const minX = () => Math.max(laneX(dockFloorEdge(W), C.z), -W.hw / persp(C.z) + 0.75 * S), maxX = () => W.hw / persp(C.z) - 0.75 * S; // minX: not behind the dock
  const onGround = () => !J.on && C.state !== 'home';

  /* ---------- actions ---------- */
  let goQueued = false;
  function go() {
    C.homeCall = false; travel = 0;
    if (!W) { goQueued = true; return; } // before the first step: leave on it
    if (C.state === 'home') { startJump('leave'); return; }
    if (C.state === 'return' || C.state === 'climb' && J.phase === 'crouch') { J.on = false; setState('pause', rand(0.6, 1.2)); outT = 0; }
  }
  // visits: travel = ±1 while it scuttles off screen along its lane that way (its return walk,
  // aimed past the edge); loose = the screen-edge stops off while it is outside; entry = an arrival
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    travel = dir || 1; loose = true; C.homeCall = true;
    if (C.state === 'home') { if (!W) goQueued = true; else startJump('leave'); }
    else if (onGround() && C.state !== 'eat') setState('return');
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function goHome() {
    if (C.state === 'home') { kick(-0.9); return; }
    if (J.on && J.kind === 'leave' && J.phase === 'crouch') { J.on = false; setState('home', rand(8, 14)); return; }
    C.homeCall = true;
    if (onGround() && C.state !== 'eat') setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    C.happyT = Math.min(C.happyT, spam ? 0.25 : 0); C.excite = 1;
    kick(spam ? -0.25 : -0.7);
    events.push({ type: 'happy', spam });
    if (spam) return;
    if (onGround() && !['eat', 'chase', 'wait'].includes(C.state)) {
      setState('happy', 1.25);
      pending = 'hop'; // a little hop after the first clap
    }
  }
  const kick = (a) => { B.sqV += a * 2.2; };

  /* ---------- jumps ---------- */
  function startJump(kind, to) {
    J.on = true; J.t = 0; J.kind = kind; J.phase = 'crouch'; J.crouch = 0;
    J.from.copy(C.root);
    if (kind === 'leave') {
      setState('leave'); outT = 0; outDur = rand(26, 40);
      // jump down on the side with more room (toward the middle of the screen), or toward sugar
      const s = sugar ?? nearestSugar();
      leaveDir = s ? Math.sign(s.pos.x - W.seat.x) || -1 : (W.seat.x > 0 ? -1 : 1);
      if (W.seat.x + leaveDir * 1.2 * S > W.hw - 0.8 * S || W.seat.x + leaveDir * 1.2 * S < -W.hw + 0.8 * S) leaveDir = -leaveDir;
      if (travel) leaveDir = travel; // off on a visit: down the side it will walk away on
      const z = LANE * S;
      J.to.set(laneX(W.seat.x + leaveDir * 1.5 * S, z), groundY(z), z);
      J.h = 0.45 * S; J.dur = 0.8; J.then = 'walk';
    } else if (kind === 'climb') {
      setState('climb');
      J.to.copy(W.seat); J.h = 0.42 * S; J.dur = 0.78; J.then = 'home';
    } else if (kind === 'hop') {
      J.to.copy(C.root); J.to.x += (to ?? 0); J.h = 0.28 * S; J.dur = 0.5; J.then = C.state;
    } else if (kind === 'catch') {
      J.to.copy(C.root); J.h = to; J.dur = 0.5 + 0.35 * to / S; J.then = 'eat';
    }
    events.push({ type: 'crouch', kind });
  }
  function stepJump(dt) {
    J.t += dt;
    if (J.phase === 'crouch') {
      // anticipation: squat, legs bunch up
      const k = smooth(0, 0.26, J.t);
      J.crouch = k;
      if (J.t > 0.28) {
        J.phase = 'air'; J.t = 0; J.crouch = 0; kick(1.5);
        B.lift -= 0.06 * S; // the crouch dip hands over to the lift spring (no hop of the body)
        J.from.copy(C.root);
        if (J.kind === 'leave') events.push({ type: 'towerBump', amount: 1.3 });
        events.push({ type: 'jump', kind: J.kind });
      }
      return;
    }
    if (J.phase === 'air') {
      // the take-off is eased in over a tenth of a second (no one-frame jolt off the ground)
      const u = clamp(rampT(J.t) / J.dur, 0, 1);
      const ex = u * u * (3 - 2 * u) * 0.35 + u * 0.65; // mostly linear: ballistic, a touch of ease
      const vyLand = ((J.to.y - J.from.y) - 4 * J.h) / J.dur; // vertical speed at touchdown
      C.root.x = THREE.MathUtils.lerp(J.from.x, J.to.x, ex);
      C.root.z = THREE.MathUtils.lerp(J.from.z, J.to.z, ex); C.z = C.root.z;
      C.root.y = THREE.MathUtils.lerp(J.from.y, J.to.y, u) + 4 * J.h * u * (1 - u);
      C.vx = (J.to.x - J.from.x) / J.dur;
      if (J.kind === 'catch' && sugar && !C.held && u > 0.38) tryGrab(true);
      if (u >= 1) {
        J.on = false;
        const strength = J.kind === 'hop' ? 0.6 : J.kind === 'catch' ? 0.8 : 1;
        // the fall carries on into the legs (the body's lift spring) instead of stopping dead
        kick(-1.3 * strength); if (J.kind !== 'climb') landV = Math.min(0, vyLand) - 0.2 * strength * S; // handed to the lift next frame
        events.push({ type: 'land', strength, kind: J.kind });
        if (J.kind === 'climb') { events.push({ type: 'towerBump', amount: 1.1 }); homeOff.set(0, 0, 0); homeOffV.set(C.vx * 0.4, Math.min(-0.4 * S, vyLand * 0.6), 0); setState('home', rand(8, 16)); C.homeCall = false; outT = 0; return; }
        C.vx *= 0.6; // a little scuttle on out of the landing, eased off by the walk
        replant();
        if (J.kind === 'catch') { if (C.held) { setState('eat'); eatPhase = 'carry'; eatT = 0; } else setState('wait'); }
        else if (J.kind === 'leave') { setState('walk'); pickTarget(); }
        else if (J.then === 'happy') { /* keep clapping */ }
      }
    }
  }
  function replant() { planted = false; }

  /* ---------- sugar ---------- */
  function nearestSugar() {
    let best = null, bd = Infinity;
    for (const s of W.sugars) {
      if (s.eaten) continue;
      const sx = laneX(s.pos.x, C.z || LANE * S);
      if (sx < minX() - 0.4 * S || sx > maxX() + 0.4 * S) continue;
      const d = Math.abs(sx - C.root.x) + 0.5 * Math.max(0, s.pos.y - W.floorY);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  const sugarHeight = (s) => (s.pos.y - W.floorY) / S; // above the taskbar line, body units
  function tryGrab(inAir = false) {
    if (!sugar || sugar.eaten) return false;
    // the claws close on it: pick it up (fx.hold: it stops falling and the others leave it alone)
    const z = C.z;
    const sx = laneX(sugar.pos.x, z), sy = sugar.pos.y / persp(z);
    const reachY = C.root.y + B.lift + 0.62 * S;
    if (Math.abs(sx - C.root.x) > 0.35 * S || sy > reachY + (inAir ? 0.25 : 0.12) * S) return false;
    if (W.hold && !W.hold(sugar)) { sugar = null; return false; }
    C.held = sugar;
    C.heldPos.set((sx - C.root.x) / S, (sy - C.root.y) / S, 0.5);
    events.push({ type: 'grab', sugar });
    return true;
  }

  /* ---------- wander ---------- */
  function pickTarget() {
    const x0 = minX(), x1 = maxX();
    const lowOthers = (W.others ?? []).filter((o) => o.pos.y < W.floorY + 1.6 * S).map((o) => laneX(o.pos.x, C.z));
    for (let i = 0; i < 8; i++) {
      // mostly short scuttles, sometimes a long walk across
      const span = Math.random() < 0.3 ? rand(2, 5) : rand(0.5, 1.8);
      let x = C.root.x + span * S * (Math.random() < 0.5 ? -1 : 1);
      if (x < x0 || x > x1) x = C.root.x - (x - C.root.x);
      x = clamp(x, x0, x1);
      if (lowOthers.every((ox) => Math.abs(ox - x) > 0.9 * S) || i === 7) { target = x; return; }
    }
  }

  /* ---------- gait ---------- */
  const restFoot = (i, out) => {
    const s = i < 3 ? -1 : 1, k = i % 3;
    return out.set(C.root.x + s * REST[k][0] * S, groundY(C.root.z), C.root.z + REST[k][1] * S);
  };
  function stepGait(dt, speed) {
    const g = groundY(C.root.z);
    if (!planted) { for (let i = 0; i < 6; i++) { const f = feet[i]; f.p.copy(C.pose.feet[i]).multiplyScalar(S).add(C.root); f.p.y = g; f.t = -1; } planted = true; }
    const sp = Math.abs(speed) / S; // body units per second
    const thr = (sp > 0.05 ? clamp(0.06 + sp * 0.06, 0.07, 0.15) : 0.025) * S;
    const lead = clamp(speed * 0.16, -0.12 * S, 0.12 * S);
    // swing progress
    let swinging = [0, 0], maxU = [1, 1];
    for (let i = 0; i < 6; i++) {
      const f = feet[i];
      if (f.t < 0) continue;
      f.t += dt;
      const u = f.t / f.dur;
      swinging[GROUP[i]]++; maxU[GROUP[i]] = Math.min(maxU[GROUP[i]], u);
      if (u >= 1) { f.t = -1; restFoot(i, f.p).x += lead; f.p.y = g; events.push({ type: 'footfall', leg: i }); }
    }
    // a set may lift when the other set is (nearly) all down
    for (const grp of [0, 1]) {
      const other = 1 - grp;
      if (swinging[grp] > 0 || (swinging[other] > 0 && maxU[other] < 0.75)) continue;
      let worst = 0;
      for (let i = 0; i < 6; i++) if (GROUP[i] === grp) worst = Math.max(worst, restFoot(i, tmp).setX(tmp.x + lead).distanceTo(feet[i].p));
      // the set that lags most goes first
      let otherWorst = 0;
      for (let i = 0; i < 6; i++) if (GROUP[i] === other && feet[i].t < 0) otherWorst = Math.max(otherWorst, restFoot(i, tmp).setX(tmp.x + lead).distanceTo(feet[i].p));
      if (worst > thr && worst >= otherWorst * 0.9) {
        const dur = sp > 0.05 ? clamp(0.24 - sp * 0.06, 0.12, 0.22) : 0.2;
        for (let i = 0; i < 6; i++) if (GROUP[i] === grp && restFoot(i, tmp).setX(tmp.x + lead).distanceTo(feet[i].p) > 0.012 * S) {
          const f = feet[i]; f.t = 0; f.dur = dur * rand(0.92, 1.08); f.from.copy(f.p); f.h = (0.045 + 0.03 * Math.min(1, sp)) * S;
        }
        break;
      }
    }
    // where each foot is drawn (world): planted, or on its swing arc toward the moving target
    const out = [];
    for (let i = 0; i < 6; i++) {
      const f = feet[i];
      if (f.t < 0) { out.push(tmp2.copy(f.p).clone()); continue; }
      const u = clamp(f.t / f.dur, 0, 1), e = u * u * (3 - 2 * u);
      const to = restFoot(i, tmp); to.x += lead;
      const p = f.from.clone().lerp(to, e); p.y = g + f.h * Math.sin(Math.PI * Math.pow(u, 0.8));
      out.push(p);
    }
    return { out, swinging };
  }

  /* ---------- claws ---------- */
  // targets in body space (+X right, +Y up, +Z toward the viewer)
  function clawTarget(si, P) {
    const s = si ? 1 : -1, c = claw[si];
    const T = { p: tmp.set(s * 0.42, 0.17, 0.4).clone(), dir: new THREE.Vector3(s * 0.5, 0.55, 0.65), up: new THREE.Vector3(-s * 0.35, 1, 0), open: 0.08, w: 12 };
    const st = C.state, t = clock;
    const sleepy = C.sleep;
    if (st === 'home' || (J.on && J.kind === 'climb' && J.phase === 'air' && J.t / J.dur > 0.7)) {
      T.p.set(s * (0.36 - 0.08 * sleepy), 0.12 - 0.04 * sleepy, 0.41); T.dir.set(s * 0.35, 0.15 - 0.2 * sleepy, 1); T.open = 0.05 * (1 - sleepy);
      T.p.y += 0.012 * Math.sin(t * 1.4 + si);
    }
    if (J.on && J.phase === 'air') { T.p.set(s * 0.46, 0.4, 0.3); T.dir.set(s * 0.6, 0.8, 0.3); T.open = 0.7; T.w = 16; }
    if (J.on && J.phase === 'crouch') { T.p.set(s * 0.4, 0.1, 0.38); T.dir.set(s * 0.6, 0.2, 0.7); T.open = 0.2; }
    if (onGround()) {
      const sp = C.vx / S;
      if (st === 'walk' || st === 'chase' || st === 'return') {
        // sway against the steps; the leading claw rides higher and further out
        const leadSide = Math.sign(sp) === s ? 1 : 0;
        T.p.y += 0.025 * Math.sin(P.stepPhase + si * Math.PI) + 0.05 * leadSide * Math.min(1, Math.abs(sp));
        T.p.x += s * 0.03 * leadSide;
        if (st === 'chase') { T.p.y += 0.08; T.open = 0.45 + 0.3 * Math.sin(t * 9 + si * 2); }
      }
      if (st === 'pause' && snapT > 0) { // a little idle snap with one claw
        const k = Math.sin(Math.PI * clamp(1 - snapT / 0.9, 0, 1));
        if ((snapSide > 0) === !!si) { T.p.y += 0.12 * k; T.p.x += s * 0.03 * k; T.open = 0.5 + 0.5 * Math.sin(t * 22) * k; }
      }
      if (st === 'wave') {
        const ws = C.waveSide;
        if ((ws > 0) === !!si) {
          const ph = C.t * TAU * 1.7;
          const up = smooth(0, 0.35, C.t) * (1 - smooth(waveT - 0.35, waveT, C.t));
          T.p.set(s * (0.4 + 0.07 * Math.sin(ph) * up), 0.17 + 0.3 * up, 0.33);
          T.dir.set(s * (0.25 + 0.35 * Math.sin(ph)), 1, 0.35).lerp(new THREE.Vector3(s * 0.5, 0.55, 0.65), 1 - up);
          T.up.set(-s, 0.2, 0.3);
          T.open = 0.35 + 0.25 * Math.sin(ph * 2) * up; T.w = 15;
        } else { T.p.set(s * 0.4, 0.13, 0.4); T.dir.set(s * 0.6, 0.35, 0.7); } // hand on hip
      }
      if (st === 'wait') { // claws up, snapping at the sky
        const sn = Math.sin(t * 7.5 + si * 1.9);
        T.p.set(s * 0.33, 0.43 + 0.04 * sn, 0.34); T.dir.set(s * 0.25, 1, 0.3); T.up.set(-s, 0.3, 0.2);
        T.open = 0.5 + 0.5 * Math.max(0, sn); T.w = 15;
      }
      if (st === 'happy' || C.happyT < 1.1) { // clap: claws meet in front of the face three times
        const k = clamp(C.happyT / 1.1, 0, 1);
        const env = smooth(0, 0.12, C.happyT) * (1 - smooth(0.85, 1.1, C.happyT));
        const gap = 0.5 + 0.5 * Math.cos(C.happyT * TAU * 2.8);
        const P2 = new THREE.Vector3(s * (0.1 + 0.17 * gap), 0.22 + 0.03 * gap, 0.5);
        T.p.lerp(P2, env); T.dir.lerp(new THREE.Vector3(-s * 0.55, 0.45, 0.6), env);
        T.up.lerp(new THREE.Vector3(s, 0.2, 0.2), env); T.open = THREE.MathUtils.lerp(T.open, 0.1 + 0.3 * gap, env); T.w = 20;
        void k;
      }
    }
    if (st === 'eat' || C.held) { // reach for the sugar, bring it to the mouth, munch
      const H = C.heldPos;
      if (eatPhase === 'reach' && !C.held) {
        const sx = sugar ? (laneX(sugar.pos.x, C.z) - C.root.x) / S : 0;
        const sy = sugar ? (sugar.pos.y / persp(C.z) - C.root.y) / S - B.lift / S : 0.5;
        T.p.set(sx + s * 0.13, clamp(sy - 0.05, 0.2, 0.62), 0.42); T.dir.set(-s * 0.3, 0.9, 0.4); T.open = 0.85; T.w = 16;
      } else {
        const toMouth = eatPhase === 'carry' ? smooth(0, 0.45, eatT) : 1;
        const hy = H.y - B.lift / S;
        const from = new THREE.Vector3(H.x + s * 0.12, hy - 0.04, 0.44);
        const mouth = new THREE.Vector3(s * 0.11, 0.3 + 0.025 * C.munch, 0.47);
        T.p.copy(from.lerp(mouth, toMouth)); T.dir.set(-s * 0.55, 0.75, 0.5); T.up.set(s, 0.3, 0.3);
        T.open = 0.05; T.w = 18;
      }
    }
    if (C.state === 'climb' && J.phase === 'crouch') { T.p.set(s * 0.44, 0.3, 0.32); T.dir.set(s * 0.4, 1, 0.3); T.open = 0.4; }
    c.target = T;
    return T;
  }
  let snapSide = 1;

  /* ---------- step ---------- */
  function step(dt, world) {
    W = world; S = world.size; clock += dt;
    const E = world.energy;
    C.t += dt; C.happyT += dt;
    C.sleep = world.sleep ?? 0;
    if (C.root.lengthSq() === 0) C.root.copy(W.seat);
    if (goQueued) { goQueued = false; if (travel) startJump('leave'); else go(); }
    if (entry) {
      // scuttle in along the lane from just off screen on that side
      const z = LANE * S;
      J.on = false; C.z = z; C.zV = 0;
      C.root.set(laneX(entry * (W.hw + 1.0 * S), z), groundY(z), z);
      C.vx = -entry * 0.9 * S; replant();
      loose = true; entry = 0; C.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(screenX(C.root.x, C.z)) < W.hw - 0.9 * S) loose = false; // back inside the screen

    // sugar awareness
    const s0 = nearestSugar();
    if (C.held && (C.held.eaten || (C.state !== 'eat' && !(J.on && J.kind === 'catch')))) { if (!C.held.eaten) events.push({ type: 'release', sugar: C.held }); C.held = null; }
    if (!C.homeCall && s0 && !C.held && !J.on) {
      if (C.state === 'home') { sugar = s0; startJump('leave'); }
      else if (onGround() && !['chase', 'wait', 'eat'].includes(C.state)) { sugar = s0; setState('chase'); }
    }
    if (['chase', 'wait'].includes(C.state)) {
      if (!sugar || sugar.eaten || !W.sugars.includes(sugar)) sugar = s0; // (the table may hand its star to someone else)
      if (!sugar) setState('pause', rand(0.8, 1.6));
    }

    let desiredV = 0, vRate = 4; // target walking speed (world/s) and how quickly it is reached
    const vmax = 1.05 * S * (0.6 + 0.4 * E);
    C.look = null; C.lookW = 0; C.lookUp = 0;
    let liftT = LIFT.walk;

    if (J.on) { stepJump(dt); liftT = J.phase === 'crouch' ? LIFT.crouch : LIFT.air; }
    else if (C.state === 'home') {
      // sit on the top macaron; follow its wobble on a soft spring
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 8, 0.5, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 8, 0.5, dt);
      homeOff.addScaledVector(homeOffV, dt);
      C.root.copy(W.seat).add(homeOff); C.z = 0; C.vx = 0;
      liftT = LIFT.home;
      if (W.auto && C.t > C.stateDur && C.sleep < 0.5) startJump('leave');
      else if (W.auto && C.t > C.stateDur + 40) startJump('leave'); // even a sleepy crab wakes up eventually
    } else {
      // ---- on the ground ----
      outT += dt;
      const ptr = W.pointer;
      const ptrNear = ptr?.active && Math.hypot(ptr.pos.x - screenX(C.root.x, C.z), ptr.pos.y - (W.floorY + 0.45 * S)) < 1.8 * S;
      waveCool -= dt;
      if (ptrNear && waveCool <= 0 && ['walk', 'pause'].includes(C.state) && !C.homeCall) {
        C.waveSide = Math.sign(ptr.pos.x - screenX(C.root.x, C.z)) || 1;
        waveT = rand(2.2, 3); setState('wave', waveT); waveCool = waveT + rand(6, 10);
        events.push({ type: 'wave' });
      }
      if (C.homeCall && !['return', 'eat'].includes(C.state)) setState('return');

      switch (C.state) {
        case 'walk': {
          const dx = target - C.root.x;
          desiredV = clamp(dx * 2.2, -vmax, vmax);
          // gently stop short of a creature that is low in the way
          for (const o of W.others ?? []) {
            if (o.id === 'crab' || o.pos.y > W.floorY + 1.4 * S) continue;
            const ox = laneX(o.pos.x, C.z) - C.root.x;
            if (Math.sign(ox) === Math.sign(dx) && Math.abs(ox) < 0.8 * S && Math.abs(ox) < Math.abs(dx)) desiredV *= smooth(0.45 * S, 0.8 * S, Math.abs(ox));
          }
          if (Math.abs(dx) < 0.04 * S && Math.abs(C.vx) < 0.12 * S) setState('pause', rand(1.2, 3.4) / Math.sqrt(E));
          if (Math.abs(desiredV) < 0.02 * S && C.t > 2) setState('pause', rand(1.2, 2.5));
          if (W.auto && outT > outDur) setState('return');
          break;
        }
        case 'pause': {
          vRate = 6;
          if (C.t > 0.4 && snapT <= 0 && Math.random() < dt * 0.25) { snapT = 0.9; snapSide = Math.random() < 0.5 ? -1 : 1; events.push({ type: 'snap' }); }
          bubbleT -= dt;
          if (bubbleT < 0) { bubbleT = rand(4, 9); events.push({ type: 'bubbles' }); }
          if (C.t > C.stateDur) {
            if (W.auto && outT > outDur) setState('return');
            else if (Math.random() < 0.12) { startJump('hop', rand(-0.25, 0.25) * S); setState('walk'); J.then = 'walk'; pickTarget(); }
            else { setState('walk'); pickTarget(); }
          }
          break;
        }
        case 'wave': {
          vRate = 6;
          if (ptr?.active) { C.look = ptr.pos; C.lookW = 1; }
          if (C.t > C.stateDur) { setState('pause', rand(0.6, 1.4)); }
          break;
        }
        case 'happy': {
          vRate = 8;
          if (pending === 'hop' && C.happyT > 0.38) { pending = null; startJump('hop', 0); J.then = 'happy'; }
          if (C.t > C.stateDur && !J.on) setState('pause', rand(0.8, 1.6));
          break;
        }
        case 'chase': case 'wait': {
          if (!sugar) break;
          const sx = clamp(laneX(sugar.pos.x, C.z), minX(), maxX()), dx = sx - C.root.x;
          const h = sugarHeight(sugar);
          C.look = sugar.pos; C.lookW = 1;
          const vfast = 1.9 * S * (0.75 + 0.25 * E);
          desiredV = clamp(dx * 3.2, -vfast, vfast); vRate = 6;
          if (C.state === 'chase') {
            if (Math.abs(dx) < 0.12 * S) {
              if (h <= REACH + 0.05) { setState('eat'); eatPhase = 'reach'; eatT = 0; }
              else setState('wait');
            }
          } else {
            C.lookUp = 1;
            if (Math.abs(dx) > 0.5 * S) setState('chase');
            else if (h <= REACH + 0.05 && Math.abs(dx) < 0.15 * S) { setState('eat'); eatPhase = 'reach'; eatT = 0; }
            else if (h <= HOP_REACH && C.t > 0.8 && Math.abs(dx) < 0.1 * S && Math.abs(C.vx) < 0.3 * S) {
              // jump for it: the apex brings the claws up to the star
              startJump('catch', Math.max(0.2, h - REACH + 0.12) * S); J.then = 'eat';
            }
          }
          break;
        }
        case 'eat': {
          vRate = 8;
          eatT += dt;
          if (eatPhase === 'reach') {
            liftT = LIFT.tiptoe;
            if (sugar && !sugar.eaten) {
              const sx = laneX(sugar.pos.x, C.z), dx = sx - C.root.x;
              desiredV = clamp(dx * 3, -0.6 * S, 0.6 * S);
              C.look = sugar.pos; C.lookW = 1;
              if (eatT > 0.3 && tryGrab()) { eatPhase = 'carry'; eatT = 0; }
              else if (eatT > 1.2) { setState(sugarHeight(sugar) > REACH ? 'wait' : 'chase'); }
            } else { setState('pause', rand(0.6, 1.2)); }
          } else if (eatPhase === 'carry') {
            liftT = LIFT.walk + 0.04;
            if (eatT > 0.5) { eatPhase = 'munch'; eatT = 0; events.push({ type: 'eat', sugar: C.held }); C.munchStart = clock; }
          } else if (eatPhase === 'munch') {
            C.munch = Math.max(0, Math.sin(eatT * TAU * 3.2)) * (1 - smooth(1.2, 1.5, eatT));
            if (eatT > 1.55) { C.held = null; sugar = null; C.munch = 0; happy(); setState('happy', 1.2); pending = null; }
          }
          break;
        }
        case 'return': {
          if (travel) { desiredV = travel * vmax * 1.2; vRate = 3; break; } // off on a visit: a steady scuttle out
          const side = C.root.x < W.seat.x ? -1 : 1;
          const tx = laneX(W.seat.x + side * 1.0 * S, C.z), dx = tx - C.root.x;
          desiredV = clamp(dx * 2.2, -vmax * 1.15, vmax * 1.15);
          if (Math.abs(dx) < 0.06 * S && Math.abs(C.vx) < 0.2 * S) startJump('climb');
          break;
        }
      }
      // keep to the lane in front of the homes, inside the screen
      C.zV = springV(C.z, C.zV, LANE * S, 4, 1, dt); C.z += C.zV * dt;
      const a = clamp((desiredV - C.vx) * vRate, -4 * S, 4 * S);
      C.vx += a * dt;
      C.root.x += C.vx * dt;
      if (!loose && C.root.x < minX()) { C.root.x = minX(); C.vx = Math.max(0, C.vx); }
      if (!loose && C.root.x > maxX()) { C.root.x = maxX(); C.vx = Math.min(0, C.vx); }
      C.root.z = C.z; C.root.y = groundY(C.z);
      if (C.state === 'wait') liftT = LIFT.walk + 0.03;
      if (C.state === 'happy') liftT = LIFT.walk + 0.02;
    }
    snapT -= dt;

    /* ---------- body ---------- */
    const P = C.pose;
    const sp = C.vx / S;
    B.liftV = springV(B.lift, B.liftV, liftT * S, 11, 0.6, dt); B.lift += B.liftV * dt;
    if (landV) { B.liftV += landV; landV = 0; } // a landing's fall carries on into the legs
    B.bobV = springV(B.bob, B.bobV, 0, 20, 0.45, dt); B.bob += B.bobV * dt;
    const groundedT = onGround() ? 1 : 0;
    groundedV = springV(grounded, groundedV, groundedT, groundedT ? 18 : 10, 0.9, dt); grounded = clamp(grounded + groundedV * dt, 0, 1);
    if (!onGround()) { planted = false; }

    let rollT = -clamp(sp * 0.07, -0.12, 0.12), yawT = clamp(sp * 0.14, -0.22, 0.22), pitchT = 0.1;
    if (C.state === 'home') { pitchT = 0.06 + 0.12 * C.sleep; rollT = 0.02 * Math.sin(clock * 0.6) * (1 - C.sleep); }
    if (C.lookUp || (C.look && C.look.y > C.root.y + 1.2 * S)) pitchT -= 0.08;
    if (C.state === 'eat' && eatPhase === 'munch') pitchT += 0.06 + 0.02 * C.munch;
    if (C.state === 'wave') { rollT = -C.waveSide * 0.06; yawT = C.waveSide * 0.12; }
    if (J.on && J.phase === 'air') { rollT = -clamp(C.vx / S * 0.12, -0.3, 0.3); pitchT = 0.1 - 0.12 * Math.sin(Math.PI * clamp(J.t / J.dur, 0, 1)); }

    // gait
    let stepPhase = 0;
    if (onGround()) {
      const { out, swinging } = stepGait(dt, C.vx);
      for (let i = 0; i < 6; i++) P.feet[i].copy(out[i]).sub(C.root).multiplyScalar(1 / S);
      // roll toward the planted set, and a small hip sway with the steps
      rollT += 0.03 * (swinging[0] ? 1 : swinging[1] ? -1 : 0) * Math.min(1, Math.abs(sp) * 1.5);
      stepPhase = clock * TAU * (1 + Math.abs(sp) * 2.2);
    }
    for (const e of events) if (e.type === 'footfall' && e.leg % 3 === 1) { B.bobV -= (0.12 + 0.25 * Math.min(1.4, Math.abs(sp))) * S; }
    P.stepPhase = stepPhase;
    B.rollV = springV(B.roll, B.rollV, rollT, 9, 0.7, dt); B.roll += B.rollV * dt;
    B.yawV = springV(B.yaw, B.yawV, yawT, 5, 0.85, dt); B.yaw += B.yawV * dt;
    B.pitchV = springV(B.pitch, B.pitchV, pitchT, 7, 0.75, dt); B.pitch += B.pitchV * dt;
    // squash: crouch for jumps, a breath at home, springy on kicks
    let sqT = 1 - (J.on && J.phase === 'crouch' ? 0.12 * J.crouch : 0);
    if (J.on && J.phase === 'air') sqT = 1.05;
    if (C.state === 'home') sqT += 0.012 * Math.sin(clock * TAU / (3.6 + 1.6 * C.sleep));
    if (C.state === 'eat' && eatPhase === 'munch') sqT += 0.025 * C.munch;
    B.sqV += (-(B.sq - sqT) * 160 - B.sqV * 9) * dt; B.sq += B.sqV * dt;
    if (B.sq < 0.75 || B.sq > 1.25) { B.sq = clamp(B.sq, 0.75, 1.25); B.sqV *= 0.5; }

    const crouchDip = J.on && J.phase === 'crouch' ? -0.06 * J.crouch * S : 0;
    P.body.y = (B.lift + B.bob + crouchDip) / S; P.body.pitch = B.pitch; P.body.roll = B.roll; P.body.yaw = B.yaw; P.body.squash = B.sq;

    // legs gathered (home, in the air) ↔ planted (gait)
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? -1 : 1, k = i % 3;
      const zk = REST[k][1];
      let tuck;
      if (C.state === 'home' || (J.on && J.kind === 'climb' && J.phase === 'air' && J.t / J.dur > 0.6)) {
        // sitting on the macaron: legs folded in small arches around its rim, tucked tight asleep
        const sl = C.sleep;
        tuck = tmp.set(s * (0.4 - 0.08 * sl), P.body.y - 0.035 + 0.05 * sl + 0.008 * Math.sin(clock * 1.3 + i * 1.7), zk * (0.9 - 0.2 * sl));
      } else if (J.on && J.phase === 'air') {
        const u = clamp(J.t / J.dur, 0, 1);
        tuck = tmp.set(s * (0.5 + 0.06 * Math.sin(u * Math.PI)), P.body.y - 0.12 + 0.05 * Math.sin(u * Math.PI), zk * 1.1);
      } else {
        tuck = tmp.set(s * 0.46, Math.max(0, P.body.y - 0.1), zk);
      }
      if (onGround() && grounded > 0.999) continue;
      if (!onGround()) P.feet[i].copy(tuck);
      else P.feet[i].lerp(tuck, 1 - grounded);
    }

    // claws
    for (let si = 0; si < 2; si++) {
      const T = clawTarget(si, P), c = claw[si];
      if (c.p.lengthSq() === 0) { c.p.copy(T.p); c.dir.copy(T.dir); }
      c.v.x = springV(c.p.x, c.v.x, T.p.x, T.w, 0.62, dt); c.v.y = springV(c.p.y, c.v.y, T.p.y, T.w, 0.62, dt); c.v.z = springV(c.p.z, c.v.z, T.p.z, T.w, 0.62, dt);
      c.p.addScaledVector(c.v, dt);
      c.dir.lerp(T.dir.normalize(), 1 - Math.exp(-dt * 10)); c.up.lerp(T.up.normalize(), 1 - Math.exp(-dt * 8));
      c.openV = springV(c.open, c.openV, T.open, 26, 0.55, dt); c.open = clamp(c.open + c.openV * dt, -0.05, 1.1);
      P.wrist[si].copy(c.p); P.clawDir[si].copy(c.dir); P.clawUp[si].copy(c.up); P.open[si] = c.open;
    }
    // clap contacts (for a soft sparkle in index.js)
    if (C.happyT < 1.0 && Math.abs(claw[0].p.x - claw[1].p.x) < 0.3 && C.lastClap < C.happyT - 0.25) { C.lastClap = C.happyT; events.push({ type: 'clap' }); }
    if (C.happyT < 0.05) C.lastClap = -1;

    // held sugar rides between the claw tips
    if (C.held) C.heldPos.lerp(tmp.set((claw[0].p.x + claw[1].p.x) / 2, (claw[0].p.y + claw[1].p.y) / 2 + 0.07 + P.body.y, (claw[0].p.z + claw[1].p.z) / 2 + 0.06), 1 - Math.exp(-dt * 14));

    // shadow: tight under the body, wider and fainter when up in the air
    const air = Math.max(0, (C.root.y - groundY(C.z)) / S);
    P.shadow.opacity = (C.state === 'home' || (J.on && J.kind === 'climb' && J.t / J.dur > 0.85) ? 0 : 1) * Math.max(0, 1 - air * 0.9);
    P.shadow.scale = 1 + air * 0.5;
    if (J.on && J.phase === 'air') {
      // the shadow stays on the floor while the body flies
      P.shadow.y = -(C.root.y - groundY(C.z)) / S;
    } else P.shadow.y = 0;

    // mouth and mood for the face
    C.mouth = C.state === 'eat' ? (eatPhase === 'munch' ? 'munch' : 'o') : C.state === 'wait' ? 'o' : (C.happyT < 1.4 || C.state === 'wave') ? 'open' : 'smile';
    C.excite += ((C.state === 'chase' || C.state === 'wait' || C.happyT < 1 ? 1 : onGround() ? 0.3 : 0) - C.excite) * (1 - Math.exp(-dt * 2));

    const out = events; events = [];
    return out;
  }

  return {
    C, step, go, goHome, happy, leave, arrive,
    placeAt(seat) { C.root.copy(seat); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); },
    get sugar() { return sugar; },
    get J() { return J; },
  };
}
