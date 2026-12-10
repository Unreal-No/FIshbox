// lantern.js: the angler's lure: a bendy candy stalk growing from its brow with a glowing lollipop
// bulb dangling at the tip.
// - The bulb is simulated in world space: a soft, under-damped spring pulls it toward where the
//   stalk wants to hold it (in the body's frame), so it lags, swings and bobs after every move and
//   turn. Its distance to the root is kept within the stalk's reach.
// - The stalk is a tapered tube rebuilt every frame along a cubic curve from the root (leaving the
//   brow upward) to the bulb's cap (arriving from above, so the bulb hangs).
// - Glow: the bulb's own emission, plus two camera-facing halos: a normal-blended peach halo that
//   reads on the light desktop, and an additive one that blooms on dark water.
//
// makeLantern(rig) → { group, worldPos, localPos, update(dt, { time, size, root, rootN, aim, aimAmt, glow, flash }) }
//   rig    the body's rig group (the lantern lives in its frame)
//   root   stalk root in the rig frame (rig.lureRoot)
//   aim    a world point to dangle the lantern toward (sugar, the cursor), aimAmt 0..1
//   glow   0..~1.6 brightness
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const L = 0.46;            // stalk length (model units)
const RB = 0.072;          // bulb radius
const REST = new THREE.Vector3(0.2, 0.24, 0.17); // the bulb's cap relative to the root, in the rig frame
const NS = 22, NR = 7;     // stalk segments along / around

