// rig.js: the candy clownfish's body and everything that rides on it.
// The body is a Forge sculpt (one plain colour). Its material paints the candy look in the fragment
// shader from the rest-pose position: tangerine top fading to a peach belly, three creamy bands with
// soft chocolate outlines (like a striped hard candy), and blush on the cheeks. The vertex shader bends
// the rear half sideways (uBend) for the wiggly swimming; bendZ() is its JS twin so the fins follow.
// Fins are thin procedural sheets (one mesh, rebuilt on the CPU every frame): rounded tail, a dorsal
// with a soft notch, anal, pelvic and the two rowing pectorals, all with cream and brown-tipped edges.
// Eyes are glossy spheres with two lids each (instanced), glints that follow the light, and a mouth
// (a little smile tube plus an open-mouth oval for nibbling and laughing).
//
// Model frame: nose +X, up +Y, left flank +Z, body centre at the origin, sculpt units; the rig scales
// everything by K so the body is ~0.9 long at size 1.
//
// makeRig(bodyMesh) → { root, rig, update(pose, expr) }
//   root   position + global size (index.js)
//   rig    yaw / pitch / roll + squash (index.js)
//   pose = { time, bend, tailFlick, tailPhase, finPhase, finAmp, finOut, dorsalWave }
//   expr = { lidU, lidL, mouthO, smile }  lidL > 1 rolls the lower lid up into a happy ∩
import * as THREE from 'three';

export const K = 0.42;
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- the shared rear bend (GLSL and JS twin) ---------- */
const BEND_GLSL = /* glsl */`
uniform float uBend;
float bendW(float x) { float d = max(0.0, -x - 0.05); return d * d * 0.9; }`;
export const bendW = (x) => { const d = Math.max(0, -x - 0.05); return d * d * 0.9; };

function bodyMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.42, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.32,
    sheen: 0.15, sheenColor: new THREE.Color('#ffe2c8'), sheenRoughness: 0.6, envMapIntensity: 0.55,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBend = U.uBend;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + BEND_GLSL + '\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\ntransformed.z += uBend * bendW(position.x);')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ float d = max(0.0, -position.x - 0.05); objectNormal.x += uBend * 1.8 * d * objectNormal.z; objectNormal = normalize(objectNormal); }');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest;
// one candy band: x(centre) curves forward at mid-height; returns (cream, outline)
vec2 band(vec3 p, float x0, float hw, float curve, float ow) {
  float c = x0 - curve * p.y * p.y;
  float d = abs(p.x - c) - hw;
  float aa = max(fwidth(p.x) * 1.2, 0.004);
  float cream = 1.0 - smoothstep(-aa, aa, d);
  float line = 1.0 - smoothstep(ow * 0.5 - aa, ow * 0.5 + aa, abs(d));
  return vec2(cream, line);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 p = vRest;
  vec3 top = pow(vec3(1.0, 0.43, 0.13), vec3(2.2)), low = pow(vec3(1.0, 0.68, 0.40), vec3(2.2));
  vec3 col = mix(low, top, smoothstep(-0.45, 0.35, p.y));
  col = mix(col, pow(vec3(1.0, 0.52, 0.22), vec3(2.2)), smoothstep(-0.6, -1.0, p.x) * 0.5); // warmer stalk
  vec3 cream = pow(vec3(1.0, 0.965, 0.91), vec3(2.2)), choc = pow(vec3(0.47, 0.27, 0.19), vec3(2.2));
  vec2 b1 = band(p, 0.36, 0.085, 0.6, 0.055);
  vec2 b2 = band(p, -0.34, 0.125, 0.45, 0.06);
  vec2 b3 = band(p, -0.88, 0.045, 0.0, 0.045);
  float cr = max(b1.x, max(b2.x, b3.x)), ln = max(b1.y, max(b2.y, b3.y));
  // creamy bands catch a faint warm tint at their bottom (they wrap the belly)
  vec3 crc = mix(cream, pow(vec3(1.0, 0.9, 0.82), vec3(2.2)), smoothstep(0.0, -0.5, p.y));
  col = mix(col, crc, cr);
  col = mix(col, choc, ln * 0.85);
  // blush
  vec3 cz = vec3(0.62, -0.17, 0.36 * sign(p.z + 1e-4));
  float bl = exp(-dot(p - cz, p - cz) / 0.016);
  col = mix(col, pow(vec3(1.0, 0.42, 0.5), vec3(2.2)), bl * 0.7);
  diffuseColor.rgb = col;
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.04;');
  };
  m.customProgramCacheKey = () => 'clownfish-body';
  return m;
}

