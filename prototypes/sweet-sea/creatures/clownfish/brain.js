// brain.js: the candy clownfish's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: clownfish around their anemone):
// - They hover on fast pectoral "rowing" (constant fine control, the body barely moves), and get
//   around in short darts: a quick tail flick that throws the body forward, then water drag eats the
//   speed. Rowing pulls toward the current goal; darts fire every so often when the goal is far.
// - Facing is a soft spring between "right, 3/4 to the viewer" and "left, 3/4 to the viewer" that
//   passes through "looking straight at you", so every turn shows the face.
// - Shy-ish: excursions stay near home (a few spots around it, a short hover at each, often a
//   glance back home), a cursor that comes too close makes it dart away; brave for sugar.
// - Home: it nestles into the gummy tentacles, now and then nuzzles deeper (a wiggle the tentacles
//   answer), peeks at the cursor, and when left alone long enough it dozes, tucked deeper, rocking.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'ซุกตัวอยู่ในดอกไม้ทะเล', launch: 'มุดออกจากบ้าน', swim: 'ว่ายเล่นแถวบ้าน', chase: 'ไล่จับเม็ดน้ำตาล',
  eat: 'แทะเม็ดน้ำตาลงึบงับ', return: 'รีบว่ายกลับบ้าน', land: 'มุดเข้าดอกไม้ทะเล',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

