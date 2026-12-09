// brain.js: the ribbon-candy betta's behaviour and swimming (pure simulation, no meshes).
// index.js reads the pose on B every frame and reacts to the events step() returns.
//
// Motion model (reference: long-finned male bettas, Betta splendens):
// - Bettas are slow, deliberate swimmers. The pectoral fins do the fine work (hovering, backing,
//   turning in place) and the long fins mostly trail. So: gentle acceleration, low top speed, lots
//   of hovering in place with the fins billowing, and a quiet glide between moves.
// - Facing: the body turns on a slow spring between "snout right" and "snout left", passing through
//   "facing you" (a 3/4 view either way, never its back). Horizontal swimming waits for the turn,
//   so every change of direction is an elegant slow turn while the tail sweeps round behind it.
// - The body bends a little at the tail root with each lazy tail beat and against every turn; the
//   fins themselves (rig.js) are spring chains that lag, billow and fold on their own.
// - Signature: flaring. When the cursor comes close it turns to it and spreads every fin and its
//   gill frill wide for a moment (shimmering, puffed up, cute rather than cross), then relaxes.
// - Happy (click): a graceful barrel twirl, fins swirling round it. Sugar: a slow chase, a gentle
//   bite. At home it lies on the cream of its parfait, fins draped over the rim; left alone it gets
//   drowsy and falls asleep, breathing slowly, the odd tiny bubble rising.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'พักบนแก้วพาร์เฟต์', launch: 'ออกจากบ้าน', swim: 'ว่ายเล่นช้า ๆ', hover: 'ลอยโบกครีบ',
  chase: 'ไล่งับเม็ดน้ำตาล', return: 'กำลังว่ายกลับบ้าน', land: 'ลงพักที่ขอบแก้ว',
  flare: 'กางครีบอวดโฉม', twirl: 'หมุนตัวดีใจ', bite: 'งับน้ำตาลจ๊ับ', drowsy: 'ง่วงนอน', sleep: 'หลับปุ๋ย',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// yaw for a facing value F: +1 snout right (3/4 view), 0 facing the viewer, -1 snout left
export const SIDE_YAW = 0.5;
export const HOME_F = 0.6;
export const yawOf = (F) => -Math.PI / 2 + F * (Math.PI / 2 - SIDE_YAW);
export const MOUTH = 0.37; // snout tip, model units ahead of the origin

/**
 * world (every step): size, energy, auto, seat() → Vector3 (body origin when home), floorY, hw, hh,
 *   sugars, pointer {active, pos}, others [{id, pos}]
 * output on B: pos, vel, F (facing), yaw (with the look offset), pitch, roll (with the twirl), bend
 *   (tail root, + = tail toward +Z), swim (0..1 effort), phase (fin wave phase, rad), flare (0..1),
 *   bite (0..1 mouth open), droop (fins hanging: 0 swimming .. 1 resting .. 1.3 asleep), drowsy,
 *   asleep (0..1), happy (0..1 recent joy), wide (0..1 eyes wide), puff (body scale factor), state
 * events: {type:'state', state} | {type:'happy'} | {type:'eat', sugar} | {type:'bump', amount}
 *   | {type:'flare'} | {type:'bubble', big} | {type:'touchdown'}
 */
