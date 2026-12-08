// rig.js: the mochi pufferfish's body and everything attached to it.
// The body is a Forge sculpt (vertex colours). Its material inflates it in the vertex shader (uPuff:
// the ball rounds out toward a sphere, the tail stalk slides back) and swells the cheeks (uGulp).
// deform() mirrors that shader in JS so the parts riding the surface (eyes, eyelids, highlights,
// mouth, blush, mochi nubs, fins) stay glued to it while it puffs.
//
// Model frame: nose +X, up +Y, left flank +Z, body centre at the origin (~0.9 wide at scale 1).
//
// makeRig(bodyMesh) → { root, rig, pickable, update(pose, expr, dt) }
//   root   position + global size + screen-plane roll (index.js)
//   rig    yaw/pitch/bank + squash (index.js)
//   update(pose, expr, dt): pose = { puff, gulp, breath, finFreq, finAmp, finTuck, tailSway, time }
//                           expr = { lidU, lidL, eyeYaw, eyePitch, eyeWide, mouthO, smile, blush }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const RP = 0.55;          // radius when fully puffed
const R_REST = 0.45;      // rest radius along the nose (tail stalk slides back by RP - R_REST)
const CHEEK = [new THREE.Vector3(0.22, -0.08, 0.27), new THREE.Vector3(0.22, -0.08, -0.27)];

/* ---------- the shared deformation (GLSL and its JS twin) ---------- */
const DEFORM_GLSL = /* glsl */`
uniform float uPuff, uGulp, uBreath;
uniform vec3 uCheekL, uCheekR;
float pwBody(vec3 p) { return 1.0 - smoothstep(-0.26, -0.52, p.x); }
vec3 pdeform(vec3 p) {
  vec3 dir = p / max(length(p), 1e-4);
  vec3 a = p - uCheekL, b = p - uCheekR;
  p += dir * uGulp * 0.1 * (exp(-dot(a, a) / 0.016) + exp(-dot(b, b) / 0.016));
  p *= 1.0 + uBreath;
  float w = pwBody(p);
  float r = max(length(p), 1e-4);
  vec3 sph = p * (${RP.toFixed(3)} / r);
  sph = mix(sph, p * (${RP.toFixed(3)} / 0.43), 0.1);
  p = mix(p, sph, uPuff * w);
  p.x -= (1.0 - w) * uPuff * ${(RP - R_REST).toFixed(3)};
  return p;
}
vec3 ndeform(vec3 p, vec3 n) {
  float w = pwBody(p);
  return normalize(mix(n, normalize(p), clamp(uPuff, 0.0, 1.0) * w * 0.92));
}`;

const _d = new THREE.Vector3(), _a = new THREE.Vector3();
/** JS twin of pdeform/ndeform: writes the deformed point (and normal, if given) */
export function deform(p, n, U, outP, outN) {
  _d.copy(p).normalize();
  const q = outP.copy(p);
  let g = 0;
  for (const c of CHEEK) { _a.copy(p).sub(c); g += Math.exp(-_a.lengthSq() / 0.016); }
  q.addScaledVector(_d, U.gulp * 0.1 * g);
  q.multiplyScalar(1 + U.breath);
  const w = 1 - smooth(-0.26, -0.52, q.x);
  const r = Math.max(q.length(), 1e-4);
  const k = (1 - 0.1) * (RP / r) + 0.1 * (RP / 0.43);
  const s = 1 + (k - 1) * U.puff * w;
  q.multiplyScalar(s);
  q.x -= (1 - w) * U.puff * (RP - R_REST);
  if (n && outN) {
    const wp = 1 - smooth(-0.26, -0.52, p.x);
    outN.copy(n).lerp(_d, clamp(U.puff, 0, 1) * wp * 0.92).normalize();
  }
  return q;
}

