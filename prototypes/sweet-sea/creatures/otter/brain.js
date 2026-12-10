// brain.js: the dorayaki sea otter's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: sea otters):
// - Two ways of being in the water. Belly-down it swims: sleek glides driven by alternating
//   hind-foot paddles (each stroke a little surge), the body undulating gently, front paws tucked to
//   the chest. On its back it floats at the surface: bobbing on the swell, sculling lazily, the
//   dorayaki on its tummy, nibbling it in little bouts.
// - Switching between them is a roll about the long axis (`back` 0 belly-down .. 1 on its back).
//   It swims a few legs, rises to the surface, rolls over to float and snack, rolls back and swims on.
// - Sugar: it rolls over and darts after it, catches it in its paws (fx.hold), rolls onto its back
//   and nibbles it on its tummy before it eats it.
// - Happy: claps its paws on its tummy and does a spin-roll (a full turn about its long axis).
// - Home: it lies on its back on the dorayaki stack; sleepy, it tucks the snack away, wraps up in a
//   kelp-candy ribbon and dozes with its paws on its cheeks (the rig and index read `sleepy`).
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนหงายบนกองโดรายากิ', launch: 'กลิ้งตัวออกจากบ้าน', swim: 'ว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  return: 'กำลังว่ายกลับบ้าน', land: 'ลงนอนบนกองโดรายากิ',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

