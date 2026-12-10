// Candy clownfish: a chubby tangerine fish striped like a hard candy (creamy bands with soft
// chocolate outlines) that lives in a sweet sea anemone: gummy tentacles on whipped cream in a
// mint sundae cup. Modules: brain.js (behaviour + swimming), rig.js (body paint, fins, eyes, lids,
// mouth), anemone.js (home). The face (blinks, sleepy and happy eyes, nibbling mouth) is here.
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeAnemone, SEAT } from './anemone.js';

const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);

// blinking: quick close, short hold, softer open; sometimes a double blink
function makeBlinker() {
  const b = { next: rand(1.5, 3), t: -1, dur: [0.06, 0.03, 0.15], queue: 0 };
  return {
    start(kind) {
      if (b.t >= 0) return;
      b.t = 0;
      b.dur = kind === 'slow' ? [0.25, 0.2, 0.5] : [0.06, 0.03, rand(0.13, 0.18)];
      b.queue = kind === 'double' ? 1 : 0;
    },
    step(dt, rate) {
      b.next -= dt;
      if (b.next <= 0) { this.start(Math.random() < 0.2 ? 'double' : 'normal'); b.next = Math.exp(rand(Math.log(1.8), Math.log(5.5))) * rate; }
      if (b.t < 0) return 0;
      b.t += dt;
      const [c, h, o] = b.dur;
      let v;
      if (b.t < c) { const x = b.t / c; v = x * x; }
      else if (b.t < c + h) v = 1;
      else if (b.t < c + h + o) { const x = (b.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); }
      else { v = 0; b.t = -1; if (b.queue) { b.queue = 0; b.next = 0.09; } }
      return v;
    },
  };
}

export default {
  id: 'clownfish',
  label: 'ปลาการ์ตูนแคนดี้',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const bodyGltf = await ctx.load('media/body.gltf.json');
    const home = makeAnemone();
    scene.add(home.group);
    const rig = makeRig(ctx.meshOf(bodyGltf));
    scene.add(rig.root);
    const brain = createBrain();
    const J = brain.J;
    const blink = makeBlinker();

    const homePos = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, lastBubble = -9, sleepBubble = 4, lidRest = 0;
    const expr = { lidU: 0, lidL: 0, mouthO: 0, smile: 0.7 };
    const pose = { time: 0, bend: 0, tailFlick: 0, tailPhase: 0, tailSway: 0, finPhase: 0, finAmp: 0, finOut: 0, dorsalWave: 1 };
    const seat = () => new THREE.Vector3(homePos.x + SEAT.x * size, homePos.y + SEAT.y * size * home.squash, 0);
    const mouthPos = new THREE.Vector3(), fishLocal = new THREE.Vector3();
    const dbg = { J, brain, rig, home, pose: null };

    return {
      pick: { creature: rig.root, home: home.group },
      setHome(pos, s) {
        const first = homePos.lengthSq() === 0;
        homePos.copy(pos); size = s;
        home.group.position.copy(homePos); home.group.scale.setScalar(size);
        if (first || J.state === 'home') brain.placeAt(seat());
      },
      setVisible(v) { rig.root.visible = v; home.group.visible = v; },
      focus: () => J.pos.clone(),
      status() {
        if (J.state === 'home' && J.asleep > 0.6) return 'หลับปุ๋ยในดอกไม้ทะเล';
        if (J.state === 'home' && J.drowsy > 0.5) return 'ง่วงนอน';
        if (J.dance > 0.3) return 'เต้นดุ๊กดิ๊กดีใจ';
        return LABEL[J.state] ?? J.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'home') { home.bump(1.5); brain.goHome(); return; }
        brain.happy(); // a wiggle-dance (it stays home if it is home: shy)
      },
      onSugar() { if (J.state === 'home' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'clownfish'), dock: w.dock ?? null, pointer: w.pointer, others: w.others,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'clownfish'); // out from behind the dock (unless fetching a star there)
        if (dbg.pose) Object.assign(J, dbg.pose); // review: hold a pose
        rig.mouth.getWorldPosition(mouthPos);
        for (const e of events) {
          if (e.type === 'crouch') home.bump(0.35);
          else if (e.type === 'cupBump') home.bump(e.amount);
          else if (e.type === 'part') home.part(e.amount);
          else if (e.type === 'nuzzle') { home.nuzzle(e.amount); home.bump(0.25 * e.amount); }
          else if (e.type === 'happy') { if (time - lastBurst > 0.3) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'flick' && e.strength > 0.6 && time - lastBubble > 0.5 && Math.random() < 0.6) {
            lastBubble = time;
            fx.bubble(J.pos.clone().add(new THREE.Vector3(-Math.sign(J.side || 1) * 0.4 * size, 0.05 * size, 0.2)), size * 0.8);
          }
          else if (e.type === 'glance') blink.start('normal');
        }
        if (J.state === 'home' && J.asleep > 0.8) { sleepBubble -= dt; if (sleepBubble <= 0) { sleepBubble = rand(4, 7); fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0.04 * size, 0.1)), size * 0.6); } }

        // face: blinks, drowsy lids, closed when asleep, happy ∩ eyes while dancing
        const b = blink.step(dt, J.drowsy > 0.5 ? 1.6 : 1 - 0.3 * J.excite);
        lidRest += (clamp(J.drowsy * 0.4 + J.asleep, 0, 1) - lidRest) * (1 - Math.exp(-dt * 3));
        const hap = J.dance;
        expr.lidU = Math.max(lidRest, b) * (1 - hap);
        expr.lidL = Math.max(lidRest * 0.9, b) * (1 - hap) + hap * 1.12;
        expr.mouthO = J.mouth;
        expr.smile = 0.7;

        if (J.pos.distanceTo(homePos) < 2.5 * size) fishLocal.copy(J.pos).sub(homePos).divideScalar(size);
        home.update(dt, { time, fishLocal: J.pos.distanceTo(homePos) < 2.5 * size ? fishLocal : null, hug: J.hug, sleep: J.asleep });

        rig.root.position.set(J.pos.x, J.pos.y + J.bob, J.pos.z);
        rig.root.scale.setScalar(size);
        rig.rig.rotation.set(J.roll, J.yaw, J.pitch);
        const sq = J.squash, sd = 1 / Math.sqrt(sq);
        rig.rig.scale.set(sd, sq, sd);
        pose.time = time; pose.bend = J.bend; pose.tailFlick = J.tailFlick; pose.tailPhase = J.tailPhase;
        pose.tailSway = 0.3 * Math.sin(time * 2.3); pose.finPhase = J.finPhase; pose.finAmp = J.finAmp; pose.finOut = J.finOut;
        pose.dorsalWave = 0.6 + 0.6 * J.excite;
        rig.update(pose, expr);
      },
      debug: dbg,
    };
  },
};
