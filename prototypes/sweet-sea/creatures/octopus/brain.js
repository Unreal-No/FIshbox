// brain.js: the octopus's behaviour and swimming (pure simulation, no meshes).
//
// Motion model (reference: small octopuses swimming and walking):
// - Jet propulsion, one stroke at a time: LOAD (the mantle fills: the dome swells a touch, the arms
//   open wide like an umbrella and the body turns to aim its top at the goal), JET (the dome squeezes,
//   the arms snap together and the octopus shoots off top-first), COAST (arms trailing in a tight
//   streamline, low drag), then DRIFT (the arms spread and curl, the web acts as a parachute: high
//   drag, a slow sink, the body rights itself). Very unlike the jelly's rhythmic bell: a dart, a long
//   glide, a float.
// - Goals well below are not jetted at (that would turn its face upside down): it parachutes down with
//   the arms up.
// - Walking: now and then, near the taskbar, it settles on the floor and walks a little way on its
//   arms (feet planted in the world, stepping in two alternating groups, body bobbing), then pushes
//   off with a jet.
// - Sugar: chase with quick strokes; in reach, one arm reaches out, grabs the star and carries it to
//   the mouth, then it eats (chews, happy).
// - Home: lives in a teacup; launch = a crouch into the tea (arms grip the rim) and a jet straight up;
//   landing = parachute down into the cup, arms flop over the rim.
//
// Output on O (read by index.js every frame): pos, vel, tilt (roll, rad), yaw, squeeze (target for the
// dome, −0.3 swollen .. 1 squeezed), arm pose targets {spread, tip, curl, wave, waveSpeed, side, snap},
// drape (0..1 arms over the teacup rim), crawl {w, feet[8] world positions, lift[8]}, grab {sugar,
// arm, phase: reach|carry, t}, excite, curious, state.
// Events: state, jet {pos, dir, strength}, crouch, touchdown, splash, cupBump {amount}, happy, eat
// {sugar}, step {pos}, curious, wave.
import * as THREE from 'three';
import { N_ARMS, ARM_LEN } from './arms.js';

export const LABEL = {
  home: 'นั่งแช่ชานมในถ้วย', launch: 'พุ่งออกจากถ้วย', swim: 'พ่นน้ำว่ายเล่น', chase: 'ไล่จับเม็ดน้ำตาล',
  crawl: 'เดินต้วมเตี้ยมบนทาสก์บาร์', return: 'กำลังว่ายกลับถ้วย', land: 'ลงนั่งในถ้วย',
};

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
const springV = (x, v, target, w, z, dt) => v + (w * w * (target - x) - 2 * z * w * v) * dt;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// arm poses (θ from straight down: 0 down, π/2 out, more = up)
const POSE = {
  rest: { spread: 1.0, tip: 1.25, curl: 1.3, wave: 0.18, waveSpeed: 0.9, side: 0, snap: 0 },
  load: { spread: 1.5, tip: 1.85, curl: 0.7, wave: 0.05, waveSpeed: 1.5, side: 0, snap: 0.4 },
  jet: { spread: -0.28, tip: -0.12, curl: -0.25, wave: 0, waveSpeed: 1, side: 0, snap: 1 },
  coast: { spread: 0.04, tip: 0.12, curl: 0.35, wave: 0.12, waveSpeed: 1.8, side: 0, snap: 0.2 },
  drift: { spread: 0.95, tip: 1.2, curl: 1.5, wave: 0.28, waveSpeed: 1.0, side: 0, snap: 0 },
  sink: { spread: 1.85, tip: 2.3, curl: 0.9, wave: 0.22, waveSpeed: 0.9, side: 0, snap: 0 },
  hover: { spread: 1.15, tip: 1.45, curl: 1.8, wave: 0.42, waveSpeed: 0.8, side: 0, snap: 0 },
  home: { spread: 1.5, tip: 1.7, curl: 1.0, wave: 0.1, waveSpeed: 0.6, side: 0, snap: 0 },
};

