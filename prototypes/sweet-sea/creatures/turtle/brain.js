// brain.js: the melon-pan sea turtle's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: green sea turtles, which "fly" through the water):
// - Propulsion is the front-flipper stroke: both flippers lift and feather (recovery), then sweep down
//   and back together (the power stroke, which gives a surge and a little lift), then the turtle
//   glides a long while with the flippers held out and back. Cruising is a slow rhythm of one stroke
//   and a long glide; chasing sugar strings strokes together. The rear flippers are rudders: they
//   spread and angle with turns and climbs.
// - Water: momentum with light drag (a glide carries), a hint of negative buoyancy in the glide.
// - Facing: a slow, banked yaw between 3/4 views swimming right / left and facing you when it hovers,
//   is curious, shy or at home. Nose pitches with the climb; it often rises slowly as if to breathe.
// - Happy: a slow loop-de-loop (or a barrel roll when there is no room above).
// - Shy: a cursor rushing at it (or a burst of clicks) and it pulls its head and flippers in, drifts
//   back, then peeks out, watches, and comes out again.
// - Eating: it swims up to the sugar with its mouth opening and munches slowly, eyes happy.
// - Launch: a push down into the napkin, then a power stroke up. Landing: a spring from the current
//   velocity onto the napkin with a soft squash.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนเล่นในตะกร้าขนมปัง', launch: 'พุ่งออกจากตะกร้า', swim: 'ร่อนว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  return: 'กำลังว่ายกลับตะกร้า', land: 'ลงนอนในตะกร้า',
};

const HOME_FEATHER = -0.6;
const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
export const YAW_FRONT = -Math.PI / 2;
const YAW_SIDE = 0.72;
const yawFor = (face, side = YAW_SIDE) => (face > 0 ? YAW_FRONT + (Math.PI / 2 - side) : YAW_FRONT - (Math.PI / 2 - side));

// the front-flipper stroke as a function of u ∈ [0,1] (recovery then power) → [elev, sweep, feather]
const REC = 0.42;
function strokeCurve(u, out) {
  if (u < REC) {
    const k = ease(u / REC);
    out[0] = -0.3 + 0.88 * k;          // lift
    out[1] = -0.42 + 0.68 * k;         // reach forward
    out[2] = 0.75 * Math.sin(Math.PI * Math.min(1, u / REC * 1.15)) + 0.25 * k; // feathered, slicing up
  } else {
    const k = ease((u - REC) / (1 - REC));
    out[0] = 0.58 - 1.4 * k;           // sweep down…
    out[1] = 0.26 - 0.86 * k;          // …and back
    out[2] = (1 - smooth(0, 0.3, (u - REC) / (1 - REC))) * 1.0 * 0.6 - 0.12 * k; // flat for the push
  }
  return out;
}

