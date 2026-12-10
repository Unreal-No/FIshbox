// brain.js: the mochi pufferfish's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: real pufferfish, which are slow, hovering swimmers):
// - Propulsion comes from the small pectoral fins fluttering fast plus the dorsal/anal fins sculling;
//   the tail fan is mostly a rudder and only sweeps when it needs a burst. So: low top speed, gentle
//   steering accelerations, a soft surge on every fin beat, and a hovering bob when slow.
// - Water: momentum with linear + quadratic drag, neutral buoyancy (it hovers, it does not sink).
// - Facing: the body turns on a damped yaw spring between a 3/4 view swimming right, a 3/4 view
//   swimming left, and facing the viewer. It faces the viewer whenever it hovers, is curious, happy,
//   puffed or at home. When the goal flips side it hesitates first: slows, faces you for a beat, then
//   turns. It can back-paddle a little, never swim fast backwards.
// - Puff (the signature): startled by a cursor rushing at it or by a burst of clicks, it inflates on a
//   bouncy spring into a ball (nubs stand up, fins tuck), floats up a touch for a couple of seconds,
//   then lets the water out slowly with a sigh.
// - Launch: a squishy crouch into the dango, then a hop with fins whirring. Landing: a spring from the
//   current velocity onto the seat, touching down with a soft mochi squash.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นั่งอยู่บนดังโงะ', launch: 'เด้งออกจากบ้าน', swim: 'ว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  return: 'กำลังว่ายกลับบ้าน', land: 'ลงนั่งบนดังโงะ',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
export const YAW_FRONT = -Math.PI / 2;      // face to the viewer (+Z)
const YAW_SIDE = 0.68;                      // how far from front the 3/4 swimming view turns
const yawFor = (face) => (face > 0 ? YAW_FRONT + (Math.PI / 2 - YAW_SIDE) : YAW_FRONT - (Math.PI / 2 - YAW_SIDE));
export const PUFF_LIFT = 0.14;              // the puffed ball is this much taller below its centre (model units)