/* ---------- materials ---------- */
function bodyMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.45,
    sheen: 0.35, sheenColor: new THREE.Color('#ffe6ee'), sheenRoughness: 0.5,
    clearcoat: 0.12, clearcoatRoughness: 0.5,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + DEFORM_GLSL)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = ndeform(position, normal);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = pdeform(position);');
    // soft pastel glow (the body never goes muddy in shadow) and a powdery rim like starch on mochi
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.07;')
      .replace('#include <opaque_fragment>', `
        float rimK = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight = mix(outgoingLight, vec3(1.0, 0.975, 0.985), 0.22 * pow(rimK, 2.8));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'puffer-body';
  return m;
}

/* ---------- small geometry builders ---------- */
// a fin: a fan with a short base along local Y at x=0, opening toward +x; uv.x = 0 at the base .. 1
// at the edge, uv.y across the fan. Scalloped edge between the rays.
function fanGeometry({ L, spread, base, rays, nR = 7, nA = 22, scallop = 0.07, skew = 0 }) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nR; i++) {
    const s = i / nR;
    for (let j = 0; j <= nA; j++) {
      const t = j / nA * 2 - 1;
      const a = t * spread + skew;
      const sc = 1 - scallop * Math.pow(0.5 - 0.5 * Math.cos(Math.PI * 2 * (t + 1) / 2 * rays), 1.5);
      const tipR = L * sc * (1 - 0.1 * t * t);
      const bx = 0, by = base * t;
      const tx = tipR * Math.cos(a), ty = tipR * Math.sin(a);
      const e = Math.pow(s, 0.9);
      pos.push(bx + (tx - bx) * e, by + (ty - by) * e, 0);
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
  // along x: base → edge (deeper pink at the root, pale petal edge)
  const gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, 'rgba(244,146,176,0.97)'); gr.addColorStop(0.55, 'rgba(250,184,204,0.9)'); gr.addColorStop(1, 'rgba(255,226,234,0.78)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // rays: soft darker lines along x that fade toward the edge
  const rays = 7;
  for (let k = 0; k < rays; k++) {
    const y = (k + 0.5) / rays * H;
    const lg = g.createLinearGradient(0, 0, W, 0);
    lg.addColorStop(0, 'rgba(226,112,150,0.55)'); lg.addColorStop(0.8, 'rgba(232,130,165,0.22)'); lg.addColorStop(1, 'rgba(232,130,165,0)');
    g.strokeStyle = lg; g.lineWidth = 3.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(2, y); g.lineTo(W - 3, y); g.stroke();
  }
  // a soft bright rim at the very edge
  const rim = g.createLinearGradient(W * 0.86, 0, W, 0);
  rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(255,245,248,0.55)');
  g.fillStyle = rim; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blushTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 10; i++) { const x = i / 10; gr.addColorStop(x, `rgba(255,120,150,${(0.9 * Math.exp(-x * x * 2.6) * (1 - x * x)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// eyeball with painted gradient: forward is +Z. Dark plum-navy, a deeper pupil, a warm glow low in
// the iris (light passing through the glossy lens)
function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 30, 20);
  g.rotateX(Math.PI / 2); // poles to ±Z so the rings centre on the pupil
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#130f1f'), iris = new THREE.Color('#3a2444'), low = new THREE.Color('#7a4f7e'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.42, 0.75, ang));
    c.lerp(low, smooth(0.1, 0.7, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.75);
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    void x;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// a soft rounded nub (mochi bump): unit height along +Y, unit base radius, sunk a little below y=0
function nubGeometry() {
  const pts = [];
  const N = 5;
  for (let i = 0; i <= N; i++) {
    const t = i / N; // 0 base .. 1 tip
    const r = Math.pow(Math.cos(t * Math.PI / 2), 0.8) * (1 - 0.15 * t);
    pts.push(new THREE.Vector2(Math.max(0.001, r), -0.35 + 1.35 * Math.sin(t * Math.PI / 2)));
  }
  return new THREE.LatheGeometry(pts, 8);
}

/* ---------- surface anchors ---------- */
// the body vertex in a direction from the centre (the surface point and its normal there)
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

export function makeRig(bodyMesh) {
  const root = new THREE.Group(); root.name = 'puffer';
  const rig = new THREE.Group(); rig.rotation.order = 'YZX';
  root.add(rig);
  const geo = bodyMesh.geometry;
  if (!geo.attributes.normal) geo.computeVertexNormals();

  const U = { uPuff: { value: 0 }, uGulp: { value: 0 }, uBreath: { value: 0 }, uCheekL: { value: CHEEK[0] }, uCheekR: { value: CHEEK[1] } };
  bodyMesh.material = bodyMaterial(U);
  bodyMesh.position.set(0, 0, 0); bodyMesh.rotation.set(0, 0, 0); bodyMesh.scale.setScalar(1);
  bodyMesh.frustumCulled = false; // the shader grows it past its rest bounds
  rig.add(bodyMesh);
  const D = { puff: 0, gulp: 0, breath: 0 };

  const tmpP = new THREE.Vector3(), tmpN = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(0, 0, 1);

  /* ----- eyes ----- */
  const EYE_R = 0.112;
  const eyes = [1, -1].map((side) => {
    const a = surfaceToward(geo, dirAt(side * 0.66, 0.16));
    return { side, p: a.p, n: a.n, skin: a.c };
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
  const eyeMesh = new THREE.InstancedMesh(eyeGeometry(), eyeMat, 2);
  eyeMesh.frustumCulled = false; eyeMesh.renderOrder = 1;
  rig.add(eyeMesh);
  // sockets: a frame per eye that sits on the (deformed) surface, +Z out of the face
  const sockets = eyes.map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() }));
  // highlights: a big soft one toward the key light and a small one from the fill
  const hlMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), hlMat, 4);
  hl.frustumCulled = false; hl.renderOrder = 2;
  rig.add(hl);
  // lids: a hemisphere shell slightly larger than the eye; 4 instances (upper/lower × 2)
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidU = { uHappyLid: { value: 0 } };
  const lidMat = new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.35, side: THREE.DoubleSide });
  // the rim of each lid (uv.y = 0 on the hemisphere's edge) carries a soft dark lash line, so a closed
  // eye reads as a curved line and a happy eye as a little arch
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y; vUpper = gl_InstanceID < 2 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;\nuniform float uHappyLid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a crisp lash line along the rim (the closed eye's U, the happy ^) and a soft crease just above
        // it; the dome itself a touch deeper than the skin so it melts into the face instead of reading
        // as a pale disc
        // when happy the upper lid comes down to meet the lower one's arch: its own lash fades so only the
        // ^ is drawn
        float lash = (1.0 - smoothstep(0.06, 0.13, vLidV)) * (1.0 - uHappyLid * vUpper);
        float crease = exp(-pow((vLidV - 0.2) / 0.08, 2.0));
        diffuseColor.rgb *= 0.9 - 0.08 * crease;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.07, 0.16), lash);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.06;');
  };
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  for (let i = 0; i < 4; i++) lids.setColorAt(i, (eyes[i % 2].skin ?? new THREE.Color('#f3829f')).clone().multiplyScalar(i < 2 ? 0.97 : 1));
  rig.add(lids);

  /* ----- blush ----- */
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const blush = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), blushMat, 2);
  blush.frustumCulled = false; blush.renderOrder = 3;
  const cheeks = [1, -1].map((side) => surfaceToward(geo, dirAt(side * 0.92, -0.2)));
  rig.add(blush);

  /* ----- mouth: a tiny smile and a little "o" ----- */
  const mouthAnchor = surfaceToward(geo, dirAt(0, -0.17));
  const mouth = new THREE.Group(); rig.add(mouth);
  // each is one merged, vertex-coloured mesh (one draw call)
  const painted = (g, hex) => {
    g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
    const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const lipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, emissive: '#ffffff', emissiveIntensity: 0 });
  lipMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.15;');
  };
  const smileCurve = new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((t) => new THREE.Vector3(0, -0.55 * (1 - t * t) + 0.2, t)));
  const caps = [0, 1].map((t) => { const p = smileCurve.getPoint(t); return painted(new THREE.SphereGeometry(0.16, 8, 6).translate(p.x, p.y, p.z), '#d9587e'); });
  const smile = new THREE.Mesh(mergeGeometries([painted(new THREE.TubeGeometry(smileCurve, 16, 0.16, 8, false), '#d9587e'), ...caps]), lipMat);
  // "o": a rounded lip ring around a dark plum mouth with a little tongue
  const oMouth = new THREE.Mesh(mergeGeometries([
    painted(new THREE.TorusGeometry(0.5, 0.2, 8, 20).rotateY(Math.PI / 2), '#d9587e'),
    painted(new THREE.CircleGeometry(0.52, 18).rotateY(Math.PI / 2).translate(-0.06, 0, 0), '#4a1c34'),
    painted(new THREE.CircleGeometry(0.3, 12).scale(1, 0.55, 1).rotateY(Math.PI / 2).translate(-0.04, -0.2, 0), '#d8607f'),
  ]), lipMat);
  mouth.add(smile, oMouth);
  for (const o of [smile, oMouth]) o.raycast = () => {};

  /* ----- mochi nubs ----- */
  const nubDirs = [];
  const NN = 120;
  for (let i = 0; i < NN; i++) { // fibonacci sphere, then keep the ones off the face and tail
    const y = 1 - (i + 0.5) / NN * 2, r = Math.sqrt(1 - y * y), th = i * Math.PI * (3 - Math.sqrt(5));
    const d = new THREE.Vector3(r * Math.cos(th), y, r * Math.sin(th));
    const faceAng = Math.acos(clamp(d.x, -1, 1));
    if (faceAng < 0.95) continue;               // the face
    if (d.x < -0.78) continue;                  // tail stalk
    if (Math.abs(d.y) > 0.93) continue;         // poles look odd with a single nub
    nubDirs.push(d);
  }
  const nubs = nubDirs.map((d) => { const a = surfaceToward(geo, d); return { p: a.p, n: a.n, c: a.c, belly: a.p.y < -0.12 }; });
  const nubMat = new THREE.MeshPhysicalMaterial({ roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.5 });
  nubMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.14;');
  };
  const nubMesh = new THREE.InstancedMesh(nubGeometry(), nubMat, nubs.length);
  nubMesh.frustumCulled = false;
  nubs.forEach((nb, i) => {
    const c = nb.c ? nb.c.clone() : new THREE.Color('#f3829f');
    const hsl = {}; c.getHSL(hsl);
    nubMesh.setColorAt(i, c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), hsl.l * (nb.belly ? 0.985 : 0.97)));
  });
  rig.add(nubMesh);

  /* ----- fins: one instanced fan, rippled in the vertex shader ----- */
  const finGeo = fanGeometry({ L: 1, spread: 0.62, base: 0.32, rays: 7 });
  const NF = 5;
  const aWave = new THREE.InstancedBufferAttribute(new Float32Array(NF * 3), 3);
  finGeo.setAttribute('aWave', aWave);
  const finMat = new THREE.MeshStandardMaterial({ map: finTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false, emissive: '#ffffff', emissiveIntensity: 0 });
  finMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aWave;')
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        float s = uv.x;
        // a travelling ripple from the root to the edge, plus a soft cup (curl)
        transformed.z += aWave.y * sin(aWave.x - 2.6 * s) * pow(s, 1.3) * 0.32;
        transformed.z += aWave.z * s * s * 0.25;
      `);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;');
  };
  const fins = new THREE.InstancedMesh(finGeo, finMat, NF);
  fins.frustumCulled = false; fins.renderOrder = 1;
  rig.add(fins);
  // fin definitions: anchor direction on the body, base orientation (local +x = fin direction,
  // local XY = fin plane), size, and how it moves
  const finDefs = [
    { id: 'pecL', anchor: dirAt(1.42, -0.1), out: 0.0, size: 0.25, side: 1 },
    { id: 'pecR', anchor: dirAt(-1.42, -0.1), out: 0.0, size: 0.25, side: -1 },
    { id: 'tail', size: 0.27 },
    { id: 'dorsal', anchor: dirAt(Math.PI - 0.62, 0.62), size: 0.13 },
    { id: 'anal', anchor: dirAt(Math.PI - 0.62, -0.6), size: 0.11 },
  ];
  for (const f of finDefs) if (f.anchor) { const a = surfaceToward(geo, f.anchor); f.p = a.p; f.n = a.n; }
  // the stalk tip: the rearmost vertex
  {
    const P = geo.attributes.position; let mx = Infinity, bi = 0;
    for (let i = 0; i < P.count; i++) if (P.getX(i) < mx) { mx = P.getX(i); bi = i; }
    finDefs[2].p = new THREE.Vector3(P.getX(bi) + 0.03, P.getY(bi), 0); finDefs[2].n = new THREE.Vector3(-1, 0, 0);
  }

  /* ---------- per-frame ---------- */
  const sc = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const L1 = new THREE.Vector3(-3, 6, 8).normalize(), L2 = new THREE.Vector3(0.9, -0.6, 1).normalize(), V = new THREE.Vector3(0, 0, 1);
  const invQ = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  // a frame whose +Z is n and whose +Y is as close to model-up as possible
  const fy = new THREE.Vector3(), fx = new THREE.Vector3(), fb = new THREE.Matrix4();
  function frameFromNormal(n, out) {
    fy.copy(up).addScaledVector(n, -n.dot(up)); if (fy.lengthSq() < 1e-6) fy.set(1, 0, 0); fy.normalize();
    fx.crossVectors(fy, n);
    fb.makeBasis(fx, fy, n);
    return out.setFromRotationMatrix(fb);
  }
  const gd = new THREE.Vector3(), gp = new THREE.Vector3(), gq = new THREE.Quaternion(), hFill = new THREE.Vector3();

  function update(pose, expr) {
    D.puff = pose.puff; D.gulp = pose.gulp; D.breath = pose.breath;
    U.uPuff.value = pose.puff; U.uGulp.value = pose.gulp; U.uBreath.value = pose.breath;
    const puffK = clamp(pose.puff, 0, 1.1);

    // the view and light directions in the rig's frame (for the eye glints)
    rig.updateWorldMatrix(true, false);
    rig.getWorldQuaternion(invQ).invert();
    const hMain = v3.copy(L1).add(V).normalize().applyQuaternion(invQ);
    hFill.copy(L2).add(V).normalize().applyQuaternion(invQ);

    /* eyes */
    eyes.forEach((E, i) => {
      deform(E.p, E.n, D, tmpP, tmpN);
      const S = sockets[i];
      frameFromNormal(tmpN, S.quat);
      const er = EYE_R * (1 + 0.08 * expr.eyeWide) * (1 - 0.12 * puffK);
      S.pos.copy(tmpP).addScaledVector(tmpN, -er * 0.42);
      // the eyeball turns in its socket toward the gaze target (world point), at most ~0.4 rad
      qb.copy(S.quat);
      if (expr.gaze && expr.gazeAmt > 0.001) {
        v1.copy(expr.gaze); rig.worldToLocal(v1).sub(S.pos).normalize();
        const ang = Math.acos(clamp(v1.dot(tmpN), -1, 1));
        const k = Math.min(1, 0.42 * expr.gazeAmt / Math.max(ang, 1e-4));
        qa.setFromUnitVectors(tmpN, v1); qa.slerp(q.identity(), 1 - k);
        qb.premultiply(qa);
      }
      eyeMesh.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(er)));
      // glints: where the light reflects (half vector), held on the visible cap of the eye
      const glint = (dir, k, size, slot, flat) => {
        gd.copy(dir);
        const cosA = gd.dot(tmpN);
        if (cosA < 0.55) gd.addScaledVector(tmpN, 0.55 - cosA).normalize();
        gp.copy(S.pos).addScaledVector(gd, er * 0.975);
        frameFromNormal(gd, gq);
        const z = size * er * open;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * flat)));
      };
      // glints fade away as the lids cover the eye (they would show through the lid otherwise)
      const open = 1 - smooth(0.35, 0.75, Math.max(expr.lidU, Math.min(1, expr.lidL) * 0.9, (expr.lidL - 0.9) * 2));
      glint(hMain, 0.8, 0.3, i * 2, 0.22);
      glint(hFill, 1, 0.13, i * 2 + 1, 0.3);
      // lids: upper rolls down from behind, lower rolls up; both slightly larger than the eye
      const lr = er * 1.045;
      // open lids hide behind the eye (inside the body); from the first few percent they sit on the
      // top / bottom edge of the visible eye, so a small value is already a visibly heavy lid
      // happy (lidL pushed past 1): the upper lid drops to meet the arch so the eye reads as a clean ^
      const hc = smooth(1.0, 1.25, expr.lidL);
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
      tmpP.addScaledVector(tmpN, 0.006);
      const s = 0.17 * (1 + 0.25 * pose.gulp) * (1 - 0.15 * puffK);
      blush.setMatrixAt(i, m4.compose(tmpP, qa, sc.set(s, s * 0.72, 1)));
    });
    blush.instanceMatrix.needsUpdate = true;
    blushMat.opacity = clamp(expr.blush, 0, 1);

    /* mouth */
    deform(mouthAnchor.p, mouthAnchor.n, D, tmpP, tmpN);
    mouth.position.copy(tmpP).addScaledVector(tmpN, -0.004);
    v1.set(1, 0, 0); qa.setFromUnitVectors(v1, tmpN);
    mouth.quaternion.copy(qa);
    const ms = 0.06 * (1 - 0.35 * puffK);
    mouth.scale.setScalar(ms);
    const o = clamp(expr.mouthO, 0, 1.4), sm = clamp(expr.smile, 0, 1.3);
    oMouth.visible = o > 0.02; smile.visible = sm > 0.02 && o < 0.6;
    oMouth.scale.set(1, 0.35 + 0.55 * o, 0.38 + 0.42 * o + 0.08 * puffK);
    oMouth.position.y = -0.1;
    smile.scale.set(1, 0.6 + 0.5 * sm, (0.5 + 0.6 * sm) * (1 - smooth(0, 0.6, o)));
    smile.position.y = 0.05;

    /* nubs: they stand up as the body puffs */
    const h = 0.016 + 0.05 * smooth(0.15, 1, puffK);
    const rb = 0.026 + 0.012 * puffK;
    nubs.forEach((nb, i) => {
      deform(nb.p, nb.n, D, tmpP, tmpN);
      qa.setFromUnitVectors(up, tmpN);
      tmpP.addScaledVector(tmpN, -0.004);
      nubMesh.setMatrixAt(i, m4.compose(tmpP, qa, sc.set(rb, h * (nb.belly ? 0.8 : 1), rb)));
    });
    nubMesh.instanceMatrix.needsUpdate = true;

    /* fins */
    const t = pose.time, tuck = clamp(pose.finTuck, 0, 1);
    const ph = pose.finPhase;
    finDefs.forEach((f, i) => {
      deform(f.p, f.n, D, tmpP, tmpN);
      let base, flap = 0, wave = 0, amp = 0, curl = 0, size = f.size;
      if (f.id === 'pecL' || f.id === 'pecR') {
        // a paddle behind the cheek, pointing back and a little out, fluttering about its root
        const s = f.side;
        const beat = Math.sin(ph + (s > 0 ? 0 : 0.6) + pose.finSkew * s);
        flap = (0.75 + 0.45 * pose.finAmp * beat) * (1 - tuck) + tuck * 0.06;
        wave = ph * 1 + (s > 0 ? 0 : 0.6); amp = (0.35 + 0.6 * pose.finAmp) * (1 - 0.8 * tuck); curl = 0.2 * s;
        size *= 1 - 0.35 * tuck;
        // root frame: local +x = backward along the body surface, local +y ≈ up, so at flap 0 the
        // fin lies flat on the flank; flap swings it out (about local y)
        v1.set(-1, 0.1, 0); v1.addScaledVector(tmpN, -tmpN.dot(v1)).normalize();
        v2.copy(up).addScaledVector(v1, -v1.dot(up)).normalize();
        v3.crossVectors(v1, v2);
        qa.setFromRotationMatrix(basis.makeBasis(v1, v2, v3));
        qb.setFromAxisAngle(v2.set(0, 1, 0), flap * s);
        base = qa.multiply(qb);
        tmpP.addScaledVector(tmpN, f.out);
      } else if (f.id === 'tail') {
        // the tail fan sways side to side, slower than the fins, trailing the body's turns
        flap = pose.tailSway * (1 - 0.6 * tuck);
        wave = pose.tailPhase; amp = 0.35 + 0.4 * pose.finAmp; curl = 0;
        size *= 1 - 0.3 * tuck;
        qa.setFromAxisAngle(v1.set(0, 1, 0), Math.PI); // local +x → model −X, plane XY
        qb.setFromAxisAngle(v1.set(0, 1, 0), flap);
        base = qa.multiply(qb);
      } else {
        // dorsal / anal: small fans pointing up-back / down-back that scull from side to side
        const dn = f.id === 'anal' ? -1 : 1;
        v1.set(-0.75, 0.66 * dn, 0).normalize();
        v2.set(0, 0, 1);
        v3.crossVectors(v2, v1);
        qa.setFromRotationMatrix(basis.makeBasis(v1, v3, v2));
        qb.setFromAxisAngle(v1.set(0, 1, 0), 0.4 * Math.sin(ph * 0.5 + (dn > 0 ? 0 : 1.6)) * (0.3 + pose.finAmp) * (1 - tuck));
        base = qa.multiply(qb);
        wave = ph * 0.5 + (dn > 0 ? 0 : 1.6); amp = 0.4 * (1 - tuck); curl = 0;
        size *= 1 - 0.5 * tuck;
        tmpP.addScaledVector(tmpN, -0.02);
      }
      fins.setMatrixAt(i, m4.compose(tmpP, base, sc.setScalar(size)));
      aWave.setXYZ(i, wave, amp, curl);
    });
    fins.instanceMatrix.needsUpdate = true; aWave.needsUpdate = true;
    void t;
  }

  // clicks: the body (inflated bounds are handled by raycasting the shell + a puff sphere)
  const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ visible: false }));
  rig.add(pickBall);
  for (const o of [eyeMesh, hl, lids, blush, nubMesh, fins]) o.raycast = () => {};
  bodyMesh.raycast = () => {};
  const setPickPuff = (p) => pickBall.scale.setScalar(1 + 0.25 * p);

  return { root, rig, mouth, pick: pickBall, update: (pose, expr, dt) => { update(pose, expr, dt); setPickPuff(pose.puff); } };
}
