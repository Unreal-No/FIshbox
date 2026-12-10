// brain.js: the candy-lantern anglerfish's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: real deep-sea anglerfish, which are round, slow, lazy swimmers that hang
// in the water and let the lure do the work):
// - Propulsion is a lazy tail waggle (a slow sweep of the tail fan, the body counter-swaying a
//   little) with small pectoral flutters for steering. Low top speed, gentle accelerations, a waddle
//   surge on every tail beat, and long hovering pauses.
// - Water: momentum with linear + quadratic drag, neutral buoyancy (it hangs where it stops).
// - Facing: a damped yaw spring between a 3/4 view swimming right, a 3/4 view swimming left and
//   facing the viewer; it faces you when it hovers, is curious, happy or at home, and hesitates
//   (slows, faces you) before turning round.
// - The lure (the signature): when it notices sugar it stops short of it and dangles the lantern
//   toward it, glowing brighter, holds it there a beat... then a quick lunge and a big gulp (the
//   lantern flashes). A slow cursor nearby gets the same curious lantern-dangle (without the gulp).
// - Launch: a lazy float up out of the geode. Landing: a spring onto the seat with a gummy squash.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนเล่นข้างโคมลูกอม', launch: 'ลอยออกจากบ้าน', swim: 'ว่ายเอื่อย ๆ', chase: 'ตามเม็ดน้ำตาล',
  lure: 'ห้อยโคมล่อน้ำตาล', strike: 'งับ!', return: 'กำลังว่ายกลับบ้าน', land: 'ลงนอนในบ้าน',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
export const YAW_FRONT = -Math.PI / 2;      // face to the viewer (+Z)
const YAW_SIDE = 0.7;
const yawFor = (face) => (face > 0 ? YAW_FRONT + (Math.PI / 2 - YAW_SIDE) : YAW_FRONT - (Math.PI / 2 - YAW_SIDE));

