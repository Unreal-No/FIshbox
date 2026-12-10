// Candy-lantern anglerfish: a round blueberry-gummy anglerfish with a wide friendly smile, big
// sleepy eyes and a glowing lollipop lantern bobbing on a bendy stalk. It lives in a cracked-open
// sugar geode full of rock-candy crystals.
// Modules: brain.js (behaviour + lazy swimming + the lure-and-gulp), rig.js (body, eyes, lids,
// mouth, blush, fins, the lantern's light on the body), lantern.js (stalk, bulb, glow halos and the
// bulb's springy lag), face.js (blinking, gaze, moods, yawns), geode.js (home).
//
// The glow (0 off .. 1 normal .. ~1.8 flash) is decided here from the brain and the moods: brighter
// when curious or luring, a flash on every gulp, dimming slowly at home to a soft nightlight that
// fades on and off with its breathing while it sleeps.
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeRig } from './rig.js';
import { makeFace } from './face.js';
import { makeLantern } from './lantern.js';
import { makeGeode, SEAT } from './geode.js';

const clamp = THREE.MathUtils.clamp;
const BREATH = 5.2; // seconds per breath (face.js uses the same)

export default {
  id: 'angler',
  label: 'ปลาตกเบ็ดโคมลูกอม',
  homeWidth: 1.1,

  async create(ctx) {
    const { scene, fx } = ctx;
    const [bodyGltf, geodeGltf] = await Promise.all([ctx.load('media/body.gltf.json'), ctx.load('media/geode.gltf.json')]);
    const geode = makeGeode(ctx.meshOf(geodeGltf));
    scene.add(geode.group);
    const rig = makeRig(ctx.meshOf(bodyGltf));
    scene.add(rig.root);
    const lantern = makeLantern();
    rig.rig.add(lantern.group);
    const face = makeFace();
    const brain = createBrain();
    const J = brain.J;

    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, sleepBubble = 4, flashT = 9, glow = 0.7;
    let mood = { drowsy: 0, asleep: 0, yawn: 0 };
    const seat = () => new THREE.Vector3(home.x, home.y + SEAT * geode.squash * size, 0);
    const mouthPos = new THREE.Vector3(), rootP = new THREE.Vector3(), lampLocal = new THREE.Vector3(0.3, 0.7, 0), lampWorld = new THREE.Vector3();
    const dbg = { J, brain, rig, face, lantern, pose: null, expr: null, glow: null };
    const pose = { gulp: 0, breath: 0, finPhase: 0, finAmp: 0, finTuck: 0, finSkew: 0, tailPhase: 0, tailSway: 0, time: 0, lampLocal, glow: 0 };

    return {
      pick: { creature: rig.root, home: geode.group },
      setHome(pos, s) {
        const first = home.lengthSq() === 0;
        home.copy(pos); size = s;
        geode.group.position.copy(home); geode.group.scale.setScalar(size);
        if (first || J.state === 'home') { brain.placeAt(seat()); lantern.reset(); }
      },
      setVisible(v) { rig.root.visible = v; geode.group.visible = v; },
      focus: () => J.pos.clone(),
      status() {
        if (J.state === 'home' && mood.asleep > 0.6) return 'หลับ โคมหรี่เป็นไฟนอน';
        if (J.state === 'home' && mood.yawn > 0.3) return 'หาวหวอด';
        if (J.state === 'home' && mood.drowsy > 0.5) return 'ง่วงนอน';
        if (J.state === 'swim' && J.curious > 0.6 && J.aimAmt > 0.4) return 'ส่องโคมดูอย่างสงสัย';
        return LABEL[J.state] ?? J.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'home') { geode.bump(1.6); brain.goHome(); return; }
        if (J.state === 'home') brain.launch(); else brain.happy();
      },
      onSugar() { if (J.state === 'home' || J.state === 'return' || J.state === 'land') brain.launch(); },
      update(dt, w) {
        time += dt;
        const events = brain.step(dt, {
          size, energy: w.energy, auto: w.auto, seat, floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'angler'), dock: w.dock ?? null, pointer: w.pointer, others: w.others,
        });
        if (!['home', 'land', 'launch'].includes(J.state)) dockNudge(w, J.pos, J.vel, size, dt, 'angler'); // out from behind the dock (unless fetching a star there)
        rig.mouth.getWorldPosition(mouthPos);
        for (const e of events) {
          if (e.type === 'crouch') geode.bump(0.4);
          else if (e.type === 'cupBump') geode.bump(e.amount);
          else if (e.type === 'happy') { if (time - lastBurst > 0.3) { fx.burst(J.pos, size); lastBurst = time; } }
          else if (e.type === 'eat') { fx.eat(e.sugar); flashT = 0; }
          else if (e.type === 'strike') fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0, 0.15)), size * 0.8);
          else if (e.type === 'stroke') { if (Math.random() < 0.6) fx.bubble(e.pos.clone().add(new THREE.Vector3(-0.35 * size * Math.sign(Math.cos(J.yaw)), -0.05 * size, 0.2)), size * 0.8); }
        }
        if (dbg.pose) Object.assign(J, dbg.pose);
        const f = face.update(dt, { time, J, pointer: w.pointer, events, size, sugars: w.sugars });
        if (dbg.expr) Object.assign(f.expr, dbg.expr);
        mood = f;
        const breath = Math.sin(time * Math.PI * 2 / BREATH);
        if (J.state === 'home' && f.asleep > 0.8) { sleepBubble -= dt; if (sleepBubble <= 0) { sleepBubble = 4 + Math.random() * 3; fx.bubble(mouthPos.clone().add(new THREE.Vector3(0, 0.03 * size, 0.1)), size * 0.6); } }

        /* the lantern's glow */
        flashT += dt;
        const atHome = J.state === 'home' || J.state === 'land';
        let g = atHome ? 0.55 : 0.75;
        g += 0.35 * J.curious + 0.35 * J.aimAmt + 0.15 * J.excite;
        g = Math.min(g, 1.25);
        g = THREE.MathUtils.lerp(g, 0.42, f.drowsy);                        // dims as it gets sleepy
        g = THREE.MathUtils.lerp(g, 0.26 + 0.4 * (0.5 + 0.5 * breath) ** 2, f.asleep); // nightlight, breathing
        g += 1.1 * Math.exp(-flashT * 2.6) * (flashT < 3 ? 1 : 0);          // the gulp flash
        g += 0.25 * Math.exp(-(J.happyAge ?? 9) * 3);
        g *= 1 + 0.035 * Math.sin(time * 7.3) * Math.sin(time * 3.1);       // a candle-soft flicker
        if (dbg.glow != null) g = dbg.glow;
        glow += (g - glow) * (1 - Math.exp(-dt * (g > glow ? 6 : f.asleep > 0.5 ? 3 : 1.2)));

        geode.update(dt, { home: atHome, time, glow: 0.25 + 0.3 * (atHome ? glow : 0.2) + 0.15 * f.asleep * (0.5 + 0.5 * breath), anglerPos: J.pos });

        // pose
        rig.root.position.set(J.pos.x, J.pos.y + J.bob, J.pos.z);
        rig.root.scale.setScalar(size);
        rig.root.rotation.z = J.wiggle + f.roll;
        rig.rig.rotation.set(J.bank, J.yaw + f.yaw + J.sway, J.pitch + f.pitch);
        const sq = J.squash, side = 1 / Math.sqrt(sq);
        rig.rig.scale.set(side, sq, side);
        pose.gulp = J.gulp;
        pose.breath = (0.006 + 0.008 * f.drowsy) * breath;
        pose.finPhase = J.finPhase; pose.finAmp = J.finAmp * (1 - 0.6 * f.asleep); pose.finTuck = J.finTuck;
        pose.finSkew = J.finSkew; pose.tailPhase = J.tailPhase; pose.tailSway = J.tailSway * (1 - 0.6 * f.asleep); pose.time = time;
        pose.glow = glow;
        rig.lureRoot(rootP);
        lampLocal.copy(lantern.update(dt, { time, size, rig: rig.rig, root: rootP, aim: J.hasAim ? J.aim : null, aimAmt: J.aimAmt, glow, wobble: J.squash - 1 }));
        rig.update(pose, f.expr);
        lampWorld.copy(lampLocal); rig.rig.localToWorld(lampWorld);
        dbg.lamp = lampWorld;
      },
      start() {},
      debug: dbg,
    };
  },
};
