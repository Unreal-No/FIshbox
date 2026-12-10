// Dorayaki sea otter: a round, chubby baby sea otter in a glossy fondant finish (caramel back,
// vanilla-cream face and tummy). It floats on its back at the surface nibbling a dorayaki held on its
// tummy, rolls over to swim sleek belly-down glides on paddling hind feet, catches sugar in its paws
// and nibbles it on its tummy, claps and spin-rolls when it is happy, and dozes on a stack of
// dorayaki on a honey-wood tray, wrapped in a kelp-candy ribbon with its paws on its cheeks.
// Modules: brain.js (behaviour + swimming), rig.js (body, head, face, limbs, snack, ribbon),
// face.js (blinking, gaze, moods), dorayaki.js (the snack and the home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeHome, dorayakiGeometry, dorayakiMaterial } from './dorayaki.js';

const ID = 'otter';
const SIDE = 0.35; // how far the body turns its face toward you when it swims across

export default {
  id: ID,
  label: 'นากทะเลโดรายากิ',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const [bodyGltf, headGltf] = await Promise.all([ctx.load('media/body.gltf.json'), ctx.load('media/head.gltf.json')]);
    const home = makeHome();
    scene.add(home.group);
    const rig = makeRig(ctx.meshOf(bodyGltf), ctx.meshOf(headGltf), dorayakiGeometry(20), dorayakiMaterial());
    scene.add(rig.root);
    const face = makeFace();
    const brain = createBrain();
    const J = brain.J;

    const homePos = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepBubble = 4, mood = { drowsy: 0, asleep: 0 }, visible = true;
    const seat = () => new THREE.Vector3(homePos.x, homePos.y + (home.top * home.squash + 0.21) * size, 0);
    const v = new THREE.Vector3();
    const bubble = (p, k, dx = 0, dy = 0) => fx.bubble(v.copy(p).add(new THREE.Vector3(dx * size, dy * size, 0.15 * size)), size * k);
    const dbg = { J, brain, rig, face, expr: null };

    return {
      pick: { creature: rig.pick, home: home.group },
      setHome(pos, s) {
        const first = homePos.lengthSq() === 0;
        homePos.copy(pos); size = s;
        home.group.position.copy(homePos); home.group.scale.setScalar(size);
        if (first || J.state === 'home') brain.placeAt(seat());
      },
      setVisible(on) {
        visible = on;
        rig.root.visible = on; home.group.visible = on;
        if (!on) { brain.dropHeld(); fx.releaseAll?.(ID); }
      },
      focus: () => J.pos.clone(),
      status() {
        if (J.leaving) return 'ว่ายออกไปเที่ยว';
        if (J.coming) return 'ว่ายมาเยี่ยม';
        if (J.held) return 'แทะเม็ดน้ำตาลบนพุง';
        if (J.clap > 0.1) return 'ตบมือแปะ ๆ อย่างมีความสุข';
        if (Math.abs(J.spinV) > 1.5) return 'หมุนตัวกลิ้งในน้ำ';
        if (J.state === 'home') {
          if (mood.asleep > 0.6) return 'ห่มสาหร่ายหลับปุ๋ย';
          if (mood.drowsy > 0.5) return 'ง่วงนอน';
          if (J.nibble > 0.3) return 'นอนหงายแทะโดรายากิ';
        }
        if (J.state === 'swim') {
          if (J.mode === 'float') return J.nibble > 0.3 ? 'ลอยหงายแทะโดรายากิ' : 'ลอยหงายรับแดด';
          if (J.mode === 'rise') return 'ว่ายขึ้นไปลอยตัว';
        }
        return LABEL[J.state] ?? J.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'home') { home.bump(1.4); brain.goHome(); return; }
        if (J.state === 'home' && mood.asleep > 0.6) { brain.happy(); return; } // wakes with a clap
        if (J.state === 'home' && Math.random() < 0.35) brain.launch(); else brain.happy();
      },
      onSugar() { if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        if (!visible) return;
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY, hw: w.hw, hh: w.hh,
          sugars: swimmerSugars(w, 'otter'), dock: w.dock ?? null, pointer: w.pointer, others: w.others,
          hold: (s) => fx.hold(s, ID),
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'otter'); // out from behind the dock
        for (const e of events) {
          if (e.type === 'crouch') home.bump(0.35);
          else if (e.type === 'stackBump') home.bump(e.amount);
          else if (e.type === 'happy') { if (time - lastBurst > 0.35) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'drop') fx.release?.(e.sugar);
          else if (e.type === 'stroke') { if (Math.random() < 0.5) bubble(J.pos, 0.7, -0.55 * J.face, -0.05); }
          else if (e.type === 'roll' || e.type === 'splash') { bubble(J.pos, 0.9, 0.2 * J.face, 0.15); if (Math.random() < 0.7) bubble(J.pos, 0.6, -0.25 * J.face, 0.2); }
          else if (e.type === 'nibble') bubble(rig.mouthW, 0.45, 0, 0.04);
          else if (e.type === 'clap') { if (Math.random() < 0.5) bubble(rig.holdW, 0.5, 0, 0.05); }
        }
        // the sugar it caught rides in its paws
        if (J.held) J.held.pos.set(rig.holdW.x, rig.holdW.y, rig.holdW.z + 0.04 * size);

        J.doraPos = rig.doraW;
        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, headPos: rig.headW });
        if (dbg.expr) Object.assign(f.expr, dbg.expr);
        mood = f;
        J.sleepy = f.asleep * 0.75 + f.drowsy * 0.25;
        if (J.state === 'home' && f.asleep > 0.8) { sleepBubble -= dt; if (sleepBubble <= 0) { sleepBubble = 4 + Math.random() * 3; bubble(rig.mouthW, 0.55, 0, 0.05); } }

        home.update(dt);

        // pose: roll about the long axis (belly-down ↔ on its back, plus the happy spin), the nose's
        // climb, and a yaw that swings the head toward you as it turns round
        rig.root.position.set(J.pos.x, J.pos.y + J.bob, J.pos.z);
        const sq = J.squash, sd = 1 / Math.sqrt(sq);
        rig.root.scale.set(size * sd, size * sq, size * sd);
        const fs = THREE.MathUtils.clamp(J.faceS, -1, 1);
        const roll = fs * 0.45 + J.back * (Math.PI + fs * 0.4) + J.spin + J.wobble + J.wiggle * 0.6;
        rig.rig.rotation.set(roll, -Math.PI / 2 + fs * (Math.PI / 2 - SIDE), J.pitch);
        rig.update(J, f.expr, f.headLook, time, dt);
      },
      start() {},
      debug: dbg,
    };
  },
};
