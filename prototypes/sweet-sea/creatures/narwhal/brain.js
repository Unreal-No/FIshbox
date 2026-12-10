// brain.js: the ice-cream narwhal's behaviour and swimming (pure simulation, knows nothing about meshes).
// index.js reads the output fields on J every frame and reacts to the events step() returns.
//
// Motion model (reference: belugas and narwhal calves, with a cute twist)
// - Fluke strokes: the body undulates UP AND DOWN (a vertical wave to the fluke); a few strong strokes,
//   then a long glide with the fluke still, then strokes again. The body bobs and pitches gently
//   with each stroke, and rolls lazily from side to side.
// - Momentum: the velocity eases toward heading × speed; the heading turns on a damped spring with a
//   capped rate, so paths are wide graceful arcs. A goal behind it is reached by swinging round
//   through facing the viewer (yaw), curling the body into the turn.
// - Play: it loves to boop things with its tusk. Near a resting cursor it lines its tusk up, nudges
//   the cursor (a little nod), backs off and boops again, two or three times.
// - Sugar: it spears the star on its tusk tip ("catch"), the star twirls down the tusk into its mouth
//   and it munches (index.js draws the candy), then a happy spout.
// - Click: a happy spin round its long axis and a sparkly spout. Now and then it spouts on its own;
//   asleep at home it breathes slowly and gives the odd sleepy mini puff.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนบนซันเดย์', launch: 'ออกจากบ้าน', swim: 'ว่ายร่อนเล่น', boop: 'เอางาจิ้มเคอร์เซอร์',
  chase: 'ไล่จิ้มเม็ดน้ำตาล', munch: 'งั่ม ๆ น้ำตาล', return: 'กำลังว่ายกลับบ้าน', land: 'ร่อนลงบนซันเดย์', leave: 'ไปเที่ยวที่อื่น',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

export const MUNCH = { slide: 0.85, chew: 0.95, end: 2.1 }; // munch timeline (s): candy slides, chews, done

