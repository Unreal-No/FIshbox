// brain.js: the marshmallow seahorse's behaviour and swimming (pure simulation, no meshes).
// index.js reads the pose on S every frame and reacts to the events step() returns.
//
// Motion model (reference: dwarf seahorses, Hippocampus zosterae):
// - Seahorses swim upright. The dorsal fin flutters fast and pushes the body along the way the snout
//   points; the little pectoral fins steer. They are slow and dignified: a lot of hovering, gentle
//   bobbing, and moving up and down (by trimming buoyancy) more readily than sideways.
// - Facing: the body turns as a whole on a slow spring between "snout right" and "snout left",
//   passing through "facing you" (3/4 view in both directions). It only turns round when the goal
//   stays on the other side for a while, so it never flips back and forth.
// - Water: momentum with drag; horizontal thrust only along the facing (none while facing you),
//   vertical "buoyancy" control on its own spring; the body leans into the swim a little.
// - Tail: a curl amount (0 hanging .. 1.3 tight spiral) on an under-damped spring, so it curls and
//   uncurls with a little overshoot; a wrap amount (0..1) for hooking it round the lollipop stick.
// - Wander: a target that drifts mostly up and down; pauses where it curls its tail and hangs there
//   bobbing; now and then it turns to face you for a moment.
// - Moods: courtship nods when the cursor lingers nearby; a twirl with a bounce when happy; drowsy
//   and then asleep after a long quiet time at home.
import { dockSafe } from '../manners.js';
import * as THREE from 'three';

