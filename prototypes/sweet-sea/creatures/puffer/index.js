// Mochi pufferfish: a round, squishy strawberry-mochi pufferfish that lives on a skewer of hanami
// dango. Modules: brain.js (behaviour + swimming + the puff), rig.js (body, puff deformation, eyes,
// lids, mouth, blush, nubs, fins), face.js (blinking, gaze, moods), dango.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeDango, SEAT } from './dango.js';

const SEAT_X = 0.13; // the puffer nestles over the middle and green dumplings

export default {
  id: 'puffer',
  label: 'ปลาปักเป้าโมจิ',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const [bodyGltf, dangoGltf] = await Promise.all([ctx.load('media/body.gltf.json'), ctx.load('media/dango.gltf.json')]);
    const dango = makeDango(ctx.meshOf(dangoGltf));
    scene.add(dango.group);
    const rig = makeRig(ctx.meshOf(bodyGltf));
    scene.add(rig.root);
    const face = makeFace();
    const brain = createBrain();
    const J = brain.J;

    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepBubble = 4, mood = { drowsy: 0, asleep: 0 };
    const clicks = [];
    const sighs = []; // bubbles still to come out of the mouth after a sigh
    const seat = () => new THREE.Vector3(home.x + SEAT_X * size, home.y + (SEAT * dango.squash - dango.sink) * size, 0);
    const mouthPos = new THREE.Vector3();
    // review hooks: dbg.pose / dbg.expr (objects merged into the brain output / the expression)
    const dbg = { J, brain, rig, face, pose: null, expr: null };
    const pose = { puff: 0, gulp: 0, breath: 0, finPhase: 0, finAmp: 0, finTuck: 0, finSkew: 0, tailPhase: 0, tailSway: 0, time: 0 };

    return {
      pick: { creature: rig.root, home: dango.group },
      setHome(pos, s) {
        const first = home.lengthSq() === 0;
        home.copy(pos); size = s;
        dango.group.position.copy(home); dango.group.scale.setScalar(size);
        if (first || J.state === 'home') brain.placeAt(seat());
      },
      setVisible(v) { rig.root.visible = v; dango.group.visible = v; },
      focus: () => J.pos.clone(),
      status() {
        if (J.puffPhase === 'in' || J.puffPhase === 'hold') return 'ตกใจ พองตัวกลม!';
        if (J.puffPhase === 'out') return 'ค่อย ๆ หายพอง';
        if (J.state === 'home' && mood.asleep > 0.6) return 'หลับปุ๋ย';
        if (J.state === 'home' && mood.drowsy > 0.5) return 'ง่วงนอน';
        return LABEL[J.state] ?? J.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), puff: () => brain.startle(null) , leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'home') { dango.bump(2); brain.goHome(); return; }
        // a burst of clicks is scary: three within ~1.3 s and it puffs up
        clicks.push(time);
        while (clicks.length && time - clicks[0] > 1.3) clicks.shift();
        if (clicks.length >= 3) { clicks.length = 0; brain.startle(null); return; }
        if (J.state === 'home') brain.launch(); else brain.happy();
      },
      onSugar() { if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'puffer'), dock: w.dock ?? null, pointer: w.pointer, others: w.others,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'puffer'); // out from behind the dock (unless fetching a star there)
        rig.mouth.getWorldPosition(mouthPos);
        for (const e of events) {
          if (e.type === 'crouch') dango.bump(0.4);
          else if (e.type === 'cupBump') dango.bump(e.amount);
          else if (e.type === 'happy') { if (time - lastBurst > 0.3) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'stroke') { if (Math.random() < 0.7) fx.bubble(e.pos.clone().add(new THREE.Vector3(-0.3 * size * Math.sign(Math.cos(J.yaw)), -0.1 * size, 0.2)), size); }
          else if (e.type === 'sigh') sighs.push(0.15, 0.45, 0.8, 1.2);
          else if (e.type === 'puff') { for (let i = 0; i < 3; i++) fx.bubble(J.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8 * size, (Math.random() - 0.2) * 0.6 * size, 0.4)), size); }
        }
        // sigh bubbles: a little stream out of the mouth as it deflates
        for (let i = sighs.length - 1; i >= 0; i--) { sighs[i] -= dt; if (sighs[i] <= 0) { fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0.03 * size, 0.1)), size * (0.8 + Math.random() * 0.5)); sighs.splice(i, 1); } }
        if (dbg.pose) Object.assign(J, dbg.pose); // review tool: hold a pose
        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars });
        if (dbg.expr) Object.assign(f.expr, dbg.expr);
        mood = f;
        // dozing: a slow bubble from the mouth now and then
        if (J.state === 'home' && f.asleep > 0.8) { sleepBubble -= dt; if (sleepBubble <= 0) { sleepBubble = 3.5 + Math.random() * 3; fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0.04 * size, 0.1)), size * 0.7); } }

        dango.update(dt, { home: J.state === 'home', time, pufferPos: J.pos });

        // pose
        rig.root.position.set(J.pos.x, J.pos.y + J.bob, J.pos.z);
        rig.root.scale.setScalar(size);
        rig.root.rotation.z = J.wiggle + f.roll;
        rig.rig.rotation.set(J.bank, J.yaw + f.yaw, J.pitch + f.pitch);
        const sq = J.squash, side = 1 / Math.sqrt(sq);
        rig.rig.scale.set(side, sq, side);
        const breath = Math.sin(time * Math.PI * 2 / 4.8);
        pose.puff = J.puff; pose.gulp = J.gulp;
        pose.breath = (0.004 + 0.008 * f.drowsy) * breath;
        pose.finPhase = J.finPhase; pose.finAmp = J.finAmp * (1 - 0.6 * f.asleep); pose.finTuck = J.finTuck;
        pose.finSkew = J.finSkew; pose.tailPhase = J.tailPhase; pose.tailSway = J.tailSway; pose.time = time;
        rig.update(pose, f.expr, dt);
      },
      start() {},
      debug: dbg,
    };
  },
};