export function createBrain() {
  const O = {
    state: 'home', t: 0, stateDur: 10,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    tilt: 0, tiltV: 0, yawBase: 0, yawV: 0, yaw: 0,
    squeeze: 0, pose: { ...POSE.home }, drape: 1, sink: 0,
    target: new THREE.Vector3(), excite: 0, curious: 0, crouch: 0,
    jet: { phase: 'drift', t: 0, dur: 1, aim: 0, strength: 1 },
    crawl: { w: 0, phase: 'off', t: 0, dir: 1, feet: Array.from({ length: N_ARMS }, () => new THREE.Vector3()), lift: new Float32Array(N_ARMS), swing: Array.from({ length: N_ARMS }, () => null), group: 0, groupT: 0, walkT: 0, goalX: 0 },
    grab: null, homeCall: false, happyT: 9, waveT: 9, waveArm: 0, fidget: null,
  };
  let events = [];
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), seat = new THREE.Vector3(), goalV = new THREE.Vector3();
  const homeOff = new THREE.Vector3(), homeOffV = new THREE.Vector3();
  let seatY = null, seatYV = 0;
  const wander = { mode: 'drift', t: 0, next: rand(6, 11), ph: [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)], nt: rand(0, 100) };
  let clock = 0, lastHappy = -9, popped = false, landH = 0;

  function setState(s, dur = 0) { O.state = s; O.t = 0; O.stateDur = dur; events.push({ type: 'state', state: s }); }
  function poseTo(p, k = 1) { for (const key in p) O.pose[key] = k >= 1 ? p[key] : O.pose[key] + (p[key] - O.pose[key]) * k; }

  // visits: travel = ±1 while it swims off screen that way (the return swim, aimed past the edge);
  // loose = side walls off while it is outside the screen; entry = an arrival from that edge
  let travel = 0, loose = false, entry = 0;
  function leave(dir) {
    loose = true;
    if (O.state === 'home' || O.state === 'land') { launch(); travel = dir || 1; }
    else { travel = dir || 1; O.homeCall = true; setState('return'); }
  }
  function arrive(dir, fromEdge) { travel = 0; if (fromEdge) entry = dir || 1; goHome(); }
  function launch() {
    if (travel && O.state === 'return') { travel = 0; loose = false; }
    O.homeCall = false;
    if (O.state === 'return') { setState('swim', rand(20, 34)); return; }
    if (O.state !== 'home' && O.state !== 'land') return;
    popped = false; setState('launch');
    events.push({ type: 'crouch' });
  }
  function goHome() {
    if (O.state === 'home' || O.state === 'land') { events.push({ type: 'cupBump', amount: 0.5 }); return; }
    if (O.state === 'launch' && !popped) { O.crouch = 0; setState('home', rand(8, 18)); return; }
    O.grab = null; endCrawl();
    O.homeCall = true; setState('return');
  }
  function happy() {
    const spam = clock - lastHappy < 0.4; lastHappy = clock;
    O.happyT = 0; O.excite = 1;
    if (!spam) {
      O.waveT = 0;
      O.waveArm = Math.random() < 0.5 ? 0 : N_ARMS - 1; // a front arm on the left or right
      events.push({ type: 'wave' });
      if (O.state === 'swim' || O.state === 'chase' || O.state === 'return') O.vel.y += 0.5 * W.size; // a little hop
    }
    events.push({ type: 'happy', spam });
  }

  const n1 = (t) => 0.55 * Math.sin(t * 0.31 + wander.ph[0]) + 0.3 * Math.sin(t * 0.83 + wander.ph[1]) + 0.15 * Math.sin(t * 1.71 + wander.ph[2]);
  const n2 = (t) => 0.55 * Math.sin(t * 0.23 + wander.ph[3]) + 0.3 * Math.sin(t * 0.67 + wander.ph[0] * 1.3) + 0.15 * Math.sin(t * 1.37 + wander.ph[1] * 0.7);
  function openArea(w, S) {
    const x0 = -w.hw + 1.4 * S, x1 = w.hw - 1.4 * S;
    const y0 = Math.max(w.floorY + 1.1 * S, -w.hh * 0.4), y1 = w.hh - 1.5 * S;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: Math.max(0, (x1 - x0) / 2), ry: Math.max(0, (y1 - y0) / 2) };
  }

  let W = { size: 1 };
  function nearestSugar(sugars) {
    let best = null, bd = Infinity;
    for (const s of sugars) if (!s.eaten) { const d = s.pos.distanceToSquared(O.pos); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  /* ---------- water ---------- */
  function water(dt, w, S, dragK, sinkK) {
    const spd = O.vel.length() / S;
    O.vel.multiplyScalar(Math.exp(-dt * (dragK + 0.45 * spd)));
    O.vel.y -= sinkK * S * dt;
    // others: drift gently apart
    for (const o of w.others ?? []) {
      if (o.id === 'octopus') continue;
      tmp.copy(O.pos).sub(o.pos); tmp.z = 0;
      const d = tmp.length(), R = 1.7 * S;
      if (d > 1e-3 && d < R) O.vel.addScaledVector(tmp, (1 - d / R) * 1.4 * S * dt / d);
    }
    // soft walls, then hard limits (the cherry is ~1 unit above the origin, the arms ~0.5 below)
    const m = 0.9 * S;
    if (!loose) O.vel.x += (smooth(m, 0, O.pos.x + w.hw) - smooth(m, 0, w.hw - O.pos.x)) * 3.2 * S * dt;
    O.vel.y -= smooth(m, 0, w.hh - 1.0 * S - O.pos.y) * 3.2 * S * dt;
    if (O.state !== 'crawl') O.vel.y += smooth(0.5 * S, -0.1 * S, O.pos.y - (w.floorY + 0.5 * S)) * 3.2 * S * dt;
    O.pos.addScaledVector(O.vel, dt);
    const lim = 0.45 * S;
    if (!loose && O.pos.x < -w.hw + lim) { O.pos.x = -w.hw + lim; O.vel.x = Math.max(0, O.vel.x); }
    if (!loose && O.pos.x > w.hw - lim) { O.pos.x = w.hw - lim; O.vel.x = Math.min(0, O.vel.x); }
    if (O.pos.y > w.hh - 1.0 * S) { O.pos.y = w.hh - 1.0 * S; O.vel.y = Math.min(0, O.vel.y); }
    const fl = w.floorY + (O.state === 'crawl' ? 0.2 : 0.38) * S;
    if (O.pos.y < fl) { O.pos.y = fl; O.vel.y = Math.max(0, O.vel.y); }
  }

  /* ---------- one jet stroke at a time ---------- */
  // plan: {strength, load, coast: [a,b], drift: [a,b]}; aimTilt: where the top should point
  function jetCycle(dt, S, plan, aimTilt, allowJet) {
    const J = O.jet;
    J.t += dt;
    let pose = POSE.drift, sq = 0, tiltW = 1.6, tiltT = 0.0, drag = 1.7, sink = 0.16;
    if (J.phase === 'drift') {
      pose = POSE.drift; sq = 0; drag = 2.2; sink = 0.2;
      tiltT = aimTilt * 0.2; tiltW = 2.4;
      if (J.t > J.dur && allowJet) { J.phase = 'load'; J.t = 0; J.dur = plan.load; }
    } else if (J.phase === 'load') {
      const k = smooth(0, J.dur, J.t);
      pose = POSE.load; sq = -0.28 * k; drag = 2.6; sink = 0.1;
      tiltT = aimTilt; tiltW = 5.5;
      if (J.t > J.dur) {
        J.phase = 'jet'; J.t = 0; J.dur = 0.22; J.strength = plan.strength; J.pushed = 0;
        events.push({ type: 'jet', pos: O.pos.clone(), dir: tmp2.set(-Math.sin(O.tilt), Math.cos(O.tilt), 0).clone(), strength: plan.strength / (2.4 * S) });
      }
    } else if (J.phase === 'jet') {
      const u = clamp(J.t / J.dur, 0, 1);
      pose = POSE.jet; sq = 1; drag = 0.55; sink = 0;
      tiltT = aimTilt; tiltW = 2.5;
      // the push: a smooth pulse over the squeeze
      const prof = Math.sin(Math.PI * u), dv = J.strength * prof * dt * (Math.PI / 2) / J.dur;
      O.vel.x += -Math.sin(O.tilt) * dv; O.vel.y += Math.cos(O.tilt) * dv;
      if (J.t > J.dur) { J.phase = 'coast'; J.t = 0; J.dur = rand(plan.coast[0], plan.coast[1]); }
    } else { // coast
      pose = POSE.coast; sq = 0.15; drag = 0.75; sink = 0.05;
      tiltT = Math.atan2(-O.vel.x, Math.max(0.15 * S, O.vel.y)); tiltW = 1.4;
      if (J.t > J.dur) { J.phase = 'drift'; J.t = 0; J.dur = rand(plan.drift[0], plan.drift[1]); }
    }
    return { pose, sq, tiltW, tiltT, drag, sink };
  }

  function endCrawl() { const C = O.crawl; C.phase = 'off'; for (let i = 0; i < N_ARMS; i++) C.swing[i] = null; }

  /* ---------- crawl gait: feet planted in the world, two alternating groups ---------- */
  function crawlFeet(dt, S, walking) {
    const C = O.crawl;
    C.groupT += dt;
    const stepT = 0.26;
    if (C.groupT > stepT) { C.groupT = 0; C.group ^= 1; }
    for (let i = 0; i < N_ARMS; i++) {
      const a = TAU * (i + 0.5) / N_ARMS + O.yaw;
      const ideal = tmp.set(O.pos.x + Math.sin(a) * 0.42 * S + C.dir * (walking ? 0.06 : 0) * S, W.floorY + 0.03 * S, Math.cos(a) * 0.36 * S);
      const f = C.feet[i], sw = C.swing[i];
      if (sw) {
        sw.t += dt;
        const u = clamp(sw.t / sw.dur, 0, 1), e = u * u * (3 - 2 * u);
        f.lerpVectors(sw.from, sw.to, e);
        C.lift[i] = Math.sin(Math.PI * u);
        f.y += 0.09 * S * C.lift[i];
        if (u >= 1) { C.swing[i] = null; C.lift[i] = 0; events.push({ type: 'step', pos: f.clone(), i }); }
      } else if ((i % 2) === C.group && C.groupT < 0.05 && Math.abs(f.x - ideal.x) > 0.07 * S) {
        C.swing[i] = { t: 0, dur: stepT * 0.95, from: f.clone(), to: ideal.clone().setX(ideal.x + C.dir * 0.05 * S * (walking ? 1 : 0)) };
      } else if (f.distanceTo(ideal) > 0.5 * S) f.copy(ideal); // lost track (e.g. just started)
    }
  }

  function step(dt, world) {
    clock += dt; W = world;
    const S = world.size, E = world.energy;
    O.t += dt; O.happyT += dt; O.waveT += dt;
    seat.copy(world.seat());
    if (seatY === null) seatY = seat.y;
    seatYV = springV(seatY, seatYV, seat.y, 18, 0.7, dt); seatY += seatYV * dt;

    let desiredTilt = 0, tiltW = 2.5, desiredYaw = 0, exciteGoal = 0, curiousGoal = 0;
    let sqT = 0, drapeT = 0, drapeRate = 4;
    const C = O.crawl;
    let crawlW = 0;

    if (entry) {
      // swim in from just off screen on that side, a little above the homes, already heading inward
      O.pos.set(entry * (world.hw + 1.4 * S), clamp(seat.y + 2.3 * S, world.floorY + 1.6 * S, world.hh - 1.4 * S), 0);
      O.vel.set(-entry * 0.8 * S, 0, 0);
      loose = true; entry = 0; O.homeCall = true; setState('return');
    }
    if (loose && !travel && Math.abs(O.pos.x) < world.hw - 1.0 * S) loose = false; // back inside the screen
    if (O.state === 'home') {
      homeOffV.x = springV(homeOff.x, homeOffV.x, 0, 7, 0.45, dt); homeOffV.y = springV(homeOff.y, homeOffV.y, 0, 7, 0.45, dt);
      homeOff.addScaledVector(homeOffV, dt);
      O.pos.set(seat.x, seatY - O.sink * S, 0).add(homeOff); O.vel.copy(homeOffV);
      desiredTilt = 0.025 * n1(O.t * 0.7 + 3); tiltW = 3;
      poseTo(POSE.home); drapeT = 1;
      // idle fidget: now and then one arm lets go of the rim, curls and waves a little
      if (!O.fidget && O.t > 3 && Math.random() < dt / 6 && (world.drowsy ?? 0) < 0.5) O.fidget = { arm: [0, 7, 1, 6, 2, 5][Math.floor(Math.random() * 6)], t: 0, dur: rand(1.6, 2.6) };
      if (world.auto && O.t > O.stateDur) launch();
    } else if (O.state === 'launch') {
      exciteGoal = 0.7;
      if (!popped) {
        // crouch: sink into the tea, arms grip the rim, the mantle fills
        const k = smooth(0, 0.34, O.t);
        O.crouch = k; sqT = -0.3 * k;
        homeOff.multiplyScalar(Math.exp(-dt * 8));
        O.pos.set(seat.x, seatY - 0.07 * S * k, 0).add(homeOff); O.vel.set(0, 0, 0);
        poseTo(POSE.home); O.pose.curl = 1.0 + 0.8 * k; drapeT = 1;
        if (O.t > 0.36) {
          popped = true; O.t = 0; O.crouch = 0;
          O.jet.phase = 'jet'; O.jet.t = 0; O.jet.dur = 0.22; O.jet.strength = 3.2 * S * Math.sqrt(E);
          O.tilt = 0; O.tiltV = 0;
          events.push({ type: 'cupBump', amount: 1.5 }, { type: 'splash', amount: 1.2 }, { type: 'jet', pos: O.pos.clone(), dir: new THREE.Vector3(0, 1, 0), strength: 1.3 });
        }
      }
      if (popped) {
        const r = jetCycle(dt, S, { strength: 2.4 * S, load: 0.4, coast: [0.6, 0.8], drift: [0.6, 1.0] }, 0.25, false);
        poseTo(r.pose); sqT = r.sq; desiredTilt = 0.12; tiltW = 2;
        drapeT = 0; drapeRate = 14;
        water(dt, world, S, r.drag, r.sink);
        if (O.t > 1.0) { if (travel) { O.homeCall = true; setState('return'); } else setState('swim', rand(22, 36)); wander.mode = 'drift'; wander.t = 0; }
      }
    } else if (O.state === 'land') {
      // parachute down into the cup: arms up and wide, then they flop over the rim
      const k = smooth(0, 1.5, O.t);
      const tx = seat.x, ty = seatY + landH * (1 - k);
      O.vel.x = springV(O.pos.x, O.vel.x, tx, 4.0, 0.9, dt);
      O.vel.y = springV(O.pos.y, O.vel.y, ty, 3.8 + 1.8 * k, 0.85, dt);
      O.pos.addScaledVector(O.vel, dt);
      desiredTilt = clamp(-O.vel.x * 0.25 / S, -0.3, 0.3); tiltW = 3;
      const near = smooth(0.35 * S, 0.05 * S, O.pos.y - seatY);
      poseTo(POSE.sink, 1); poseTo(POSE.home, near);
      drapeT = near; drapeRate = 7; sqT = -0.1 * (1 - near);
      if ((k >= 1 && O.pos.distanceTo(tmp.set(seat.x, seatY, 0)) < 0.04 * S) || O.t > 2.8) {
        O.homeCall = false;
        homeOff.copy(O.pos).sub(tmp.set(seat.x, seatY, 0)); homeOffV.copy(O.vel);
        const vy = Math.max(0, -O.vel.y / S);
        events.push({ type: 'cupBump', amount: 0.7 + 0.5 * vy }, { type: 'touchdown', speed: vy }, { type: 'splash', amount: 0.8 + 0.4 * vy });
        setState('home', rand(10, 20));
      }
    } else if (O.state === 'crawl') {
      // settle on the taskbar, walk a little way on the arms, then push off
      const floorO = world.floorY + 0.24 * S; // origin height when standing on the arms
      exciteGoal = 0.35; crawlW = 1;
      if (C.phase === 'settle') {
        O.vel.x *= Math.exp(-dt * 3);
        O.vel.y = springV(O.pos.y, O.vel.y, floorO, 3.2, 0.95, dt);
        O.pos.addScaledVector(O.vel, dt);
        poseTo(POSE.sink, 1); poseTo(POSE.rest, smooth(0.3 * S, 0.05 * S, O.pos.y - floorO));
        crawlW = smooth(0.4 * S, 0.06 * S, O.pos.y - floorO);
        desiredTilt = 0; tiltW = 3;
        crawlFeet(dt, S, false);
        if (O.t > 0.7 && Math.abs(O.pos.y - floorO) < 0.03 * S) { C.phase = 'walk'; C.t = 0; events.push({ type: 'touchdown', speed: 0.3 }); }
      } else if (C.phase === 'walk') {
        C.t += dt;
        const spd = 0.34 * S * Math.sqrt(E);
        const edge = smooth(1.2 * S, 0.4 * S, C.dir > 0 ? world.hw - O.pos.x : O.pos.x + world.hw);
        if (edge > 0.6) C.dir *= -1;
        const gait = Math.sin(C.groupT / 0.26 * Math.PI);
        O.vel.x += (C.dir * spd * (0.75 + 0.25 * gait) - O.vel.x) * (1 - Math.exp(-dt * 4));
        O.pos.x += O.vel.x * dt;
        const bob = 0.022 * S * Math.abs(gait);
        O.vel.y = 0; O.pos.y += (floorO + bob - O.pos.y) * (1 - Math.exp(-dt * 12));
        desiredTilt = -C.dir * 0.06 + 0.03 * Math.sin(clock * 7.5); tiltW = 5;
        desiredYaw = C.dir * 0.25;
        poseTo(POSE.rest);
        crawlFeet(dt, S, true);
        if (C.t > C.walkT || (world.sugars.some((s) => !s.eaten))) { C.phase = 'hop'; C.t = 0; events.push({ type: 'crouch' }); }
      } else { // hop: crouch on the arms, then jet up into the water
        C.t += dt;
        crawlFeet(dt, S, false);
        const k = smooth(0, 0.3, C.t);
        O.pos.y += (floorO - 0.06 * S * k - O.pos.y) * (1 - Math.exp(-dt * 14));
        sqT = -0.28 * k; desiredTilt = 0; tiltW = 5;
        crawlW = 1 - smooth(0.3, 0.42, C.t);
        if (C.t > 0.32) {
          endCrawl(); crawlW = 0;
          setState('swim', Math.max(8, O.stateDur - O.t));
          O.jet.phase = 'jet'; O.jet.t = 0; O.jet.dur = 0.22; O.jet.strength = 2.8 * S * Math.sqrt(E);
          events.push({ type: 'jet', pos: O.pos.clone(), dir: new THREE.Vector3(0, 1, 0), strength: 1 });
        }
      }
    } else {
      // free swimming: swim / chase / return
      let goal = null;
      const sugar = O.homeCall ? null : nearestSugar(world.sugars);
      if (sugar) { if (O.state !== 'chase') setState('chase'); goal = sugar.pos; }
      else if (O.state === 'chase') { O.grab = null; setState('swim', rand(14, 24)); wander.mode = 'drift'; wander.t = 0; }
      let hover = false;
      if (O.state === 'swim') {
        const A = openArea(world, S);
        wander.t += dt;
        if (wander.mode === 'drift') {
          wander.nt += dt * 0.6 * E;
          O.target.set(A.cx + A.rx * clamp(1.3 * n1(wander.nt), -1, 1), A.cy + A.ry * clamp(1.3 * n2(wander.nt), -1, 1), 0);
          if (wander.t > wander.next) {
            wander.t = 0;
            const r = Math.random();
            const low = O.pos.y < world.floorY + 2.6 * S;
            if (r < 0.32) { wander.mode = 'hover'; wander.next = rand(2.2, 4) / Math.sqrt(E); events.push({ type: 'curious' }); }
            else if (r < 0.62 && low) { setState('crawl', O.stateDur); C.phase = 'settle'; C.t = 0; C.walkT = rand(2.6, 4.5); C.dir = O.pos.x > 0 ? -1 : 1; for (let i = 0; i < N_ARMS; i++) C.swing[i] = null; C.feet.forEach((f) => f.set(9e3, 0, 0)); }
            else wander.next = rand(5, 10);
          }
        } else { // hover: hang in the water, arms curling, looking around
          O.target.copy(O.pos);
          if (wander.t > wander.next) { wander.mode = 'drift'; wander.t = 0; wander.next = rand(6, 12); }
        }
        if (O.state === 'swim') {
          goal = wander.mode === 'drift' ? O.target : null;
          hover = wander.mode === 'hover';
          exciteGoal = 0.3; curiousGoal = hover ? 1 : 0;
          if (world.auto && O.t > O.stateDur) goHome();
        }
      }
      if (O.state === 'return') {
        goal = goalV.set(seat.x, seatY + 1.0 * S, 0);
        if (travel) goal.set(travel * (world.hw + 4 * S), clamp(O.pos.y + 0.4 * S, world.floorY + 1.4 * S, world.hh - 1.3 * S), 0); // leaving: out past the edge
        exciteGoal = 0.25;
        if (O.pos.distanceTo(goal) < 0.55 * S && O.vel.length() < 1.2 * S) { landH = Math.max(0.2 * S, O.pos.y - seatY); setState('land'); }
      }
      if (O.state === 'chase') exciteGoal = 1;

      if (O.state === 'swim' || O.state === 'chase' || O.state === 'return') {
        // the grab: a reaching arm, then carry to the mouth
        if (O.state === 'chase' && sugar) {
          const d = sugar.pos.distanceTo(O.pos);
          if (!O.grab && d < 0.78 * S) O.grab = { sugar, arm: -1, phase: 'reach', t: 0 };
          if (O.grab && O.grab.sugar !== sugar) O.grab = null;
        }
        const G = O.grab;
        if (G) {
          G.t += dt;
          if (G.sugar.eaten && G.phase === 'reach') O.grab = null;
          else {
            if (G.phase === 'reach' && ((world.grabTip && world.grabTip.distanceTo(G.sugar.pos) < 0.07 * S) || G.t > 0.7)) { G.phase = 'carry'; G.t = 0; }
            if (G.phase === 'carry' && G.t > 0.62) {
              if (!G.sugar.eaten) events.push({ type: 'eat', sugar: G.sugar });
              O.grab = null; happy();
            }
          }
          // hold still-ish and upright while handling it
          O.vel.multiplyScalar(Math.exp(-dt * 3));
          water(dt, world, S, 1.4, 0.03);
          desiredTilt = 0; tiltW = 3;
          poseTo(POSE.rest); sqT = 0.05;
          O.jet.phase = 'drift'; O.jet.t = 0; O.jet.dur = 0.25;
        } else if (hover) {
          water(dt, world, S, 2.6, 0.02);
          O.vel.y += 0.05 * S * Math.sin(clock * 1.3) * dt;
          poseTo(POSE.hover); sqT = 0.04 * Math.sin(clock * 2.1);
          desiredTilt = 0.08 * n1(O.t * 0.9); desiredYaw = 0.3 * n2(O.t * 0.6 + 7); tiltW = 2;
        } else {
          const Ee = O.state === 'swim' ? E : Math.max(E, 0.5 + 0.5 * E), sE = Math.sqrt(Ee);
          const plan = O.state === 'chase'
            ? { strength: 2.9 * S * sE, load: 0.26 / sE, coast: [0.35, 0.5], drift: [0.05, 0.2] }
            : O.state === 'return' ? { strength: 2.5 * S * sE, load: 0.34 / sE, coast: [0.5, 0.7], drift: [0.3, 0.7] }
              : { strength: 2.1 * S * sE, load: 0.42 / sE, coast: [0.55, 0.85], drift: [0.7 / Ee, (Math.random() < 0.15 ? 2.6 : 1.5) / Ee] };
          let aim = 0, allow = false, sinkTo = false;
          if (goal) {
            const d = tmp.copy(goal).sub(O.pos); const dist = d.length();
            if (dist > 1e-5) d.multiplyScalar(1 / dist);
            // bend away from the walls before getting there
            const m = 1.6 * S;
            if (!loose) d.x += (smooth(m, 0, O.pos.x + world.hw) - smooth(m, 0, world.hw - O.pos.x)) * 1.3;
            d.y -= smooth(m, 0, world.hh - 1.0 * S - O.pos.y) * 1.3;
            d.normalize();
            const chasing = O.state === 'chase';
            const amax = chasing ? 1.7 : O.state === 'return' ? 1.55 : 1.3;
            aim = clamp(Math.atan2(-d.x, d.y), -amax, amax);
            const far = dist > (chasing ? 0.45 : 0.7) * S;
            sinkTo = d.y < (chasing ? -0.75 : O.state === 'return' ? -0.7 : -0.5) && far;
            allow = far && !sinkTo;
            if (sinkTo) {
              // parachute down toward it: arms up, a gentle steer
              const k = chasing || O.state === 'return' ? 2.0 : 1.0;
              O.vel.x += d.x * k * S * dt; O.vel.y += d.y * k * S * dt;
            }
            if (!far) { O.vel.addScaledVector(d, 0.8 * S * dt); }
          }
          const r = jetCycle(dt, S, plan, aim, allow);
          if (sinkTo && O.jet.phase === 'drift') { poseTo(POSE.sink); desiredTilt = clamp(-O.vel.x * 0.2 / S, -0.3, 0.3); tiltW = 2; }
          else { poseTo(r.pose); desiredTilt = r.tiltT; tiltW = r.tiltW; }
          sqT = r.sq;
          water(dt, world, S, sinkTo ? 1.3 : r.drag, sinkTo ? 0.12 : r.sink);
        }
      }
    }
    O.crawl.w += (crawlW - O.crawl.w) * (1 - Math.exp(-dt * (crawlW > O.crawl.w ? 5 : 8)));
    if (O.state !== 'crawl') C.phase = 'off';

    // wave on click: one front arm waves for a moment
    // fidget at home runs on its own clock
    if (O.fidget) { O.fidget.t += dt; if (O.fidget.t > O.fidget.dur || O.state !== 'home') O.fidget = null; }

    // the squeeze follows its target (the dome's own spring adds the overshoot)
    O.squeeze = sqT;
    O.drape += (drapeT - O.drape) * (1 - Math.exp(-dt * drapeRate));

    // body springs
    O.tiltV = springV(O.tilt, O.tiltV, desiredTilt, tiltW, 0.9, dt);
    O.tiltV = clamp(O.tiltV, -3, 3);
    O.tilt += O.tiltV * dt;
    if (desiredYaw === 0 && O.state !== 'home' && O.state !== 'land' && O.state !== 'launch') desiredYaw = clamp(O.vel.x * 0.25 / S, -0.4, 0.4);
    O.yawV = springV(O.yawBase, O.yawV, desiredYaw, 2.4, 0.85, dt);
    O.yawBase += O.yawV * dt;
    O.yaw = O.yawBase;
    O.excite += (exciteGoal - O.excite) * (1 - Math.exp(-dt * (exciteGoal > O.excite ? 3 : 0.8)));
    O.curious += (curiousGoal - O.curious) * (1 - Math.exp(-dt * 2));
    const out = events; events = [];
    return out;
  }

  return { leave, arrive,
    O, step, launch, goHome, happy,
    placeAt(p) { O.pos.copy(p); homeOff.set(0, 0, 0); homeOffV.set(0, 0, 0); seatY = null; seatYV = 0; },
  };
}
export { ARM_LEN };
