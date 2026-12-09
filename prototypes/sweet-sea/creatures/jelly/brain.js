// brain.js: the jelly's behaviour and swimming physics (owner: motion agent).
// Pure simulation: knows nothing about meshes. main.js reads the output fields on J every frame
// and reacts to the events step() returns.
//
// Motion model (reference: moon jellies, Aurelia):
// - Swimming is a series of discrete beats: a quick contraction (the only time it pushes), a slow
//   floaty recovery, then a glide of varying length. Every beat varies a little in length and
//   strength; cruising has rest glides and the odd long pause, chasing beats fast with no glide.
// - Water: momentum with linear + quadratic drag, a little extra drag while the bell refills,
//   gentle negative buoyancy so it sinks softly between beats.
// - Steering: the bell turns on a damped spring (faster during the power stroke) and thrust goes
//   along the bell axis, so the bell top leads and paths bend into arcs. Near a goal it relaxes
//   upright instead of hunting. Goals below are reached by relaxing and drifting down.
// - Wander: a target that roams the open area along a smooth noise curve; now and then a curious
//   pause (no beats, looks around, sinks a touch) or a little loop. Screen edges push softly and
//   bend the heading away before the jelly gets there.
// - Launch: crouch into the cupcake (anticipation), then pop with a big contraction. Landing: a
//   spring that starts from the current velocity, eases down onto the seat, touches down with a
//   soft squash and a small overshoot that settles.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นั่งอยู่บ้าน', launch: 'กระโดดออกจากบ้าน', swim: 'ว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  return: 'กำลังว่ายกลับบ้าน', land: 'ลงนั่งที่บ้าน', leave: 'ว่ายไปเที่ยวที่อื่น',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
// damped spring step (semi-implicit Euler): returns the new velocity; caller integrates position
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

// one beat: quick contraction (fraction k of the beat), then a slow recovery that is fast at
// first and lingers at the end (the bell floats open)
function beatCurve(x, k) {
  if (x <= 0 || x >= 1) return 0;
  if (x < k) { const u = x / k; return u * u * (3 - 2 * u); }
  const y = (x - k) / (1 - k);
  return 0.5 * (1 + Math.cos(Math.PI * Math.pow(y, 0.75)));
}

