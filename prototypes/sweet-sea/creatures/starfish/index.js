// Iced-cookie starfish: a chubby five-armed starfish that is a soft-baked sugar cookie with pastel
// royal icing, piped white outline, sugar pearls and sprinkles. It lives in a mint cookie jar on a
// doily and is the tank's second walker: it creeps along the taskbar lane on its two lower arm
// tips, cartwheels end over end when happy, waves at the cursor on tiptoe and hugs sugar to eat it.
// Modules: brain.js (behaviour, gait, cartwheel, body pose), deform.js (arm bending, shared by
// the shader and the IK), rig.js (meshes), face.js (eyes, lids, moods, mouth, cheeks),
// home.js (the jar), materials.js (surfaces). Models: specs/ → media/.
import { walkerSugars, claim } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeHome } from './home.js';

// the starfish and its jar are drawn a little larger than their model units so they hold their own
// next to the taller homes along the taskbar
const SCALE = 1.12;

export default {
  id: 'starfish',
  label: 'ปลาดาวคุกกี้',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const names = ['body', 'minicookie'];
    const gl = await Promise.all(names.map((n) => ctx.load(`media/${n}.gltf.json`)));
    const geos = Object.fromEntries(names.map((n, i) => [n, ctx.meshOf(gl[i]).geometry]));

    const home = makeHome(geos.minicookie);
    scene.add(home.group);
    const rig = makeRig(geos.body);
    const face = makeFace(rig);
    scene.add(rig.root);
    scene.add(rig.shadow);
    const brain = createBrain();
    const C = brain.C;

    // the sugar it hugs (fx.hold: the star itself is carried in front of the chest)
    let held = null;
    const hold = (s) => { if (!fx.hold(s, 'starfish')) return false; held = s; return true; };
    function dropHeld() { if (held && !held.eaten) fx.release(held); held = null; }

    const homePos = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, lastBubble = 0, sleep = 0, asleep = 0, started = false, visible = true;
    const seat = new THREE.Vector3(), tmp = new THREE.Vector3();
    const focusP = new THREE.Vector3(), focusV = new THREE.Vector3(); let focusOn = false;
    const screenX = (p) => tmp.copy(p).multiplyScalar(20 / (20 - p.z)).setZ(0).clone();
    const mouthW = () => rig.out.mouthWorld.clone();

    return {
      pick: { creature: rig.root, home: home.pick },
      setHome(pos, s) {
        homePos.copy(pos); size = s * SCALE;
        home.group.position.copy(homePos); home.group.scale.setScalar(size);
        if (!started || C.state === 'home') { brain.placeAt(home.seat(seat)); started = true; }
      },
      setVisible(v) { visible = v; rig.root.visible = v; rig.shadow.visible = v; home.group.visible = v; if (!v) dropHeld(); },
      focus: () => focusP.clone(), // the body centre, smoothed (the cartwheel pivot hops from tip to tip)
      status: () => (C.state === 'home' && asleep > 0.6 ? LABEL.sleep : LABEL[C.state] ?? C.state),
      actions: { go: () => brain.go(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') { brain.happy(); if (C.state === 'home') brain.go(); }
        else { home.bump(1.4); brain.goHome(); }
      },
      onSugar() { /* the brain notices new sugar on its next step */ },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat: home.seat(seat), floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: walkerSugars(w, 'starfish'), dock: w.dock ?? null, time: w.time, pointer: w.pointer, others: w.others, sleep, hold,
        });
        // tell the swimmers which star it is going for (they leave a landed one to it)
        if (['chase', 'wait', 'eat', 'leave'].includes(C.state)) claim(brain.sugar, 'starfish', w.time);
        for (const e of events) {
          if (e.type === 'homeBump') home.bump(e.amount);
          else if (e.type === 'happy') {
            if (!e.spam && time - lastBurst > 0.35) { fx.burst(rig.root.position.clone().add(tmp.set(0, 0.1 * size, 0.2 * size)), size * 0.8); lastBurst = time; }
          } else if (e.type === 'release') { if (e.sugar === held) dropHeld(); }
          else if (e.type === 'eat') {
            const s = e.sugar;
            if (s) { s.pos.copy(mouthW()); fx.eat(s); }
            held = null;
          } else if (e.type === 'land' && e.kind !== 'enter') {
            for (let i = 0; i < 3; i++) fx.bubble(rig.root.position.clone().add(tmp.set((Math.random() - 0.5) * 0.6 * size, -0.25 * size, 0.2 * size)), size * 0.6);
          } else if (e.type === 'tipTouch' && Math.random() < 0.5) {
            fx.bubble(rig.out.tips[e.arm].clone().add(tmp.set(0, 0.03 * size, 0.1 * size)), size * 0.5);
          }
        }
        if (visible && asleep > 0.7 && time - lastBubble > 3.8) {
          lastBubble = time;
          fx.bubble(mouthW().add(tmp.set(0, 0.03 * size, 0.08 * size)), size * 0.55);
        }
        home.update(dt, { home: C.state === 'home' });
        rig.root.position.copy(C.root);
        // a stiff, critically damped follower of the body centre: smooth for the camera and the others
        if (!focusOn || focusP.distanceTo(C.root) > 3 * size) { focusP.copy(C.root); focusV.set(0, 0, 0); focusOn = true; }
        else {
          const k = Math.min(dt, 0.05), wn = 22;
          focusV.addScaledVector(tmp.copy(C.root).sub(focusP), wn * wn * k).addScaledVector(focusV, -2 * wn * k);
          focusP.addScaledVector(focusV, k);
        }
        rig.root.scale.setScalar(size);
        rig.apply(C.pose);
        if (held) {
          if (C.held !== held || held.eaten) dropHeld();
          else { rig.body.updateWorldMatrix(true, false); held.pos.copy(C.heldPos).applyMatrix4(rig.body.matrixWorld); } // hugged to the chest
        }
        const mood = face.update(dt, { time, C, events, pointer: w.pointer, size, screen: screenX });
        sleep = mood.sleep; asleep = mood.asleep;
        // contact shadow on the taskbar
        const sh = C.pose.shadow;
        rig.shadow.position.set(sh.x, sh.y, sh.z);
        rig.shadow.scale.setScalar(size * sh.scale);
        rig.shadow.material.opacity = sh.opacity;
        rig.shadow.visible = visible && sh.opacity > 0.01;
      },
      debug: { C, brain, rig, home, face },
    };
  },
};