/* ---------- surface anchors ---------- */
// the body vertex furthest along `dir` as seen from `c`
function surfaceFrom(geo, c, dir) {
  const P = geo.attributes.position, N = geo.attributes.normal;
  let best = -2, bi = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).sub(c);
    const d = v.dot(dir) / Math.max(v.length(), 1e-6) + v.length() * 1e-3;
    if (d > best) { best = d; bi = i; }
  }
  return { p: new THREE.Vector3().fromBufferAttribute(P, bi), n: new THREE.Vector3().fromBufferAttribute(N, bi) };
}
// highest / lowest body point near a given x on the mid-plane (fin roots)
function profileY(geo) {
  const P = geo.attributes.position, bins = 64, x0 = -1.15, x1 = 1.1;
  const hi = new Float32Array(bins).fill(-9), lo = new Float32Array(bins).fill(9);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (Math.abs(z) > 0.06) continue;
    const b = Math.round((x - x0) / (x1 - x0) * (bins - 1));
    if (b < 0 || b >= bins) continue;
    hi[b] = Math.max(hi[b], y); lo[b] = Math.min(lo[b], y);
  }
  const at = (arr, x) => { const f = clamp((x - x0) / (x1 - x0) * (bins - 1), 0, bins - 1); const i = Math.floor(f), j = Math.min(bins - 1, i + 1); return arr[i] + (arr[j] - arr[i]) * (f - i); };
  return { top: (x) => at(hi, x), bottom: (x) => at(lo, x) };
}
const frameFromNormal = (n, q) => {
  // +Z along n, +Y as close to world up as possible
  const z = n.clone().normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
  return q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
};