/**
 * world: { size, energy, auto, seat(): Vector3, floorY, hw, hh, sugars, pointer, others }
 * J (read by index.js / face.js):
 *   pos, vel, state, yaw, pitch, bank (rad), squash (1 rest), bob (visual offset, world units)
 *   puff (0..~1.08), puffPhase 'none'|'in'|'hold'|'out', gulp (0..1 cheeks), mouthOpen (0..1 about to eat)
 *   finPhase, finAmp, finTuck, finSkew, tailPhase, tailSway, excite, curious, front (0..1 facing you)
 *   wiggle (happy roll, rad), hesitate (bool)
 * events: state | crouch | cupBump{amount} | touchdown | happy | eat{sugar} | nom | startle{from} |
 *   puff | sigh | curious | stroke{pos, strength} (a strong fin stroke, for the odd bubble)
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    face: Math.random() < 0.5 ? 1 : -1, yaw: YAW_FRONT, yawV: 0, pitch: 0, pitchV: 0, bank: 0, bankV: 0,
    squash: 1, squashV: 0, squashRest: 1, bob: 0,
    puff: 0, puffV: 0, puffPhase: 'none', puffT: 0, puffHold: 2.5,
    gulp: 0, gulpT: 9, mouthOpen: 0,
    finPhase: 0, finAmp: 0.3, finTuck: 0, finSkew: 0, tailPhase: 0, tailSway: 0,
    excite: 0, curious: 0, front: 1, wiggle: 0, hesitate: false, homeCall: false,
    target: new THREE.Vector3(),
  };
  let events = [];
  const tmp = new THREE.Vector3(), goalV = new THREE.Vector3(), seatV = new THREE.Vector3(), acc = new THREE.Vector3(), vd = new THREE.Vector3();
  let seatY = null, seatYV = 0;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  let clock = 0, lastHappy = -9, happyAge = 9, frontHold = 0, hesT = 0, wantFace = J.face, effort = 0.2;
  let popped = false, fromSeat = true, landH = 0, puffCool = 0, lastStroke = 0;
  const wig = { a: 0, v: 0 };
  const wander = { mode: 'drift', t: 0, next: rand(6, 10), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)], nt: rand(0, 100) };
  const ptr = { prev: new THREE.Vector3(), vel: new THREE.Vector3(), was: false };

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };
  const free = () => J.state === 'swim' || J.state === 'chase' || J.state === 'return';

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
    if (J.state === 'home' || J.state === 'land') { kick(-0.9); return; }
    if (J.state === 'launch' && fromSeat && !popped) { J.squashRest = 1; setState('home', rand(8, 16)); return; }
    J.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    happyAge = spam ? Math.min(happyAge, 0.25) : 0;
    wig.v += spam ? 1.2 : 3.2; wig.v = clamp(wig.v, -6, 6);
    kick(spam ? -0.5 : -1.4); J.excite = 1; frontHold = Math.max(frontHold, 1.4);
    if (!spam && free()) J.vel.y += 0.7 * W.size;
    events.push({ type: 'happy' });
  }
  // startled: puff up (or stay puffed a little longer if already round)
  function startle(from) {
    if (J.puffPhase === 'hold') { J.puffHold = Math.min(J.puffHold + 0.8, J.puffT + 2.5); return; }
    if (J.puffPhase === 'in') return;
    if (J.puffPhase === 'none' && puffCool > 0) return;
    J.puffPhase = 'in'; J.puffT = 0; J.puffHold = rand(2.2, 3.0);
    J.puffV += 7; kick(1.2);
    frontHold = Math.max(frontHold, 4);
    if (from && free()) { // a little jump back from whatever came at it
      tmp.copy(J.pos).sub(from); tmp.z = 0; if (tmp.lengthSq() < 1e-6) tmp.set(0, 1, 0);
      J.vel.addScaledVector(tmp.normalize(), 1.4 * W.size);
    }
    events.push({ type: 'startle', from: from?.clone?.() ?? null }, { type: 'puff' });
  }

  const n1 = (t) => 0.55 * Math.sin(t * 0.29 + wander.ph[0]) + 0.3 * Math.sin(t * 0.77 + wander.ph[1]) + 0.15 * Math.sin(t * 1.63 + wander.ph[2]);
  const n2 = (t) => 0.55 * Math.sin(t * 0.21 + wander.ph[3]) + 0.3 * Math.sin(t * 0.61 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.29 + wander.ph[1] * 0.7);
  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.2 * S, -w.hh * 0.4), y1 = w.hh - 1.2 * S;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }
  function updateWander(dt, w, S, E) {
    const A = openArea(w, S);
    wander.t += dt;
    if (wander.mode === 'drift') {
      wander.nt += dt * 0.5 * E;
      J.target.set(A.cx + A.rx * clamp(1.3 * n1(wander.nt), -1, 1), A.cy + A.ry * clamp(1.3 * n2(wander.nt), -1, 1), 0);
      if (wander.t > wander.next) {
        wander.t = 0;
        if (Math.random() < 0.45) { wander.mode = 'pause'; wander.next = rand(2.0, 4.0) / Math.sqrt(E); events.push({ type: 'curious' }); }
        else wander.next = rand(5, 10);
      }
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
    const puffDrag = 1.2 * clamp(J.puff, 0, 1);
    J.vel.multiplyScalar(Math.exp(-dt * (0.7 + 0.5 * spd + puffDrag)));
    J.vel.y += 0.3 * S * clamp(J.puff, 0, 1) * (J.puffPhase === 'out' ? 0.3 : 1) * dt; // a puffed ball floats up a touch
    const m = 0.9 * S;
    if (!loose) J.vel.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 3.0 * S * dt;
    J.vel.y -= smooth(m, 0, w.hh - J.pos.y) * 3.0 * S * dt;
    J.vel.y += smooth(0.7 * S, 0, J.pos.y - w.floorY - 0.3 * S) * 3.0 * S * dt;
    // keep a polite distance from the other residents
    for (const o of w.others ?? []) {
      if (o.id === 'puffer') continue;
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length(), R = 1.5 * S;
      if (d < R && d > 1e-4) J.vel.addScaledVector(tmp, (R - d) / d * 1.6 * dt);
    }
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.5 * S;
    if (!loose && J.pos.x < -w.hw + lim) { J.pos.x = -w.hw + lim; J.vel.x = Math.max(0, J.vel.x); }
    if (!loose && J.pos.x > w.hw - lim) { J.pos.x = w.hw - lim; J.vel.x = Math.min(0, J.vel.x); }
    if (J.pos.y > w.hh - lim) { J.pos.y = w.hh - lim; J.vel.y = Math.min(0, J.vel.y); }
    if (J.pos.y < w.floorY + 0.45 * S) { J.pos.y = w.floorY + 0.45 * S; J.vel.y = Math.max(0, J.vel.y); }
  }

  let W = { size: 1 };
  const popQ = new THREE.Vector3(); let popT = 0; // the launch push, spread over a tenth of a second
  function step(dt, world) {
    clock += dt; W = world;
    const S = world.size, E = world.energy;
    J.t += dt; happyAge += dt; frontHold -= dt; puffCool -= dt;
    seatV.copy(world.seat());
    if (seatY === null) seatY = seatV.y;
    seatYV = springV(seatY, seatYV, seatV.y, 14, 0.7, dt); seatY += seatYV * dt;
    const lift = PUFF_LIFT * Math.max(0, J.puff) * S;

    /* ---------- the cursor: rushing at us = startle; hovering slowly nearby = curious ---------- */
    let ptrNear = 0, ptrSlow = 0;
    const P = world.pointer;
    if (P?.active) {
      if (ptr.was) ptr.vel.lerp(tmp.copy(P.pos).sub(ptr.prev).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 20));
      else ptr.vel.set(0, 0, 0);
      ptr.prev.copy(P.pos);
      const to = tmp.copy(J.pos).sub(P.pos); to.z = 0; const d = to.length();
      const approach = ptr.vel.dot(to.divideScalar(Math.max(d, 1e-3)));
      if (d < 2.4 * S && approach > 8.5 * S && ptr.vel.length() > 9 * S) startle(P.pos);
      ptrNear = 1 - smooth(1.6 * S, 4 * S, d);
      ptrSlow = 1 - smooth(1.5 * S, 4 * S, ptr.vel.length());
    } else ptr.vel.multiplyScalar(Math.exp(-dt * 8));
    ptr.was = !!P?.active;

    let thrustK = 1, frontGoal = 0, exciteGoal = 0, curiousGoal = 0, effortGoal = 0.15, pitchGoal = 0;
    J.hesitate = false;

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      J.pos.set(entry * (world.hw + 1.4 * S), clamp(seatV.y + 2.3 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      J.vel.set(-entry * 0.7 * S, 0, 0);
      J.face = wantFace = -entry;
      loose = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(J.pos.x) < world.hw - 1.0 * S) loose = false; // back inside the screen
    if (J.state === 'home') {
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 6, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 6, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      J.pos.set(seatV.x, seatY + lift, seatV.z).add(homeOff); J.vel.copy(homeOffV);
      J.squashRest = 0.965 + 0.035 * clamp(J.puff, 0, 1); // a mochi settles a little under its own weight
      frontGoal = 1; effortGoal = 0.05;
      if (world.auto && J.t > J.stateDur && J.puffPhase === 'none') launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.7; frontGoal = 0.6;
      if (fromSeat && !popped) {
        const k = smooth(0, 0.35, J.t);
        J.squashRest = 1 - 0.13 * k; effortGoal = 0.6 * k;
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        J.pos.set(seatV.x, seatY + lift, seatV.z).add(homeOff); J.pos.y -= 0.05 * S * k; J.vel.set(0, 0, 0);
      }
      if (!popped && (!fromSeat || J.t > 0.36)) {
        popped = true; J.t = 0; J.squashRest = 1; kick(2.4);
        const dir = travel || Math.sign(-J.pos.x) || 1; // leaving: toward the way out
        J.face = wantFace = dir;
        popQ.set(dir * 0.7 * S, 2.3 * S * Math.sqrt(E), 0); popT = 0.1; // the push comes in over a tenth of a second
        if (fromSeat) events.push({ type: 'cupBump', amount: 1.4 });
        events.push({ type: 'stroke', pos: J.pos.clone(), strength: 1 });
      }
      if (popped) {
        if (popT > 0) { J.vel.addScaledVector(popQ, Math.min(dt, popT) / 0.1); popT -= dt; }
        effortGoal = 1; pitchGoal = 0.25;
        physics(dt, world, S);
        if (J.t > 0.9) { if (travel) { J.homeCall = true; setState('return'); } else setState('swim', rand(22, 36)); wander.mode = 'drift'; wander.t = 0; }
      }
    } else if (J.state === 'land') {
      const k = smooth(0, 1.5, J.t);
      const tx = seatV.x, ty = seatY + lift + landH * (1 - k);
      J.vel.x = springV(J.pos.x, J.vel.x, tx, 4, 0.85, dt);
      J.vel.y = springV(J.pos.y, J.vel.y, ty, 4 + 1.5 * k, 0.8, dt);
      J.pos.addScaledVector(J.vel, dt);
      frontGoal = 1; effortGoal = 0.45 * (1 - k) + 0.1;
      pitchGoal = clamp(J.vel.y * 0.15 / S, -0.2, 0.2);
      if ((k >= 1 && J.pos.distanceTo(tmp.set(tx, ty, 0)) < 0.05 * S) || J.t > 2.8) {
        J.homeCall = false;
        homeOff.copy(J.pos).sub(tmp.set(seatV.x, seatY + lift, seatV.z)); homeOffV.copy(J.vel);
        const vy = Math.max(0, -J.vel.y / S);
        kick(-(1.0 + 1.2 * vy));
        events.push({ type: 'cupBump', amount: 0.7 + 0.5 * vy }, { type: 'touchdown' });
        setState('home', rand(10, 20));
      }
    } else {
      /* ---------- free swimming: swim / chase / return ---------- */
      let goal = null, cruise = 0.85 * S * Math.sqrt(E), arrive = 1.3 * S;
      const sugar = J.puffPhase === 'none' || J.puffPhase === 'out' ? nearestSugar(world.sugars) : null;
      if (sugar && !J.homeCall) { if (J.state !== 'chase') setState('chase'); goal = sugar.pos; }
      else if (J.state === 'chase') { setState('swim', rand(14, 24)); wander.mode = 'drift'; wander.t = 0; }
      if (J.state === 'swim') {
        exciteGoal = 0.3;
        // a slow cursor nearby: come and have a look (but not too close)
        if (ptrNear > 0.3 && ptrSlow > 0.6 && J.puffPhase === 'none') {
          goal = goalV.copy(P.pos); tmp.copy(J.pos).sub(P.pos); tmp.z = 0;
          goal.addScaledVector(tmp.lengthSq() > 1e-6 ? tmp.normalize() : tmp.set(1, 0, 0), 1.5 * S);
          goal.y = Math.max(goal.y, world.floorY + 0.9 * S);
          cruise *= 0.6; curiousGoal = 1; frontGoal = 0.7; arrive = 1.6 * S;
        } else {
          const mode = updateWander(dt, world, S, E);
          goal = J.target;
          if (mode === 'pause') { goal = null; curiousGoal = 1; frontGoal = 1; }
        }
        if (world.auto && J.t > J.stateDur) setState('return');
      }
      if (J.state === 'return') {
        goal = goalV.copy(seatV); goal.y += 1.0 * S;
        if (travel) goal.set(travel * (world.hw + 4 * S), clamp(J.pos.y + 0.4 * S, world.floorY + 1.4 * S, world.hh - 1.3 * S), 0); // leaving: out past the edge
        cruise = 1.4 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 0.25;
        const d = J.pos.distanceTo(goal);
        if (d < 0.55 * S && J.vel.length() < 1.0 * S && J.puffPhase !== 'in') { landH = Math.max(0.2 * S, J.pos.y - seatV.y - lift); setState('land'); }
      }
      if (J.state === 'chase') { cruise = 1.9 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 1; arrive = 0.6 * S; }

      vd.set(0, 0, 0);
      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); d.z = 0; const dist = d.length();
        if (dist > 1e-5) d.multiplyScalar(1 / dist);
        // soft edge avoidance: bend away from walls before getting there
        const m = 1.4 * S;
        if (!loose) d.x += (smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x)) * 1.2;
        d.y -= smooth(m, 0, world.hh - J.pos.y) * 1.2;
        if (d.lengthSq() > 1e-6) d.normalize();
        vd.copy(d).multiplyScalar(cruise * smooth(0, arrive, dist));
        // which way to face: only switch for a clear reason, and hesitate first
        if (Math.abs(d.x) > 0.3 && dist > 0.5 * S) wantFace = Math.sign(d.x);
        if (J.state === 'chase' && dist < 1.0 * S) J.mouthOpen += (1 - J.mouthOpen) * (1 - Math.exp(-dt * 6));
        if (J.state === 'chase' && dist < 1.0 * S && J.mouthOpen > 0.5 && !J._nom) { J._nom = true; events.push({ type: 'nom' }); }
      } else {
        frontGoal = 1;
        // hover: a lazy figure-eight drift in place
        vd.set(0.12 * S * Math.sin(clock * 0.7), 0.08 * S * Math.sin(clock * 1.1 + 1), 0);
      }
      if (J.state !== 'chase') { J.mouthOpen *= Math.exp(-dt * 4); J._nom = false; }
      if (wantFace !== J.face) {
        hesT += dt; J.hesitate = true;
        const need = J.state === 'chase' ? 0.12 : J.state === 'return' ? 0.3 : rand(0.45, 0.8);
        thrustK = 0.25; frontGoal = 1;
        if (hesT > need && Math.abs(J.yaw - YAW_FRONT) < 0.35) { J.face = wantFace; hesT = 0; }
      } else hesT = 0;
      // forward-biased: full thrust where it faces, only a little back-paddle
      if (Math.sign(vd.x) !== J.face) vd.x *= 0.3;
      acc.copy(vd).sub(J.vel).multiplyScalar(J.state === 'chase' ? 2.4 : 1.5);
      const aMax = (J.state === 'chase' ? 2.8 : 1.4) * S;
      if (acc.length() > aMax) acc.setLength(aMax);
      // every fin beat gives a small surge (the swim is not a perfectly smooth glide)
      const surge = 0.7 + 0.6 * Math.pow(Math.max(0, Math.sin(J.finPhase)), 2);
      const pk = 1 - clamp(J.puff, 0, 1);
      J.vel.addScaledVector(acc, dt * thrustK * surge * pk);
      effortGoal = clamp(0.18 + 0.85 * acc.length() / aMax * thrustK + 0.35 * J.vel.length() / S / 1.9, 0.12, 1) * pk;
      physics(dt, world, S);
      pitchGoal = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.7 * S) * 0.85, -0.42, 0.42);

      if (J.state === 'chase')
        for (const s of world.sugars) if (!s.eaten && s.pos.distanceTo(J.pos) < 0.45 * S) {
          s.eaten = true; events.push({ type: 'eat', sugar: s });
          J.gulpT = 0; J.mouthOpen = 0; J._nom = false; happy();
        }
    }

    /* ---------- puff ---------- */
    let puffGoal = 0, pw = 6, pz = 0.5;
    if (J.puffPhase !== 'none') {
      J.puffT += dt;
      if (J.puffPhase === 'in') { puffGoal = 1; pw = 9; pz = 0.38; if (J.puffT > 0.6) { J.puffPhase = 'hold'; J.puffT = 0; } }
      else if (J.puffPhase === 'hold') {
        puffGoal = 1 + 0.02 * Math.sin(J.puffT * 3.1); pw = 7; pz = 0.6;
        if (J.puffT > J.puffHold) { J.puffPhase = 'out'; J.puffT = 0; events.push({ type: 'sigh' }); kick(-0.6); }
      } else { // out: the water goes out slowly, faster at first then easing off, with a little wobble
        const k = J.puffT / 2.6;
        puffGoal = 1 - smooth(0, 1, k) - 0.03 * Math.sin(J.puffT * 9) * (1 - k); pw = 6; pz = 0.85;
        if (k >= 1.15) { J.puffPhase = 'none'; puffCool = 1.2; }
      }
      frontGoal = Math.max(frontGoal, 0.85);
    }
    J.puffV = springV(J.puff, J.puffV, puffGoal, pw, pz, dt); J.puff += J.puffV * dt;
    J.puff = clamp(J.puff, 0, 1.15);
    J.finTuck += (smooth(0.2, 0.8, J.puff) - J.finTuck) * (1 - Math.exp(-dt * 10));

    /* gulp: cheeks swell as it swallows, then settle */
    J.gulpT += dt;
    const g = J.gulpT < 0.9 ? Math.sin(Math.PI * smooth(0, 0.9, J.gulpT)) * (J.gulpT < 0.25 ? 1 : 1) : 0;
    J.gulp += (g - J.gulp) * (1 - Math.exp(-dt * 18));

    /* ---------- fins ---------- */
    effort += (effortGoal - effort) * (1 - Math.exp(-dt * 3));
    const hz = (J.state === 'home' ? 1.4 : 2.2) + 5.0 * effort;
    J.finPhase += TAU * hz * dt;
    J.finAmp = 0.25 + 0.75 * effort;
    J.tailPhase += TAU * (0.6 + 1.3 * effort) * dt;
    // tail: a slow sculling sway, a stronger sweep under effort, and it trails the body when turning
    J.tailSway = (0.12 + 0.32 * effort) * Math.sin(J.tailPhase) - clamp(J.yawV * 0.18, -0.4, 0.4);
    J.finSkew += (clamp(J.yawV * 0.6, -1.2, 1.2) - J.finSkew) * (1 - Math.exp(-dt * 4));
    if (effort > 0.75 && clock - lastStroke > 0.5 && free() && Math.random() < dt * 2) { lastStroke = clock; events.push({ type: 'stroke', pos: J.pos.clone(), strength: effort }); }

    /* ---------- facing ---------- */
    if (frontHold > 0) frontGoal = Math.max(frontGoal, 0.9);
    if (free() && frontGoal < 0.5 && !J.hesitate) {
      // slow hovering turns toward you; cruising shows the 3/4 view
      frontGoal = Math.max(frontGoal, 0.55 * (1 - smooth(0.15 * S, 0.6 * S, Math.abs(J.vel.x))));
    }
    J.front += (frontGoal - J.front) * (1 - Math.exp(-dt * 2.5));
    const yawGoal = THREE.MathUtils.lerp(yawFor(J.face), YAW_FRONT, J.front);
    J.yawV = springV(J.yaw, J.yawV, yawGoal, 3.6, 0.72, dt); J.yaw += J.yawV * dt;
    J.pitchV = springV(J.pitch, J.pitchV, pitchGoal * (1 - 0.5 * J.front), 3.2, 0.8, dt); J.pitch += J.pitchV * dt;
    // bank into turns, and the hover bob
    J.bankV = springV(J.bank, J.bankV, clamp(-J.yawV * 0.12, -0.25, 0.25), 4, 0.6, dt); J.bank += J.bankV * dt;
    const slow = 1 - smooth(0.2 * S, 0.9 * S, J.vel.length());
    J.bob = S * (0.022 * Math.sin(clock * 1.9) * (J.state === 'home' ? 0.35 : 1) * slow + 0.006 * Math.sin(J.finPhase * 2) * effort);

    /* happy wiggle: a roll spring kicked by happy() */
    wig.v += (-wig.a * 90 - wig.v * 5.5) * dt; wig.a += wig.v * dt;
    J.wiggle = clamp(wig.a, -0.45, 0.45) * Math.exp(-Math.max(0, happyAge - 1.2) * 2);

    /* body springs: squash (mochi wobble) */
    J.squashV += (-(J.squash - J.squashRest) * 70 - J.squashV * 5) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.75 || J.squash > 1.25) { J.squash = clamp(J.squash, 0.75, 1.25); J.squashV *= 0.5; }

    J.excite += (exciteGoal - J.excite) * (1 - Math.exp(-dt * (exciteGoal > J.excite ? 3 : 0.8)));
    J.curious += (curiousGoal - J.curious) * (1 - Math.exp(-dt * 2));
    J.happyAge = happyAge;

    const out = events; events = [];
    return out;
  }

  return { leave, arrive,
    J, step, launch, goHome, happy, startle,
    placeAt: (p) => { J.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; },
  };
}
