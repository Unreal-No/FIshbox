// Gummy shark: a chubby blue-raspberry gummy baby shark that naps draped over a glazed donut.
// Modules: brain.js (behaviour + swimming), sharkMaterial.js (body wave/bend, gummy surface, painted
// face), face.js (blinks, lids, gaze, moods), donut.js (home). Model: specs/body.json → media/body.gltf.json.
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeSharkMaterial, FACE } from './sharkMaterial.js';
import { makeFace } from './face.js';
import { makeDonut, RING, TUBE } from './donut.js';

// home pose: belly down over the top of the standing donut, the body bent round the rim (an arch of
// radius DRAPE_R about the ring centre, through the body's mid point XM), head drooping down the left
// side, tail down the right, turned HOME_YAW toward the viewer
const XM = -0.05, DRAPE_R = RING + TUBE + 0.21, HOME_YAW = 0.42;
const YAW_BIAS = 0.7; // while swimming the shark turns this much toward the viewer (3/4 view)

export default {
  id: 'shark',
  label: 'ฉลามกัมมี่',
  homeWidth: 1.3,

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/body.gltf.json');
    const mesh = ctx.meshOf(gltf);
    const { material, U } = makeSharkMaterial();
    mesh.material = material;
    mesh.frustumCulled = false; // the shader moves the body well outside its rest bounds when draped
    const shark = new THREE.Group();
    shark.add(mesh);
    scene.add(shark);
    const donut = makeDonut();
    scene.add(donut.group);
    // click target: a soft invisible ball around the body (the drawn body is bent by the shader)
    const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    scene.add(pickBall);

    const face = makeFace(U);
    const brain = createBrain();
    const J = brain.J;

    // the draped pose in the donut's seat frame: facing left (toward the screen), turned toward the
    // viewer, the body bent down over the rim so its arch is centred on the ring centre
    const seatLocal = new THREE.Matrix4().makeRotationY(Math.PI + HOME_YAW);
    seatLocal.setPosition(new THREE.Vector3(XM, -DRAPE_R, 0).applyMatrix4(seatLocal).negate());
    const seatM = new THREE.Matrix4(), seatPos = new THREE.Vector3(), seatQ = new THREE.Quaternion(), seatS = new THREE.Vector3();
    const swimQ = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YZX');
    const tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), eyeW = new THREE.Vector3();
    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, lastBubble = 0, sleepy = 0, started = false;

    function computeSeat() {
      donut.seatFrame(seatM).multiply(seatLocal);
      seatM.decompose(seatPos, seatQ, seatS);
    }

    const api = {
      pick: { creature: pickBall, home: donut.pick },
      setHome(pos, s) {
        home.copy(pos); size = s;
        donut.group.position.copy(home); donut.group.scale.setScalar(size);
        computeSeat();
        if (!started || J.state === 'home') J.pos.copy(seatPos);
        started = true;
      },
      setVisible(v) { shark.visible = v; donut.group.visible = v; },
      focus: () => shark.position.clone().addScaledVector(fwd, 0.1 * size).add(tmp.set(0, 0.04 * size, 0)),
      status: () => (J.state === 'home' && sleepy > 0.6 ? 'หลับปุ๋ยบนโดนัท' : LABEL[J.state] ?? J.state),
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (J.state === 'home') { brain.happy(); brain.launch(); } else brain.happy(); }
        else { donut.bump(1.6); brain.goHome(); }
      },
      onSugar() { if (J.state === 'home' || J.state === 'land' || J.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        computeSeat();
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, hw: w.hw, hh: w.hh, floorY: w.floorY,
          sugars: swimmerSugars(w, 'shark'), dock: w.dock ?? null, pointer: w.pointer, others: (w.others ?? []).filter((o) => o.id !== 'shark'), seat: seatPos, sleepy,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'shark'); // out from behind the dock (unless fetching a star there)

        /* pose: the swim pose, cross-faded into the drape over the donut by J.hb */
        const hb = J.hb, k = hb * hb * (3 - 2 * hb);
        const yaw = THREE.MathUtils.lerp(-YAW_BIAS, -Math.PI + YAW_BIAS, (1 - THREE.MathUtils.clamp(J.face, -1, 1)) / 2);
        eul.set(J.roll, yaw, J.pitch); swimQ.setFromEuler(eul);
        shark.position.copy(J.pos).lerp(seatPos, k);
        shark.quaternion.copy(swimQ).slerp(seatQ, k);
        shark.scale.setScalar(size);
        fwd.set(1, 0, 0).applyQuaternion(shark.quaternion);
        eyeW.copy(shark.position).addScaledVector(fwd, 0.42 * size);

        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, eyeWorld: eyeW, facing: Math.sign(J.face || 1) });
        sleepy = f.asleep;
        // the viewer is on the +Z flank facing right, on −Z facing left (as at home)
        const viewerSide = (1 - k) * Math.sign(J.face || 1) - k;
        U.uHead.value.set(f.headYaw * viewerSide, f.headPitch + 0.12 * J.mouth);
        const drape = -(1 + 0.12 * J.crouch) / DRAPE_R;
        U.uBend.value.set(J.bendZ * (1 - k), THREE.MathUtils.lerp(J.bendY, drape, k));
        U.uWaveAmp.value = J.waveAmp * (1 - 0.55 * f.asleep) + 0.02 * f.wiggle;
        U.uWavePhase.value = J.wavePhase;
        U.uMouth.value = 0.16 * (1 - f.asleep) + 0.84 * J.mouth;
        U.uTime.value = time;
        pickBall.position.copy(api.focus()); pickBall.scale.setScalar(size);

        for (const e of events) {
          if (e.type === 'bump') donut.bump(e.amount);
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'happy' && !e.small) { if (time - lastBurst > 0.35) { fx.burst(shark.position, size); lastBurst = time; } }
          else if (e.type === 'burst') {
            // a little trail of bubbles from the tail as it kicks off
            for (let i = 0; i < 3; i++) fx.bubble(tmp.copy(shark.position).addScaledVector(fwd, -0.55 * size).add(new THREE.Vector3((Math.random() - 0.5) * 0.2 * size, (Math.random() - 0.5) * 0.2 * size, 0.2)), size * 0.8);
          }
        }
        // the odd bubble from the gills while it swims
        if (J.hb < 0.5 && time - lastBubble > 1.4 + Math.random() * 2) {
          lastBubble = time;
          fx.bubble(tmp.copy(shark.position).addScaledVector(fwd, 0.15 * size).add(new THREE.Vector3(0, 0.12 * size, 0.25)), size * 0.7);
        }
        donut.update(dt, { sharkHome: J.state === 'home' || J.hb > 0.5, time });
      },
      debug: { J, brain, U, FACE },
    };
    return api;
  },
};