/**
 * world: { size, energy, auto, seat(): Vector3 (fish centre when home), hw, hh, floorY, sugars,
 *          pointer {active, pos}, others [{id, pos}] }
 * J (outputs): pos, bob, yaw, pitch, roll, bend, tailFlick, tailPhase, finPhase, finAmp, finOut,
 *   squash, mouth (0..1 nibble/laugh), dance (0..1), excite, drowsy, asleep, sink (home depth),
 *   hug (0..1 settled in the tentacles), state
 * events: state | crouch | cupBump {amount} | part {amount} | nuzzle {amount} | happy | eat {sugar}
 *   | flick {pos, strength} | glance
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 14),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), bob: 0,
    side: 0.72, sideV: 0, sideTarget: 0.72, yaw: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0,
    bend: 0, tailFlick: 0, tailPhase: 0, finPhase: 0, finAmp: 0.35, finOut: 0.45,
    squash: 1, squashV: 0, mouth: 0, dance: 0, excite: 0, drowsy: 0, asleep: 0, sink: 0, hug: 1,
    homeT: 0, homeCall: false,
  };
  let events = [];
  let clock = 0, lastHappy = -9, danceT = 0, nibbleT = 0, eatSugar = null;
  let dartT = 0, spot = null, dwell = 0, glanceT = 0, shyT = 0, nuzzleT = 0, nextNuzzle = rand(4, 8), peekT = 0, nextPeek = rand(6, 11), slept = false;
  let crouched = false, popT = 0;
  const popQ = new THREE.Vector3();
  const land = { from: new THREE.Vector3(), v: new THREE.Vector3(), dur: 1.1 };
  const tmp = new THREE.Vector3(), goal = new THREE.Vector3(), seatV = new THREE.Vector3();

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };
  function flick(strength) {
    J.tailFlick = Math.min(1.3, J.tailFlick * 0.5 + strength); J.tailPhase = 0;
    events.push({ type: 'flick', pos: J.pos.clone(), strength });
  }
  // a dart is a quick tail flick: its push is spread over about a tenth of a second (a kick, not a
  // teleport of the velocity), so the fish shoots off briskly without a one-frame jolt
  const dartQ = new THREE.Vector3();
  function dart(dir, mag) { dartQ.addScaledVector(dir, mag); flick(0.55 + 0.35 * Math.min(1, mag / 2)); }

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
    if (J.state === 'return' || J.state === 'land') { setState('swim', rand(10, 16)); spot = null; return; }
    if (J.state !== 'home') return;
    crouched = false; setState('launch');
    events.push({ type: 'crouch' });
  }
  function goHome() {
    if (J.state === 'home') { kick(-0.8); J.dance = 0; nuzzleT = 0.9; events.push({ type: 'nuzzle', amount: 0.7 }); return; }
    if (J.state === 'land') return;
    if (J.state === 'launch' && !crouched) { setState('home', rand(8, 14)); return; }
    eatSugar = null; J.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    danceT = Math.min(1.8, Math.max(danceT, 0) + (spam ? 0.25 : 1.4));
    kick(spam ? -0.35 : -1.1); J.excite = 1;
    J.homeT = Math.min(J.homeT, 4); // a click wakes it up
    if (!spam && J.state !== 'home' && J.state !== 'land' && J.state !== 'launch') dartQ.y += 0.9 * W.size; // a little joyful hop (a quick push, not a one-frame jolt)
    events.push({ type: 'happy' });
  }
  let W = { size: 1 };

  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  function pickSpot(w, S) {
    const A = tmp.copy(w.seat()); A.y += 1.7 * S;
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random());
      const x = clamp(A.x + Math.cos(a) * r * 3.4 * S, -w.hw + 1.0 * S, w.hw - 1.0 * S);
      const y = clamp(A.y + Math.sin(a) * r * 1.6 * S + 0.3 * S, w.floorY + 0.9 * S, w.hh - 0.9 * S);
      const p = new THREE.Vector3(x, y, 0);
      dockSafe(w, p); // never behind the dock
      if (!spot || p.distanceTo(spot) > 1.0 * S) return p;
    }
    return A.clone();
  }
  const noseOff = (S, out) => out.set(Math.sign(J.side || 1) * 0.34 * S, -0.04 * S, 0);

  // free swimming: rowing toward the goal + darts + drag + soft walls + avoid the others
  function swimTo(dt, w, S, target, opt) {
    tmp.copy(target).sub(J.pos);
    const dist = tmp.length(), dir = dist > 1e-5 ? tmp.multiplyScalar(1 / dist) : tmp.set(0, 0, 0);
    const row = opt.row * Math.min(dist, 1.1 * S);
    J.vel.addScaledVector(dir, row * dt);
    dartT -= dt;
    if (dartT <= 0 && dist > opt.dartMin * S) {
      dart(dir, clamp(dist * 1.5, 0.7 * S, opt.dartMax * S));
      dartT = rand(opt.gap[0], opt.gap[1]);
    }
    const dk = 1 - Math.exp(-dt * 16);
    J.vel.addScaledVector(dartQ, dk); dartQ.multiplyScalar(1 - dk);
    J.vel.multiplyScalar(Math.exp(-dt * (2.3 + 0.5 * J.vel.length() / S)));
    for (const o of w.others ?? []) {
      if (o.id === 'clownfish') continue;
      const d = J.pos.distanceTo(o.pos), R = 1.3 * S;
      if (d < R && d > 1e-4) J.vel.addScaledVector(goal.copy(J.pos).sub(o.pos).normalize(), (R - d) / R * 3.0 * S * dt);
    }
    const m = 0.8 * S;
    if (!loose) J.vel.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 4 * S * dt;
    J.vel.y += (smooth(m, 0, J.pos.y - w.floorY - 0.3 * S) - smooth(m, 0, w.hh - J.pos.y)) * 4 * S * dt;
    J.pos.addScaledVector(J.vel, dt);
    if (!loose) J.pos.x = clamp(J.pos.x, -w.hw + 0.5 * S, w.hw - 0.5 * S);
    J.pos.y = clamp(J.pos.y, w.floorY + 0.35 * S, w.hh - 0.4 * S);
    J.pos.z = 0;
    // face the way it is going (with hysteresis), or toward the goal while hovering
    const vx = J.vel.x / S;
    if (Math.abs(vx) > 0.25) J.sideTarget = Math.sign(vx);
    else if (dist > 0.25 * S && Math.abs(target.x - J.pos.x) > 0.2 * S) J.sideTarget = Math.sign(target.x - J.pos.x);
    return dist;
  }

  function step(dt, w) {
    clock += dt; W = w;
    const S = w.size, E = w.energy;
    J.t += dt;
    seatV.copy(w.seat());
    let finRate = 2.4, finAmp = 0.35, finOut = 0.45, exciteGoal = 0, bendIdle = 0.04 * Math.sin(clock * 2.2), hugGoal = 0, pitchGoal = 0, rollGoal = 0;

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      J.pos.set(entry * (w.hw + 1.4 * S), clamp(seatV.y + 2.3 * S, w.floorY + 1.6 * S, w.hh - 1.4 * S), 0);
      J.vel.set(-entry * 1.0 * S, 0, 0);
      loose = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(J.pos.x) < w.hw - 1.0 * S) loose = false; // back inside the screen
    if (J.state === 'home') {
      J.homeT += dt;
      J.drowsy = smooth(16, 24, J.homeT); J.asleep = smooth(24, 34, J.homeT);
      if (J.asleep > 0.5 && !slept) { slept = true; nuzzleT = 1.4; events.push({ type: 'nuzzle', amount: 0.8 }); } // snuggles in to sleep
      if (J.asleep < 0.1) slept = false;
      // nuzzle into the tentacles now and then (not while dozing)
      nextNuzzle -= dt;
      if (nextNuzzle <= 0 && J.asleep < 0.3) { nuzzleT = rand(0.9, 1.4); nextNuzzle = rand(5, 10); events.push({ type: 'nuzzle', amount: 1 }); }
      // peek: rise a little and look around
      nextPeek -= dt;
      if (nextPeek <= 0 && J.drowsy < 0.3) { peekT = rand(1.6, 2.6); nextPeek = rand(7, 13); J.sideTarget = -J.sideTarget; }
      peekT -= dt;
      const nz = Math.max(0, nuzzleT); nuzzleT -= dt;
      const sinkGoal = 0.03 * S * smooth(0, 0.4, nz) + 0.05 * S * J.asleep - (peekT > 0 ? 0.08 * S * smooth(0, 0.4, peekT) : 0);
      J.sink += (sinkGoal - J.sink) * (1 - Math.exp(-dt * 3));
      J.pos.copy(seatV); J.pos.y -= J.sink; J.vel.set(0, 0, 0);
      J.bend = 0.0;
      bendIdle = 0.05 * Math.sin(clock * 2.2) + 0.4 * smooth(0, 0.3, nz) * Math.sin(J.t * 15);
      rollGoal = 0.07 * J.asleep * Math.sin(clock * 1.2) + 0.12 * smooth(0, 0.3, nz) * Math.sin(J.t * 7);
      pitchGoal = -0.08 * J.asleep;
      // glance at the cursor when it is near; otherwise rest in 3/4 view
      const p = w.pointer;
      if (p?.active && p.pos.distanceTo(J.pos) < 4 * S && J.asleep < 0.5) J.sideTarget = 0.5 * Math.sign(p.pos.x - J.pos.x || 1);
      // rest facing the open screen; dozing off it turns its face to the viewer, so the sleepy face
      // shows over the tentacles whichever side of the screen its home is on
      else if (peekT <= 0 || J.drowsy > 0.3) J.sideTarget = (0.72 - 0.5 * J.drowsy) * Math.sign(-seatV.x || 1);
      finRate = 2.0 - 1.2 * J.asleep; finAmp = 0.3 * (1 - 0.6 * J.asleep); finOut = 0.35;
      hugGoal = 1;
      if (w.auto && J.t > J.stateDur && danceT <= 0) launch();
    } else {
      J.homeT = 0; J.drowsy = 0; J.asleep = 0;
      J.sink *= Math.exp(-dt * 4);
    }

    if (J.state === 'launch') {
      exciteGoal = 0.7;
      if (!crouched) {
        // wiggle down into the tentacles, then pop out
        const k = smooth(0, 0.3, J.t);
        J.pos.copy(seatV); J.pos.y -= J.sink + 0.06 * S * k; // from where it was tucked in
        bendIdle = 0.35 * k * Math.sin(J.t * 22);
        hugGoal = 1 - k;
        if (J.t > 0.32) {
          crouched = true; J.t = 0;
          const sd = travel || (Math.random() < 0.5 ? -1 : 1); // leaving: straight out the way it goes
          // the pop is pushed in over about a tenth of a second (no one-frame jolt)
          popQ.set(sd * 1.3 * S, 2.6 * S * Math.sqrt(E), 0); popT = 0.1;
          J.sideTarget = sd; flick(1.1); kick(1.4);
          events.push({ type: 'cupBump', amount: 1.3 }, { type: 'part', amount: 1 });
        }
      } else {
        if (popT > 0) { J.vel.addScaledVector(popQ, Math.min(dt, popT) / 0.1); popT -= dt; }
        J.vel.multiplyScalar(Math.exp(-dt * 1.8));
        J.vel.y -= 0.3 * S * dt;
        J.pos.addScaledVector(J.vel, dt);
        finRate = 4; finAmp = 0.5;
        if (J.t > 0.7) { if (travel) { J.homeCall = true; setState('return'); } else setState('swim', rand(9, 16)); spot = null; dartT = 0.3; }
      }
    } else if (J.state === 'land') {
      // nestle: ease down into the seat with a wiggle, the tentacles part and then close
      const k = smooth(0, land.dur, J.t);
      J.pos.lerpVectors(land.from, seatV, k);
      // the speed it came in with carries on briefly and fades (no dead stop as the nestle begins)
      J.pos.addScaledVector(land.v, 0.15 * (1 - Math.exp(-J.t / 0.15)) * (1 - k));
      J.pos.y += Math.sin(k * Math.PI) * 0.05 * S;
      bendIdle = 0.3 * Math.sin(J.t * 18) * (1 - k * 0.5);
      finRate = 3.5; finAmp = 0.45;
      J.sideTarget = 0.72 * Math.sign(-seatV.x || 1);
      hugGoal = smooth(0.5, 1, k);
      if (J.t >= land.dur) {
        J.homeCall = false;
        kick(-1.0);
        events.push({ type: 'cupBump', amount: 0.7 }, { type: 'nuzzle', amount: 1 });
        nuzzleT = 0.9; nextNuzzle = rand(5, 9);
        setState('home', rand(10, 20));
      }
    } else if (J.state === 'swim' || J.state === 'chase' || J.state === 'return' || J.state === 'eat') {
      const sugar = nearestSugar(w.sugars);
      if (J.state !== 'eat') {
        if (sugar && !J.homeCall) { if (J.state !== 'chase') { setState('chase'); dartT = 0; } }
        else if (J.state === 'chase') { setState('swim', rand(8, 13)); spot = null; }
      }
      const Ee = Math.max(E, 0.6);
      if (J.state === 'swim') {
        exciteGoal = 0.3;
        if (!spot) { spot = pickSpot(w, S); dwell = rand(0.8, 2.2); }
        const d = swimTo(dt, w, S, spot, { row: 2.2 * E, dartMin: 0.45, dartMax: 2.2 * Math.sqrt(E), gap: [0.55 / E, 1.3 / E] });
        if (d < 0.35 * S) {
          dwell -= dt;
          if (glanceT <= 0 && Math.random() < dt * 0.5) { glanceT = 0.9; events.push({ type: 'glance' }); }
          if (dwell <= 0) { spot = pickSpot(w, S); dwell = rand(0.8, 2.2) / Math.sqrt(E); }
        }
        if (glanceT > 0) { glanceT -= dt; J.sideTarget = 0.35 * Math.sign(seatV.x - J.pos.x || 1); }
        // shy: a cursor that comes close makes it dart off
        shyT -= dt;
        const p = w.pointer;
        if (p?.active && shyT <= 0 && p.pos.distanceTo(J.pos) < 1.0 * S) {
          tmp.copy(J.pos).sub(p.pos).setZ(0).normalize();
          dart(tmp, 1.8 * S); shyT = 0.9; spot = pickSpot(w, S);
        }
        if (w.auto && J.t > J.stateDur) setState('return');
      } else if (J.state === 'chase') {
        exciteGoal = 1;
        goal.copy(sugar.pos).sub(noseOff(S, tmp));
        const target = goal.clone();
        const d = swimTo(dt, w, S, target, { row: 3.2 * Ee, dartMin: 0.3, dartMax: 2.8 * Math.sqrt(Ee), gap: [0.28 / Ee, 0.5 / Ee] });
        J.sideTarget = Math.sign(sugar.pos.x - J.pos.x || J.side);
        if (d < 0.2 * S) { eatSugar = sugar; nibbleT = 0; setState('eat'); }
      } else if (J.state === 'eat') {
        exciteGoal = 1;
        if (!eatSugar || eatSugar.eaten) { eatSugar = null; setState('swim', rand(8, 12)); spot = null; }
        else {
          // hover at the sugar and nibble: three quick bites, then gulp
          nibbleT += dt;
          goal.copy(eatSugar.pos).sub(noseOff(S, tmp));
          J.vel.x = springV(J.pos.x, J.vel.x, goal.x, 9, 0.8, dt); J.vel.y = springV(J.pos.y, J.vel.y, goal.y, 9, 0.8, dt);
          J.pos.addScaledVector(J.vel, dt);
          const b = (nibbleT % 0.28) / 0.28;
          J.mouth = Math.sin(b * Math.PI) ** 0.7;
          J.pos.x += Math.sign(J.side || 1) * 0.02 * S * Math.sin(b * Math.PI);
          bendIdle = 0.12 * Math.sin(nibbleT * 22);
          finRate = 4.5; finAmp = 0.5;
          if (nibbleT > 0.84) {
            eatSugar.eaten = true; events.push({ type: 'eat', sugar: eatSugar }); eatSugar = null;
            J.mouth = 0; happy();
            setState(nearestSugar(w.sugars) ? 'chase' : 'swim', rand(8, 12)); spot = null;
          }
        }
      } else if (J.state === 'return') {
        exciteGoal = 0.3;
        goal.copy(seatV); goal.y += 0.5 * S;
        if (travel) goal.set(travel * (w.hw + 4 * S), clamp(J.pos.y + 0.4 * S, w.floorY + 1.4 * S, w.hh - 1.3 * S), 0); // leaving: out past the edge
        const d = swimTo(dt, w, S, goal, { row: 3.0 * Ee, dartMin: 0.3, dartMax: 2.6 * Math.sqrt(Ee), gap: [0.35 / Ee, 0.6 / Ee] });
        if (d < 0.3 * S) { land.from.copy(J.pos); land.v.copy(J.vel); land.dur = 1.0; dartQ.set(0, 0, 0); setState('land'); events.push({ type: 'part', amount: 0.7 }); }
      }
      if (J.state !== 'eat') J.mouth *= Math.exp(-dt * 10);
      // free swimming: fins row faster when moving, the body wiggles with every dart
      const spd = J.vel.length() / S;
      finRate = J.state === 'eat' ? finRate : 3.2 + 1.6 * Math.min(1, spd) + 1.2 * J.excite;
      finAmp = J.state === 'eat' ? finAmp : 0.45 + 0.15 * Math.min(1, spd);
      finOut = 0.5;
      bendIdle = J.state === 'eat' ? bendIdle : (0.06 + 0.05 * Math.min(1, spd)) * Math.sin(clock * 6.5);
      pitchGoal = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.8 * S) * 0.9, -0.45, 0.45);
      rollGoal = clamp(-J.sideV * 0.06, -0.25, 0.25);
    }

    // happy wiggle-dance on top of whatever it is doing
    if (danceT > 0) {
      danceT -= dt;
      const k = smooth(0, 0.25, danceT);
      J.dance = k;
      bendIdle += 0.55 * k * Math.sin(clock * 21);
      rollGoal += 0.2 * k * Math.sin(clock * 10.5);
      J.sideTarget = Math.sign(J.sideTarget || 1) * (0.15 + 0.85 * (1 - k)); // turns to look at you
      J.mouth = Math.max(J.mouth, 0.65 * k);
      finRate = Math.max(finRate, 6); finAmp = Math.max(finAmp, 0.6);
      exciteGoal = 1;
    } else J.dance = 0;
    J.bob = (J.state === 'home' ? 0.012 : 0.03) * S * Math.sin(clock * 2.1) + (danceT > 0 ? 0.05 * S * J.dance * Math.abs(Math.sin(clock * 10.5)) : 0);

    // ---------- body springs ----------
    J.tailFlick *= Math.exp(-dt * 3.2);
    J.tailPhase += dt * 17;
    J.bend = 0.35 * J.tailFlick * Math.sin(J.tailPhase) + bendIdle;
    J.finPhase += dt * TAU * finRate * (0.7 + 0.3 * E);
    J.finAmp += (finAmp - J.finAmp) * (1 - Math.exp(-dt * 4));
    J.finOut += (finOut - J.finOut) * (1 - Math.exp(-dt * 4));
    J.sideV = springV(J.side, J.sideV, J.sideTarget, 7.5, 0.82, dt); J.side += J.sideV * dt;
    J.side = clamp(J.side, -1.15, 1.15);
    // yaw: right = nose +X turned 55° toward the viewer, left = mirrored; 0 = looking at you
    J.yaw = -Math.PI / 2 + J.side * 0.96;
    J.pitchV = springV(J.pitch, J.pitchV, pitchGoal, 6, 0.8, dt); J.pitch += J.pitchV * dt;
    J.rollV = springV(J.roll, J.rollV, rollGoal, 9, 0.6, dt); J.roll += J.rollV * dt;
    J.squashV += (-(J.squash - 1) * 60 - J.squashV * 6) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.75 || J.squash > 1.25) { J.squash = clamp(J.squash, 0.75, 1.25); J.squashV *= 0.5; }
    J.excite += (exciteGoal - J.excite) * (1 - Math.exp(-dt * (exciteGoal > J.excite ? 3 : 0.8)));
    J.hug += (hugGoal - J.hug) * (1 - Math.exp(-dt * 2.5));

    const out = events; events = [];
    return out;
  }

  return { leave, arrive, J, step, launch, goHome, happy, placeAt: (p) => { J.pos.copy(p); J.vel.set(0, 0, 0); } };
}
