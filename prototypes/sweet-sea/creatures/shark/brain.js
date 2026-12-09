// brain.js: the gummy shark's behaviour and swimming (pure simulation, knows nothing about meshes).
// index.js reads the output fields on J every frame and reacts to the events step() returns.
//
// Motion model (reference: small reef sharks, with a cute twist)
// - Momentum: the swim velocity eases toward heading × speed, so every change has inertia.
// - Heading turns on a damped spring with a capped turn rate, so paths are long smooth arcs; the
//   body banks and arches into the turn. A goal behind it is reached with a flat turn instead: it
//   slows, swings round through facing the viewer (yaw), curls its body into the turn and goes.
// - Tail: the tail-beat frequency and the sweep follow the speed (and spike when it accelerates);
//   coasting after a burst, the beat relaxes.
// - Patrol: long horizontal passes between far waypoints, now and then a playful speed burst, a
//   curious circle around the cursor (in the screen plane, banked), avoiding the others and the edges.
// - Sugar: an excited zoom, the mouth opening as it closes in, a happy chomp.
// - Click: a happy barrel roll. Home: draped over the donut (index.js blends into that pose by
//   J.hb); launch and landing cross-fade between the swim pose and the draped pose.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนเกาะโดนัท', launch: 'พุ่งออกจากบ้าน', swim: 'ว่ายลาดตระเวน', circle: 'ว่ายวนดูเคอร์เซอร์',
  chase: 'พุ่งไปงับเม็ดน้ำตาล', return: 'กำลังว่ายกลับบ้าน', land: 'ร่อนลงเกาะโดนัท', leave: 'ว่ายไปเที่ยวที่อื่น',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

