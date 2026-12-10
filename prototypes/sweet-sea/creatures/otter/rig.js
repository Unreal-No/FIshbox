// rig.js: the dorayaki sea otter's look. Two Forge sculpts in a glossy fondant finish (vertex
// colours: caramel back and hood, vanilla-cream tummy and face): the torso, and the head on its own
// pivot so it can stay upright and look at you while the body rolls. Around them, procedural parts:
// glossy eyes with rolling lids and catch-lights, blush, a cocoa nose and an "ω" mouth (or a little
// "o" while it nibbles), chubby arms and legs with dark-caramel paws and webbed hind feet, a short
// flat tail, the dorayaki it holds, and the kelp-candy ribbon it wraps itself in to sleep.
//
// Frames (model units, size 1): nose +X, back +Y, left flank +Z, torso centre near the origin.
//   root  position, global size, squash (index.js); the dorayaki lives here (world-oriented)
//   rig   roll / pitch / yaw (order 'YZX': roll about the long axis first)
//   head  its centre; orientation set every frame (follows the body belly-down, upright on its back)
//
// makeRig(bodyMesh, headMesh, doraGeo, doraMat) → { root, rig, head, pick, update(J, expr, look, t),
//   mouthW, headW, holdW, doraW } (the last four are world points, refreshed by update)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const PIVOT = new THREE.Vector3(0.2, 0.03, 0);   // neck pivot in the body frame
const HEAD_OFF = new THREE.Vector3(0.19, 0.04, 0); // head centre from the pivot (curl rotates it)
const CARAMEL = '#9e5d2c', PAW = '#8a5233', NOSE = '#3e211b';