/**
 * world: { size, energy, auto, hw, hh, floorY, sugars, pointer, others [{pos}], seat: Vector3, sleepy, tip: Vector3 }
 * J (output):
 *   pos, vel, hb (0 swimming .. 1 lying on the sundae), face (-1 left .. 1 right), pitch, roll
 *   wavePhase, waveAmp      the fluke stroke for the shader
 *   bendZ, bendY            body curvature (curl into a flat turn / arch into a climb or dive)
 *   bob                     small vertical body bob from the strokes (world units)
 *   nod                     head nod (rad, + = tusk up): the boop
 *   mouth                   0 smile .. 1 open (munching)
 *   excite, crouch, speed, spinning, munchT (time in the munch, -1 when not munching)
 * events: {type:'state', state} | {type:'happy', small?} | {type:'catch', sugar} | {type:'gulp'}
 *   | {type:'spout', amount} | {type:'boop', at: Vector3} | {type:'bump', amount} | {type:'touchdown'}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), hb: 1,
    head: Math.PI, headV: 0, speed: 0, face: -1, faceV: 0, pitch: 0, roll: 0,
    wavePhase: 0, waveAmp: 0.02, bendZ: 0, bendY: 0, bob: 0, nod: 0, mouth: 0, excite: 0, crouch: 0,
    turn: 0, homeCall: false, spinning: false, munchT: -1,
  };
  let events = [];
  const tmp = new THREE.Vector3(), dir = new THREE.Vector3();
  const spin = { a: 0, v: 0, target: 0 };
  const nod = { x: 0, v: 0 };
  const W = {
    wp: new THREE.Vector3(), wpT: 0, glide: false, glideT: rand(3, 5), spoutT: rand(5, 10),
    boopCool: 3, boops: 0, backT: 0, homeSpout: rand(8, 14),
  };
  let speedGoal = 0, facingGoal = -1, clock = 0, lastHappy = -9, lastSpout = -9, pitchPrev = 0, mouthGoal = 0, pop = false;
  let freq = 0.3, prevSpeed = 0, accel = 0, chase = null;

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  function spout(amount) {
    if (clock - lastSpout < 0.7) return;
    lastSpout = clock; events.push({ type: 'spout', amount });
  }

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
    J.homeCall = true; J.munchT = -1; setState('return');
  }
  function happy(small = false) {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    J.excite = 1;
    if (J.hb < 0.5 && !small) {
      // a little spin round its long axis; repeated clicks queue at most a little more than one extra turn
      spin.target = Math.min(spin.target + TAU, spin.a + TAU * 1.25);
    } else if (!spam && !small) events.push({ type: 'bump', amount: 0.7 });
    if (!spam) spout(small ? 0.6 : 1);
    events.push({ type: 'happy', small });
  }

  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.3 * S, -w.hh * 0.45), y1 = w.hh - 1.1 * S;
    return { x0, x1: Math.max(x0, x1), y0, y1: Math.max(y0, y1) };
  }
  function newWaypoint(w, S) {
    const A = openArea(w, S);
    const side = J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1;
    const fx = Math.random() < 0.7 ? rand(0.45, 1) * side : rand(-1, 1);
    W.wp.set((A.x0 + A.x1) / 2 + fx * (A.x1 - A.x0) / 2, rand(A.y0, A.y1), 0);
    dockSafe(w, W.wp); // never behind the dock
    W.wpT = rand(7, 12);
  }
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  const tipDist = (w, p) => Math.hypot(w.tip.x - p.x, w.tip.y - p.y);
  // close in, steer the body so that the TIP of the tusk (not the body) arrives at the target
  const aimGoal = new THREE.Vector3();
  function aimTip(w, S, target, d) {
    const k = 1 - smooth(1.4 * S, 2.8 * S, d);
    return aimGoal.set(target.x - (w.tip.x - J.pos.x) * k, target.y - (w.tip.y - J.pos.y) * k, 0);
  }
  // distance (screen plane) from p to the tusk, the segment from the front of the head to the tip
  function segDist(a, b, p) {
    const ax = a.x + (b.x - a.x) * 0.45, ay = a.y + (b.y - a.y) * 0.45; // from the snout on
    const bx = b.x - ax, by = b.y - ay, l2 = bx * bx + by * by || 1e-6;
    const t = clamp(((p.x - ax) * bx + (p.y - ay) * by) / l2, 0, 1);
    return Math.hypot(p.x - ax - bx * t, p.y - ay - by * t);
  }

  function steer(dt, w, S, g, cruise, opts = {}) {
    dir.copy(g).sub(J.pos); dir.z = 0;
    const dist = dir.length();
    if (dist > 1e-5) dir.multiplyScalar(1 / dist);
    const m = 1.5 * S;
    if (!free) dir.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 1.6;
    dir.y += (smooth(m, 0, J.pos.y - w.floorY - 0.45 * S) - smooth(m, 0, w.hh - J.pos.y)) * 1.6;
    for (const o of w.others ?? []) {
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      if (d > 1e-3 && d < 1.8 * S) dir.addScaledVector(tmp, (1 - d / (1.8 * S)) * 1.2 / d);
    }
    const hd = Math.atan2(dir.y, dir.x);
    let diff = wrap(hd - J.head);
    const behind = Math.abs(diff) > 2.1 && Math.sign(Math.cos(hd)) !== Math.sign(Math.cos(J.head)) && Math.abs(Math.cos(hd)) > 0.3;
    if (behind && !opts.noFlat) {
      J.head = wrap(Math.PI - J.head); J.headV *= -0.3; diff = wrap(hd - J.head);
      J.speed *= 0.6; facingGoal = Math.sign(Math.cos(J.head)) || 1;
    }
    J.headV = springV(0, J.headV, diff, opts.turnW ?? 2.0, 1.0, dt);
    const maxRate = (opts.maxRate ?? 1.5) * (0.6 + 0.4 * smooth(0, 2 * S, Math.abs(J.speed)));
    J.headV = clamp(J.headV, -maxRate, maxRate);
    J.head = wrap(J.head + J.headV * dt);
    speedGoal = opts.arrive ? Math.min(cruise, Math.max(opts.arriveMin ?? 0.2 * S, dist * 1.3)) : cruise;
    return dist;
  }

  function physics(dt, w, S) {
    const resp = 1.3 + 0.8 * smooth(0, 3 * S, speedGoal);
    const brake = J.state === 'chase' || J.state === 'boop' ? 2.6 : W.glide ? 0.45 : 1.0; // glides a long way, brakes to aim
    J.speed = damp(J.speed, speedGoal, speedGoal > J.speed ? resp : brake, dt);
    tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
    J.vel.x = damp(J.vel.x, tmp.x, 3, dt); J.vel.y = damp(J.vel.y, tmp.y, 3, dt);
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.5 * S;
    if (!free) J.pos.x = clamp(J.pos.x, -w.hw + lim, w.hw - lim);
    J.pos.y = clamp(J.pos.y, w.floorY + 0.45 * S, w.hh - lim);
  }

  function step(dt, w) {
    clock += dt;
    const S = w.size, E = w.energy;
    J.t += dt;
    let exciteGoal = 0.25;
    mouthGoal = 0;
    let nodGoal = 0;

    if (entry) {
      // swim in from just off screen on that side, above the homes, already cruising inward
      J.pos.set(entry * (w.hw + 2.0 * S), clamp(w.seat.y + 2.6 * S, w.floorY + 1.6 * S, w.hh - 1.2 * S), 0);
      J.head = entry > 0 ? Math.PI - 0.1 : 0.1; J.headV = 0; J.hb = 0;
      J.speed = speedGoal = 1.6 * S; J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
      if ('face' in J) { J.face = -entry; J.faceV = 0; } facingGoal = -entry;
      free = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (free && !travel && Math.abs(J.pos.x) < w.hw - 1.2 * S) free = false; // back inside the screen

    if (J.state === 'home') {
      J.hb = damp(J.hb, 1, 6, dt);
      J.pos.copy(w.seat); J.vel.set(0, 0, 0); J.speed = 0; speedGoal = 0;
      J.head = Math.PI; J.face = damp(J.face, -1, 3, dt); facingGoal = -1;
      exciteGoal = 0;
      // the odd spout at home: a cheerful one awake, a tiny sleepy puff asleep
      W.homeSpout -= dt;
      if (W.homeSpout <= 0) {
        const sl = w.sleepy ?? 0;
        spout(sl > 0.6 ? 0.22 : 0.45);
        W.homeSpout = sl > 0.6 ? rand(7, 12) : rand(10, 18);
      }
      if (w.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.8;
      if (!pop) {
        J.crouch = smooth(0, 0.4, J.t);
        J.pos.copy(w.seat);
        if (J.t > 0.42) {
          pop = true; J.t = 0; J.crouch = 0;
          const A = openArea(w, S);
          const sg = travel || J.homeCall ? null : nearestSugar(w.sugars); // off toward a waiting sugar
          const side = travel || (sg ? Math.sign(sg.pos.x - J.pos.x) || 1 : J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1);
          J.head = Math.atan2(1.3, 0.55 * side); J.headV = 0;
          J.speed = 2.6 * S * Math.sqrt(E); J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
          J.face = side; facingGoal = side;
          W.glide = false; W.glideT = rand(2.5, 4);
          events.push({ type: 'bump', amount: 1.4 });
          spout(0.7);
          W.wp.set(J.pos.x + side * 3 * S, J.pos.y + 2.4 * S, 0); W.wpT = 2;
        }
      } else {
        J.hb = 1 - smooth(0, 0.8, J.t);
        steer(dt, w, S, W.wp, 2.0 * S, { noFlat: true, turnW: 1.5 });
        physics(dt, w, S);
        if (J.t > 0.85) { J.hb = 0; if (travel) setState('leave'); else setState('swim', rand(22, 36)); }
      }
    } else if (J.state === 'land') {
      exciteGoal = 0.1;
      const k = smooth(0, 1.6, J.t);
      steer(dt, w, S, w.seat, 1.2 * S, { arrive: true, arriveMin: 0.05 * S, noFlat: true, maxRate: 3 });
      physics(dt, w, S);
      J.pos.lerp(w.seat, k * k * 0.25);
      J.hb = k;
      if (J.t > 1.7) {
        J.hb = 1; J.homeCall = false;
        events.push({ type: 'bump', amount: 0.9 }, { type: 'touchdown' });
        W.homeSpout = rand(4, 8);
        setState('home', rand(8, 18));
      }
    } else {
      // swim / boop / chase / munch / return
      J.hb = damp(J.hb, 0, 6, dt);
      const Es = J.state === 'swim' || J.state === 'boop' ? E : Math.max(E, 0.6 + 0.4 * E), sE = Math.sqrt(Es);
      if (J.state !== 'munch') {
        const sugar = J.homeCall || travel ? null : nearestSugar(w.sugars);
        if (sugar && J.state !== 'chase') { setState('chase'); events.push({ type: 'happy', small: true }); W.glide = false; }
        if (!sugar && J.state === 'chase') setState('swim', rand(14, 24));
        chase = sugar;
      }

      if (J.state === 'chase') {
        exciteGoal = 1; W.glide = false;
        const d = tipDist(w, chase.pos);
        // aim the tusk: approach eagerly, ease in at the end so the tip finds the star
        const near = smooth(0.6 * S, 3.2 * S, d);
        // a star off to the side or behind: slow right down and turn on the spot to line the tusk up
        const ahead = Math.cos(Math.atan2(chase.pos.y - J.pos.y, chase.pos.x - J.pos.x) - J.head);
        const lineUp = 0.35 + 0.65 * smooth(0.2, 0.85, ahead);
        steer(dt, w, S, aimTip(w, S, chase.pos, d), (0.75 + near * 2.4) * lineUp * S * sE, { maxRate: 3.8 - 1.2 * near, turnW: 4 - 1 * near });
        nodGoal = 0.12 * (1 - near); // tusk up a little, lining up
        if (d < 0.17 * S || segDist(J.pos, w.tip, chase.pos) < 0.12 * S || (J.t > 6 && chase.pos.distanceTo(J.pos) < 0.4 * S)) {
          J.catchD = d / S;
          chase.eaten = true;
          events.push({ type: 'catch', sugar: chase });
          chase = null; J.munchT = 0;
          nod.v += 2.5;
          setState('munch');
        }
      } else if (J.state === 'munch') {
        // glide on slowly while the candy twirls down the tusk, then munch munch
        exciteGoal = 0.7; W.glide = true;
        J.munchT = J.t;
        tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(2 * S).add(J.pos);
        steer(dt, w, S, tmp, 0.35 * S, { noFlat: true });
        nodGoal = 0.22 * smooth(0, 0.3, J.t) * (1 - smooth(MUNCH.slide - 0.1, MUNCH.slide + 0.2, J.t)) - 0.08 * smooth(MUNCH.slide, MUNCH.chew, J.t);
        if (J.t > MUNCH.slide - 0.3 && J.t < MUNCH.chew + 0.05) mouthGoal = 1;
        else if (J.t >= MUNCH.chew && J.t < MUNCH.end - 0.3) mouthGoal = 0.65 * (0.5 + 0.5 * Math.cos((J.t - MUNCH.chew - 0.05) * TAU * 3.2));
        if (J.t >= MUNCH.chew && J.t - dt < MUNCH.chew) events.push({ type: 'gulp' });
        if (J.t > MUNCH.end) { J.munchT = -1; happy(true); setState('swim', rand(14, 24)); W.glide = false; }
      } else if (J.state === 'leave') {
        // off on a visit: an unhurried, purposeful cruise out past the edge, rising a little
        tmp.set(travel * (w.hw + 4 * S), clamp(J.pos.y + 0.5 * S, w.floorY + 1.5 * S, w.hh - 1.3 * S), 0);
        exciteGoal = 0.4; W.glide = false;
        steer(dt, w, S, tmp, 1.8 * S * sE, { maxRate: 1.6 });
      } else if (J.state === 'return') {
        exciteGoal = 0.3;
        tmp.copy(w.seat); tmp.y += 1.1 * S; tmp.x += 0.7 * S;
        const d = steer(dt, w, S, tmp, 1.6 * S * sE, { arrive: true, arriveMin: 0.8 * S });
        if (d < 0.9 * S) setState('land');
      } else {
        // swim / boop
        W.boopCool -= dt;
        const p = w.pointer;
        const ptrOk = p?.active && p.pos.y > w.floorY + 1.0 * S;
        if (J.state === 'swim' && ptrOk && W.boopCool <= 0 && p.pos.distanceTo(J.pos) < 3.6 * S) {
          setState('boop', rand(7, 10)); W.boops = 2 + Math.floor(Math.random() * 2); W.backT = 0; W.glide = false;
        }
        if (J.state === 'boop') {
          exciteGoal = 0.7;
          if (!ptrOk || J.t > J.stateDur || W.boops <= 0 || p.pos.distanceTo(J.pos) > 5 * S) {
            W.boopCool = rand(9, 15); setState('swim', rand(12, 22)); newWaypoint(w, S);
          } else if (W.backT > 0) {
            // back off a little after the boop, tusk still pointed at it
            W.backT -= dt;
            const hd = Math.atan2(p.pos.y - J.pos.y, p.pos.x - J.pos.x);
            J.headV = springV(0, J.headV, wrap(hd - J.head), 3, 1, dt); J.head = wrap(J.head + J.headV * dt);
            speedGoal = -0.45 * S;
          } else {
            const d = tipDist(w, p.pos);
            steer(dt, w, S, aimTip(w, S, p.pos, d), (0.5 + 1.2 * smooth(0.3 * S, 2 * S, d)) * S * sE, { noFlat: false, maxRate: 2.6, turnW: 3 });
            if (d < 0.13 * S) {
              W.boops--; W.backT = rand(0.55, 0.8);
              nod.v += 3.2; J.speed *= 0.3;
              events.push({ type: 'boop', at: w.tip.clone() });
              if (W.boops <= 0) happy(true);
            }
          }
        }
        if (J.state === 'swim') {
          W.wpT -= dt;
          if (W.wpT <= 0 || W.wp.distanceTo(J.pos) < 1.3 * S || W.wp.lengthSq() === 0) newWaypoint(w, S);
          // strokes, then a long glide
          W.glideT -= dt;
          if (W.glideT <= 0) { W.glide = !W.glide; W.glideT = W.glide ? rand(1.4, 2.8) : rand(2.6, 5) / Math.sqrt(E); }
          W.spoutT -= dt;
          if (W.spoutT <= 0) { spout(rand(0.45, 0.8)); W.spoutT = rand(8, 16); }
          steer(dt, w, S, W.wp, (W.glide ? 0.55 : 1.25) * S * sE, { maxRate: 1.1, turnW: 1.6 });
          if (w.auto && J.t > J.stateDur) setState('return');
        }
      }
      if (J.state !== 'swim') W.glide = J.state === 'munch';
      physics(dt, w, S);
    }

    /* ---------- pose ---------- */
    const ch = Math.cos(Math.atan2(J.vel.y, J.vel.x));
    if (J.state !== 'home' && J.state !== 'boop' && J.speed > 0.15 * S && Math.abs(ch) > 0.3) facingGoal = Math.sign(ch);
    if (J.state === 'boop') facingGoal = Math.sign(Math.cos(J.head)) || facingGoal;
    J.faceV = springV(J.face, J.faceV, facingGoal, 3.6, 0.9, dt); J.face = clamp(J.face + J.faceV * dt, -1.05, 1.05);
    const sp = J.vel.length();
    const dirY = J.speed >= 0 ? J.vel.y : -J.vel.y;
    const pitchT = sp > 0.1 * S ? clamp(Math.atan2(dirY, Math.abs(J.vel.x) + 0.4 * sp), -0.6, 0.6) : 0;
    J.pitch = damp(J.pitch, pitchT, 3, dt);
    const pitchRate = (J.pitch - pitchPrev) / Math.max(dt, 1e-4); pitchPrev = J.pitch;
    J.turn = damp(J.turn, J.headV, 4, dt);
    // the happy spin, a lazy roll, banking into turns
    spin.v = springV(spin.a, spin.v, spin.target, 5.5, 0.72, dt); spin.a += spin.v * dt;
    if (spin.target >= TAU && Math.abs(spin.a - spin.target) < 0.003 && Math.abs(spin.v) < 0.02) { spin.a -= spin.target; spin.target = 0; }
    const lazy = 0.12 * Math.sin(clock * 0.55) + 0.05 * Math.sin(clock * 1.3 + 1);
    J.roll = (clamp(-0.3 * J.turn * Math.sign(J.face || 1), -0.5, 0.5) + lazy) * (1 - J.hb) + spin.a;
    J.spinning = Math.abs(spin.target - spin.a) > 0.05;
    J.bendY = damp(J.bendY, clamp(0.5 * pitchRate, -0.9, 0.9) * (1 - J.hb), 5, dt);
    J.bendZ = damp(J.bendZ, clamp(0.5 * J.faceV * Math.sign(J.face || 1), -1.1, 1.1) * (1 - J.hb), 5, dt);

    // fluke strokes: slow, deep beats that follow the speed; nearly still while gliding
    const v = Math.abs(J.speed) / S;
    accel = damp(accel, Math.max(0, (J.speed - prevSpeed) / Math.max(dt, 1e-4) / S), 5, dt); prevSpeed = J.speed;
    const sleepy = w.sleepy ?? 0;
    const gl = W.glide && J.hb < 0.5;
    const fT = J.state === 'home' ? 0.22 * (1 - 0.5 * sleepy) : J.state === 'launch' && !pop ? 1.8
      : gl ? 0.35 : 0.65 + 0.45 * v + 0.4 * smooth(0, 1.5, accel);
    freq = damp(freq, fT, 2.5, dt);
    J.wavePhase = (J.wavePhase + dt * TAU * freq) % (TAU * 1000);
    const aT = J.state === 'home' ? 0.025 * (1 - 0.6 * sleepy) : J.state === 'launch' && !pop ? 0.06
      : gl ? 0.018 : 0.07 + 0.025 * Math.min(v, 3) + 0.03 * smooth(0, 2, accel);
    J.waveAmp = damp(J.waveAmp, aT, gl ? 1.5 : 3, dt);
    // each stroke lifts the body a little (the fluke pushes down) and pitches it
    J.bob = -0.22 * J.waveAmp * Math.cos(J.wavePhase) * (1 - J.hb) * S;
    J.strokePitch = 0.45 * J.waveAmp * Math.sin(J.wavePhase - 0.6) * (1 - J.hb);

    nod.v = springV(nod.x, nod.v, nodGoal, 9, 0.55, dt); nod.x += nod.v * dt;
    J.nod = clamp(nod.x, -0.35, 0.45);
    J.mouth = damp(J.mouth, mouthGoal, 14, dt);
    J.excite = damp(J.excite, exciteGoal, exciteGoal > J.excite ? 3 : 0.8, dt);

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, leave, arrive, happy: () => happy(false), placeAt: (p) => { J.pos.copy(p); } };
}