/**
 * world: { size, energy, auto, hw, hh, floorY, sugars, pointer {active, pos}, others [{pos}], seat: Vector3 }
 * J (output):
 *   pos, vel            swim position / velocity (screen plane, z = 0)
 *   hb                  0 swimming .. 1 draped over the donut at home (blend to the seat pose)
 *   face                -1 facing left .. 1 facing right (yaw swings through the viewer in between)
 *   pitch, roll         visual pitch (nose up +) and roll (bank + barrel roll), rad
 *   wavePhase, waveAmp, waveK   the tail wave for the shader
 *   bendZ, bendY        body curvature: curl into a flat turn, arch into an in-plane turn
 *   mouth               0 closed smile .. 1 wide open (chomp)
 *   excite              0..1, crouch (0..1 before the launch pop), speed (units/s)
 * events: {type:'state', state} | {type:'happy'} | {type:'eat', sugar} | {type:'chomp'}
 *   | {type:'bump', amount} (donut) | {type:'burst'} (speed burst: bubbles) | {type:'touchdown'}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), hb: 1,
    head: 0, headV: 0, speed: 0, face: -1, faceV: 0, pitch: 0, roll: 0,
    wavePhase: 0, waveAmp: 0.02, waveK: 4.2, bendZ: 0, bendY: 0, mouth: 0, excite: 0, crouch: 0,
    turn: 0, homeCall: false, mode: 'patrol',
  };
  let events = [];
  const goal = new THREE.Vector3(), tmp = new THREE.Vector3(), dir = new THREE.Vector3();
  const spin = { a: 0, v: 0, target: 0 };
  const W = { wp: new THREE.Vector3(), wpT: 0, burstT: rand(5, 10), burst: 0, circleT: 0, circleCool: 4, circleDir: 1, circleR: 1.2 };
  let speedGoal = 0, facingGoal = -1, clock = 0, lastHappy = -9, pitchPrev = 0, mouthGoal = 0, chompT = 9, pop = false;
  let freq = 0.4, prevSpeed = 0, accel = 0;

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }

  // visits: travel = ±1 while it swims off screen that way; free = side walls off while it is outside
  // the screen (leaving, or just come in); entry = an arrival from that edge, placed on the next step
  let travel = 0, free = false, entry = 0;
  function leave(dir) {
    travel = dir || 1; free = true; J.homeCall = false;
    if (J.state === 'home') launch(); else if (J.state !== 'launch') setState('leave');
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function launch() {
    J.homeCall = false;
    if (J.state === 'leave') { travel = 0; free = false; setState('swim', rand(20, 34)); return; }
    if (J.state === 'return' || J.state === 'land') { setState('swim', rand(20, 34)); return; }
    if (J.state !== 'home') return;
    pop = false; setState('launch');
    events.push({ type: 'bump', amount: 0.4 });
  }
  function goHome() {
    if (J.state === 'home') { events.push({ type: 'bump', amount: 0.6 }); return; }
    if (J.state === 'launch' && !pop) { J.crouch = 0; setState('home', rand(8, 16)); return; }
    if (J.state === 'land') return;
    J.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    J.excite = 1;
    if (J.hb < 0.5) {
      // a barrel roll; repeated clicks queue at most a little more than one extra turn
      spin.target = Math.min(spin.target + TAU, spin.a + TAU * 1.25);
      if (!spam) { W.burst = Math.max(W.burst, 0.6); events.push({ type: 'burst' }); }
    } else if (!spam) events.push({ type: 'bump', amount: 0.8 });
    events.push({ type: 'happy' });
  }

  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.2 * S, -w.hh * 0.45), y1 = w.hh - 1.1 * S;
    return { x0, x1: Math.max(x0, x1), y0, y1: Math.max(y0, y1) };
  }
  function newWaypoint(w, S) {
    const A = openArea(w, S);
    // patrol: mostly the far side of the screen, at a fresh height
    const side = J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1;
    const fx = Math.random() < 0.8 ? rand(0.55, 1) * side : rand(-1, 1);
    W.wp.set((A.x0 + A.x1) / 2 + fx * (A.x1 - A.x0) / 2, rand(A.y0, A.y1), 0);
    dockSafe(w, W.wp); // never behind the dock
    W.wpT = rand(6, 11);
  }
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  const mouthPos = (S, out) => out.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(0.5 * S).add(J.pos);

  // steer toward a goal with a given cruise speed; handles flat turns, walls and the others
  function steer(dt, w, S, g, cruise, opts = {}) {
    dir.copy(g).sub(J.pos);
    const dist = dir.length();
    if (dist > 1e-5) dir.multiplyScalar(1 / dist);
    // soft walls and the floor bend the heading away early
    const m = 1.5 * S;
    if (!free) dir.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 1.6;
    dir.y += (smooth(m, 0, J.pos.y - w.floorY - 0.4 * S) - smooth(m, 0, w.hh - J.pos.y)) * 1.6;
    for (const o of w.others ?? []) {
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      if (d > 1e-3 && d < 1.8 * S) dir.addScaledVector(tmp, (1 - d / (1.8 * S)) * 1.2 / d);
    }
    let hd = Math.atan2(dir.y, dir.x);
    let diff = wrap(hd - J.head);
    // a goal well behind (and to the other side): swing round through the viewer instead of looping
    const behind = Math.abs(diff) > 2.1 && Math.sign(Math.cos(hd)) !== Math.sign(Math.cos(J.head)) && Math.abs(Math.cos(hd)) > 0.3;
    if (behind && !opts.noFlat) {
      J.head = wrap(Math.PI - J.head); J.headV *= -0.3; diff = wrap(hd - J.head);
      J.speed *= 0.55; facingGoal = Math.sign(Math.cos(J.head)) || 1;
    }
    const wTurn = opts.turnW ?? 2.6;
    J.headV = springV(0, J.headV, diff, wTurn, 0.95, dt);
    const maxRate = (opts.maxRate ?? 2.0) * (0.6 + 0.4 * smooth(0, 2 * S, J.speed));
    J.headV = clamp(J.headV, -maxRate, maxRate);
    J.head = wrap(J.head + J.headV * dt);
    // slow down to arrive only when asked (the patrol just passes through its waypoints)
    speedGoal = opts.arrive ? Math.min(cruise, Math.max(opts.arriveMin ?? 0.2 * S, dist * 1.4)) : cruise;
    return dist;
  }

  function physics(dt, w, S) {
    const resp = 1.6 + 1.2 * smooth(0, 3 * S, speedGoal);
    J.speed = damp(J.speed, speedGoal, speedGoal > J.speed ? resp : 1.1, dt); // speeds up briskly, coasts down
    tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
    J.vel.x = damp(J.vel.x, tmp.x, 3.5, dt); J.vel.y = damp(J.vel.y, tmp.y, 3.5, dt);
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.45 * S;
    if (!free) J.pos.x = clamp(J.pos.x, -w.hw + lim, w.hw - lim);
    J.pos.y = clamp(J.pos.y, w.floorY + 0.35 * S, w.hh - lim);
  }

  const popQ = new THREE.Vector3(); let popT = 0; // the launch push, spread over a tenth of a second
  function step(dt, w) {
    clock += dt;
    const S = w.size, E = w.energy;
    J.t += dt;
    let exciteGoal = 0.25;
    mouthGoal = 0;
    if (entry) {
      // swim in from just off screen on that side, above the homes, already cruising inward
      J.pos.set(entry * (w.hw + 1.6 * S), clamp(w.seat.y + 2.6 * S, w.floorY + 1.6 * S, w.hh - 1.2 * S), 0);
      J.head = entry > 0 ? Math.PI - 0.12 : 0.12; J.headV = 0; J.hb = 0;
      J.speed = speedGoal = 1.9 * S; J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
      J.face = facingGoal = -entry; J.faceV = 0;
      free = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (free && !travel && Math.abs(J.pos.x) < w.hw - 1.0 * S) free = false; // back inside the screen

    if (J.state === 'home') {
      J.hb = damp(J.hb, 1, 6, dt);
      J.pos.copy(w.seat); J.vel.set(0, 0, 0); J.speed = 0; speedGoal = 0;
      J.head = Math.PI * 0.75; J.face = damp(J.face, -1, 3, dt); facingGoal = -1;
      exciteGoal = 0;
      if (w.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.8;
      if (!pop) {
        // anticipation: curl a little tighter, tail flicks quicker
        J.crouch = smooth(0, 0.35, J.t);
        J.pos.copy(w.seat);
        if (J.t > 0.38) {
          pop = true; J.t = 0; J.crouch = 0;
          // spring off up and to the open side, already swimming
          const A = openArea(w, S);
          const sg = travel || J.homeCall ? null : nearestSugar(w.sugars); // off toward a waiting sugar
          const side = travel || (sg ? Math.sign(sg.pos.x - J.pos.x) || 1 : J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1);
          J.head = Math.atan2(1.25, 0.6 * side); J.headV = 0;
          J.speed = 3.2 * S * Math.sqrt(E); popQ.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed); popT = 0.1; // pushed in over a tenth of a second
          J.face = side; facingGoal = side;
          events.push({ type: 'bump', amount: 1.5 }, { type: 'burst' });
          W.wp.set(J.pos.x + side * 3 * S, J.pos.y + 2.5 * S, 0); W.wpT = 2;
        }
      } else {
        J.hb = 1 - smooth(0, 0.75, J.t);
        if (popT > 0) { J.vel.addScaledVector(popQ, Math.min(dt, popT) / 0.1); popT -= dt; }
        steer(dt, w, S, W.wp, 2.4 * S, { noFlat: true, turnW: 1.6 });
        physics(dt, w, S);
        if (J.t > 0.8) { J.hb = 0; if (travel) setState('leave'); else { setState('swim', rand(22, 36)); W.burstT = rand(4, 8); } }
      }
    } else if (J.state === 'land') {
      // glide in onto the donut while the pose melts into the curl
      exciteGoal = 0.1;
      const k = smooth(0, 1.5, J.t);
      steer(dt, w, S, w.seat, 1.4 * S, { arrive: true, arriveMin: 0.05 * S, noFlat: true, maxRate: 3 });
      physics(dt, w, S);
      J.pos.lerp(w.seat, k * k * 0.25); // the last stretch is drawn in exactly
      J.hb = k;
      if (J.t > 1.6) {
        J.hb = 1; J.homeCall = false;
        events.push({ type: 'bump', amount: 0.9 }, { type: 'touchdown' });
        setState('home', rand(8, 18));
      }
    } else {
      // swim / circle / chase / return
      J.hb = damp(J.hb, 0, 6, dt);
      const sugar = J.homeCall || travel ? null : nearestSugar(w.sugars);
      if (sugar && J.state !== 'chase') { setState('chase'); events.push({ type: 'burst' }, { type: 'happy', small: true }); W.burst = 0.9; }
      if (!sugar && J.state === 'chase') setState('swim', rand(14, 24));
      const Es = J.state === 'swim' || J.state === 'circle' ? E : Math.max(E, 0.6 + 0.4 * E), sE = Math.sqrt(Es);

      if (J.state === 'chase') {
        exciteGoal = 1;
        mouthPos(S, tmp);
        const d = tmp.distanceTo(sugar.pos);
        // the zoom: full speed from afar, easing in close so the turn stays tight enough to catch it
        const near = smooth(0.6 * S, 2.4 * S, d);
        steer(dt, w, S, sugar.pos, (1.1 + near * (2.6 + 1.2 * W.burst)) * S * sE, { maxRate: 4.6 - 1.4 * near, turnW: 4.5 - 1 * near });
        mouthGoal = smooth(1.5 * S, 0.55 * S, d); // opens wide as it closes in
        if (d < 0.42 * S || sugar.pos.distanceTo(J.pos) < 0.4 * S) {
          sugar.eaten = true; chompT = 0;
          events.push({ type: 'eat', sugar }, { type: 'chomp' });
          happy();
        }
      } else if (J.state === 'leave') {
        // off on a visit: a purposeful cruise out past the edge, easing up a little
        exciteGoal = 0.45;
        tmp.set(travel * (w.hw + 4 * S), clamp(J.pos.y + 0.5 * S, w.floorY + 1.5 * S, w.hh - 1.2 * S), 0);
        steer(dt, w, S, tmp, 2.2 * S * sE, { maxRate: 2.2 });
      } else if (J.state === 'return') {
        exciteGoal = 0.3;
        tmp.copy(w.seat); tmp.y += 1.1 * S; tmp.x += 0.6 * S;
        const d = steer(dt, w, S, tmp, 1.9 * S * sE, { arrive: true, arriveMin: 0.9 * S });
        if (d < 0.9 * S) setState('land');
      } else {
        // patrol, with speed bursts and curious circling around a slow cursor
        W.circleCool -= dt;
        const p = w.pointer;
        const ptrNear = p?.active && p.pos.distanceTo(J.pos) < 3.6 * S && p.pos.y > w.floorY + 1.2 * S;
        if (J.state === 'swim' && ptrNear && W.circleCool <= 0) {
          setState('circle', rand(6, 9));
          W.circleDir = Math.random() < 0.5 ? -1 : 1; W.circleR = 1.25 * S;
        }
        if (J.state === 'circle') {
          exciteGoal = 0.55;
          if (!p?.active || J.t > J.stateDur || p.pos.distanceTo(J.pos) > 5 * S) { W.circleCool = rand(8, 14); setState('swim', rand(12, 22)); newWaypoint(w, S); }
          else {
            const a = Math.atan2(J.pos.y - p.pos.y, J.pos.x - p.pos.x) + W.circleDir * 0.75;
            tmp.set(p.pos.x + Math.cos(a) * W.circleR, p.pos.y + Math.sin(a) * W.circleR, 0);
            steer(dt, w, S, tmp, 1.9 * S * sE, { noFlat: true, maxRate: 2.6, turnW: 3 });
          }
        }
        if (J.state === 'swim') {
          W.wpT -= dt;
          if (W.wpT <= 0 || W.wp.distanceTo(J.pos) < 1.3 * S || W.wp.lengthSq() === 0) newWaypoint(w, S);
          W.burstT -= dt;
          if (W.burstT <= 0) { W.burst = rand(0.7, 1.1); W.burstT = rand(7, 14) / Math.sqrt(E); events.push({ type: 'burst' }); }
          steer(dt, w, S, W.wp, (1.25 + 2.6 * smooth(0, 0.3, W.burst)) * S * sE);
          if (w.auto && J.t > J.stateDur) setState('return');
        }
      }
      W.burst = Math.max(0, W.burst - dt);
      physics(dt, w, S);
    }

    /* ---------- pose ---------- */
    // facing (yaw) follows the horizontal direction of travel with hysteresis
    const ch = Math.cos(Math.atan2(J.vel.y, J.vel.x));
    if (J.state !== 'home' && J.speed > 0.15 * S && Math.abs(ch) > 0.3) facingGoal = Math.sign(ch);
    J.faceV = springV(J.face, J.faceV, facingGoal, 4.2, 0.9, dt); J.face = clamp(J.face + J.faceV * dt, -1.05, 1.05);
    // pitch from the direction of travel (nose up when climbing, either way it faces)
    const sp = J.vel.length();
    const pitchT = sp > 0.1 * S ? clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.3 * sp), -0.75, 0.75) : 0;
    J.pitch = damp(J.pitch, pitchT, 4, dt);
    const pitchRate = (J.pitch - pitchPrev) / Math.max(dt, 1e-4); pitchPrev = J.pitch;
    J.turn = damp(J.turn, J.headV, 4, dt);
    // banking into in-plane turns, plus the barrel roll
    spin.v = springV(spin.a, spin.v, spin.target, 6.5, 0.7, dt); spin.a += spin.v * dt;
    if (spin.target >= TAU && Math.abs(spin.a - spin.target) < 0.003 && Math.abs(spin.v) < 0.02) { spin.a -= spin.target; spin.target = 0; }
    J.roll = clamp(-0.28 * J.turn * Math.sign(J.face || 1), -0.5, 0.5) * (1 - J.hb) + spin.a;
    J.spinning = Math.abs(spin.target - spin.a) > 0.05;
    // body: arch into in-plane turns, curl into flat turns (yaw swinging round)
    J.bendY = damp(J.bendY, clamp(0.5 * pitchRate, -1.1, 1.1) * (1 - J.hb), 6, dt);
    J.bendZ = damp(J.bendZ, clamp(0.55 * J.faceV * Math.sign(J.face || 1), -1.3, 1.3) * (1 - J.hb), 6, dt);

    // tail: beat frequency and sweep follow the speed, extra while accelerating
    const v = J.speed / S;
    accel = damp(accel, Math.max(0, (J.speed - prevSpeed) / Math.max(dt, 1e-4) / S), 5, dt); prevSpeed = J.speed;
    const fT = J.state === 'home' ? 0.45 * (1 - 0.6 * (w.sleepy ?? 0)) : J.state === 'launch' && !pop ? 2.6 : 0.9 + 0.75 * v + 0.6 * smooth(0, 1.5, accel);
    freq = damp(freq, fT, 3, dt);
    J.wavePhase = (J.wavePhase + dt * TAU * freq) % (TAU * 1000);
    const aT = J.state === 'home' ? 0.022 : J.state === 'launch' && !pop ? 0.05 : 0.045 + 0.022 * Math.min(v, 3.5) + 0.04 * smooth(0, 2, accel);
    J.waveAmp = damp(J.waveAmp, aT, 4, dt);

    // mouth: opens toward sugar, snaps shut on the chomp, a happy grin after
    chompT += dt;
    const grin = chompT < 1.4 ? 0.55 * smooth(0.12, 0.3, chompT) * (1 - smooth(0.9, 1.4, chompT)) : 0;
    const snap = chompT < 0.12 ? 0 : 1;
    J.mouth = damp(J.mouth, Math.max(mouthGoal * snap, grin), chompT < 0.12 ? 30 : 8, dt);
    J.excite = damp(J.excite, exciteGoal, exciteGoal > J.excite ? 3 : 0.8, dt);

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, happy, leave, arrive, placeAt: (p) => { J.pos.copy(p); } };
}