/* ---------- materials ---------- */
// glossy fondant: smooth, a soft clear coat, a warm lift so it never goes muddy, a creamy rim
function glossMaterial(opts = {}, key = 'otter-gloss') {
  const m = new THREE.MeshPhysicalMaterial({
    roughness: 0.42, metalness: 0, clearcoat: 0.75, clearcoatRoughness: 0.2, sheen: 0.2,
    sheenColor: new THREE.Color('#fff2e2'), sheenRoughness: 0.45, envMapIntensity: 0.55, ...opts,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.06;')
      .replace('#include <opaque_fragment>', `
        float rimK = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight = mix(outgoingLight, vec3(1.0, 0.97, 0.92), 0.16 * pow(rimK, 2.6));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

function blushTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 10; i++) { const x = i / 10; gr.addColorStop(x, `rgba(255,128,140,${(0.9 * Math.exp(-x * x * 2.6) * (1 - x * x)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// glossy dark eye, forward +Z: deep pupil, a cocoa-plum iris, a warm glow low in the lens
function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 28, 18);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#120c10'), iris = new THREE.Color('#3b2330'), low = new THREE.Color('#87556a'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.42, 0.75, ang));
    c.lerp(low, smooth(0.1, 0.7, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.75);
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const painted = (g, hex) => {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};

/* ---------- kelp-candy ribbon: a ruffled mint strip spiralling round the tummy, loose end free ---------- */
function kelpGeometry() {
  const N = 150, pos = [], uv = [], idx = [];
  const P = new THREE.Vector3(), Pn = new THREE.Vector3(), T = new THREE.Vector3(), n = new THREE.Vector3(), B = new THREE.Vector3();
  const at = (t, out, nOut) => {
    const th = 0.9 + t * 2.6 * Math.PI;
    const x = 0.14 - 0.48 * t;
    const e = Math.sqrt(Math.max(0.12, 1 - ((x + 0.05) / 0.42) ** 2));
    const loose = smooth(0.84, 1, t);
    const ry = 0.27 * e + 0.05 + 0.14 * loose, rz = 0.285 * e + 0.045 + 0.14 * loose;
    out.set(x - 0.08 * loose, ry * Math.cos(th), rz * Math.sin(th));
    if (nOut) nOut.set(0, Math.cos(th), Math.sin(th));
    return out;
  };
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    at(t, P, n); at(Math.min(1, t + 1e-3), Pn); T.copy(Pn).sub(P).normalize();
    B.crossVectors(T, n).normalize();
    const w = 0.05 * (1 + 0.1 * Math.sin(t * 70)) * (1 - 0.35 * smooth(0.9, 1, t));
    for (let k = 0; k <= 2; k++) {
      const s = k - 1; // −1 .. 1 across
      const ruffle = 0.014 * Math.sin(t * 110 + s * 1.3) * Math.abs(s);
      pos.push(P.x + B.x * w * s + n.x * ruffle, P.y + B.y * w * s + n.y * ruffle, P.z + B.z * w * s + n.z * ruffle);
      uv.push(t, k / 2);
    }
    if (i < N) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 3; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function kelpMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#74d29c', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vKU;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vKU = uv;
        float lz = smoothstep(0.82, 1.0, uv.x);
        transformed += normal * lz * 0.03 * sin(uTime * 2.2 - uv.x * 30.0);
        transformed.x += lz * 0.02 * sin(uTime * 1.7 - uv.x * 20.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWrap;\nvarying vec2 vKU;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vKU.x > uWrap) discard;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // ribbon candy: a pale glossy stripe down the middle, deeper sea-green edges
        float mid = 1.0 - smoothstep(0.08, 0.3, abs(vKU.y - 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.82, 0.92, 0.86), vec3(0.86, 0.98, 0.9), mid * 0.75);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.14;');
  };
  m.customProgramCacheKey = () => 'otter-kelp';
  return m;
}

/* ---------- surface anchors ---------- */
function surfaceToward(geo, dir) {
  const P = geo.attributes.position, N = geo.attributes.normal;
  let best = -2, bi = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const d = v.dot(dir) / Math.max(v.length(), 1e-6);
    if (d > best) { best = d; bi = i; }
  }
  return { p: new THREE.Vector3().fromBufferAttribute(P, bi), n: new THREE.Vector3().fromBufferAttribute(N, bi), c: geo.attributes.color ? new THREE.Color().fromBufferAttribute(geo.attributes.color, bi) : null };
}
const dirAt = (az, el) => new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));

export function makeRig(bodyMesh, headMesh, doraGeo, doraMat) {
  const root = new THREE.Group(); root.name = 'otter';
  const rig = new THREE.Group(); rig.rotation.order = 'YZX';
  root.add(rig);
  for (const m of [bodyMesh, headMesh]) {
    if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
    m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.setScalar(1);
    m.material = glossMaterial({ vertexColors: true }, 'otter-skin');
    m.raycast = () => {};
  }
  rig.add(bodyMesh);
  const head = new THREE.Group();
  head.add(headMesh);
  rig.add(head);
  const hgeo = headMesh.geometry;

  const up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), q = new THREE.Quaternion();
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

  /* ----- eyes, glints, lids ----- */
  const EYE_R = 0.056;
  const eyes = [1, -1].map((side) => { const a = surfaceToward(hgeo, dirAt(side * 0.5, 0.1)); return { side, p: a.p, n: a.n, skin: a.c }; });
  const eyeMesh = new THREE.InstancedMesh(eyeGeometry(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 }), 2);
  eyeMesh.frustumCulled = false; eyeMesh.renderOrder = 1;
  head.add(eyeMesh);
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 4);
  hl.frustumCulled = false; hl.renderOrder = 2;
  head.add(hl);
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidU = { uHappyLid: { value: 0 } };
  const lidMat = new THREE.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y; vUpper = gl_InstanceID < 2 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;\nuniform float uHappyLid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a crisp cocoa lash line along the rim (closed: U, happy: ^) and a soft crease above it
        float lash = (1.0 - smoothstep(0.08, 0.16, vLidV)) * (1.0 - uHappyLid * vUpper);
        float crease = exp(-pow((vLidV - 0.2) / 0.08, 2.0));
        diffuseColor.rgb *= 0.93 - 0.07 * crease;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.09, 0.07), lash);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  for (let i = 0; i < 4; i++) lids.setColorAt(i, (eyes[i % 2].skin ?? new THREE.Color('#fcefd8')).clone().multiplyScalar(i < 2 ? 0.8 : 0.83));
  head.add(lids);

  /* ----- blush ----- */
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const blush = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), blushMat, 2);
  blush.frustumCulled = false; blush.renderOrder = 3;
  head.add(blush);

  /* ----- mouth: "ω" and a little "o" ----- */
  const mouthA = surfaceToward(hgeo, dirAt(0, -0.44));
  const noseA = surfaceToward(hgeo, dirAt(0, -0.1));
  const mouth = new THREE.Group(); head.add(mouth);
  // the nose: a little button, wider than tall (local X across the face, Y out of it, Z up)
  const noseQ = (() => {
    const n = noseA.n.clone().normalize(), X = new THREE.Vector3(0, 0, 1).addScaledVector(n, -n.z).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, n, new THREE.Vector3().crossVectors(X, n)));
  })();
  const lipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  lipMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.2;'); };
  // ω in the mouth frame (x out of the face, y up, z across): a cusp under the nose, two soft loops
  const wPts = []; for (let i = 0; i <= 16; i++) { const z = -1 + i / 8; wPts.push(new THREE.Vector3(0, -0.55 * Math.pow(Math.abs(Math.sin(Math.PI * z)), 0.85) + 0.12 * z * z, z)); }
  const wCurve = new THREE.CatmullRomCurve3(wPts);
  const caps = [0, 1].map((t) => { const p = wCurve.getPoint(t); return painted(new THREE.SphereGeometry(0.13, 8, 6).translate(p.x, p.y, p.z), '#4a2420'); });
  const smile = new THREE.Mesh(mergeGeometries([painted(new THREE.TubeGeometry(wCurve, 28, 0.13, 6, false), '#4a2420'), ...caps]), lipMat);
  const oMouth = new THREE.Mesh(mergeGeometries([
    painted(new THREE.TorusGeometry(0.42, 0.14, 8, 18).rotateY(Math.PI / 2), '#8a4844'),
    painted(new THREE.CircleGeometry(0.44, 16).rotateY(Math.PI / 2).translate(-0.05, 0, 0), '#4a1d26'),
    painted(new THREE.CircleGeometry(0.26, 12).scale(1, 0.55, 1).rotateY(Math.PI / 2).translate(-0.03, -0.17, 0), '#e07c86'),
  ]), lipMat);
  mouth.add(smile, oMouth);
  mouth.position.copy(mouthA.p).addScaledVector(mouthA.n, -0.003);
  mouth.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), mouthA.n);
  mouth.scale.setScalar(0.034);

  /* ----- limbs (arms, legs, tail) and paws (hands, feet, nose): two instanced meshes ----- */
  const ball = new THREE.SphereGeometry(1, 16, 12);
  const limbs = new THREE.InstancedMesh(ball, glossMaterial({}, 'otter-limb'), 5);
  limbs.frustumCulled = false;
  [CARAMEL, CARAMEL, CARAMEL, CARAMEL, '#93552a'].forEach((h, i) => limbs.setColorAt(i, new THREE.Color(h)));
  const paws = new THREE.InstancedMesh(ball, glossMaterial({ roughness: 0.35, clearcoatRoughness: 0.12 }, 'otter-paw'), 5);
  paws.frustumCulled = false;
  [PAW, PAW, PAW, PAW, NOSE].forEach((h, i) => paws.setColorAt(i, new THREE.Color(h)));
  rig.add(limbs, paws);
  for (const o of [eyeMesh, hl, lids, blush, smile, oMouth, limbs, paws]) o.raycast = () => {};

  /* ----- the dorayaki it holds (root frame: world-oriented) ----- */
  const dora = new THREE.Mesh(doraGeo, doraMat);
  dora.raycast = () => {};
  root.add(dora);
  const doraS = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), s: 0.15, init: false };

  /* ----- kelp-candy ribbon ----- */
  const KU = { uWrap: { value: 0 }, uTime: { value: 0 } };
  const kelp = new THREE.Mesh(kelpGeometry(), kelpMaterial(KU));
  kelp.raycast = () => {}; kelp.visible = false;
  rig.add(kelp);

  /* ----- pick ----- */
  const pick = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  pick.position.set(0.08, 0, 0); pick.scale.set(0.62, 0.34, 0.34);
  rig.add(pick);

  /* ---------- per-frame ---------- */
  const L1 = new THREE.Vector3(-3, 6, 8).normalize(), L2 = new THREE.Vector3(0.9, -0.6, 1).normalize(), V = new THREE.Vector3(0, 0, 1);
  const fy = new THREE.Vector3(), fxv = new THREE.Vector3(), fb = new THREE.Matrix4();
  function frameFromNormal(n, out) {
    fy.copy(up).addScaledVector(n, -n.dot(up)); if (fy.lengthSq() < 1e-6) fy.set(1, 0, 0); fy.normalize();
    fxv.crossVectors(fy, n);
    fb.makeBasis(fxv, fy, n);
    return out.setFromRotationMatrix(fb);
  }
  const basisQ = (X, Y, out) => { // X exact, Y orthogonalised
    v3.copy(Y).addScaledVector(X, -X.dot(Y)).normalize();
    v2.crossVectors(X, v3);
    return out.setFromRotationMatrix(fb.makeBasis(X, v3, v2));
  };
  const gd = new THREE.Vector3(), gp = new THREE.Vector3(), gq = new THREE.Quaternion(), hFill = new THREE.Vector3(), invQ = new THREE.Quaternion();
  const rigQ = new THREE.Quaternion(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qH = new THREE.Quaternion(), qCurl = new THREE.Quaternion();
  const bodyUp = new THREE.Vector3(), bodyFwd = new THREE.Vector3(), f = new THREE.Vector3(), lookL = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1), xAxis = new THREE.Vector3(1, 0, 0), yAxis = new THREE.Vector3(0, 1, 0);
  const look = { yaw: 0, pitch: 0 };
  const pawP = [new THREE.Vector3(0.24, -0.2, 0.1), new THREE.Vector3(0.24, -0.2, -0.1)];
  const footP = [new THREE.Vector3(-0.46, -0.1, 0.12), new THREE.Vector3(-0.46, -0.1, -0.12)];
  const footL = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-1, 0, 0)], footN = [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0)];
  const out = { mouthW: new THREE.Vector3(), headW: new THREE.Vector3(), holdW: new THREE.Vector3(), doraW: new THREE.Vector3() };
  const tgt = new THREE.Vector3(), tmp = new THREE.Vector3(), headInRig = new THREE.Matrix4();
  const bP = new THREE.Vector3(), bL = new THREE.Vector3(), bN = new THREE.Vector3();

  // an ellipsoid stretched between two rig-local points
  function limbAt(i, a, b, r) {
    tmp.copy(a).add(b).multiplyScalar(0.5);
    v1.copy(b).sub(a); const len = v1.length(); v1.divideScalar(Math.max(len, 1e-5));
    q.setFromUnitVectors(xAxis, v1);
    limbs.setMatrixAt(i, m4.compose(tmp, q, sc.set(len / 2 + r * 0.6, r, r)));
  }

  function update(J, expr, lookAmt, time, dt) {
    dt = Math.min(dt, 0.05);
    const back = clamp(J.back, 0, 1), sleepy = clamp(J.sleepy ?? 0, 0, 1);
    rig.updateWorldMatrix(true, false);
    rig.getWorldQuaternion(rigQ);
    bodyUp.copy(yAxis).applyQuaternion(rigQ);
    bodyFwd.copy(xAxis).applyQuaternion(rigQ);

    /* head: curl on the neck, follow the body belly-down, upright and facing you on its back */
    const curl = 0.1 * (1 - back) - 0.5 * back - 0.06 * J.nibble * back;
    qCurl.setFromAxisAngle(zAxis, curl);
    head.position.copy(HEAD_OFF).applyQuaternion(qCurl).add(PIVOT);
    // belly-down the head rides the body, but turns its face toward you as it swims across
    qA.copy(rigQ).multiply(qCurl);
    v1.set(1, 0, 0).applyQuaternion(qA).add(v2.set(0, 0, 0.8)).normalize();
    basisQ(v1, v2.set(0, 1, 0).applyQuaternion(qA), qA);
    // on its back: face you, a little toward its own front, chin dipping to the snack when it nibbles
    const fs = clamp(J.faceS, -1, 1);
    f.set((0.3 - 0.6 * J.nibble) * Math.sign(bodyFwd.x || fs) * Math.min(1, Math.abs(bodyFwd.x) * 1.4), -0.08 - 0.22 * J.nibble - 0.1 * sleepy, 1).normalize();
    basisQ(f, v1.set(-0.2 * sleepy * Math.sign(fs || 1), 1, 0).normalize(), qB);
    const b = smooth(0.3, -0.55, bodyUp.y);
    qH.copy(qA).slerp(qB, b);
    // look toward the gaze point (in the head frame), limited, smoothed
    head.updateMatrix();
    headInRig.copy(head.matrix);
    head.getWorldPosition(out.headW);
    lookL.copy(expr.gaze).sub(out.headW).applyQuaternion(invQ.copy(qH).invert());
    const yawT = clamp(Math.atan2(-lookL.z, Math.max(0.05, lookL.x)), -0.55, 0.55) * lookAmt;
    const pitchT = clamp(Math.atan2(lookL.y, Math.hypot(lookL.x, lookL.z)), -0.4, 0.4) * lookAmt;
    look.yaw += (yawT - look.yaw) * (1 - Math.exp(-dt * 5));
    look.pitch += (pitchT - look.pitch) * (1 - Math.exp(-dt * 5));
    qH.multiply(qa.setFromAxisAngle(yAxis, look.yaw)).multiply(qa.setFromAxisAngle(zAxis, look.pitch - 0.05 * J.chew * J.nibble));
    head.quaternion.copy(rigQ).invert().multiply(qH);
    head.updateMatrix(); headInRig.copy(head.matrix);
    head.updateWorldMatrix(false, false);

    /* eyes */
    head.getWorldQuaternion(invQ).invert();
    const hMain = v3.copy(L1).add(V).normalize().applyQuaternion(invQ);
    hFill.copy(L2).add(V).normalize().applyQuaternion(invQ);
    eyes.forEach((E, i) => {
      const SQ = E.q ?? (E.q = frameFromNormal(E.n, new THREE.Quaternion()));
      const er = EYE_R * (1 + 0.08 * expr.eyeWide);
      const SP = (E.sp ?? (E.sp = new THREE.Vector3())).copy(E.p).addScaledVector(E.n, -er * 0.74);
      qb.copy(SQ);
      if (expr.gazeAmt > 0.001) {
        v1.copy(expr.gaze); head.worldToLocal(v1).sub(SP).normalize();
        const ang = Math.acos(clamp(v1.dot(E.n), -1, 1));
        const k = Math.min(1, 0.4 * expr.gazeAmt / Math.max(ang, 1e-4));
        qa.setFromUnitVectors(E.n, v1); qa.slerp(q.identity(), 1 - k);
        qb.premultiply(qa);
      }
      eyeMesh.setMatrixAt(i, m4.compose(SP, qb, sc.setScalar(er)));
      const open = 1 - smooth(0.35, 0.75, Math.max(expr.lidU, Math.min(1, expr.lidL) * 0.9, (expr.lidL - 0.9) * 2));
      const glint = (dir, k, size, slot, flat) => {
        gd.copy(dir);
        const cosA = gd.dot(E.n);
        if (cosA < 0.55) gd.addScaledVector(E.n, 0.55 - cosA).normalize();
        gp.copy(SP).addScaledVector(gd, er * 0.975);
        frameFromNormal(gd, gq);
        const z = size * er * open;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * flat)));
      };
      glint(hMain, 0.85, 0.34, i * 2, 0.22);
      glint(hFill, 1, 0.14, i * 2 + 1, 0.3);
      const lr = er * 1.05;
      const hc = smooth(1.0, 1.25, expr.lidL);
      lidU.uHappyLid.value = hc;
      const lu = Math.max(clamp(expr.lidU, 0, 1), 0.585 * hc), ll = clamp(expr.lidL, 0, 1);
      const upA = -1.0 + 1.12 * lu - 0.75 * (1 - smooth(0, 0.06, lu));
      const loA = 1.05 - 1.21 * ll + 0.75 * (1 - smooth(0, 0.06, ll)) - Math.max(0, expr.lidL - 1) * 0.8;
      qa.setFromAxisAngle(v1.set(1, 0, 0), upA); qb.copy(SQ).multiply(qa);
      lids.setMatrixAt(i, m4.compose(SP, qb, sc.setScalar(lr * (1 - 0.012 * hc))));
      qa.setFromAxisAngle(v1.set(1, 0, 0), Math.PI + loA); qb.copy(SQ).multiply(qa);
      lids.setMatrixAt(2 + i, m4.compose(SP, qb, sc.setScalar(lr * (0.995 + 0.01 * hc))));
    });
    eyeMesh.instanceMatrix.needsUpdate = true; hl.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;

    /* blush */
    cheeks.forEach((C, i) => {
      frameFromNormal(C.n, qa);
      tmp.copy(C.p).addScaledVector(C.n, 0.005);
      const s = 0.125 * (1 + 0.1 * J.nibble);
      blush.setMatrixAt(i, m4.compose(tmp, qa, sc.set(s, s * 0.7, 1)));
    });
    blush.instanceMatrix.needsUpdate = true;
    blushMat.opacity = clamp(expr.blush, 0, 1);

    /* mouth */
    const o = clamp(expr.mouthO, 0, 1.4), sm = clamp(expr.smile, 0, 1.3);
    oMouth.visible = o > 0.04; smile.visible = sm > 0.02 && o < 0.55;
    oMouth.scale.set(1, 0.3 + 0.6 * o, 0.35 + 0.4 * o);
    oMouth.position.y = -0.3;
    smile.scale.set(1, 0.7 + 0.4 * sm, (0.7 + 0.35 * sm) * (1 - smooth(0, 0.55, o)));
    mouth.getWorldPosition(out.mouthW);

    /* the dorayaki: in its paws, resting on its tummy, or tucked away (an otter's armpit pouch) */
    const side = Math.sign(fs || 1);
    let goalS = 0.13;
    if (J.dora === 'held') {
      tgt.set(0.12, -0.34, 0); rig.localToWorld(tgt);
      tgt.lerp(out.mouthW, 0.22 * J.nibble);
      tgt.y -= 0.04 * root.scale.y * J.nibble;
      // the disc's axis (its local +Y) leans toward you so both the crown and the layers show
      qa.setFromUnitVectors(yAxis, v1.set(-0.25 * side, 0.5, 0.85).normalize());
    } else if (J.dora === 'belly') {
      tgt.set(-0.03, -0.31, 0); rig.localToWorld(tgt);
      qa.copy(rigQ).multiply(qb.setFromAxisAngle(xAxis, Math.PI));
    } else {
      tgt.set(0.12, -0.08, -0.16 * side); rig.localToWorld(tgt);
      qa.copy(rigQ); goalS = 0.0;
    }
    root.worldToLocal(tgt);
    if (!doraS.init) { doraS.pos.copy(tgt); doraS.quat.copy(qa); doraS.s = goalS; doraS.init = true; }
    doraS.pos.lerp(tgt, 1 - Math.exp(-dt * 10));
    doraS.quat.slerp(qa, 1 - Math.exp(-dt * 9));
    doraS.s += (goalS - doraS.s) * (1 - Math.exp(-dt * (goalS > doraS.s ? 5 : 7)));
    dora.visible = doraS.s > 0.012;
    dora.position.copy(doraS.pos); dora.quaternion.copy(doraS.quat); dora.scale.setScalar(doraS.s);
    dora.getWorldPosition(out.doraW);

    /* front paws */
    const reach = clamp(J.reach ?? 0, 0, 1), clap = clamp(J.clap, 0, 1);
    const sleepPaws = smooth(0.35, 0.8, sleepy) * back;
    // where a held sugar sits: above the chest, between the paws, close under the chin as it nibbles
    out.holdW.set(0.15, -0.34, 0);
    out.holdW.lerp(v1.copy(head.position).add(v2.set(0.12, -0.18, 0)), 0.25 * J.nibble);
    rig.localToWorld(out.holdW);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      // belly-down: tucked under the chest (reaching forward for a catch)
      const swimP = v1.set(0.25 + 0.2 * reach, -0.2 + 0.02 * reach, s * (0.1 - 0.03 * reach));
      // on its back: round the dorayaki, round the sugar, patting the tummy, or on its cheeks
      // (worked out in world space so the two paws read left and right on screen)
      const SW = root.scale.x || 1;
      let backP;
      if (sleepPaws > 0.5) {
        backP = v2.copy(cheeks[i].p).addScaledVector(cheeks[i].n, 0.03).applyMatrix4(headInRig);
      } else if (J.held) {
        backP = v2.copy(out.holdW).add(v3.set(s * 0.07 * SW, -0.015 * SW, 0.02 * SW));
        rig.worldToLocal(backP);
      } else if (clap > 0.02 || J.dora !== 'held' || doraS.s < 0.08) {
        backP = v2.set(0.08, -0.29, 0); rig.localToWorld(backP);
        backP.add(v3.set(s * (0.11 - 0.095 * clap) * SW, (0.03 + 0.05 * clap) * SW, 0.06 * SW));
        rig.worldToLocal(backP);
      } else {
        backP = v2.copy(out.doraW).add(v3.set(s * doraS.s * 0.78 * SW, -0.03 * SW, 0.07 * SW));
        rig.worldToLocal(backP);
      }
      tgt.copy(swimP).lerp(backP, smooth(0.2, 0.8, back));
      pawP[i].lerp(tgt, 1 - Math.exp(-dt * (clap > 0.02 ? 22 : 9)));
      const shoulder = v3.set(0.17, -0.1, s * 0.11);
      limbAt(i, shoulder, pawP[i], 0.052);
      paws.setMatrixAt(i, m4.compose(pawP[i], q.identity(), sc.set(0.05, 0.044, 0.048))); // round mittens
    }

    /* hind feet: alternate paddles belly-down; toes up, wiggling, on its back */
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const ph = J.paddle + (s > 0 ? 0 : Math.PI);
      const k = clamp(J.kick, 0, 1);
      const hip = v3.set(-0.27, -0.1, s * 0.11);
      // swimming: trailing back, sweeping up and down, the webbed sole feathering on the return
      const sw = Math.sin(ph);
      const swimP = tgt.set(-0.42 - 0.02 * Math.cos(ph), -0.1 + 0.06 * sw * (0.4 + k), s * 0.12);
      const swimL = v1.set(-1, 0.25 * Math.cos(ph) * (0.4 + k), 0).normalize();
      const swimN = v2.set(0, -1, 0).applyAxisAngle(xAxis, s * 0.25 * Math.cos(ph) * k);
      // floating: feet up past the tummy (world up), soles toward the head, toes wiggling
      const wig = 0.18 * Math.sin(time * 1.9 + s * 1.2) * (1 - sleepy * 0.7) + 0.25 * clap * Math.sin(time * 14 + s);
      const backP = bP.set(-0.34, -0.19, s * 0.1);
      const backL = bL.set(-0.25, -1, s * 0.1).normalize().applyAxisAngle(zAxis, wig);
      const backN = bN.set(1, -0.25, 0).normalize().applyAxisAngle(zAxis, wig);
      const bk = smooth(0.25, 0.85, back);
      footP[i].lerp(swimP.lerp(backP, bk), 1 - Math.exp(-dt * 12));
      footL[i].lerp(swimL.lerp(backL, bk), 1 - Math.exp(-dt * 12)).normalize();
      footN[i].lerp(swimN.lerp(backN, bk), 1 - Math.exp(-dt * 12)).normalize();
      limbAt(2 + i, hip, v1.copy(footP[i]).addScaledVector(footL[i], -0.04), 0.06);
      basisQ(footL[i], footN[i], q);
      paws.setMatrixAt(2 + i, m4.compose(tmp.copy(footP[i]).addScaledVector(footL[i], 0.03), q, sc.set(0.064, 0.024, 0.05)));
    }

    /* nose (rides the head) */
    tmp.copy(noseA.p).addScaledVector(noseA.n, -0.006).applyMatrix4(headInRig);
    q.copy(head.quaternion).multiply(noseQ);
    paws.setMatrixAt(4, m4.compose(tmp, q, sc.set(0.034, 0.02, 0.023)));

    /* tail: a short flat paddle that sweeps with the strokes; lifts when it floats */
    const ta = 0.04 + (1 - back) * 0.28 * Math.sin(2 * J.paddle - 0.9) * clamp(J.kick, 0, 1) + back * 0.1;
    const tdir = v1.set(-Math.cos(ta), -Math.sin(ta), 0);
    const tb = v2.set(-0.36, 0.01, 0);
    const tt = tgt.copy(tb).addScaledVector(tdir, 0.24);
    tmp.copy(tb).add(tt).multiplyScalar(0.5);
    basisQ(tdir, v3.set(-tdir.y, tdir.x, 0), q);
    limbs.setMatrixAt(4, m4.compose(tmp, q, sc.set(0.15, 0.045, 0.06)));
    limbs.instanceMatrix.needsUpdate = true; paws.instanceMatrix.needsUpdate = true;

    /* kelp ribbon */
    KU.uWrap.value = J.wrap * 1.02; KU.uTime.value = time;
    kelp.visible = J.wrap > 0.01;
  }

  const cheeks = [1, -1].map((side) => surfaceToward(hgeo, dirAt(side * 0.92, -0.22)));
  return { root, rig, head, pick, update, ...out };
}
