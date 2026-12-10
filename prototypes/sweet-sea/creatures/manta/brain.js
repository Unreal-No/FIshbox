// brain.js: the crepe manta's behaviour and flight (pure simulation, knows nothing about meshes).
// index.js reads the output fields on J every frame and reacts to the events step() returns.
//
// Motion model (reference: reef mantas, calm and majestic, with a cute twist)
// - Flight: slow, wide wing beats in short bouts (2–4 beats) and long glides between them. The beats
//   push the speed up; gliding it coasts and sinks a little, so the path rises and falls softly.
// - Heading turns on a damped spring with a low turn rate, so paths are wide arcs; it banks into the
//   turn (body roll plus one wing up). A goal behind it is reached with a flat turn: it slows and
//   swings round through facing the viewer.
// - Skim (its signature): it dives down to glide just over the taskbar, skims along it, then sweeps
//   up with strong beats.
// - Sugar: it glides over to it, unrolls its cephalic fins to scoop it into its mouth.
// - Happy (click, after eating): a slow somersault (a full backward loop).
// - Home: lying flat on top of the crepe stack like the top crepe, wings draped over the edge; asleep,
//   only the wing edges ripple.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนแผ่บนกองเครป', launch: 'กางปีกออกจากบ้าน', swim: 'บินร่อนในน้ำ', skim: 'ร่อนเรี่ยพื้น',
  chase: 'ร่อนไปช้อนเม็ดน้ำตาล', return: 'กำลังร่อนกลับบ้าน', land: 'ร่อนลงบนกองเครป', leave: 'ไปเที่ยวที่อื่น',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

const FLAP = 0.17;      // wing beat amplitude at the tip (model units)
const LOOP_DUR = 3.0;   // a somersault, seconds

