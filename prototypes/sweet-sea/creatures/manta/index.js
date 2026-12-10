// Crepe manta: a baby manta ray made of a thin golden crepe (lace-browned back, powdered sugar, a
// zigzag of strawberry sauce, a pale underside), with two rolled crepe cephalic fins and a ribbon of
// sauce for a tail. It lives on a little stack of crepes on a plate, lying on top like the top crepe.
// Modules: brain.js (behaviour + flight), body.js (procedural body, wing-wave shader, painted face,
// rolls, tail), eyes.js (eyes, glints, lids), face.js (blinks, gaze, moods), stack.js (home),
// crepe.js (the shared crepe paint).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeBody, makeRolls, makeTail, wingY } from './body.js';
import { makeEyes } from './eyes.js';
import { makeFace } from './face.js';
import { makeStack, SEAT_Y } from './stack.js';

// The pose is built from two directions: the back (body +Y) tips toward the viewer by ALPHA, so the
// wings are seen from slightly above and never edge-on; the nose (body +X) lies in that plane,
// pointing down-toward the viewer and turned BETA toward the side it travels (face −1..1).
const ALPHA = 0.75, BETA = 0.7, LEVEL = 0.75;
const HOME_ALPHA = 0.42; // lying on the stack, nose to the viewer
function baseQuat(alpha, f, beta, out) {
  const N = new THREE.Vector3(0, Math.cos(alpha), Math.sin(alpha));
  const P = new THREE.Vector3(0, Math.sin(alpha), -Math.cos(alpha)); // in the plane, up and away
  const F = new THREE.Vector3(1, 0, 0).multiplyScalar(f * Math.sin(beta)).addScaledVector(P, -Math.cos(beta)).normalize();
  const Z = new THREE.Vector3().crossVectors(F, N);
  out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, N, Z));
  // roll the whole thing in the screen plane so the wing span sits closer to level
  let d = Math.atan2(Z.y, Z.x) - (Z.x < 0 ? Math.PI : 0);
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return out.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -LEVEL * d));
}
const ROLL_P = [0.232, -0.014, 0.13]; // cephalic roll root (z mirrored)