/**
 * world: { size, energy, auto, seat(): Vector3, floorY, hw, hh, sugars, pointer, others }
 * J (read by index.js / face.js):
 *   pos, vel, state, yaw, pitch, bank (rad), squash (1 rest), bob (visual offset, world units)
 *   gulp (0..1 cheeks), mouthOpen (0..1 the lunge), aim (world point or null), aimAmt (0..1 dangling),
 *   finPhase, finAmp, finTuck, finSkew, tailPhase, tailSway, sway (body counter-yaw), excite,
 *   curious, front (0..1 facing you), wiggle (happy roll, rad), hesitate
 * events: state | crouch | cupBump{amount} | touchdown | happy | eat{sugar} | lure | strike |
 *   curious | stroke{pos, strength}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    face: Math.random() < 0.5 ? 1 : -1, yaw: YAW_FRONT, yawV: 0, pitch: 0, pitchV: 0, bank: 0, bankV: 0,
    squash: 1, squashV: 0, squashRest: 1, bob: 0,
    gulp: 0, gulpT: 9, mouthOpen: 0, aim: new THREE.Vector3(), aimAmt: 0, hasAim: false,
    finPhase: 0, finAmp: 0.3, finTuck: 0, finSkew: 0, tailPhase: 0, tailSway: 0, sway: 0,
    excite: 0, curious: 0, front: 1, wiggle: 0, hesitate: false, homeCall: false,
    target: new THREE.Vector3(),
  };
  let events = [];
  const tmp = new THREE.Vector3(), goalV = new THREE.Vector3(), seatV = new THREE.Vector3(), acc = new THREE.Vector3(), vd = new THREE.Vector3();
  let seatY = null, seatYV = 0;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  let clock = 0, lastHappy = -9, happyAge = 9, frontHold = 0, hesT = 0, wantFace = J.face, effort = 0.2;
  let popped = false, fromSeat = true, landH = 0, lastStroke = 0, prey = null, lureHold = 1, strikeCool = 0;
  const wig = { a: 0, v: 0 };
  const wander = { mode: 'drift', t: 0, next: rand(5, 8), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)], nt: rand(0, 100) };
  const ptr = { prev: new THREE.Vector3(), vel: new THREE.Vector3(), was: false };

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };
  const free = () => J.state === 'swim' || J.state === 'chase' || J.state === 'lure' || J.state === 'strike' || J.state === 'return';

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
    J.homeCall = true; prey = null; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    happyAge = spam ? Math.min(happyAge, 0.25) : 0;
    wig.v += spam ? 1.2 : 3.2; wig.v = clamp(wig.v, -6, 6);
    kick(spam ? -0.5 : -1.4); J.excite = 1; frontHold = Math.max(frontHold, 1.4);
    if (!spam && free()) J.vel.y += 0.6 * W.size;
    events.push({ type: 'happy' });
  }

  const n1 = (t) => 0.55 * Math.sin(t * 0.29 + wander.ph[0]) + 0.3 * Math.sin(t * 0.77 + wander.ph[1]) + 0.15 * Math.sin(t * 1.63 + wander.ph[2]);
  const n2 = (t) => 0.55 * Math.sin(t * 0.21 + wander.ph[3]) + 0.3 * Math.sin(t * 0.61 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.29 + wander.ph[1] * 0.7);
  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.2 * S, -w.hh * 0.45), y1 = w.hh - 1.4 * S;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }
  function updateWander(dt, w, S, E) {
    const A = openArea(w, S);
    wander.t += dt;
    if (wander.mode === 'drift') {
      wander.nt += dt * 0.4 * E;
      J.target.set(A.cx + A.rx * clamp(1.3 * n1(wander.nt), -1, 1), A.cy + A.ry * clamp(1.3 * n2(wander.nt), -1, 1), 0);
      if (wander.t > wander.next) {
        wander.t = 0;
        // anglers hang in the water a lot: pause often and for a while
        if (Math.random() < 0.6) { wander.mode = 'pause'; wander.next = rand(2.5, 5.0) / Math.sqrt(E); events.push({ type: 'curious' }); }
        else wander.next = rand(4, 8);
      }
    } else if (wander.mode === 'pause') {
      J.target.copy(J.pos);
      if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(5, 9); }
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
    J.vel.multiplyScalar(Math.exp(-dt * (0.8 + 0.55 * spd)));
    const m = 0.9 * S;
    if (!loose) J.vel.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 3.0 * S * dt;
    J.vel.y -= smooth(m * 1.3, 0, w.hh - J.pos.y - 0.4 * S) * 3.0 * S * dt;
    J.vel.y += smooth(0.7 * S, 0, J.pos.y - w.floorY - 0.3 * S) * 3.0 * S * dt;
    for (const o of w.others ?? []) {
      if (o.id === 'angler') continue;
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length(), R = 1.5 * S;
      if (d < R && d > 1e-4) J.vel.addScaledVector(tmp, (R - d) / d * 1.6 * dt);
    }
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.5 * S, top = 0.95 * S; // the lantern rides above the head
    if (!loose && J.pos.x < -w.hw + lim) { J.pos.x = -w.hw + lim; J.vel.x = Math.max(0, J.vel.x); }
    if (!loose && J.pos.x > w.hw - lim) { J.pos.x = w.hw - lim; J.vel.x = Math.min(0, J.vel.x); }
    if (J.pos.y > w.hh - top) { J.pos.y = w.hh - top; J.vel.y = Math.min(0, J.vel.y); }
    if (J.pos.y < w.floorY + 0.45 * S) { J.pos.y = w.floorY + 0.45 * S; J.vel.y = Math.max(0, J.vel.y); }
  }

  let W = { size: 1 };
  const popQ = new THREE.Vector3(); let popT = 0; // the launch push, spread over a tenth of a second
  function step(dt, world) {
    clock += dt; W = world;
    const S = world.size, E = world.energy;
    J.t += dt; happyAge += dt; frontHold -= dt; strikeCool -= dt;
    seatV.copy(world.seat());
    if (seatY === null) seatY = seatV.y;
    seatYV = springV(seatY, seatYV, seatV.y, 14, 0.7, dt); seatY += seatYV * dt;

    /* the cursor: hovering slowly nearby makes it curious */
    let ptrNear = 0, ptrSlow = 0;
    const P = world.pointer;
    if (P?.active) {
      if (ptr.was) ptr.vel.lerp(tmp.copy(P.pos).sub(ptr.prev).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 20));
      else ptr.vel.set(0, 0, 0);
      ptr.prev.copy(P.pos);
      const d = tmp.copy(J.pos).sub(P.pos).setZ(0).length();
      ptrNear = 1 - smooth(1.6 * S, 4 * S, d);
      ptrSlow = 1 - smooth(1.5 * S, 4 * S, ptr.vel.length());
    } else ptr.vel.multiplyScalar(Math.exp(-dt * 8));
    ptr.was = !!P?.active;

    let thrustK = 1, frontGoal = 0, exciteGoal = 0, curiousGoal = 0, effortGoal = 0.15, pitchGoal = 0, aimGoal = 0;
    J.hesitate = false;
    J.hasAim = false;

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      J.pos.set(entry * (world.hw + 1.4 * S), clamp(seatV.y + 2.3 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      J.vel.set(-entry * 0.6 * S, 0, 0);
      J.face = wantFace = -entry;
      loose = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(J.pos.x) < world.hw - 1.0 * S) loose = false; // back inside the screen
    if (J.state === 'home') {
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 6, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 6, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.vel.copy(homeOffV);
      J.squashRest = 0.955; // a gummy settles a little under its own weight
      frontGoal = 1; effortGoal = 0.04;
      // a slow cursor close by: the lantern leans toward it, even from home
      if (ptrNear > 0.3 && ptrSlow > 0.6) { J.aim.copy(P.pos); J.hasAim = true; aimGoal = 0.6 * ptrNear; curiousGoal = 0.8; }
      if (world.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.5; frontGoal = 0.7;
      if (fromSeat && !popped) {
        const k = smooth(0, 0.45, J.t);
        J.squashRest = 0.955 - 0.08 * k; effortGoal = 0.6 * k;
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.pos.y -= 0.04 * S * k; J.vel.set(0, 0, 0);
      }
      if (!popped && (!fromSeat || J.t > 0.45)) {
        popped = true; J.t = 0; J.squashRest = 1; kick(1.8);
        const dir = travel || Math.sign(-J.pos.x) || 1; // leaving: toward the way out
        J.face = wantFace = dir;
        popQ.set(dir * 0.5 * S, 1.7 * S * Math.sqrt(E), 0); popT = 0.1; // the push comes in over a tenth of a second
        if (fromSeat) events.push({ type: 'cupBump', amount: 1.1 });
        events.push({ type: 'stroke', pos: J.pos.clone(), strength: 1 });
      }
      if (popped) {
        if (popT > 0) { J.vel.addScaledVector(popQ, Math.min(dt, popT) / 0.1); popT -= dt; }
        effortGoal = 0.9; pitchGoal = 0.2;
        physics(dt, world, S);
        if (J.t > 1.1) { if (travel) { J.homeCall = true; setState('return'); } else setState('swim', rand(24, 40)); wander.mode = 'drift'; wander.t = 0; }
      }
    } else if (J.state === 'land') {
      const k = smooth(0, 1.6, J.t);
      const tx = seatV.x, ty = seatY + landH * (1 - k);
      J.vel.x = springV(J.pos.x, J.vel.x, tx, 3.6, 0.85, dt);
      J.vel.y = springV(J.pos.y, J.vel.y, ty, 3.6 + 1.5 * k, 0.8, dt);
      J.pos.addScaledVector(J.vel, dt);
      frontGoal = 1; effortGoal = 0.4 * (1 - k) + 0.08;
      pitchGoal = clamp(J.vel.y * 0.15 / S, -0.2, 0.2);
      if ((k >= 1 && J.pos.distanceTo(tmp.set(tx, ty, 0)) < 0.05 * S) || J.t > 3) {
        J.homeCall = false;
        homeOff.copy(J.pos).sub(tmp.set(seatV.x, seatY, seatV.z)); homeOffV.copy(J.vel);
        const vy = Math.max(0, -J.vel.y / S);
        kick(-(1.0 + 1.2 * vy));
        events.push({ type: 'cupBump', amount: 0.7 + 0.5 * vy }, { type: 'touchdown' });
        setState('home', rand(10, 20));
      }
    } else {
      /* ---------- free swimming: swim / chase / lure / strike / return ---------- */
      let goal = null, cruise = 0.7 * S * Math.sqrt(E), arrive = 1.3 * S, accK = 1.3, aMaxK = 1.2;
      if (J.state !== 'return' && !J.homeCall) {
        const s = nearestSugar(world.sugars);
        if (s && (!prey || prey.eaten)) prey = s;
        if (!s) prey = null;
        if (prey && J.state === 'swim') setState('chase');
        if (!prey && (J.state === 'chase' || J.state === 'lure' || J.state === 'strike')) { setState('swim', rand(14, 24)); wander.mode = 'drift'; wander.t = 0; }
      }
      if (J.state === 'swim') {
        exciteGoal = 0.25;
        // a slow cursor nearby: come and have a look, dangling the lantern at it
        if (ptrNear > 0.3 && ptrSlow > 0.6) {
          goal = goalV.copy(P.pos); tmp.copy(J.pos).sub(P.pos); tmp.z = 0;
          goal.addScaledVector(tmp.lengthSq() > 1e-6 ? tmp.normalize() : tmp.set(1, 0, 0), 1.5 * S);
          goal.y = Math.max(goal.y - 0.3 * S, world.floorY + 0.9 * S);
          cruise *= 0.6; curiousGoal = 1; frontGoal = 0.6; arrive = 1.6 * S;
          J.aim.copy(P.pos); J.hasAim = true; aimGoal = 0.9;
        } else {
          const mode = updateWander(dt, world, S, E);
          goal = J.target;
          if (mode === 'pause') { goal = null; curiousGoal = 0.6; frontGoal = 1; }
        }
        if (world.auto && J.t > J.stateDur) setState('return');
      }
      if (J.state === 'chase' || J.state === 'lure') {
        // stop short of the sugar, a little below and to the side, so the lantern hangs right at it
        let side = Math.sign(J.pos.x - prey.pos.x) || 1;
        const room = world.hw - 1.5 * S; // the side it waits on must leave room to the edge of the screen
        if (Math.abs(prey.pos.x + side * 0.85 * S) > room) side = -side;
        goal = goalV.set(prey.pos.x + side * 0.85 * S, prey.pos.y - 0.55 * S, 0);
        goal.y = Math.max(goal.y, world.floorY + 0.5 * S);
        J.aim.copy(prey.pos); J.hasAim = true;
        const d = tmp.copy(goal).sub(J.pos).setZ(0).length();
        if (J.state === 'chase') {
          cruise = 1.7 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 0.8; arrive = 1.1 * S; accK = 1.8; aMaxK = 2.0;
          aimGoal = 0.4 + 0.4 * smooth(3 * S, 1.2 * S, d);
          const near = J.pos.distanceTo(prey.pos) < 1.5 * S && J.t > 4; // can't get the perfect spot: good enough
          if ((d < 0.35 * S || near) && strikeCool <= 0) { setState('lure'); lureHold = rand(0.9, 1.5) / Math.sqrt(E); events.push({ type: 'lure' }); }
        } else {
          // luring: hang still, face it, lantern out and bright, a little wiggle of anticipation
          cruise = 0.5 * S; arrive = 0.5 * S; exciteGoal = 1; curiousGoal = 1; frontGoal = 0.35; aimGoal = 1;
          wantFace = Math.sign(prey.pos.x - J.pos.x) || J.face;
          if (J.t > lureHold && J.face === wantFace) {
            setState('strike'); events.push({ type: 'strike' });
            tmp.copy(prey.pos).sub(J.pos).setZ(0).normalize();
            J.vel.addScaledVector(tmp, 2.6 * S); kick(0.8);
          }
        }
      }
      if (J.state === 'strike') {
        // the lunge: mouth wide, straight at the sugar; a quick spring, then it drifts on
        goal = prey.pos; cruise = 2.4 * S; arrive = 0.3 * S; accK = 4; aMaxK = 5; exciteGoal = 1; aimGoal = 0.3;
        J.mouthOpen += (1 - J.mouthOpen) * (1 - Math.exp(-dt * 14));
        if (J.t > 1.1) { strikeCool = 1.2; setState('chase'); } // missed it: try again
      } else J.mouthOpen *= Math.exp(-dt * 5);
      if (J.state === 'return') {
        goal = goalV.copy(seatV); goal.y += 1.0 * S;
        if (travel) goal.set(travel * (world.hw + 4 * S), clamp(J.pos.y + 0.4 * S, world.floorY + 1.4 * S, world.hh - 1.3 * S), 0); // leaving: out past the edge
        cruise = 1.1 * S * Math.sqrt(Math.max(E, 0.6)); exciteGoal = 0.2;
        const d = J.pos.distanceTo(goal);
        if (d < 0.55 * S && J.vel.length() < 0.9 * S) { landH = Math.max(0.2 * S, J.pos.y - seatV.y); setState('land'); }
      }

      vd.set(0, 0, 0);
      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); d.z = 0; const dist = d.length();
        if (dist > 1e-5) d.multiplyScalar(1 / dist);
        const m = 1.4 * S;
        if (!loose) d.x += (smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x)) * 1.2;
        d.y -= smooth(m, 0, world.hh - J.pos.y - 0.5 * S) * 1.2;
        if (d.lengthSq() > 1e-6) d.normalize();
        vd.copy(d).multiplyScalar(cruise * smooth(0, arrive, dist));
        if (J.state !== 'lure' && Math.abs(d.x) > 0.3 && dist > 0.5 * S) wantFace = Math.sign(d.x);
      } else {
        frontGoal = 1;
        // hover: a lazy figure-eight drift in place
        vd.set(0.1 * S * Math.sin(clock * 0.6), 0.07 * S * Math.sin(clock * 0.95 + 1), 0);
      }
      if (wantFace !== J.face) {
        hesT += dt; J.hesitate = true;
        const need = J.state === 'strike' ? 0 : J.state === 'chase' || J.state === 'lure' ? 0.15 : J.state === 'return' ? 0.3 : rand(0.5, 0.9);
        thrustK = J.state === 'strike' ? 1 : 0.25; frontGoal = Math.max(frontGoal, 1);
        if (hesT > need && Math.abs(J.yaw - YAW_FRONT) < 0.4) { J.face = wantFace; hesT = 0; }
      } else hesT = 0;
      if (J.state !== 'strike' && Math.sign(vd.x) !== J.face) vd.x *= 0.3;
      acc.copy(vd).sub(J.vel).multiplyScalar(accK);
      const aMax = aMaxK * S;
      if (acc.length() > aMax) acc.setLength(aMax);
      // every tail beat gives a small surge: a lazy, waddling swim
      const surge = 0.55 + 0.9 * Math.pow(Math.max(0, Math.sin(J.tailPhase)), 2);
      J.vel.addScaledVector(acc, dt * thrustK * surge);
      effortGoal = clamp(0.15 + 0.8 * acc.length() / aMax * thrustK + 0.35 * J.vel.length() / S / 1.6, 0.1, 1);
      physics(dt, world, S);
      pitchGoal = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.7 * S) * 0.8, -0.4, 0.4);

      if (J.state === 'strike' || J.state === 'lure')
        for (const s of world.sugars) if (!s.eaten && s.pos.distanceTo(J.pos) < 0.5 * S) {
          s.eaten = true; events.push({ type: 'eat', sugar: s });
          J.gulpT = 0; J.mouthOpen = 0.6; prey = null; happy();
          setState('swim', rand(12, 22)); wander.mode = 'pause'; wander.t = 0; wander.next = rand(1.5, 2.5);
        }
    }

    /* the lantern's reach toward the aim (eased, so it leans out and back softly) */
    J.aimAmt += (aimGoal - J.aimAmt) * (1 - Math.exp(-dt * (aimGoal > J.aimAmt ? 3 : 1.5)));

    /* gulp: cheeks and chin swell as it swallows, then settle */
    J.gulpT += dt;
    const g = J.gulpT < 1.0 ? Math.sin(Math.PI * smooth(0, 1.0, J.gulpT)) : 0;
    J.gulp += (g - J.gulp) * (1 - Math.exp(-dt * 16));

    /* ---------- fins and tail ---------- */
    effort += (effortGoal - effort) * (1 - Math.exp(-dt * 3));
    const hz = (J.state === 'home' ? 1.1 : 1.8) + 3.5 * effort;
    J.finPhase += TAU * hz * dt;
    J.finAmp = 0.25 + 0.75 * effort;
    J.tailPhase += TAU * (0.55 + 1.2 * effort) * dt;
    // the tail waggles wide and slow; the body counter-sways a little (a lazy waddle)
    const tailAmp = J.state === 'home' ? 0.12 : 0.2 + 0.38 * effort;
    J.tailSway = tailAmp * Math.sin(J.tailPhase) - clamp(J.yawV * 0.18, -0.4, 0.4);
    J.sway = -0.1 * tailAmp * Math.sin(J.tailPhase - 0.5) * (free() ? 1 : 0.3);
    J.finSkew += (clamp(J.yawV * 0.6, -1.2, 1.2) - J.finSkew) * (1 - Math.exp(-dt * 4));
    if (effort > 0.7 && clock - lastStroke > 0.6 && free() && Math.random() < dt * 1.5) { lastStroke = clock; events.push({ type: 'stroke', pos: J.pos.clone(), strength: effort }); }

    /* ---------- facing ---------- */
    if (frontHold > 0) frontGoal = Math.max(frontGoal, 0.9);
    if (free() && frontGoal < 0.5 && !J.hesitate) frontGoal = Math.max(frontGoal, 0.55 * (1 - smooth(0.15 * S, 0.6 * S, Math.abs(J.vel.x))));
    if (J.state === 'strike') frontGoal = 0;
    J.front += (frontGoal - J.front) * (1 - Math.exp(-dt * 2.5));
    const yawGoal = THREE.MathUtils.lerp(yawFor(J.face), YAW_FRONT, J.front);
    J.yawV = springV(J.yaw, J.yawV, yawGoal, 3.4, 0.72, dt); J.yaw += J.yawV * dt;
    J.pitchV = springV(J.pitch, J.pitchV, pitchGoal * (1 - 0.5 * J.front), 3.0, 0.8, dt); J.pitch += J.pitchV * dt;
    J.bankV = springV(J.bank, J.bankV, clamp(-J.yawV * 0.12, -0.25, 0.25), 4, 0.6, dt); J.bank += J.bankV * dt;
    const slow = 1 - smooth(0.2 * S, 0.9 * S, J.vel.length());
    J.bob = S * (0.028 * Math.sin(clock * 1.5) * (J.state === 'home' ? 0.25 : 1) * slow + 0.008 * Math.sin(J.tailPhase * 2) * effort);

    wig.v += (-wig.a * 90 - wig.v * 5.5) * dt; wig.a += wig.v * dt;
    J.wiggle = clamp(wig.a, -0.45, 0.45) * Math.exp(-Math.max(0, happyAge - 1.2) * 2);

    /* body spring: a soft gummy wobble */
    J.squashV += (-(J.squash - J.squashRest) * 60 - J.squashV * 4.5) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.78 || J.squash > 1.22) { J.squash = clamp(J.squash, 0.78, 1.22); J.squashV *= 0.5; }

    J.excite += (exciteGoal - J.excite) * (1 - Math.exp(-dt * (exciteGoal > J.excite ? 3 : 0.8)));
    J.curious += (curiousGoal - J.curious) * (1 - Math.exp(-dt * 2));
    J.happyAge = happyAge;

    const out = events; events = [];
    return out;
  }

  return { leave, arrive,
    J, step, launch, goHome, happy,
    placeAt: (p) => { J.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; },
  };
}
