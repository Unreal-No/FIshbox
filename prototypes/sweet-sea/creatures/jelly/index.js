// Jelly-cupcake: the reference creature. A pastel jellyfish (user-supplied model) that lives in a
// piped-frosting cupcake. Modules: brain.js (behaviour + swimming), jellyMaterial.js (bell and
// tentacle deformation, surface), face.js (eyelids, gaze, moods), cupcake.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeJellyMaterial } from './jellyMaterial.js';
import { makeCupcake, SEAT } from './cupcake.js';
import { makeFace } from './face.js';

export default {
  id: 'jelly',
  label: 'แมงกะพรุนคัพเค้ก',
  homeWidth: 1.2, // model units (× size) taken along the taskbar

  async create(ctx) {
    const { scene, fx } = ctx;
    const [jellyGltf, cupGltf] = await Promise.all([ctx.load('media/jelly.gltf.json'), ctx.load('media/cup.gltf.json')]);

    const cup = makeCupcake(ctx.meshOf(cupGltf));
    scene.add(cup.group);
    const jelly = new THREE.Group();
    jelly.rotation.order = 'ZYX';
    const jellyMesh = ctx.meshOf(jellyGltf);
    const jm = makeJellyMaterial(jellyMesh.material);
    jellyMesh.material = jm.material;
    jelly.add(jellyMesh);
    scene.add(jelly);
    const face = makeFace(jelly, jellyMesh, { deformPoint: (p, out) => jm.deformPoint(p, out) });
    const brain = createBrain();
    const J = brain.J;

    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9;
    // asleep at home: the face dozes off after 22–34 s of quiet at home (face.js); the status follows the
    // same clock (face.js may report it as extra.asleep; otherwise it is mirrored here)
    let homeT = 0, quietT = 0, asleep = 0;
    const seat = () => new THREE.Vector3(home.x, home.y + SEAT * size * cup.squash, 0);

    return {
      pick: { creature: jelly, home: cup.group },
      setHome(pos, s) {
        const first = home.lengthSq() === 0;
        home.copy(pos); size = s;
        cup.group.position.copy(home); cup.group.scale.setScalar(size);
        if (first || J.state === 'home') brain.placeAt(seat());
      },
      setVisible(v) { jelly.visible = v; cup.group.visible = v; },
      focus: () => J.pos.clone().add(new THREE.Vector3(0, 0.25 * size, 0)),
      status: () => (J.state === 'home' && asleep > 0.6 ? 'หลับปุ๋ย' : LABEL[J.state] ?? J.state),
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (J.state === 'home') brain.launch(); else brain.happy(); }
        else { cup.bump(2); brain.goHome(); }
      },
      onSugar() { if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: home.y + 0.4 * size,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'jelly'), dock: w.dock ?? null, pointer: w.pointer,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'jelly'); // out from behind the dock (unless fetching a star there)
        for (const e of events) {
          if (e.type === 'pulse') {
            const n = Math.random() < 0.85 ? Math.max(1, Math.round((e.strength ?? 1) * 1.5)) : 0;
            for (let i = 0; i < n; i++) fx.bubble(e.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3 * size, -0.1 * size, 0.2)), size);
          }
          else if (e.type === 'crouch') cup.bump(0.4);
          else if (e.type === 'happy') { if (time - lastBurst > 0.3) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'cupBump') cup.bump(e.amount);
        }
        cup.update(dt, { jellyHome: J.state === 'home', time, jellyPos: J.pos });
        const extra = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars });
        homeT = J.state === 'home' ? homeT + dt : 0; quietT += dt;
        for (const e of events) if (e.type === 'happy' || e.type === 'crouch' || (e.type === 'state' && e.state === 'launch')) quietT = 0;
        if (w.pointer?.active && w.pointer.pos.distanceTo(J.pos) < 3 * size) quietT = Math.min(quietT, 2);
        const q = Math.min(homeT, quietT), k = Math.min(1, Math.max(0, (q - 22) / 12));
        asleep = extra.asleep ?? (J.state === 'home' ? k * k * (3 - 2 * k) : 0);
        jm.update({ time, pulse: J.pulse, phase: J.phase, lag: J.lag, squash: J.squash * extra.squash, yaw: J.yaw + extra.yaw, glide: J.glide ?? 0 });
        jelly.position.copy(J.pos);
        jelly.rotation.set(0, J.yaw + extra.yaw, J.tilt + extra.tilt + (J.happyTilt ?? 0));
        jelly.scale.setScalar(size);
      },
      debug: { J, brain },
    };
  },
};
