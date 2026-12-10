// Ribbon-candy betta: a plump little betta whose long flowing fins are translucent ribbon candy
// (lilac → pink → peach, with a soft shimmer). It lives on a parfait glass of layered jelly and
// bubble-tea pearls, lying on the whipped cream with its fins draped over the rim.
// Modules: brain.js (behaviour + swimming), rig.js (body, face, spring-chain fins), parfait.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, MOUTH } from './brain.js';
import { makeRig } from './rig.js';
import { makeParfait } from './parfait.js';

export default {
  id: 'betta',
  label: 'ปลากัดริบบิ้นแคนดี้',
  homeWidth: 1.1, // model units (× size) taken along the taskbar

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/body.gltf.json');
    const rig = makeRig(ctx.meshOf(gltf));
    const home = makeParfait();
    scene.add(home.group, rig.root);
    const brain = createBrain();
    const B = brain.B;

    const homePos = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, started = false;
    const seatW = new THREE.Vector3(), mouthW = new THREE.Vector3(), mouthL = new THREE.Vector3(MOUTH, -0.03, 0);
    const seat = () => home.toWorld(home.SEAT, seatW);
    const collide = (p) => home.collide(p);

    return {
      pick: { creature: rig.root, home: home.group },
      setHome(pos, s) {
        const first = !started;
        homePos.copy(pos); size = s;
        home.group.position.copy(homePos); home.group.scale.setScalar(size);
        if (first || B.state === 'home') { brain.placeAt(seat()); if (started) rig.snap(); }
        started = true;
      },
      setVisible(v) { rig.root.visible = v; home.group.visible = v; },
      focus: () => B.pos.clone().add(new THREE.Vector3(0, 0.02 * size, 0)),
      status: () => brain.status(),
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { if (B.state === 'home') brain.launch(); else brain.happy(); }
        else { home.bump(1.2); brain.goHome(); }
      },
      onSugar() { if (B.state === 'home' || B.state === 'land' || B.state === 'return') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY, hw: w.hw, hh: w.hh,
          sugars: swimmerSugars(w, 'betta'), dock: w.dock ?? null, pointer: w.pointer, others: (w.others ?? []).filter((o) => o.id !== 'betta'),
        });
        if (!['home', 'land', 'launch'].includes(B.state)) dockNudge(w, B.pos, B.vel, size, dt, 'betta'); // out from behind the dock (unless fetching a star there)
        for (const e of events) {
          if (e.type === 'happy') { if (time - lastBurst > 0.35) { fx.burst(B.pos.clone(), size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'bump') home.bump(e.amount);
          else if (e.type === 'bubble') { rig.worldOf(mouthL, mouthW); fx.bubble(mouthW.add(new THREE.Vector3(0, 0.06 * size, 0.05)), size * 0.7); }
        }
        home.update(dt, { home: B.state === 'home', time });
        rig.update(dt, B, { time, size, collide });
      },
      debug: { B, brain, rig, home },
    };
  },
};