function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 28, 18);
  g.rotateX(Math.PI / 2); // poles on ±Z: the rings centre on the pupil
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#1a0f12'), iris = new THREE.Color('#3d2421'), low = new THREE.Color('#8a5a3c'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i), ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.4, 0.78, ang));
    c.lerp(low, smooth(0.1, 0.75, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.7); // warm glow low in the lens
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/* ---------- fins ---------- */
// Each fin is a grid (rows across the root, cols outward). place(fin, out) fills positions for the
// current pose; colours are fixed: tangerine root → peach → a cream line → soft chocolate tip.
const FIN_COLS = 6;
function finColor(s, c) {
  const root = new THREE.Color('#ff7a2e'), mid = new THREE.Color('#ff9a4e'), cream = new THREE.Color('#fff4e6'), tip = new THREE.Color('#8f5a45');
  c.copy(root).lerp(mid, smooth(0, 0.6, s));
  c.lerp(cream, smooth(0.6, 0.7, s) * (1 - smooth(0.74, 0.82, s)) * 0.9);
  c.lerp(tip, smooth(0.78, 0.9, s) * 0.9);
  return c;
}

export function makeRig(bodyMesh) {
  const root = new THREE.Group(); root.name = 'clownfish';
  const rig = new THREE.Group(); rig.rotation.order = 'YZX';
  root.add(rig);
  const inner = new THREE.Group(); inner.scale.setScalar(K); // sculpt units below this
  rig.add(inner);
  const geo = bodyMesh.geometry;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const U = { uBend: { value: 0 } };
  bodyMesh.material = bodyMaterial(U);
  bodyMesh.position.set(0, 0, 0); bodyMesh.rotation.set(0, 0, 0); bodyMesh.scale.setScalar(1);
  bodyMesh.frustumCulled = false;
  inner.add(bodyMesh);
  const prof = profileY(geo);

  /* ----- fins ----- */
  const fins = [];
  // tail: a rounded fan behind the stalk
  fins.push({ kind: 'tail', rows: 11, root: (t) => new THREE.Vector3(-0.95, 0.04 + t * 0.1, 0), len: (t) => 0.5 * (1 - 0.12 * t * t) + 0.04 * Math.cos(t * Math.PI), spread: 0.85 });
  // dorsal: along the back, a soft notch between the front and back halves
  fins.push({ kind: 'dorsal', rows: 14, x0: 0.3, x1: -0.78, h: (u) => 0.3 * Math.pow(Math.sin(Math.PI * u), 0.6) * (1 - 0.32 * Math.exp(-(((u - 0.42) / 0.09) ** 2))) * (0.85 + 0.3 * u * (1 - u)) });
  // anal: under the rear
  fins.push({ kind: 'anal', rows: 9, x0: -0.22, x1: -0.74, h: (u) => 0.22 * Math.pow(Math.sin(Math.PI * u), 0.6) });
  // pelvic pair + pectoral pair
  const pecRoot = [1, -1].map((s) => surfaceFrom(geo, new THREE.Vector3(0.2, -0.12, 0), new THREE.Vector3(0.05, -0.15, s).normalize()));
  const pelRoot = [1, -1].map((s) => surfaceFrom(geo, new THREE.Vector3(0.22, -0.2, 0), new THREE.Vector3(0.1, -1, 0.35 * s).normalize()));
  for (const i of [0, 1]) fins.push({ kind: 'pelvic', side: i ? -1 : 1, rows: 6, at: pelRoot[i] });
  for (const i of [0, 1]) fins.push({ kind: 'pec', side: i ? -1 : 1, rows: 8, at: pecRoot[i] });
  let nv = 0;
  const idx = [];
  for (const f of fins) {
    f.base = nv;
    for (let r = 0; r < f.rows - 1; r++) for (let c = 0; c < FIN_COLS - 1; c++) {
      const a = f.base + r * FIN_COLS + c, b = a + FIN_COLS;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    nv += f.rows * FIN_COLS;
  }
  const finGeo = new THREE.BufferGeometry();
  const fPos = new Float32Array(nv * 3), fCol = new Float32Array(nv * 3);
  finGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  finGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
  finGeo.setIndex(idx);
  { const c = new THREE.Color(); for (const f of fins) for (let r = 0; r < f.rows; r++) for (let k = 0; k < FIN_COLS; k++) { const t = (r / (f.rows - 1)) * 2 - 1; let s = k / (FIN_COLS - 1); if (f.kind === 'tail') s *= 1; finColor(s * (f.kind === 'pec' || f.kind === 'pelvic' ? 1 : 1) * (1 - 0.0 * Math.abs(t)), c); c.toArray(fCol, (f.base + r * FIN_COLS + k) * 3); } }
  const finMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.4, sheen: 0.2, sheenColor: new THREE.Color('#fff2e4'), emissive: '#ffffff', emissiveIntensity: 0 });
  finMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.03;'); };
  const finMesh = new THREE.Mesh(finGeo, finMat);
  finMesh.frustumCulled = false;
  inner.add(finMesh);

  const v = new THREE.Vector3(), Uv = new THREE.Vector3(), Vv = new THREE.Vector3(), Nv = new THREE.Vector3(), q = new THREE.Quaternion();
  const put = (i, p, bend) => { fPos[i * 3] = p.x; fPos[i * 3 + 1] = p.y; fPos[i * 3 + 2] = p.z + bend * bendW(p.x); };

  function placeFins(P) {
    const tm = P.time;
    for (const f of fins) {
      for (let r = 0; r < f.rows; r++) {
        const t = (r / (f.rows - 1)) * 2 - 1, u = r / (f.rows - 1);
        for (let k = 0; k < FIN_COLS; k++) {
          const s = k / (FIN_COLS - 1), i = f.base + r * FIN_COLS + k;
          if (f.kind === 'tail') {
            const a = t * f.spread, L = f.len(t) * s;
            v.copy(f.root(t));
            v.x -= Math.cos(a) * L; v.y += Math.sin(a) * L;
            // flick: the fan lags behind the stalk and ripples out to the edge; soft cup across
            v.z += (P.tailFlick * Math.sin(P.tailPhase - s * 1.6) * 0.32 + P.tailSway * 0.25) * s * s + 0.03 * Math.sin(tm * 2.2 + t * 2) * s * s;
            put(i, v, P.bend);
          } else if (f.kind === 'dorsal' || f.kind === 'anal') {
            const x = f.x0 + (f.x1 - f.x0) * u, up = f.kind === 'dorsal';
            const y0 = up ? prof.top(x) - 0.05 : prof.bottom(x) + 0.05;
            const H = f.h(u) * s * (up ? 1 : -1);
            v.set(x - Math.abs(H) * 0.35, y0 + H, 0);
            v.z += P.dorsalWave * Math.sin(tm * 3.1 - u * 5 + (up ? 0 : 1.3)) * 0.05 * s;
            put(i, v, P.bend);
          } else {
            // pelvic / pectoral: a rounded paddle hinged on the flank
            const pec = f.kind === 'pec', sd = f.side;
            const len = pec ? 0.36 : 0.2, half = pec ? 0.085 : 0.06;
            const L = len * Math.sqrt(Math.max(0, 1 - 0.55 * t * t)) * s;
            // hinge: a vertical-ish axis; the fin sweeps out from the body and back (rowing)
            const out = pec ? P.finOut + P.finAmp * Math.sin(P.finPhase + (sd < 0 ? 0.5 : 0)) : 0.35 + 0.12 * Math.sin(tm * 2.4 + sd);
            const feather = pec ? 0.45 * P.finAmp * Math.cos(P.finPhase + (sd < 0 ? 0.5 : 0)) : 0;
            Vv.set(pec ? 0.25 : 0.9, pec ? 1 : -0.2, 0).normalize(); // root line
            Uv.set(-1, pec ? -0.15 : -0.6, 0).normalize(); // backward along the flank
            q.setFromAxisAngle(Vv, sd * out); Uv.applyQuaternion(q);
            Nv.set(0, 0, sd).applyQuaternion(q);
            v.copy(f.at.p).addScaledVector(f.at.n, -0.03).addScaledVector(Vv, t * half);
            v.addScaledVector(Uv, L).addScaledVector(Nv, (feather * t * 0.5 + 0.06 * (1 - t * t)) * L);
            put(i, v, P.bend);
          }
        }
      }
    }
    finGeo.attributes.position.needsUpdate = true;
    finGeo.computeVertexNormals();
  }

  /* ----- eyes ----- */
  const EYE_R = 0.165;
  const HC = new THREE.Vector3(0.45, 0.08, 0);
  const eyes = [1, -1].map((s) => surfaceFrom(geo, HC, new THREE.Vector3(0.62, 0.36, 0.7 * s).normalize()));
  const eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1 });
  const eyeMesh = new THREE.InstancedMesh(eyeGeometry(), eyeMat, 2);
  eyeMesh.frustumCulled = false;
  inner.add(eyeMesh);
  const sockets = eyes.map((E) => {
    const quat = frameFromNormal(E.n.clone().lerp(new THREE.Vector3(1, 0, 0), 0.15), new THREE.Quaternion());
    const pos = E.p.clone().addScaledVector(E.n, -EYE_R * 0.4);
    eyeMesh.setMatrixAt(eyes.indexOf(E), new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(EYE_R, EYE_R, EYE_R)));
    return { pos, quat, n: E.n.clone().normalize() };
  });
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 4);
  hl.frustumCulled = false; hl.renderOrder = 2;
  inner.add(hl);
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidU = { uHappyLid: { value: 0 } };
  const lidMat = new THREE.MeshPhysicalMaterial({ color: '#f99a4c', roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35, side: THREE.DoubleSide });
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y; vUpper = gl_InstanceID < 2 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;\nuniform float uHappyLid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a crisp lash line along the rim and a soft crease above it; when happy the upper lid meets the
        // lower arch and hides its own lash, so the eye reads as a clean ^
        float lash = (1.0 - smoothstep(0.06, 0.13, vLidV)) * (1.0 - uHappyLid * vUpper);
        float crease = exp(-pow((vLidV - 0.2) / 0.08, 2.0));
        diffuseColor.rgb *= 0.94 - 0.08 * crease;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.1, 0.08), lash);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  inner.add(lids);

  /* ----- mouth ----- */
  const ray = new THREE.Raycaster();
  bodyMesh.updateMatrixWorld(true);
  const onSnout = (y, z) => {
    ray.set(new THREE.Vector3(2, y, z), new THREE.Vector3(-1, 0, 0));
    const h = ray.intersectObject(bodyMesh, false)[0];
    return h ? h.point.clone() : new THREE.Vector3(0.95, y, z);
  };
  const mouthC = onSnout(-0.12, 0);
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const z = (i / 12 * 2 - 1) * 0.12;
    const p = onSnout(-0.125 + 2.4 * z * z, z); p.x += 0.006;
    pts.push(p);
  }
  const smileCurve = new THREE.CatmullRomCurve3(pts);
  const smile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 24, 0.016, 6, false), new THREE.MeshStandardMaterial({ color: '#5a3028', roughness: 0.5 }));
  inner.add(smile);
  const open = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshStandardMaterial({ color: '#8a3a46', roughness: 0.45, emissive: '#5a1f2a', emissiveIntensity: 0.3 }));
  open.position.copy(mouthC).add(new THREE.Vector3(-0.01, -0.025, 0));
  inner.add(open);
  const mouthWorld = new THREE.Object3D(); mouthWorld.position.copy(mouthC).add(new THREE.Vector3(0.05, 0, 0)); inner.add(mouthWorld);

  for (const o of [eyeMesh, hl, lids, smile, open, finMesh]) o.raycast = () => {};

  /* ----- per-frame ----- */
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), sc = new THREE.Vector3(), ax = new THREE.Vector3(1, 0, 0);
  const L1 = new THREE.Vector3(-0.3, 0.55, 1).normalize(), L2 = new THREE.Vector3(0.5, -0.2, 1).normalize();
  const invQ = new THREE.Quaternion(), gd = new THREE.Vector3(), gp = new THREE.Vector3(), gq = new THREE.Quaternion();

  function update(P, E) {
    U.uBend.value = P.bend;
    placeFins(P);
    root.updateMatrixWorld(true);
    inner.getWorldQuaternion(invQ).invert();
    const hc = smooth(1.0, 1.25, E.lidL); // happy: the upper lid drops to meet the arch
    lidU.uHappyLid.value = hc;
    const lu = Math.max(clamp(E.lidU, 0, 1), 0.585 * hc), ll = clamp(E.lidL, 0, 1);
    const openK = 1 - smooth(0.35, 0.75, Math.max(lu, ll * 0.9, (E.lidL - 0.9) * 2));
    sockets.forEach((S, i) => {
      // glints where the key / fill light would reflect toward the viewer, kept on the visible cap
      const glint = (L, k, size, slot) => {
        gd.copy(L).applyQuaternion(invQ);
        const cosA = gd.dot(S.n);
        if (cosA < 0.5) gd.addScaledVector(S.n, 0.5 - cosA).normalize();
        gp.copy(S.pos).addScaledVector(gd, EYE_R * 0.97);
        frameFromNormal(gd, gq);
        const z = size * EYE_R * openK;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * 0.25)));
      };
      glint(L1, 0.8, 0.32, i * 2, 0);
      glint(L2, 1, 0.13, i * 2 + 1, 0);
      const lr = EYE_R * 1.05;
      const upA = -1.0 + 1.12 * lu - 0.75 * (1 - smooth(0, 0.06, lu));
      const loA = 1.05 - 1.21 * ll + 0.75 * (1 - smooth(0, 0.06, ll)) - Math.max(0, E.lidL - 1) * 0.8;
      qa.setFromAxisAngle(ax, upA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(lr * (1 - 0.012 * hc)))); // happy: tucked under the lower lid so the ^ lash stays on top
      qa.setFromAxisAngle(ax, Math.PI + loA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(2 + i, m4.compose(S.pos, qb, sc.setScalar(lr * (0.995 + 0.01 * hc))));
    });
    hl.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;
    const o = clamp(E.mouthO, 0, 1);
    open.visible = o > 0.02;
    open.scale.set(0.03, 0.02 + 0.06 * o, 0.05 + 0.04 * o);
  }

  return { root, rig, update, mouth: mouthWorld, body: bodyMesh };
}