/**
 * world: { size, energy, auto, seat(): Vector3, floorY, hw, hh, sugars, pointer, others }
 * J (read by index.js / face.js): pos, vel, state, yaw, pitch, bank, trickPitch, trickRoll, squash,
 *   bob, front, face, flap, sweep, feather, bend, rear, rearSteer, rearPitch, finTuck, headTuck,
 *   shy ('none'|'hide'|'peek'), munch (0..1 chew), mouthOpen, excite, curious, breathing (0..1)
 * events: state | crouch | basketBump{amount} | touchdown | happy | eat{sugar} | stroke{pos} |
 *   shy{from} | peek | breath | trick{kind}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    face: Math.random() < 0.5 ? 1 : -1, yaw: YAW_FRONT, yawV: 0, pitch: 0, pitchV: 0, bank: 0, bankV: 0,
    trickPitch: 0, trickRoll: 0, trick: null,
    squash: 1, squashV: 0, squashRest: 1, bob: 0, front: 1,
    flap: -0.4, sweep: 0.1, feather: 0, bend: 0, rear: 0.3, rearSteer: 0, rearPitch: 0, finTuck: 0,
    headTuck: 0, shy: 'none', munch: 0, mouthOpen: 0, excite: 0, curious: 0, breathing: 0,
    homeCall: false, target: new THREE.Vector3(),
  };
  let events = [];
  const tmp = new THREE.Vector3(), goalV = new THREE.Vector3(), seatV = new THREE.Vector3(), acc = new THREE.Vector3(), vd = new THREE.Vector3();
  let seatY = null, seatYV = 0;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  let clock = 0, lastHappy = -9, happyAge = 9, frontHold = 0, effort = 0.2, popped = false, fromSeat = true, landH = 0;
  let trickCool = 0, pendingTrick = 0, munchT = 9, shyT = 0, shyCool = 0, tuckV = 0, finTuckV = 0;
  const wig = { a: 0, v: 0 };
  // stroke machine
  const st = { on: false, u: 0, dur: 1.5, amp: 1, glide: 0, glideDur: 2 };
  const fl = { e: -0.4, ev: 0, s: 0.1, sv: 0, f: 0, fv: 0 };
  const cur = [0, 0, 0];
  const wander = { mode: 'drift', t: 0, next: rand(6, 10), breathIn: rand(14, 24), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)], nt: rand(0, 100) };
  const ptr = { prev: new THREE.Vector3(), vel: new THREE.Vector3(), was: false };

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };
  const free = () => J.state === 'swim' || J.state === 'chase' || J.state === 'return';
  function startStroke(amp = 1, dur = 1.5, at = 0) { st.on = true; st.u = at; st.amp = amp; st.dur = dur; }

  // visits: travel = ±1 while it swims off screen that way (the return swim, aimed past the edge);
  // loose = side walls off while it is outside the screen; entry = an arrival from that edge
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    loose = true;
    if (J.state === 'home' || J.state === 'land') { launch(); travel = dir || 1; }
    else { travel = dir || 1; J.homeCall = true; setState('return'); }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function launch() {
    if (travel && J.state === 'return') { travel = 0; loose = false; }
    J.homeCall = false;
    if (J.state === 'return') { setState('swim', rand(20, 34)); return; }
    if (J.state !== 'home' && J.state !== 'land') return;
    fromSeat = J.state === 'home'; popped = false;
    setState('launch');
    if (fromSeat) events.push({ type: 'crouch' });
  }
  function goHome() {
    if (J.state === 'home' || J.state === 'land') { kick(-0.8); return; }
    if (J.state === 'launch' && fromSeat && !popped) { J.squashRest = 1; setState('home', rand(8, 16)); return; }
    J.homeCall = true; setState('return');
  }
  function roomForLoop() {
    const r = 0.6 * W.size;
    return J.pos.y + 2 * r < W.hh - 0.7 * W.size && Math.abs(J.pos.x + J.face * 0.9 * W.size) < W.hw - 0.8 * W.size;
  }
  function startTrick() {
    if (J.trick || trickCool > 0 || !free() || J.shy !== 'none') return false;
    const kind = roomForLoop() && Math.random() < 0.7 ? 'loop' : 'roll';
    const S = W.size;
    J.trick = { kind, t: 0, dur: kind === 'loop' ? 3.0 : 2.0, face: J.face, start: J.pos.clone(), r: 0.6 * S, sp: Math.max(0.6 * S, J.vel.length()) };
    startStroke(1, 1.1, REC * 0.6);
    trickCool = 5;
    events.push({ type: 'trick', kind });
    return true;
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    happyAge = spam ? Math.min(happyAge, 0.25) : 0;
    wig.v += spam ? 1.0 : 2.4; wig.v = clamp(wig.v, -5, 5);
    kick(spam ? -0.4 : -1.1); J.excite = 1;
    if (!spam) startTrick();
    if (!J.trick) frontHold = Math.max(frontHold, 1.4);
    events.push({ type: 'happy' });
  }
  // shy: pull in, drift back from whatever came at it, then peek
  function shy(from) {
    if (J.trick) return;
    if (J.shy === 'hide') { shyT = Math.min(shyT, 0.3); return; }
    if (J.shy === 'none' && shyCool > 0) return;
    J.shy = 'hide'; shyT = 0; tuckV += 4; kick(0.6);
    frontHold = Math.max(frontHold, 4);
    if (from && free()) {
      tmp.copy(J.pos).sub(from); tmp.z = 0; if (tmp.lengthSq() < 1e-6) tmp.set(0, 1, 0);
      J.vel.addScaledVector(tmp.normalize(), 0.9 * W.size);
    }
    events.push({ type: 'shy', from: from?.clone?.() ?? null });
  }

  const n1 = (t) => 0.55 * Math.sin(t * 0.23 + wander.ph[0]) + 0.3 * Math.sin(t * 0.61 + wander.ph[1]) + 0.15 * Math.sin(t * 1.37 + wander.ph[2]);
  const n2 = (t) => 0.55 * Math.sin(t * 0.17 + wander.ph[3]) + 0.3 * Math.sin(t * 0.47 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.09 + wander.ph[1] * 0.7);
  function openArea(w, S) {
    const x0 = -w.hw + 1.5 * S, x1 = w.hw - 1.5 * S;
    const y0 = Math.max(w.floorY + 1.3 * S, -w.hh * 0.4), y1 = w.hh - 1.2 * S;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }
  function updateWander(dt, w, S, E) {
    const A = openArea(w, S);
    wander.t += dt; wander.breathIn -= dt;
    if (wander.mode === 'drift') {
      wander.nt += dt * 0.4 * E;
      J.target.set(A.cx + A.rx * clamp(1.3 * n1(wander.nt), -1, 1), A.cy + A.ry * clamp(1.2 * n2(wander.nt), -1, 1), 0);
      if (wander.breathIn <= 0) { wander.mode = 'rise'; wander.t = 0; }
      else if (wander.t > wander.next) {
        wander.t = 0;
        if (Math.random() < 0.35) { wander.mode = 'pause'; wander.next = rand(2.5, 4.5) / Math.sqrt(E); events.push({ type: 'curious' }); }
        else wander.next = rand(6, 11);
      }
    } else if (wander.mode === 'rise') {
      // up toward the "surface" for a breath, slowly, drifting forward
      J.target.set(clamp(J.pos.x + J.face * 1.2 * S, A.cx - A.rx, A.cx + A.rx), w.hh - 0.85 * S, 0);
      if (J.pos.y > w.hh - 1.15 * S || wander.t > 12) { wander.mode = 'breathe'; wander.t = 0; events.push({ type: 'breath' }); }
    } else if (wander.mode === 'breathe') {
      J.target.copy(J.pos);
      if (wander.t > 2.2) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(5, 9); wander.breathIn = rand(18, 30); }
    } else if (wander.mode === 'pause') {
      J.target.copy(J.pos);
      if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(6, 11); }
    }
    dockSafe(w, J.target); // never behind the dock
    return wander.mode;
  }
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  function physics(dt, w, S) {
    const spd = J.vel.length() / S;
    J.vel.multiplyScalar(Math.exp(-dt * (0.32 + 0.3 * spd)));
    const m = 1.0 * S;
    if (!loose) J.vel.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 3.0 * S * dt;
    J.vel.y -= smooth(m, 0, w.hh - J.pos.y) * 3.0 * S * dt;
    J.vel.y += smooth(0.8 * S, 0, J.pos.y - w.floorY - 0.35 * S) * 3.0 * S * dt;
    for (const o of w.others ?? []) {
      if (o.id === 'turtle') continue;
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length(), R = 1.7 * S;
      if (d < R && d > 1e-4) J.vel.addScaledVector(tmp, (R - d) / d * 1.4 * dt);
    }
    J.pos.addScaledVector(J.vel, dt);
    const limX = 0.75 * S, limY = 0.5 * S;
    if (!loose && J.pos.x < -w.hw + limX) { J.pos.x = -w.hw + limX; J.vel.x = Math.max(0, J.vel.x); }
    if (!loose && J.pos.x > w.hw - limX) { J.pos.x = w.hw - limX; J.vel.x = Math.min(0, J.vel.x); }
    if (J.pos.y > w.hh - limY) { J.pos.y = w.hh - limY; J.vel.y = Math.min(0, J.vel.y); }
    if (J.pos.y < w.floorY + 0.45 * S) { J.pos.y = w.floorY + 0.45 * S; J.vel.y = Math.max(0, J.vel.y); }
  }

  let W = { size: 1, hw: 8, hh: 5 };
  const popQ = new THREE.Vector3(); let popT = 0; // the launch push, spread over a tenth of a second
  function step(dt, world) {
    clock += dt; W = world;
    const S = world.size, E = world.energy;
    J.t += dt; happyAge += dt; frontHold -= dt; trickCool -= dt; shyCool -= dt; munchT += dt;
    seatV.copy(world.seat());
    if (seatY === null) seatY = seatV.y;
    seatYV = springV(seatY, seatYV, seatV.y, 14, 0.7, dt); seatY += seatYV * dt;

    /* ---------- the cursor: rushing at us = shy; hovering slowly nearby = curious ---------- */
    let ptrNear = 0, ptrSlow = 0;
    const P = world.pointer;
    if (P?.active) {
      if (ptr.was) ptr.vel.lerp(tmp.copy(P.pos).sub(ptr.prev).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 20));
      else ptr.vel.set(0, 0, 0);
      ptr.prev.copy(P.pos);
      const to = tmp.copy(J.pos).sub(P.pos); to.z = 0; const d = to.length();
      const approach = ptr.vel.dot(to.divideScalar(Math.max(d, 1e-3)));
      if (d < 2.4 * S && approach > 8 * S && ptr.vel.length() > 8.5 * S) shy(P.pos);
      ptrNear = 1 - smooth(1.6 * S, 4 * S, d);
      ptrSlow = 1 - smooth(1.5 * S, 4 * S, ptr.vel.length());
    } else ptr.vel.multiplyScalar(Math.exp(-dt * 8));
    ptr.was = !!P?.active;

    let frontGoal = 0, exciteGoal = 0, curiousGoal = 0, effortGoal = 0.15, pitchGoal = 0, sideAng = YAW_SIDE;
    let flipMode = 'swim'; // swim | home | tucked
    let wantStroke = false, strokeAmp = 1, strokeDur = 1.55, glideDur = 2.2;
    let rearSteerGoal = 0, rearPitchGoal = 0;

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      J.pos.set(entry * (world.hw + 1.4 * S), clamp(seatV.y + 2.3 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      J.vel.set(-entry * 0.7 * S, 0, 0);
      J.face = -entry;
      loose = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(J.pos.x) < world.hw - 1.0 * S) loose = false; // back inside the screen
    if (J.state === 'home') {
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 6, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 6, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.vel.copy(homeOffV);
      J.squashRest = 0.975;
      frontGoal = 1; effortGoal = 0.05; flipMode = 'home';
      if (world.auto && J.t > J.stateDur && J.shy === 'none') launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.7; frontGoal = 0.7;
      if (fromSeat && !popped) {
        const k = smooth(0, 0.4, J.t);
        J.squashRest = 1 - 0.1 * k; flipMode = 'home';
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.pos.y -= 0.04 * S * k; J.vel.set(0, 0, 0);
        // lift the flippers for the push
        if (!st.on) startStroke(1, 1.3, 0.1);
      }
      if (!popped && (!fromSeat || J.t > 0.42)) {
        popped = true; J.t = 0; J.squashRest = 1; kick(1.8);
        const dir = travel || Math.sign(-J.pos.x) || 1; // leaving: toward the way out
        J.face = dir;
        popQ.set(dir * 0.5 * S, 1.9 * S * Math.sqrt(E), 0); popT = 0.1; // the push comes in over a tenth of a second
        if (fromSeat) events.push({ type: 'basketBump', amount: 1.2 });
        events.push({ type: 'stroke', pos: J.pos.clone() });
        if (st.u < REC) st.u = REC;
      }
      if (popped) {
        if (popT > 0) { J.vel.addScaledVector(popQ, Math.min(dt, popT) / 0.1); popT -= dt; }
        effortGoal = 1; pitchGoal = 0.35;
        physics(dt, world, S);
        if (J.t > 1.1) { if (travel) { J.homeCall = true; setState('return'); } else setState('swim', rand(24, 40)); wander.mode = 'drift'; wander.t = 0; }
      }
    } else if (J.state === 'land') {
      const k = smooth(0, 1.8, J.t);
      const tx = seatV.x, ty = seatY + landH * (1 - k);
      J.vel.x = springV(J.pos.x, J.vel.x, tx, 3.4, 0.9, dt);
      J.vel.y = springV(J.pos.y, J.vel.y, ty, 3.4 + 1.4 * k, 0.85, dt);
      J.pos.addScaledVector(J.vel, dt);
      frontGoal = 1; effortGoal = 0.3 * (1 - k) + 0.05;
      pitchGoal = clamp(J.vel.y * 0.15 / S, -0.2, 0.2);
      wantStroke = k < 0.5; strokeAmp = 0.45; glideDur = 0.6;
      if ((k >= 1 && J.pos.distanceTo(tmp.set(tx, ty, 0)) < 0.05 * S) || J.t > 3.2) {
        J.homeCall = false;
        homeOff.copy(J.pos).sub(tmp.set(seatV.x, seatY, seatV.z)); homeOffV.copy(J.vel);
        const vy = Math.max(0, -J.vel.y / S);
        kick(-(0.9 + 1.0 * vy));
        events.push({ type: 'basketBump', amount: 0.7 + 0.5 * vy }, { type: 'touchdown' });
        setState('home', rand(10, 20));
      }
    } else {
      /* ---------- free swimming: swim / chase / return ---------- */
      let goal = null, cruise = 0.75 * S * Math.sqrt(E), arrive = 1.4 * S;
      const sugar = J.shy === 'none' ? nearestSugar(world.sugars) : null;
      if (sugar && !J.homeCall) { if (J.state !== 'chase') setState('chase'); goal = sugar.pos; }
      else if (J.state === 'chase') { setState('swim', rand(14, 24)); wander.mode = 'drift'; wander.t = 0; }
      let mode = 'drift';
      if (J.state === 'swim') {
        exciteGoal = 0.25;
        if (ptrNear > 0.3 && ptrSlow > 0.6 && J.shy === 'none') {
          goal = goalV.copy(P.pos); tmp.copy(J.pos).sub(P.pos); tmp.z = 0;
          goal.addScaledVector(tmp.lengthSq() > 1e-6 ? tmp.normalize() : tmp.set(1, 0, 0), 1.6 * S);
          goal.y = Math.max(goal.y, world.floorY + 1.0 * S);
          cruise *= 0.6; curiousGoal = 1; frontGoal = 0.7; arrive = 1.6 * S;
        } else {
          mode = updateWander(dt, world, S, E);
          goal = J.target;
          if (mode === 'pause' || mode === 'breathe') { goal = null; curiousGoal = mode === 'pause' ? 1 : 0; frontGoal = 1; }
          if (mode === 'rise') cruise *= 0.7;
        }
        if (world.auto && J.t > J.stateDur) setState('return');
      }
      if (J.state === 'return') {
        goal = goalV.copy(seatV); goal.y += 1.1 * S;
        if (travel) goal.set(travel * (world.hw + 4 * S), clamp(J.pos.y + 0.4 * S, world.floorY + 1.4 * S, world.hh - 1.3 * S), 0); // leaving: out past the edge
        cruise = 1.15 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 0.2;
        const d = J.pos.distanceTo(goal);
        if (d < 0.6 * S && J.vel.length() < 0.9 * S && J.shy === 'none' && !J.trick) { landH = Math.max(0.2 * S, J.pos.y - seatV.y); setState('land'); }
      }
      if (J.state === 'chase') { cruise = 1.8 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 1; arrive = 0.7 * S; }
      if (munchT < 1.8) cruise *= 0.35; // savouring
      if (J.shy !== 'none') { goal = null; cruise *= 0.3; }

      vd.set(0, 0, 0);
      let dist = 0;
      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); d.z = 0; dist = d.length();
        if (dist > 1e-5) d.multiplyScalar(1 / dist);
        const m = 1.5 * S;
        if (!loose) d.x += (smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x)) * 1.2;
        d.y -= smooth(m, 0, world.hh - J.pos.y) * 1.2;
        if (d.lengthSq() > 1e-6) d.normalize();
        vd.copy(d).multiplyScalar(cruise * smooth(0, arrive, dist));
        if (Math.abs(d.x) > 0.35 && dist > 0.6 * S && !J.trick) J.face = Math.sign(d.x);
        if (J.state === 'chase' && dist < 1.1 * S) J.mouthOpen += (1 - J.mouthOpen) * (1 - Math.exp(-dt * 4));
      } else {
        frontGoal = Math.max(frontGoal, 1);
        vd.set(0.08 * S * Math.sin(clock * 0.5), 0.06 * S * Math.sin(clock * 0.8 + 1), 0); // hover: a lazy drift
      }
      if (J.state !== 'chase') J.mouthOpen *= Math.exp(-dt * 3);

      // steering acceleration: weak while gliding (rear flippers), strong during the power stroke
      const pulse = st.on && st.u > REC ? Math.sin(Math.PI * (st.u - REC) / (1 - REC)) * st.amp : 0;
      acc.copy(vd).sub(J.vel);
      if (Math.sign(vd.x) !== J.face && Math.abs(vd.x) > 0.1 * S) acc.x *= 0.4; // no fast backing up
      const need = acc.length() / Math.max(cruise, 0.2 * S);
      acc.multiplyScalar(0.3 + 2.6 * pulse);
      const aMax = (J.state === 'chase' ? 2.6 : 1.5) * S;
      if (acc.length() > aMax) acc.setLength(aMax);
      J.vel.addScaledVector(acc, dt);
      // each power stroke also lifts a little; the glide sinks a hair
      J.vel.y += (0.32 * pulse - 0.05) * S * dt;

      if (!J.trick) {
        wantStroke = goal ? need > 0.25 || J.vel.length() < cruise * 0.7 : need > 0.6;
        const chase = J.state === 'chase';
        strokeAmp = goal ? (chase ? 1 : 0.8 + 0.2 * smooth(0.3, 1, need)) : 0.45;
        strokeDur = chase ? 1.05 : goal ? 1.6 / Math.sqrt(E) : 1.8;
        glideDur = chase ? 0.05 : goal ? rand(1.2, 2.4) * (1 - 0.6 * smooth(0.5, 1.5, need)) / Math.sqrt(E) : 2.5;
        if (J.shy === 'hide') wantStroke = false;
      }
      effortGoal = clamp(0.15 + 0.6 * need + 0.25 * J.vel.length() / S, 0.1, 1);
      physics(dt, world, S);
      pitchGoal = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.45 * S) * 0.95, -0.55, 0.6);
      rearPitchGoal = clamp(-J.vel.y / S * 0.25, -0.3, 0.3);

      if (J.state === 'chase')
        for (const s of world.sugars) if (!s.eaten && s.pos.distanceTo(J.pos.clone().add(tmp.set(J.face * 0.45 * S, 0, 0))) < 0.5 * S) {
          s.eaten = true; events.push({ type: 'eat', sugar: s });
          munchT = 0; J.mouthOpen = 0;
          happyAge = 0; J.excite = 1; kick(-0.6); events.push({ type: 'happy' });
          if (Math.random() < 0.3) pendingTrick = 2.1; // sometimes a happy loop after a treat
        }
    }

    /* ---------- tricks: loop-de-loop / barrel roll ---------- */
    if (pendingTrick > 0) { pendingTrick -= dt; if (pendingTrick <= 0 && free()) { trickCool = 0; startTrick(); } }
    if (J.trick) {
      const T = J.trick;
      T.t += dt;
      const k = T.t / T.dur;
      frontGoal = 0; sideAng = 0.38; exciteGoal = 1;
      if (T.kind === 'loop') {
        // a circle in the screen plane, a little forward drift so it ends ahead (a spiral)
        const a = TAU * ease(k);
        const cx = T.start.x + T.face * 0.5 * T.r * ease(k), cy = T.start.y + T.r;
        J.pos.set(cx + T.face * T.r * Math.sin(a), cy - T.r * Math.cos(a), 0);
        J.trickPitch = a;
        J.vel.set(T.face * T.sp, 0, 0);
        if (k > 0.25 && k < 0.3 && !st.on) startStroke(0.8, 1.2, 0);
      } else {
        const a = TAU * ease(k);
        J.trickRoll = -T.face * a;
        J.pos.x += T.face * T.sp * 0.9 * dt;
        J.pos.y += 0.25 * S * Math.cos(Math.PI * k) * dt;
        J.vel.set(T.face * T.sp * 0.9, 0, 0);
      }
      if (k >= 1) { J.trick = null; J.trickPitch = 0; J.trickRoll = 0; }
    }

    /* ---------- shy: hide, peek, come out ---------- */
    let tuckGoal = 0, finTuckGoal = 0;
    if (J.shy !== 'none') {
      shyT += dt;
      frontGoal = Math.max(frontGoal, 0.9);
      if (J.shy === 'hide') { tuckGoal = 1; finTuckGoal = 0.8; if (shyT > 1.8) { J.shy = 'peek'; shyT = 0; events.push({ type: 'peek' }); } }
      else { tuckGoal = shyT < 1.4 ? 0.5 : 0; finTuckGoal = 0.35; if (shyT > 1.9) { J.shy = 'none'; shyCool = 1.5; } }
    }
    if (J.state === 'home') { tuckGoal = Math.max(tuckGoal, 0.58 * (J.sleepy ?? 0)); finTuckGoal = Math.max(finTuckGoal, 0.7 * (J.sleepy ?? 0)); }
    if (J.state === 'launch' && !popped) tuckGoal = Math.max(tuckGoal, 0.15);
    tuckV = springV(J.headTuck, tuckV, tuckGoal, tuckGoal > J.headTuck ? 12 : 6, tuckGoal > J.headTuck ? 0.8 : 0.45, dt);
    J.headTuck = clamp(J.headTuck + tuckV * dt, -0.15, 1.05);
    finTuckV = springV(J.finTuck, finTuckV, finTuckGoal, 7, 0.8, dt); J.finTuck += finTuckV * dt;

    /* ---------- flippers ---------- */
    effort += (effortGoal - effort) * (1 - Math.exp(-dt * 3));
    if (J.state === 'launch' || J.trick) wantStroke = wantStroke || J.state === 'launch';
    if (!st.on) {
      st.glide += dt;
      if (wantStroke && st.glide > glideDur && J.shy !== 'hide' && flipMode !== 'home') startStroke(strokeAmp, strokeDur, 0);
    }
    if (flipMode === 'home' && !st.on) {
      // resting over the rim; a slow lazy stretch now and then
      const lazy = Math.pow(Math.max(0, Math.sin(clock * 0.45)), 8) * (1 - (J.sleepy ?? 0));
      // feathered so the flat of the paddle faces out over the rim (reads as a paddle, not a wedge)
      cur[0] = -0.5 + 0.4 * lazy; cur[1] = 0.3 - 0.15 * lazy; cur[2] = HOME_FEATHER + 0.1 * lazy;
    } else if (st.on) {
      st.u += dt / st.dur;
      if (st.u >= 1) { st.on = false; st.u = 0; st.glide = 0; strokeCurve(1, cur); }
      else {
        strokeCurve(st.u, cur);
        // a small stroke stays closer to the glide pose
        const g = [-0.3, -0.42, 0.05];
        for (let i = 0; i < 3; i++) cur[i] = g[i] + (cur[i] - g[i]) * st.amp;
        if (st.u > REC && st.u - dt / st.dur <= REC && free() && st.amp > 0.7) events.push({ type: 'stroke', pos: J.pos.clone() });
      }
    }
    if (!st.on && flipMode !== 'home') {
      // glide: flippers held out and back, easing in from the end of the stroke
      const gk = smooth(0, 1.2, st.glide);
      const tgt = [-0.25 + 0.04 * Math.sin(clock * 0.9), -0.4, 0.06];
      cur[0] = -0.82 + (tgt[0] + 0.82) * gk; cur[1] = -0.6 + (tgt[1] + 0.6) * gk; cur[2] = -0.12 + (tgt[2] + 0.12) * gk;
    }
    // follow the curve through a light spring (no snapping between modes); the tip lags (bend)
    fl.ev = springV(fl.e, fl.ev, cur[0], 16, 0.9, dt); fl.e += fl.ev * dt;
    fl.sv = springV(fl.s, fl.sv, cur[1], 14, 0.9, dt); fl.s += fl.sv * dt;
    fl.fv = springV(fl.f, fl.fv, cur[2], 16, 0.9, dt); fl.f += fl.fv * dt;
    J.flap = fl.e; J.sweep = fl.s; J.feather = fl.f;
    J.bend = clamp(-fl.ev * 0.09, -0.35, 0.35) + (flipMode === 'home' ? -0.3 : 0);

    /* rear flippers: rudders */
    rearSteerGoal = clamp(J.yawV * 0.5, -0.8, 0.8);
    J.rearSteer += (rearSteerGoal - J.rearSteer) * (1 - Math.exp(-dt * 4));
    J.rearPitch += (rearPitchGoal - J.rearPitch) * (1 - Math.exp(-dt * 3));
    J.rear = flipMode === 'home' ? 0.2 : 0.4 + 0.6 * effort;

    /* ---------- facing ---------- */
    if (frontHold > 0) frontGoal = Math.max(frontGoal, 0.9);
    if (free() && frontGoal < 0.5 && !J.trick) frontGoal = Math.max(frontGoal, 0.5 * (1 - smooth(0.12 * S, 0.5 * S, Math.abs(J.vel.x))));
    J.front += (frontGoal - J.front) * (1 - Math.exp(-dt * 1.8));
    const yawGoal = THREE.MathUtils.lerp(yawFor(J.face, sideAng), YAW_FRONT, J.front);
    J.yawV = springV(J.yaw, J.yawV, yawGoal, 2.4, 0.8, dt); J.yaw += J.yawV * dt;
    J.pitchV = springV(J.pitch, J.pitchV, J.trick?.kind === 'loop' ? 0 : pitchGoal * (1 - 0.55 * J.front), 2.4, 0.85, dt); J.pitch += J.pitchV * dt;
    // bank gently into turns and climbs
    J.bankV = springV(J.bank, J.bankV, clamp(-J.yawV * 0.28 + J.face * J.vel.y / S * 0.06, -0.35, 0.35), 3, 0.7, dt); J.bank += J.bankV * dt;
    const slow = 1 - smooth(0.2 * S, 0.8 * S, J.vel.length());
    J.bob = S * (0.02 * Math.sin(clock * 1.3) * (J.state === 'home' ? 0.15 : 1) * slow);

    /* happy wiggle: a little roll spring */
    wig.v += (-wig.a * 70 - wig.v * 5) * dt; wig.a += wig.v * dt;
    J.wiggle = clamp(wig.a, -0.35, 0.35) * Math.exp(-Math.max(0, happyAge - 1.2) * 2);

    /* body squash */
    J.squashV += (-(J.squash - J.squashRest) * 60 - J.squashV * 5.5) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.8 || J.squash > 1.2) { J.squash = clamp(J.squash, 0.8, 1.2); J.squashV *= 0.5; }

    /* munch: slow chews */
    J.munch = munchT < 2.0 ? (0.5 - 0.5 * Math.cos(TAU * munchT * 1.6)) * (1 - smooth(1.5, 2.0, munchT)) : 0;

    J.excite += (exciteGoal - J.excite) * (1 - Math.exp(-dt * (exciteGoal > J.excite ? 3 : 0.8)));
    J.curious += (curiousGoal - J.curious) * (1 - Math.exp(-dt * 2));
    J.breathing = wander.mode === 'breathe' && J.state === 'swim' ? Math.sin(Math.PI * clamp(wander.t / 2.2, 0, 1)) : 0;
    J.happyAge = happyAge; J.munchT = munchT; J.flipMode = flipMode;

    const out = events; events = [];
    return out;
  }

  return { leave, arrive,
    J, step, launch, goHome, happy, shy,
    trick: () => startTrick(),
    placeAt: (p) => { J.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; },
  };
}
