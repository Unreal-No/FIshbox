// Marshmallow seahorse: a chubby seahorse of stacked pastel marshmallows that lives on a swirly
// lollipop, its tail hooked round the stick. Modules: brain.js (behaviour + swimming), rig.js
// (body, face, fins, tail), lollipop.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain } from './brain.js';
import { makeRig } from './rig.js';
import { makeLollipop, SEAT } from './lollipop.js';

export default {
  id: 'seahorse',
  label: 'ม้าน้ำมาร์ชเมลโล่',
  homeWidth: 1.0, // model units (× size) taken along the taskbar

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/body.gltf.json');
    const rig = makeRig(ctx.meshOf(gltf));
    const pop = makeLollipop();
    scene.add(pop.group, rig.root);
    const brain = createBrain();
    const S = brain.S;

    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, started = false;
    const seatW = new THREE.Vector3(), snoutW = new THREE.Vector3(), headW = new THREE.Vector3(), gazeW = new THREE.Vector3();
    const seat = () => pop.toWorld(SEAT, seatW);

    return {
      pick: { creature: rig.root, home: pop.group },
      setHome(pos, s) {
        const first = !started;
        home.copy(pos); size = s;
        pop.group.position.copy(home); pop.group.scale.setScalar(size);
        if (first || S.state === 'home') brain.placeAt(seat());
        started = true;
      },
      setVisible(v) { rig.root.visible = v; pop.group.visible = v; },
      focus: () => S.pos.clone().add(new THREE.Vector3(0, 0.15 * size, 0)),
      status: () => brain.status(),
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (S.state === 'home') brain.launch(); else brain.happy(); }
        else { pop.bump(1.4); brain.goHome(); }
      },
      onSugar() { if (S.state === 'home' || S.state === 'land' || S.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        pop.update(dt, { home: S.state === 'home', time, lean: S.state === 'home' ? -0.02 * S.roll : 0 });
        rig.worldOf(rig.snoutTip, snoutW); rig.worldOf(rig.headPoint, headW);
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY, hw: w.hw, hh: w.hh,
          sugars: swimmerSugars(w, 'seahorse'), dock: w.dock ?? null, pointer: w.pointer, others: (w.others ?? []).filter((o) => o.id !== 'seahorse'),
          snout: snoutW, head: headW, hold: (s) => fx.hold(s, 'seahorse'),
        });
        if (!['home', 'land', 'launch'].includes(S.state)) dockNudge(w, S.pos, S.vel, size, dt, 'seahorse'); // out from behind the dock (unless fetching a star there)
        if (S.state !== 'slurp') fx.releaseAll('seahorse'); // only held while it flies in to the snout
        for (const e of events) {
          if (e.type === 'happy') { if (time - lastBurst > 0.35) { fx.burst(S.pos.clone().add(new THREE.Vector3(0, 0.2 * size, 0)), size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'homeBump') pop.bump(e.amount, S.F > 0 ? 1 : -1);
          else if (e.type === 'bubble') fx.bubble(snoutW.clone().add(new THREE.Vector3(0.04 * size * Math.sign(S.F || 1), 0.05 * size, 0.1)), size * 0.8);
        }
        // what the eyes follow: the sugar it is after, else a nearby cursor
        let gaze = null;
        if (S.sugar && !S.sugar.eaten) gaze = gazeW.copy(S.sugar.pos);
        else if (w.pointer?.active && w.pointer.pos.distanceTo(headW) < 3.5 * size) gaze = gazeW.copy(w.pointer.pos);
        if (gaze) gaze.z = 1.2 * size; // in front of the glass: the eyes look out a little
        rig.update(dt, S, { time, size, gaze, events, wrapAxis: pop.wrapAxis(0.3, size) });
      },
      debug: { S, brain, rig, pop },
    };
  },
};
