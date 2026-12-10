// rig.js: the betta's look. The sculpted candy body plus everything that moves on it: glossy eyes
// with lids, blush, the little smile (it opens for a bite) and the ribbon-candy fins.
//
// Frames
//   fish group (local, model units): snout +X, up +Y, left flank +Z; origin = middle of the trunk.
//   Rotation order 'YZX': roll about X, then pitch about Z, then yaw. Scale = size.
//   The fins are simulated in world space and drawn as one mesh under `root`, which never moves.
//
// Fins: every fin is a fan of rays; every ray is a chain of nodes. Each frame a node's target is its
//   rest place on the body (spread, droop, travelling waves and ruffles included) carried by the
//   body's current transform. The node follows it on a spring that is stiff at the root and soft at
//   the tip, with water drag, and the ray keeps its length. So the fins lag, billow, fold in turns,
//   swirl round a twirl and hang when resting, like cloth. Collisions (the parfait) are optional.
//   The membrane between rays is a Catmull-Rom surface through the chains; colour, the soft scalloped
//   edge between rays, the ray streaks and the shimmer are all done in the fragment shader.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const lin = (hex) => new THREE.Color(hex); // THREE.Color converts sRGB hex to linear

/* ---------- body bend (the tail root sways); the shader and the fin roots use the same curve ---------- */
const BEND_A = -0.06, BEND_B = -0.4, BEND_K = 0.16;
const bendW = (x) => { const s = smooth(BEND_A, BEND_B, x); return s * s; };
const bendZ = (x, bend) => bend * BEND_K * bendW(x);

/* ---------- candy body ---------- */
function candyMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.4, metalness: 0, envMapIntensity: 0.5,
    clearcoat: 0.45, clearcoatRoughness: 0.22, sheen: 0.4, sheenRoughness: 0.5, sheenColor: lin('#ffd9f0'),
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uBend;
        float bendW(float x) { float s = smoothstep(${BEND_A.toFixed(3)}, ${BEND_B.toFixed(3)}, x); return s * s; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += uBend * ${BEND_K.toFixed(3)} * bendW(position.x);`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        { float e = 0.01; float dz = uBend * ${BEND_K.toFixed(3)} * (bendW(position.x + e) - bendW(position.x - e)) / (2.0 * e);
          objectNormal = normalize(objectNormal + vec3(-dz * objectNormal.z, 0.0, 0.0)); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow; uniform vec3 uRimCol;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = max(mix(vec3(l), diffuseColor.rgb, 1.45), 0.0) * 0.96; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.4);
          totalEmissiveRadiance += diffuseColor.rgb * uGlow + uRimCol * fres * 0.45; }`);
  };
  m.customProgramCacheKey = () => 'betta-candy';
  return m;
}

/* ---------- eyes: dark glossy candy, highlights fixed in view space so they always catch the light ---------- */
function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#1a1230', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.4 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEye;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = normalize(position);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float c = vEye.z; float low = smoothstep(0.1, -0.6, vEye.y) * smoothstep(0.55, 0.85, c);
          diffuseColor.rgb = mix(vec3(0.03, 0.02, 0.06), vec3(0.42, 0.24, 0.55), low * 0.6); }`)
      .replace('#include <opaque_fragment>', `
        { vec3 n = normalize(normal);
          float h1 = smoothstep(0.955, 0.975, dot(n, normalize(vec3(-0.42, 0.5, 0.76))));
          float h2 = smoothstep(0.985, 0.992, dot(n, normalize(vec3(0.3, -0.28, 0.91))));
          outgoingLight = mix(outgoingLight, vec3(1.7), max(h1, h2 * 0.85)); }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'betta-eye';
  return m;
}
function lidMaterial(color, U) {
  // the same candy skin as the head (colour sampled from the body next to the eye)
  const m = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.4, envMapIntensity: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.22,
    sheen: 0.4, sheenRoughness: 0.5, sheenColor: lin('#ffd9f0'), emissive: color, emissiveIntensity: 0.16,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLash = U.uLash;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLidV; uniform float uLash;').replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.07, 0.16), uLash * (1.0 - smoothstep(0.05, 0.11, vLidV)));`);
  };
  m.customProgramCacheKey = () => 'betta-lid';
  return m;
}

