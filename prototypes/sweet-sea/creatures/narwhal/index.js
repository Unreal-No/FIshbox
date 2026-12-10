// Ice-cream narwhal: a chubby blueberry-milk baby narwhal with a strawberry-vanilla soft-serve tusk,
// who naps on top of an ice-cream sundae. Modules: brain.js (behaviour + fluke-stroke swimming),
// material.js (body deformation, soft-serve surface, painted face, its JS twin deform()), face.js
// (blinks, lids, gaze, moods), tusk.js (the twist tusk), spout.js (the sparkly blowhole mist),
// sundae.js (home). Model: specs/body.json → media/body.gltf.json.
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL, MUNCH } from './brain.js';
import { makeNarwhalMaterial, FACE, XM, deform } from './material.js';
import { makeFace } from './face.js';
import { makeTusk } from './tusk.js';
import { makeSpout } from './spout.js';
import { makeSundae } from './sundae.js';

// home pose: belly down along the top of the scoops, facing left, turned HOME_YAW toward the viewer,
// both ends drooping softly over the round scoops (a gentle bend of curvature HOME_BEND)
const BELLY = 0.25, HOME_YAW = 0.5, HOME_BEND = -0.5;
const YAW_BIAS = 0.62; // while swimming it turns this much toward the viewer (3/4 view)

