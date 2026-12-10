// rig.js: the candy-lantern anglerfish's body and everything attached to it (except the lantern,
// lantern.js). The body is a Forge sculpt (vertex colours). Its material swells the cheeks and chin
// when it gulps (uGulp), breathes (uBreath) and is lit warmly by the lantern hanging over it (uLamp*):
// a cheap fake point light added as emission, so the rest of the tank's lighting is untouched.
// deform() mirrors the vertex shader in JS so the parts riding the surface (eyes, eyelids,
// highlights, mouth, blush, fins, the lantern's root) stay glued to it.
//
// Model frame: nose +X, up +Y, left flank +Z, body centre at the origin (~0.9 wide at scale 1).
//
// makeRig(bodyMesh) → { root, rig, mouth, pick, lampUniforms, lureRoot(outP, outN), update(pose, expr) }
//   root   position + global size + screen-plane roll (index.js)
//   rig    yaw/pitch/bank + squash (index.js)
//   update(pose, expr): pose = { gulp, breath, finPhase, finAmp, finTuck, finSkew, tailPhase, tailSway,
//                                lampLocal (Vector3, rig frame), glow (0..~2) }
//                       expr = { lidU, lidL, gaze, gazeAmt, eyeWide, mouthO, smile, blush }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const CHEEK = [new THREE.Vector3(0.2, -0.07, 0.27), new THREE.Vector3(0.2, -0.07, -0.27)];
const CHIN = new THREE.Vector3(0.36, -0.16, 0);
const LAMP_COL = new THREE.Color('#ffc98a');

/* ---------- the shared deformation (GLSL and its JS twin) ---------- */
const DEFORM_GLSL = /* glsl */`
uniform float uGulp, uBreath;
uniform vec3 uCheekL, uCheekR, uChin;
vec3 pdeform(vec3 p) {
  vec3 dir = p / max(length(p), 1e-4);
  vec3 a = p - uCheekL, b = p - uCheekR, c = p - uChin;
  p += dir * uGulp * (0.085 * (exp(-dot(a, a) / 0.02) + exp(-dot(b, b) / 0.02)) + 0.06 * exp(-dot(c, c) / 0.03));
  p *= 1.0 + uBreath;
  return p;
}`;

const _d = new THREE.Vector3(), _a = new THREE.Vector3();
/** JS twin of pdeform: writes the deformed point (normals are left as they are) */
export function deform(p, n, U, outP, outN) {
  _d.copy(p).normalize();
  const q = outP.copy(p);
  let g = 0;
  for (const c of CHEEK) { _a.copy(p).sub(c); g += 0.085 * Math.exp(-_a.lengthSq() / 0.02); }
  _a.copy(p).sub(CHIN); g += 0.06 * Math.exp(-_a.lengthSq() / 0.03);
  q.addScaledVector(_d, U.gulp * g);
  q.multiplyScalar(1 + U.breath);
  if (n && outN) outN.copy(n);
  return q;
}

/* ---------- materials ---------- */
function bodyMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.48, metalness: 0, envMapIntensity: 0.35,
    sheen: 0.12, sheenColor: new THREE.Color('#d9ccff'), sheenRoughness: 0.5,
    clearcoat: 0.3, clearcoatRoughness: 0.3, // a gummy, slightly glossy skin
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + DEFORM_GLSL + '\nvarying vec3 vLocP; varying vec3 vLocN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = pdeform(position);\nvLocP = transformed; vLocN = objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLampPos, uLampCol; uniform float uLampI;\nvarying vec3 vLocP; varying vec3 vLocN;')
      // soft pastel glow (the body never goes muddy in shadow) and the lantern's warm light on the
      // head, the brow and the top of the face (wrap lighting so it spills softly over the curve)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * 0.05;
        vec3 Lv = uLampPos - vLocP; float d2 = dot(Lv, Lv);
        float wrapL = clamp((dot(normalize(vLocN), Lv * inversesqrt(max(d2, 1e-5))) + 0.35) / 1.35, 0.0, 1.0);
        totalEmissiveRadiance += uLampCol * (diffuseColor.rgb * 0.7 + 0.3) * uLampI * wrapL * 0.022 / (0.03 + d2);`)
      .replace('#include <opaque_fragment>', `
        float rimK = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight = mix(outgoingLight, vec3(0.86, 0.8, 1.0), 0.16 * pow(rimK, 2.6));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'angler-body';
  return m;
}