function haloTexture(stops) {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (const [x, col] of stops) gr.addColorStop(x, col);
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// a round lollipop bulb with a soft candy swirl painted into vertex colours (cream-yellow core,
// peach and pink stripes winding around it); +Y is the cap where the stalk attaches
function bulbGeometry() {
  const g = new THREE.SphereGeometry(1, 28, 20);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const a = new THREE.Color('#ffd25a'), b = new THREE.Color('#ff8f5a'), pink = new THREE.Color('#ff4f94'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ang = Math.atan2(z, x);
    const s = Math.sin(ang * 2 + y * 5.0);           // a two-arm spiral
    const st = smooth(0.25, 0.7, s), st2 = smooth(0.25, 0.7, -s);
    c.copy(a).lerp(b, st * 0.9).lerp(pink, st2 * 0.8);
    c.lerp(a, smooth(0.6, 1, Math.abs(y)) * 0.6); // the poles fade back to cream
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.scale(1, 0.94, 1);
  return g;
}

export function makeLantern() {
  const group = new THREE.Group(); group.name = 'angler-lantern';
  const U = { uGlow: { value: 0.6 } };

  /* stalk: a tapered tube whose vertices are rewritten every frame; the little pink knot where it
     ties onto the candy rides in the same mesh (KNOT: a small sphere after the tube's vertices) */
  const knotG = new THREE.SphereGeometry(1, 12, 8), NT = (NS + 1) * (NR + 1), NK = knotG.attributes.position.count;
  const pos = new Float32Array((NT + NK) * 3), nor = new Float32Array(pos.length), col = new Float32Array(pos.length), uv = new Float32Array((NT + NK) * 2), idx = [];
  const c0 = new THREE.Color('#6a5bc8'), c1 = new THREE.Color('#b9a6f0'), c2 = new THREE.Color('#ffc6d9'), cc = new THREE.Color();
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= NR; j++) {
    const k = i * (NR + 1) + j, t = i / NS;
    cc.copy(c0).lerp(c1, smooth(0.0, 0.7, t)).lerp(c2, smooth(0.75, 1, t));
    cc.toArray(col, k * 3);
    uv[k * 2] = t; uv[k * 2 + 1] = j / NR;
    if (i < NS && j < NR) { const k2 = k + NR + 1; idx.push(k, k2, k + 1, k + 1, k2, k2 + 1); }
  }
  { // the knot: pink, a touch brighter (it used to glow a little on its own); its uv.x = 0 keeps the
    // stalk's tip glow off it
    const kc = new THREE.Color('#ff9fc2').multiplyScalar(1.12), kn = knotG.attributes.normal;
    for (let i = 0; i < NK; i++) { kc.toArray(col, (NT + i) * 3); nor.set([kn.getX(i), kn.getY(i), kn.getZ(i)], (NT + i) * 3); }
    for (let i = 0; i < knotG.index.count; i++) idx.push(NT + knotG.index.getX(i));
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  sg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  sg.setIndex(idx);
  const stalkMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3, sheen: 0.4, sheenColor: new THREE.Color('#efe4ff') });
  stalkMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = U.uGlow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = uv.x;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vT; uniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.1 + uGlow * 0.9 * pow(vT, 6.0)) + vec3(1.0, 0.78, 0.55) * uGlow * 0.35 * pow(vT, 10.0);');
  };
  const stalk = new THREE.Mesh(sg, stalkMat);
  stalk.frustumCulled = false;
  group.add(stalk);

  /* bulb: a glossy candy that glows from inside */
  const bulbMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.35 });
  bulbMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = U.uGlow;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        // brightest through the middle (light passing through the candy), a warm rim at the edge
        totalEmissiveRadiance += diffuseColor.rgb * uGlow * (0.45 + 0.6 * facing) + vec3(1.0, 0.75, 0.35) * uGlow * 0.25 * pow(facing, 3.0);
        totalEmissiveRadiance += vec3(1.0, 0.55, 0.5) * uGlow * 0.2 * pow(1.0 - facing, 2.0);`);
  };
  bulbMat.customProgramCacheKey = () => 'angler-bulb';
  const bulb = new THREE.Mesh(bulbGeometry(), bulbMat);
  bulb.rotation.order = 'YXZ';
  group.add(bulb);

  /* halos */
  const softTex = haloTexture([[0, 'rgba(255,214,150,0.95)'], [0.18, 'rgba(255,196,150,0.62)'], [0.45, 'rgba(255,170,170,0.22)'], [0.75, 'rgba(255,170,190,0.06)'], [1, 'rgba(255,170,190,0)']]);
  const addTex = haloTexture([[0, 'rgba(255,240,200,1)'], [0.12, 'rgba(255,214,150,0.8)'], [0.35, 'rgba(255,170,130,0.3)'], [0.7, 'rgba(255,140,150,0.07)'], [1, 'rgba(255,140,150,0)']]);
  const haloSoft = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, toneMapped: false }));
  const haloAdd = new THREE.Sprite(new THREE.SpriteMaterial({ map: addTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  haloSoft.renderOrder = 5; haloAdd.renderOrder = 6;
  group.add(haloSoft, haloAdd);
  for (const o of [stalk, bulb, haloSoft, haloAdd]) o.raycast = () => {};

  /* simulation state (world space) */
  const tip = new THREE.Vector3(), tipV = new THREE.Vector3();
  let init = false;
  const rootW = new THREE.Vector3(), goal = new THREE.Vector3(), tmp = new THREE.Vector3(), aimDir = new THREE.Vector3();
  const P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), P2 = new THREE.Vector3(), P3 = new THREE.Vector3();
  const pt = new THREE.Vector3(), tan = new THREE.Vector3(), nx = new THREE.Vector3(), ny = new THREE.Vector3(), refUp = new THREE.Vector3(), prevN = new THREE.Vector3();
  const hang = new THREE.Vector3(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  const localPos = new THREE.Vector3(), worldPos = new THREE.Vector3();
  const rootDir = new THREE.Vector3(0.35, 1, 0).normalize();
  let swingV = 0, swing = 0;

  const bez = (t, out) => {
    const u = 1 - t;
    return out.set(0, 0, 0).addScaledVector(P0, u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(P3, t * t * t);
  };
  const bezD = (t, out) => {
    const u = 1 - t;
    return out.set(0, 0, 0).addScaledVector(P0, -3 * u * u).addScaledVector(P1, 3 * u * u - 6 * u * t).addScaledVector(P2, 6 * u * t - 3 * t * t).addScaledVector(P3, 3 * t * t);
  };

  function update(dt, { time, size, rig, root, aim, aimAmt = 0, glow = 0.6, wobble = 0 }) {
    dt = Math.min(dt, 0.05);
    U.uGlow.value = glow;
    rig.updateWorldMatrix(true, false);
    // where the stalk would hold the bulb: in front of and above the brow, bobbing gently
    goal.copy(root).add(REST);
    goal.x += 0.012 * Math.sin(time * 1.3); goal.y += 0.018 * Math.sin(time * 1.7 + 0.6) + 0.01 * wobble;
    goal.z += 0.012 * Math.sin(time * 0.9 + 1.1);
    rootW.copy(root); rig.localToWorld(rootW);
    rig.localToWorld(goal);
    // dangling toward something: the bulb reaches out along the stalk toward the target
    if (aim && aimAmt > 0.001) {
      aimDir.copy(aim).sub(rootW); aimDir.z = 0;
      if (aimDir.lengthSq() > 1e-6) {
        aimDir.normalize();
        aimDir.y = Math.max(aimDir.y, -0.15); aimDir.normalize();
        tmp.copy(rootW).addScaledVector(aimDir, L * 0.92 * size); tmp.y += 0.05 * size;
        tmp.z = goal.z;
        goal.lerp(tmp, clamp(aimAmt, 0, 1) * 0.75);
      }
    }
    if (!init) { tip.copy(goal); tipV.set(0, 0, 0); init = true; }
    // an under-damped spring: the bulb lags behind and swings after every move
    const n = Math.ceil(dt / 0.008), h = dt / n, w = 8.5, z = 0.28;
    for (let i = 0; i < n; i++) {
      tipV.x += (w * w * (goal.x - tip.x) - 2 * z * w * tipV.x) * h;
      tipV.y += (w * w * (goal.y - tip.y) - 2 * z * w * tipV.y) * h;
      tipV.z += (w * w * (goal.z - tip.z) - 2 * z * w * tipV.z) * h;
      tip.addScaledVector(tipV, h);
      // the stalk can bend but not stretch: keep the bulb within reach of the root
      tmp.copy(tip).sub(rootW); const d = tmp.length(), lo = 0.42 * L * size, hi = 1.02 * L * size;
      if (d > hi) { tip.copy(rootW).addScaledVector(tmp, hi / d); const vr = tipV.dot(tmp) / d; if (vr > 0) tipV.addScaledVector(tmp, -vr / d); }
      else if (d < lo && d > 1e-5) tip.copy(rootW).addScaledVector(tmp, lo / d);
    }
    worldPos.copy(tip);
    localPos.copy(tip); rig.worldToLocal(localPos);

    // the bulb swings like a pendulum under its knot (driven by the cap's sideways acceleration)
    tmp.copy(tipV); rig.getWorldQuaternion(q).invert(); tmp.applyQuaternion(q);
    swingV += ((clamp(-tmp.x * 0.3 / size, -0.6, 0.6) - swing) * 40 - swingV * 3.2) * dt; swing += swingV * dt;
    swing = clamp(swing, -0.7, 0.7);

    /* stalk curve in the rig frame: up out of the brow, over, and down into the bulb's cap */
    P0.copy(root);
    P3.copy(localPos);
    const span = P3.distanceTo(P0);
    P1.copy(root).addScaledVector(rootDir, 0.48 * Math.max(span, 0.12));
    P2.copy(P3); P2.y += 0.42 * Math.max(span, 0.12); P2.x -= 0.08 * span;
    refUp.set(0, 0, 1);
    for (let i = 0; i <= NS; i++) {
      const t = i / NS;
      bez(t, pt); bezD(t, tan).normalize();
      // a frame around the tangent, transported along the curve so the tube never twists
      if (i === 0) { nx.crossVectors(tan, refUp); if (nx.lengthSq() < 1e-6) nx.set(1, 0, 0); nx.normalize(); }
      else { nx.copy(prevN).addScaledVector(tan, -prevN.dot(tan)).normalize(); }
      prevN.copy(nx);
      ny.crossVectors(tan, nx);
      const r = (0.024 - 0.012 * t) * (1 + 0.5 * smooth(0.06, 0, t)) ;
      for (let j = 0; j <= NR; j++) {
        const a = j / NR * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const k = (i * (NR + 1) + j) * 3;
        const ox = nx.x * ca + ny.x * sa, oy = nx.y * ca + ny.y * sa, oz = nx.z * ca + ny.z * sa;
        pos[k] = pt.x + ox * r; pos[k + 1] = pt.y + oy * r; pos[k + 2] = pt.z + oz * r;
        nor[k] = ox; nor[k + 1] = oy; nor[k + 2] = oz;
      }
    }
    // the knot, where the stalk ties onto the candy (placed below, once the hang is known)

    // the bulb hangs from the stalk's end: its cap points back up along the last tangent, plus the swing
    bezD(1, hang).normalize().negate();
    hang.x += swing * 0.6; hang.normalize();
    q.setFromUnitVectors(Y, hang);
    bulb.quaternion.copy(q);
    const pulse = 1 + 0.04 * Math.sin(time * 2.3) * clamp(glow, 0, 1);
    bulb.scale.setScalar(RB * pulse);
    bulb.position.copy(P3).addScaledVector(hang, -RB * 0.9);
    tmp.copy(P3).addScaledVector(hang, -0.004);
    { const kp = knotG.attributes.position; for (let i = 0, o = NT * 3; i < NK; i++, o += 3) { pos[o] = tmp.x + kp.getX(i) * 0.017; pos[o + 1] = tmp.y + kp.getY(i) * 0.017; pos[o + 2] = tmp.z + kp.getZ(i) * 0.017; } }
    sg.attributes.position.needsUpdate = true; sg.attributes.normal.needsUpdate = true;
    const g = clamp(glow, 0, 2);
    haloSoft.position.copy(bulb.position); haloAdd.position.copy(bulb.position);
    haloSoft.scale.setScalar(0.42 + 0.28 * g);
    haloSoft.material.opacity = clamp(0.1 + 0.42 * g, 0, 0.85);
    haloAdd.scale.setScalar(0.5 + 0.5 * g);
    haloAdd.material.opacity = clamp(0.75 * g, 0, 1);
    haloSoft.visible = haloSoft.material.opacity > 0.01; haloAdd.visible = haloAdd.material.opacity > 0.01;
    localPos.copy(bulb.position);
    return localPos;
  }

  return { group, update, worldPos, localPos, reset: () => { init = false; } };
}