/**
 * world: { size, energy, auto, hw, hh, floorY, sugars, pointer, others [{pos}], seat: Vector3, mouth: Vector3, sleepy }
 * J (output):
 *   pos                 flight position (screen plane)
 *   hb                  0 flying .. 1 lying on the crepe stack (blend to the seat pose)
 *   face                -1 facing left .. 1 facing right (yaw swings through the viewer between)
 *   climb, bank         nose up from climbing (rad), roll into turns (rad)
 *   loop, looping       the somersault angle (rad; index.js moves it round the circle)
 *   flapPh, flap, lift, droop, asym, ripple   wing shader inputs (model units)
 *   scoop               0 rolled .. 1 unrolled forward to scoop
 *   mouth               0 smile .. 1 little "o"
 * events: {type:'state', state} | {type:'happy', small?} | {type:'eat', sugar} | {type:'bump', amount}
 *   | {type:'touchdown'} | {type:'beat'} (a strong downbeat: bubbles off the wing tips)
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), hb: 1,
    head: 0, headV: 0, speed: 0, face: -1, faceV: 0, climb: 0, bank: 0,
    loop: 0, looping: false,
    flapPh: 0, flap: 0, lift: 0, droop: 0.03, asym: 0, ripple: 0, scoop: 0, mouth: 0, crouch: 0,
    homeCall: false,
  };
  let events = [];
  const tmp = new THREE.Vector3(), dir = new THREE.Vector3();
  const W = { wp: new THREE.Vector3(), wpT: 0, skimCool: rand(6, 12), skimPhase: '', skimT: 0, skimDir: 1 };
  const F = { mode: 'glide', left: rand(1.5, 3), beats: 0, freq: 0.42 };
  const L = { t: -1, queued: 0, cool: 0 };
  let speedGoal = 0, facingGoal = -1, clock = 0, lastHappy = -9, pop = false, eatT = 9, sinkV = 0;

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
    if (J.state === 'leave') { travel = 0; free = false; setState('swim', rand(24, 38)); return; }
    if (J.state === 'return' || J.state === 'land') { setState('swim', rand(24, 38)); return; }
    if (J.state !== 'home') return;
    pop = false; setState('launch');
    events.push({ type: 'bump', amount: 0.3 });
  }
  function goHome() {
    if (J.state === 'home') { events.push({ type: 'bump', amount: 0.5 }); return; }
    if (J.state === 'launch' && !pop) { J.crouch = 0; setState('home', rand(8, 16)); return; }
    if (J.state === 'land') return;
    J.homeCall = true; setState('return');
  }
  function somersault() {
    if (J.hb > 0.3) return;
    if (L.t < 0) L.t = 0;
    else L.queued = Math.min(1, L.queued + 1);
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    if (J.hb < 0.5) { if (!spam) somersault(); }
    else if (!spam) events.push({ type: 'bump', amount: 0.6 });
    events.push({ type: 'happy' });
  }

  function openArea(w, S) {
    const x0 = -w.hw + 1.3 * S, x1 = w.hw - 1.3 * S;
    const y0 = Math.max(w.floorY + 1.3 * S, -w.hh * 0.4), y1 = w.hh - 1.0 * S;
    return { x0, x1: Math.max(x0, x1), y0, y1: Math.max(y0, y1) };
  }
  function newWaypoint(w, S) {
    const A = openArea(w, S);
    const side = J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1;
    const fx = Math.random() < 0.75 ? rand(0.45, 1) * side : rand(-1, 1);
    W.wp.set((A.x0 + A.x1) / 2 + fx * (A.x1 - A.x0) / 2, rand(A.y0, A.y1), 0);
    dockSafe(w, W.wp); // never behind the dock
    W.wpT = rand(7, 13);
  }
  const gaveUp = new WeakSet(); // sugars it chased too long without reaching (out of its way): left alone
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten && !gaveUp.has(s)) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  // steer toward a goal; walls, the floor and the others bend the heading away early
  function steer(dt, w, S, g, cruise, opts = {}) {
    dir.copy(g).sub(J.pos); dir.z = 0;
    const dist = dir.length();
    if (dist > 1e-5) dir.multiplyScalar(1 / dist);
    const m = 1.4 * S;
    if (!free) dir.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 1.6;
    if (!opts.low) dir.y += smooth(m, 0, J.pos.y - w.floorY - 0.4 * S) * 1.6;
    dir.y -= smooth(m, 0, w.hh - J.pos.y) * 1.6;
    if (!opts.solo) for (const o of w.others ?? []) { // (not in the last swoop onto a sugar)
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      if (d > 1e-3 && d < 2 * S) dir.addScaledVector(tmp, ((1 - d / (2 * S)) * 1.1) / d);
    }
    const hd = Math.atan2(dir.y, dir.x);
    let diff = wrap(hd - J.head);
    const behind = Math.abs(diff) > 2.0 && Math.sign(Math.cos(hd)) !== Math.sign(Math.cos(J.head)) && Math.abs(Math.cos(hd)) > 0.3;
    if (behind && !opts.noFlat) {
      J.head = wrap(Math.PI - J.head); J.headV *= -0.3; diff = wrap(hd - J.head);
      J.speed *= 0.6; facingGoal = Math.sign(Math.cos(J.head)) || 1;
    }
    J.headV = springV(0, J.headV, diff, opts.turnW ?? 1.3, 1.0, dt);
    const maxRate = (opts.maxRate ?? 0.85) * (0.6 + 0.4 * smooth(0, 1.5 * S, J.speed));
    J.headV = clamp(J.headV, -maxRate, maxRate);
    J.head = wrap(J.head + J.headV * dt);
    speedGoal = opts.arrive ? Math.min(cruise, Math.max(opts.arriveMin ?? 0.2 * S, dist * 1.2)) : cruise;
    return dist;
  }

  // wing beats: bouts of slow beats, long glides between; force: 0 calm .. 1 must climb / hurry
  function wings(dt, E, force) {
    F.left -= dt;
    if (F.mode === 'glide' && (F.left <= 0 || force > 0.6)) { F.mode = 'flap'; F.beats = Math.round(rand(2, 4) + 2 * force); }
    const prev = J.flapPh;
    F.freq = damp(F.freq, (0.36 + 0.14 * force) * Math.sqrt(E), 2, dt);
    if (F.mode === 'flap' || Math.abs(Math.sin(J.flapPh)) > 0.05 || J.flap > 0.02) J.flapPh += dt * TAU * F.freq * (F.mode === 'flap' ? 1 : 0.6);
    // count beats at the top of the stroke, and announce the downbeat
    if (Math.floor((prev - Math.PI / 2) / TAU) !== Math.floor((J.flapPh - Math.PI / 2) / TAU)) {
      if (F.mode === 'flap') { F.beats--; if (force > 0.5 || Math.random() < 0.3) events.push({ type: 'beat' }); }
      if (F.mode === 'flap' && F.beats <= 0 && force < 0.6) { F.mode = 'glide'; F.left = rand(2.5, 5.5) / Math.sqrt(E); }
    }
    J.flapPh %= TAU * 1000;
    const flapping = F.mode === 'flap';
    J.flap = damp(J.flap, flapping ? FLAP * (0.85 + 0.35 * force) : 0.004, flapping ? 2.2 : 1.2, dt);
    J.lift = damp(J.lift, flapping ? 0 : 0.03, 1.5, dt);
    return flapping;
  }

  function physics(dt, w, S, flapping) {
    const resp = flapping ? 1.4 : 0.35; // beats speed it up, a glide coasts
    J.speed = damp(J.speed, speedGoal * (flapping ? 1 : 0.72), resp, dt);
    // gliding it sinks gently; beating it lifts back
    sinkV = damp(sinkV, flapping ? 0.05 * S : -0.1 * S, 1.2, dt);
    tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
    tmp.y += sinkV * (1 - J.hb);
    J.vel.x = damp(J.vel.x, tmp.x, 2.2, dt); J.vel.y = damp(J.vel.y, tmp.y, 2.2, dt);
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.8 * S;
    if (!free) J.pos.x = clamp(J.pos.x, -w.hw + lim, w.hw - lim);
    J.pos.y = clamp(J.pos.y, w.floorY + 0.42 * S, w.hh - 0.5 * S);
  }

  function step(dt, w) {
    clock += dt;
    const S = w.size, E = w.energy;
    J.t += dt; eatT += dt;
    let force = 0, flapping = false, mouthGoal = 0, scoopGoal = 0, droopGoal = 0, rippleGoal = 0;

    if (entry) {
      // swim in from just off screen on that side, above the homes, already cruising inward
      J.pos.set(entry * (w.hw + 2.0 * S), clamp(w.seat.y + 2.6 * S, w.floorY + 1.6 * S, w.hh - 1.2 * S), 0);
      J.head = entry > 0 ? Math.PI - 0.1 : 0.1; J.headV = 0; J.hb = 0;
      J.speed = speedGoal = 1.1 * S; J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
      if ('face' in J) { J.face = -entry; J.faceV = 0; } facingGoal = -entry;
      free = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (free && !travel && Math.abs(J.pos.x) < w.hw - 1.2 * S) free = false; // back inside the screen

    if (J.state === 'home') {
      J.hb = damp(J.hb, 1, 5, dt);
      J.pos.copy(w.seat); J.vel.set(0, 0, 0); J.speed = 0; speedGoal = 0;
      J.head = Math.PI / 2; facingGoal = -1;
      // lying flat: a slow breath runs through the wings; asleep, only the edges ripple
      const sl = w.sleepy ?? 0;
      J.flapPh += dt * TAU * 0.16;
      J.flap = damp(J.flap, 0.008 * (1 - sl), 2, dt);
      J.lift = damp(J.lift, 0, 2, dt);
      droopGoal = 0.09; rippleGoal = 0.004 + 0.008 * sl;
      if (w.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      if (!pop) {
        // anticipation: the wings press down on the crepe stack, then a big beat lifts it off
        J.crouch = smooth(0, 0.45, J.t);
        J.pos.copy(w.seat);
        droopGoal = 0.09 + 0.04 * J.crouch;
        J.flapPh = damp(J.flapPh, -Math.PI / 2 + TAU * Math.ceil(J.flapPh / TAU), 4, dt); // wings down
        J.flap = damp(J.flap, 0.02, 3, dt);
        if (J.t > 0.5) {
          pop = true; J.t = 0; J.crouch = 0;
          const A = openArea(w, S);
          const sg = travel || J.homeCall ? null : nearestSugar(w.sugars); // off toward a waiting sugar
          const side = travel || (sg ? Math.sign(sg.pos.x - J.pos.x) || 1 : J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1);
          J.head = Math.atan2(1.4, 0.7 * side); J.headV = 0;
          J.speed = 1.6 * S * Math.sqrt(E); J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
          facingGoal = side;
          F.mode = 'flap'; F.beats = 3; J.flapPh = Math.PI / 2 + TAU * Math.floor(J.flapPh / TAU); // from the top
          events.push({ type: 'bump', amount: 1.2 }, { type: 'beat' });
          W.wp.set(J.pos.x + side * 2.6 * S, J.pos.y + 2.4 * S, 0); W.wpT = 2.5;
        }
      } else {
        J.hb = 1 - smooth(0, 1.1, J.t);
        force = 0.8;
        flapping = wings(dt, E, force);
        steer(dt, w, S, W.wp, 1.4 * S, { noFlat: true, turnW: 1.2 });
        physics(dt, w, S, flapping);
        if (J.t > 1.2) { J.hb = 0; if (travel) setState('leave'); else setState('swim', rand(24, 38)); newWaypoint(w, S); }
      }
    } else if (J.state === 'land') {
      // glide in and settle onto the stack, wings spreading flat
      const k = smooth(0, 1.8, J.t);
      flapping = wings(dt, E, 0);
      J.flap = damp(J.flap, 0.01, 2, dt);
      steer(dt, w, S, w.seat, 0.9 * S, { arrive: true, arriveMin: 0.05 * S, noFlat: true, maxRate: 2.5, turnW: 2.5 });
      physics(dt, w, S, true);
      J.pos.lerp(w.seat, k * k * 0.3);
      J.hb = k; droopGoal = 0.09 * k;
      if (J.t > 1.9) {
        J.hb = 1; J.homeCall = false;
        events.push({ type: 'bump', amount: 0.8 }, { type: 'touchdown' });
        setState('home', rand(9, 18));
      }
    } else {
      // swim / skim / chase / return
      J.hb = damp(J.hb, 0, 5, dt);
      const sugar = J.homeCall || travel ? null : nearestSugar(w.sugars);
      if (sugar && J.state !== 'chase') { J.chaseT = 0; setState('chase'); events.push({ type: 'happy', small: true }); }
      if (!sugar && J.state === 'chase') setState('swim', rand(16, 26));
      const sE = Math.sqrt(J.state === 'swim' || J.state === 'skim' ? E : Math.max(E, 0.7 + 0.3 * E));

      if (J.state === 'chase') {
        // glide over so the mouth passes through the sugar; unroll the fins to scoop it in
        tmp.copy(sugar.pos).sub(w.mouth).add(J.pos);
        const d = w.mouth.distanceTo(sugar.pos);
        force = smooth(0.6 * S, -0.4 * S, tmp.y - J.pos.y) * 0.6 + 0.4 * smooth(1 * S, 3 * S, d);
        flapping = wings(dt, E, force);
        steer(dt, w, S, tmp, (0.8 + 0.8 * smooth(0.6 * S, 2.5 * S, d)) * S * sE, { maxRate: 1.8, turnW: 2.2, arrive: true, arriveMin: 0.5 * S, solo: d < 1.6 * S });
        // close in, the scooping fins draw it the last bit (no endless orbiting round the sugar)
        J.chaseT = (J.chaseT ?? 0) + dt;
        const pull = smooth(1.1 * S, 0.3 * S, d) * (1.2 + 0.4 * J.chaseT);
        J.pos.x = damp(J.pos.x, tmp.x, pull, dt); J.pos.y = damp(J.pos.y, tmp.y, pull, dt);
        scoopGoal = smooth(1.5 * S, 0.5 * S, d);
        mouthGoal = smooth(1.2 * S, 0.4 * S, d);
        if (J.chaseT > 14 && d > 0.3 * S) { gaveUp.add(sugar); J.chaseT = 0; setState('swim', rand(16, 26)); newWaypoint(w, S); } // give up
        else if (d < 0.3 * S) {
          J.chaseT = 0;
          sugar.eaten = true; eatT = 0;
          events.push({ type: 'eat', sugar });
          happy();
        }
      } else if (J.state === 'leave') {
        // off on a visit: an unhurried, purposeful cruise out past the edge, rising a little
        tmp.set(travel * (w.hw + 4 * S), clamp(J.pos.y + 0.5 * S, w.floorY + 1.5 * S, w.hh - 1.3 * S), 0);
        force = 0.45 + smooth(0, 1.2 * S, tmp.y - J.pos.y) * 0.4;
        flapping = wings(dt, E, force);
        steer(dt, w, S, tmp, 1.3 * S * sE, { maxRate: 2.4, turnW: 2.2 });
        // head out at once: any drift the wrong way is braked off quickly (no lazy drift back first)
        if (J.vel.x * travel < 0) J.vel.x = damp(J.vel.x, 0, 7, dt);
      } else if (J.state === 'return') {
        tmp.copy(w.seat); tmp.y += 1.0 * S; tmp.x += (J.pos.x > w.seat.x ? 0.7 : -0.7) * S;
        force = smooth(0, 1.5 * S, tmp.y - J.pos.y);
        flapping = wings(dt, E, force);
        const d = steer(dt, w, S, tmp, 1.0 * S * sE, { arrive: true, arriveMin: 0.5 * S, maxRate: 1.2 });
        if (d < 0.7 * S) setState('land');
      } else if (J.state === 'skim') {
        // dive to just over the taskbar, skim along it, then sweep back up
        const low = w.floorY + 0.62 * S;
        if (W.skimPhase === 'dive') {
          tmp.set(J.pos.x + W.skimDir * 1.6 * S, low, 0);
          flapping = wings(dt, E, 0);
          steer(dt, w, S, tmp, 1.1 * S * sE, { low: true, noFlat: true, maxRate: 1.0 });
          if (J.pos.y < low + 0.25 * S) { W.skimPhase = 'skim'; W.skimT = rand(2.5, 4); }
        } else if (W.skimPhase === 'skim') {
          W.skimT -= dt;
          tmp.set(J.pos.x + W.skimDir * 2 * S, low, 0);
          flapping = wings(dt, E, 0);
          steer(dt, w, S, tmp, 1.15 * S * sE, { low: true, noFlat: true, maxRate: 1.0 });
          J.pos.y = damp(J.pos.y, Math.max(J.pos.y, low - 0.05 * S), 3, dt);
          const edge = W.skimDir > 0 ? w.hw - J.pos.x : J.pos.x + w.hw;
          if (W.skimT <= 0 || edge < 2.2 * S) { W.skimPhase = 'sweep'; W.skimT = 0; }
        } else {
          W.skimT += dt;
          tmp.set(J.pos.x + W.skimDir * 1.6 * S, J.pos.y + 3 * S, 0);
          force = 1;
          flapping = wings(dt, E, force);
          steer(dt, w, S, tmp, 1.5 * S * sE, { noFlat: true, maxRate: 1.1 });
          if (W.skimT > 2.6 || J.pos.y > w.hh - 1.5 * S) { setState('swim', rand(14, 24)); newWaypoint(w, S); W.skimCool = rand(14, 24); }
        }
      } else {
        // swim: wide passes between far waypoints; now and then the skim
        W.wpT -= dt; W.skimCool -= dt;
        if (W.wpT <= 0 || W.wp.distanceTo(J.pos) < 1.2 * S || W.wp.lengthSq() === 0) newWaypoint(w, S);
        const span = w.hw * 2;
        if (W.skimCool <= 0 && !L.queued && L.t < 0 && span > 7 * S) {
          W.skimDir = J.pos.x < 0 ? 1 : -1; W.skimPhase = 'dive'; setState('skim');
        } else {
          force = smooth(0.3 * S, 2 * S, W.wp.y - J.pos.y) * 0.7;
          flapping = wings(dt, E, force);
          steer(dt, w, S, W.wp, 1.05 * S * sE);
          if (w.auto && J.t > J.stateDur) setState('return');
        }
      }
      physics(dt, w, S, flapping);
    }

    /* ---------- the somersault ---------- */
    L.cool -= dt;
    if (L.t >= 0) {
      L.t += dt;
      const x = clamp(L.t / LOOP_DUR, 0, 1);
      const e = x * x * x * (x * (6 * x - 15) + 10); // smootherstep: eases in and out of the loop
      J.loop = TAU * e;
      J.looping = true;
      if (x >= 1) {
        J.loop = 0;
        if (L.queued > 0 && J.hb < 0.3) { L.queued--; L.t = 0; } else { L.t = -1; J.looping = false; }
      }
      // the wings tuck a little round the top of the loop and beat once at the bottom
      J.lift = damp(J.lift, 0.05 * Math.sin(J.loop / 2), 3, dt);
    } else { J.loop = 0; J.looping = false; }

    /* ---------- pose ---------- */
    const ch = Math.cos(Math.atan2(J.vel.y, J.vel.x));
    if (J.state !== 'home' && J.state !== 'land' && J.speed > 0.12 * S && Math.abs(ch) > 0.3) facingGoal = Math.sign(ch);
    J.faceV = springV(J.face, J.faceV, facingGoal, 2.4, 0.95, dt); J.face = clamp(J.face + J.faceV * dt, -1.05, 1.05);
    const sp = J.vel.length();
    const climbT = sp > 0.1 * S ? clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.4 * sp), -0.5, 0.6) : 0;
    J.climb = damp(J.climb, climbT * (1 - J.hb), 2.5, dt);
    // banking: roll into the turn, the outer wing a touch higher; rolls round with the flat turn too
    const bankT = clamp(-0.45 * J.headV * Math.sign(J.face || 1) + 0.3 * J.faceV, -0.45, 0.45) * (1 - J.hb);
    J.bank = damp(J.bank, bankT, 3, dt);
    J.asym = damp(J.asym, clamp(0.06 * J.headV * Math.sign(J.face || 1), -0.05, 0.05) * (1 - J.hb), 3, dt);
    J.droop = damp(J.droop, droopGoal, 3, dt);
    J.ripple = damp(J.ripple, rippleGoal, 1, dt);
    // scoop and mouth: unroll toward the sugar, a happy munch after
    const munch = eatT < 1.2 ? Math.sin(Math.min(1, eatT / 1.2) * Math.PI * 3) * 0.3 * (1 - eatT / 1.2) : 0;
    J.scoop = damp(J.scoop, scoopGoal, scoopGoal > J.scoop ? 3 : 2.5, dt);
    J.mouth = damp(J.mouth, Math.max(mouthGoal, Math.abs(munch) * 1.5), 8, dt);

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, leave, arrive, happy, somersault };
}