/* ---------- small geometry builders ---------- */
// a fin: a fan with a short base along local Y at x=0, opening toward +x; uv.x = 0 at the base .. 1
// at the edge, uv.y across the fan. Softly scalloped edge between the rays.
function fanGeometry({ L, spread, base, rays, nR = 7, nA = 22, scallop = 0.06, skew = 0 }) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nR; i++) {
    const s = i / nR;
    for (let j = 0; j <= nA; j++) {
      const t = j / nA * 2 - 1;
      const a = t * spread + skew;
      const sc = 1 - scallop * Math.pow(0.5 - 0.5 * Math.cos(Math.PI * 2 * (t + 1) / 2 * rays), 1.5);
      const tipR = L * sc * (1 - 0.12 * t * t);
      const by = base * t;
      const tx = tipR * Math.cos(a), ty = tipR * Math.sin(a);
      const e = Math.pow(s, 0.9);
      pos.push(tx * e, by + (ty - by) * e, 0);
      uv.push(s, (t + 1) / 2);
      if (i < nR && j < nA) { const k = i * (nA + 1) + j, k2 = k + nA + 1; idx.push(k, k2, k + 1, k + 1, k2, k2 + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function finTexture() {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // along x: base → edge (deep blueberry at the root, a pale lilac petal edge with a blush of pink)
  const gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, 'rgba(112,96,206,0.97)'); gr.addColorStop(0.5, 'rgba(158,140,232,0.9)'); gr.addColorStop(0.85, 'rgba(214,196,250,0.8)'); gr.addColorStop(1, 'rgba(246,210,236,0.72)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const rays = 6;
  for (let k = 0; k < rays; k++) {
    const y = (k + 0.5) / rays * H;
    const lg = g.createLinearGradient(0, 0, W, 0);
    lg.addColorStop(0, 'rgba(84,66,180,0.55)'); lg.addColorStop(0.8, 'rgba(110,92,200,0.2)'); lg.addColorStop(1, 'rgba(110,92,200,0)');
    g.strokeStyle = lg; g.lineWidth = 3.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(2, y); g.lineTo(W - 3, y); g.stroke();
  }
  const rim = g.createLinearGradient(W * 0.84, 0, W, 0);
  rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(255,240,250,0.55)');
  g.fillStyle = rim; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blushTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 10; i++) { const x = i / 10; gr.addColorStop(x, `rgba(255,128,170,${(0.95 * Math.exp(-x * x * 2.6) * (1 - x * x)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// eyeball with a painted gradient: forward is +Z. Deep navy-plum, a darker pupil, a warm violet glow
// low in the iris (light passing through the glossy lens)
function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 30, 20);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#120d22'), iris = new THREE.Color('#33244e'), low = new THREE.Color('#8a5f9a'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.4, 0.75, ang));
    c.lerp(low, smooth(0.1, 0.7, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.8);
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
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

/* ---------- the wide, friendly mouth ---------- */
// Mouth frame: +x out of the face, +y up, +z across. The face curves away toward the corners, so
// every point is pulled back by z²/(2R).
const MW = 0.15, MR = 0.44;
const bendX = (z) => -z * z / (2 * MR);
const SMILE_C = 0.042; // how far the corners lift at smile 1
function painted(g, hex) {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function smileGeometry() {
  const pts = [];
  for (let i = 0; i <= 14; i++) { const z = (i / 14 * 2 - 1) * MW; const u = z / MW; pts.push(new THREE.Vector3(bendX(z), SMILE_C * (u * u - 0.35), z)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const r = 0.012;
  const parts = [painted(new THREE.TubeGeometry(curve, 28, r, 6, false), '#3b2160')];
  for (const t of [0, 1]) { const p = curve.getPoint(t); parts.push(painted(new THREE.SphereGeometry(r * 1.05, 8, 6).translate(p.x, p.y, p.z), '#3b2160')); }
  // a tiny rounded snaggle tooth peeking down from the lip, off-centre for charm
  const tz = 0.05, tu = tz / MW;
  const tooth = new THREE.SphereGeometry(0.016, 10, 8).scale(0.8, 1.15, 1).translate(bendX(tz) + 0.004, SMILE_C * (tu * tu - 0.35) - 0.014, tz);
  parts.push(painted(tooth, '#fffaf4'));
  return mergeGeometries(parts);
}

export function makeRig(bodyMesh) {
  const root = new THREE.Group(); root.name = 'angler';
  const rig = new THREE.Group(); rig.rotation.order = 'YZX';
  root.add(rig);
  const geo = bodyMesh.geometry;
  if (!geo.attributes.normal) geo.computeVertexNormals();

  const U = {
    uGulp: { value: 0 }, uBreath: { value: 0 }, uCheekL: { value: CHEEK[0] }, uCheekR: { value: CHEEK[1] }, uChin: { value: CHIN },
    uLampPos: { value: new THREE.Vector3(0.3, 0.7, 0) }, uLampCol: { value: LAMP_COL.clone() }, uLampI: { value: 0 },
  };
  bodyMesh.material = bodyMaterial(U);
  bodyMesh.position.set(0, 0, 0); bodyMesh.rotation.set(0, 0, 0); bodyMesh.scale.setScalar(1);
  bodyMesh.frustumCulled = false;
  rig.add(bodyMesh);
  const D = { gulp: 0, breath: 0 };

  const tmpP = new THREE.Vector3(), tmpN = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);

  /* ----- eyes: big, glossy, set wide on the face ----- */
  const EYE_R = 0.122;
  const eyes = [1, -1].map((side) => {
    const a = surfaceToward(geo, dirAt(side * 0.6, 0.2));
    return { side, p: a.p, n: a.n, skin: a.c };
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
  const eyeMesh = new THREE.InstancedMesh(eyeGeometry(), eyeMat, 2);
  eyeMesh.frustumCulled = false; eyeMesh.renderOrder = 1;
  rig.add(eyeMesh);
  const sockets = eyes.map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() }));
  // highlights: a big soft one toward the key light, a small one from the fill, and a warm dot
  // reflecting the lantern (it brightens and fades with the glow)
  const hlMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true });
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), hlMat, 6);
  hl.frustumCulled = false; hl.renderOrder = 2;
  for (let i = 0; i < 6; i++) hl.setColorAt(i, new THREE.Color(i >= 4 ? '#ffd9a0' : '#ffffff'));
  rig.add(hl);
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidU = { uHappyLid: { value: 0 } };
  const lidMat = new THREE.MeshPhysicalMaterial({ roughness: 0.55, sheen: 0.3, sheenColor: new THREE.Color('#e6dcff'), sheenRoughness: 0.5, side: THREE.DoubleSide });
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y; vUpper = gl_InstanceID < 2 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;\nuniform float uHappyLid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a crisp lash along the rim and a soft crease above it; when happy the upper lid meets the lower
        // arch and hides its own lash, so the eye reads as a clean ^
        float lash = (1.0 - smoothstep(0.06, 0.13, vLidV)) * (1.0 - uHappyLid * vUpper);
        float crease = exp(-pow((vLidV - 0.2) / 0.08, 2.0));
        diffuseColor.rgb *= 0.96 - 0.1 * crease;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.06, 0.2), lash);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  for (let i = 0; i < 4; i++) lids.setColorAt(i, (eyes[i % 2].skin ?? new THREE.Color('#7466d0')).clone().multiplyScalar(i < 2 ? 1.0 : 1.04));
  rig.add(lids);

  /* ----- blush ----- */
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const blush = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), blushMat, 2);
  blush.frustumCulled = false; blush.renderOrder = 3;
  const cheeks = [1, -1].map((side) => surfaceToward(geo, dirAt(side * 0.86, -0.13)));
  rig.add(blush);

  /* ----- mouth: a wide smile with one tiny rounded tooth, and an open gulp ----- */
  const mouthAnchor = surfaceToward(geo, dirAt(0, -0.1));
  const mouth = new THREE.Group(); rig.add(mouth);
  const lipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  lipMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.18;');
  };
  const smile = new THREE.Mesh(smileGeometry(), lipMat);
  // the open mouth: a grid (u across, v from the upper lip down) rebuilt from the opening each frame
  const NU = 18, NV = 5;
  const oGeo = new THREE.BufferGeometry();
  const oPos = new Float32Array((NU + 1) * (NV + 1) * 3), oCol = new Float32Array((NU + 1) * (NV + 1) * 3), oIdx = [];
  {
    const cav = new THREE.Color('#341a4c'), deep = new THREE.Color('#1f0f33'), tongue = new THREE.Color('#e67fa6'), c = new THREE.Color();
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU * 2 - 1, v = j / NV, k = j * (NU + 1) + i;
      c.copy(cav).lerp(deep, smooth(0.1, 0.5, v) * (1 - Math.abs(u)) * 0.7);
      c.lerp(tongue, smooth(0.55, 0.95, v) * (1 - smooth(0.25, 0.6, Math.abs(u))));
      c.toArray(oCol, k * 3);
      if (i < NU && j < NV) { const k2 = k + NU + 1; oIdx.push(k, k + 1, k2, k + 1, k2 + 1, k2); }
    }
  }
  oGeo.setAttribute('position', new THREE.BufferAttribute(oPos, 3));
  oGeo.setAttribute('color', new THREE.BufferAttribute(oCol, 3));
  oGeo.setIndex(oIdx);
  const oMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const oMouth = new THREE.Mesh(oGeo, oMat);
  let lastO = -1;
  function shapeOpen(o, sm) {
    if (Math.abs(o - lastO) < 0.004 && lastO >= 0) return;
    lastO = o;
    const w = MW * (0.62 + 0.38 * smooth(0, 1, o)), h = 0.012 + 0.14 * o;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU * 2 - 1, v = j / NV, k = j * (NU + 1) + i;
      const z = u * w;
      const zz = z / MW; // follow the smile line exactly (smile mesh y-scale below)
      const top = SMILE_C * (zz * zz - 0.35) * (0.4 + 0.75 * sm);
      const prof = Math.pow(Math.max(0, 1 - u * u), 0.6);
      const y = top - v * h * prof;
      oPos[k * 3] = bendX(z) + 0.002 - 0.01 * v * prof * o; oPos[k * 3 + 1] = y; oPos[k * 3 + 2] = z;
    }
    oGeo.attributes.position.needsUpdate = true;
    oGeo.computeBoundingSphere();
  }
  shapeOpen(0, 1);
  mouth.add(oMouth, smile);
  for (const o of [smile, oMouth]) o.raycast = () => {};

  /* ----- fins: one instanced fan, rippled in the vertex shader ----- */
  const finGeo = fanGeometry({ L: 1, spread: 0.66, base: 0.34, rays: 6 });
  const NF = 4;
  const aWave = new THREE.InstancedBufferAttribute(new Float32Array(NF * 3), 3);
  finGeo.setAttribute('aWave', aWave);
  const finMat = new THREE.MeshStandardMaterial({ map: finTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false });
  finMat.forceSinglePass = true; // thin flat fans: one pass draws both sides (saves a draw call)
  finMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aWave;')
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        float s = uv.x;
        transformed.z += aWave.y * sin(aWave.x - 2.4 * s) * pow(s, 1.3) * 0.3;
        transformed.z += aWave.z * s * s * 0.25;
      `);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.24;');
  };
  const fins = new THREE.InstancedMesh(finGeo, finMat, NF);
  fins.frustumCulled = false; fins.renderOrder = 1;
  rig.add(fins);
  const finDefs = [
    { id: 'pecL', anchor: dirAt(1.5, -0.16), size: 0.2, side: 1 },
    { id: 'pecR', anchor: dirAt(-1.5, -0.16), size: 0.2, side: -1 },
    { id: 'tail', size: 0.3 },
    { id: 'dorsal', anchor: dirAt(Math.PI - 0.75, 0.66), size: 0.13 },
  ];
  for (const f of finDefs) if (f.anchor) { const a = surfaceToward(geo, f.anchor); f.p = a.p; f.n = a.n; }
  {
    const P = geo.attributes.position; let mx = Infinity, bi = 0;
    for (let i = 0; i < P.count; i++) if (P.getX(i) < mx) { mx = P.getX(i); bi = i; }
    finDefs[2].p = new THREE.Vector3(P.getX(bi) + 0.035, P.getY(bi), 0); finDefs[2].n = new THREE.Vector3(-1, 0, 0);
  }

  /* ----- the lantern's root: top of the brow ----- */
  const lure = surfaceToward(geo, dirAt(0, 1.0));

  /* ---------- per-frame ---------- */
  const sc = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const L1 = new THREE.Vector3(-3, 6, 8).normalize(), L2 = new THREE.Vector3(0.9, -0.6, 1).normalize(), V = new THREE.Vector3(0, 0, 1);
  const invQ = new THREE.Quaternion(), basis = new THREE.Matrix4();
  const fy = new THREE.Vector3(), fx = new THREE.Vector3(), fb = new THREE.Matrix4();
  function frameFromNormal(n, out) {
    fy.copy(up).addScaledVector(n, -n.dot(up)); if (fy.lengthSq() < 1e-6) fy.set(1, 0, 0); fy.normalize();
    fx.crossVectors(fy, n);
    fb.makeBasis(fx, fy, n);
    return out.setFromRotationMatrix(fb);
  }
  const gd = new THREE.Vector3(), gp = new THREE.Vector3(), gq = new THREE.Quaternion(), hFill = new THREE.Vector3(), hLamp = new THREE.Vector3(), vLoc = new THREE.Vector3();

  function update(pose, expr) {
    D.gulp = pose.gulp; D.breath = pose.breath;
    U.uGulp.value = pose.gulp; U.uBreath.value = pose.breath;
    U.uLampPos.value.copy(pose.lampLocal); U.uLampI.value = pose.glow;

    rig.updateWorldMatrix(true, false);
    rig.getWorldQuaternion(invQ).invert();
    const hMain = v3.copy(L1).add(V).normalize().applyQuaternion(invQ);
    hFill.copy(L2).add(V).normalize().applyQuaternion(invQ);
    vLoc.copy(V).applyQuaternion(invQ);

    /* eyes */
    eyes.forEach((E, i) => {
      deform(E.p, E.n, D, tmpP, tmpN);
      const S = sockets[i];
      frameFromNormal(tmpN, S.quat);
      const er = EYE_R * (1 + 0.08 * expr.eyeWide);
      S.pos.copy(tmpP).addScaledVector(tmpN, -er * 0.42);
      qb.copy(S.quat);
      if (expr.gaze && expr.gazeAmt > 0.001) {
        v1.copy(expr.gaze); rig.worldToLocal(v1).sub(S.pos).normalize();
        const ang = Math.acos(clamp(v1.dot(tmpN), -1, 1));
        const k = Math.min(1, 0.42 * expr.gazeAmt / Math.max(ang, 1e-4));
        qa.setFromUnitVectors(tmpN, v1); qa.slerp(q.identity(), 1 - k);
        qb.premultiply(qa);
      }
      eyeMesh.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(er)));
      const open = 1 - smooth(0.35, 0.75, Math.max(expr.lidU, Math.min(1, expr.lidL) * 0.9, (expr.lidL - 0.9) * 2));
      const glint = (dir, k, size, slot, flat) => {
        gd.copy(dir);
        const cosA = gd.dot(tmpN);
        if (cosA < 0.55) gd.addScaledVector(tmpN, 0.55 - cosA).normalize();
        gp.copy(S.pos).addScaledVector(gd, er * 0.975);
        frameFromNormal(gd, gq);
        const z = size * er * open;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * flat)));
      };
      glint(hMain, 0.8, 0.3, i * 2, 0.22);
      glint(hFill, 1, 0.13, i * 2 + 1, 0.3);
      // the lantern reflected in the eye: half vector between the lamp and the viewer
      hLamp.copy(pose.lampLocal).sub(S.pos).normalize().add(vLoc).normalize();
      glint(hLamp, 1, 0.12 * clamp(pose.glow, 0, 1.4), 4 + i, 0.3);
      const lr = er * 1.045;
      const hc = smooth(1.0, 1.25, expr.lidL); // happy: the upper lid drops to meet the arch
      lidU.uHappyLid.value = hc;
      const lu = Math.max(clamp(expr.lidU, 0, 1), 0.585 * hc), ll = clamp(expr.lidL, 0, 1);
      const upA = -1.0 + 1.12 * lu - 0.75 * (1 - smooth(0, 0.06, lu));
      const loA = 1.05 - 1.21 * ll + 0.75 * (1 - smooth(0, 0.06, ll)) - Math.max(0, expr.lidL - 1) * 0.8;
      qa.setFromAxisAngle(v1.set(1, 0, 0), upA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(lr * (1 - 0.012 * hc)))); // happy: tucked under the lower lid so the ^ lash stays on top
      qa.setFromAxisAngle(v1.set(1, 0, 0), Math.PI + loA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(2 + i, m4.compose(S.pos, qb, sc.setScalar(lr * (0.995 + 0.01 * hc))));
    });
    eyeMesh.instanceMatrix.needsUpdate = true; hl.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;

    /* blush */
    cheeks.forEach((C, i) => {
      deform(C.p, C.n, D, tmpP, tmpN);
      frameFromNormal(tmpN, qa);
      tmpP.addScaledVector(tmpN, 0.006 + 0.03 * pose.gulp);
      const s = 0.17 * (1 + 0.25 * pose.gulp);
      blush.setMatrixAt(i, m4.compose(tmpP, qa, sc.set(s, s * 0.7, 1)));
    });
    blush.instanceMatrix.needsUpdate = true;
    blushMat.opacity = clamp(expr.blush, 0, 1);

    /* mouth */
    deform(mouthAnchor.p, mouthAnchor.n, D, tmpP, tmpN);
    mouth.position.copy(tmpP).addScaledVector(tmpN, 0.002);
    v1.set(1, 0, 0); qa.setFromUnitVectors(v1, tmpN);
    mouth.quaternion.copy(qa);
    const o = clamp(expr.mouthO, 0, 1.2), sm = clamp(expr.smile, 0, 1.3);
    shapeOpen(o, sm);
    oMouth.visible = o > 0.03;
    smile.scale.set(1, 0.4 + 0.75 * sm, 1 - 0.18 * smooth(0, 1, o));
    smile.position.set(0.002, 0, 0);

    /* fins */
    const tuck = clamp(pose.finTuck, 0, 1), ph = pose.finPhase;
    finDefs.forEach((f, i) => {
      deform(f.p, f.n, D, tmpP, tmpN);
      let base, wave = 0, amp = 0, curl = 0, size = f.size;
      if (f.id === 'pecL' || f.id === 'pecR') {
        const s = f.side;
        const beat = Math.sin(ph + (s > 0 ? 0 : 0.7) + pose.finSkew * s);
        const flap = (0.7 + 0.45 * pose.finAmp * beat) * (1 - tuck) + tuck * 0.1;
        wave = ph + (s > 0 ? 0 : 0.7); amp = (0.35 + 0.55 * pose.finAmp) * (1 - 0.8 * tuck); curl = 0.22 * s;
        size *= 1 - 0.3 * tuck;
        v1.set(-1, 0.15, 0); v1.addScaledVector(tmpN, -tmpN.dot(v1)).normalize();
        v2.copy(up).addScaledVector(v1, -v1.dot(up)).normalize();
        v3.crossVectors(v1, v2);
        qa.setFromRotationMatrix(basis.makeBasis(v1, v2, v3));
        qb.setFromAxisAngle(v2.set(0, 1, 0), flap * s);
        base = qa.multiply(qb);
      } else if (f.id === 'tail') {
        const flap = pose.tailSway * (1 - 0.5 * tuck);
        wave = pose.tailPhase; amp = 0.4 + 0.45 * pose.finAmp;
        qa.setFromAxisAngle(v1.set(0, 1, 0), Math.PI);
        qb.setFromAxisAngle(v1.set(0, 1, 0), flap);
        base = qa.multiply(qb);
      } else {
        v1.set(-0.7, 0.7, 0).normalize(); v2.set(0, 0, 1); v3.crossVectors(v2, v1);
        qa.setFromRotationMatrix(basis.makeBasis(v1, v3, v2));
        qb.setFromAxisAngle(v1.set(0, 1, 0), 0.35 * Math.sin(ph * 0.5) * (0.3 + pose.finAmp) * (1 - tuck));
        base = qa.multiply(qb);
        wave = ph * 0.5; amp = 0.4 * (1 - tuck);
        tmpP.addScaledVector(tmpN, -0.02);
      }
      fins.setMatrixAt(i, m4.compose(tmpP, base, sc.setScalar(size)));
      aWave.setXYZ(i, wave, amp, curl);
    });
    fins.instanceMatrix.needsUpdate = true; aWave.needsUpdate = true;
  }

  const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ visible: false }));
  rig.add(pickBall);
  for (const o of [eyeMesh, hl, lids, blush, fins]) o.raycast = () => {};
  bodyMesh.raycast = () => {};

  return {
    root, rig, mouth, pick: pickBall, update,
    /** the lantern stalk's root on the brow (rig frame), with the breath/gulp applied */
    lureRoot(outP, outN) { deform(lure.p, lure.n, D, outP, outN); return outP; },
  };
}