/**
 * world (given every step):
 *   size, energy, auto        settings (size scales every distance)
 *   seat(): Vector3           where the jelly's origin sits when home (moves with the cupcake squash)
 *   floorY                    lowest y the jelly may swim to
 *   hw, hh                    half screen size in world units
 *   sugars: [{pos: Vector3, eaten: bool}]
 *   pointer: {active, pos: Vector3}
 * output on J (read by main.js):
 *   pos, vel, tilt (roll in the screen plane, rad), yaw (rad, includes the happy wiggle),
 *   pulse (0 relaxed .. 1 squeezed), phase (0..1 through the current beat; holds 0 while gliding
 *   between beats), lag {x,y} (velocity in the jelly's local frame, smoothed, for trailing
 *   tentacles), squash (1 = rest, <1 squashed, >1 stretched), state
 *   added (optional to use):
 *   glide (0..1)    1 while coasting between beats, eases to 0 as a beat starts (tentacles can
 *                   stream out / relax more while gliding)
 *   excite (0..1)   smoothed arousal: ~0 at home, ~0.3 cruising, 1 chasing or just after a happy
 *   curious (0..1)  eases to 1 during a curious pause in the wander (good moment to look around)
 *   crouch (0..1)   anticipation before the launch pop (already folded into squash and pos)
 * events returned by step(): {type: 'state', state} | {type: 'pulse', pos, strength} | {type: 'eat', sugar}
 *   | {type: 'happy'} | {type: 'cupBump', amount}
 *   added: {type: 'crouch'} launch anticipation starts (the pop follows ~0.3 s later with a
 *   'cupBump' and a strong 'pulse') | {type: 'touchdown'} the jelly settles onto the seat
 *   | {type: 'curious'} a curious pause starts while wandering
 *   'pulse' now fires at the peak of each swimming contraction; strength ~0.4..1.2.
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: 3.5,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    tilt: 0, tiltV: 0, yawBase: 0, yawV: 0, yaw: 0, phase: 0, pulse: 0,
    squash: 1, squashV: 0, squashRest: 1, homeCall: false,
    target: new THREE.Vector3(), lag: { x: 0, y: 0 },
    glide: 1, excite: 0, curious: 0, crouch: 0,
  };
  let events = [];
  let W = null;
  const tmp = new THREE.Vector3(), goalV = new THREE.Vector3(), seatV = new THREE.Vector3(), seatSoft = new THREE.Vector3();
  // the seat as the jelly rides it: follows the cupcake's bounce on a stiff spring, so a cup bump
  // lifts the soft body with a hint of lag instead of jolting it
  let seatY = null, seatYV = 0;
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();

  // beat engine
  const B = { on: false, t: 0, dur: 3.6, k: 0.3, amp: 0.25, push: 0, glide: 0, peaked: false, prevC: 0 };
  // happy wiggle: a quick shimmy from side to side with a rock of the bell, the face kept toward you
  // (a full spin would show its back); repeated clicks make it a bit bigger, up to a cap
  const spin = { t: 9, amp: 0 };
  // wander
  const wander = { mode: 'drift', t: 0, next: rand(7, 12), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)], nt: rand(0, 100), loopC: new THREE.Vector3(), loopA: 0, loopDir: 1 };
  // launch
  let popped = false, fromSeat = true;
  // land
  let landH = 0;

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };

  function startBeat(dur, k, amp, push) {
    B.on = true; B.t = 0; B.dur = dur; B.k = k; B.amp = amp; B.push = push; B.peaked = false;
  }

  function launch() {
    J.homeCall = false; if (J.state === 'leave') { travel = 0; free = false; setState('swim', 20 + Math.random() * 15); return; }
    if (J.state !== 'home' && J.state !== 'land') { if (J.state === 'return') setState('swim', 20 + Math.random() * 15); return; }
    fromSeat = J.state === 'home'; popped = false;
    setState('launch');
    if (fromSeat) events.push({ type: 'crouch' });
  }
  function goHome() {
    if (J.state === 'home' || J.state === 'land') { kick(-1.1); return; }
    // called during the launch crouch (before the pop): just settle back down
    if (J.state === 'launch' && fromSeat && !popped) { J.crouch = 0; J.squashRest = 1; setState('home', 8 + Math.random() * 10); return; }
    J.homeCall = true; setState('return');
  }
  // visits: travel = ±1 while it swims off screen on that side (leave), free = side walls off while
  // it is outside the screen (leaving, or just come in from the edge); entry = an arrival to start
  let travel = 0, free = false, entry = null;
  function leave(dir) {
    travel = dir || 1; J.homeCall = false; free = true;
    if (J.state === 'home' || J.state === 'land') { launch(); travel = dir || 1; }
    else if (J.state !== 'launch') setState('leave');
  }
  function arrive(dir, fromEdge) {
    travel = 0;
    if (fromEdge) entry = dir || 1; // placed on the next step (it needs the screen size)
    goHome();
  }
  let clock = 0, lastHappy = -9;
  function happy() {
    // repeated clicks: the wiggle grows a little (capped), smaller squashes, no extra hops
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    spin.amp = Math.min(1.35, (spin.t < 1.3 ? spin.amp : 0) + (spam ? 0.25 : 1)); spin.t = 0;
    kick(spam ? -0.6 : -1.6); J.excite = 1;
    if (!spam && J.state !== 'home' && J.state !== 'land' && J.state !== 'launch') {
      if (!B.on || (B.t / B.dur > 0.6 && B.prevC < 0.06)) startBeat(0.9, 0.22, 0.9, 0.8); // a little joyful hop
    }
    events.push({ type: 'happy' });
  }

  // smooth noise in [-1, 1]: a few incommensurate sines with per-jelly phases (cheap, no alloc)
  const n1 = (t) => (0.55 * Math.sin(t * 0.31 + wander.ph[0]) + 0.3 * Math.sin(t * 0.83 + wander.ph[1]) + 0.15 * Math.sin(t * 1.71 + wander.ph[2]));
  const n2 = (t) => (0.55 * Math.sin(t * 0.23 + wander.ph[3]) + 0.3 * Math.sin(t * 0.67 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.37 + wander.ph[1] * 0.7));

  // the open area the wander keeps to (shrinks gracefully when the jelly is big)
  function openArea(w, S) {
    const x0 = -w.hw + 1.6 * S, x1 = w.hw - 1.6 * S;
    const y0 = Math.max(w.floorY + 1.3 * S, -w.hh * 0.35), y1 = w.hh - 1.3 * S;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }

  function updateWander(dt, w, S, E) {
    const A = openArea(w, S);
    wander.t += dt;
    if (wander.mode === 'drift') {
      wander.nt += dt * 0.75 * E;
      J.target.set(A.cx + A.rx * clamp(1.3 * n1(wander.nt), -1, 1), A.cy + A.ry * clamp(1.3 * n2(wander.nt), -1, 1), 0);
      if (wander.t > wander.next) {
        const r = Math.random();
        wander.t = 0;
        if (r < 0.3) { wander.mode = 'pause'; wander.next = rand(1.6, 3.2) / Math.sqrt(E); events.push({ type: 'curious' }); }
        else if (r < 0.5) {
          wander.mode = 'loop'; wander.loopDir = Math.random() < 0.5 ? -1 : 1; wander.next = rand(4.5, 6) / Math.sqrt(E);
          // circle centred a little ahead of the bell, kept inside the open area
          wander.loopC.set(J.pos.x - Math.sin(J.tilt) * 0.9 * S, J.pos.y + Math.cos(J.tilt) * 0.9 * S, 0);
          wander.loopC.x = clamp(wander.loopC.x, A.cx - A.rx, A.cx + A.rx); wander.loopC.y = clamp(wander.loopC.y, A.cy - A.ry, A.cy + A.ry);
          wander.loopA = Math.atan2(J.pos.y - wander.loopC.y, J.pos.x - wander.loopC.x);
        } else wander.next = rand(6, 11);
      }
    } else if (wander.mode === 'pause') {
      wander.nt += dt * 0.1;
      J.target.copy(J.pos);
      if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(7, 13); }
    } else { // loop
      wander.loopA += wander.loopDir * dt * TAU / (wander.next * 1.1);
      const R = 1.1 * S;
      J.target.set(wander.loopC.x + Math.cos(wander.loopA + wander.loopDir * 1.2) * R, wander.loopC.y + Math.sin(wander.loopA + wander.loopDir * 1.2) * R, 0);
      if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(7, 12); }
    }
    dockSafe(w, J.target); // never behind the dock
    return wander.mode;
  }

  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  // water: linear + quadratic drag, a little extra while the bell refills, gentle sinking; soft
  // walls whose push grows smoothly, then a hard stop just off screen
  function swimPhysics(dt, world, S) {
    const spd = J.vel.length() / S;
    const refill = B.on && B.t / B.dur > B.k ? 0.35 : 0;
    J.vel.multiplyScalar(Math.exp(-dt * (0.75 + 0.45 * spd + refill)));
    J.vel.y -= 0.2 * S * dt;
    if (travel && (J.state === 'leave' || J.state === 'launch')) {
      // leaving: head out at once; drift the wrong way is braked and a soft current carries it off
      if (J.vel.x * travel < 0) J.vel.x *= Math.exp(-dt * 6);
      J.vel.x += travel * 0.9 * S * dt;
    }
    const m = 0.9 * S;
    if (!free) J.vel.x += (smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x)) * 3.0 * S * dt;
    J.vel.y -= smooth(m, 0, world.hh - J.pos.y) * 3.0 * S * dt;
    J.vel.y += smooth(0.6 * S, -0.2 * S, J.pos.y - world.floorY) * 3.0 * S * dt;
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.3 * S;
    if (!free && J.pos.x < -world.hw + lim) { J.pos.x = -world.hw + lim; J.vel.x = Math.max(0, J.vel.x); }
    if (!free && J.pos.x > world.hw - lim) { J.pos.x = world.hw - lim; J.vel.x = Math.min(0, J.vel.x); }
    if (J.pos.y > world.hh - lim) { J.pos.y = world.hh - lim; J.vel.y = Math.min(0, J.vel.y); }
    if (J.pos.y < world.floorY - 0.3 * S) { J.pos.y = world.floorY - 0.3 * S; J.vel.y = Math.max(0, J.vel.y); }
  }

  function step(dt, world) {
    clock += dt;
    W = world;
    const S = world.size, E = world.energy;
    J.t += dt;
    seatV.copy(world.seat());
    if (seatY === null) seatY = seatV.y;
    if (entry) {
      // come in from just off screen on that side, a little above the homes, already swimming inward
      J.pos.set(entry * (world.hw + 1.3 * S), clamp(seatV.y + 2.4 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      J.vel.set(-entry * 0.9 * S, 0.1 * S, 0); J.tilt = J.tiltV = 0; J.yawBase = -entry * 0.3;
      free = true; entry = null; J.homeCall = true; setState('return');
    }
    if (free && !travel && Math.abs(J.pos.x) < world.hw - 0.9 * S) free = false; // back inside the screen
    seatYV = springV(seatY, seatYV, seatV.y, 16, 0.75, dt); seatY += seatYV * dt;
    seatSoft.set(seatV.x, seatY, seatV.z);

    let thrust = 0; // multiplier for the beat's push (0 = no swimming)
    let desiredTilt = 0, tiltW = 2.2, desiredYaw = 0;
    let exciteGoal = 0, curiousGoal = 0;
    let beatPlan = null; // what the next beat should look like: [dur, k, amp, push, glideMin, glideMax]
    let holdBeat = false; // keep gliding (e.g. drifting down toward a goal below)

    if (J.state === 'home') {
      // breathe on the seat; any offset left from the landing settles on a soft spring
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 7, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 7, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      J.pos.copy(seatSoft).add(homeOff); J.vel.copy(homeOffV);
      desiredTilt = 0.025 * n1(J.t * 0.7 + 3); tiltW = 3;
      beatPlan = [rand(3.2, 4.2), 0.34, rand(0.2, 0.3), 0, 0, 0.4];
      J.squashRest = 1;
      if (world.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.7;
      if (fromSeat && !popped) {
        // anticipation: sink into the cream, squash down, bell relaxes open
        const k = smooth(0, 0.3, J.t);
        J.crouch = k; J.squashRest = 1 - 0.16 * k;
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        J.pos.copy(seatSoft).add(homeOff); J.pos.y -= 0.06 * S * k; J.vel.set(0, 0, 0);
        desiredTilt = -0.06 * k; tiltW = 5;
      }
      if (!popped && (!fromSeat || J.t > 0.32)) {
        // the pop: a big fast contraction does the pushing, the stretch springs out of the crouch
        popped = true; J.t = 0;
        J.crouch = 0; J.squashRest = 1; kick(2.6);
        startBeat(1.05 / Math.sqrt(E), 0.17, 1, 2.0 * Math.sqrt(E));
        if (fromSeat) events.push({ type: 'cupBump', amount: 1.6 });
      }
      if (popped) {
        thrust = 1; desiredTilt = travel ? -0.5 * travel : 0.32; holdBeat = true; // leaving: lean toward the way out
        swimPhysics(dt, world, S);
        tiltW = 3.2;
        if (J.t > 0.95) { if (travel) setState('leave'); else { setState('swim', 22 + Math.random() * 16); wander.mode = 'drift'; wander.t = 0; } }
      }
    } else if (J.state === 'land') {
      // a spring onto a target that eases from hovering above the seat down to the seat
      const k = smooth(0, 1.4, J.t);
      const tx = seatV.x, ty = seatV.y + landH * (1 - k);
      J.vel.x = springV(J.pos.x, J.vel.x, tx, 4.2, 0.85, dt);
      J.vel.y = springV(J.pos.y, J.vel.y, ty, 4.2 + 1.5 * k, 0.8, dt);
      J.pos.addScaledVector(J.vel, dt);
      desiredTilt = clamp(-J.vel.x * 0.25 / S, -0.3, 0.3); tiltW = 3;
      J.squashRest = 1 - 0.04 * k; // bell relaxes as it nears the seat
      beatPlan = [rand(2.6, 3.2), 0.3, 0.35, 0, 0.2, 0.5];
      const near = J.pos.distanceTo(seatV) < 0.05 * S;
      if ((k >= 1 && near) || J.t > 2.6) {
        J.homeCall = false;
        homeOff.copy(J.pos).sub(seatSoft); homeOffV.copy(J.vel);
        const vy = Math.max(0, -J.vel.y / S);
        kick(-(0.9 + 1.4 * vy)); J.squashRest = 1;
        events.push({ type: 'cupBump', amount: 0.6 + 0.5 * vy }, { type: 'touchdown' });
        setState('home', 8 + Math.random() * 10);
      }
    } else {
      // free swimming: swim / chase / return
      let goal = null;
      const sugar = travel ? null : nearestSugar(world.sugars);
      if (J.state === 'leave') {
        // off to visit someone: swim with intent toward the edge, rising a touch
        goal = goalV.set(travel * (world.hw + 3 * S), clamp(J.pos.y + 0.6 * S, world.floorY + 1.6 * S, world.hh - 1.2 * S), 0);
        exciteGoal = 0.4;
      }
      if (sugar && !J.homeCall) { if (J.state !== 'chase') setState('chase'); goal = sugar.pos; }
      else if (J.state === 'chase') { setState('swim', 14 + Math.random() * 10); wander.mode = 'drift'; wander.t = 0; }
      if (J.state === 'swim') {
        const mode = updateWander(dt, world, S, E);
        goal = J.target;
        exciteGoal = 0.3;
        if (mode === 'pause') { holdBeat = true; curiousGoal = 1; exciteGoal = 0.2; goal = null; }
        if (world.auto && J.t > J.stateDur) setState('return');
      }
      if (J.state === 'return') {
        goal = goalV.copy(seatV); goal.y += 0.75 * S;
        exciteGoal = 0.25;
        const d = J.pos.distanceTo(goal);
        if (d < 0.7 * S && J.vel.length() < 1.1 * S) { landH = Math.max(0.2 * S, J.pos.y - seatV.y); setState('land'); }
      }
      if (J.state === 'chase') exciteGoal = 1;

      // beat style for the current intent
      // (energy sets the pace; a sleepy jelly still perks up for sugar and for going home)
      const Ee = J.state === 'swim' ? E : Math.max(E, 0.5 + 0.5 * E), sE = Math.sqrt(Ee);
      if (J.state === 'chase') beatPlan = [rand(0.8, 0.95) / Ee, 0.24, rand(0.9, 1), 1.8 * sE, 0.0, 0.1 / Ee];
      else if (J.state === 'return' || J.state === 'leave') beatPlan = [rand(1.2, 1.5) / Ee, 0.26, rand(0.8, 0.95), 1.15 * sE, 0.1 / Ee, 0.45 / Ee];
      else beatPlan = [rand(1.35, 1.75) / Ee, 0.28, rand(0.65, 0.95), 0.95 * sE, 0.15 / Ee, (Math.random() < 0.12 ? 2.0 : 0.85) / Ee];

      thrust = 1;
      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); const dist = d.length();
        if (dist > 1e-5) d.multiplyScalar(1 / dist);
        // soft edge avoidance: bend the heading away from walls before getting there
        const m = 1.6 * S;
        const bx = free ? 0 : smooth(m, 0, J.pos.x + world.hw) - smooth(m, 0, world.hw - J.pos.x);
        const chasing = J.state === 'chase';
        const by = (J.state === 'swim' ? smooth(m, 0, J.pos.y - world.floorY) * 0.6 : 0) - smooth(m, 0, world.hh - J.pos.y);
        d.x += bx * 1.4; d.y += by * 1.4; d.normalize();
        // swim towards goals that are level or above; relax and drift down to goals below
        // (an eager chase will also swim sideways-down, the bell tipped further over)
        const returning = J.state === 'return' || J.state === 'leave';
        const up = chasing ? smooth(-0.8, -0.45, d.y) : returning ? smooth(-0.7, -0.3, d.y) : smooth(-0.5, -0.1, d.y);
        const maxTilt = chasing ? 1.15 : returning ? 1.0 : 0.8;
        const swimTilt = clamp(Math.atan2(-d.x, Math.max(chasing ? 0.15 : 0.4, d.y)), -maxTilt, maxTilt);
        const leanTilt = clamp(-d.x * 0.55, -0.5, 0.5);
        desiredTilt = up * swimTilt + (1 - up) * leanTilt;
        thrust *= 0.15 + 0.85 * up;
        if (up < 0.5 && !chasing) holdBeat = true;
        const sink = (1 - up) * (chasing ? 2.8 : returning ? 1.8 : 1.1) * S;
        J.vel.x += d.x * sink * dt; J.vel.y += d.y * sink * dt;
        // close to the goal: settle upright and ease off instead of hunting around it
        const near = smooth(0, 1.3 * S, dist);
        desiredTilt *= 0.35 + 0.65 * near;
        thrust *= 0.4 + 0.6 * near;
        if (chasing && dist < 1.3 * S) { // reach for the sugar with the tentacles
          const a = (1 - dist / (1.3 * S)) * 1.8 * S;
          J.vel.x += d.x * a * dt; J.vel.y += d.y * a * dt;
        }
        if (J.state === 'swim' && dist < 0.8 * S && wander.mode === 'drift') wander.nt += dt * 0.8; // move the wander target on
      } else {
        desiredTilt = 0.08 * n1(J.t * 0.9); // pause: hang upright, swaying a touch
        desiredYaw = 0.35 * n2(J.t * 0.6 + 7);
      }
      tiltW = 1.6 + 2.0 * J.pulse; // the bell turns most during the power stroke
      swimPhysics(dt, world, S);

      if (J.state === 'chase')
        for (const s of world.sugars) if (!s.eaten && s.pos.distanceTo(J.pos) < 0.5 * S) { s.eaten = true; events.push({ type: 'eat', sugar: s }); happy(); }
    }

    // ---------- beats ----------
    if (B.on) {
      B.t += dt;
      const x = B.t / B.dur;
      if (x >= 1) {
        B.on = false; J.phase = 0;
        B.glide = beatPlan ? rand(beatPlan[4], beatPlan[5]) : 0;
      } else J.phase = x;
    } else {
      B.glide -= dt;
      if (B.glide <= 0 && !holdBeat && beatPlan) startBeat(beatPlan[0], beatPlan[1], beatPlan[2], beatPlan[3]);
    }
    const c = B.on ? beatCurve(B.t / B.dur, B.k) * B.amp : 0;
    const dc = Math.max(0, c - B.prevC); B.prevC = c;
    if (thrust > 0 && B.push > 0 && dc > 0) {
      const axis = tmp.set(-Math.sin(J.tilt), Math.cos(J.tilt), 0);
      J.vel.addScaledVector(axis, dc * 1.9 * B.push * thrust * S);
    }
    if (B.on && !B.peaked && B.t / B.dur >= B.k) {
      B.peaked = true;
      if (B.push > 0 && J.state !== 'home' && J.state !== 'land') events.push({ type: 'pulse', pos: J.pos.clone(), strength: Math.min(1.2, B.amp * B.push * Math.max(0.3, thrust)) });
    }
    J.pulse = c;
    J.glide += ((B.on ? 0 : 1) - J.glide) * (1 - Math.exp(-dt * (B.on ? 8 : 2.5)));

    // ---------- body springs ----------
    J.squashV += (-(J.squash - J.squashRest) * 38 - J.squashV * 4.4) * dt; J.squash += J.squashV * dt;
    if (J.squash < 0.65 || J.squash > 1.35) { J.squash = clamp(J.squash, 0.65, 1.35); J.squashV *= 0.5; } // many quick clicks
    J.tiltV = springV(J.tilt, J.tiltV, desiredTilt, tiltW, 0.9, dt);
    J.tiltV = clamp(J.tiltV, -1.8, 1.8);
    J.tilt += J.tiltV * dt;
    if (J.state !== 'home' && J.state !== 'land' && desiredYaw === 0) desiredYaw = clamp(J.vel.x * 0.35 / S, -0.55, 0.55);
    J.yawV = springV(J.yawBase, J.yawV, desiredYaw, 2.4, 0.85, dt);
    J.yawBase += J.yawV * dt;

    // tentacle lag: velocity in the jelly's local frame, smoothed
    const cs = Math.cos(-J.tilt), sn = Math.sin(-J.tilt);
    const lx = clamp((J.vel.x * cs - J.vel.y * sn) / S, -1.2, 1.2);
    const ly = clamp((J.vel.x * sn + J.vel.y * cs) / S, -1.2, 1.2);
    J.lag.x += (lx - J.lag.x) * (1 - Math.exp(-dt * 3));
    J.lag.y += (ly - J.lag.y) * (1 - Math.exp(-dt * 3));

    // happy wiggle on top of the steering yaw: it turns to face you and shimmies, the bell rocking
    spin.t += dt;
    const env = smooth(0, 0.12, spin.t) * (1 - smooth(0.95, 1.45, spin.t));
    const wig = Math.sin(spin.t * 15) * env * Math.min(1, spin.amp);
    J.yaw = J.yawBase * (1 - 0.8 * env) + 0.38 * wig;
    J.happyTilt = 0.16 * Math.sin(spin.t * 15 + 0.9) * env * Math.min(1, spin.amp);
    J.spin = 0; // (no spin any more: face.js keeps its gaze)

    J.excite += (exciteGoal - J.excite) * (1 - Math.exp(-dt * (exciteGoal > J.excite ? 3 : 0.8)));
    J.curious += (curiousGoal - J.curious) * (1 - Math.exp(-dt * 2));

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, happy, setState, leave, arrive, placeAt: (p) => { J.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; } };
}
