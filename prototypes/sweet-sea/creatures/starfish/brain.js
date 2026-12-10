// brain.js: the iced-cookie starfish's behaviour, gait and body pose (pure simulation, no meshes).
//
// Motion model (reference: sea stars gliding on their tube feet, made upright and toy-like)
// - It stands on its two lower arm tips facing you and creeps slowly: one tip at a time lifts,
//   reaches ahead and plants while the other holds, and the body glides over them with a soft bob
//   and a little waddle. A ripple runs along the arms (the tube feet), the free arms sway.
//   Planted tips stay put in the world; the arm bend and stretch that reach them are solved (IK,
//   deform.js), so the arms really bend instead of sliding.
// - Cartwheel (excited, happy, or racing to far-off sugar): it crouches and rolls end over end,
//   each arm tip touching down in turn. The rolling is exact: the body turns about the tip ball
//   on the taskbar and the next tip takes over when it reaches the ground. A full turn (or two)
//   brings its face back upright, a bit dizzy.
// - Waving: when the cursor comes close it rises on its tiptoes and waves the arm on that side.
// - Climbing: now and then it creeps to the screen edge, turns so two arms grip the edge, inches
//   up, clings for a moment, then slides back down.
// - Sugar: it creeps (or cartwheels) to sugar on the taskbar, reaches up with both side arms,
//   hugs the star to its chest with its arms wrapped round it and nibbles it up.
// - Home: it sits in the mouth of its cookie jar with its side arms resting on the rim; sleepy,
//   its arms curl in and it breathes slowly.
// It moves in a lane just in front of the homes (z > 0); positions there are corrected for
// perspective so its tips sit on the taskbar line (like the crab, whose lane is further forward).
import { dockFloorEdge } from '../manners.js';
import * as THREE from 'three';
import { makeArms, solveArm, tipPoint, ARM_ANG, TIP, TIP_R } from './deform.js';

