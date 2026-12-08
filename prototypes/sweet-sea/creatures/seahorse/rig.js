// rig.js: the seahorse's look. The sculpted body (head, snout, coronet, stacked-marshmallow trunk)
// plus everything that moves on it: eyes with lids and catch-lights, blush, the little mouth, the
// fluttering dorsal fin, the pectoral fins and the curling marshmallow tail.
//
// Frames
//   body group (local, model units): snout +X, up +Y, left flank +Z; origin = middle of the trunk.
//   index.js sets body.position / rotation (order 'YZX': roll about X, then bow about Z, then yaw)
//   / scale every frame. The tail lives in world space (a rope that trails the body), as a child of
//   `root`, which never moves.
//
// Features are placed on the baked surface with raycasts at load time, so re-sculpting the head
// moves the eyes, cheeks, mouth and fins with it.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

/* ---------- marshmallow surface ---------- */
// Soft, powdery-matte: high roughness, a pale sheen for the dusted look, a little self-glow from the
// paint so pastel never goes muddy in shadow, a lighter rim (light scattering through the edge),
// and a faint sugar-dust speckle that fades out before it can shimmer at small sizes.
export function marshmallow({ color = '#ffffff', vertexColors = true, lid = false } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color, vertexColors, roughness: 0.82, metalness: 0, envMapIntensity: 0.38,
    sheen: 0.3, sheenRoughness: 0.55, sheenColor: new THREE.Color('#ffe4ef'),
  });
  const U = { uGlow: { value: 0.07 }, uRim: { value: 0.3 }, uWarm: { value: new THREE.Color('#ffe8f0') }, uHap: { value: 0 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vMPos;${lid ? '\nvarying float vLidV; attribute float aLash; varying float vLash;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMPos = position;${lid ? '\nvLidV = uv.y; vLash = aLash;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vMPos; uniform float uGlow, uRim, uHap; uniform vec3 uWarm;
        ${lid ? 'varying float vLidV; varying float vLash;' : ''}
        float mmHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // sugar dust: sparse pale specks, faded out where a speck would be smaller than ~2 px
          vec3 q = vMPos * 140.0;
          float sp = mmHash(floor(q));
          float px = fwidth(q.x) + fwidth(q.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.98, 0.97), step(0.93, sp) * 0.22 * (1.0 - smoothstep(0.3, 0.7, px)));
          ${lid ? `// lash line along the moving lid edge
          // (happy: the lower lid's arch carries a full-strength lash and the upper one's fades, so the
          // closed eye reads as a clean ^ rather than a squint)
          float lw = mix(vLash, vLash > 0.9 ? 0.0 : 1.0, uHap);
          float lash = (1.0 - smoothstep(0.05, 0.11, vLidV)) * lw;
          float crease = exp(-pow((vLidV - 0.17) / 0.07, 2.0));
          diffuseColor.rgb *= 1.0 - 0.07 * crease;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.08, 0.16), lash);` : ''}
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.2);
          totalEmissiveRadiance += diffuseColor.rgb * uGlow + uWarm * diffuseColor.rgb * uRim * fres;
        }`);
  };
  m.customProgramCacheKey = () => 'seahorse-marshmallow' + (lid ? '-lid' : '');
  return m;
}

/* ---------- small textures ---------- */
function radialTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- eyes ---------- */
// Dark glossy eyes (no white, toy-like) with a deep plum iris glow low in the eye that shifts with the
// gaze. The pattern lives in eye space (+Z = straight out), so it turns with the eyeball.
function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#1c1430', roughness: 0.3, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.08, envMapIntensity: 0.25 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEye;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = normalize(position);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vEye;').replace('#include <color_fragment>', `#include <color_fragment>
      {
        float c = vEye.z;                       // 1 = centre of the eye
        vec3 deep = vec3(0.025, 0.015, 0.05);
        vec3 iris = vec3(0.16, 0.07, 0.24);     // plum, just lighter than the deep eye
        vec3 glow = vec3(0.55, 0.28, 0.68);     // lilac light pooled low in the iris
        float ir = smoothstep(0.7, 0.86, c) * (1.0 - smoothstep(0.95, 0.985, c));
        float low = smoothstep(-0.05, -0.55, vEye.y) * smoothstep(0.66, 0.84, c);
        vec3 col = mix(deep, iris, ir * 0.7);
        col = mix(col, glow, low * 0.6);
        col *= 0.6 + 0.4 * smoothstep(0.55, 0.72, c); // a dark limbus round the edge of the eye
        diffuseColor.rgb = col;
      }`);
  };
  m.customProgramCacheKey = () => 'seahorse-eye-2';
  return m;
}

/* ---------- fins ---------- */
// Membranes are a uv grid; the vertex shader builds the shape and the flutter (a wave that runs
// along the fin, bigger toward the free edge) and rebuilds the normal from the deformed surface.
const FIN_COMMON = /* glsl */`
uniform float uPhase, uAmp, uTime;
uniform vec3 uB0, uB1, uB2, uOut0, uOut1, uOut2;   // dorsal: base curve and outward directions
uniform float uH, uRays;
uniform vec3 uP, uDA, uDB, uN;                       // pectoral: pivot, fan axes, surface normal
uniform float uLen, uSpread;
attribute float aSide;
varying vec2 vFin;
vec3 bez(vec3 a, vec3 b, vec3 c, float t) { float s = 1.0 - t; return s * s * a + 2.0 * s * t * b + t * t * c; }
vec3 finPos(vec2 q) {
  float u = q.x, v = q.y;
#ifdef DORSAL
  vec3 base = bez(uB0, uB1, uB2, u);
  vec3 o = normalize(bez(uOut0, uOut1, uOut2, u));
  float h = uH * pow(sin(3.14159 * mix(0.04, 0.98, u)), 0.55) * (1.0 + 0.12 * (1.0 - u));
  h *= 1.0 - 0.07 * (0.5 - 0.5 * cos(6.28318 * uRays * u));   // soft scallops between the rays
  vec3 p = base + o * h * v;
  // flutter: a wave running from the top of the fin to the bottom, growing toward the edge
  float w = sin(6.28318 * (1.6 * u - uPhase)) + 0.35 * sin(6.28318 * (3.1 * u - 1.7 * uPhase) + 1.3);
  p.z += uAmp * pow(v, 1.3) * w * (h / uH);
  p.z += 0.012 * v * sin(uTime * 1.3);
  return p;
#else
  float a = mix(-uSpread, uSpread, u);
  vec3 d = uDA * cos(a) + uDB * sin(a);
  float len = uLen * (0.78 + 0.22 * cos(a * 1.6)) * (1.0 - 0.06 * (0.5 - 0.5 * cos(6.28318 * 5.0 * u)));
  vec3 p = uP + d * len * v;
  float w = sin(6.28318 * (1.2 * u - uPhase * 1.15) + 0.8);
  p += uN * (0.25 * len * v + uAmp * pow(v, 1.2) * w);
  p.z *= aSide;
  return p;
#endif
}`;
function finMaterial(dorsal, U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.5, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    sheen: 0, envMapIntensity: 0.25,
  });
  m.forceSinglePass = true;
  m.defines = dorsal ? { DORSAL: '' } : {};
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + FIN_COMMON)
      .replace('#include <beginnormal_vertex>', `
        vec3 fP = finPos(uv);
        vec3 fU = finPos(uv + vec2(0.004, 0.0)) - finPos(uv - vec2(0.004, 0.0));
        vec3 fV = finPos(uv + vec2(0.0, 0.01)) - fP;
        vec3 objectNormal = normalize(cross(fU, fV));
        ${dorsal ? '' : 'objectNormal *= aSide;'}
        vFin = uv;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = fP;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFin; uniform float uRays; uniform vec3 uFinA, uFinB, uFinRay; uniform float uFinAlpha;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float u = vFin.x, v = vFin.y;
          float rays = ${dorsal ? 'uRays' : '5.0'};
          float rd = abs(fract(u * rays + 0.5) - 0.5) / max(fwidth(u * rays), 1e-4);
          float ray = (1.0 - smoothstep(0.6, 1.6, rd)) * smoothstep(0.02, 0.15, v) * (1.0 - smoothstep(0.85, 1.0, v));
          vec3 col = mix(uFinA, uFinB, smoothstep(0.1, 1.0, v));
          col = mix(col, uFinRay, ray * 0.45);
          float rim = smoothstep(0.82, 1.0, v);
          col = mix(col, vec3(1.0), rim * 0.2);
          diffuseColor.rgb = col;
          diffuseColor.a = uFinAlpha * (0.6 + 0.2 * v + 0.3 * ray + 0.2 * rim) * smoothstep(0.0, 0.06, v);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.3;');
  };
  m.customProgramCacheKey = () => 'seahorse-fin-' + (dorsal ? 'd' : 'p');
  return m;
}
function gridGeometry(nu, nv, sides = 1) {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv); // only the uv grid is used
  if (sides === 1) { g.setAttribute('aSide', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1)); return g; }
  const n = g.attributes.position.count, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), side = new Float32Array(n * 2), idx = [];
  for (let s = 0; s < 2; s++) {
    pos.set(g.attributes.position.array, s * n * 3); uv.set(g.attributes.uv.array, s * n * 2); side.fill(s ? -1 : 1, s * n, (s + 1) * n);
    for (let i = 0; i < g.index.count; i += 3) {
      const a = g.index.getX(i) + s * n, b = g.index.getX(i + 1) + s * n, c = g.index.getX(i + 2) + s * n;
      if (s) idx.push(a, c, b); else idx.push(a, b, c);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); out.setIndex(idx);
  return out;
}