/* ---------- fins ---------- */
// palettes (linear): base → middle → edge, and the candy rim
const PAL = {
  fin: [lin('#9a6cff'), lin('#ff6aae'), lin('#ff8f86')],
  frill: [lin('#ff6fae'), lin('#ff8cc0'), lin('#ffc2dc')],
  pect: [lin('#d9a8ff'), lin('#ff9fcc'), lin('#ffc2b0')],
};
const FIN_VERT = /* glsl */`
attribute vec4 aFin;      // ray coordinate (0..nRays-1), v along the ray (0 root .. 1 edge), palette, scallop
attribute vec4 aPatch;    // the fin's first node in uNodes, its rays, its nodes per ray, node coordinate along the ray
uniform sampler2D uNodes; // every fin node (world space), one texel each
varying vec4 vFin;
// the membrane: a Catmull-Rom surface through the ray chains (along each ray, then across the rays),
// the same as the CPU used to build; its normal from the two derivatives
void crW(float t, out vec4 w, out vec4 dw) {
  float t2 = t * t, t3 = t2 * t;
  w = 0.5 * vec4(-t + 2.0 * t2 - t3, 2.0 - 5.0 * t2 + 3.0 * t3, t + 4.0 * t2 - 3.0 * t3, -t2 + t3);
  dw = 0.5 * vec4(-1.0 + 4.0 * t - 3.0 * t2, -10.0 * t + 9.0 * t2, 1.0 + 8.0 * t - 9.0 * t2, -2.0 * t + 3.0 * t2);
}
`;
const FIN_BEGIN = /* glsl */`
  vec3 transformed = vec3(0.0), dRay = vec3(0.0), dAlong = vec3(0.0);
  {
    int base = int(aPatch.x + 0.5), nr = int(aPatch.y + 0.5), nv = int(aPatch.z + 0.5);
    float gr = aFin.x, gv = aPatch.w;
    int ir = min(nr - 2, int(floor(gr))), iv = min(nv - 2, int(floor(gv)));
    vec4 wr, dwr, wv, dwv;
    crW(gr - float(ir), wr, dwr); crW(gv - float(iv), wv, dwv);
    for (int a = 0; a < 4; a++) {
      int r = clamp(ir - 1 + a, 0, nr - 1);
      vec3 p = vec3(0.0), dp = vec3(0.0);
      for (int b = 0; b < 4; b++) {
        vec3 x = texelFetch(uNodes, ivec2(base + r * nv + clamp(iv - 1 + b, 0, nv - 1), 0), 0).xyz;
        p += wv[b] * x; dp += dwv[b] * x;
      }
      transformed += wr[a] * p; dRay += dwr[a] * p; dAlong += wr[a] * dp;
    }
  }
  vec3 objectNormal = cross(dAlong, dRay);
  objectNormal = dot(objectNormal, objectNormal) > 1e-14 ? normalize(objectNormal) : vec3(0.0, 0.0, 1.0);
`;
const FIN_FRAG = /* glsl */`
varying vec4 vFin;
uniform vec3 uP0[3], uP1[3], uP2[3];
uniform float uShimmer, uTime, uGlow;
`;
function finMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.32, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    envMapIntensity: 0.7, iridescence: 0.8, iridescenceIOR: 1.35,
  });
  // iridescence film thickness (nm): r187+ has min/max (the old range warns); r170 only the range
  if ('iridescenceThicknessMinimum' in m) { m.iridescenceThicknessMinimum = 260; m.iridescenceThicknessMaximum = 620; }
  else m.iridescenceThicknessRange = [260, 620];
  m.forceSinglePass = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FIN_VERT)
      .replace('#include <beginnormal_vertex>', FIN_BEGIN)
      .replace('#include <begin_vertex>', 'vFin = aFin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FIN_FRAG)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float r = vFin.x, v = vFin.y, f = fract(r);
        int k = int(vFin.z + 0.5);
        vec3 c0 = k == 0 ? uP0[0] : k == 1 ? uP0[1] : uP0[2];
        vec3 c1 = k == 0 ? uP1[0] : k == 1 ? uP1[1] : uP1[2];
        vec3 c2 = k == 0 ? uP2[0] : k == 1 ? uP2[1] : uP2[2];
        // a soft wave in the gradient, as if pulled sugar were folded through
        float vv = v + 0.05 * sin(r * 2.1 + v * 5.0);
        vec3 col = mix(c0, c1, smoothstep(0.0, 0.55, vv));
        col = mix(col, c2, smoothstep(0.5, 1.0, vv));
        // ray streaks: a touch deeper and more solid along each ray
        float ray = 1.0 - smoothstep(0.0, 0.2, min(f, 1.0 - f));
        col *= 1.0 - 0.12 * ray * (1.0 - v * 0.5);
        // scalloped soft edge between the rays; a pale candy rim just inside it
        float vEnd = 1.0 - vFin.w * sin(3.14159 * f);
        float edge = smoothstep(vEnd - 0.2, vEnd - 0.04, v);
        // the ribbon deepens toward its scalloped edge (pulled-sugar candy is densest where it folds over),
        // with a thin bright sugar rim right at the edge
        col = mix(col, c1 * vec3(0.9, 0.76, 0.92), edge * 0.45);
        float rim = smoothstep(vEnd - 0.07, vEnd - 0.02, v);
        col = mix(col, vec3(1.0, 0.9, 0.95), rim * 0.35);
        float a = mix(0.88, 0.76, smoothstep(0.0, 0.6, v)) * (1.0 + 0.22 * ray);
        a = mix(a, 0.92, edge * 0.7);
        a *= 1.0 - smoothstep(vEnd - 0.05, vEnd, v);
        a *= smoothstep(0.0, 0.05, v + 0.02);
        if (k == 2) a *= 0.6;
        diffuseColor = vec4(col, clamp(a, 0.0, 1.0) * opacity);
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float r = vFin.x, v = vFin.y;
        vec3 rain = 0.5 + 0.5 * cos(6.28318 * (v * 1.3 + r * 0.17 - uTime * 0.35) + vec3(0.0, 2.1, 4.2));
        float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.0);
        totalEmissiveRadiance += diffuseColor.rgb * (uGlow + 0.15 * fres) + rain * (0.07 + 0.3 * uShimmer) * smoothstep(0.15, 0.8, v);
      }`);
  };
  m.customProgramCacheKey = () => 'betta-fin';
  return m;
}

const SUBU = 4, SUBV = 3; // membrane subdivisions between rays / between nodes

/**
 * @param {THREE.Mesh} bodyMesh the baked body
 * @returns rig: { root, fish, update(dt, B, opts), snap(), worldOf(local, out) }
 */
export function makeRig(bodyMesh) {
  const root = new THREE.Group(); root.name = 'betta';
  const fish = new THREE.Group(); fish.rotation.order = 'YZX';
  root.add(fish);

  const bodyU = { uBend: { value: 0 }, uGlow: { value: 0.16 }, uRimCol: { value: lin('#e8d2ff') } };
  bodyMesh.material = candyMaterial(bodyU);
  bodyMesh.geometry.computeBoundingSphere();
  fish.add(bodyMesh);

  /* ---------- body profile (for the fin roots) ---------- */
  const P = bodyMesh.geometry.attributes.position;
  const NB = 64, X0 = -0.4, X1 = 0.4, top = new Float32Array(NB).fill(-1), bot = new Float32Array(NB).fill(1);
  for (let i = 0; i < P.count; i++) {
    if (Math.abs(P.getZ(i)) > 0.025) continue;
    const b = Math.round((P.getX(i) - X0) / (X1 - X0) * (NB - 1));
    if (b < 0 || b >= NB) continue;
    top[b] = Math.max(top[b], P.getY(i)); bot[b] = Math.min(bot[b], P.getY(i));
  }
  const prof = (arr, x) => {
    const f = clamp((x - X0) / (X1 - X0) * (NB - 1), 0, NB - 1), i = Math.floor(f), j = Math.min(NB - 1, i + 1);
    const a = arr[i], b = arr[j], ok = (v) => Math.abs(v) < 0.9;
    return ok(a) && ok(b) ? a + (b - a) * (f - i) : ok(a) ? a : ok(b) ? b : 0;
  };

  /* ---------- feature placement by raycasts on the body ---------- */
  const ray = new THREE.Raycaster();
  const hitFrom = (from, dir) => {
    ray.set(from, dir.clone().normalize());
    const h = ray.intersectObject(bodyMesh, false)[0];
    return h ? { p: h.point.clone(), n: h.face.normal.clone() } : null;
  };
  const HEAD = new THREE.Vector3(0.16, 0.03, 0);
  const surf = (dir) => { const d = dir.clone().normalize(); return hitFrom(HEAD.clone().addScaledVector(d, 0.6), d.clone().negate()); };

  // eyes
  const EYE_R = 0.054;
  const eyeGeo = new THREE.SphereGeometry(EYE_R, 24, 14);
  const eyes = new THREE.Group(); fish.add(eyes);
  const lids = [];
  // lid colour: the body's paint just above the eye, with the shader's saturation boost applied
  const CO = bodyMesh.geometry.attributes.color, lidCol = new THREE.Color('#ffa8d4');
  if (CO) {
    const ref = new THREE.Vector3(0.24, 0.12, 0.11); let best = Infinity;
    for (let i = 0; i < P.count; i++) {
      const d = (P.getX(i) - ref.x) ** 2 + (P.getY(i) - ref.y) ** 2 + (P.getZ(i) - ref.z) ** 2;
      if (d < best) { best = d; lidCol.setRGB(CO.getX(i), CO.getY(i), CO.getZ(i)); }
    }
    const l = lidCol.r * 0.2126 + lidCol.g * 0.7152 + lidCol.b * 0.0722;
    lidCol.setRGB(Math.max(0, l + (lidCol.r - l) * 1.45) * 0.96, Math.max(0, l + (lidCol.g - l) * 1.45) * 0.96, Math.max(0, l + (lidCol.b - l) * 1.45) * 0.96);
  }
  const lidU = { uLash: { value: 0 } };
  const eyeMat = eyeMaterial(), lidMat = lidMaterial(lidCol, lidU);
  for (const s of [1, -1]) {
    const d = new THREE.Vector3(0.6, 0.25, 0.74 * s).normalize();
    const h = surf(d) ?? { p: HEAD.clone().addScaledVector(d, 0.16), n: d };
    const c = h.p.clone().addScaledVector(d, -0.5 * EYE_R);
    const n = h.n.clone().lerp(d, 0.5).normalize();
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.copy(c); eye.lookAt(c.clone().add(n)); // eye +Z = outward
    eyes.add(eye);
    // lid: a hemisphere cap round the eye that swings down over it
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const xA = new THREE.Vector3().crossVectors(up, n).normalize();
    const pivot = new THREE.Group(); pivot.position.copy(c);
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, up, n));
    const lid = new THREE.Mesh(new THREE.SphereGeometry(EYE_R * 1.05, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidMat);
    pivot.add(lid); fish.add(pivot);
    lids.push(lid);
  }

  // smile: a short dark curve that hugs the front of the snout; a dark rose "o" opens for a bite
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const s = i / 12 * 2 - 1, y = -0.032 - 0.014 * (1 - s * s), z = s * 0.04;
    const h = hitFrom(new THREE.Vector3(0.6, y, z), new THREE.Vector3(-1, 0, 0));
    pts.push(new THREE.Vector3(h ? h.p.x + 0.002 : 0.35, y, z));
  }
  const smile = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0065, 6, false),
    new THREE.MeshStandardMaterial({ color: '#4a1f3d', roughness: 0.5, emissive: '#4a1f3d', emissiveIntensity: 0.2 }));
  fish.add(smile);
  const mFront = hitFrom(new THREE.Vector3(0.6, -0.04, 0), new THREE.Vector3(-1, 0, 0));
  const mouthO = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshStandardMaterial({ color: '#b23e72', roughness: 0.45, emissive: '#6e1f45', emissiveIntensity: 0.3 }));
  mouthO.position.set(mFront ? mFront.p.x - 0.006 : 0.35, -0.04, 0); mouthO.visible = false;
  fish.add(mouthO);

  // blush: two soft discs on the cheeks
  const bc = document.createElement('canvas'); bc.width = bc.height = 64;
  { const g = bc.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (let i = 0; i <= 8; i++) { const x = i / 8; gr.addColorStop(x, `rgba(255,120,170,${(Math.exp(-x * x * 3.2) * (1 - x * x)).toFixed(3)})`); }
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  const btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace;
  const blushMat = new THREE.MeshBasicMaterial({ map: btex, transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false });
  const blushGeos = [];
  for (const s of [1, -1]) {
    const d = new THREE.Vector3(0.62, -0.42, 0.66 * s).normalize();
    const h = surf(d); if (!h) continue;
    const g = new THREE.PlaneGeometry(0.085, 0.065);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.n);
    g.applyQuaternion(q); g.translate(h.p.x + h.n.x * 0.004, h.p.y + h.n.y * 0.004, h.p.z + h.n.z * 0.004);
    blushGeos.push(g);
  }
  const blush = new THREE.Mesh(mergeGeometries(blushGeos), blushMat); blush.renderOrder = 3; blush.raycast = () => {};
  fish.add(blush);

  /* ---------- fin definitions (rest shape in body-local space) ---------- */
  // each: nr rays × nv nodes; rest(u, v, F, out) → local position. F = live params (see update)
  const F = { flare: 0, droop: 1, phase: 0, time: 0, bend: 0, swim: 0, fold: 0, home: 1 };
  const tmpV = new THREE.Vector3(), dir = new THREE.Vector3();
  const fins = [];
  function fin(o) { fins.push(o); return o; }
  const TAIL_X = -0.335;
  fin({ name: 'tail', nr: 11, nv: 10, pal: 0, scallop: 0.055, side: 0, stiff: 1,
    rest(u, v, out) {
      const spread = (1.05 + 0.6 * F.flare - 0.22 * F.fold) * (1 - 0.18 * Math.min(1, F.droop));
      const th0 = (u - 0.5) * 2 * spread, th = th0 - 1.05 * Math.min(1.3, F.droop);
      const len = 0.62 * (0.86 + 0.14 * Math.cos(th0 * 1.3)) * (1 + 0.1 * F.flare);
      const by = 0.012 + (u - 0.5) * 0.11;
      const bz = bendZ(TAIL_X, F.bend), slope = (bendZ(TAIL_X + 0.01, F.bend) - bendZ(TAIL_X - 0.01, F.bend)) / 0.02;
      // the fan follows the swaying tail root (and a bit more); at home it swings toward the near flank so
      // it drapes over the front of the glass instead of hanging behind it
      const ang = Math.atan(slope) * 1.6 + 1.35 * F.home;
      dir.set(-Math.cos(th), Math.sin(th), 0);
      const dx = dir.x * Math.cos(ang), dz = -dir.x * Math.sin(ang);
      const s = len * v;
      out.set(TAIL_X + dx * s, by + dir.y * s, bz + dz * s);
      // droop: the long fan hangs when it rests
      out.y -= F.droop * 0.32 * len * v * v * (0.6 + 0.4 * Math.cos(th0));
      // billow: a slow wave travelling out along the fan, a ruffle at the edge
      const w = Math.sin(6.2832 * (0.85 * v - F.phase) + 2.2 * u) + 0.4 * Math.sin(6.2832 * (1.7 * v - 1.3 * F.phase) + 5.1 * u);
      out.z += len * (0.07 + 0.05 * F.swim) * Math.pow(v, 1.5) * w * (1 - 0.5 * F.flare);
      out.z += len * 0.035 * v * v * v * Math.sin(6.2832 * 4.5 * u + F.time * 2.3) * (1 + F.flare);
      return out;
    } });
  const dorsalBase = (u) => { const x = 0.06 + (-0.29 - 0.06) * u; return [x, prof(top, x) - 0.015]; };
  fin({ name: 'dorsal', nr: 8, nv: 8, pal: 0, scallop: 0.05, side: 0, stiff: 1,
    rest(u, v, out) {
      const [bx, by] = dorsalBase(u);
      const a = 0.3 + 0.95 * u - 0.35 * F.flare * (1 - 0.4 * u) + 0.35 * F.fold + 0.6 * F.droop * (0.5 + u);
      const len = (0.17 + 0.29 * Math.pow(u, 0.8)) * (1 + 0.18 * F.flare);
      dir.set(-Math.sin(a), Math.cos(a), 0);
      out.set(bx + dir.x * len * v, by + dir.y * len * v, bendZ(bx, F.bend));
      out.y -= F.droop * 0.12 * len * v * v * u;
      const w = Math.sin(6.2832 * (0.9 * v - F.phase * 1.1) + 3.0 * u + 1.0);
      out.z += len * 0.11 * Math.pow(v, 1.4) * w + len * 0.03 * v * v * Math.sin(6.2832 * 3.5 * u + F.time * 2.7);
      return out;
    } });
  const analBase = (u) => { const x = 0.03 + (-0.28 - 0.03) * u; return [x, prof(bot, x) + 0.015]; };
  fin({ name: 'anal', nr: 8, nv: 8, pal: 0, scallop: 0.05, side: 0, stiff: 1,
    rest(u, v, out) {
      const [bx, by] = analBase(u);
      const a = 0.45 + 0.75 * u - 0.3 * F.flare + 0.3 * F.fold - 0.25 * F.droop * (1 - u);
      const len = (0.16 + 0.27 * Math.pow(u, 0.7)) * (1 + 0.15 * F.flare);
      dir.set(-Math.sin(a), -Math.cos(a), 0);
      out.set(bx + dir.x * len * v, by + dir.y * len * v, bendZ(bx, F.bend));
      out.y -= F.droop * 0.1 * len * v * v;
      const w = Math.sin(6.2832 * (0.9 * v - F.phase * 1.05) + 2.6 * u + 2.0);
      out.z += len * 0.11 * Math.pow(v, 1.4) * w + len * 0.03 * v * v * Math.sin(6.2832 * 3.0 * u - F.time * 2.4);
      return out;
    } });
  for (const s of [1, -1]) {
    // pelvic fins: two long thin ribbons that trail under the chest
    fin({ name: 'ventral' + s, nr: 2, nv: 8, pal: 0, scallop: 0.0, side: s, stiff: 0.8,
      rest(u, v, out) {
        const bx = 0.14 - 0.035 * u, by = prof(bot, 0.12) + 0.03;
        const len = 0.27 * (1 + 0.1 * F.flare);
        const a = 0.55 + 0.25 * F.fold - 0.35 * F.flare - 0.15 * F.droop;
        out.set(bx - Math.sin(a) * len * v, by - Math.cos(a) * len * v, s * (0.045 + 0.01 * u + 0.08 * v * (0.5 + F.flare)));
        out.z += s * len * 0.12 * v * v * Math.sin(6.2832 * (0.8 * v - F.phase * 1.2) + s);
        return out;
      } });
    // pectoral fins: small clear fans behind the gills that flutter quickly (they do the hovering)
    fin({ name: 'pect' + s, nr: 4, nv: 4, pal: 2, scallop: 0.06, side: s, stiff: 1.6,
      rest(u, v, out) {
        const th = (u - 0.5) * (1.0 + 0.5 * F.flare);
        const len = 0.11 * (1 + 0.2 * F.flare);
        const flap = 0.55 + 0.35 * Math.sin(F.time * (7 + 5 * F.swim) * (1 - 0.5 * F.droop) - 2.2 * v + 0.8 * u + (s > 0 ? 0 : 1.3));
        dir.set(-Math.cos(th), Math.sin(th) - 0.1, s * flap).normalize();
        out.set(0.105 + dir.x * len * v, -0.035 + (u - 0.5) * 0.04 + dir.y * len * v, s * 0.118 + dir.z * len * v);
        return out;
      } });
    // gill frill (the betta "beard"): tucked in, it fans out into a pink ruffle when flaring
    fin({ name: 'frill' + s, nr: 5, nv: 3, pal: 1, scallop: 0.12, side: s, stiff: 2.2,
      rest(u, v, out) {
        const bx = 0.215 - 0.075 * u, by = -0.09 - 0.045 * Math.sin(Math.PI * u) - 0.02 * u, bz = s * (0.075 + 0.05 * u);
        const len = 0.02 + 0.15 * F.flare;
        dir.set(-0.35 - 0.3 * u, -0.6, s * 0.8).normalize();
        out.set(bx + dir.x * len * v, by + dir.y * len * v, bz + dir.z * len * v);
        out.addScaledVector(dir, 0); out.x += len * 0.25 * v * Math.sin(6.2832 * 3 * u + F.time * 9);
        return out;
      } });
  }

  /* ---------- fin simulation state + one merged mesh ---------- */
  // The CPU steps the ray chains; the membrane through them is built in the vertex shader (FIN_BEGIN)
  // from a small float texture of the nodes (uNodes), so a frame uploads ~330 points, not a mesh.
  let nVert = 0, nNode = 0;
  for (const f of fins) {
    f.n = f.nr * f.nv;
    f.x = new Float32Array(f.n * 3); f.v = new Float32Array(f.n * 3); f.t = new Float32Array(f.n * 3); f.len = new Float32Array(f.n);
    f.cols = (f.nr - 1) * SUBU + 1; f.rows = (f.nv - 1) * SUBV + 1;
    f.v0 = nVert; nVert += f.cols * f.rows;
    f.n0 = nNode; nNode += f.n;
    // spring stiffness along a ray (stiff at the root, soft at the tip), and its square root
    f.K0 = Float64Array.from({ length: f.nv }, (_, i) => (150 - 138 * Math.pow(i / (f.nv - 1), 0.7)) * f.stiff);
    f.sK0 = f.K0.map(Math.sqrt);
    f.fine = new Float32Array(f.nr * f.rows * 3); // per ray, the chain sampled at every render row
  }
  const nodeData = new Float32Array(nNode * 4);
  const nodeTex = new THREE.DataTexture(nodeData, nNode, 1, THREE.RGBAFormat, THREE.FloatType);
  nodeTex.minFilter = nodeTex.magFilter = THREE.NearestFilter; nodeTex.generateMipmaps = false;
  // positions are only built on the CPU when something raycasts the fins (pointer hover / clicks)
  const pos = new Float32Array(nVert * 3), aFin = new Float32Array(nVert * 4), aPatch = new Float32Array(nVert * 4);
  const finGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  finGeo.setAttribute('position', posAttr);
  finGeo.setAttribute('aFin', new THREE.BufferAttribute(aFin, 4));
  finGeo.setAttribute('aPatch', new THREE.BufferAttribute(aPatch, 4));
  const idxOf = {};
  for (const f of fins) {
    const ids = [];
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      const k = f.v0 + r * f.cols + c;
      aFin.set([c / SUBU, r / (f.rows - 1), f.pal, f.scallop], k * 4);
      aPatch.set([f.n0, f.nr, f.nv, r / SUBV], k * 4);
      if (r < f.rows - 1 && c < f.cols - 1) { const a = k, b = k + 1, d = k + f.cols, e = d + 1; ids.push(a, d, b, b, d, e); }
    }
    idxOf[f.name] = ids;
  }
  // draw order: far-side fins, then the median fins, then near-side fins (blending order for the
  // see-through membranes; the body hides what is behind it through the depth buffer)
  const order = (near) => {
    const far = -near;
    return [`ventral${far}`, `pect${far}`, `frill${far}`, 'tail', 'anal', 'dorsal', `ventral${near}`, `frill${near}`, `pect${near}`].flatMap((n) => idxOf[n]);
  };
  const vCount = nVert;
  const IdxType = vCount > 65535 ? Uint32Array : Uint16Array;
  const idxPlus = new THREE.BufferAttribute(new IdxType(order(1)), 1), idxMinus = new THREE.BufferAttribute(new IdxType(order(-1)), 1);
  finGeo.setIndex(idxPlus);
  const finU = {
    uP0: { value: [PAL.fin[0], PAL.frill[0], PAL.pect[0]] }, uP1: { value: [PAL.fin[1], PAL.frill[1], PAL.pect[1]] },
    uP2: { value: [PAL.fin[2], PAL.frill[2], PAL.pect[2]] }, uShimmer: { value: 0 }, uTime: { value: 0 }, uGlow: { value: 0.16 },
    uNodes: { value: nodeTex },
  };
  const finMesh = new THREE.Mesh(finGeo, finMaterial(finU));
  finMesh.frustumCulled = false; finMesh.renderOrder = 2;
  let meshStale = true;
  finMesh.raycast = function (rc, hits) { if (meshStale) { buildMesh(); meshStale = false; } THREE.Mesh.prototype.raycast.call(this, rc, hits); };
  root.add(finMesh);

  /* ---------- simulation ---------- */
  const M = new THREE.Matrix4();
  function targets() {
    M.copy(fish.matrixWorld);
    for (const f of fins) for (let r = 0; r < f.nr; r++) {
      const u = f.nr > 1 ? r / (f.nr - 1) : 0.5;
      for (let i = 0; i < f.nv; i++) {
        f.rest(u, i / (f.nv - 1), tmpV).applyMatrix4(M);
        const k = (r * f.nv + i) * 3; f.t[k] = tmpV.x; f.t[k + 1] = tmpV.y; f.t[k + 2] = tmpV.z;
      }
    }
  }
  function snap() {
    fish.updateMatrixWorld(true); targets();
    for (const f of fins) { f.x.set(f.t); f.v.fill(0); }
    uploadNodes();
  }
  const cp = new THREE.Vector3();
  function simulate(dt, stiffMul, collide) {
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n, sMul = Math.sqrt(stiffMul);
    for (const f of fins) {
      for (let r = 0; r < f.nr; r++) for (let i = 1; i < f.nv; i++) {
        const k = r * f.nv + i, a = (k - 1) * 3, b = k * 3;
        f.len[k] = Math.hypot(f.t[b] - f.t[a], f.t[b + 1] - f.t[a + 1], f.t[b + 2] - f.t[a + 2]);
      }
    }
    for (let s = 0; s < n; s++) for (const f of fins) {
      const X = f.x, V = f.v, T = f.t;
      for (let r = 0; r < f.nr; r++) {
        const r0 = r * f.nv * 3;
        X[r0] = T[r0]; X[r0 + 1] = T[r0 + 1]; X[r0 + 2] = T[r0 + 2]; V[r0] = V[r0 + 1] = V[r0 + 2] = 0;
        for (let i = 1; i < f.nv; i++) {
          const k = r0 + i * 3;
          const K = f.K0[i] * stiffMul, c = 2 * 0.62 * f.sK0[i] * sMul + 0.8;
          for (let d = 0; d < 3; d++) {
            V[k + d] += (K * (T[k + d] - X[k + d]) - c * V[k + d]) * h;
            X[k + d] += V[k + d] * h;
          }
          // keep the ray's length (inextensible, like a fin ray)
          const p = k - 3, L = f.len[r * f.nv + i];
          let dx = X[k] - X[p], dy = X[k + 1] - X[p + 1], dz = X[k + 2] - X[p + 2];
          const dl = Math.hypot(dx, dy, dz) || 1e-6, m = L / dl;
          X[k] = X[p] + dx * m; X[k + 1] = X[p + 1] + dy * m; X[k + 2] = X[p + 2] + dz * m;
          if (collide) {
            cp.set(X[k], X[k + 1], X[k + 2]);
            if (collide(cp)) { X[k] = cp.x; X[k + 1] = cp.y; X[k + 2] = cp.z; V[k] *= 0.6; V[k + 1] = Math.max(0, V[k + 1]) * 0.6; V[k + 2] *= 0.6; }
          }
        }
      }
    }
  }
  // Catmull-Rom through 4 points (arrays + offsets), component-wise
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  // the nodes to the shader (every frame)
  function uploadNodes() {
    for (const f of fins) { const X = f.x; for (let i = 0, o = f.n0 * 4; i < f.n; i++, o += 4) { nodeData[o] = X[i * 3]; nodeData[o + 1] = X[i * 3 + 1]; nodeData[o + 2] = X[i * 3 + 2]; } }
    nodeTex.needsUpdate = true;
    meshStale = true;
  }
  // the membrane on the CPU, the same surface FIN_BEGIN draws (only for raycasts)
  function buildMesh() {
    for (const f of fins) {
      const X = f.x, FN = f.fine;
      // along each ray
      for (let r = 0; r < f.nr; r++) for (let row = 0; row < f.rows; row++) {
        const g = row / SUBV, i = Math.min(f.nv - 2, Math.floor(g)), t = g - i;
        const i0 = Math.max(0, i - 1), i3 = Math.min(f.nv - 1, i + 2);
        for (let d = 0; d < 3; d++) {
          const at = (j) => X[(r * f.nv + j) * 3 + d];
          FN[(r * f.rows + row) * 3 + d] = cr(at(i0), at(i), at(i + 1), at(i3), t);
        }
      }
      // across the rays
      for (let row = 0; row < f.rows; row++) for (let c = 0; c < f.cols; c++) {
        const g = c / SUBU, i = Math.min(f.nr - 2, Math.floor(g)), t = g - i;
        const i0 = Math.max(0, i - 1), i3 = Math.min(f.nr - 1, i + 2);
        const o = (f.v0 + row * f.cols + c) * 3;
        for (let d = 0; d < 3; d++) {
          const at = (j) => FN[(j * f.rows + row) * 3 + d];
          pos[o + d] = cr(at(i0), at(i), at(i + 1), at(i3), t);
        }
      }
    }
    finGeo.computeBoundingSphere();
    finGeo.computeBoundingBox();
  }

  /* ---------- face state ---------- */
  const blink = { next: rand(1.5, 3.5), t: -1, dur: 0.32 };
  let lidS = 0, lidV = 0, blushV = 0.45;
  const camDir = new THREE.Vector3(), zW = new THREE.Vector3();
  let started = false;

  return {
    root, fish, fins: finMesh, body: bodyMesh,
    snap,
    worldOf: (local, out) => out.copy(local).applyMatrix4(fish.matrixWorld),
    update(dt, B, { time, size, collide }) {
      dt = Math.min(dt, 0.05);
      fish.position.copy(B.pos);
      fish.rotation.set(B.roll + B.twirl, B.yaw, B.pitch);
      fish.scale.set(size * B.puff, size * B.puff * (1 + 0.5 * (B.puff - 1)), size * B.puff);
      fish.updateMatrixWorld(true);
      bodyU.uBend.value = B.bend;

      F.flare = B.flare; F.droop = B.droop; F.phase = B.phase / (Math.PI * 2); F.time = time; F.bend = B.bend; F.swim = B.swim;
      F.fold = clamp(B.swim - 0.45, 0, 1) * 0.8;
      // home fin weight: held through the launch crouch, and eased in during the landing (not after it)
      const homeT = B.state === 'home' || (B.state === 'launch' && B.t < 0.45) ? 1 : B.state === 'land' ? Math.min(1, Math.max(0, (B.t - 0.4) / 1.2)) : 0;
      F.home += (homeT - F.home) * (1 - Math.exp(-dt * 2.5));
      targets();
      if (!started) { snap(); started = true; }
      // flaring stiffens the fins (they are held spread); sleeping lets them hang loose
      simulate(dt, 1 + 1.2 * B.flare - 0.25 * B.asleep, collide);
      uploadNodes();
      // which flank faces the camera decides the blending order of the side fins
      zW.set(0, 0, 1).transformDirection(fish.matrixWorld);
      camDir.set(0, 0, 1);
      const want = zW.dot(camDir) >= 0 ? idxPlus : idxMinus;
      if (finGeo.index !== want) finGeo.setIndex(want);
      finU.uTime.value = time;
      finU.uShimmer.value = damp(finU.uShimmer.value, Math.max(B.flare, 0.6 * (B.twirling ? 1 : 0), 0.5 * B.happy), 6, dt);

      // blinking
      blink.next -= dt;
      if (blink.next <= 0 && blink.t < 0) { blink.t = 0; blink.dur = B.drowsy > 0.5 ? 0.6 : rand(0.26, 0.36); blink.next = B.drowsy > 0.5 ? rand(3, 6) : Math.exp(rand(Math.log(1.8), Math.log(5.5))); }
      let b = 0;
      if (blink.t >= 0) {
        blink.t += dt; const x = blink.t / blink.dur;
        b = x < 0.3 ? (x / 0.3) ** 2 : x < 0.42 ? 1 : x < 1 ? (1 - (x - 0.42) / 0.58) ** 2 : 0;
        if (x >= 1) blink.t = -1;
      }
      const happyEyes = B.twirling ? 0.78 : 0.78 * smooth(0.3, 0.8, B.happy);
      const rest = clamp(0.08 + 0.38 * B.drowsy + 0.62 * B.asleep - 0.12 * B.wide, 0, 1);
      const lidT = Math.max(rest, b, happyEyes) * (1 - 0.85 * B.flare * (1 - B.asleep));
      lidV += (180 * (lidT - lidS) - 2 * 0.9 * Math.sqrt(180) * lidV) * dt; lidS += lidV * dt;
      const L = clamp(lidS, 0, 1);
      for (const lid of lids) lid.rotation.x = THREE.MathUtils.degToRad(-60 + (92 + 60) * L);
      lidU.uLash.value = smooth(0.12, 0.4, L);

      blushV = damp(blushV, clamp(0.4 + 0.5 * B.happy + 0.35 * B.flare + (B.twirling ? 0.3 : 0), 0, 1), 4, dt);
      blushMat.opacity = blushV;
      mouthO.visible = B.bite > 0.02;
      if (mouthO.visible) mouthO.scale.set(0.012 + 0.008 * B.bite, 0.006 + 0.022 * B.bite, 0.03 * (0.6 + 0.4 * B.bite));
    },
  };
}
