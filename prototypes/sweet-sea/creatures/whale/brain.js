// brain.js: the blueberry-cheesecake whale's behaviour and swimming (pure simulation, no meshes).
// index.js reads the output fields on J every frame and reacts to the events step() returns.
//
// Motion model (reference: humpback calves; the gentle giant of the tank, slow and graceful)
// - Fluke strokes: big, slow VERTICAL strokes (a whale swims up-and-down), two or three of them, then
//   a long glide with the flippers held out like wings, then strokes again. The body bobs and pitches
//   gently with each stroke and rolls lazily from side to side.
// - Momentum: the velocity eases toward heading × speed; the heading turns on a damped spring with a
//   low capped rate, so paths are wide, unhurried arcs. A goal behind it is reached by swinging round
//   through facing the viewer, the body curling into the turn.
// - Flippers: the long humpback flippers flap softly with the strokes, spread for the glides, and now
//   and then it rolls onto its side to wave one (also at a resting cursor: a hello wave).
// - Song: every so often it sings: its mouth rounds and a few floating note bubbles and soft ripple
//   rings drift up. Asleep at home it hums a tiny sleepy song.
// - Sugar: it glides up with its mouth wide open, swallows the star in one big slow gulp (the throat
//   pleats balloon out and slowly settle) and puffs a heart-shaped spout.
// - Happy (click): a heart spout and a wave; when very happy (a click while out, after a meal) it
//   breaches-lite: rises in a slow arc, rocks toward you showing its creamy belly (face still to you), belly-flops back with
//   a ripple splash.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'นอนบนชีสเค้ก', launch: 'ออกจากบ้าน', swim: 'ว่ายร่อนช้า ๆ', wave: 'โบกครีบทักทาย',
  chase: 'อ้าปากรอเม็ดน้ำตาล', gulp: 'อึก! กลืนน้ำตาล', breach: 'กระโดดม้วนตัว', return: 'กำลังว่ายกลับบ้าน', land: 'ค่อย ๆ ลงนอนบนชีสเค้ก', leave: 'ไปเที่ยวที่อื่น',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;

export const GULP = { swallow: 0.45, close: 0.7, end: 2.6 }; // gulp timeline (s)
const BREACH_T = 3.6;

/**
 * world: { size, energy, auto, hw, hh, floorY, sugars, pointer, others [{pos}], seat: Vector3, sleepy, mouth: Vector3 }
 * J (output):
 *   pos, vel, hb (0 swimming .. 1 lying on the cake), face (-1 left .. 1 right), pitch, roll
 *   wavePhase, waveAmp      the fluke stroke for the shader
 *   bendZ, bendY            body curvature
 *   bob                     vertical bob from the strokes (world units)
 *   flipNear, flipFar       flipper raise (rad) of the flipper nearer / farther from the viewer
 *   flipSweep               both flippers swept back (rad)
 *   mouth                   0 smile .. 1 wide open; sing 0..1 a rounded singing mouth; throat 0..1 the gulp
 *   excite, crouch, gulpT (time in the gulp, -1 when not gulping), waving
 * events: {type:'state', state} | {type:'happy', small?} | {type:'swallow', sugar} | {type:'gulp'}
 *   | {type:'spout', amount, heart} | {type:'note', sleepy} | {type:'ripple', big} | {type:'splash'}
 *   | {type:'bump', amount} | {type:'touchdown'}
 */
