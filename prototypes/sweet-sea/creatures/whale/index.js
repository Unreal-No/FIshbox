// Blueberry-cheesecake whale: a round, chubby baby humpback with a blueberry-lavender back, a creamy
// cheesecake belly with soft throat pleats and a graham-crust band, long scalloped flippers and a
// blueberry-compote swirl on its head. The gentle giant of the tank: slow fluke strokes and long
// glides, waves its flippers, sings note bubbles, puffs heart spouts, breaches-lite when very happy,
// swallows sugar in one big gulp, and naps on a blueberry cheesecake.
// Modules: brain.js (behaviour + swimming), material.js (deformation, painted face, its JS twin
// deform()), fins.js (flippers + fluke), face.js (blinks, lids, gaze, moods), topping.js (the berries
// on its head), song.js (spout, notes, ripples, hearts), cheesecake.js (home).
// Model: specs/body.json → media/body.gltf.json.
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL, GULP } from './brain.js';
import { makeWhaleMaterial, FACE, XM, deform } from './material.js';
import { makeFins } from './fins.js';
import { makeFace } from './face.js';
import { makeTopping } from './topping.js';
import { makeSong } from './song.js';
import { makeCheesecake } from './cheesecake.js';

// home pose: belly down across the top of the cake, facing left, turned HOME_YAW toward the viewer,
// head and tail drooping softly over the edge (a gentle bend of curvature HOME_BEND)
const BELLY = 0.35, HOME_YAW = 0.5, HOME_BEND = -0.4;
const YAW_BIAS = 0.68; // while swimming it turns this much toward the viewer (3/4 view)

