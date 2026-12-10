// Melon-pan sea turtle: a chubby baby sea turtle whose shell is a golden melon-pan (cookie-crust
// dome, diamond score lines, sugar crystals, soft cream bun rim). It "flies" through the water on slow
// front-flipper strokes and long glides, rises now and then as if to breathe, loops when happy, pulls
// its head in when the cursor rushes at it, and naps in a woven bread basket lined with gingham.
// Modules: brain.js (behaviour + swimming), rig.js (shell, head, face, flippers), face.js (blinking,
// gaze, moods), basket.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeBasket, SEAT } from './basket.js';

const TILT = 0.42; // the whole turtle leans its back toward the viewer so the melon-pan top shows

export default {
  id: 'turtle',
  label: 'เต่าทะเลเมลอนปัง',
  homeWidth: 1.3,

  async create(ctx) {
    const { scene, fx } = ctx;
    const [bodyGltf, headGltf] = await Promise.all([ctx.load('media/body.gltf.json'), ctx.load('media/head.gltf.json')]);
    const basket = makeBasket();
    scene.add(basket.group);
    const rig = makeRig(ctx.meshOf(bodyGltf), ctx.meshOf(headGltf));
    scene.add(rig.root);
    const face = makeFace();
    const brain = createBrain();
    const J = brain.J;

    const home = new THREE.Vector3();
    let size = 1, time = 0, puffs = [], lastBurst = -9, sleepBubble = 4, mood = { drowsy: 0, asleep: 0 };
    const clicks = [];
    const seat = () => new THREE.Vector3(home.x, home.y + (SEAT * basket.squash - basket.sink) * size, 0);
    const mouthPos = new THREE.Vector3(), headPos = new THREE.Vector3(), lookL = new THREE.Vector3();
    const dbg = { J, brain, rig, face, pose: null, expr: null };
    const pose = { time: 0, breath: 0, headTuck: 0, headYaw: 0, headPitch: 0, flap: 0, sweep: 0, feather: 0, bend: 0, rear: 0, rearSteer: 0, rearPitch: 0, finTuck: 0 };
    const bubbleAtMouth = (k = 1) => fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0.03 * size, 0.08)), size * k);

    return {
      pick: { creature: rig.pick, home: basket.group },
      setHome(pos, s) {
        const first = home.lengthSq() === 0;
        home.copy(pos); size = s;
        basket.group.position.copy(home); basket.group.scale.setScalar(size);
        if (first || J.state === 'home') brain.placeAt(seat());
      },
      setVisible(v) { rig.root.visible = v; basket.group.visible = v; },
      focus: () => J.pos.clone(),
      status() {
        if (J.shy === 'hide') return 'หดหัวเขินอาย';
        if (J.shy === 'peek') return 'แอบโผล่หัวมอง';
        if (J.trick) return J.trick.kind === 'loop' ? 'ตีลังกาอย่างมีความสุข' : 'หมุนตัวอย่างมีความสุข';
        if ((J.munchT ?? 9) < 2) return 'เคี้ยวน้ำตาลหงึบ ๆ';
        if (J.breathing > 0.1) return 'ขึ้นไปหายใจ';
        if (J.state === 'home' && mood.asleep > 0.6) return 'หลับปุ๋ย';
        if (J.state === 'home' && mood.drowsy > 0.5) return 'ง่วงนอน';
        return LABEL[J.state] ?? J.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), shy: () => brain.shy(null), trick: () => brain.trick(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'home') { basket.bump(1.6); brain.goHome(); return; }
        // a burst of clicks is too much attention: it hides its head
        clicks.push(time);
        while (clicks.length && time - clicks[0] > 1.3) clicks.shift();
        if (clicks.length >= 3) { clicks.length = 0; brain.shy(null); return; }
        if (J.state === 'home') brain.launch(); else brain.happy();
      },
      onSugar() { if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'turtle'), dock: w.dock ?? null, pointer: w.pointer, others: w.others,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'turtle'); // out from behind the dock (unless fetching a star there)
        rig.mouth.getWorldPosition(mouthPos);
        rig.head.getWorldPosition(headPos);
        for (const e of events) {
          if (e.type === 'crouch') basket.bump(0.4);
          else if (e.type === 'basketBump') basket.bump(e.amount);
          else if (e.type === 'happy') { if (time - lastBurst > 0.35) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'stroke') { if (Math.random() < 0.6) fx.bubble(J.pos.clone().add(new THREE.Vector3(-0.45 * size * J.face, -0.1 * size, 0.25)), size * 0.8); }
          else if (e.type === 'breath') puffs.push(0.1, 0.45, 0.9);
          else if (e.type === 'shy') fx.bubble(headPos.clone().add(new THREE.Vector3(0, 0.1 * size, 0.2)), size * 0.6);
        }
        // breath bubbles: a little string from the mouth
        for (let i = puffs.length - 1; i >= 0; i--) { puffs[i] -= dt; if (puffs[i] <= 0) { bubbleAtMouth(0.6 + Math.random() * 0.5); puffs.splice(i, 1); } }
        if (dbg.pose) Object.assign(J, dbg.pose);
        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars, headPos });
        if (dbg.expr) Object.assign(f.expr, dbg.expr);
        mood = f;
        J.sleepy = f.asleep * 0.7 + f.drowsy * 0.3;
        if (J.state === 'home' && f.asleep > 0.8) { sleepBubble -= dt; if (sleepBubble <= 0) { sleepBubble = 4 + Math.random() * 3; bubbleAtMouth(0.6); } }

        basket.update(dt, { home: J.state === 'home', turtlePos: J.pos });

        // pose
        rig.root.position.set(J.pos.x, J.pos.y + J.bob, J.pos.z);
        rig.root.scale.setScalar(size);
        // (less when it faces you, or the face would dip toward the floor)
        rig.root.rotation.set(TILT * (1 - 0.55 * J.front) * (1 - 0.4 * Math.abs(Math.sin(J.trickPitch * 0.5))), 0, J.wiggle);
        rig.rig.rotation.set(J.bank + J.trickRoll, J.yaw, J.pitch + J.trickPitch);
        const sq = J.squash, side = 1 / Math.sqrt(sq);
        rig.rig.scale.set(side, sq, side);

        // head look: toward the gaze point (in the shell frame), limited
        rig.rig.updateWorldMatrix(true, false);
        lookL.copy(f.expr.gaze); rig.rig.worldToLocal(lookL).sub(rig.head.position);
        const yawT = Math.atan2(-lookL.z, Math.max(0.05, lookL.x));
        const pitchT = Math.atan2(lookL.y, Math.hypot(lookL.x, lookL.z));
        const k = f.headLook;
        pose.headYaw += (THREE.MathUtils.clamp(yawT, -0.5, 0.5) * k - pose.headYaw) * (1 - Math.exp(-dt * 5));
        pose.headPitch += (THREE.MathUtils.clamp(pitchT, -0.35, 0.4) * k - 0.18 * f.asleep + 0.12 * J.breathing - pose.headPitch) * (1 - Math.exp(-dt * 5));
        // a slow nod with each chew
        const chew = J.munch * 0.06;

        const breathe = Math.sin(time * Math.PI * 2 / (J.state === 'home' ? 5.5 : 4.2));
        pose.time = time;
        pose.breath = (0.004 + 0.008 * f.drowsy) * breathe;
        pose.headTuck = J.headTuck;
        pose.flap = J.flap; pose.sweep = J.sweep; pose.feather = J.feather; pose.bend = J.bend;
        pose.rear = J.rear; pose.rearSteer = J.rearSteer; pose.rearPitch = J.rearPitch; pose.finTuck = J.finTuck;
        const hp = pose.headPitch;
        pose.headPitch = hp - chew;
        rig.update(pose, f.expr);
        pose.headPitch = hp;
      },
      start() {},
      debug: dbg,
    };
  },
};