export function createBrain() {
  const J = {
    state: 'home', t: 0, stateDur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), hb: 1,
    head: Math.PI, headV: 0, speed: 0, face: -1, faceV: 0, pitch: 0, roll: 0,
    wavePhase: 0, waveAmp: 0.02, bendZ: 0, bendY: 0, bob: 0, mouth: 0, sing: 0, throat: 0, excite: 0, crouch: 0,
    flipNear: 0, flipFar: 0, flipSweep: 0, turn: 0, homeCall: false, gulpT: -1, waving: 0, breachT: -1,
  };
  let events = [];
  const tmp = new THREE.Vector3(), dir = new THREE.Vector3();
  const W = {
    wp: new THREE.Vector3(), wpT: 0, glide: false, glideT: rand(3, 5), spoutT: rand(6, 12), songT: rand(6, 12),
    waveCool: 3, waveT: -1, waveAmt: 0, homeSpout: rand(9, 15), homeSong: rand(12, 20), hiCool: 0,
  };
  const song = { t: -1, dur: 0, next: 0, sleepy: false, ring: 0 };
  const breach = { p0: new THREE.Vector3(), dir: 1, rise: 1, roll: 0 };
  const rollS = { x: 0, v: 0 };
  let speedGoal = 0, facingGoal = -1, clock = 0, lastHappy = -9, lastSpout = -9, lastBreach = -9, pitchPrev = 0, mouthGoal = 0, pop = false;
  let freq = 0.25, prevSpeed = 0, accel = 0, chase = null, happyStack = 0;

  function setState(s, dur = 0) { J.state = s; J.t = 0; J.stateDur = dur; events.push({ type: 'state', state: s }); }
  function spout(amount, heart = false) {
    if (clock - lastSpout < 0.8) return;
    lastSpout = clock; events.push({ type: 'spout', amount, heart });
  }
  function sing(sleepy = false) {
    if (song.t >= 0) return;
    song.t = 0; song.sleepy = sleepy; song.dur = sleepy ? rand(2.2, 3.2) : rand(3, 4.5); song.next = 0.25; song.ring = sleepy ? 9 : 0.6;
  }
  function wave(dur = rand(2.2, 3.2)) { if (W.waveT < 0) { W.waveT = 0; W.waveDur = dur; } }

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
    if (J.state === 'leave') { travel = 0; free = false; setState('swim', rand(22, 36)); return; }
    if (J.state === 'return' || J.state === 'land') { setState('swim', rand(22, 36)); return; }
    if (J.state !== 'home') return;
    pop = false; setState('launch');
    events.push({ type: 'bump', amount: 0.4 });
  }
  function goHome() {
    if (J.state === 'home') { events.push({ type: 'bump', amount: 0.6 }); return; }
    if (J.state === 'launch' && !pop) { J.crouch = 0; setState('home', rand(8, 16)); return; }
    if (J.state === 'land') return;
    J.homeCall = true; J.gulpT = -1; J.breachT = -1; setState('return');
  }
  function startBreach(w, S) {
    if (J.state !== 'swim' && J.state !== 'wave') return false;
    if (clock - lastBreach < 7) return false;
    lastBreach = clock;
    breach.p0.copy(J.pos);
    breach.dir = Math.sign(J.face || 1);
    // rise as high as the screen allows (never above the top)
    breach.rise = clamp(w.hh - 1.0 * S - J.pos.y, 0.3 * S, 1.5 * S);
    setState('breach'); J.breachT = 0; W.waveT = -1;
    return true;
  }
  let lastW = null, lastS = 1;
  function happy(small = false) {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    J.excite = 1;
    happyStack = Math.min(happyStack + 1, 3);
    if (J.hb < 0.5 && !small) {
      if (!(lastW && startBreach(lastW, lastS))) wave(rand(1.6, 2.2));
    } else if (!spam && !small) events.push({ type: 'bump', amount: 0.7 });
    if (!spam) spout(small ? 0.6 : 1, true);
    events.push({ type: 'happy', small });
  }

  function openArea(w, S) {
    const x0 = -w.hw + 1.5 * S, x1 = w.hw - 1.5 * S;
    const y0 = Math.max(w.floorY + 1.4 * S, -w.hh * 0.45), y1 = w.hh - 1.2 * S;
    return { x0, x1: Math.max(x0, x1), y0, y1: Math.max(y0, y1) };
  }
  function newWaypoint(w, S) {
    const A = openArea(w, S);
    const side = J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1;
    const fx = Math.random() < 0.7 ? rand(0.45, 1) * side : rand(-1, 1);
    W.wp.set((A.x0 + A.x1) / 2 + fx * (A.x1 - A.x0) / 2, rand(A.y0, A.y1), 0);
    dockSafe(w, W.wp); // never behind the dock
    W.wpT = rand(9, 15);
  }
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(J.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  // steer so the MOUTH (not the body centre) arrives at the target
  const aimGoal = new THREE.Vector3();
  function aimMouth(w, S, target, d) {
    const k = 1 - smooth(1.2 * S, 2.6 * S, d);
    return aimGoal.set(target.x - (w.mouth.x - J.pos.x) * k, target.y - (w.mouth.y - J.pos.y) * k, 0);
  }

  function steer(dt, w, S, g, cruise, opts = {}) {
    dir.copy(g).sub(J.pos); dir.z = 0;
    const dist = dir.length();
    if (dist > 1e-5) dir.multiplyScalar(1 / dist);
    const m = 1.6 * S;
    if (!free) dir.x += (smooth(m, 0, J.pos.x + w.hw) - smooth(m, 0, w.hw - J.pos.x)) * 1.6;
    dir.y += (smooth(m, 0, J.pos.y - w.floorY - 0.5 * S) - smooth(m, 0, w.hh - J.pos.y)) * 1.6;
    for (const o of w.others ?? []) {
      tmp.copy(J.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      if (d > 1e-3 && d < 2.0 * S) dir.addScaledVector(tmp, (1 - d / (2.0 * S)) * 1.2 / d);
    }
    const hd = Math.atan2(dir.y, dir.x);
    let diff = wrap(hd - J.head);
    const behind = Math.abs(diff) > 2.1 && Math.sign(Math.cos(hd)) !== Math.sign(Math.cos(J.head)) && Math.abs(Math.cos(hd)) > 0.3;
    if (behind && !opts.noFlat) {
      J.head = wrap(Math.PI - J.head); J.headV *= -0.3; diff = wrap(hd - J.head);
      J.speed *= 0.6; facingGoal = Math.sign(Math.cos(J.head)) || 1;
    }
    J.headV = springV(0, J.headV, diff, opts.turnW ?? 1.6, 1.0, dt);
    const maxRate = (opts.maxRate ?? 1.1) * (0.6 + 0.4 * smooth(0, 2 * S, Math.abs(J.speed)));
    J.headV = clamp(J.headV, -maxRate, maxRate);
    J.head = wrap(J.head + J.headV * dt);
    speedGoal = opts.arrive ? Math.min(cruise, Math.max(opts.arriveMin ?? 0.2 * S, dist * 1.2)) : cruise;
    return dist;
  }

  function physics(dt, w, S) {
    const resp = 0.9 + (J.state === 'chase' ? 0.9 : 0.6) * smooth(0, 3 * S, speedGoal);
    const brake = J.state === 'chase' ? 2.8 : W.glide ? 0.3 : 0.8; // very long glides (but it does slow to take a star)
    J.speed = damp(J.speed, speedGoal, speedGoal > J.speed ? resp : brake, dt);
    tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
    J.vel.x = damp(J.vel.x, tmp.x, 2.5, dt); J.vel.y = damp(J.vel.y, tmp.y, 2.5, dt);
    J.pos.addScaledVector(J.vel, dt);
    const lim = 0.6 * S;
    if (!free) J.pos.x = clamp(J.pos.x, -w.hw + lim, w.hw - lim);
    J.pos.y = clamp(J.pos.y, w.floorY + 0.5 * S, w.hh - lim);
  }

  function step(dt, w) {
    clock += dt;
    const S = w.size, E = w.energy;
    lastW = w; lastS = S;
    J.t += dt;
    let exciteGoal = 0.25;
    mouthGoal = 0;
    let sweepGoal = 0, nearGoal = null, rollGoal = 0;
    happyStack = Math.max(0, happyStack - dt * 0.5);
    const sleepy = w.sleepy ?? 0;

    if (entry) {
      // swim in from just off screen on that side, above the homes, already cruising inward
      J.pos.set(entry * (w.hw + 2.0 * S), clamp(w.seat.y + 2.6 * S, w.floorY + 1.6 * S, w.hh - 1.2 * S), 0);
      J.head = entry > 0 ? Math.PI - 0.1 : 0.1; J.headV = 0; J.hb = 0;
      J.speed = speedGoal = 1.3 * S; J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
      if ('face' in J) { J.face = -entry; J.faceV = 0; } facingGoal = -entry;
      free = true; entry = 0; J.homeCall = true; setState('return');
    }
    if (free && !travel && Math.abs(J.pos.x) < w.hw - 1.2 * S) free = false; // back inside the screen

    if (J.state === 'home') {
      J.hb = damp(J.hb, 1, 6, dt);
      J.pos.copy(w.seat); J.vel.set(0, 0, 0); J.speed = 0; speedGoal = 0;
      J.head = Math.PI; J.face = damp(J.face, -1, 3, dt); facingGoal = -1;
      exciteGoal = 0;
      W.homeSpout -= dt;
      if (W.homeSpout <= 0) {
        spout(sleepy > 0.6 ? 0.2 : 0.42);
        W.homeSpout = sleepy > 0.6 ? rand(9, 14) : rand(11, 18);
      }
      // a sleepy mini-song now and then
      W.homeSong -= dt;
      if (W.homeSong <= 0) { sing(sleepy > 0.4); W.homeSong = rand(14, 22); }
      if (w.auto && J.t > J.stateDur) launch();
    } else if (J.state === 'launch') {
      exciteGoal = 0.8;
      if (!pop) {
        J.crouch = smooth(0, 0.5, J.t);
        J.pos.copy(w.seat);
        if (J.t > 0.55) {
          pop = true; J.t = 0; J.crouch = 0;
          const A = openArea(w, S);
          const sg = travel || J.homeCall ? null : nearestSugar(w.sugars); // off toward a waiting sugar
          const side = travel || (sg ? Math.sign(sg.pos.x - J.pos.x) || 1 : J.pos.x > (A.x0 + A.x1) / 2 ? -1 : 1);
          J.head = Math.atan2(1.3, 0.6 * side); J.headV = 0;
          J.speed = 1.9 * S * Math.sqrt(E); J.vel.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(J.speed);
          J.face = side; facingGoal = side;
          W.glide = false; W.glideT = rand(2.5, 4);
          events.push({ type: 'bump', amount: 1.2 });
          spout(0.7);
          W.wp.set(J.pos.x + side * 3 * S, J.pos.y + 2.4 * S, 0); W.wpT = 2;
        }
      } else {
        J.hb = 1 - smooth(0, 1.0, J.t);
        steer(dt, w, S, W.wp, 1.5 * S, { noFlat: true, turnW: 1.3 });
        physics(dt, w, S);
        if (J.t > 1.05) { J.hb = 0; if (travel) setState('leave'); else setState('swim', rand(24, 38)); }
      }
    } else if (J.state === 'land') {
      exciteGoal = 0.1;
      const k = smooth(0, 2.0, J.t);
      steer(dt, w, S, w.seat, 0.9 * S, { arrive: true, arriveMin: 0.05 * S, noFlat: true, maxRate: 2.5 });
      physics(dt, w, S);
      J.pos.lerp(w.seat, k * k * 0.25);
      J.hb = k;
      sweepGoal = 0.3;
      if (J.t > 2.1) {
        J.hb = 1; J.homeCall = false;
        events.push({ type: 'bump', amount: 0.9 }, { type: 'touchdown' });
        W.homeSpout = rand(4, 8); W.homeSong = rand(8, 14);
        setState('home', rand(9, 18));
      }
    } else if (J.state === 'breach') {
      // a slow arc up, a happy rock toward you showing the creamy belly, a soft belly-flop back down
      exciteGoal = 1;
      const t = J.t, u = t / BREACH_T;
      J.breachT = t;
      const up = Math.sin(Math.PI * Math.min(1, u * 1.08));
      const fwdX = breach.dir * 1.1 * S * smooth(0, 1, u);
      tmp.set(breach.p0.x + fwdX, breach.p0.y + breach.rise * Math.pow(Math.max(0, up), 0.8), 0);
      tmp.x = clamp(tmp.x, -w.hw + 0.7 * S, w.hw - 0.7 * S);
      J.vel.copy(tmp).sub(J.pos).divideScalar(Math.max(dt, 1e-4)); J.vel.z = 0;
      J.pos.copy(tmp);
      J.speed = J.vel.length();
      if (J.vel.lengthSq() > 1e-6) J.head = Math.atan2(J.vel.y, J.vel.x);
      facingGoal = breach.dir;
      // rocks over toward the viewer, flashing a bit of the creamy belly with a happy wiggle, and back:
      // its face stays toward you (a full barrel roll showed the belly and hid the face)
      const rk = Math.sin(Math.PI * smooth(0.18, 0.82, u));
      breach.roll = -(0.3 * rk + 0.12 * Math.sin(u * TAU * 3) * rk);
      sweepGoal = -0.2; nearGoal = 0.5 + 0.3 * Math.sin(u * Math.PI);
      if (t >= BREACH_T * 0.86 && t - dt < BREACH_T * 0.86) {
        events.push({ type: 'splash' }, { type: 'ripple', big: 1 });
      }
      if (t > BREACH_T) { J.breachT = -1; breach.roll = 0; J.speed = 0.5 * S; setState('swim', rand(14, 24)); spout(0.8, true); }
    } else {
      // swim / wave / chase / gulp / return
      J.hb = damp(J.hb, 0, 6, dt);
      const Es = J.state === 'swim' || J.state === 'wave' ? E : Math.max(E, 0.6 + 0.4 * E), sE = Math.sqrt(Es);
      if (J.state !== 'gulp') {
        const sugar = J.homeCall || travel ? null : nearestSugar(w.sugars);
        if (sugar && J.state !== 'chase') { setState('chase'); events.push({ type: 'happy', small: true }); W.glide = false; W.waveT = -1; }
        if (!sugar && J.state === 'chase') setState('swim', rand(14, 24));
        chase = sugar;
      }

      if (J.state === 'chase') {
        exciteGoal = 1; W.glide = false;
        const d = Math.hypot(w.mouth.x - chase.pos.x, w.mouth.y - chase.pos.y);
        const near = smooth(0.5 * S, 3.0 * S, d);
        const ahead = Math.cos(Math.atan2(chase.pos.y - J.pos.y, chase.pos.x - J.pos.x) - J.head);
        const lineUp = 0.4 + 0.6 * smooth(0.2, 0.85, ahead);
        steer(dt, w, S, aimMouth(w, S, chase.pos, d), (0.65 + near * 2.35) * lineUp * S * sE, { maxRate: 2.6 - 1.0 * near, turnW: 3 - 0.8 * near });
        // the mouth opens wide as it closes in
        mouthGoal = 1 - smooth(0.5 * S, 1.6 * S, d);
        // close and roughly ahead: the open mouth draws the star in on the current (fx.hold), so a big
        // slow whale never has to circle round a small star
        if (d < 1.1 * S && ahead > 0.2 && (chase.heldBy === 'whale' || (w.hold && w.hold(chase)))) {
          J.suck = (J.suck ?? 0) + dt;
          chase.pos.lerp(w.mouth, 1 - Math.exp(-dt * (2.5 + 10 * J.suck)));
        } else J.suck = 0;
        sweepGoal = 0.25 * (1 - near);
        if (d < 0.3 * S || (J.t > 4.5 && d < 0.7 * S)) { // the wide-open mouth takes it in; no circling round it
          chase.eaten = true;
          events.push({ type: 'swallow', sugar: chase });
          chase = null; J.gulpT = 0;
          setState('gulp');
        }
      } else if (J.state === 'gulp') {
        // glides on with its mouth open while the star is drawn in, closes, the throat balloons and settles
        exciteGoal = 0.7; W.glide = true;
        J.gulpT = J.t;
        tmp.set(Math.cos(J.head), Math.sin(J.head), 0).multiplyScalar(2 * S).add(J.pos);
        steer(dt, w, S, tmp, 0.3 * S, { noFlat: true });
        mouthGoal = J.t < GULP.swallow ? 1 : 1 - smooth(GULP.swallow, GULP.close, J.t);
        if (J.t >= GULP.close && J.t - dt < GULP.close) events.push({ type: 'gulp' });
        sweepGoal = 0.2;
        if (J.t > GULP.end) {
          J.gulpT = -1; setState('swim', rand(14, 24)); W.glide = false;
          happy(true);
          if (happyStack > 0 && lastW) startBreach(w, S); // a full tummy: very happy
        }
      } else if (J.state === 'leave') {
        // off on a visit: an unhurried, purposeful cruise out past the edge, rising a little
        tmp.set(travel * (w.hw + 4 * S), clamp(J.pos.y + 0.5 * S, w.floorY + 1.5 * S, w.hh - 1.3 * S), 0);
        exciteGoal = 0.4; W.glide = false;
        steer(dt, w, S, tmp, 1.4 * S * sE, { maxRate: 1.6 });
      } else if (J.state === 'return') {
        exciteGoal = 0.3;
        tmp.copy(w.seat); tmp.y += 1.2 * S; tmp.x += 0.8 * S;
        const d = steer(dt, w, S, tmp, 1.2 * S * sE, { arrive: true, arriveMin: 0.6 * S });
        if (d < 1.0 * S) setState('land');
      } else {
        // swim / wave
        W.waveCool -= dt;
        const p = w.pointer;
        const ptrOk = p?.active && p.pos.y > w.floorY + 1.0 * S;
        // a resting cursor nearby: it slows, turns its face to it and waves hello
        if (J.state === 'swim' && ptrOk && W.waveCool <= 0 && p.pos.distanceTo(J.pos) < 3.2 * S) {
          setState('wave', rand(3.2, 4.2)); W.glide = true; wave(J.stateDur - 0.4);
        }
        if (J.state === 'wave') {
          exciteGoal = 0.7;
          tmp.copy(J.pos).addScaledVector(J.vel, 0.6);
          steer(dt, w, S, ptrOk ? p.pos : tmp, 0.25 * S, { noFlat: true, maxRate: 0.8 });
          if (J.t > J.stateDur || !ptrOk) { W.waveCool = rand(12, 20); setState('swim', rand(12, 22)); newWaypoint(w, S); }
        }
        if (J.state === 'swim') {
          W.wpT -= dt;
          if (W.wpT <= 0 || W.wp.distanceTo(J.pos) < 1.4 * S || W.wp.lengthSq() === 0) newWaypoint(w, S);
          W.glideT -= dt;
          if (W.glideT <= 0) { W.glide = !W.glide; W.glideT = W.glide ? rand(2.2, 3.8) : rand(2.6, 4.6) / Math.sqrt(E); }
          W.spoutT -= dt;
          if (W.spoutT <= 0) { spout(rand(0.45, 0.8)); W.spoutT = rand(9, 16); }
          W.songT -= dt;
          if (W.songT <= 0) { sing(false); W.songT = rand(14, 24); }
          // the odd friendly wave while gliding along
          if (W.glide && W.waveT < 0 && Math.random() < dt / 9) wave();
          steer(dt, w, S, W.wp, (W.glide ? 0.45 : 0.95) * S * sE, { maxRate: 0.8, turnW: 1.3 });
          if (w.auto && J.t > J.stateDur) setState('return');
        }
      }
      if (J.state !== 'swim') W.glide = J.state === 'gulp' || J.state === 'wave';
      physics(dt, w, S);
    }

    /* ---------- the song ---------- */
    let singGoal = 0;
    if (song.t >= 0) {
      song.t += dt;
      const busy = J.state === 'chase' || J.state === 'gulp' || J.state === 'breach' || J.state === 'launch';
      if (busy) song.t = -1;
      else {
        singGoal = smooth(0, 0.3, song.t) * (1 - smooth(song.dur - 0.4, song.dur, song.t)) * (song.sleepy ? 0.45 : 0.8) * (0.7 + 0.3 * Math.sin(song.t * 5.0));
        song.next -= dt;
        if (song.next <= 0 && song.t < song.dur - 0.3) { events.push({ type: 'note', sleepy: song.sleepy }); song.next = song.sleepy ? rand(0.7, 1.0) : rand(0.38, 0.62); }
        song.ring -= dt;
        if (song.ring <= 0) { events.push({ type: 'ripple', big: 0 }); song.ring = rand(1.1, 1.6); }
        if (song.t > song.dur) song.t = -1;
      }
    }
    J.sing = damp(J.sing, singGoal, 6, dt);

    /* ---------- pose ---------- */
    const ch = Math.cos(Math.atan2(J.vel.y, J.vel.x));
    if (J.state !== 'home' && J.state !== 'wave' && J.state !== 'breach' && J.speed > 0.15 * S && Math.abs(ch) > 0.3) facingGoal = Math.sign(ch);
    if (J.state === 'wave' && w.pointer?.active) facingGoal = Math.sign(w.pointer.pos.x - J.pos.x) || facingGoal;
    J.faceV = springV(J.face, J.faceV, facingGoal, 3.0, 0.9, dt); J.face = clamp(J.face + J.faceV * dt, -1.05, 1.05);
    const sp = J.vel.length();
    const dirY = J.speed >= 0 ? J.vel.y : -J.vel.y;
    let pitchT = sp > 0.1 * S ? clamp(Math.atan2(dirY, Math.abs(J.vel.x) + 0.5 * sp), -0.55, 0.55) : 0;
    if (J.state === 'breach') pitchT = clamp(Math.atan2(J.vel.y, Math.abs(J.vel.x) + 0.3 * S), -0.9, 0.9);
    J.pitch = damp(J.pitch, pitchT, J.state === 'breach' ? 4 : 2.5, dt);
    const pitchRate = (J.pitch - pitchPrev) / Math.max(dt, 1e-4); pitchPrev = J.pitch;
    J.turn = damp(J.turn, J.headV, 3, dt);

    // waving: roll onto its side, lift the near flipper and wave it
    let waveAmt = 0, waveSwing = 0;
    if (W.waveT >= 0) {
      W.waveT += dt;
      const dur = W.waveDur ?? 2.6;
      waveAmt = smooth(0, 0.5, W.waveT) * (1 - smooth(dur - 0.5, dur, W.waveT));
      waveSwing = Math.sin(W.waveT * TAU * 1.1);
      if (W.waveT > dur) W.waveT = -1;
    }
    J.waving = waveAmt;
    // rolls a little onto its side to wave (not far: the face stays toward the viewer), none mid-breach
    rollGoal = -0.28 * waveAmt * Math.sign(J.face || 1) * (J.state === 'breach' ? 0 : 1);
    const lazy = 0.1 * Math.sin(clock * 0.45) + 0.04 * Math.sin(clock * 1.1 + 1);
    rollS.v = springV(rollS.x, rollS.v, rollGoal, 3.2, 0.8, dt); rollS.x += rollS.v * dt;
    J.roll = (clamp(-0.25 * J.turn * Math.sign(J.face || 1), -0.4, 0.4) + lazy) * (1 - J.hb) + rollS.x * (1 - J.hb) + breach.roll;
    J.bendY = damp(J.bendY, clamp(0.45 * pitchRate, -0.8, 0.8) * (1 - J.hb), 4, dt);
    J.bendZ = damp(J.bendZ, clamp(0.45 * J.faceV * Math.sign(J.face || 1), -1.0, 1.0) * (1 - J.hb), 4, dt);

    // fluke strokes: big, slow beats that follow the speed; almost still while gliding
    const v = Math.abs(J.speed) / S;
    accel = damp(accel, Math.max(0, (J.speed - prevSpeed) / Math.max(dt, 1e-4) / S), 4, dt); prevSpeed = J.speed;
    const gl = W.glide && J.hb < 0.5;
    const fT = J.state === 'home' ? 0.16 * (1 - 0.5 * sleepy) : J.state === 'launch' && !pop ? 1.2 : J.state === 'breach' ? 0.55
      : gl ? 0.22 : 0.42 + 0.3 * v + 0.3 * smooth(0, 1.5, accel);
    freq = damp(freq, fT, 2.0, dt);
    J.wavePhase = (J.wavePhase + dt * TAU * freq) % (TAU * 1000);
    const aT = J.state === 'home' ? 0.022 * (1 - 0.6 * sleepy) : J.state === 'launch' && !pop ? 0.07 : J.state === 'breach' ? 0.09
      : gl ? 0.02 : 0.085 + 0.025 * Math.min(v, 3) + 0.03 * smooth(0, 2, accel);
    J.waveAmp = damp(J.waveAmp, aT, gl ? 1.2 : 2.5, dt);
    J.bob = -0.25 * J.waveAmp * Math.cos(J.wavePhase) * (1 - J.hb) * S;
    J.strokePitch = 0.4 * J.waveAmp * Math.sin(J.wavePhase - 0.6) * (1 - J.hb);

    // flippers: a soft flap with the strokes, spread like wings for the glides, tucked at home
    const flap = 0.22 * Math.sin(J.wavePhase + 1.2) * smooth(0.03, 0.08, J.waveAmp) * (1 - J.hb);
    const glideOut = (0.38 + (gl ? 0.2 : 0)) * (1 - J.hb); // held out like soft wings
    const homeTuck = J.hb * (0.8 + 0.05 * Math.sin(clock * 0.6)); // at home they lie spread on the cake
    J.flipSweep = damp(J.flipSweep, (gl ? -0.05 : 0.12) * (1 - J.hb) + sweepGoal + 0.25 * J.hb, 3, dt);
    const nearT = nearGoal ?? (flap + glideOut + homeTuck);
    J.flipNear = nearT * (1 - waveAmt) + waveAmt * (1.45 + 0.4 * waveSwing);
    J.flipFar = flap + glideOut + homeTuck + 0.15 * waveAmt;

    J.mouth = damp(J.mouth, mouthGoal, J.state === 'gulp' ? 6 : 4, dt);
    // the throat: balloons out at the gulp, then slowly settles
    const thT = J.gulpT >= GULP.close ? 1 - smooth(GULP.close + 0.5, GULP.end, J.gulpT) : 0;
    J.throat = damp(J.throat, thT, thT > J.throat ? 7 : 2, dt);
    J.excite = damp(J.excite, exciteGoal, exciteGoal > J.excite ? 3 : 0.8, dt);

    const out = events; events = [];
    return out;
  }

  return { J, step, launch, goHome, leave, arrive, happy: () => happy(false), sing, wave };
}
