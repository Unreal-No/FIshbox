// Macaron crab: a little peach crab whose shell is a macaron. It lives on top of a macaron tower
// and is the tank's one walker: it scuttles sideways along the taskbar with a six-legged gait.
// Modules: brain.js (behaviour, gait, body pose), rig.js (meshes, IK), face.js (eyes, lids,
// moods, mouth, cheeks), home.js (the tower), materials.js (surfaces). Models: specs/ → media/.
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeHome } from './home.js';

export default {
  id: 'crab',
  label: 'ปูมาการอง',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const names = ['macaron', 'macaron-lo', 'claw', 'finger'];
    const gl = await Promise.all(names.map((n) => ctx.load(`media/${n}.gltf.json`)));
    const geos = Object.fromEntries(names.map((n, i) => [n, ctx.meshOf(gl[i]).geometry]));

    const home = makeHome(geos['macaron-lo']);
    scene.add(home.group);
    const rig = makeRig(geos);
    const face = makeFace(rig);
    scene.add(rig.root);
    const brain = createBrain();
    const C = brain.C;

    // the sugar it is carrying to its mouth (a copy of the star: the original leaves the shared list)
    let held = null;
    function holdSugar(s) {
      dropHeld();
      const geo = s.m?.geometry ?? new THREE.IcosahedronGeometry(0.1, 1);
      const mat = s.m?.material ?? new THREE.MeshStandardMaterial({ color: '#ffd6e2' });
      held = new THREE.Mesh(geo, mat); held.raycast = () => {};
      held.scale.setScalar((s.size ?? size) / size);
      held.userData.sugar = s;
      rig.root.add(held);
    }
    function dropHeld() { if (held) { held.removeFromParent(); held = null; } }

    const homePos = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, lastBubble = 0, sleep = 0, asleep = 0, started = false;
    const seat = new THREE.Vector3(), tmp = new THREE.Vector3();
    const screenX = (x, z) => x * 20 / (20 - z);

    return {
      pick: { creature: rig.root, home: home.pick },
      setHome(pos, s) {
        homePos.copy(pos); size = s;
        home.group.position.copy(homePos); home.group.scale.setScalar(size);
        if (!started || C.state === 'home') { brain.placeAt(home.seat(seat)); started = true; }
      },
      setVisible(v) { rig.root.visible = v; home.group.visible = v; if (!v) dropHeld(); },
      focus: () => rig.root.position.clone().add(tmp.set(0, 0.38 * size, 0)),
      status: () => (C.state === 'home' && asleep > 0.6 ? LABEL.sleep : LABEL[C.state] ?? C.state),
      actions: { go: () => brain.go(), home: () => brain.goHome(), happy: () => brain.happy() },
      onClick(part) {
        if (part === 'creature') { brain.happy(); if (C.state === 'home') brain.go(); }
        else { home.bump(1.6); brain.goHome(); }
      },
      onSugar() { /* the brain notices new sugar on its next step */ },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat: home.seat(seat), floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: w.sugars, pointer: w.pointer, others: w.others, sleep,
        });
        for (const e of events) {
          if (e.type === 'towerBump') home.bump(e.amount);
          else if (e.type === 'happy') { if (!e.spam && time - lastBurst > 0.35) { fx.burst(rig.out.mouthWorld.clone().multiplyScalar(size).add(rig.root.position), size * 0.8); lastBurst = time; } }
          else if (e.type === 'grab') holdSugar(e.sugar);
          else if (e.type === 'eat') {
            // the star pops at the mouth: sparkles and hearts (it was claimed at the grab)
            const s = e.sugar;
            if (s) { s.pos.copy(rig.out.mouthWorld).multiplyScalar(size).add(rig.root.position); s.eaten = true; fx.eat(s); }
            dropHeld();
          } else if (e.type === 'land' && e.kind !== 'climb') {
            for (let i = 0; i < 3; i++) fx.bubble(rig.root.position.clone().add(tmp.set((Math.random() - 0.5) * 0.7 * size, 0.04 * size, 0.3 * size)), size * 0.7);
          } else if (e.type === 'bubbles' || (e.type === 'snap' && Math.random() < 0.3)) {
            // crabs blow little bubbles now and then
            const m = rig.out.mouthWorld.clone().multiplyScalar(size).add(rig.root.position);
            for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) fx.bubble(m.clone().add(tmp.set((Math.random() - 0.5) * 0.1 * size, 0.02 * size, 0.1 * size)), size * 0.6);
          }
        }
        // asleep at home: a slow bubble from the mouth every few seconds
        if (asleep > 0.7 && time - lastBubble > 3.5) {
          lastBubble = time;
          fx.bubble(rig.out.mouthWorld.clone().multiplyScalar(size).add(rig.root.position).add(tmp.set(0, 0.03 * size, 0.06 * size)), size * 0.6);
        }
        if (held) {
          if (!C.held) dropHeld();
          else { held.position.copy(C.heldPos); held.rotation.set(0.2 * Math.sin(time * 3), 0.4 * Math.sin(time * 2), 0.15 * Math.sin(time * 5)); }
        }
        home.update(dt, { crabHome: C.state === 'home' });
        const mood = face.update(dt, { time, C, events, pointer: w.pointer, size, screen: screenX });
        sleep = mood.sleep; asleep = mood.asleep;
        rig.root.position.copy(C.root);
        rig.root.scale.setScalar(size);
        rig.apply(C.pose);
      },
      debug: { C, brain, rig, home },
    };
  },
};