/* ---------- tail ---------- */
// One marshmallow puck (a lathe with softly rounded edges, axis +Y, height 1, radius 1), shaded a
// touch deeper toward its rims so the stack shows soft creases.
function puckGeometry() {
  const pts = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = -Math.PI / 2 + Math.PI * i / N;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push(new THREE.Vector2(Math.max(1e-3, Math.pow(c, 0.42)), 0.5 * Math.sign(s) * Math.pow(Math.abs(s), 0.75)));
  }
  const g = new THREE.LatheGeometry(pts, 22);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = 1 - 0.13 * smooth(0.22, 0.5, Math.abs(p.getY(i)));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/* ---------- surface probing ---------- */
function prober(mesh) {
  const ray = new THREE.Raycaster();
  ray.firstHitOnly = true;
  const mat = mesh.material; mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const restore = () => { mesh.material = mat; };
  // hit the surface coming from `from` toward `to` (local frame of the mesh, which sits at identity)
  function hit(from, to) {
    const d = to.clone().sub(from).normalize();
    ray.set(from, d); ray.far = 5;
    const h = ray.intersectObject(mesh, false)[0];
    if (!h) return null;
    const n = h.face.normal.clone();
    if (n.dot(d) > 0) n.negate();
    return { p: h.point.clone(), n };
  }
  return { hit, restore };
}
// nearest vertex colour (linear) to a point, for lids that match the skin around the eye
function colourNear(geo, p) {
  const P = geo.attributes.position, C = geo.attributes.color;
  let best = 0, bd = Infinity;
  for (let i = 0; i < P.count; i++) { const d = (P.getX(i) - p.x) ** 2 + (P.getY(i) - p.y) ** 2 + (P.getZ(i) - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
  if (!C) return new THREE.Color('#ffb8cf');
  return new THREE.Color(C.getX(best), C.getY(best), C.getZ(best)); // linear, as three keeps colours
}

export const TAIL_BASE = new THREE.Vector3(-0.1, -0.285, 0);
const TAIL_DIR = new THREE.Vector3(-0.42, -1, 0).normalize();
const TAIL_N = 14;
// the whole seahorse (body and tail) is drawn this much larger than the sculpt; keeps the chubby
// silhouette readable next to the other residents at the default size
export const BODY_K = 1.12;

/**
 * @param {THREE.Mesh} bodyMesh baked body (vertex colours)
 * @returns rig: { root, body, snoutTip (local), headPoint (local), update(dt, pose, ctx) }
 */
export function makeRig(bodyMesh) {
  const root = new THREE.Group(); root.name = 'seahorse';
  const body = new THREE.Group(); body.rotation.order = 'YZX';
  root.add(body);
  const geo = bodyMesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const probe = prober(bodyMesh);
  bodyMesh.updateMatrixWorld();

  /* eyes */
  const HEAD = new THREE.Vector3(0.0, 0.39, 0);
  const EYE_R = 0.07;
  const eyes = [1, -1].map((side) => {
    const az = THREE.MathUtils.degToRad(44), el = THREE.MathUtils.degToRad(11);
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), side * Math.cos(el) * Math.sin(az));
    const h = probe.hit(HEAD.clone().addScaledVector(dir, 0.6), HEAD) ?? { p: HEAD.clone().addScaledVector(dir, 0.19), n: dir.clone() };
    const f = h.n.clone().lerp(dir, 0.35).normalize();
    const c = h.p.clone().addScaledVector(f, -0.028);
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(f, -f.y).normalize();
    const right = new THREE.Vector3().crossVectors(up, f).normalize();
    const frame = new THREE.Matrix4().makeBasis(right, up, f).setPosition(c);
    return { side, c, f, up, right, frame, skin: colourNear(geo, h.p), gx: 0, gy: 0 };
  });
  /* cheeks, mouth, fins: probe now, before the body gets its real material back */
  const cheeks = [1, -1].map((side) => {
    const from = new THREE.Vector3(0.16, 0.27, side * 0.6), to = new THREE.Vector3(0.06, 0.29, 0);
    return probe.hit(from, to) ?? { p: new THREE.Vector3(0.1, 0.28, side * 0.16), n: new THREE.Vector3(0, 0, side) };
  });
  const snoutTip = (probe.hit(new THREE.Vector3(0.8, 0.29, 0), new THREE.Vector3(0.2, 0.29, 0))?.p ?? new THREE.Vector3(0.365, 0.29, 0)).clone();
  const mouthPts = [];
  for (let i = 0; i <= 10; i++) {
    const z = (i / 10 - 0.5) * 0.075;
    const y = 0.262 + 9 * z * z;
    const h = probe.hit(new THREE.Vector3(0.8, y, z), new THREE.Vector3(0.1, y, z * 0.6));
    if (h) mouthPts.push(h.p.addScaledVector(h.n, 0.002));
  }
  const back = [0.19, 0.03, -0.13].map((y) => probe.hit(new THREE.Vector3(-0.8, y, 0), new THREE.Vector3(0.05, y, 0)) ?? { p: new THREE.Vector3(-0.17, y, 0), n: new THREE.Vector3(-1, 0, 0) });
  const gill = probe.hit(new THREE.Vector3(-0.1, 0.27, 0.7), new THREE.Vector3(-0.06, 0.27, 0)) ?? { p: new THREE.Vector3(-0.08, 0.27, 0.15), n: new THREE.Vector3(0, 0, 1) };
  probe.restore();

  /* body */
  const bodyMat = marshmallow();
  bodyMesh.material = bodyMat;
  body.add(bodyMesh);

  const eyeGeo = new THREE.SphereGeometry(1, 28, 18);
  const eyeballs = new THREE.InstancedMesh(eyeGeo, eyeMaterial(), 2);
  eyeballs.frustumCulled = false;
  body.add(eyeballs);
  // lids: hemispheres (pole +Y) in the skin colour around the eye; 0,1 upper (with a lash line), 2,3 lower
  const lidGeo = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  lidGeo.setAttribute('aLash', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 0.55, 0.55]), 1));
  const lidMat = marshmallow({ vertexColors: false, lid: true });
  lidMat.color.copy(eyes[0].skin).multiplyScalar(1.0);
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false;
  body.add(lids);
  // catch-lights: a big soft one and a small one per eye, always toward the key light
  const hlTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.62, 'rgba(255,255,255,1)'], [0.8, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]);
  const hl = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: hlTex, transparent: true, depthWrite: false, toneMapped: false }), 4);
  hl.frustumCulled = false; hl.renderOrder = 3;
  body.add(hl);
  // blush
  const blushTex = radialTex([[0, 'rgba(255,255,255,0.95)'], [0.45, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTex, color: '#ff6a9c', transparent: true, depthWrite: false, opacity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const blush = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 24), blushMat, 2);
  blush.frustumCulled = false; blush.renderOrder = 2;
  const q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  cheeks.forEach((h, i) => {
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.n);
    blush.setMatrixAt(i, m4.compose(h.p.clone().addScaledVector(h.n, 0.004), q, s3.set(0.12, 0.09, 1)));
  });
  body.add(blush);
  // mouth: a tiny smile at the snout tip, and an "o" for slurping
  const mouthMat = new THREE.MeshStandardMaterial({ color: '#8a3a5c', roughness: 0.5 });
  const smile = mouthPts.length > 3 ? new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mouthPts), 16, 0.0065, 6, false), mouthMat) : new THREE.Object3D();
  body.add(smile);
  const oMouth = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.008, 8, 20), mouthMat);
  oMouth.position.copy(snoutTip).add(new THREE.Vector3(0.004, -0.008, 0)); oMouth.rotation.y = Math.PI / 2; oMouth.scale.setScalar(0.001);
  body.add(oMouth);

  /* fins */
  const outOf = (h) => new THREE.Vector3(h.n.x - 0.25, h.n.y * 0.4 + 0.3, 0).normalize();
  const DU = {
    uPhase: { value: 0 }, uAmp: { value: 0.03 }, uTime: { value: 0 },
    uB0: { value: back[0].p.clone().addScaledVector(back[0].n, -0.025) }, uB1: { value: back[1].p.clone().addScaledVector(back[1].n, -0.035) }, uB2: { value: back[2].p.clone().addScaledVector(back[2].n, -0.025) },
    uOut0: { value: outOf(back[0]) }, uOut1: { value: outOf(back[1]) }, uOut2: { value: outOf(back[2]).add(new THREE.Vector3(0, -0.15, 0)).normalize() },
    uH: { value: 0.23 }, uRays: { value: 7 },
    uP: { value: new THREE.Vector3() }, uDA: { value: new THREE.Vector3() }, uDB: { value: new THREE.Vector3() }, uN: { value: new THREE.Vector3() }, uLen: { value: 0 }, uSpread: { value: 0 },
    uFinA: { value: new THREE.Color('#4fd1bd') }, uFinB: { value: new THREE.Color('#a17fff') }, uFinRay: { value: new THREE.Color('#e9fffb') }, uFinAlpha: { value: 0.9 },
  };
  // the middle control point is the curve's control, not a point on it: push it out so the base hugs the back
  DU.uB1.value.multiplyScalar(2).sub(DU.uB0.value.clone().add(DU.uB2.value).multiplyScalar(0.5));
  const dorsal = new THREE.Mesh(gridGeometry(36, 8), finMaterial(true, DU));
  dorsal.frustumCulled = false; dorsal.renderOrder = 1;
  body.add(dorsal);
  const gn = gill.n.clone(); gn.z = Math.abs(gn.z);
  const PU = {
    ...DU,
    uPhase: { value: 0 }, uAmp: { value: 0.02 },
    uP: { value: gill.p.clone().addScaledVector(gn, -0.01) },
    uDA: { value: new THREE.Vector3(-0.75, 0.35, 0.25).normalize() }, uDB: { value: new THREE.Vector3(0.25, 0.9, 0).normalize() },
    uN: { value: gn }, uLen: { value: 0.105 }, uSpread: { value: 0.75 },
    uFinA: { value: new THREE.Color('#5ad3c1') }, uFinB: { value: new THREE.Color('#a98bff') }, uFinAlpha: { value: 0.9 },
  };
  const pectoral = new THREE.Mesh(gridGeometry(14, 5, 2), finMaterial(false, PU));
  pectoral.frustumCulled = false; pectoral.renderOrder = 1;
  body.add(pectoral);

  /* tail: a rope of marshmallow pucks in world space */
  const tailMat = marshmallow();
  const tail = new THREE.InstancedMesh(puckGeometry(), tailMat, TAIL_N);
  tail.frustumCulled = false;
  const TAIL_COL = ['#cf92ee', '#c193f6', '#b394fb', '#a898ff', '#a09eff', '#9ca8ff'];
  const tc = new THREE.Color(), tc2 = new THREE.Color();
  const segL = [], segR = [];
  for (let i = 0; i < TAIL_N; i++) {
    const x = i / (TAIL_N - 1);
    segL.push(0.048 * (1 - 0.45 * x));
    segR.push(0.1 * (1 - 0.68 * Math.pow(x, 0.85)));
    const f = x * (TAIL_COL.length - 1), k = Math.floor(f);
    tc.set(TAIL_COL[k]).lerp(tc2.set(TAIL_COL[Math.min(k + 1, TAIL_COL.length - 1)]), f - k);
    tail.setColorAt(i, tc);
  }
  root.add(tail);
  const J = Array.from({ length: TAIL_N + 1 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: new THREE.Vector3() }));
  let tailInit = false;

  /* state */
  const blink = { next: rand(1, 3), t: -1, dur: [0.07, 0.04, 0.17], queue: 0, gap: 0 };
  let lidU = 0, lidL = 0, mouthO = 0;
  const tmpQ = new THREE.Quaternion(), invQ = new THREE.Quaternion(), e = new THREE.Euler();
  const L = new THREE.Vector3(-0.42, 0.55, 1).normalize(), Lsmall = new THREE.Vector3(0.38, -0.3, 1).normalize();
  const camL = new THREE.Vector3(), scrL = new THREE.Vector3(), cdir = new THREE.Vector3(), tBase = new THREE.Vector3(), d2 = new THREE.Vector3(), pt = new THREE.Vector3(), bodyM = new THREE.Matrix4();

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0;
    blink.dur = kind === 'slow' ? [0.22, 0.18, 0.5] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
    if (kind === 'double') blink.queue = 1;
  }
  function blinkValue(dt) {
    if (blink.gap > 0) { blink.gap -= dt; if (blink.gap <= 0) blink.t = 0; }
    if (blink.t < 0) return 0;
    blink.t += dt;
    const [c, h, o] = blink.dur;
    let v;
    if (blink.t < c) { const x = blink.t / c; v = x * x; }
    else if (blink.t < c + h) v = 1;
    else if (blink.t < c + h + o) { const x = (blink.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); }
    else { v = 0; blink.t = -1; if (blink.queue) { blink.queue = 0; blink.gap = rand(0.06, 0.12); } }
    return v;
  }

  /**
   * pose: brain state S; ctx: { dt, time, size, gaze: Vector3|null (world point to look at),
   *   wrapAxis: {x, z, r} (world stick), events }
   */
  function update(dt, S, ctx) {
    const Z = ctx.size * BODY_K; // the sculpt is drawn a touch larger than its model units so it reads at desktop scale
    body.position.copy(S.pos); body.position.y += S.bob;
    body.rotation.set(S.roll, S.yaw, S.bow);
    const side = 1 / Math.sqrt(S.squash);
    body.scale.set(Z * side, Z * S.squash, Z * side);
    body.updateMatrixWorld(true);
    bodyM.copy(body.matrixWorld);
    body.getWorldQuaternion(invQ).invert();
    camL.set(0, 0, 1).applyQuaternion(invQ);

    /* events → face */
    for (const ev of ctx.events) {
      if (ev.type === 'state' && (ev.state === 'launch' || ev.state === 'chase')) startBlink('quick');
      if (ev.type === 'touchdown' && Math.random() < 0.8) startBlink();
      if (ev.type === 'slurp') mouthO = 1;
    }

    /* blinking and lids */
    blink.next -= dt;
    if (blink.next <= 0) {
      const sleepy = S.drowsy > 0.5 || S.asleep > 0.3;
      startBlink(sleepy ? 'slow' : Math.random() < 0.16 ? 'double' : 'normal');
      blink.next = S.asleep > 0.6 ? rand(6, 10) : sleepy ? rand(3, 6) : Math.exp(rand(Math.log(1.8), Math.log(5.5)));
    }
    const b = blinkValue(dt);
    const hap = S.happyAge < 1.5 ? smooth(0, 0.12, S.happyAge) * (1 - smooth(1.1, 1.5, S.happyAge)) : 0;
    // upper lid: 0 open .. 1 closed; lower lid rises for happy (^ ^) and when fully asleep
    const restU = clamp(S.drowsy * 0.4 + S.asleep * 0.75 + (S.sub === 'bow' ? 0.18 : 0), 0, 1);
    lidU = damp(lidU, Math.max(restU, hap * 0.05), 6, dt);
    const upper = Math.max(lidU, b, hap * 0.68); // happy: the upper lid comes down to meet the arch
    lidL = damp(lidL, Math.max(hap, S.asleep * 0.6), 10, dt);
    const alpha = THREE.MathUtils.lerp(70, -12, upper) * Math.PI / 180;            // upper lid covers φ > α
    const beta = (THREE.MathUtils.lerp(62, 2, lidL) - 14 * hap) * Math.PI / 180;
    lidMat.userData.U.uHap.value = hap;              // lower lid covers φ < -β
    const betaC = Math.max(beta, -alpha + 0.02);                                     // they meet, never cross

    /* gaze */
    let gx = 0, gy = 0;
    if (ctx.gaze) {
      body.worldToLocal(v3.copy(ctx.gaze));
      for (const E of eyes) {
        d2.copy(v3).sub(E.c).normalize();
        E.tx = clamp(Math.atan2(d2.dot(E.right), d2.dot(E.f)), -0.3, 0.3);
        E.ty = clamp(Math.atan2(d2.dot(E.up), d2.dot(E.f)), -0.25, 0.25);
      }
    } else for (const E of eyes) { E.tx = 0.08 * Math.sin(ctx.time * 0.37 + E.side); E.ty = -0.04; }
    eyes.forEach((E, i) => {
      E.gx = damp(E.gx, E.tx * (1 - S.asleep), 12, dt); E.gy = damp(E.gy, E.ty * (1 - S.asleep), 12, dt);
      m4.compose(v3.set(0, 0, 0), tmpQ.setFromEuler(e.set(-E.gy, E.gx, 0)), s3.setScalar(EYE_R));
      eyeballs.setMatrixAt(i, m4.premultiply(E.frame));
      m4.compose(v3.set(0, 0, 0), tmpQ.setFromEuler(e.set(-alpha, 0, 0)), s3.setScalar(EYE_R * 1.07));
      lids.setMatrixAt(i, m4.premultiply(E.frame));
      m4.compose(v3.set(0, 0, 0), tmpQ.setFromEuler(e.set(Math.PI + betaC, 0, 0)), s3.setScalar(EYE_R * 1.065));
      lids.setMatrixAt(i + 2, m4.premultiply(E.frame));
      // catch-lights: fixed toward the light, so they stay put while the head turns
      [[L, 0.05], [Lsmall, 0.02]].forEach(([dir, sz], k) => {
        const dl = v3.copy(dir).applyQuaternion(invQ);            // light direction in body space
        const fy = dl.dot(E.up), ff = dl.dot(E.f);
        const phi = Math.atan2(fy, Math.max(1e-3, ff));
        const vis = smooth(0.3, 0.55, ff) * (1 - smooth(alpha - 0.25, alpha + 0.05, phi)) * (1 - smooth(-betaC + 0.05, -betaC - 0.25, phi));
        // sit on the eyeball where the light glints, nudged toward the camera so the flat sprite
        // never cuts into the curved eye
        const p = pt.copy(E.c).addScaledVector(dl, EYE_R).addScaledVector(camL, EYE_R * 0.35);
        m4.compose(p, invQ, s3.set(sz * vis, sz * vis * 0.86, 1));
        hl.setMatrixAt(i * 2 + k, m4);
      });
    });
    eyeballs.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true; hl.instanceMatrix.needsUpdate = true;

    /* blush, mouth */
    blushMat.opacity = 0.3 + 0.7 * S.blush;
    bodyMat.userData.U.uGlow.value = 0.07 + 0.05 * S.blush;
    mouthO = damp(mouthO, 0, 2.2, dt);
    const o = smooth(0.05, 0.4, mouthO);
    oMouth.scale.setScalar(Math.max(0.001, o));
    smile.scale.setScalar(Math.max(0.001, 1 - o));
    smile.visible = o < 0.95;

    /* fins */
    DU.uPhase.value = S.finPhase; DU.uTime.value = ctx.time;
    DU.uAmp.value = 0.012 + 0.03 * S.fin;
    PU.uPhase.value = S.finPhase * 0.8 + 0.3; PU.uTime.value = ctx.time;
    PU.uAmp.value = 0.006 + 0.022 * S.fin;

    /* tail */
    tBase.copy(TAIL_BASE).applyMatrix4(bodyM);
    // the free pose, in body space: hangs down and back, curling forward toward the belly
    const targets = [];
    {
      // the curl bends toward the belly; seen in 3/4 that plane points at the camera and the curl
      // foreshortens away, so it is turned partly toward the screen (more so the more side-on it is)
      scrL.set(Math.sign(S.F || 1), 0, 0).applyQuaternion(invQ); scrL.y = 0; scrL.normalize();
      cdir.set(1, 0, 0).lerp(scrL, 0.65 * Math.min(1, Math.abs(S.F))).normalize();
      let u = 0, y = 0, du = TAIL_DIR.x, dy = TAIL_DIR.y;
      targets.push(tBase.clone());
      for (let i = 0; i < TAIL_N; i++) {
        const x = i / (TAIL_N - 1);
        const a = S.curl * (0.1 + 0.72 * Math.pow(x, 1.3)) + 0.05 * Math.sin(ctx.time * 1.1 - i * 0.45) * x;
        const c = Math.cos(a), sn = Math.sin(a);
        [du, dy] = [du * c - dy * sn, du * sn + dy * c];
        u += du * segL[i]; y += dy * segL[i];
        const p = new THREE.Vector3().copy(TAIL_BASE).addScaledVector(cdir, u);
        p.y += y; p.z += 0.02 * Math.sin(ctx.time * 0.8 + i * 0.3) * x;
        targets.push(p.applyMatrix4(bodyM));
      }
    }
    // wrapped round the stick: a helix that starts where the tail leaves the body (right beside the
    // stick) and coils round it, passing in front first, and down
    if (S.wrap > 0.001 && ctx.wrapAxis) {
      const A = ctx.wrapAxis;
      const th0 = Math.atan2(tBase.z - A.z, tBase.x - A.x);
      let th = th0;
      for (let i = 1; i <= TAIL_N; i++) {
        const R = A.r + segR[i - 1] * Z * 0.9;
        th += segL[i - 1] * Z / R * 0.95;
        pt.set(A.x + Math.cos(th) * R, tBase.y - (th - th0) * 0.036 * Z - 0.02 * Z, A.z + Math.sin(th) * R);
        targets[i].lerp(pt, S.wrap * smooth(0, 0.25, i / TAIL_N));
      }
    }
    if (!tailInit) { J.forEach((j, i) => { j.p.copy(targets[i]); j.v.set(0, 0, 0); }); tailInit = true; }
    J[0].p.copy(tBase);
    const h = Math.min(dt, 1 / 30);
    for (let i = 1; i <= TAIL_N; i++) {
      const j = J[i];
      const k = 140 - 70 * (i / TAIL_N), c = 2 * Math.sqrt(k) * 0.7;
      j.v.addScaledVector(d2.copy(targets[i]).sub(j.p), k * h).multiplyScalar(Math.exp(-c * h));
      j.p.addScaledVector(j.v, h);
    }
    for (let it = 0; it < 2; it++) for (let i = 1; i <= TAIL_N; i++) {
      const a = J[i - 1].p, bb = J[i].p, Lw = segL[i - 1] * Z;
      d2.copy(bb).sub(a); const len = d2.length() || 1e-6;
      bb.copy(a).addScaledVector(d2, Lw / len);
    }
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < TAIL_N; i++) {
      const a = J[i].p, bb = J[i + 1].p;
      d2.copy(bb).sub(a).normalize();
      tmpQ.setFromUnitVectors(up, d2);
      pt.copy(a).add(bb).multiplyScalar(0.5);
      m4.compose(pt, tmpQ, s3.set(segR[i] * Z, segL[i] * Z * 1.45, segR[i] * Z));
      tail.setMatrixAt(i, m4);
    }
    tail.instanceMatrix.needsUpdate = true;
    tail.boundingSphere = null; // recomputed lazily for picking
  }

  return {
    root, body, tail, update,
    snoutTip, headPoint: HEAD.clone().add(new THREE.Vector3(0.05, 0.02, 0)),
    worldOf: (local, out = new THREE.Vector3()) => out.copy(local).applyMatrix4(body.matrixWorld),
    tailBase: TAIL_BASE,
  };
}