export default {
  id: 'whale',
  label: 'วาฬบลูเบอร์รี่ชีสเค้ก',
  homeWidth: 1.4,

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/body.gltf.json');
    const mesh = ctx.meshOf(gltf);
    const { material, U } = makeWhaleMaterial();
    mesh.material = material;
    mesh.frustumCulled = false; // the shader bends the body outside its rest bounds
    const fins = new THREE.Mesh(makeFins(), material);
    fins.frustumCulled = false;
    const whale = new THREE.Group();
    const topping = makeTopping();
    whale.add(mesh, fins, topping.mesh);
    scene.add(whale);
    const cake = makeCheesecake();
    scene.add(cake.group);
    const song = makeSong(scene);
    const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    scene.add(pickBall);

    const face = makeFace(U);
    const brain = createBrain();
    const J = brain.J;

    const seatLocal = new THREE.Matrix4().makeRotationY(Math.PI + HOME_YAW);
    seatLocal.setPosition(new THREE.Vector3(XM + 0.05, -BELLY, 0).applyMatrix4(seatLocal).negate());
    const seatM = new THREE.Matrix4(), seatPos = new THREE.Vector3(), seatQ = new THREE.Quaternion(), seatS = new THREE.Vector3();
    const swimQ = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YZX');
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), fwd = new THREE.Vector3(), sideW = new THREE.Vector3();
    const mouthW = new THREE.Vector3(), eyeW = new THREE.Vector3(), holeW = new THREE.Vector3(), upW = new THREE.Vector3();
    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepy = 0, started = false, breathKick = 0, breathPh = 0;
    let candy = null; // the sugar star being drawn into the mouth: { m, from: Vector3 }

    function computeSeat() {
      cake.seatFrame(seatM).multiply(seatLocal);
      seatM.decompose(seatPos, seatQ, seatS);
    }
    const toWorld = (pLocal, out) => out.copy(pLocal).applyMatrix4(whale.matrixWorld);
    function dropCandy() { if (candy) { scene.remove(candy.m); candy = null; } }

    const api = {
      pick: { creature: pickBall, home: cake.group },
      setHome(pos, s) {
        home.copy(pos); size = s;
        cake.group.position.copy(home); cake.group.scale.setScalar(size);
        computeSeat();
        if (!started || J.state === 'home') J.pos.copy(seatPos);
        if (!started) mouthW.copy(seatPos);
        started = true;
      },
      setVisible(v) { whale.visible = v; cake.group.visible = v; song.points.visible = v; if (!v) dropCandy(); },
      focus: () => whale.position.clone().add(tmp2.set(0, 0.02 * size, 0)),
      status: () => (J.state === 'home' && sleepy > 0.6 ? 'หลับปุ๋ยบนชีสเค้ก' : J.state === 'home' && sleepy > 0.2 ? 'ง่วงนอน' : J.sing > 0.2 && J.state !== 'home' ? 'ร้องเพลงวาฬ' : LABEL[J.state] ?? J.state),
      actions: { go: () => brain.launch(), home: () => { brain.goHome(); dropCandy(); }, happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (J.state === 'home') { brain.happy(); brain.launch(); } else brain.happy(); }
        else { cake.bump(1.5); topping.wobble(4); brain.goHome(); dropCandy(); }
      },
      onSugar() { if (J.state === 'home' || J.state === 'land' || J.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        computeSeat();
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, hw: w.hw, hh: w.hh, floorY: w.floorY,
          sugars: swimmerSugars(w, 'whale'), dock: w.dock ?? null, pointer: w.pointer, others: (w.others ?? []).filter((o) => o.id !== 'whale'),
          seat: seatPos, sleepy, mouth: mouthW, hold: (s) => fx.hold(s, 'whale'),
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'whale'); // out from behind the dock (unless fetching a star there)
        if (J.state !== 'chase') fx.releaseAll('whale'); // only held while it is drawn into the mouth

        /* pose: the swim pose cross-faded into lying on the cake by J.hb */
        const hb = J.hb, k = hb * hb * (3 - 2 * hb);
        const yaw = THREE.MathUtils.lerp(-YAW_BIAS, -Math.PI + YAW_BIAS, (1 - THREE.MathUtils.clamp(J.face, -1, 1)) / 2);
        eul.set(J.roll, yaw, J.pitch + (J.strokePitch ?? 0)); swimQ.setFromEuler(eul);
        whale.position.copy(J.pos).lerp(seatPos, k);
        whale.position.y += J.bob;
        whale.quaternion.copy(swimQ).slerp(seatQ, k);
        whale.scale.setScalar(size);
        whale.updateMatrixWorld(true);
        fwd.set(1, 0, 0).applyQuaternion(whale.quaternion);
        eyeW.copy(whale.position).addScaledVector(fwd, 0.45 * size);

        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, eyeWorld: eyeW, facing: Math.sign(J.face || 1) });
        sleepy = f.asleep;
        const viewerSide = (1 - k) * Math.sign(J.face || 1) - k;
        U.uHead.value.set(f.headYaw * viewerSide, f.headPitch);
        U.uBend.value.set(J.bendZ * (1 - k), THREE.MathUtils.lerp(J.bendY, HOME_BEND - 0.3 * J.crouch, k));
        U.uWaveAmp.value = J.waveAmp * (1 - 0.5 * f.asleep) + 0.015 * f.wiggle;
        U.uWavePhase.value = J.wavePhase;
        U.uMouth.value = J.mouth;
        U.uSing.value = J.sing;
        U.uThroat.value = J.throat;
        U.uTime.value = time;
        // the flipper nearer the viewer is the one that waves
        sideW.set(0, 0, 1).applyQuaternion(whale.quaternion);
        const plusNear = sideW.z >= 0;
        U.uFlipL.value.set(plusNear ? J.flipNear : J.flipFar, J.flipSweep);
        U.uFlipR.value.set(plusNear ? J.flipFar : J.flipNear, J.flipSweep);
        // breathing: slow and deep asleep, a soft rise awake at home; the spout takes a quick breath
        breathPh += dt * Math.PI * 2 / (4.8 + 1.8 * f.asleep);
        breathKick = Math.max(0, breathKick - dt * 2.2);
        U.uBreath.value = (0.014 + 0.026 * f.asleep) * Math.sin(breathPh) * k + 0.05 * Math.sin(Math.min(1, breathKick) * Math.PI) - 0.04 * J.crouch + 0.02 * J.sing;
        topping.place(U, Math.min(dt, 0.05));
        deform(FACE.mouthTip, U, tmp); toWorld(tmp, mouthW);
        pickBall.position.copy(api.focus()); pickBall.scale.set(1.45 * size, 0.95 * size, 0.95 * size);

        for (const e of events) {
          if (e.type === 'bump') { cake.bump(e.amount); topping.wobble(2 * e.amount); }
          else if (e.type === 'spout') {
            deform(FACE.blowhole, U, tmp); toWorld(tmp, holeW);
            deform(tmp2.copy(FACE.blowhole).setY(FACE.blowhole.y + 0.1), U, tmp); toWorld(tmp, upW);
            upW.sub(holeW).normalize();
            upW.lerp(tmp.set(0, 1, 0), 0.4).normalize(); // mist rises, whichever way the body leans
            song.puff(holeW, upW, size, e.amount, e.heart);
            breathKick = 1;
            topping.wobble(1.5);
          } else if (e.type === 'note') {
            // notes drift up from the smile (or from the head when sleepy)
            deform(tmp2.set(0.5, e.sleepy ? 0.3 : 0.05, 0), U, tmp); toWorld(tmp, holeW);
            holeW.y += 0.12 * size;
            song.note(holeW, size, e.sleepy);
          } else if (e.type === 'ripple') {
            if (e.big) song.ripple(tmp.copy(whale.position), size * 1.4, 1);
            else { deform(tmp2.set(0.45, 0.1, 0), U, tmp); toWorld(tmp, holeW); song.ripple(holeW, size, 0); }
          } else if (e.type === 'splash') {
            for (let i = 0; i < 4; i++) fx.bubble(tmp.copy(whale.position).add(tmp2.set((Math.random() - 0.5) * 0.9 * size, (Math.random() - 0.3) * 0.4 * size, 0.3)), size * (0.5 + 0.3 * Math.random()));
            topping.wobble(5);
          } else if (e.type === 'swallow') {
            fx.eat(e.sugar);
            dropCandy();
            const m = new THREE.Mesh(e.sugar.m.geometry, e.sugar.m.material); // shared with the sugar star; not disposed
            m.raycast = () => {};
            m.position.copy(e.sugar.pos);
            scene.add(m);
            candy = { m, from: e.sugar.pos.clone() };
          } else if (e.type === 'gulp') {
            dropCandy();
            fx.bubble(tmp.copy(mouthW).add(tmp2.set(0, 0.08 * size, 0.2)), size * 0.6);
          } else if (e.type === 'happy' && !e.small) {
            if (time - lastBurst > 0.35) { fx.burst(whale.position, size); lastBurst = time; }
          }
        }

        /* the sugar star: drawn into the open mouth, spinning, shrinking */
        if (candy) {
          if (J.gulpT < 0) dropCandy();
          else {
            const u = Math.min(1, J.gulpT / GULP.swallow), e = u * u * (3 - 2 * u);
            candy.m.position.copy(candy.from).lerp(mouthW, e);
            candy.m.scale.setScalar(0.9 * size * (1 - 0.85 * e));
            candy.m.rotation.z += dt * 9;
            if (u >= 1) dropCandy();
          }
        }

        cake.update(dt, { home: J.state === 'home' || J.hb > 0.5, time });
        song.update(dt);
      },
      debug: { J, brain, U, FACE },
    };
    return api;
  },
};