export default {
  id: 'manta',
  label: 'กระเบนราหูเครป',
  homeWidth: 1.3,

  async create(ctx) {
    const { scene, fx } = ctx;
    const manta = new THREE.Group();
    manta.rotation.order = 'YZX';
    const { mesh: body, U } = makeBody();
    manta.add(body);
    const rolls = makeRolls(U);
    manta.add(rolls);
    const tail = makeTail(U);
    tail.mesh.position.set(-0.27, -0.005, 0);
    manta.add(tail.mesh);
    const eyes = makeEyes(manta);
    const pickBox = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 1.3), new THREE.MeshBasicMaterial({ visible: false }));
    pickBox.position.x = -0.02;
    manta.add(pickBox);
    for (const o of [body, rolls, tail.mesh]) o.raycast = () => {};
    scene.add(manta);
    const stack = makeStack();
    scene.add(stack.group);

    const face = makeFace();
    const brain = createBrain();
    const J = brain.J;

    const home = new THREE.Vector3(), seatPos = new THREE.Vector3(), mouthW = new THREE.Vector3(), eyeW = new THREE.Vector3();
    const swimQ = new THREE.Quaternion(), homeQ = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YZX');
    const qz = new THREE.Quaternion(), qx = new THREE.Quaternion(), AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1);
    const Fb = new THREE.Vector3(), Nb = new THREE.Vector3(), loopOff = new THREE.Vector3();
    const tmp = new THREE.Vector3(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepy = 0, started = false, tailPh = 0;
    baseQuat(HOME_ALPHA, 0, 0, homeQ);

    const seat = () => seatPos.set(home.x, home.y + (SEAT_Y * stack.squash() + 0.03) * size, home.z + 0.02 * size);

    const api = {
      pick: { creature: pickBox, home: stack.pick },
      setHome(pos, s) {
        home.copy(pos); size = s;
        stack.group.position.copy(home); stack.group.scale.setScalar(size);
        seat();
        if (!started || J.state === 'home') J.pos.copy(seatPos);
        started = true;
      },
      setVisible(v) { manta.visible = v; stack.group.visible = v; },
      focus: () => manta.position.clone(),
      status: () => (J.state === 'home' && sleepy > 0.6 ? 'หลับบนกองเครป' : J.looping ? 'ตีลังกาอย่างมีความสุข' : LABEL[J.state] ?? J.state),
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (J.state === 'home') { brain.happy(); brain.launch(); } else brain.happy(); }
        else { stack.bump(1.4); brain.goHome(); }
      },
      onSugar() { if (J.state === 'home' || J.state === 'land' || J.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        seat();
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, hw: w.hw, hh: w.hh, floorY: w.floorY, sugars: swimmerSugars(w, 'manta'), dock: w.dock ?? null, pointer: w.pointer,
          others: (w.others ?? []).filter((o) => o.id !== 'manta'), seat: seatPos, mouth: mouthW, sleepy,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'manta'); // out from behind the dock (unless fetching a star there)

        /* pose: the flying pose, cross-faded into lying on the stack by J.hb */
        const hb = J.hb, k = hb * hb * (3 - 2 * hb);
        baseQuat(ALPHA, THREE.MathUtils.clamp(J.face, -1, 1), BETA, swimQ);
        Fb.set(1, 0, 0).applyQuaternion(swimQ); Nb.set(0, 1, 0).applyQuaternion(swimQ);
        swimQ.multiply(qz.setFromAxisAngle(AZ, 0.7 * J.climb + J.loop)).multiply(qx.setFromAxisAngle(AX, J.bank));
        // never edge-on: if the back turns away from the viewer (a steep climb plus a bank), tip it
        // back so the wings always read as a wide curved cape (eased off through the somersault)
        tmp.set(0, 1, 0).applyQuaternion(swimQ);
        const guard = 0.5 + 0.5 * Math.cos(J.loop), minZ = 0.5;
        if (tmp.z < minZ && guard > 0.001) {
          const ang = (Math.asin(minZ) - Math.asin(THREE.MathUtils.clamp(tmp.z, -1, 1))) * guard;
          const ax = new THREE.Vector3(tmp.y, -tmp.x, 0); // N × Zworld: tips N toward the viewer
          if (ax.lengthSq() > 1e-8) swimQ.premultiply(q.setFromAxisAngle(ax.normalize(), ang));
        }
        // the somersault: round a circle in the plane of the nose and the back
        const R = 0.4 * size;
        loopOff.copy(Fb).multiplyScalar(R * Math.sin(J.loop)).addScaledVector(Nb, R * (1 - Math.cos(J.loop)));
        manta.position.copy(J.pos).add(loopOff).lerp(seatPos, k);
        manta.quaternion.copy(swimQ).slerp(homeQ, k);
        manta.scale.setScalar(size);
        manta.updateMatrixWorld(true);
        mouthW.set(0.3, -0.01, 0).applyMatrix4(manta.matrixWorld);
        eyeW.set(0.27, 0.05, 0).applyMatrix4(manta.matrixWorld);

        const ex = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, eyeWorld: eyeW });
        sleepy = ex.asleep;

        /* wings */
        U.uPhase.value = J.flapPh; U.uFlap.value = J.flap; U.uLift.value = J.lift;
        U.uDroop.value = J.droop + 0.01 * J.crouch; U.uAsym.value = J.asym; U.uRipple.value = J.ripple;
        U.uTime.value = time;
        U.uBlush.value = ex.blush; U.uSmile.value = ex.smile; U.uMouthO.value = ex.mouthO;
        eyes.update(ex);

        /* cephalic rolls: a lazy curl; they unroll forward and in to scoop */
        const sk = J.scoop;
        for (let i = 0; i < 2; i++) {
          const side = i === 0 ? 1 : -1;
          const wig = 0.08 * Math.sin(time * 1.3 + i * 1.7) * (1 - 0.7 * sleepy);
          // the roll leaves the head forward and a little up, then curls down; its curl plane leans out
          eul.set(side * (0.6 - 0.3 * sk), side * (-0.22 + 0.65 * sk) + wig * side, 0.42 - 0.5 * sk + 0.06 * Math.sin(time * 0.9 + i));
          q.setFromEuler(eul);
          tmp.set(ROLL_P[0] + 0.01 * sk, ROLL_P[1], side * (ROLL_P[2] - 0.01 * sk));
          // the roll is built from its root (at ROLL_P) in model units; scooping stretches it out a little
          rolls.setMatrixAt(i, m4.compose(tmp, q, sc.set(1 + 0.3 * sk, 1 - 0.15 * sk, 1 - 0.1 * sk)));
        }
        rolls.instanceMatrix.needsUpdate = true;

        /* tail: a slow ribbon wave, swaying into turns, draping down over the stack at home */
        tailPh += dt * Math.PI * 2 * (0.35 + 0.8 * J.flap / 0.12) * (1 - 0.6 * sleepy);
        tail.U.uTailPh.value = tailPh;
        tail.U.uTailAmp.value = 0.03 + 0.2 * J.flap;
        tail.U.uTailSway.value = THREE.MathUtils.lerp(-0.2 * J.bank, 0, k);
        tail.U.uTailDroop.value = 0.18 * k;
        tail.mesh.position.y = -0.005 + wingY(-0.27, 0, U);

        for (const e of events) {
          if (e.type === 'bump') stack.bump(e.amount);
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'happy' && !e.small) { if (time - lastBurst > 0.4) { fx.burst(manta.position, size); lastBurst = time; } }
          else if (e.type === 'beat') {
            // a few bubbles shed from the wing tips on a strong downbeat
            for (const side of [1, -1]) if (Math.random() < 0.7) fx.bubble(tmp.set(-0.15, -0.02, side * 0.62).applyMatrix4(manta.matrixWorld).add(new THREE.Vector3(0, 0, 0.15)), size * 0.7);
          }
        }
        stack.update(dt, { home: J.state === 'home' || J.hb > 0.5 });
      },
      debug: { J, brain, U },
    };
    return api;
  },
};