export default {
  id: 'narwhal',
  label: 'นาร์วาฬไอศกรีม',
  homeWidth: 1.3,

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/body.gltf.json');
    const mesh = ctx.meshOf(gltf);
    const { material, U } = makeNarwhalMaterial();
    mesh.material = material;
    mesh.frustumCulled = false; // the shader bends the body outside its rest bounds
    const nar = new THREE.Group();
    const tusk = makeTusk();
    nar.add(mesh, tusk.mesh);
    scene.add(nar);
    const sundae = makeSundae();
    scene.add(sundae.group);
    const spout = makeSpout(scene);
    const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    scene.add(pickBall);

    const face = makeFace(U);
    const brain = createBrain();
    const J = brain.J;

    const seatLocal = new THREE.Matrix4().makeRotationY(Math.PI + HOME_YAW);
    seatLocal.setPosition(new THREE.Vector3(XM, -BELLY, 0).applyMatrix4(seatLocal).negate());
    const seatM = new THREE.Matrix4(), seatPos = new THREE.Vector3(), seatQ = new THREE.Quaternion(), seatS = new THREE.Vector3();
    const swimQ = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YZX');
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), fwd = new THREE.Vector3();
    const tipW = new THREE.Vector3(), eyeW = new THREE.Vector3(), holeW = new THREE.Vector3(), upW = new THREE.Vector3();
    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepy = 0, started = false, breathKick = 0, breathPh = 0;
    let candy = null; // the sugar star twirling down the tusk: { m, size }

    function computeSeat() {
      sundae.seatFrame(seatM).multiply(seatLocal);
      seatM.decompose(seatPos, seatQ, seatS);
    }
    const toWorld = (pLocal, out) => out.copy(pLocal).applyMatrix4(nar.matrixWorld);
    function dropCandy() { if (candy) { scene.remove(candy.m); candy = null; } }

    const api = {
      pick: { creature: pickBall, home: sundae.group },
      setHome(pos, s) {
        home.copy(pos); size = s;
        sundae.group.position.copy(home); sundae.group.scale.setScalar(size);
        computeSeat();
        if (!started || J.state === 'home') J.pos.copy(seatPos);
        started = true;
      },
      setVisible(v) { nar.visible = v; sundae.group.visible = v; spout.points.visible = v; if (!v) dropCandy(); },
      focus: () => nar.position.clone().add(tmp2.set(0, 0.03 * size, 0)),
      status: () => (J.state === 'home' && sleepy > 0.6 ? 'หลับปุ๋ยบนซันเดย์' : J.state === 'home' && sleepy > 0.2 ? 'ง่วงนอน' : LABEL[J.state] ?? J.state),
      actions: { go: () => brain.launch(), home: () => { brain.goHome(); dropCandy(); }, happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (J.state === 'home') { brain.happy(); brain.launch(); } else brain.happy(); }
        else { sundae.bump(1.6); brain.goHome(); dropCandy(); }
      },
      onSugar() { if (J.state === 'home' || J.state === 'land' || J.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        computeSeat();
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, hw: w.hw, hh: w.hh, floorY: w.floorY,
          sugars: swimmerSugars(w, 'narwhal'), dock: w.dock ?? null, pointer: w.pointer, others: (w.others ?? []).filter((o) => o.id !== 'narwhal'),
          seat: seatPos, sleepy, tip: tipW,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'narwhal'); // out from behind the dock (unless fetching a star there)

        /* pose: the swim pose cross-faded into lying on the sundae by J.hb */
        const hb = J.hb, k = hb * hb * (3 - 2 * hb);
        const yaw = THREE.MathUtils.lerp(-YAW_BIAS, -Math.PI + YAW_BIAS, (1 - THREE.MathUtils.clamp(J.face, -1, 1)) / 2);
        eul.set(J.roll, yaw, J.pitch + (J.strokePitch ?? 0)); swimQ.setFromEuler(eul);
        nar.position.copy(J.pos).lerp(seatPos, k);
        nar.position.y += J.bob;
        nar.quaternion.copy(swimQ).slerp(seatQ, k);
        nar.scale.setScalar(size);
        nar.updateMatrixWorld(true);
        fwd.set(1, 0, 0).applyQuaternion(nar.quaternion);
        eyeW.copy(nar.position).addScaledVector(fwd, 0.4 * size);

        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, eyeWorld: eyeW, facing: Math.sign(J.face || 1) });
        sleepy = f.asleep;
        const viewerSide = (1 - k) * Math.sign(J.face || 1) - k;
        U.uHead.value.set(f.headYaw * viewerSide, f.headPitch);
        U.uBend.value.set(J.bendZ * (1 - k), THREE.MathUtils.lerp(J.bendY, HOME_BEND - 0.35 * J.crouch, k));
        U.uWaveAmp.value = J.waveAmp * (1 - 0.5 * f.asleep) + 0.015 * f.wiggle;
        U.uWavePhase.value = J.wavePhase;
        U.uMouth.value = J.mouth;
        U.uTime.value = time;
        // breathing: slow and deep asleep, a soft rise awake at home; the spout takes a quick breath
        breathPh += dt * Math.PI * 2 / (4.2 + 1.6 * f.asleep);
        breathKick = Math.max(0, breathKick - dt * 2.5);
        U.uBreath.value = (0.012 + 0.022 * f.asleep) * Math.sin(breathPh) * k + 0.05 * Math.sin(Math.min(1, breathKick) * Math.PI) - 0.04 * J.crouch;
        tusk.place(U);
        toWorld(tusk.tip(tmp), tipW);
        pickBall.position.copy(api.focus()); pickBall.scale.set(1.25 * size, 0.85 * size, 0.85 * size);

        for (const e of events) {
          if (e.type === 'bump') sundae.bump(e.amount);
          else if (e.type === 'spout') {
            deform(FACE.blowhole, U, tmp); toWorld(tmp, holeW);
            deform(tmp2.copy(FACE.blowhole).setY(FACE.blowhole.y + 0.1), U, tmp); toWorld(tmp, upW);
            upW.sub(holeW).normalize();
            upW.lerp(tmp.set(0, 1, 0), 0.35).normalize(); // mist rises, whichever way the body leans
            spout.puff(holeW, upW, size, e.amount);
            breathKick = 1;
            if (e.amount > 0.5) fx.bubble(tmp.copy(holeW).add(tmp2.set(0, 0.15 * size, 0.2)), size * 0.7);
          } else if (e.type === 'catch') {
            fx.eat(e.sugar);
            dropCandy();
            const m = new THREE.Mesh(e.sugar.m.geometry, e.sugar.m.material); // shared with the sugar star; not disposed
            m.raycast = () => {};
            scene.add(m);
            candy = { m };
          } else if (e.type === 'gulp') {
            dropCandy();
            deform(FACE.mouthTip, U, tmp); toWorld(tmp, tmp2);
            fx.bubble(tmp2.add(tmp.set(0, 0.05 * size, 0.2)), size * 0.6);
          } else if (e.type === 'boop') {
            spout.puff(e.at, tmp.set(0, 1, 0), size * 0.6, 0.12);
            fx.bubble(tmp.copy(e.at).add(tmp2.set(0, 0.05 * size, 0.2)), size * 0.55);
          } else if (e.type === 'happy' && !e.small) {
            if (time - lastBurst > 0.35) { fx.burst(nar.position, size); lastBurst = time; }
          }
        }

        /* the candy: twirls down the tusk in a spiral, then pops into the mouth */
        if (candy) {
          if (J.munchT < 0) dropCandy();
          else {
            const t = J.munchT, m = candy.m;
            if (t < MUNCH.slide) {
              const u = t / MUNCH.slide, e = u * u * (3 - 2 * u);
              tusk.along(1 - 0.88 * e, e * Math.PI * 2 * 2.3 + 0.6, tmp);
              toWorld(tmp, m.position);
              m.scale.setScalar(0.85 * size * (1 - 0.15 * e));
            } else {
              const u = Math.min(1, (t - MUNCH.slide) / (MUNCH.chew - MUNCH.slide));
              tusk.along(0.12, Math.PI * 2 * 2.3 + 0.6, tmp); toWorld(tmp, m.position);
              deform(FACE.mouthTip, U, tmp); toWorld(tmp, tmp2);
              m.position.lerp(tmp2, u * u);
              m.scale.setScalar(0.72 * size * (1 - 0.7 * u * u));
            }
            m.rotation.z += dt * 7; m.rotation.y += dt * 3;
          }
        }

        sundae.update(dt, { home: J.state === 'home' || J.hb > 0.5, time });
        spout.update(dt);
      },
      debug: { J, brain, U, FACE, tip: tipW },
    };
    return api;
  },
};