export const LABEL = {
  home: 'นั่งอยู่ในโหลคุกกี้', leave: 'กระโดดออกจากโหล', creep: 'คลานเล่น', pause: 'หยุดมองรอบ ๆ',
  wave: 'ยืนเขย่งโบกแขน', cartwheel: 'ตีลังกาล้อเกวียน', climb: 'ปีนขอบจอ', chase: 'คลานไปหาเม็ดน้ำตาล',
  wait: 'รอเม็ดน้ำตาลตกลงมา', eat: 'กอดกินน้ำตาล', happy: 'ดีใจ', return: 'คลานกลับบ้าน', enter: 'กระโดดกลับเข้าโหล',
  sleep: 'หลับ',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const rand = (a, b) => a + Math.random() * (b - a);
const rampT = (t, r = 0.1) => (t < r ? t * t / (2 * r) : t - r / 2); // time with a soft start (eases a push in)
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
const CAM_Z = 20;
const persp = (z) => CAM_Z / (CAM_Z - z);

// body units (× size)
const LANE = 0.72;          // how far in front of the homes it creeps (the crab's lane is further forward)
const STAND = 0.305;        // centre height above the taskbar when standing on two tips
const TIPTOE = 0.37;
const FOOT_X = 0.2;         // rest spot of each standing tip, either side of the centre
const REACH = 0.95;         // highest point (above the taskbar) its arms can hug sugar from
const ROLL_STEP = 2.3;      // ground covered by one full cartwheel (five tips, about 0.46 each)
const WALL_ROLL = 18 * Math.PI / 180; // turned so two tips rest on a vertical edge
const LOWER = [2, 3];       // standing arms (lower left, lower right)

export function createBrain() {
  const C = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    root: new THREE.Vector3(), vx: 0, z: 0, zV: 0,
    homeCall: false, sleep: 0, excite: 0, lookUp: 0, look: null, lookW: 0,
    mouth: 'smile', munch: 0, happyT: 9, waveSide: 1,
    held: null, heldPos: new THREE.Vector3(), heldScale: 1,
    pose: {
      roll: 0, pitch: 0, yaw: 0, squash: 1, arms: makeArms(), ripple: { amp: 0, phase: 0, k: 38 },
      gaze: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)], lidUp: 0, lidLo: 0, pupil: 0.8,
      shadow: { x: 0, y: 0, z: 0, opacity: 0, scale: 1 },
    },
  };
  let events = [];
  let W = null, S = 1, clock = 0;
  // body springs (body units / radians)
  const B = { h: 0, hV: 0, roll: 0, rollV: 0, yaw: 0, yawV: 0, pitch: 0, pitchV: 0, sq: 1, sqV: 0 };
  // soft arm targets on springs, and how much each arm is driven by IK (a planted or reaching tip)
  const soft = makeArms(), softV = makeArms().map(() => ({ curl: 0, bend: 0, stretch: 0 }));
  const ikW = [0, 0, 0, 0, 0], ik = makeArms(), ikOn = [false, false, false, false, false];
  // contact tips: world positions of the tip-ball centres
  const feet = {};
  const newFoot = () => ({ p: new THREE.Vector3(), from: new THREE.Vector3(), t: -1, dur: 0.4, h: 0.05 });
  let surf = null; // {kind: 'floor'|'wall', arms: [a, b], side}
  let lastStep = -1;
  // jumps (hop out of / into the jar, a happy star-jump)
  const J = { on: false, t: 0, dur: 0.7, from: new THREE.Vector3(), to: new THREE.Vector3(), h: 0.5, phase: 'crouch', kind: 'leave', spin: 0 };
  // cartwheel
  const CW = { phase: '', t: 0, dir: 1, total: TAU, T: 1.2, theta: 0, prev: 0, contact: 3, pivot: new THREE.Vector3() };
  // climb
  const CL = { phase: '', t: 0, side: 1, top: 1, hold: 2 };
  let target = 0, outT = 0, outDur = rand(30, 45), waveCool = 2, waveT = 0, lastHappy = -9;
  let sugar = null, eatT = 0, eatPhase = '', pending = null, rollCool = 4, climbCool = rand(10, 20), chaseRolled = false;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), q = new THREE.Quaternion(), eul = new THREE.Euler();

  function setState(s, dur = 0) { if (C.state !== s) events.push({ type: 'state', state: s, from: C.state }); C.state = s; C.t = 0; C.stateDur = dur; }
  const groundY = (z) => W.floorY / persp(z) + 0.012 * S;
  const tipY = () => groundY(C.z) + TIP_R * S;         // tip-ball centre height on the taskbar
  const laneX = (xs, z) => xs / persp(z);
  const screenX = (x, z) => x * persp(z);
  const edge = () => W.hw / persp(C.z);
  const minX = () => Math.max(laneX(dockFloorEdge(W), C.z), -edge() + 0.5 * S), maxX = () => edge() - 0.5 * S; // minX: not behind the dock
  const busy = () => ['eat', 'cartwheel', 'climb', 'leave', 'enter'].includes(C.state) || J.on;
  const onGround = () => !J.on && !['home', 'leave', 'enter'].includes(C.state);

  /* ---------- body frame helpers ---------- */
  function bodyQuat(out) { return out.setFromEuler(eul.set(B.pitch, B.yaw, B.roll, 'YXZ')); }
  /** world point → body frame (ignores the squash, which is small) */
  function toBody(p, out) { bodyQuat(q).invert(); return out.copy(p).sub(C.root).multiplyScalar(1 / S).applyQuaternion(q); }
  /** body point → world */
  function toWorld(p, out) { bodyQuat(q); return out.copy(p).applyQuaternion(q).multiplyScalar(S).add(C.root); }

  /* ---------- actions ---------- */
  let goQueued = false;
  function go() {
    C.homeCall = false; travel = 0;
    if (!W) { goQueued = true; return; }
    if (C.state === 'home') { startJump('leave'); return; }
    if (C.state === 'return') { setState('pause', rand(0.6, 1.2)); outT = 0; }
  }
  // visits: travel = ±1 while it leaves along its lane that way, cartwheeling (its return walk, aimed
  // past the edge); loose = the screen-edge stops off while it is outside; entry = an arrival
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    travel = dir || 1; loose = true; C.homeCall = true;
    if (C.state === 'home') { if (!W) goQueued = true; else startJump('leave'); }
    else if (onGround() && !busy()) setState('return');
    else if (C.state === 'climb') { // off the edge first (or, still on its way there, just turn to go)
      if (CL.phase === 'toWall') setState('return');
      else if (['up', 'cling'].includes(CL.phase)) { CL.phase = 'down'; CL.t = 0; }
    }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function goHome() {
    if (C.state === 'home') { kick(-0.8); return; }
    if (J.on && J.kind === 'leave' && J.phase === 'crouch') { J.on = false; setState('home', rand(8, 14)); return; }
    C.homeCall = true;
    if (onGround() && !busy()) setState('return');
    if (C.state === 'climb' && ['up', 'cling'].includes(CL.phase)) { CL.phase = 'down'; CL.t = 0; }
    else if (C.state === 'climb' && CL.phase === 'toWall') setState('return'); // not on the edge yet: just turn back
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    C.happyT = Math.min(C.happyT, spam ? 0.25 : 0); C.excite = 1;
    kick(spam ? -0.2 : -0.6);
    events.push({ type: 'happy', spam });
    if (spam) return;
    if (onGround() && !busy() && !['chase', 'wait'].includes(C.state)) {
      // a happy cartwheel when there is room, else a little star-jump
      if (rollCool <= 0 && roomFor(1) !== 0) startCartwheel(roomFor(1), 1);
      else { setState('happy', 1.3); pending = 'hop'; }
    }
  }
  const kick = (a) => { B.sqV += a * 2.2; };

  /* ---------- jumps ---------- */
  function startJump(kind) {
    J.on = true; J.t = 0; J.kind = kind; J.phase = 'crouch'; J.spin = 0;
    J.from.copy(C.root);
    if (kind === 'leave') {
      setState('leave'); outT = 0; outDur = rand(30, 45);
      const s = sugar ?? nearestSugar();
      let dir = s ? Math.sign(s.pos.x - W.seat.x) || -1 : (W.seat.x > 0 ? -1 : 1);
      if (Math.abs(W.seat.x + dir * 1.1 * S) > W.hw - 0.7 * S) dir = -dir;
      if (travel) dir = travel; // off on a visit: down the side it will leave by
      const z = LANE * S;
      C.z = z;
      J.to.set(laneX(W.seat.x + dir * 0.95 * S, z), groundY(z) + STAND * S, z);
      J.h = 0.42 * S; J.dur = 0.78; J.spin = -dir * TAU * 0; J.dir = dir;
    } else if (kind === 'enter') {
      setState('enter');
      J.to.copy(W.seat); J.h = 0.5 * S; J.dur = 0.8;
    } else if (kind === 'hop') {
      J.to.copy(C.root); J.h = 0.3 * S; J.dur = 0.55;
    }
    events.push({ type: 'crouch', kind });
  }
  function stepJump(dt) {
    J.t += dt;
    if (J.phase === 'crouch') {
      if (J.kind === 'enter') J.to.copy(W.seat);
      if (J.t > 0.26) {
        J.phase = 'air'; J.t = 0; kick(1.4); J.from.copy(C.root);
        events.push({ type: 'jump', kind: J.kind });
        if (J.kind === 'leave') events.push({ type: 'homeBump', amount: 1.2 });
      }
      return;
    }
    if (J.kind === 'enter') J.to.copy(W.seat);
    // the take-off is eased in over a tenth of a second (no one-frame jolt off the ground)
    const u = clamp(rampT(J.t) / J.dur, 0, 1);
    const ex = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
    const vyLand = ((J.to.y - J.from.y) - 4 * J.h) / J.dur; // vertical speed at touchdown
    C.root.x = lerp(J.from.x, J.to.x, ex);
    C.root.z = lerp(J.from.z, J.to.z, ex); C.z = C.root.z;
    C.root.y = lerp(J.from.y, J.to.y, u) + 4 * J.h * u * (1 - u);
    C.vx = (J.to.x - J.from.x) / J.dur;
    if (u >= 1) {
      J.on = false;
      const strength = J.kind === 'hop' ? 0.6 : 1;
      // the fall carries on into the legs (body height spring) instead of stopping dead
      kick(-1.3 * strength); B.hV += Math.min(0, vyLand / S) * 0.8 - 0.4 * strength;
      events.push({ type: 'land', strength, kind: J.kind });
      if (J.kind === 'enter') {
        events.push({ type: 'homeBump', amount: 1.1 });
        homeOff.set(0, 0, 0); homeOffV.set(C.vx * 0.4, Math.min(-0.5 * S, vyLand * 0.6), 0);
        setState('home', rand(8, 16)); C.homeCall = false; outT = 0; return;
      }
      C.vx *= 0.4; plantFloor(true); // a little slide on, eased off by the creep
      if (J.kind === 'leave') { setState('creep'); pickTarget(); }
      else if (C.state !== 'happy') setState('pause', rand(0.6, 1.2));
    }
  }

  /* ---------- sugar ---------- */
  function nearestSugar() {
    let best = null, bd = Infinity;
    for (const s of W.sugars) {
      if (s.eaten) continue;
      const sx = laneX(s.pos.x, C.z || LANE * S);
      if (sx < minX() - 0.3 * S || sx > maxX() + 0.3 * S) continue;
      const d = Math.abs(sx - C.root.x) + 0.5 * Math.max(0, s.pos.y - W.floorY);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  const sugarHeight = (s) => (s.pos.y / persp(C.z) - groundY(C.z)) / S; // above the taskbar, body units

  /* ---------- wander ---------- */
  function lowOthers() { return (W.others ?? []).filter((o) => o.id !== 'starfish' && o.pos.y < W.floorY + 1.5 * S).map((o) => laneX(o.pos.x, C.z)); }
  function pickTarget() {
    const x0 = minX(), x1 = maxX(), low = lowOthers();
    for (let i = 0; i < 8; i++) {
      const span = Math.random() < 0.25 ? rand(1.5, 3.5) : rand(0.4, 1.3);
      let x = C.root.x + span * S * (Math.random() < 0.5 ? -1 : 1);
      if (x < x0 || x > x1) x = C.root.x - (x - C.root.x);
      x = clamp(x, x0, x1);
      if (low.every((ox) => Math.abs(ox - x) > 0.8 * S) || i === 7) { target = x; return; }
    }
  }
  /** direction (±1) with room for n cartwheels (the way it faces first), or 0 */
  function roomFor(n, prefer = 0) {
    const need = n * ROLL_STEP * S + 0.3 * S;
    const dirs = prefer ? [prefer, -prefer] : (Math.random() < 0.5 ? [1, -1] : [-1, 1]);
    for (const d of dirs) {
      const end = C.root.x + d * need;
      if (end < minX() || end > maxX()) continue;
      if (lowOthers().some((ox) => (ox - C.root.x) * d > 0 && (ox - C.root.x) * d < need + 0.5 * S)) continue;
      return d;
    }
    return 0;
  }

  /* ---------- tip stepping (floor or wall) ---------- */
  // rest spot of a contact tip: on the contact line, offset from the centre along the travel axis
  function restOf(k, out) {
    if (surf.kind === 'floor') return out.set(C.root.x + (k === 2 ? -1 : 1) * (C.state === 'wave' ? 0.15 : FOOT_X) * S, tipY(), C.root.z);
    const up = k === surf.arms[1] ? 1 : -1; // upper or lower grip
    return out.set(surf.wallX, C.root.y + up * 0.19 * S, C.root.z);
  }
  function plantFloor(now) {
    surf = { kind: 'floor', arms: LOWER };
    for (const k of LOWER) {
      feet[k] = feet[k] ?? newFoot();
      if (now) { restOf(k, feet[k].p); feet[k].t = -1; }
    }
  }
  function stepGait(dt, speed) {
    const along = surf.kind === 'floor' ? 'x' : 'y';
    const sp = Math.abs(speed) / S;
    const thr = (sp > 0.03 ? 0.05 + sp * 0.12 : 0.02) * S;
    const lead = clamp(speed * 0.32, -0.08 * S, 0.08 * S);
    let swinging = 0;
    for (const k of surf.arms) {
      const f = feet[k];
      if (f.t < 0) continue;
      f.t += dt; swinging++;
      if (f.t >= f.dur) { f.t = -1; restOf(k, f.p)[along] += lead; events.push({ type: 'footfall', arm: k }); swinging--; }
    }
    if (!swinging) {
      let best = -1, bd = thr;
      for (const k of surf.arms) {
        const d = restOf(k, tmp)[along] + lead - feet[k].p[along];
        const dd = Math.abs(d) + (k === lastStep ? -0.012 * S : 0);
        if (dd > bd) { bd = dd; best = k; }
      }
      if (best >= 0) {
        const f = feet[best]; f.t = 0; f.from.copy(f.p); lastStep = best;
        f.dur = (sp > 0.03 ? clamp(0.5 - sp * 0.35, 0.26, 0.48) : 0.34) / Math.sqrt(W.energy);
        f.h = (0.05 + 0.04 * Math.min(1, sp * 2)) * S;
      }
    }
    // where each contact tip is now (world)
    for (const k of surf.arms) {
      const f = feet[k];
      if (f.t < 0) { f.now = f.p; continue; }
      const u = clamp(f.t / f.dur, 0, 1), e = u * u * (3 - 2 * u);
      const to = restOf(k, tmp); to[along] += lead;
      const p = (f.now && f.now !== f.p ? f.now : new THREE.Vector3()).copy(f.from).lerp(to, e);
      const lift = f.h * Math.sin(Math.PI * Math.pow(u, 0.85));
      if (surf.kind === 'floor') p.y += lift; else p.x -= surf.side * lift;
      f.now = p;
    }
    return swinging;
  }

  /* ---------- cartwheel ---------- */
  function startCartwheel(dir, n) {
    setState('cartwheel'); CW.phase = 'crouch'; CW.t = 0; CW.dir = dir; CW.total = TAU * n; CW.theta = 0; CW.prev = 0;
    CW.T = 0.95 * n * Math.sqrt(1.2 / (0.7 + 0.5 * W.energy)) * (travel ? 0.8 : 1); // leaving: brisker
    rollCool = rand(6, 12);
    events.push({ type: 'crouch', kind: 'cartwheel' });
  }
  function lowestTip(theta) {
    // the arm tip that is lowest for a body roll of theta (straight arms)
    let best = 0, by = Infinity;
    for (let k = 0; k < 5; k++) { const y = Math.sin(ARM_ANG[k] + theta); if (y < by) { by = y; best = k; } }
    return best;
  }
  function stepCartwheel(dt) {
    CW.t += dt;
    if (CW.phase === 'crouch') {
      if (CW.t > (travel ? 0.18 : 0.3)) {
        CW.phase = 'roll'; CW.t = 0; kick(1.2);
        CW.contact = CW.dir > 0 ? 3 : 2; // the leading foot is the first pivot
        toWorld(tipPoint(C.pose.arms, CW.contact, tmp), tmp2); // exactly where that tip is now
        CW.pivot.set(tmp2.x, tmp2.y, C.root.z);
        events.push({ type: 'jump', kind: 'cartwheel' });
      }
      return;
    }
    if (CW.phase === 'roll') {
      // eased angle: a quick start, a steady roll, a soft finish exactly on a full turn
      const u = clamp(CW.t / CW.T, 0, 1);
      const e = u < 0.5 ? 0.5 * Math.pow(2 * u, 1.6) : 1 - 0.5 * Math.pow(2 - 2 * u, 1.6);
      CW.theta = -CW.dir * CW.total * e; // rolling right is clockwise
      const dth = CW.theta - CW.prev; CW.prev = CW.theta;
      B.roll = CW.theta; B.rollV = 0;
      // the tip ball on the taskbar rolls without slipping; the body turns about it
      CW.pivot.x += -TIP_R * S * dth;
      CW.pivot.y += (tipY() - CW.pivot.y) * (1 - Math.exp(-dt * 14)); // and settles onto the taskbar
      const k = lowestTip(CW.theta);
      if (k !== CW.contact) {
        // the next tip has reached the taskbar: it takes over as the pivot
        toWorld(tipPoint(C.pose.arms, k, tmp), tmp2);
        CW.contact = k; CW.pivot.set(tmp2.x, tmp2.y, C.root.z); // exactly where the tip is (no jump)
        events.push({ type: 'tipTouch', arm: k });
      }
      toWorld(tipPoint(C.pose.arms, CW.contact, tmp), tmp2);
      C.root.x += CW.pivot.x - tmp2.x; C.root.y += CW.pivot.y - tmp2.y;
      C.vx = -TIP_R * S * dth / Math.max(dt, 1e-3) + (CW.dir * 1.6 * S);
      if (u >= 1) {
        CW.phase = 'settle'; CW.t = 0; B.roll = 0; CW.theta = 0;
        B.h = (C.root.y - groundY(C.z)) / S; // the standing height picks up from where the roll left it
        C.vx = CW.dir * 0.15 * S;
        kick(-1.1); B.hV -= 0.8;
        plantFloor(false);
        for (const kk of LOWER) { toWorld(tipPoint(C.pose.arms, kk, tmp), feet[kk].p); feet[kk].p.y = tipY(); feet[kk].t = -1; }
        events.push({ type: 'cartwheelEnd' }, { type: 'land', strength: 0.8, kind: 'cartwheel' });
      }
      return;
    }
    if (CW.phase === 'settle' && CW.t > (travel ? 0.15 : 0.35)) {
      if (C.state === 'cartwheel') {
        if (sugar && !sugar.eaten) { setState('chase'); chaseRolled = false; } // still far: it may roll on
        else if (C.homeCall) setState('return');
        else setState('pause', rand(1.2, 2));
      }
    }
  }

  /* ---------- step ---------- */
  function step(dt, world) {
    W = world; S = world.size; clock += dt;
    dt = Math.min(dt, 0.05);
    const E = world.energy;
    C.t += dt; C.happyT += dt; rollCool -= dt; climbCool -= dt; waveCool -= dt;
    C.sleep = world.sleep ?? 0;
    if (C.root.lengthSq() === 0) C.root.copy(W.seat);
    if (goQueued) { goQueued = false; if (travel) startJump('leave'); else go(); }
    if (entry) {
      // cartwheel in along the lane from just off screen on that side
      const z = LANE * S, d = entry;
      J.on = false; C.z = z; C.zV = 0;
      C.root.set(laneX(d * (W.hw + 1.4 * S), z), groundY(z) + STAND * S, z); C.vx = 0;
      B.roll = 0; B.rollV = 0;
      loose = true; entry = 0; C.homeCall = true;
      plantFloor(true); setState('return');
      startCartwheel(-d, 1);
    }
    if (loose && !travel && Math.abs(screenX(C.root.x, C.z)) < W.hw - 1.0 * S) loose = false; // back inside the screen

    // sugar awareness
    const s0 = nearestSugar();
    if (C.held && (C.held.eaten || C.state !== 'eat')) { if (!C.held.eaten) events.push({ type: 'release', sugar: C.held }); C.held = null; }
    if (!C.homeCall && s0 && !C.held) {
      if (C.state === 'home' && !J.on) { sugar = s0; startJump('leave'); }
      else if (onGround() && !busy() && !['chase', 'wait'].includes(C.state)) { sugar = s0; chaseRolled = false; setState('chase'); }
      else if (C.state === 'climb' && ['up', 'cling'].includes(CL.phase)) { CL.phase = 'down'; CL.t = 0; }
    }
    if (['chase', 'wait'].includes(C.state)) {
      if (!sugar || sugar.eaten || !W.sugars.includes(sugar)) sugar = s0; // (the table may hand its star to someone else)
      if (!sugar) setState('pause', rand(0.8, 1.6));
    }

    let desiredV = 0, vRate = 2.4;
    const vmax = 0.34 * S * (0.6 + 0.4 * E);
    C.look = null; C.lookW = 0; C.lookUp = 0;
    let hT = STAND, rollT = 0, yawT = 0, pitchT = 0, sqT = 1;
    const A = soft; // soft arm targets are written into T below
    const T = [0, 1, 2, 3, 4].map(() => ({ curl: 0, bend: 0, stretch: 1 }));
    for (let k = 0; k < 5; k++) ikOn[k] = false;
    let gait = false, swinging = 0;
    const sway = (k, a = 1) => 0.07 * a * Math.sin(clock * 1.3 + k * 1.9) * (1 - 0.6 * C.sleep);

    if (J.on) {
      stepJump(dt);
      if (J.phase === 'crouch') {
        sqT = 0.86; for (let k = 0; k < 5; k++) { T[k].curl = 0.25; T[k].stretch = 0.94; }
      } else {
        // star-jump: arms flung wide, a wiggle at the tips
        const u = clamp(J.t / J.dur, 0, 1);
        sqT = 1.05;
        for (let k = 0; k < 5; k++) { T[k].stretch = 1.08; T[k].curl = -0.15 + 0.12 * Math.sin(clock * 14 + k); T[k].bend = 0.1 * Math.sin(clock * 11 + k * 2); }
        rollT = 0.25 * Math.sin(u * Math.PI) * (J.dir ?? 1) * -1;
        if (J.kind === 'enter' && u > 0.6) { T[2].bend = 0.45; T[3].bend = -0.45; T[1].curl = T[4].curl = 0.7; }
      }
    } else if (C.state === 'home') {
      // in the jar's mouth: lower arms inside, side arms resting on the rim
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 8, 0.5, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 8, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      C.root.copy(W.seat).add(homeOff); C.z = 0; C.vx = 0;
      const sl = C.sleep;
      T[0].bend = sway(0, 1.4); T[0].curl = 0.08 + 0.65 * sl; T[0].stretch = 1 - 0.06 * sl;
      for (const [k, s] of [[1, 1], [4, -1]]) { T[k].bend = s * (0.62 + 0.12 * sl) + sway(k, 0.5); T[k].curl = 0.3 + 0.6 * sl; T[k].stretch = 0.98 - 0.05 * sl; }
      T[2].bend = 0.5; T[3].bend = -0.5; T[2].curl = T[3].curl = -0.35;
      if (C.happyT < 1.2) { const w = Math.sin(C.happyT * 18) * (1 - C.happyT / 1.2); T[1].bend -= 0.5 * w; T[4].bend += 0.5 * w; T[1].curl -= 0.5; T[4].curl -= 0.5; }
      sqT = 1 + 0.018 * Math.sin(clock * TAU / (3.6 + 1.8 * sl));
      pitchT = 0.05 * sl; rollT = 0.03 * Math.sin(clock * 0.55) * (1 - sl);
      if (W.auto && C.t > C.stateDur && C.sleep < 0.5) startJump('leave');
      else if (W.auto && C.t > C.stateDur + 40) startJump('leave');
    } else if (C.state === 'cartwheel') {
      stepCartwheel(dt);
      if (CW.phase === 'crouch') { sqT = 0.88; for (let k = 0; k < 5; k++) T[k].curl = 0.2; gait = true; }
      else if (CW.phase === 'roll') {
        sqT = 1.02;
        for (let k = 0; k < 5; k++) { T[k].stretch = 1.04; T[k].curl = -0.05; }
        C.excite = 1;
      } else { gait = true; }
    } else {
      /* ---------- on the taskbar (or the screen edge) ---------- */
      outT += dt;
      const ptr = W.pointer;
      const ptrNear = ptr?.active && Math.hypot(ptr.pos.x - screenX(C.root.x, C.z), ptr.pos.y - (W.floorY + 0.4 * S)) < 1.7 * S;
      if (ptrNear && waveCool <= 0 && ['creep', 'pause'].includes(C.state) && !C.homeCall) {
        C.waveSide = Math.sign(ptr.pos.x - screenX(C.root.x, C.z)) || 1;
        waveT = rand(2.2, 3.2); setState('wave', waveT); waveCool = waveT + rand(6, 10);
        events.push({ type: 'wave' });
      }
      if (C.homeCall && !['return', 'eat', 'climb'].includes(C.state)) setState('return');
      if (!surf) plantFloor(true);
      gait = true;

      switch (C.state) {
        case 'creep': {
          const dx = target - C.root.x;
          desiredV = clamp(dx * 1.6, -vmax, vmax);
          for (const ox of lowOthers()) {
            const o = ox - C.root.x;
            if (Math.sign(o) === Math.sign(dx) && Math.abs(o) < 0.8 * S && Math.abs(o) < Math.abs(dx)) desiredV *= smooth(0.45 * S, 0.8 * S, Math.abs(o));
          }
          if (Math.abs(dx) < 0.04 * S && Math.abs(C.vx) < 0.06 * S) setState('pause', rand(1.4, 3.4) / Math.sqrt(E));
          if (Math.abs(desiredV) < 0.02 * S && C.t > 2) setState('pause', rand(1.2, 2.5));
          if (W.auto && outT > outDur) setState('return');
          break;
        }
        case 'pause': {
          vRate = 4;
          if (C.t > C.stateDur) {
            const r = Math.random();
            const dEdge = Math.min(C.root.x - minX(), maxX() - C.root.x);
            if (W.auto && outT > outDur) setState('return');
            else if (r < 0.22 * E && rollCool <= 0 && roomFor(1)) startCartwheel(roomFor(1), Math.random() < 0.3 && roomFor(2) ? 2 : 1);
            else if (r > 0.82 && climbCool <= 0 && dEdge < 3 * S) { setState('climb'); CL.phase = 'toWall'; CL.t = 0; CL.side = C.root.x - minX() < maxX() - C.root.x ? -1 : 1; }
            else { setState('creep'); pickTarget(); }
          }
          break;
        }
        case 'wave': {
          vRate = 4; hT = TIPTOE;
          if (ptr?.active) { C.look = ptr.pos; C.lookW = 1; C.waveSide = Math.sign(ptr.pos.x - screenX(C.root.x, C.z)) || C.waveSide; }
          if (C.t > C.stateDur) setState('pause', rand(0.6, 1.4));
          break;
        }
        case 'happy': {
          vRate = 6;
          if (pending === 'hop' && C.happyT > 0.35) { pending = null; startJump('hop'); }
          if (C.t > C.stateDur && !J.on) setState('pause', rand(0.8, 1.6));
          break;
        }
        case 'chase': case 'wait': {
          if (!sugar) break;
          const sx = clamp(laneX(sugar.pos.x, C.z), minX(), maxX()), dx = sx - C.root.x;
          const h = sugarHeight(sugar);
          C.look = sugar.pos; C.lookW = 1;
          // far away: race there with a cartwheel (once per chase)
          if (C.state === 'chase' && !chaseRolled && Math.abs(dx) > ROLL_STEP * S * 0.95 && C.t > 0.2) {
            const dir = Math.sign(dx), n = Math.abs(dx) > ROLL_STEP * S * 2.1 ? 2 : 1;
            if (roomFor(n, dir) === dir) { chaseRolled = true; startCartwheel(dir, n); break; }
          }
          // a star waiting on the taskbar is worth hurrying for
          const vfast = (sugar.landed ? 0.8 : 0.6) * S * (0.75 + 0.25 * E);
          desiredV = clamp(dx * 2.2, -vfast, vfast); vRate = 3.5;
          if (C.state === 'chase') {
            if (Math.abs(dx) < 0.1 * S) {
              if (h <= REACH) { setState('eat'); eatPhase = 'reach'; eatT = 0; }
              else setState('wait');
            }
          } else {
            C.lookUp = 1; hT = TIPTOE;
            if (Math.abs(dx) > 0.45 * S) setState('chase');
            else if (h <= REACH && Math.abs(dx) < 0.14 * S) { setState('eat'); eatPhase = 'reach'; eatT = 0; }
          }
          break;
        }
        case 'eat': {
          vRate = 6; eatT += dt;
          if (eatPhase === 'reach') {
            hT = TIPTOE;
            if (sugar && !sugar.eaten) {
              const sx = laneX(sugar.pos.x, C.z), dx = sx - C.root.x;
              desiredV = clamp(dx * 3, -0.4 * S, 0.4 * S);
              C.look = sugar.pos; C.lookW = 1;
              // both side arms reach for the star
              const sb = toBody(tmp.set(sx, sugar.pos.y / persp(C.z), C.z), tmp2);
              const reachK = smooth(0, 0.5, eatT);
              for (const [k, s] of [[1, -1], [4, 1]]) {
                solveArm(ik[k], k, sb.x + s * 0.1, sb.y + 0.02, { bend: 1.6, sMin: 0.8, sMax: 1.35 });
                ik[k].curl = 0.25; ikOn[k] = true; ikW[k] = Math.min(ikW[k], reachK);
              }
              const tipL = tipPoint(C.pose.arms, 1, tmp), tipR = tipPoint(C.pose.arms, 4, new THREE.Vector3());
              const dTip = Math.max(Math.hypot(tipL.x - sb.x, tipL.y - sb.y), Math.hypot(tipR.x - sb.x, tipR.y - sb.y));
              // both tips on it, or (after a good reach) the star is between the arms and low enough
              const close = dTip < 0.2 || (eatT > 1.0 && dTip < 0.45 && Math.abs(sb.x) < 0.4);
              if (eatT > 0.45 && close && sb.y < REACH && W.hold && !W.hold(sugar)) { sugar = null; setState('pause', rand(0.6, 1.2)); }
              else if (eatT > 0.45 && close && sb.y < REACH) {
                // picked up (fx.hold): the star itself is hugged to the chest, nobody else chases it
                C.held = sugar; C.heldScale = 1;
                C.heldPos.set(sb.x, sb.y, 0.1);
                events.push({ type: 'grab', sugar }); eatPhase = 'hug'; eatT = 0;
              } else if (eatT > 1.6) setState(sugarHeight(sugar) > REACH ? 'wait' : 'chase');
            } else setState('pause', rand(0.6, 1.2));
          } else if (eatPhase === 'hug') {
            hT = STAND - 0.02;
            if (eatT > 0.55) { eatPhase = 'munch'; eatT = 0; }
          } else if (eatPhase === 'munch') {
            hT = STAND - 0.02;
            C.munch = Math.max(0, Math.sin(eatT * TAU * 2.6)) * (1 - smooth(1.4, 1.7, eatT));
            C.heldScale = Math.max(0.25, 1 - Math.floor(eatT * 2.6 + 0.25) * 0.2);
            if (eatT > 1.75) {
              events.push({ type: 'eat', sugar: C.held });
              sugar = null; C.munch = 0; happy(); setState('happy', 1.3); pending = null;
            }
          }
          if (eatPhase !== 'reach') {
            // hugging: side arms wrap round the star in front of the chest, the top arm nods
            const m = C.munch;
            for (const [k, s] of [[1, 1], [4, -1]]) { T[k].curl = 1.55 + 0.1 * m; T[k].bend = s * (0.85 + 0.08 * m); T[k].stretch = 0.92; }
            T[0].curl = 0.3 + 0.25 * m; sqT = 1 - 0.05 * m;
            C.heldPos.lerp(tmp.set(0, -0.15, 0.2), 1 - Math.exp(-dt * 10));
          }
          break;
        }
        case 'climb': gait = stepClimb(dt, T); break;
        case 'return': {
          if (travel) {
            // off on a visit: creep toward the edge, cartwheeling away whenever it can
            // off on a visit: chained cartwheels toward the edge, a brisk creep in between
            desiredV = travel * vmax * 2.4;
            if (C.t > 0.15 && !J.on) startCartwheel(travel, 2);
            break;
          }
          const tx = laneX(W.seat.x, C.z), dx = tx - C.root.x;
          desiredV = clamp(dx * 1.8, -vmax * 1.2, vmax * 1.2);
          if (Math.abs(dx) < 0.9 * S && Math.abs(dx) > 0.3 * S && Math.abs(C.vx) < 0.5 * S) { startJump('enter'); break; }
          if (Math.abs(dx) <= 0.3 * S) startJump('enter');
          break;
        }
      }
      if (C.state !== 'climb') {
        C.zV = springV(C.z, C.zV, LANE * S, 4, 1, dt); C.z += C.zV * dt;
        const a = clamp((desiredV - C.vx) * vRate, -1.6 * S, 1.6 * S);
        C.vx += a * dt;
        C.root.x += C.vx * dt;
        if (!loose && C.root.x < minX()) { C.root.x = minX(); C.vx = Math.max(0, C.vx); }
        if (!loose && C.root.x > maxX()) { C.root.x = maxX(); C.vx = Math.min(0, C.vx); }
        C.root.z = C.z;
      }
    }

    /* ---------- standing gait and arm targets ---------- */
    const P = C.pose;
    const sp = C.vx / S;
    if (gait && surf && !J.on && C.state !== 'home' && !(C.state === 'cartwheel' && CW.phase === 'roll')) {
      if (surf.kind === 'floor') {
        swinging = stepGait(dt, C.vx);
        // the body glides at its height above the tips; dips a little as a tip plants
        if (C.state !== 'cartwheel') C.root.y = groundY(C.z) + B.h * S;
        for (const k of LOWER) ikOn[k] = true;
        // a soft waddle toward the planted tip, a lean into the creep
        const sw = feet[2].t >= 0 ? 1 : feet[3].t >= 0 ? -1 : 0;
        rollT += -0.06 * sw * Math.min(1, Math.abs(sp) * 4 + 0.3) * (C.state === 'creep' || C.state === 'chase' || C.state === 'return' ? 1 : 0.4);
        yawT += clamp(sp * 0.7, -0.28, 0.28);
        pitchT += -0.04;
        // free arms: swing with the steps, a lazy wave of the tips
        const ph = clock * TAU * (0.35 + Math.abs(sp) * 1.4);
        T[0].bend += -clamp(sp, -0.5, 0.5) * 0.4 + sway(0);
        T[0].curl += 0.06 + 0.06 * Math.sin(ph * 0.5);
        T[1].bend += -0.1 + 0.12 * Math.sin(ph) + sway(1); T[1].curl += 0.12 + 0.1 * Math.sin(ph + 1.2);
        T[4].bend += 0.1 + 0.12 * Math.sin(ph + Math.PI) + sway(4); T[4].curl += 0.12 + 0.1 * Math.sin(ph + 2.4);
        if (C.state === 'wave') {
          const ws = C.waveSide, k = ws > 0 ? 4 : 1, other = ws > 0 ? 1 : 4;
          const up = smooth(0, 0.35, C.t) * (1 - smooth(waveT - 0.4, waveT, C.t));
          const w = Math.sin(C.t * TAU * 1.9);
          T[k].bend = ws * (0.95 + 0.4 * w) * up + T[k].bend * (1 - up);
          T[k].curl = (0.25 + 0.2 * Math.sin(C.t * TAU * 1.9 + 1.1)) * up;
          T[k].stretch = 1 + 0.08 * up;
          T[other].bend += -ws * -0.15 * up;
          T[0].bend += -ws * 0.25 * up;
          rollT += -ws * 0.07 * up;
        }
        if (C.state === 'wait') { // arms up, wriggling at the sky
          for (const [k, s] of [[1, -1], [4, 1]]) { T[k].bend = s * (0.7 + 0.25 * Math.sin(clock * 8 + k)); T[k].curl = 0.2; }
          T[0].bend = 0.15 * Math.sin(clock * 5);
        }
        if (C.state === 'happy' || C.happyT < 1.2) { // a happy shimmy
          const env = smooth(0, 0.1, C.happyT) * (1 - smooth(0.9, 1.2, C.happyT));
          const w = Math.sin(C.happyT * 20);
          T[1].bend -= 0.45 * w * env; T[4].bend += 0.45 * w * env; T[0].bend += 0.25 * w * env;
          T[1].curl -= 0.2 * env; T[4].curl -= 0.2 * env;
          rollT += 0.06 * w * env;
        }
        if (C.state === 'pause' && C.t > 0.5 && C.t < 2.2 && C.stateDur > 2) { // a slow, contented stretch
          const k = Math.sin(Math.PI * smooth(0.5, 2.2, C.t));
          T[0].stretch += 0.08 * k; T[1].stretch += 0.06 * k; T[4].stretch += 0.06 * k; T[1].bend -= 0.15 * k; T[4].bend += 0.15 * k;
        }
      }
      // IK for the contact tips
      for (const k of surf.arms) {
        const f = feet[k]; if (!f?.now) continue;
        const b = toBody(f.now, tmp);
        solveArm(ik[k], k, b.x, b.y);
        ik[k].curl = f.t >= 0 ? 0.25 * Math.sin(Math.PI * clamp(f.t / f.dur, 0, 1)) : 0.02;
        ikOn[k] = true;
      }
    }

    /* ---------- body springs ---------- */
    for (const e of events) if (e.type === 'footfall') B.hV -= (0.06 + 0.2 * Math.min(1, Math.abs(sp) * 2));
    if (C.state === 'cartwheel' && CW.phase !== 'roll') hT = CW.phase === 'crouch' ? STAND - 0.06 : STAND;
    B.hV = springV(B.h, B.hV, hT + (swinging ? 0.012 : 0), 9, 0.55, dt); B.h += B.hV * dt;
    if (!(C.state === 'cartwheel' && CW.phase === 'roll')) {
      if (C.state === 'climb') rollT += CL.roll ?? 0;
      B.rollV = springV(B.roll, B.rollV, rollT, 8, 0.7, dt); B.roll += B.rollV * dt;
    }
    if (J.on && J.phase === 'air') yawT = 0;
    if (C.lookUp) pitchT -= 0.1;
    B.yawV = springV(B.yaw, B.yawV, yawT, 5, 0.85, dt); B.yaw += B.yawV * dt;
    B.pitchV = springV(B.pitch, B.pitchV, pitchT, 6, 0.8, dt); B.pitch += B.pitchV * dt;
    if (C.state === 'eat' && eatPhase === 'munch') sqT += 0.03 * C.munch;
    B.sqV += (-(B.sq - sqT) * 150 - B.sqV * 8.5) * dt; B.sq += B.sqV * dt;
    if (B.sq < 0.78 || B.sq > 1.22) { B.sq = clamp(B.sq, 0.78, 1.22); B.sqV *= 0.5; }
    P.roll = B.roll; P.pitch = B.pitch; P.yaw = B.yaw; P.squash = B.sq;

    /* ---------- arms: soft targets on springs, blended with IK ---------- */
    for (let k = 0; k < 5; k++) {
      const a = A[k], v = softV[k], t = T[k];
      for (const key of ['curl', 'bend', 'stretch']) {
        v[key] = springV(a[key], v[key], t[key], key === 'stretch' ? 12 : 10, 0.75, dt);
        a[key] += v[key] * dt;
      }
      ikW[k] = clamp(ikW[k] + (ikOn[k] ? 1 : -1) * dt * (ikOn[k] ? 7 : 4), 0, 1);
      const w = ikW[k] * ikW[k] * (3 - 2 * ikW[k]);
      const o = P.arms[k];
      o.curl = lerp(a.curl, ik[k].curl, w); o.bend = lerp(a.bend, ik[k].bend, w); o.stretch = lerp(a.stretch, ik[k].stretch, w);
      if (!ikOn[k] && ikW[k] < 1e-3) { ik[k].curl = o.curl; ik[k].bend = o.bend; ik[k].stretch = o.stretch; }
    }
    // tube-foot ripple: travels along the arms while it creeps, a slow breath otherwise
    const moving = Math.min(1, Math.abs(sp) * 5);
    P.ripple.amp = lerp(0.025, 0.07, moving) * (C.state === 'cartwheel' ? 0.3 : 1) * (1 - 0.5 * C.sleep);
    P.ripple.phase += dt * (2 + 9 * moving);

    // shadow: under the star on the taskbar; fades when it is up in the air or on the wall
    const gy = groundY(C.z);
    const air = C.state === 'home' ? 9 : Math.max(0, (C.root.y - gy) / S - STAND);
    P.shadow.x = C.root.x; P.shadow.y = gy - 0.008 * S; P.shadow.z = C.root.z;
    P.shadow.opacity = (C.state === 'home' || (J.on && J.kind === 'enter' && J.t / J.dur > 0.8) ? 0 : 1) * Math.max(0, 1 - air * 1.2);
    P.shadow.scale = 1 + air * 0.6;

    // mouth and mood for the face
    C.mouth = C.state === 'eat' ? (eatPhase === 'munch' ? 'munch' : 'o') : C.state === 'wait' ? 'o' : (C.happyT < 1.4 || C.state === 'wave' || (C.state === 'cartwheel' && CW.phase === 'roll')) ? 'open' : 'smile';
    C.excite += ((['chase', 'wait', 'cartwheel'].includes(C.state) || C.happyT < 1 ? 1 : onGround() ? 0.3 : 0) - C.excite) * (1 - Math.exp(-dt * 2));

    const out = events; events = [];
    return out;
  }

  /* ---------- climbing the screen edge ---------- */
  function stepClimb(dt, T) {
    CL.t += dt;
    const side = CL.side;
    const wallX = side * (edge() - 0.03 * S) - side * TIP_R * S;
    const sideArms = side > 0 ? [3, 4] : [2, 1]; // [lower grip, upper grip]
    const cx = wallX - side * 0.24 * S;
    if (CL.phase === 'toWall') {
      // creep to the edge (handled like creep), then turn onto it
      const tx = side > 0 ? maxX() : minX();
      const dx = tx - C.root.x;
      const vmax = 0.32 * S;
      C.vx += clamp((clamp(dx * 1.6, -vmax, vmax) - C.vx) * 2.4, -1.6 * S, 1.6 * S) * dt;
      C.root.x += C.vx * dt; C.root.y = groundY(C.z) + B.h * S;
      if (Math.abs(dx) < 0.05 * S || C.t > 12) { CL.phase = 'mount'; CL.t = 0; CL.from = C.root.clone(); CL.top = groundY(C.z) + rand(0.85, 1.4) * S; }
      CL.roll = 0;
      return true;
    }
    if (CL.phase === 'mount' || CL.phase === 'dismount') {
      const u = smooth(0, 0.9, CL.t), mount = CL.phase === 'mount';
      const k = mount ? u : 1 - u;
      CL.roll = side * WALL_ROLL * k;
      C.vx = 0;
      if (mount) {
        C.root.x = lerp(CL.from.x, cx, u);
        C.root.y = groundY(C.z) + B.h * S + 0.05 * S * u;
      } else {
        C.root.x = lerp(cx, side > 0 ? maxX() : minX(), u);
        C.root.y = groundY(C.z) + B.h * S;
      }
      // both grips swing from the taskbar to the edge (or back) together
      for (let i = 0; i < 2; i++) {
        const a = sideArms[i];
        const floorP = tmp.set(C.root.x + (a === 2 ? -FOOT_X : a === 3 ? FOOT_X : side * 0.1) * S, groundY(C.z) + TIP_R * S, C.root.z);
        const wallP = tmp2.set(wallX, C.root.y + (i ? 0.19 : -0.19) * S, C.root.z);
        const p = floorP.clone().lerp(wallP, k);
        p.x -= side * 0.08 * S * Math.sin(Math.PI * u);
        const b = toBody(p, tmp);
        solveArm(ik[a], a, b.x, b.y); ik[a].curl = 0.05; ikOn[a] = true;
      }
      if (CL.t > 0.95) {
        if (mount) {
          CL.phase = 'up'; CL.t = 0;
          surf = { kind: 'wall', arms: sideArms, side, wallX };
          for (const a of sideArms) { feet[a] = feet[a] ?? newFoot(); restOf(a, feet[a].p); feet[a].t = -1; }
          events.push({ type: 'grip' });
        } else {
          CL.roll = 0; plantFloor(true); climbCool = rand(18, 30);
          setState(C.homeCall ? 'return' : 'pause', rand(1, 2));
        }
      }
      return false;
    }
    surf.wallX = wallX;
    C.root.x = cx;
    if (CL.phase === 'up') {
      // inch up the edge, one grip at a time
      const v = 0.2 * S * (0.7 + 0.3 * W.energy);
      C.vx = 0;
      C.root.y += v * dt * (feet[sideArms[0]].t >= 0 || feet[sideArms[1]].t >= 0 ? 0.6 : 1.2);
      stepGait(dt, v);
      if (C.root.y >= CL.top) { CL.phase = 'cling'; CL.t = 0; CL.hold = rand(1.8, 3.2); }
    } else if (CL.phase === 'cling') {
      stepGait(dt, 0);
      const ptr = W.pointer;
      if (ptr?.active) { C.look = ptr.pos; C.lookW = 0.8; }
      // the free side arm waves at you while it clings
      const free = side > 0 ? 1 : 4;
      const w = Math.sin(CL.t * TAU * 1.6) * smooth(0.3, 0.7, CL.t) * (1 - smooth(CL.hold - 0.5, CL.hold, CL.t));
      T[free].bend = -side * (0.35 + 0.35 * w); T[free].curl = 0.2;
      if (CL.t > CL.hold) { CL.phase = 'down'; CL.t = 0; }
    } else if (CL.phase === 'down') {
      // slide back down, grips gliding along the edge
      const floorC = groundY(C.z) + (STAND + 0.05) * S;
      const v = 0.45 * S * smooth(0, 0.4, CL.t);
      C.root.y = Math.max(floorC, C.root.y - v * dt);
      for (const a of sideArms) { restOf(a, feet[a].p); feet[a].t = -1; }
      stepGait(dt, 0);
      T[side > 0 ? 1 : 4].curl = -0.2; // arms up, "wheee"
      T[0].bend = -side * 0.2;
      C.mouth = 'open';
      if (C.root.y <= floorC + 1e-4) { CL.phase = 'dismount'; CL.t = 0; }
    }
    // arms not gripping hang loose
    for (let k = 0; k < 5; k++) if (!sideArms.includes(k) && T[k].curl === 0) T[k].curl = 0.1 + 0.05 * Math.sin(clock * 1.5 + k);
    return true;
  }

  return { leave, arrive,
    C, step, go, goHome, happy,
    placeAt(seat) { C.root.copy(seat); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); },
    get sugar() { return sugar; },
    get CW() { return CW; }, get CL() { return CL; }, get feet() { return feet; },
  };
}