export const LABEL = {
  home: 'เกาะก้านอมยิ้ม', launch: 'คลายหางออกจากบ้าน', swim: 'ว่ายเล่น', pause: 'ลอยพักขดหาง',
  chase: 'ไล่ดูดเม็ดน้ำตาล', slurp: 'ดูดน้ำตาลจุ๊บ', return: 'กำลังว่ายกลับบ้าน', land: 'เอาหางเกี่ยวก้านอมยิ้ม',
  bow: 'โค้งทักทาย', happy: 'หมุนตัวดีใจ', drowsy: 'ง่วงนอน', sleep: 'หลับปุ๋ย',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// yaw for a facing value F: +1 snout to the right (3/4), 0 facing the viewer, -1 snout to the left
export const SIDE_YAW = 0.55;
export const HOME_F = 0.8; // at home: snout to the right, a 3/4 view a little more toward you
export const yawOf = (F) => -Math.PI / 2 + F * (Math.PI / 2 - SIDE_YAW);

/**
 * world (every step): size, energy, auto, seat() → Vector3 (body origin when home), floorY, hw, hh,
 *   sugars, pointer {active, pos}, others [{pos}], snout: Vector3 (snout tip, world, last frame),
 *   head: Vector3 (between the eyes, world, last frame)
 * pose on S: pos, vel, F (facing), yaw, bow (lean, + = snout up), roll, squash, fin (0..1 flutter
 *   effort), finPhase, curl, wrap, excite, drowsy, asleep, nod, blush, happyAge, state, sub
 * events: {type:'state'} | {type:'happy'} | {type:'eat', sugar} | {type:'slurp', sugar}
 *   | {type:'homeBump', amount} | {type:'touchdown'} | {type:'bubble', pos, strength}
 */
export function createBrain() {
  const S = {
    state: 'home', sub: '', t: 0, stateDur: rand(8, 14),
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    F: HOME_F, FV: 0, Fgoal: HOME_F, yaw: yawOf(HOME_F),
    bow: 0, bowV: 0, roll: 0, rollV: 0, squash: 1, squashV: 0,
    fin: 0.15, finPhase: 0, curl: 0.4, curlV: 0, wrap: 1, wrapV: 0,
    excite: 0, drowsy: 0, asleep: 0, nod: 0, blush: 0, happyAge: 9, homeCall: false,
    target: new THREE.Vector3(), bob: 0, spin: 0, slurpT: 0, sugar: null,
  };
  let events = [];
  const tmp = new THREE.Vector3(), seatV = new THREE.Vector3(), goal = new THREE.Vector3();
  const spin = { t: 9, amp: 0 }; // happy wiggle (it turns its face to you; a full twirl showed its back)
  const wander = { mode: 'drift', t: 0, next: rand(6, 10), nt: rand(0, 100), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU)] };
  const nod = { t: 9, cool: 3, side: 1 };
  let clock = 0, lastHappy = -9, lastTurn = -9, homeT = 0, quietT = 0, landFrom = new THREE.Vector3();
  let bubbleT = rand(1, 3);

  function setState(s, dur = 0) { S.state = s; S.t = 0; S.stateDur = dur; events.push({ type: 'state', state: s }); }

  // visits: travel = ±1 while it swims off screen that way (the return swim, aimed past the edge);
  // loose = side walls off while it is outside the screen; entry = an arrival from that edge
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    loose = true;
    if (S.state === 'home' || S.state === 'land') { launch(); travel = dir || 1; }
    else { travel = dir || 1; S.homeCall = true; setState('return'); }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function launch() {
    if (travel && S.state === 'return') { travel = 0; loose = false; }
    S.homeCall = false; quietT = 0;
    if (S.state === 'home' || S.state === 'land') { S.popped = false; setState('launch'); return; }
    if (S.state === 'return') setState('swim', rand(20, 34));
  }
  function goHome() {
    quietT = 0;
    if (S.state === 'home' || S.state === 'land') { S.squashV -= 0.8; return; }
    if (S.state === 'launch' && S.t < 0.35) { setState('home', rand(8, 16)); return; }
    S.homeCall = true; S.sugar = null; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock; quietT = 0;
    // a happy wiggle facing you; repeated clicks make it a bit bigger, up to a cap
    spin.amp = Math.min(1.35, (spin.t < 1.3 ? spin.amp : 0) + (spam ? 0.25 : 1)); spin.t = 0;
    S.squashV += spam ? -0.5 : -1.3; S.excite = 1; S.happyAge = 0;
    const free = S.state !== 'home' && S.state !== 'land' && S.state !== 'launch';
    if (!spam && free) S.vel.y += 0.75 * (W?.size ?? 1); // a little upright bounce
    if (!spam) S.curlV += 3; // the tail curls up with joy
    events.push({ type: 'happy' });
  }

  // smooth noise in [-1, 1]
  const n1 = (t) => 0.55 * Math.sin(t * 0.31 + wander.ph[0]) + 0.3 * Math.sin(t * 0.83 + wander.ph[1]) + 0.15 * Math.sin(t * 1.71 + wander.ph[2]);
  const n2 = (t) => 0.55 * Math.sin(t * 0.23 + wander.ph[2]) + 0.3 * Math.sin(t * 0.67 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.37 + wander.ph[1] * 0.7);

  function openArea(w, Z) {
    const x0 = -w.hw + 1.3 * Z, x1 = w.hw - 1.3 * Z;
    const y0 = Math.max(w.floorY + 1.2 * Z, -w.hh * 0.45), y1 = w.hh - 1.0 * Z;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }

  function updateWander(dt, w, Z, E) {
    const A = openArea(w, Z);
    wander.t += dt;
    if (wander.mode === 'drift') {
      wander.nt += dt * 0.6 * E;
      // x moves slowly (a few long legs), y roams more freely: up-and-down drifting
      S.target.set(A.cx + A.rx * clamp(1.25 * n1(wander.nt * 0.55), -1, 1), A.cy + A.ry * clamp(1.4 * n2(wander.nt * 1.3), -1, 1), 0);
      if (wander.t > wander.next) {
        wander.t = 0;
        const r = Math.random();
        if (r < 0.45) { wander.mode = 'pause'; wander.next = rand(2.5, 5) / Math.sqrt(E); }
        else if (r < 0.65) { wander.mode = 'look'; wander.next = rand(1.8, 3); }
        else wander.next = rand(5, 9);
      }
    } else {
      S.target.copy(S.pos);
      if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(6, 11); }
    }
    dockSafe(w, S.target); // never behind the dock
    return wander.mode;
  }

  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(S.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  let W = null;
  function swimPhysics(dt, w, Z, desVx, desVy, effort, chase) {
    // horizontal: the fin pushes along the facing; nothing while facing the viewer
    const along = Math.abs(S.F) < 0.25 ? 0 : Math.sign(S.F) * smooth(0.25, 0.8, Math.abs(S.F));
    const want = desVx * along > 0 ? Math.abs(desVx) : 0; // only pushes forward, never backs up
    const ax = along * clamp(want - S.vel.x * Math.sign(along || 1), -0.2 * Z, 2 * Z) * (chase ? 2.4 : 1.4);
    S.vel.x += ax * dt;
    // vertical: buoyancy trim, a soft spring on the vertical speed
    S.vel.y += (desVy - S.vel.y) * (chase ? 2.4 : 1.3) * dt;
    S.vel.multiplyScalar(Math.exp(-dt * (0.9 + 0.5 * S.vel.length() / Z)));
    // others: drift gently apart
    for (const o of w.others ?? []) {
      tmp.copy(S.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length();
      const R = (o.id === 'whale' ? 2.6 : 1.6) * Z; // the whale is big: give it more room
      if (d > 1e-3 && d < R) S.vel.addScaledVector(tmp, (R - d) / d * 0.9 * dt);
    }
    // soft walls, then a hard stop
    const m = 0.8 * Z;
    if (!loose) S.vel.x += (smooth(m, 0, S.pos.x + w.hw) - smooth(m, 0, w.hw - S.pos.x)) * 2.5 * Z * dt;
    S.vel.y -= smooth(m, 0, w.hh - 0.7 * Z - S.pos.y) * 2.5 * Z * dt;
    const low = w.floorY + (chase ? 0.25 : 0.75) * Z;
    S.vel.y += smooth(0.4 * Z, 0, S.pos.y - low) * 2.5 * Z * dt;
    S.pos.addScaledVector(S.vel, dt);
    S.pos.z = damp(S.pos.z, 0, 1.5, dt);
    const lim = 0.35 * Z;
    if (!loose && S.pos.x < -w.hw + lim) { S.pos.x = -w.hw + lim; S.vel.x = Math.max(0, S.vel.x); }
    if (!loose && S.pos.x > w.hw - lim) { S.pos.x = w.hw - lim; S.vel.x = Math.min(0, S.vel.x); }
    if (S.pos.y > w.hh - 0.7 * Z) { S.pos.y = w.hh - 0.7 * Z; S.vel.y = Math.min(0, S.vel.y); }
    if (S.pos.y < low - 0.15 * Z) { S.pos.y = low - 0.15 * Z; S.vel.y = Math.max(0, S.vel.y); }
    S.fin = damp(S.fin, effort, 4, dt);
  }

  // turn round (slowly, as a whole) toward a side, with hysteresis
  function faceToward(dx, Z, minGap = 1.4) {
    const side = Math.sign(S.Fgoal) || 1;
    if (Math.abs(dx) > 0.3 * Z && Math.sign(dx) !== side && clock - lastTurn > minGap) { S.Fgoal = Math.sign(dx); lastTurn = clock; }
    else if (Math.abs(S.Fgoal) < 0.9 && Math.abs(dx) > 0.15 * Z) { S.Fgoal = Math.sign(dx); lastTurn = clock; }
  }

  function step(dt, world) {
    W = world; clock += dt;
    const Z = world.size, E = world.energy;
    S.t += dt; S.happyAge += dt; quietT += dt;
    seatV.copy(world.seat());
    let desBow = 0, curlGoal = 0.55, wrapGoal = 0, exciteGoal = 0.25, finGoal = 0.35, blushGoal = 0.12;
    let sub = '';
    const atHome = S.state === 'home';
    homeT = atHome ? homeT + dt : 0;

    // pointer: courtship nods when the cursor lingers near the head
    let ptrNear = 0;
    if (world.pointer?.active && world.head) {
      const d = world.pointer.pos.distanceTo(world.head);
      ptrNear = 1 - smooth(1.2 * Z, 2.6 * Z, d);
      if (ptrNear > 0.3) quietT = Math.min(quietT, 3);
    }
    nod.t += dt; nod.cool -= dt;
    const nodding = nod.t < 2.6;
    if (!nodding && nod.cool <= 0 && ptrNear > 0.6 && S.state !== 'chase' && S.state !== 'launch' && S.state !== 'land' && S.asleep < 0.5) {
      nod.t = 0; nod.cool = rand(6, 10); nod.side = Math.sign(world.pointer.pos.x - S.pos.x) || 1;
    }
    // two slow bows, the second a little deeper
    S.nod = nod.t < 2.6 ? -Math.pow(Math.sin(Math.PI * Math.min(1, nod.t / 1.1)), 2) * 0.22 * (nod.t < 1.1 ? 1 : 0)
      - (nod.t >= 1.2 ? Math.pow(Math.sin(Math.PI * Math.min(1, (nod.t - 1.2) / 1.3)), 2) * 0.3 : 0) : 0;
    if (nodding) { blushGoal = 0.45; sub = 'bow'; }

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      S.pos.set(entry * (world.hw + 1.4 * Z), clamp(seatV.y + 2.3 * Z, world.floorY + 1.6 * Z, world.hh - 1.4 * Z), 0);
      S.vel.set(-entry * 0.5 * Z, 0, 0);
      S.F = S.Fgoal = -entry;
      loose = true; entry = 0; S.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(S.pos.x) < world.hw - 1.0 * Z) loose = false; // back inside the screen
    if (S.state === 'home') {
      // clinging to the stick, swaying with it; drowsy, then asleep after a long quiet time
      S.pos.copy(seatV); S.vel.set(0, 0, 0);
      S.drowsy = damp(S.drowsy, smooth(7, 13, Math.min(homeT, quietT)), 1.5, dt);
      S.asleep = damp(S.asleep, smooth(20, 30, Math.min(homeT, quietT)), 1.2, dt);
      S.Fgoal = HOME_F; wrapGoal = 1; curlGoal = 0.6; exciteGoal = 0;
      finGoal = 0.12 * (1 - S.asleep);
      desBow = -0.05 * S.asleep + 0.025 * Math.sin(clock * 0.5) * (1 + S.asleep);
      if (S.asleep > 0.5) sub = 'sleep'; else if (S.drowsy > 0.5) sub = 'drowsy';
      if (world.auto && S.t > S.stateDur) launch();
      S.fin = damp(S.fin, finGoal, 2, dt);
    } else {
      S.drowsy = damp(S.drowsy, 0, 3, dt); S.asleep = damp(S.asleep, 0, 4, dt);
    }

    if (S.state === 'launch') {
      // unhook the tail, a little crouch, then rise off the stick with a burst of fin
      wrapGoal = 0; curlGoal = 0.5; finGoal = 1; exciteGoal = 0.7;
      if (S.t < 0.45) { S.pos.copy(seatV); S.pos.y -= 0.03 * Z * Math.sin(Math.PI * S.t / 0.45); S.fin = damp(S.fin, 1, 5, dt); desBow = -0.12; }
      else {
        if (!S.popped) { S.popped = true; S.vel.set(0.25 * Z * Math.sign(S.F || 1), 1.0 * Z, 0); events.push({ type: 'homeBump', amount: 1.2 }); S.squashV += 1.2; }
        S.Fgoal = Math.sign(S.F || 1);
        swimPhysics(dt, world, Z, 0.3 * Z * Math.sign(S.F || 1), 0.6 * Z, 1, false);
        desBow = 0.06;
        if (S.t > 1.3) { if (travel) { S.homeCall = true; setState('return'); } else setState('swim', rand(22, 36)); wander.mode = 'drift'; wander.t = 0; }
      }
    } else if (S.state === 'land') {
      // ease onto the seat on a spring, turn to the home pose, then hook the tail round the stick
      const k = smooth(0, 1.3, S.t);
      const tx = seatV.x, ty = seatV.y + (landFrom.y - seatV.y) * (1 - k) * 0.4;
      S.vel.x = springV(S.pos.x, S.vel.x, tx, 3.6, 0.9, dt);
      S.vel.y = springV(S.pos.y, S.vel.y, ty, 3.6 + 1.5 * k, 0.85, dt);
      S.pos.addScaledVector(S.vel, dt);
      S.Fgoal = HOME_F; wrapGoal = smooth(0.35, 1.1, S.t); curlGoal = 0.5; finGoal = 0.5 * (1 - k);
      S.fin = damp(S.fin, finGoal, 3, dt);
      if ((k >= 1 && S.pos.distanceTo(seatV) < 0.04 * Z) || S.t > 2.4) {
        S.homeCall = false;
        events.push({ type: 'homeBump', amount: 0.7 }, { type: 'touchdown' });
        S.squashV -= 0.6;
        setState('home', rand(8, 18));
      }
    } else if (S.state === 'swim' || S.state === 'chase' || S.state === 'return' || S.state === 'slurp') {
      let target = null, chase = false, effort = 0.45;
      const sugar = S.state === 'slurp' ? S.sugar : nearestSugar(world.sugars);
      if (S.state !== 'slurp') {
        if (sugar && !S.homeCall) { if (S.state !== 'chase') setState('chase'); S.sugar = sugar; }
        else if (S.state === 'chase') { setState('swim', rand(14, 22)); wander.mode = 'drift'; wander.t = 0; S.sugar = null; }
      }
      if (S.state === 'slurp') {
        // hover and suck the sugar in through the snout: it is pulled to the snout tip, then gone
        effort = 0.3; curlGoal = 0.7; exciteGoal = 1;
        S.vel.multiplyScalar(Math.exp(-dt * 6));
        S.pos.addScaledVector(S.vel, dt);
        S.fin = damp(S.fin, 0.4, 4, dt);
        desBow = -0.1 * Math.sin(Math.PI * Math.min(1, S.t / 0.5));
        const s = S.sugar;
        // picked up (fx.hold): it stops falling and the others leave it alone while it flies in
        const mine = s && !s.eaten && (!world.hold || world.hold(s));
        if (mine && world.snout) {
          const k = 1 - Math.exp(-dt * (6 + 30 * S.t));
          s.pos.lerp(world.snout, k);
        }
        if (s && !mine && !s.eaten) { S.sugar = null; setState(nearestSugar(world.sugars) ? 'chase' : 'swim', rand(14, 22)); }
        else if (S.t > 0.42 || !s || s.eaten) {
          if (s && !s.eaten) { s.eaten = true; events.push({ type: 'eat', sugar: s }); }
          S.sugar = null;
          happy();
          setState(nearestSugar(world.sugars) ? 'chase' : 'swim', rand(14, 22));
        }
      } else if (S.state === 'chase') {
        exciteGoal = 1; chase = true; effort = 1; curlGoal = 0.3;
        // bring the snout (not the belly) to the sugar
        const sn = world.snout ?? S.pos;
        goal.copy(sugar.pos).sub(sn).add(S.pos);
        target = goal;
        if (world.snout && sugar.pos.distanceTo(world.snout) < 0.42 * Z) { setState('slurp'); S.sugar = sugar; events.push({ type: 'slurp', sugar }); }
      } else if (S.state === 'swim') {
        const mode = updateWander(dt, world, Z, E);
        target = S.target; exciteGoal = 0.3;
        if (mode === 'pause') { curlGoal = 1.35; effort = 0.2; sub = 'pause'; }
        if (mode === 'look') { S.Fgoal = 0; effort = 0.2; curlGoal = 0.8; }
        if (world.auto && S.t > S.stateDur) { S.homeCall = false; setState('return'); }
      }
      if (S.state === 'return') {
        goal.copy(seatV); goal.x += 0.15 * Z; goal.y += 0.35 * Z;
        if (travel) goal.set(travel * (world.hw + 4 * Z), clamp(S.pos.y + 0.4 * Z, world.floorY + 1.4 * Z, world.hh - 1.3 * Z), 0); // leaving: out past the edge
        target = goal; exciteGoal = 0.25; effort = 0.7;
        if (S.pos.distanceTo(goal) < 0.35 * Z && S.vel.length() < 0.8 * Z) { landFrom.copy(S.pos); setState('land'); }
      }
      if (nodding && S.state === 'swim') { // stop and bow to the cursor
        target = null; S.Fgoal = 0.6 * nod.side; effort = 0.25; curlGoal = 0.9;
      }
      if (S.state !== 'slurp') {
        let desVx = 0, desVy = 0;
        if (target) {
          const dx = target.x - S.pos.x, dy = target.y - S.pos.y;
          if (!(S.state === 'swim' && wander.mode === 'look')) faceToward(dx, Z, chase ? 0.6 : 1.6);
          const vmx = (chase ? 1.6 : S.state === 'return' ? 0.95 : 0.6) * Z * Math.sqrt(chase ? Math.max(E, 0.7) : E);
          const vmy = (chase ? 1.4 : 0.8) * Z * Math.sqrt(E);
          desVx = clamp(dx * (chase ? 1.5 : 1.1), -vmx, vmx); desVy = clamp(dy * 1.2, -vmy, vmy);
          const far = smooth(0, 0.8 * Z, Math.hypot(dx, dy));
          effort = Math.max(effort * (0.3 + 0.7 * far), 0.2);
        }
        swimPhysics(dt, world, Z, desVx, desVy, effort, chase);
        // lean into the swim (snout down when pushing forward), tip back a touch when rising
        const fwd = S.vel.x * Math.sign(S.F || 1) / Z;
        desBow = -0.2 * clamp(fwd, -0.5, 1.4) + 0.08 * clamp(S.vel.y / Z, -1, 1);
        if (S.state !== 'chase') curlGoal += 0.45 * (1 - smooth(0, 0.6 * Z, S.vel.length())); // curls when idle
        // tail curls up tight near the floor
        curlGoal = Math.max(curlGoal, 1.1 * smooth(world.floorY + 0.9 * Z, world.floorY + 0.4 * Z, S.pos.y));
      }
      if (S.sub !== 'pause' && sub === 'pause') events.push({ type: 'pause' });
    }

    // ---------- shared springs ----------
    // facing: a slow, slightly damped spring (turning the whole body, ~1.5 s)
    S.FV = springV(S.F, S.FV, S.Fgoal, S.state === 'chase' ? 3.2 : 2.3, 0.92, dt); S.F += S.FV * dt;
    S.F = clamp(S.F, -1.05, 1.05);
    // happy: it turns to face you and wiggles from side to side
    spin.t += dt;
    const hEnv = smooth(0, 0.15, spin.t) * (1 - smooth(1.0, 1.5, spin.t));
    const wig = Math.sin(spin.t * 13) * hEnv * Math.min(1, spin.amp);
    S.spin = 0;
    S.yaw = yawOf(S.F * (1 - 0.85 * hEnv)) + 0.4 * wig;
    S.bowV = springV(S.bow, S.bowV, desBow + S.nod, 3.2, 0.75, dt); S.bow += S.bowV * dt;
    // a gentle sway, slower and deeper when sleepy
    const rollT = 0.035 * Math.sin(clock * 0.7 + 1.3) * (1 + 1.5 * S.drowsy) - clamp(S.vel.x / Z, -1, 1) * 0.04;
    S.rollV = springV(S.roll, S.rollV, rollT, 2.5, 0.8, dt); S.roll += S.rollV * dt;
    S.curlV = springV(S.curl, S.curlV, curlGoal, 3.0, 0.45, dt); S.curl += S.curlV * dt; S.curl = clamp(S.curl, -0.1, 1.5);
    S.wrapV = springV(S.wrap, S.wrapV, wrapGoal, wrapGoal > S.wrap ? 3.5 : 6, 0.85, dt); S.wrap += S.wrapV * dt; S.wrap = clamp(S.wrap, 0, 1);
    // squash: breathing, bounces
    const breath = Math.sin(clock * TAU / (S.asleep > 0.5 ? 5.2 : 3.6));
    const sqRest = 1 + 0.012 * breath * (1 + S.asleep);
    S.squashV += (-(S.squash - sqRest) * 60 - S.squashV * 5.5) * dt; S.squash += S.squashV * dt;
    if (S.squash < 0.8 || S.squash > 1.2) { S.squash = clamp(S.squash, 0.8, 1.2); S.squashV *= 0.5; }
    // bobbing: seahorses hang and bob in the water
    const swimming = S.state !== 'home' && S.state !== 'land' && S.state !== 'launch';
    S.bob = damp(S.bob, swimming ? 0.035 * Z * Math.sin(clock * TAU / 3.1 + 0.4) : 0, 2, dt);
    // flutter phase: the fin beats faster with effort (shown as a travelling wave)
    S.finPhase += dt * (2.2 + 9 * S.fin);
    S.excite = damp(S.excite, exciteGoal, exciteGoal > S.excite ? 3 : 0.8, dt);
    if (S.happyAge < 1.6) blushGoal = 1;
    S.blush = damp(S.blush, blushGoal, 5, dt);
    S.sub = sub;

    // a small bubble now and then from the snout while swimming
    bubbleT -= dt * (0.4 + S.fin);
    if (bubbleT <= 0) { bubbleT = rand(2.2, 5); if (S.state !== 'home' || Math.random() < 0.3) events.push({ type: 'bubble', strength: 0.5 + S.fin }); }

    const out = events; events = [];
    return out;
  }

  return { leave, arrive,
    S, step, launch, goHome, happy,
    placeAt(p) { S.pos.copy(p); S.vel.set(0, 0, 0); },
    status() {
      if (S.state === 'home') return LABEL[S.sub] ?? LABEL.home;
      if (S.happyAge < 1.4 && S.state !== 'slurp') return LABEL.happy;
      if (S.sub === 'bow') return LABEL.bow;
      if (S.sub === 'pause') return LABEL.pause;
      return LABEL[S.state] ?? S.state;
    },
  };
}