/**
 * world: { size, energy, auto, seat(): Vector3, floorY, hw, hh, sugars, pointer, others, dock,
 *          hold(sugar): boolean }
 * J (read by index.js / face.js / rig.js): pos, vel, state, mode, face, faceS (smoothed −1..1),
 *   back (0 belly-down .. 1 on its back), spin (extra roll), pitch, bob, wobble, squash, paddle
 *   (phase), kick (0..1), dora ('held'|'belly'|'tucked'), nibble (0..1), chew (0..1), clap (0..1),
 *   held (sugar or null), wrap (0..1 kelp), reach (0..1 paws out for a catch), excite
 * events: state | crouch | stackBump{amount} | touchdown | happy | catch{sugar} | eat{sugar} |
 *   roll | stroke | nibble | clap | splash
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16), mode: 'glide',
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    face: Math.random() < 0.5 ? 1 : -1, faceS: 1, faceSV: 0,
    back: 1, backV: 0, spin: 0, spinV: 0, pitch: 0, pitchV: 0, bob: 0, wobble: 0,
    squash: 1, squashV: 0, squashRest: 1,
    paddle: 0, kick: 0, dora: 'held', nibble: 0, chew: 0, clap: 0, held: null, wrap: 0, reach: 0,
    excite: 0, sleepy: 0, homeCall: false, target: new THREE.Vector3(),
  };
  J.faceS = J.face;
  let events = [];
  const tmp = new THREE.Vector3(), goalV = new THREE.Vector3(), seatV = new THREE.Vector3(), acc = new THREE.Vector3(), vd = new THREE.Vector3();
  let seatY = null, seatYV = 0;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  let clock = 0, lastHappy = -9, happyAge = 9, popped = false, fromSeat = true, landH = 0;
  let spinGoal = 0, spinCool = 0, backHold = 0, clapT = 9, nibT = rand(1, 3), boutT = 9, boutDur = 1.6;
  let legs = 0, floatT = 0, snackT = 0, wasBack = true, lastChew = 0, stroking = true;
  const wig = { a: 0, v: 0 };
  const W0 = { size: 1, hw: 8, hh: 5 };
  let W = W0;

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };
  const free = () => J.state === 'swim' || J.state === 'chase' || J.state === 'return';
  const surfaceY = (w, S) => w.hh - 0.72 * S;

  // visits: travel = ±1 while it swims off screen that way; loose = side walls off while outside the
  // screen; entry = an arrival from that edge (placed on the next step, when the screen is known)
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    loose = true; dropHeld();
    if (J.state === 'home' || J.state === 'land') { launch(); travel = dir || 1; }
    else { travel = dir || 1; J.homeCall = true; setState('return'); }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }

  function launch() {
    if (travel && J.state === 'return') { travel = 0; loose = false; }
    J.homeCall = false;
    if (J.state === 'return') { setState('swim', rand(22, 36)); J.mode = 'glide'; return; }
    if (J.state !== 'home' && J.state !== 'land') return;
    fromSeat = J.state === 'home'; popped = false;
    setState('launch');
    if (fromSeat) events.push({ type: 'crouch' });
  }
  function goHome() {
    if (J.state === 'home' || J.state === 'land') { kick(-0.8); return; }
    if (J.state === 'launch' && fromSeat && !popped) { J.squashRest = 1; setState('home', rand(8, 16)); return; }
    dropHeld();
    J.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.45; lastHappy = clock;
    happyAge = spam ? Math.min(happyAge, 0.25) : 0;
    wig.v += spam ? 1.0 : 2.6; wig.v = clamp(wig.v, -5, 5);
    kick(spam ? -0.4 : -1.0); J.excite = 1;
    if (!spam || clapT > 1.1) clapT = 0;
    // out in the water: a spin-roll, landing on its back to clap
    if (!spam && free() && !J.held && spinCool <= 0 && J.state !== 'return') { spinGoal += TAU; spinCool = 2.6; backHold = 2.4; }
    else if (!spam && J.state === 'swim' && J.mode !== 'float') backHold = Math.max(backHold, 1.8);
    events.push({ type: 'happy' });
  }
  function dropHeld() { if (J.held) { events.push({ type: 'drop', sugar: J.held }); J.held = null; } }

  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.4 * S, -w.hh * 0.5), y1 = w.hh - 1.5 * S;
    return { x0, x1, y0: Math.min(y0, y1), y1 };
  }
  function pickTarget(w, S) {
    const A = openArea(w, S);
    // somewhere ahead most of the time (it travels), now and then back the other way
    const dir = Math.random() < 0.75 ? J.face : -J.face;
    let x = J.pos.x + dir * rand(2.5, 5.5) * S;
    if (x < A.x0 || x > A.x1) x = J.pos.x - dir * rand(2.5, 5) * S;
    J.target.set(clamp(x, A.x0, A.x1), rand(A.y0, A.y1), 0);
    dockSafe(w, J.target);
  }
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten && !(s.heldBy && s.heldBy !== 'otter')) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  function physics(dt, w, S, onBack) {
    const spd = J.vel.length() / S;
    J.vel.multiplyScalar(Math.exp(-dt * ((onBack ? 1.2 : 0.3) + 0.22 * spd)));
    const m = 1.0 * S;
    if (!loose) J.vel.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 3.0 * S * dt;
    J.vel.y += smooth(0.8 * S, 0, J.pos.y - w.floorY - 0.4 * S) * 3.0 * S * dt;
    for (const o of w.others ?? []) {
      if (o.id === 'otter') continue;
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length(), R = 1.6 * S;
      if (d < R && d > 1e-4) J.vel.addScaledVector(tmp, (R - d) / d * 1.3 * dt);
    }
    J.pos.addScaledVector(J.vel, dt);
    const limX = 0.75 * S, top = w.hh - 0.5 * S;
    if (!loose && J.pos.x < -w.hw + limX) { J.pos.x = -w.hw + limX; J.vel.x = Math.max(0, J.vel.x); }
    if (!loose && J.pos.x > w.hw - limX) { J.pos.x = w.hw - limX; J.vel.x = Math.min(0, J.vel.x); }
    if (J.pos.y > top) { J.pos.y = top; J.vel.y = Math.min(0, J.vel.y); }
    if (J.pos.y < w.floorY + 0.45 * S) { J.pos.y = w.floorY + 0.45 * S; J.vel.y = Math.max(0, J.vel.y); }
  }

  function step(dt, world) {
    clock += dt; W = world;
    const S = world.size, E = world.energy;
    J.t += dt; happyAge += dt; spinCool -= dt; backHold -= dt; clapT += dt;
    seatV.copy(world.seat());
    if (seatY === null) seatY = seatV.y;
    seatYV = springV(seatY, seatYV, seatV.y, 14, 0.7, dt); seatY += seatYV * dt;

    // the sugar in its paws: gone if it was eaten elsewhere or taken from it (a visit, hidden)
    if (J.held && (J.held.eaten || J.held.heldBy !== 'otter')) { J.held = null; if (J.mode === 'snack') { J.mode = 'float'; floatT = rand(3, 5); } }

    let backGoal = 0, doraGoal = 'tucked', nibbleOK = false, kickGoal = 0.15, pitchGoal = 0, reachGoal = 0, onBack = false;

    if (entry) {
      J.pos.set(entry * (world.hw + 1.4 * S), clamp(seatV.y + 2.2 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      J.vel.set(-entry * 0.8 * S, 0, 0);
      J.face = -entry; J.faceS = J.face; J.faceSV = 0; J.back = 0; J.backV = 0;
      loose = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(J.pos.x) < world.hw - 1.0 * S) loose = false; // back inside the screen

    if (J.state === 'home') {
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 6, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 6, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.vel.copy(homeOffV);
      J.squashRest = 0.985;
      backGoal = 1; onBack = true;
      doraGoal = J.sleepy > 0.45 ? 'tucked' : clapT < 1.3 ? 'belly' : 'held';
      nibbleOK = J.sleepy < 0.3;
      kickGoal = 0.05;
      if (world.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      J.excite += (0.7 - J.excite) * (1 - Math.exp(-dt * 3));
      if (fromSeat && !popped) {
        const k = smooth(0, 0.35, J.t);
        J.squashRest = 1 - 0.1 * k; backGoal = 1; onBack = true;
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        J.pos.set(seatV.x, seatY, seatV.z).add(homeOff); J.pos.y -= 0.04 * S * k; J.vel.set(0, 0, 0);
      }
      if (!popped && (!fromSeat || J.t > 0.38)) {
        popped = true; J.t = 0; J.squashRest = 1; kick(1.6);
        const dir = travel || (Math.abs(J.pos.x) > world.hw * 0.4 ? -Math.sign(J.pos.x) : J.face) || 1;
        J.face = dir;
        J.vel.set(dir * 0.9 * S, 1.7 * S * Math.sqrt(E), 0);
        if (fromSeat) events.push({ type: 'stackBump', amount: 1.1 });
        events.push({ type: 'splash' });
      }
      if (popped) {
        backGoal = 0; kickGoal = 1; pitchGoal = 0.4;
        J.paddle += dt * 9;
        physics(dt, world, S, false);
        if (J.t > 1.0) {
          if (travel) { J.homeCall = true; setState('return'); }
          else { setState('swim', rand(24, 40)); J.mode = 'glide'; legs = Math.floor(rand(1, 3)); pickTarget(world, S); }
        }
      }
    } else if (J.state === 'land') {
      const k = smooth(0, 1.7, J.t);
      const tx = seatV.x, ty = seatY + landH * (1 - k);
      J.vel.x = springV(J.pos.x, J.vel.x, tx, 3.4, 0.9, dt);
      J.vel.y = springV(J.pos.y, J.vel.y, ty, 3.4 + 1.4 * k, 0.85, dt);
      J.pos.addScaledVector(J.vel, dt);
      backGoal = smooth(0.1, 0.6, k); onBack = backGoal > 0.5; kickGoal = 0.4 * (1 - k);
      doraGoal = k > 0.7 ? 'held' : 'tucked';
      if ((k >= 1 && J.pos.distanceTo(tmp.set(tx, ty, 0)) < 0.05 * S) || J.t > 3.2) {
        J.homeCall = false;
        homeOff.copy(J.pos).sub(tmp.set(seatV.x, seatY, seatV.z)); homeOffV.copy(J.vel);
        const vy = Math.max(0, -J.vel.y / S);
        kick(-(0.8 + 0.9 * vy));
        events.push({ type: 'stackBump', amount: 0.7 + 0.5 * vy }, { type: 'touchdown' });
        setState('home', rand(10, 20));
      }
    } else {
      /* ---------- free: swim (glide / rise / float / snack) / chase / return ---------- */
      let goal = null, cruise = 1.3 * S * Math.sqrt(E), arrive = 1.3 * S;
      const surf = surfaceY(world, S);
      const sugar = !J.held && !J.homeCall ? nearestSugar(world.sugars ?? []) : null;
      if (sugar) { if (J.state !== 'chase') { setState('chase'); J.mode = 'glide'; } goal = sugar.pos; }
      else if (J.state === 'chase') { setState('swim', rand(14, 24)); J.mode = 'glide'; legs = 1; pickTarget(world, S); }

      if (J.state === 'swim') {
        if (J.mode === 'glide') {
          goal = J.target;
          if (J.pos.distanceTo(J.target) < 0.7 * S) {
            if (--legs <= 0) J.mode = 'rise'; else pickTarget(world, S);
          }
        }
        if (J.mode === 'rise') {
          goal = goalV.set(clamp(J.pos.x + J.face * 1.4 * S, -world.hw + 1.3 * S, world.hw - 1.3 * S), surf, 0);
          dockSafe(world, goal);
          cruise *= 0.8;
          if (J.pos.y > goal.y - 0.3 * S || J.t > 40) { J.mode = 'float'; floatT = rand(8, 14); events.push({ type: 'splash' }); }
        }
        if (J.mode === 'float' || J.mode === 'snack') {
          goal = null; onBack = true; backGoal = 1;
          // ride the surface (or wherever it is, while it snacks lower down), sculling lazily
          const fy = J.mode === 'float' ? surf : J.pos.y;
          J.vel.y += ((fy - J.pos.y) * 2.2 - J.vel.y * 1.6) * dt;
          J.vel.x += (J.face * 0.07 * S - J.vel.x) * 0.8 * dt;
          kickGoal = 0.22;
          if (J.mode === 'float') {
            doraGoal = clapT < 1.3 ? 'belly' : 'held'; nibbleOK = J.back > 0.85;
            floatT -= dt;
            if (floatT <= 0) { J.mode = 'glide'; legs = Math.floor(rand(1, 4)); pickTarget(world, S); }
          } else {
            snackT += dt; doraGoal = 'tucked';
            if (snackT > 2.1 && J.held) {
              events.push({ type: 'eat', sugar: J.held });
              J.held = null; happyAge = 0; J.excite = 1; clapT = -0.3; kick(-0.6);
              events.push({ type: 'happy' });
              J.mode = 'float'; floatT = rand(3, 5);
            }
          }
        }
        if (world.auto && J.t > J.stateDur && J.mode !== 'snack') setState('return');
      }
      if (J.state === 'return') {
        goal = goalV.copy(seatV); goal.y += 0.9 * S;
        if (travel) goal.set(travel * (world.hw + 4 * S), clamp(J.pos.y + 0.3 * S, world.floorY + 1.4 * S, world.hh - 1.3 * S), 0);
        cruise = 1.15 * S * Math.sqrt(Math.max(E, 0.6));
        const d = J.pos.distanceTo(goal);
        if (!travel && d < 0.55 * S && J.vel.length() < 0.9 * S) { landH = Math.max(0.2 * S, J.pos.y - seatV.y); setState('land'); }
      }
      if (J.state === 'chase') { cruise = 1.8 * S * Math.sqrt(Math.max(E, 0.6)); J.excite += (1 - J.excite) * (1 - Math.exp(-dt * 3)); arrive = 0.6 * S; }
      if (backHold > 0 && J.state !== 'chase' && J.state !== 'return') { backGoal = 1; onBack = true; if (J.mode === 'glide' || J.mode === 'rise') goal = null; }

      vd.set(0, 0, 0);
      let need = 0;
      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); d.z = 0; const dist = d.length();
        if (dist > 1e-5) d.multiplyScalar(1 / dist);
        const m = 1.4 * S;
        if (!loose) d.x += (smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x)) * 1.2;
        if (d.lengthSq() > 1e-6) d.normalize();
        vd.copy(d).multiplyScalar(cruise * smooth(0, arrive, dist));
        if (Math.abs(d.x) > 0.3 && dist > 0.5 * S) J.face = Math.sign(d.x);
        // paws out as it closes in on the sugar
        if (J.state === 'chase') reachGoal = 1 - smooth(0.5 * S, 1.4 * S, dist);
        acc.copy(vd).sub(J.vel);
        need = acc.length() / Math.max(cruise, 0.2 * S);
        // sleek glides: a bout of paddling builds speed, then it coasts on it (hysteresis on speed)
        const spd = J.vel.length();
        if (spd < 0.5 * cruise || need > 0.9) stroking = true; else if (spd > 0.74 * cruise && need < 0.5) stroking = false;
        kickGoal = stroking ? clamp(0.55 + 0.6 * need, 0.55, 1) : 0.1;
        // each hind-foot stroke is a little surge (two per cycle, left then right)
        const pulse = 0.5 + 0.5 * Math.sin(2 * J.paddle);
        if (Math.sign(vd.x) !== J.face && Math.abs(vd.x) > 0.1 * S) acc.x *= 0.5; // no fast backing up
        acc.multiplyScalar(0.3 + 2.8 * pulse * J.kick);
        const aMax = (J.state === 'chase' ? 3.0 : 1.7) * S;
        if (acc.length() > aMax) acc.setLength(aMax);
        J.vel.addScaledVector(acc, dt);
        // a sleek swimmer: mostly level, the nose follows the climb
        pitchGoal = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.4 * S) * 0.9, -0.6, 0.6);
      } else if (!onBack) {
        vd.set(0.06 * S * Math.sin(clock * 0.5), 0.05 * S * Math.sin(clock * 0.8 + 1), 0);
        J.vel.lerp(vd, 1 - Math.exp(-dt * 0.8));
      }
      physics(dt, world, S, onBack && !goal);

      // the catch: paws (just ahead of the chest) close round the sugar, then it rolls over to snack
      if (J.state === 'chase' && sugar) {
        tmp.set(J.pos.x + J.face * 0.5 * S, J.pos.y - 0.05 * S, 0);
        if (sugar.pos.distanceTo(tmp) < 0.42 * S && world.hold?.(sugar)) {
          J.held = sugar; snackT = 0; events.push({ type: 'catch', sugar });
          setState('swim', rand(16, 26)); J.mode = 'snack'; kick(-0.5);
        }
      }
    }

    /* ---------- the roll: belly-down ↔ on its back, and the happy spin ---------- */
    J.backV = springV(J.back, J.backV, backGoal, 6.5, 0.82, dt); J.back += J.backV * dt;
    const isBack = J.back > 0.5;
    if (isBack !== wasBack && free()) events.push({ type: 'roll' });
    wasBack = isBack;
    J.spinV = springV(J.spin, J.spinV, spinGoal, 5.2, 0.8, dt); J.spin += J.spinV * dt;
    if (spinGoal >= TAU && Math.abs(J.spin - spinGoal) < 0.02 && Math.abs(J.spinV) < 0.05) { spinGoal -= TAU; J.spin -= TAU; }

    /* ---------- facing ---------- */
    J.faceSV = springV(J.faceS, J.faceSV, J.face, 3.0, 0.9, dt); J.faceS = clamp(J.faceS + J.faceSV * dt, -1.05, 1.05);
    pitchGoal = THREE.MathUtils.lerp(pitchGoal + 0.05 * Math.sin(2 * J.paddle) * J.kick, 0.12 + 0.06 * J.nibble, clamp(J.back, 0, 1));
    J.pitchV = springV(J.pitch, J.pitchV, pitchGoal, 3.0, 0.85, dt); J.pitch += J.pitchV * dt;

    /* ---------- paddling ---------- */
    J.kick += (kickGoal - J.kick) * (1 - Math.exp(-dt * 3));
    const pRate = J.back > 0.5 ? 2.2 + 1.5 * J.kick : 3.2 + 5.5 * J.kick;
    const before = Math.sin(2 * J.paddle);
    J.paddle += dt * pRate * Math.sqrt(Math.max(E, 0.5));
    if (before < 0.95 && Math.sin(2 * J.paddle) >= 0.95 && J.kick > 0.55 && free() && J.back < 0.3) events.push({ type: 'stroke' });

    /* ---------- surface bob ---------- */
    const atSurface = free() && J.back > 0.5 && J.mode === 'float';
    J.bob = S * (atSurface ? 0.028 * Math.sin(clock * 1.5) + 0.01 * Math.sin(clock * 2.7 + 1) : 0.012 * Math.sin(clock * 1.2) * (J.state === 'home' ? 0.3 : 1));
    J.wobble = (atSurface ? 0.06 * Math.sin(clock * 1.1 + 0.5) : 0) + (J.state === 'home' ? 0.02 * Math.sin(clock * 0.7) : 0);

    /* ---------- snack: the dorayaki, nibbling ---------- */
    J.dora = doraGoal;
    let nibGoal = 0;
    if (J.mode === 'snack' && J.held && free()) { nibGoal = smooth(0.25, 0.7, snackT); boutT = 0; boutDur = 9; }
    else if (nibbleOK && J.dora === 'held') {
      nibT -= dt;
      if (nibT <= 0 && boutT > boutDur) { boutT = 0; boutDur = rand(1.3, 2.2); nibT = rand(2.5, 6); }
    } else nibT = Math.max(nibT, 1.2);
    boutT += dt;
    if (boutT < boutDur && (nibbleOK || J.mode === 'snack')) nibGoal = Math.max(nibGoal, 1 - smooth(boutDur - 0.3, boutDur, boutT));
    J.nibble += (nibGoal - J.nibble) * (1 - Math.exp(-dt * (nibGoal > J.nibble ? 6 : 4)));
    const chewPh = clock * 3.4 * TAU / 2;
    J.chew = J.nibble > 0.4 ? 0.5 - 0.5 * Math.cos(chewPh * 2) : 0;
    if (J.chew > 0.9 && lastChew <= 0.9 && Math.random() < 0.35) events.push({ type: 'nibble' });
    lastChew = J.chew;

    /* ---------- clap: three pats of the paws on the tummy ---------- */
    const CL = 1.3;
    if (clapT >= 0 && clapT < CL && J.back > 0.6) {
      const env = smooth(0, 0.12, clapT) * (1 - smooth(CL - 0.2, CL, clapT));
      const before2 = J.clap;
      J.clap = env * (0.5 - 0.5 * Math.cos(TAU * clapT / 0.42));
      if (before2 < 0.85 && J.clap >= 0.85) events.push({ type: 'clap' });
    } else J.clap *= Math.exp(-dt * 10);

    J.reach += (reachGoal - J.reach) * (1 - Math.exp(-dt * 6));
    const wrapGoal = J.state === 'home' && J.sleepy > 0.55 ? 1 : 0;
    J.wrap += (wrapGoal - J.wrap) * (1 - Math.exp(-dt * (wrapGoal > J.wrap ? 0.45 : 2.5)));

    /* happy wiggle: a little roll spring */
    wig.v += (-wig.a * 70 - wig.v * 5) * dt; wig.a += wig.v * dt;
    J.wiggle = clamp(wig.a, -0.35, 0.35) * Math.exp(-Math.max(0, happyAge - 1.2) * 2);

    /* body squash */
    J.squashV += (-(J.squash - J.squashRest) * 60 - J.squashV * 5.5) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.82 || J.squash > 1.18) { J.squash = clamp(J.squash, 0.82, 1.18); J.squashV *= 0.5; }
    J.excite += (0 - J.excite) * (1 - Math.exp(-dt * 0.8));
    J.happyAge = happyAge; J.leaving = !!travel; J.coming = loose && !travel;

    const out = events; events = [];
    return out;
  }

  return {
    J, step, launch, goHome, happy, leave, arrive, dropHeld,
    placeAt: (p) => { J.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; },
  };
}