export function createBrain() {
  const B = {
    state: 'home', t: 0, dur: rand(8, 16),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    F: HOME_F, Fv: 0, Ft: HOME_F, yaw: yawOf(HOME_F), look: 0, lookV: 0,
    pitch: 0, pitchV: 0, roll: 0, rollV: 0, twirl: 0, twirlV: 0, twirlTarget: 0,
    bend: 0, bendV: 0, swim: 0, phase: 0, beat: 0,
    flare: 0, flareT: 9, bite: 0, biteT: 9, droop: 1, drowsy: 0, asleep: 0, happy: 0, wide: 0, puff: 1,
    quiet: 0, homeCall: false, hovering: 0,
  };
  let events = [];
  let clock = 0, lastHappy = -9, turnWant = 0, lastBubble = 0;
  const goal = new THREE.Vector3(), tmp = new THREE.Vector3(), seatV = new THREE.Vector3(), mouth = new THREE.Vector3();
  let biteSugar = null, landFrom = new THREE.Vector3();
  const wander = { mode: 'cruise', t: 0, next: rand(5, 9), target: new THREE.Vector3(), has: false };

  function setState(s, dur = 0) { if (B.state !== s) events.push({ type: 'state', state: s }); B.state = s; B.t = 0; B.dur = dur; }

  // visits: travel = ±1 while it swims off screen that way (the return swim, aimed past the edge);
  // loose = side walls off while it is outside the screen; entry = an arrival from that edge
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    loose = true;
    if (B.state === 'home' || B.state === 'land') { launch(); travel = dir || 1; }
    else { travel = dir || 1; B.homeCall = true; setState('return'); }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function launch() {
    if (travel && B.state === 'return') { travel = 0; loose = false; }
    B.homeCall = false;
    if (B.state === 'return' || B.state === 'land') { setState('swim', rand(20, 32)); return; }
    if (B.state !== 'home') return;
    B.quiet = 0;
    setState('launch');
  }
  function goHome() {
    if (B.state === 'home') { B.vel.y -= 0.1; events.push({ type: 'bump', amount: 0.5 }); return; }
    if (B.state === 'land') return;
    if (B.state === 'launch' && B.t < 0.45) { setState('home', rand(8, 16)); return; }
    B.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    B.twirlTarget = Math.min(B.twirlTarget + TAU, B.twirl + TAU * 1.25);
    B.happy = 1; B.quiet = 0;
    if (!spam && B.state !== 'home' && B.state !== 'land') B.vel.y += 0.45 * (W?.size ?? 1);
    events.push({ type: 'happy' });
  }
  let W = null;

  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(B.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  function openArea(w, S) {
    const x0 = -w.hw + 1.3 * S, x1 = w.hw - 1.3 * S;
    const y0 = Math.max(w.floorY + 1.4 * S, -w.hh * 0.4), y1 = w.hh - 1.0 * S;
    return { x0, x1: Math.max(x0, x1), y0, y1: Math.max(y0, y1) };
  }
  function pickTarget(w, S) {
    const A = openArea(w, S);
    // mostly sideways moves of moderate length, a little up or down: bettas patrol their tank
    for (let i = 0; i < 6; i++) {
      const dx = rand(1.5, 4.5) * S * (Math.random() < 0.5 ? -1 : 1), dy = rand(-1.2, 1.2) * S;
      wander.target.set(clamp(B.pos.x + dx, A.x0, A.x1), clamp(B.pos.y + dy, A.y0, A.y1), 0);
      if (Math.abs(wander.target.x - B.pos.x) > 1 * S) break;
    }
    dockSafe(w, wander.target); // never behind the dock
    wander.has = true;
  }

  // soft walls, then a hard stop just off screen
  function water(dt, w, S) {
    const m = 0.9 * S;
    if (!loose) B.vel.x += (smooth(m, 0, B.pos.x + w.hw) - smooth(m, 0, w.hw - B.pos.x)) * 2.5 * S * dt;
    B.vel.y -= smooth(m, 0, w.hh - B.pos.y) * 2.5 * S * dt;
    if (B.state !== 'land') B.vel.y += smooth(0.9 * S, 0.2 * S, B.pos.y - w.floorY) * 2.5 * S * dt;
    // others: drift apart gently
    for (const o of w.others ?? []) {
      tmp.copy(B.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      const R = (o.id === 'whale' ? 2.4 : 1.3) * S; // the whale is big: give it more room
      if (d > 1e-4 && d < R) B.vel.addScaledVector(tmp, (1 - d / R) * 1.2 * S * dt / d);
    }
    B.pos.addScaledVector(B.vel, dt);
    const lx = 0.45 * S;
    if (!loose && B.pos.x < -w.hw + lx) { B.pos.x = -w.hw + lx; B.vel.x = Math.max(0, B.vel.x); }
    if (!loose && B.pos.x > w.hw - lx) { B.pos.x = w.hw - lx; B.vel.x = Math.min(0, B.vel.x); }
    if (B.pos.y > w.hh - 0.35 * S) { B.pos.y = w.hh - 0.35 * S; B.vel.y = Math.min(0, B.vel.y); }
    if (B.state !== 'land' && B.pos.y < w.floorY + 0.45 * S) { B.pos.y = w.floorY + 0.45 * S; B.vel.y = Math.max(0, B.vel.y); }
  }

  // steer toward a goal: wants a facing, swims sideways only once turned toward it
  function steer(dt, g, speed, S, arrive) {
    tmp.copy(g).sub(B.pos); tmp.z = 0;
    const dist = tmp.length();
    const sp = speed * smooth(0, arrive, dist);
    const vx = dist > 1e-4 ? tmp.x / dist * sp : 0, vy = dist > 1e-4 ? tmp.y / dist * sp : 0;
    // turn toward the goal when it is clearly to the other side for a moment (no flip-flopping)
    const side = Math.sign(tmp.x);
    if (Math.abs(tmp.x) > 0.35 * S && side !== Math.sign(B.Ft)) { turnWant += dt; if (turnWant > 0.35) { B.Ft = side; turnWant = 0; } }
    else turnWant = 0;
    const aligned = clamp(B.F * Math.sign(vx || 1), 0, 1);
    const ax = vx * smooth(0.25, 0.85, aligned);
    B.vel.x = damp(B.vel.x, ax, 1.1, dt);
    B.vel.y = damp(B.vel.y, vy * (0.55 + 0.45 * aligned), 1.3, dt);
    return dist;
  }

  function mouthAt(S, out) {
    const yaw = B.yaw, c = Math.cos(B.pitch);
    return out.set(B.pos.x + Math.cos(yaw) * c * MOUTH * S, B.pos.y + Math.sin(B.pitch) * MOUTH * S, B.pos.z - Math.sin(yaw) * c * MOUTH * S);
  }

  function step(dt, w) {
    W = w; clock += dt;
    const S = w.size, E = w.energy, sE = Math.sqrt(E);
    B.t += dt;
    seatV.copy(w.seat());
    let pitchT = 0, rollT = 0, lookT = 0, droopT = 0.25, swimT = 0, Fhome = null;
    let flareOK = true;

    // pointer: quiet time, flare trigger
    let ptrNear = 0, ptrSide = 0;
    if (w.pointer?.active) {
      tmp.copy(w.pointer.pos).sub(B.pos); tmp.z = 0;
      const d = tmp.length();
      ptrNear = 1 - smooth(1.0 * S, 2.6 * S, d);
      ptrSide = Math.sign(tmp.x) || 1;
      if (d < 2.2 * S) B.quiet = Math.min(B.quiet, 1);
      if (d < 1.35 * S && B.flareT > 5.5 && B.state !== 'chase' && B.state !== 'launch' && B.state !== 'land' && B.biteT > 0.6) {
        B.flareT = 0; events.push({ type: 'flare' });
        if (B.asleep > 0.3) B.quiet = 0; // woken by the cursor: still flares, a little sleepily
      }
    }
    B.quiet += dt;
    B.flareT += dt;
    const flareEnv = smooth(0, 0.35, B.flareT) * (1 - smooth(1.5, 2.4, B.flareT));

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      B.pos.set(entry * (w.hw + 1.4 * S), clamp(seatV.y + 2.3 * S, w.floorY + 1.6 * S, w.hh - 1.4 * S), 0);
      B.vel.set(-entry * 0.6 * S, 0, 0);
      B.F = B.Ft = -entry; B.Fv = 0;
      loose = true; entry = 0; B.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(B.pos.x) < w.hw - 1.0 * S) loose = false; // back inside the screen
    if (B.state === 'home') {
      const k = Math.exp(-dt * 6);
      B.pos.lerp(seatV, 1 - k); B.vel.set(0, 0, 0);
      Fhome = HOME_F;
      droopT = 1 + 0.3 * B.asleep;
      pitchT = -0.06 - 0.05 * B.asleep; rollT = 0.05;
      B.pos.y += 0.006 * S * Math.sin(clock * TAU / (B.asleep > 0.5 ? 5 : 3.6)) * (1 - k);
      if (w.auto && B.t > B.dur && B.asleep < 0.5) launch();
      if (B.asleep > 0.8 && clock - lastBubble > rand(5, 9)) { lastBubble = clock; events.push({ type: 'bubble', big: false }); }
    } else if (B.state === 'launch') {
      // anticipation: fins gather, a little dip into the cream, then a soft glide up off the rim
      Fhome = HOME_F;
      droopT = 0.15;
      if (B.t < 0.45) {
        const k = smooth(0, 0.45, B.t);
        B.pos.lerp(tmp.copy(seatV).setY(seatV.y - 0.04 * S * k), 1 - Math.exp(-dt * 10)); B.vel.set(0, 0, 0);
        pitchT = -0.1 * k;
      } else {
        if (B.t - dt < 0.45) { B.vel.set((travel || 1) * 0.35 * S * sE, 1.05 * S * sE, 0); events.push({ type: 'bump', amount: 0.9 }); }
        B.vel.multiplyScalar(Math.exp(-dt * 0.9));
        water(dt, w, S);
        pitchT = 0.35; swimT = 0.8;
        if (B.t > 1.5) { if (travel) { B.homeCall = true; setState('return'); } else setState('swim', rand(22, 36)); wander.has = false; wander.mode = 'cruise'; }
      }
    } else if (B.state === 'land') {
      // ease onto the cream on a spring, turning to the home pose on the way
      Fhome = HOME_F;
      const k = smooth(0, 1.6, B.t);
      const tx = seatV.x, ty = seatV.y + (landFrom.y - seatV.y) * (1 - k) * 0.35;
      B.vel.x = springV(B.pos.x, B.vel.x, tx, 3.2, 0.95, dt);
      B.vel.y = springV(B.pos.y, B.vel.y, ty, 3.2 + 1.2 * k, 0.9, dt);
      B.pos.addScaledVector(B.vel, dt);
      droopT = 0.3 + 0.7 * k; pitchT = -0.12 * k;
      flareOK = false;
      if ((k >= 1 && B.pos.distanceTo(seatV) < 0.04 * S) || B.t > 3) {
        B.homeCall = false; B.quiet = Math.min(B.quiet, 0);
        events.push({ type: 'bump', amount: 0.7 + 0.4 * Math.min(1, Math.abs(B.vel.y) / S) }, { type: 'touchdown' });
        setState('home', rand(10, 18));
      }
    } else {
      // free: swim / chase / return
      const sugar = B.biteT < 0.5 ? biteSugar : nearestSugar(w.sugars);
      if (sugar && !B.homeCall) { if (B.state !== 'chase') setState('chase'); }
      else if (B.state === 'chase') { setState('swim', rand(14, 24)); wander.has = false; }
      mouthAt(S, mouth);

      if (B.state === 'chase' && sugar) {
        // place the mouth on the sugar, then a gentle bite
        goal.copy(sugar.pos).sub(tmp.copy(mouth).sub(B.pos).setZ(0));
        const d = steer(dt, goal, 1.6 * S * Math.max(0.7, sE), S, 0.9 * S);
        if (Math.abs(sugar.pos.x - B.pos.x) > 0.2 * S) B.Ft = Math.sign(sugar.pos.x - B.pos.x);
        swimT = 0.5 + 0.5 * smooth(0, 1.5 * S, d);
        lookT = clamp((sugar.pos.y - mouth.y) / S, -0.5, 0.5) * 0.2;
        pitchT = clamp((sugar.pos.y - mouth.y) / S * 0.9, -0.35, 0.35);
        flareOK = false;
        const md = Math.hypot(sugar.pos.x - mouth.x, sugar.pos.y - mouth.y);
        if (B.biteT > 0.6 && md < 0.22 * S) { B.biteT = 0; biteSugar = sugar; B.vel.addScaledVector(tmp.set(Math.sign(B.F || 1), 0, 0), 0.25 * S); }
        if (B.biteT < 0.5 && biteSugar && !biteSugar.eaten && B.biteT >= 0.13) {
          biteSugar.eaten = true; events.push({ type: 'eat', sugar: biteSugar });
          B.happy = Math.max(B.happy, 0.8);
        }
      } else if (B.state === 'swim') {
        wander.t += dt;
        if (!wander.has) pickTarget(w, S);
        if (wander.mode === 'cruise') {
          const d = steer(dt, wander.target, 0.75 * S * sE, S, 1.0 * S);
          swimT = 0.3 + 0.5 * smooth(0, 1.2 * S, d);
          if (d < 0.35 * S || wander.t > 9) { wander.mode = 'hover'; wander.t = 0; wander.next = rand(2.2, 5) / sE; }
        } else {
          // hovering: hold still in the water, turn to show its face, fins billowing
          B.vel.multiplyScalar(Math.exp(-dt * 1.4));
          B.vel.y += 0.05 * S * Math.sin(clock * 1.3) * dt;
          B.Ft = (Math.sign(B.Ft) || 1) * 0.5;
          swimT = 0.12;
          lookT = 0.12 * Math.sin(clock * 0.7);
          if (wander.t > wander.next) { wander.mode = 'cruise'; wander.t = 0; pickTarget(w, S); }
        }
        droopT = wander.mode === 'hover' ? 0.45 : 0.2;
        if (w.auto && B.t > B.dur) setState('return');
      }
      if (B.state === 'return') {
        goal.copy(seatV); goal.y += 0.7 * S; goal.x -= 0.15 * S;
        if (travel) goal.set(travel * (w.hw + 4 * S), clamp(B.pos.y + 0.4 * S, w.floorY + 1.4 * S, w.hh - 1.3 * S), 0); // leaving: out past the edge
        const d = steer(dt, goal, 0.95 * S * Math.max(0.8, sE), S, 0.9 * S);
        swimT = 0.3 + 0.5 * smooth(0, 1.2 * S, d);
        if (d < 0.45 * S && B.vel.length() < 0.8 * S) {
          // land facing the home way round: turn first if needed
          B.Ft = HOME_F;
          if (B.F > 0.3) { landFrom.copy(B.pos); setState('land'); }
        }
      }
      // pitch with the climb, bank a touch into turns
      if (B.state !== 'chase') pitchT = clamp(B.vel.y / (Math.abs(B.vel.x) + 0.6 * S) * 0.7, -0.32, 0.32);
      water(dt, w, S);
    }

    /* ---------- flare ---------- */
    let flare = flareOK ? flareEnv : 0;
    if (B.state === 'home' && B.asleep > 0.3) flare *= 0.6;
    if (flare > 0.05 && B.state !== 'home') {
      // turn to the cursor, ease to a stop, lift the chin a touch
      B.Ft = ptrSide ? ptrSide * 0.8 : B.Ft; // broadside: bettas show off their fins side-on
      B.vel.multiplyScalar(Math.exp(-dt * 3 * flare));
      pitchT = pitchT * (1 - flare) + 0.08 * flare;
    }
    if (flare > 0.05 && B.state === 'home') lookT += ptrSide * 0.25 * flare;
    B.flare = damp(B.flare, flare, 9, dt);

    /* ---------- facing, body ---------- */
    const Ft = Fhome ?? B.Ft;
    B.Fv = springV(B.F, B.Fv, Ft, 1.9, 0.92, dt); B.F += B.Fv * dt;
    B.F = clamp(B.F, -1.05, 1.05);
    B.lookV = springV(B.look, B.lookV, lookT, 4, 0.9, dt); B.look += B.lookV * dt;
    B.yaw = yawOf(B.F) + B.look;

    B.swim = damp(B.swim, swimT, 2, dt);
    // fins wave faster with effort; slow, dreamy billow when hovering or asleep
    B.phase += dt * TAU * (0.32 + 0.55 * B.swim + 0.25 * B.flare) * (1 - 0.4 * B.asleep);
    B.beat += dt * TAU * (0.8 + 0.9 * B.swim);
    // tail root: a lazy beat while swimming, swings against a turn
    const bendT = 0.32 * B.swim * Math.sin(B.beat) - clamp(B.Fv, -2, 2) * 0.35 + 0.04 * Math.sin(clock * 0.9);
    B.bendV = springV(B.bend, B.bendV, bendT, 7, 0.7, dt); B.bend += B.bendV * dt;

    B.pitchV = springV(B.pitch, B.pitchV, pitchT, 3.2, 0.85, dt); B.pitch += B.pitchV * dt;
    rollT += clamp(-B.Fv * 0.18, -0.25, 0.25);
    B.rollV = springV(B.roll, B.rollV, rollT, 3.5, 0.8, dt); B.roll += B.rollV * dt;
    // happy twirl: a spring toward whole turns, with a soft settle
    B.twirlV = springV(B.twirl, B.twirlV, B.twirlTarget, 4.2, 0.72, dt); B.twirl += B.twirlV * dt;
    if (B.twirlTarget >= TAU && Math.abs(B.twirl - B.twirlTarget) < 0.003 && Math.abs(B.twirlV) < 0.02) { B.twirl -= B.twirlTarget; B.twirlTarget = 0; }
    B.twirling = Math.abs(B.twirlTarget - B.twirl) > 0.08 || Math.abs(B.twirlV) > 0.4;

    /* ---------- moods ---------- */
    const atHome = B.state === 'home';
    B.drowsy = damp(B.drowsy, atHome ? smooth(12, 18, Math.min(B.t, B.quiet)) : 0, 0.8, dt);
    B.asleep = damp(B.asleep, atHome ? smooth(24, 32, Math.min(B.t, B.quiet)) : 0, 0.5, dt);
    if (B.asleep > 0.5) droopT = Math.max(droopT, 1.3);
    B.droop = damp(B.droop, droopT * (1 - B.flare), 1.6, dt);
    B.happy = Math.max(0, B.happy - dt * 0.55);
    B.wide = damp(B.wide, Math.max(B.flare, 0.6 * ptrNear * (1 - B.asleep)), 5, dt);
    B.biteT += dt;
    const bt = B.biteT;
    B.bite = bt < 0.1 ? smooth(0, 0.1, bt) : bt < 0.35 ? 1 - smooth(0.1, 0.35, bt) : 0;
    const breath = Math.sin(clock * TAU / (B.asleep > 0.5 ? 5 : 3.6));
    B.puff = 1 + 0.045 * B.flare + 0.008 * breath * (0.4 + B.asleep);

    const out = events; events = [];
    return out;
  }

  function status() {
    if (B.flare > 0.4) return LABEL.flare;
    if (B.twirling) return LABEL.twirl;
    if (B.biteT < 0.4) return LABEL.bite;
    if (B.state === 'home') return B.asleep > 0.6 ? LABEL.sleep : B.drowsy > 0.5 ? LABEL.drowsy : LABEL.home;
    if (B.state === 'swim' && wander.mode === 'hover') return LABEL.hover;
    return LABEL[B.state] ?? B.state;
  }

  return { leave, arrive,
    B, step, launch, goHome, happy, status,
    placeAt(p) { B.pos.copy(p); B.vel.set(0, 0, 0); },
  };
}
