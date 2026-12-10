// Caramel pudding octopus: a little octopus whose head is a wobbly custard pudding with a caramel cap,
// living in a teacup of milk tea. Modules: brain.js (behaviour, jet swimming, walking, grabbing),
// dome.js (the pudding's surface and its custard wobble), arms.js (eight procedural arms + suckers),
// face.js (eyes, lids, mouth, blush, moods), teacup.js (home).
import { swimmerSugars, dockNudge } from '../manners.js';
import * as THREE from 'three';
import { createBrain, LABEL } from './brain.js';
import { makeDome } from './dome.js';
import { makeArms, N_ARMS, armRadius } from './arms.js';
import { makeFace, EYE, MOUTH } from './face.js';
import { makeTeacup, RIM } from './teacup.js';

const PIVOT_Y = 0.3; // nod pivot (mid-dome)
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export default {
  id: 'octopus',
  label: 'ปลาหมึกพุดดิ้ง',
  homeWidth: 1.2,

  async create(ctx) {
    const { scene, fx } = ctx;
    const gltf = await ctx.load('media/dome.gltf.json');
    const domeMesh = ctx.meshOf(gltf);
    const zoneNames = domeMesh.userData?.zones ?? gltf.parser?.json?.meshes?.[0]?.extras?.zones ?? [];
    domeMesh.removeFromParent();
    domeMesh.position.set(0, 0, 0); domeMesh.rotation.set(0, 0, 0); domeMesh.scale.set(1, 1, 1);
    domeMesh.updateMatrixWorld(true);

    // face anchors on the rest surface (dome local)
    const rc = new THREE.Raycaster();
    const anchor = (x, y) => {
      rc.set(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1));
      const h = rc.intersectObject(domeMesh)[0];
      return h ? { p: h.point.clone(), n: h.face.normal.clone() } : { p: new THREE.Vector3(x, y, 0.38), n: new THREE.Vector3(0, 0, 1) };
    };
    const anchors = { eyes: [anchor(-EYE.x, EYE.y), anchor(EYE.x, EYE.y)], mouth: anchor(0, MOUTH.y) };

    const dome = makeDome(domeMesh, zoneNames);
    const arms = makeArms();
    const cup = makeTeacup();
    scene.add(cup.group);

    const group = new THREE.Group(); group.rotation.order = 'ZYX';
    const body = new THREE.Group();
    group.add(body);
    body.add(domeMesh, arms.mesh, arms.suckers);
    const face = makeFace(body, dome, anchors);
    scene.add(group);

    const brain = createBrain();
    const O = brain.O;
    const home = new THREE.Vector3();
    let size = 1, time = 0, lastBurst = -9, lastBubble = -9, asleep = 0, drowsy = 0, fresh = true;
    const seatW = () => new THREE.Vector3(home.x, home.y + cup.seatY() * size, 0);

    // scratch
    const inv = new THREE.Matrix4(), qInv = new THREE.Quaternion();
    const prevPos = new THREE.Vector3(), prevVel = new THREE.Vector3(), vel = new THREE.Vector3(), acc = new THREE.Vector3(), accS = new THREE.Vector3();
    const lag = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    const rootW = new THREE.Vector3(), dir = new THREE.Vector3(), rimC = new THREE.Vector3(), mouthL = new THREE.Vector3(), mouthW = new THREE.Vector3();
    const grabTip = new THREE.Vector3();
    let held = null; // the sugar it carries to its mouth (fx.hold)
    let prevYaw = 0, yawVel = 0, yawAcc = 0, reachW = 0, reachArm = 0;
    const guides = Array.from({ length: N_ARMS }, () => ({ w: 0, rate: 6, pts: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], curlUp: new THREE.Vector3() }));
    const guideOut = new Array(N_ARMS).fill(null);
    const perArm = Array.from({ length: N_ARMS }, () => ({ dSpread: 0, dTip: 0, dCurl: 0, dSide: 0, wave: 0 }));
    const toLocal = (v) => v.applyMatrix4(inv);
    const dirLocal = (v) => v.applyQuaternion(qInv).normalize();

    function chooseArm(targetW) { // the arm whose root is nearest to a world point
      let best = 0, bd = Infinity;
      for (let i = 0; i < N_ARMS; i++) {
        body.localToWorld(arms.restRoot(i, tmp));
        const d = tmp.distanceToSquared(targetW);
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    }
    function setGuide(i, w, rate, ptsW, curlUpW, n) {
      const g = guides[i];
      g.w = w; g.rate = rate;
      g.pts.length = n;
      for (let k = 0; k < n; k++) { if (!g.pts[k]) g.pts[k] = new THREE.Vector3(); toLocal(g.pts[k].copy(ptsW[k])); }
      dirLocal(g.curlUp.copy(curlUpW));
      guideOut[i] = g;
    }
    const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

    return {
      pick: { creature: group, home: cup.group },
      setHome(pos, s) {
        const first = home.lengthSq() === 0;
        home.copy(pos); size = s;
        cup.group.position.copy(home); cup.group.scale.setScalar(size);
        if (first || O.state === 'home') brain.placeAt(seatW());
        fresh = true;
      },
      setVisible(v) { group.visible = v; cup.group.visible = v; if (!v && held) { if (!held.eaten) fx.release(held); held = null; O.grab = null; } },
      focus: () => O.pos.clone().add(new THREE.Vector3(0, 0.32 * size, 0)),
      status: () => {
        if (O.state === 'home' && asleep > 0.6) return 'หลับปุ๋ยในถ้วยชา';
        if (O.state === 'home' && drowsy > 0.6) return 'ง่วงงุนในถ้วยชา';
        if (O.state === 'chase' && O.grab?.phase === 'carry') return 'หยิบน้ำตาลเข้าปาก';
        return LABEL[O.state] ?? O.state;
      },
      actions: { go: () => brain.launch(), home: () => brain.goHome(), happy: () => brain.happy(), leave: (d) => brain.leave(d), arrive: (d, e) => brain.arrive(d, e) },
      onClick(part) {
        if (part === 'creature') brain.happy();
        else { cup.bump(1.4); brain.goHome(); }
      },
      onSugar() { if (O.state === 'home' || O.state === 'return' || O.state === 'land') brain.launch(); },

      update(dt, w) {
        time += dt;
        const S = size;
        O.sink = 0.06 * asleep;
        const events = brain.step(dt, {
          size: S, energy: w.energy, auto: w.auto, seat: seatW, floorY: w.floorY,
          hw: w.hw, hh: w.hh, sugars: swimmerSugars(w, 'octopus'), dock: w.dock ?? null, pointer: w.pointer, others: w.others, drowsy,
          grabTip: O.grab?.arm >= 0 ? grabTip : null,
        });
        if (!['home', 'land', 'launch'].includes(O.state)) dockNudge(w, O.pos, O.vel, size, dt, 'octopus'); // out from behind the dock (unless fetching a star there)

        /* events → effects */
        let poke = null;
        for (const e of events) {
          if (e.type === 'jet') {
            const n = 2 + Math.round(2 * Math.min(1.3, e.strength ?? 1));
            for (let i = 0; i < n; i++) fx.bubble(e.pos.clone().addScaledVector(e.dir, -0.25 * S).add(tmp.set((Math.random() - 0.5) * 0.3 * S, (Math.random() - 0.5) * 0.15 * S, 0.25)), S);
          } else if (e.type === 'crouch') cup.bump(0.35);
          else if (e.type === 'cupBump') cup.bump(e.amount);
          else if (e.type === 'splash') cup.splash(e.amount);
          else if (e.type === 'touchdown') poke = [0, 0, -(0.9 + 1.1 * Math.min(1.5, e.speed ?? 0.5)), 0];
          else if (e.type === 'happy') {
            const k = e.spam ? 0.35 : 1, s = Math.random() < 0.5 ? -1 : 1;
            poke = [s * 0.75 * k, (Math.random() - 0.5) * 0.4 * k, -1.3 * k, s * 2.2 * k];
            if (time - lastBurst > 0.35) { fx.burst(O.pos.clone().add(tmp.set(0, 0.35 * S, 0)), S); lastBurst = time; }
            if (O.state === 'home') cup.bump(e.spam ? 0.15 : 0.5);
          } else if (e.type === 'eat') fx.eat(e.sugar);
          else if (e.type === 'step' && Math.random() < 0.25) fx.bubble(e.pos.clone().add(tmp.set(0, 0.03 * S, 0.3)), S * 0.7);
        }
        if (poke) dome.poke(...poke);
        if (O.state === 'home' && asleep > 0.7 && time - lastBubble > 3.2) { // sleepy bubbles from the mouth
          lastBubble = time + Math.random() * 2;
          fx.bubble(body.localToWorld(mouthL.clone()).add(tmp.set(0.05 * S, 0.05 * S, 0.1)), S * 0.8);
        }

        /* face, then the pose */
        const fo = face.update(dt, { time, O, pointer: w.pointer, events, size: S, sugars: w.sugars });
        asleep = fo.asleep; drowsy = fo.drowsy;
        group.position.copy(O.pos);
        const yaw = O.yaw + fo.yaw;
        group.rotation.set(0, yaw, O.tilt + fo.tilt);
        group.scale.setScalar(S);
        body.rotation.x = fo.pitch;
        body.position.set(0, PIVOT_Y * (1 - Math.cos(fo.pitch)), -PIVOT_Y * Math.sin(fo.pitch));
        group.updateMatrixWorld(true);
        inv.copy(body.matrixWorld).invert();
        body.getWorldQuaternion(qInv).invert();

        /* the custard wobble: inertia from the body's own motion */
        const ddt = Math.max(dt, 1e-4);
        vel.copy(O.pos).sub(prevPos).divideScalar(ddt);
        if (fresh) { vel.set(0, 0, 0); prevVel.set(0, 0, 0); fresh = false; }
        acc.copy(vel).sub(prevVel).divideScalar(ddt);
        accS.lerp(acc, 1 - Math.exp(-dt * 30));
        prevPos.copy(O.pos); prevVel.copy(vel);
        const accL = tmp2.copy(accS).applyQuaternion(qInv).divideScalar(S);
        yawAcc = ((yaw - prevYaw) / ddt - yawVel) / ddt; yawVel = (yaw - prevYaw) / ddt; prevYaw = yaw;
        const breath = asleep * Math.sin(time * Math.PI * 2 / 4.8) + drowsy * 0.4 * Math.sin(time * Math.PI * 2 / 4.2);
        dome.update(dt, { acc: accL, squeeze: O.squeeze, vertRest: -0.03 * asleep, breath, yawAcc });
        face.place();
        mouthL.copy(face.mouthLocal);

        /* arms */
        lag.copy(vel).applyQuaternion(qInv).divideScalar(S);
        guideOut.fill(null);
        for (const pa of perArm) { pa.dSpread = 0; pa.dTip = 0; pa.dCurl = 0; pa.dSide = 0; pa.wave = 0; }
        const armR = armRadius(0.45);
        // draped over the teacup rim (home, landing, launch crouch)
        if (O.drape > 0.01) {
          cup.cup.localToWorld(rimC.set(0, RIM.y, 0));
          const droop = asleep;
          for (let i = 0; i < N_ARMS; i++) {
            body.localToWorld(dome.deformPoint(arms.restRoot(i, tmp), rootW));
            dir.copy(rootW).sub(rimC); dir.y = 0; dir.normalize();
            P[0].copy(rootW).addScaledVector(dir, 0.1 * S).addScaledVector(up, (0.07 - 0.02 * droop) * S);
            P[1].copy(rimC).addScaledVector(dir, (RIM.r - 0.01) * S).addScaledVector(up, (armR * 0.95) * S);
            P[2].copy(rimC).addScaledVector(dir, (RIM.r + armR * 1.45 + 0.01) * S).addScaledVector(up, -0.07 * S);
            P[3].copy(rimC).addScaledVector(dir, (RIM.r + armR * 1.5 + 0.035 - 0.01 * droop) * S).addScaledVector(up, (-0.13 - 0.08 * droop) * S); // short of the arm length: the tip curls out below
            tmp.copy(dir).addScaledVector(up, 0.4 - 0.6 * droop);
            let wgt = O.drape;
            if (O.fidget && O.fidget.arm === i) {
              const f = O.fidget, e = smooth(0, 0.4, f.t) * (1 - smooth(f.dur - 0.5, f.dur, f.t));
              wgt *= 1 - 0.85 * e;
              const pa = perArm[i]; pa.dSpread = 0.7 * e; pa.dTip = 1.1 * e; pa.dCurl = 0.6 * e; pa.wave = 0.45 * e;
            }
            setGuide(i, wgt, 6, P, tmp, 4);
          }
        }
        // walking: feet planted on the taskbar
        if (O.crawl.w > 0.01) {
          for (let i = 0; i < N_ARMS; i++) {
            const foot = O.crawl.feet[i];
            if (foot.x > 1e3) continue;
            body.localToWorld(dome.deformPoint(arms.restRoot(i, tmp), rootW));
            dir.copy(rootW).sub(tmp2.copy(O.pos)); dir.y = 0; dir.normalize();
            P[0].copy(rootW).addScaledVector(dir, 0.13 * S).addScaledVector(up, 0.02 * S);
            P[1].copy(foot).addScaledVector(dir, -0.04 * S).addScaledVector(up, 0.09 * S);
            P[2].copy(foot);
            setGuide(i, O.crawl.w, 12, P, tmp.copy(dir).addScaledVector(up, 1), 3);
          }
        }
        // waving hello on a click
        if (O.waveT < 1.6) {
          const i = O.waveArm, A = arms.arms[i];
          const e = smooth(0, 0.18, O.waveT) * (1 - smooth(1.2, 1.6, O.waveT));
          const wig = Math.sin(O.waveT * 15) * 0.07;
          arms.restRoot(i, P[0]);
          P[0].addScaledVector(A.R, 0.13).addScaledVector(up, 0.06);
          P[1].copy(P[0]).addScaledVector(A.R, 0.1).addScaledVector(up, 0.16).addScaledVector(A.T, wig * 0.4);
          P[2].copy(P[1]).addScaledVector(A.R, 0.02).addScaledVector(up, 0.2).addScaledVector(A.T, wig);
          const g = guides[i];
          g.w = Math.max(e, guideOut[i] ? 0 : 0); g.rate = 14; g.pts.length = 3;
          for (let k = 0; k < 3; k++) (g.pts[k] ??= new THREE.Vector3()).copy(P[k]);
          g.curlUp.copy(A.T).multiplyScalar(-1).addScaledVector(up, 0.3).normalize();
          guideOut[i] = g;
        }
        // curious: an arm reaches toward the cursor (at home, or hanging in the water)
        const canReach = w.pointer?.active && (O.state === 'home' || (O.state === 'swim' && O.curious > 0.3)) && asleep < 0.3;
        let reachT = 0;
        if (canReach) {
          const pd = tmp.copy(w.pointer.pos).sub(O.pos).length();
          reachT = fo.curious * (1 - smooth(1.2 * S, 1.9 * S, pd));
        }
        reachW += (reachT - reachW) * (1 - Math.exp(-dt * (reachT > reachW ? 2.2 : 3)));
        if (reachW < 0.02) reachArm = w.pointer?.active ? (w.pointer.pos.x > O.pos.x ? 1 : N_ARMS - 2) : reachArm;
        if (reachW > 0.01 && !(O.waveT < 1.6 && O.waveArm === reachArm)) {
          const i = reachArm;
          body.localToWorld(dome.deformPoint(arms.restRoot(i, tmp), rootW));
          const t = tmp.copy(w.pointer.pos); t.z = 0.25 * S;
          const maxD = arms.arms[i].len * 0.9 * S, d = t.distanceTo(rootW);
          if (d > maxD) t.sub(rootW).multiplyScalar(maxD / d).add(rootW);
          t.y += 0.03 * S * Math.sin(time * 3.1);
          P[0].copy(rootW).lerp(t, 0.35).addScaledVector(up, 0.08 * S);
          P[1].copy(t);
          setGuide(i, reachW, 5, P, tmp2.set(0, 1, 0.3), 2);
        }
        // the grab: reach for the sugar, carry it to the mouth
        const G = O.grab;
        if (G) {
          if (G.arm < 0) G.arm = chooseArm(G.sugar.pos);
          const i = G.arm;
          body.localToWorld(dome.deformPoint(arms.restRoot(i, tmp), rootW));
          body.localToWorld(mouthW.copy(mouthL));
          const t = tmp.copy(G.phase === 'reach' ? G.sugar.pos : mouthW);
          if (G.phase === 'carry') {
            const k = smooth(0, 0.45, G.t);
            t.copy(grabTip).lerp(mouthW, k * 0.35 + 0.65 * k * k);
          }
          const maxD = arms.arms[i].len * 0.95 * S, d = t.distanceTo(rootW);
          if (d > maxD) t.sub(rootW).multiplyScalar(maxD / d).add(rootW);
          P[0].copy(rootW).lerp(t, 0.45).addScaledVector(up, 0.06 * S); P[0].z += 0.12 * S;
          P[1].copy(t);
          setGuide(i, 1, G.phase === 'reach' ? 7 : 10, P, tmp2.set(0, 1, 0), 2);
        }

        arms.update(dt, { time, dt, pose: O.pose, perArm, guide: guideOut, lag, rootOf: (p, out) => dome.deformPoint(p, out) });
        if (G && G.arm >= 0) {
          body.localToWorld(arms.tip(G.arm, grabTip));
          if (G.phase === 'carry' && !G.sugar.eaten) {
            // picked up (fx.hold): it rides in the arm tip to the mouth; the others leave it alone
            if (held !== G.sugar) { if (held) fx.release(held); held = fx.hold(G.sugar, 'octopus') ? G.sugar : null; }
            if (held) held.pos.copy(grabTip);
            else O.grab = null; // someone else has it
          }
        }
        if (held && (held.eaten || O.grab?.sugar !== held)) { if (!held.eaten) fx.release(held); held = null; }

        cup.update(dt, { octoPos: O.pos, home: O.drape });
      },
      debug: { O, brain, dome, arms, face, cup },
    };
  },
};
