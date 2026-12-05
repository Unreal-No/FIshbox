// brain.js: the jelly's behaviour and swimming physics (owner: motion agent).
// Pure simulation: knows nothing about meshes. main.js reads the output fields on J every frame
// and reacts to the events step() returns.
import * as THREE from 'three';

export const LABEL = {
  home: 'นั่งอยู่บ้าน', launch: 'กระโดดออกจากบ้าน', swim: 'ว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  return: 'กำลังว่ายกลับบ้าน', land: 'ลงนั่งที่บ้าน',
};

// pulse curve: quick squeeze, slow relax
function pulseCurve(p) {
  if (p < 0.24) { const x = p / 0.24; return x * x * (3 - 2 * x); }
  const x = (p - 0.24) / 0.76; return 1 - x * x * (3 - 2 * x);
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
 *   pos, vel, tilt (roll in the screen plane, rad), yaw (rad, includes the happy spin),
 *   pulse (0 relaxed .. 1 squeezed), phase (0..1 of the pulse cycle), lag {x,y} (velocity in the
 *   jelly's local frame, smoothed, for trailing tentacles), squash (1 = rest, <1 squashed), state
 * events returned by step(): {type: 'state', state} | {type: 'pulse', pos} | {type: 'eat', sugar}
 *   | {type: 'happy'} | {type: 'cupBump', amount}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: 3.5,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    tilt: 0, yawBase: 0, yaw: 0, phase: 0, cPrev: 0, pulse: 0,
    squash: 1, squashV: 0, spin: 0, homeCall: false,
    target: new THREE.Vector3(), targetT: 0, landFrom: new THREE.Vector3(),
    lag: { x: 0, y: 0 },
  };
  let events = [];
  let W = null;
  const tmp = new THREE.Vector3();

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  const kick = (a) => { J.squashV += a; };

  function launch() {
    J.homeCall = false;
    if (J.state !== 'home' && J.state !== 'land') { if (J.state === 'return') setState('swim', 20 + Math.random() * 15); return; }
    const s = W?.size ?? 1;
    setState('launch'); J.vel.set(-0.6, 3.2, 0).multiplyScalar(s); kick(-2.2);
    events.push({ type: 'cupBump', amount: 1.6 }); J.phase = 0;
  }
  function goHome() {
    if (J.state === 'home' || J.state === 'land') { kick(-1.6); return; }
    J.homeCall = true; setState('return');
  }
  function happy() { J.spin = 1; kick(-2.5); events.push({ type: 'happy' }); }
  function newWander() {
    const m = 1.2 * W.size;
    J.target.set(THREE.MathUtils.randFloat(-W.hw + m, W.hw - m), THREE.MathUtils.randFloat(-W.hh * 0.25, W.hh - m), 0);
    J.targetT = 0;
  }

  function step(dt, world) {
    W = world;
    const S = world.size, E = world.energy;
    J.t += dt;

    J.squashV += (-(J.squash - 1) * 60 - J.squashV * 7) * dt; J.squash += J.squashV * dt;

    let period = 1.5 / E, amp = 1, thrust = 1.0 * E;
    let desiredTilt = 0;

    if (J.state === 'home') {
      period = 3.4; amp = 0.3; thrust = 0;
      J.pos.copy(world.seat()); J.vel.set(0, 0, 0);
      J.tilt *= Math.exp(-dt * 6); J.yawBase *= Math.exp(-dt * 4);
      if (world.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'land') {
      period = 3.4; amp = 0.3; thrust = 0;
      const k = Math.min(1, J.t / 0.9), e = k * k * (3 - 2 * k);
      J.pos.lerpVectors(J.landFrom, world.seat(), e); J.vel.set(0, 0, 0);
      J.tilt *= Math.exp(-dt * 6); J.yawBase *= Math.exp(-dt * 5);
      if (k >= 1) { J.homeCall = false; kick(-2.0); events.push({ type: 'cupBump', amount: 1.2 }); setState('home', 8 + Math.random() * 10); }
    } else {
      let goal;
      const sugar = world.sugars.filter((s) => !s.eaten).sort((a, b) => a.pos.distanceTo(J.pos) - b.pos.distanceTo(J.pos))[0];
      if (J.state === 'launch' && J.t > 0.7) { setState('swim', 22 + Math.random() * 16); newWander(); }
      if (sugar && J.state !== 'launch' && !J.homeCall) { if (J.state !== 'chase') setState('chase'); goal = sugar.pos; }
      else if (J.state === 'chase') { setState('swim', 14 + Math.random() * 10); newWander(); }
      if (J.state === 'swim') {
        J.targetT += dt;
        if (J.pos.distanceTo(J.target) < 0.8 * S || J.targetT > 7) newWander();
        goal = J.target;
        if (world.auto && J.t > J.stateDur) setState('return');
      }
      if (J.state === 'return') {
        goal = tmp.copy(world.seat()).add(new THREE.Vector3(0, 0.5 * S, 0));
        if (J.pos.distanceTo(goal) < 0.35 * S) { J.landFrom.copy(J.pos); setState('land'); }
      }
      if (J.state === 'chase') { period *= 0.8; thrust *= 1.25; }

      if (goal) {
        const d = tmp.copy(goal).sub(J.pos); const dist = d.length(); d.normalize();
        if (d.y > -0.35) desiredTilt = THREE.MathUtils.clamp(Math.atan2(-d.x, Math.max(0.25, d.y)), -1.0, 1.0);
        else { // goal below: relax and sink toward it, bell leaning a little
          desiredTilt = THREE.MathUtils.clamp(-d.x * 0.6, -0.6, 0.6); thrust *= 0.1;
          J.vel.addScaledVector(d, (J.state === 'chase' ? 2.4 : 1.2) * S * dt);
        }
        if (dist < 1.0 * S) thrust *= 0.6 + 0.4 * dist / S;
      }
      J.tilt += (desiredTilt - J.tilt) * (1 - Math.exp(-dt * 1.6));
      const desiredYaw = THREE.MathUtils.clamp(J.vel.x * 0.35 / S, -0.55, 0.55);
      J.yawBase += (desiredYaw - J.yawBase) * (1 - Math.exp(-dt * 2));

      J.vel.multiplyScalar(Math.exp(-dt * 1.25));
      J.vel.y -= 0.18 * S * dt;
      J.pos.addScaledVector(J.vel, dt);
      const m = 0.7 * S;
      if (J.pos.x < -world.hw + m) J.vel.x += (-world.hw + m - J.pos.x) * 8 * dt;
      if (J.pos.x > world.hw - m) J.vel.x -= (J.pos.x - world.hw + m) * 8 * dt;
      if (J.pos.y > world.hh - m) J.vel.y -= (J.pos.y - world.hh + m) * 8 * dt;
      if (J.pos.y < world.floorY) J.vel.y += (world.floorY - J.pos.y) * 8 * dt;

      // eat
      if (J.state === 'chase')
        for (const s of world.sugars) if (!s.eaten && s.pos.distanceTo(J.pos) < 0.5 * S) { s.eaten = true; events.push({ type: 'eat', sugar: s }); happy(); }
    }

    // pulse and thrust along the bell axis while it squeezes
    J.phase = (J.phase + dt / period) % 1;
    const c = pulseCurve(J.phase) * amp;
    const dc = Math.max(0, c - J.cPrev); J.cPrev = c;
    if (thrust > 0) {
      const axis = tmp.set(-Math.sin(J.tilt), Math.cos(J.tilt), 0);
      J.vel.addScaledVector(axis, dc * 1.9 * thrust * S);
      if (dc > 0 && J.phase > 0.2 && J.phase < 0.2 + dt / period + 1e-6)
        events.push({ type: 'pulse', pos: J.pos.clone() });
    }
    J.pulse = c;

    // tentacle lag: velocity in the jelly's local frame, smoothed
    const cs = Math.cos(-J.tilt), sn = Math.sin(-J.tilt);
    const lx = THREE.MathUtils.clamp((J.vel.x * cs - J.vel.y * sn) / S, -1.2, 1.2);
    const ly = THREE.MathUtils.clamp((J.vel.x * sn + J.vel.y * cs) / S, -1.2, 1.2);
    J.lag.x += (lx - J.lag.x) * (1 - Math.exp(-dt * 3));
    J.lag.y += (ly - J.lag.y) * (1 - Math.exp(-dt * 3));

    // happy spin on top of the steering yaw
    let spinYaw = 0;
    if (J.spin > 0) { J.spin = Math.max(0, J.spin - dt / 0.9); const k = 1 - J.spin; spinYaw = Math.PI * 2 * k * k * (3 - 2 * k); }
    J.yaw = J.yawBase + spinYaw;

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, happy, setState, placeAt: (p) => J.pos.copy(p) };
}
