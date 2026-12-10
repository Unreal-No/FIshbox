// rig.js: the melon-pan sea turtle's look. The sculpted shell (Forge, vertex colours) wears a
// shader-painted melon-pan crust: pillowy golden tiles between diamond score lines, a crisp crumbly
// grain, toasted crown, sparkling sugar crystals and a soft cream bread rim where the crust ends.
// The head is a second sculpt on a neck pivot (it turns to look, and slides back into the shell when
// shy or asleep), carrying shader-coloured eyes with rolling lids, catch-lights, blush and a little
// mouth. Flippers are procedural airfoil paddles (one instanced mesh), flexed in the vertex shader.
//
// Frames (model units, size 1): nose +X, up +Y, left flank +Z, shell centre near the origin.
//   root  position, global size, screen tilt and roll (index.js)
//   rig   yaw / pitch / bank (order 'YZX') and squash (index.js)
//   head  pivot at the neck root; turn + tuck (update)
//
// makeRig(bodyMesh, headMesh) → { root, rig, head, mouth, pick, update(pose, expr) }
//   pose = { time, breath, headTuck, headYaw, headPitch, flap, sweep, feather, bend, rear, rearSteer,
//            finTuck, homeDrape }
//   expr = { lidU, lidL, gaze, gazeAmt, eyeWide, mouthO, smile, blush }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const NECK = new THREE.Vector3(0.39, -0.015, 0);   // head pivot in the shell frame
const HEAD_C = new THREE.Vector3(0.21, 0.05, 0);            // head centre in the head frame

/* ---------- shared GLSL ---------- */
export const NOISE_GLSL = /* glsl */`
float tHash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 tHash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float tNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tHash3(i), tHash3(i + vec3(1,0,0)), f.x), mix(tHash3(i + vec3(0,1,0)), tHash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(tHash3(i + vec3(0,0,1)), tHash3(i + vec3(1,0,1)), f.x), mix(tHash3(i + vec3(0,1,1)), tHash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// bump: tilt the shading normal by the slope of a height field h (world units) evaluated per pixel
vec3 tBump(vec3 surfPos, vec3 n, float h, float faceDir) {
  vec3 dpx = dFdx(surfPos), dpy = dFdy(surfPos);
  vec2 g = vec2(dFdx(h), dFdy(h)) / max(vec2(length(dpx), length(dpy)), vec2(1e-6));
  g = clamp(g, -2.5, 2.5);
  vec3 sx = normalize(dpx), sy = normalize(dpy);
  vec3 R1 = cross(sy, n), R2 = cross(n, sx);
  float det = dot(sx, R1) * faceDir;
  return normalize(abs(det) * n - sign(det) * (g.x * R1 + g.y * R2));
}`;

/* ---------- shell: melon-pan crust ---------- */
function shellMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.68, metalness: 0, envMapIntensity: 0.5,
    sheen: 0.25, sheenColor: new THREE.Color('#fff0d0'), sheenRoughness: 0.55,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;\nuniform float uBreath;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vObjN = normal;\ntransformed.y += uBreath * max(0.0, position.y + 0.05) * 1.6; transformed.xz *= 1.0 + uBreath * 0.6;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vObjN; uniform float uTime;
        ${NOISE_GLSL}
        float crustK = 0.0, crustH = 0.0, sugarK = 0.0, grooveK = 0.0;
        vec3 crustCol = vec3(0.0);
        void melonPan() {
          vec3 p = vObj;
          float px = length(fwidth(p)) + 1e-5;           // world size of a pixel here
          // where the cookie crust covers the bun: everything above a wavy, crumbly edge
          float ang = atan(p.z, p.x);
          float edge = 0.028 + 0.012 * sin(ang * 7.0 + 0.6) + 0.007 * sin(ang * 13.0 + 2.1) + 0.01 * (tNoise(p * 24.0) - 0.5);
          crustK = smoothstep(edge - 0.004 - px, edge + 0.004 + px, p.y);
          // score lines: two families crossing at an angle (seen from above), so the 3/4 view shows the
          // melon-pan diamonds; spaced a touch wider toward the sides, hand-scored (a little wobble)
          vec2 q = p.xz * (1.0 + 0.3 * smoothstep(0.1, 0.45, length(p.xz)));
          q += 0.012 * vec2(tNoise(p * 7.0) - 0.5, tNoise(p * 7.0 + 9.0) - 0.5);
          float cell = 0.17;
          const float CA = 0.927, SA = 0.375;  // a square grid turned 22° (between the front and 3/4 views)
          vec2 g = vec2(dot(q, vec2(CA, SA)), dot(q, vec2(-SA, CA))) / cell;
          vec2 f = abs(fract(g) - 0.5) * cell;
          vec2 dl = 0.5 * cell - f;
          float dLine = min(dl.x, dl.y);
          float w = 0.0055;
          float lineAA = max(px * 0.8, 0.002);
          grooveK = 1.0 - smoothstep(w - lineAA, w + lineAA, dLine);
          // fade the score lines out where they would be thinner than a pixel (no shimmer when small)
          float vis = 1.0 - smoothstep(0.004, 0.014, px);
          grooveK *= mix(0.55, 1.0, vis);
          // tile pillow: each tile domes up between the lines; crumbly grain on top
          float pillow = smoothstep(0.0, 0.05, dLine);
          vec2 cid = floor(g);
          float tileR = tHash3(vec3(cid, 3.7));
          float grain = tNoise(p * 160.0) * 0.6 + tNoise(p * 330.0) * 0.4;
          crustH = (0.016 * pillow + 0.0022 * grain * vis) * crustK;
          // colour: golden tiles, toastier toward the crown and on tile tops, pale biscuit in the cracks
          float crown = smoothstep(0.08, 0.3, p.y);
          vec3 gold = vec3(0.7, 0.3, 0.05), toast = vec3(0.5, 0.17, 0.03), pale = vec3(0.95, 0.68, 0.3);
          vec3 c = mix(gold, toast, clamp(0.25 + 0.4 * crown + 0.25 * (tileR - 0.5) + 0.35 * pillow * crown - 0.25 * (tNoise(p * 9.0) - 0.5), 0.0, 1.0) * 0.8);
          c = mix(c, pale, 0.3 * (1.0 - pillow));
          c *= 1.0 - 0.06 * (grain - 0.5) * vis;
          c = mix(c, pale, grooveK * 0.6);
          // the crust edge is a little thicker / lighter, flaking over the bun
          float lip = smoothstep(edge + 0.03, edge, p.y) * crustK;
          c = mix(c, pale, lip * 0.35);
          // sugar crystals: sparse sparkling specks on the tiles
          vec3 sq = p * 95.0;
          vec3 sc = floor(sq), sf = fract(sq) - 0.5;
          vec3 so = (tHash33(sc) - 0.5) * 0.5;
          float sh = tHash3(sc + 11.0);
          float sd = length(sf - so);
          float sr = 0.17 + 0.12 * fract(sh * 7.3);
          sugarK = step(0.6, sh) * (1.0 - smoothstep(sr - 0.08, sr + 0.08, sd)) * crustK * (1.0 - grooveK);
          sugarK *= mix(0.35, 1.0, vis);
          crustCol = mix(c, vec3(1.0, 0.99, 0.95), sugarK * 0.85);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        melonPan();
        {
          // soft bread rim and pale plastron: a warm creamy gradient under the crust
          vec3 bun = diffuseColor.rgb;
          bun = mix(bun, bun * vec3(1.0, 0.95, 0.86), smoothstep(-0.02, -0.12, vObj.y) * 0.4);
          diffuseColor.rgb = mix(bun, crustCol, crustK);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.78 - 0.5 * sugarK, crustK);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = tBump(-vViewPosition, normal, crustH, faceDirection);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          totalEmissiveRadiance += diffuseColor.rgb * 0.075;
          // sugar twinkle: each crystal catches the light now and then
          float tw = pow(max(0.0, sin(uTime * 2.2 + tHash3(floor(vObj * 95.0)) * 40.0)), 12.0);
          totalEmissiveRadiance += vec3(1.0, 0.98, 0.9) * sugarK * (0.12 + 0.5 * tw);
          float rimK = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * 0.12 * pow(rimK, 2.5);
        }`);
  };
  m.customProgramCacheKey = () => 'turtle-shell';
  return m;
}

/* ---------- skin: soft mint with faint scale plates ---------- */
function skinMaterial({ instanced = false, flipper = false } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.6, metalness: 0, envMapIntensity: 0.45,
    sheen: 0.25, sheenColor: new THREE.Color('#dcfff0'), sheenRoughness: 0.5, clearcoat: 0.1, clearcoatRoughness: 0.5,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vObj; varying float vScale;
      ${flipper ? 'attribute vec3 aFlex;' : ''}`);
    if (flipper) {
      // flex: the tip lags behind the stroke (bend along the span) and the blade twists (feather)
      sh.vertexShader = sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          {
            float tw = aFlex.y * uv.x;
            float c = cos(tw), sn = sin(tw);
            objectNormal.yz = mat2(c, sn, -sn, c) * objectNormal.yz;
          }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            float s = uv.x;
            float tw = aFlex.y * s;
            float c = cos(tw), sn = sin(tw);
            transformed.yz = mat2(c, sn, -sn, c) * transformed.yz;
            transformed.z += aFlex.x * s * s * 0.75;
            transformed.y += aFlex.z * s * s * 0.5;
          }
          vObj = position; vScale = uv.y;`);
    } else {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vScale = 1.0;');
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying float vScale;
        ${NOISE_GLSL}
        float skinH = 0.0;
        // scale plates: soft cells with lighter seams (cellular noise)
        vec2 tCells(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          float d1 = 9.0, d2 = 9.0;
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
            vec3 o = vec3(float(x), float(y), float(z));
            vec3 r = o + tHash33(i + o) * 0.8 + 0.1 - f;
            float d = dot(r, r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return vec2(sqrt(d1), sqrt(d2));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float px = length(fwidth(vObj)) + 1e-5;
          float vis = 1.0 - smoothstep(0.004, 0.012, px);
          ${flipper
            ? 'float mask = vScale;'
            : 'float mask = smoothstep(0.02, 0.1, vObj.y - 0.02) * smoothstep(0.38, 0.22, vObj.x) * smoothstep(-0.02, 0.08, vObj.x);'}
          vec2 cd = tCells(vObj * ${flipper ? '15.0' : '17.0'});
          float seam = 1.0 - smoothstep(0.03, 0.16, cd.y - cd.x);
          float tone = tHash3(floor(vObj * 17.0 + 0.5));
          vec3 plate = diffuseColor.rgb * (0.93 + 0.05 * tone);
          vec3 c = mix(plate, diffuseColor.rgb * 1.08 + 0.03, seam);
          diffuseColor.rgb = mix(diffuseColor.rgb, c, mask * mix(0.35, 1.0, vis));
          skinH = (1.0 - seam) * 0.004 * mask * vis;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = tBump(-vViewPosition, normal, skinH, faceDirection);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          totalEmissiveRadiance += diffuseColor.rgb * 0.09;
          float rimK = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          totalEmissiveRadiance += vec3(0.85, 1.0, 0.93) * 0.12 * pow(rimK, 2.6);
        }`);
  };
  m.customProgramCacheKey = () => 'turtle-skin' + (flipper ? '-flip' : '') + (instanced ? '-i' : '');
  return m;
}

/* ---------- flipper geometry ---------- */
// An airfoil paddle: span along +X (uv.x = 0 root .. 1 tip), chord along Y (leading edge +Y), thickness
// along Z (symmetric, so the right flipper can be the left one turned 180° about Y). The blade sweeps
// back toward the tip like a sickle. uv.y = how much of the scale pattern shows (leading edge).
function flipperGeometry({ len = 1, chord = 0.32, thick = 0.075, sweep = 0.22, round = false, taper = 0.68, tipPow = 9, thinTip = 0.6, trail = 0.45, nS = 20, nR = 16, pale = '#8ddcb6', base = '#45b885', edge = '#74d2a6' } = {}) {
  const pos = [], uv = [], col = [], idx = [];
  const cB = new THREE.Color(base), cP = new THREE.Color(pale), cE = new THREE.Color(edge), c = new THREE.Color();
  for (let i = 0; i <= nS; i++) {
    const s = i / nS;
    // chord: front = a long sickle, widest ~20% out, tapering steadily to a rounded tip;
    // rear (round) = a short rounded paddle
    const tipR = Math.sqrt(Math.max(0, 1 - Math.pow(s, round ? 2 : tipPow)));
    const w = round
      ? chord * (0.62 + 0.38 * smooth(0, 0.45, s)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, s - 0.3) / 0.7, 2)))
      : chord * (0.74 + 0.26 * smooth(0, 0.2, s)) * (1 - taper * Math.pow(smooth(0.15, 1, s), 1.1)) * tipR;
    const th = thick * (1 - thinTip * s) * (0.3 + 0.7 * tipR);
    const cx = len * s;
    const cy = -sweep * len * s * s - 0.1 * chord * s; // the spine swings back
    for (let j = 0; j <= nR; j++) {
      const a = j / nR * Math.PI * 2;
      // airfoil: round leading edge (+Y), thin trailing edge
      const ca = Math.cos(a), sa = Math.sin(a);
      const yy = ca * w * 0.5;
      const lead = (ca + 1) / 2;
      const tz = sa * th * 0.5 * (trail + (1.2 - trail) * Math.sqrt(lead)) * (1 - 0.15 * ca * ca * (1 - lead));
      pos.push(cx + 0.03 * chord * ca * s, cy + yy + 0.12 * w, tz);
      const sc = smooth(0.25, 0.9, lead) * smooth(0.0, 0.25, s) * (1 - smooth(0.85, 1, s));
      uv.push(s, sc);
      c.copy(cB).lerp(cE, smooth(0.4, 0.0, lead) * 0.85).lerp(cP, smooth(0.7, 1, s) * 0.5);
      col.push(c.r, c.g, c.b);
      if (i < nS && j < nR) { const k = i * (nR + 1) + j, k2 = k + nR + 1; idx.push(k, k + 1, k2, k + 1, k2 + 1, k2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ---------- face parts (shared with the other residents' look) ---------- */
function blushTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 10; i++) { const x = i / 10; gr.addColorStop(x, `rgba(255,128,150,${(0.9 * Math.exp(-x * x * 2.6) * (1 - x * x)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// glossy dark eye (forward +Z): deep pupil, plum-brown iris, a warm glow low in the lens
function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 30, 20);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#120d18'), iris = new THREE.Color('#3b2638'), low = new THREE.Color('#8a5a62'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.45, 0.78, ang));
    c.lerp(low, smooth(0.1, 0.7, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.75);
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function surfaceToward(geo, center, dir) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
  let best = -2, bi = 0;
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).sub(center);
    const d = v.dot(dir) / Math.max(v.length(), 1e-6);
    if (d > best) { best = d; bi = i; }
  }
  return { p: new THREE.Vector3().fromBufferAttribute(P, bi), n: new THREE.Vector3().fromBufferAttribute(N, bi), c: C ? new THREE.Color().fromBufferAttribute(C, bi) : null };
}
const dirAt = (az, el) => new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));

export function makeRig(bodyMesh, headMesh) {
  const root = new THREE.Group(); root.name = 'turtle';
  const rig = new THREE.Group(); rig.rotation.order = 'YZX';
  root.add(rig);
  for (const m of [bodyMesh, headMesh]) {
    if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
    m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.setScalar(1);
    m.frustumCulled = false;
  }
  const U = { uTime: { value: 0 }, uBreath: { value: 0 } };
  bodyMesh.material = shellMaterial(U);
  rig.add(bodyMesh);

  /* ----- head ----- */
  const head = new THREE.Group(); head.rotation.order = 'YZX';
  head.position.copy(NECK);
  rig.add(head);
  headMesh.material = skinMaterial();
  head.add(headMesh);
  const hgeo = headMesh.geometry;

  const tmpP = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  /* ----- eyes ----- */
  const EYE_R = 0.066;
  const eyes = [1, -1].map((side) => { const a = surfaceToward(hgeo, HEAD_C, dirAt(side * 0.72, 0.24)); return { side, p: a.p, n: a.n, skin: a.c }; });
  const eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 });
  const eyeMesh = new THREE.InstancedMesh(eyeGeometry(), eyeMat, 2);
  eyeMesh.frustumCulled = false; eyeMesh.renderOrder = 1;
  head.add(eyeMesh);
  const sockets = eyes.map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() }));
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 4);
  hl.frustumCulled = false; hl.renderOrder = 2;
  head.add(hl);
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidMat = new THREE.MeshPhysicalMaterial({ roughness: 0.6, sheen: 0.6, sheenColor: new THREE.Color('#effff6'), sheenRoughness: 0.5, side: THREE.DoubleSide });
  lidMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLidV;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float lash = 1.0 - smoothstep(0.035, 0.11, vLidV);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.16, 0.14), lash * 0.9);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.1;');
  };
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  for (let i = 0; i < 4; i++) lids.setColorAt(i, (eyes[i % 2].skin ?? new THREE.Color('#4fbe8b')).clone().multiplyScalar(i < 2 ? 0.97 : 1.0));
  head.add(lids);

  /* ----- blush ----- */
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const blush = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), blushMat, 2);
  blush.frustumCulled = false; blush.renderOrder = 3;
  const cheeks = [1, -1].map((side) => surfaceToward(hgeo, HEAD_C, dirAt(side * 0.95, -0.22)));
  head.add(blush);

  /* ----- mouth: a small smile and an "o" that chews ----- */
  const mouthAnchor = surfaceToward(hgeo, HEAD_C, dirAt(0, -0.42));
  const mouth = new THREE.Group(); head.add(mouth);
  const painted = (g, hex) => {
    g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
    const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const lipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  lipMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.15;'); };
  const LIP = '#4f8f78';
  const smileCurve = new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((t) => new THREE.Vector3(0, -0.5 * (1 - t * t) + 0.2, t)));
  const caps = [0, 1].map((t) => { const p = smileCurve.getPoint(t); return painted(new THREE.SphereGeometry(0.15, 8, 6).translate(p.x, p.y, p.z), LIP); });
  const smile = new THREE.Mesh(mergeGeometries([painted(new THREE.TubeGeometry(smileCurve, 16, 0.15, 8, false), LIP), ...caps]), lipMat);
  const oMouth = new THREE.Mesh(mergeGeometries([
    painted(new THREE.TorusGeometry(0.5, 0.17, 8, 20).rotateY(Math.PI / 2), '#79b59c'),
    painted(new THREE.CircleGeometry(0.52, 18).rotateY(Math.PI / 2).translate(-0.06, 0, 0), '#4a2032'),
    painted(new THREE.CircleGeometry(0.3, 12).scale(1, 0.55, 1).rotateY(Math.PI / 2).translate(-0.04, -0.2, 0), '#e07a92'),
  ]), lipMat);
  mouth.add(smile, oMouth);
  mouth.position.copy(mouthAnchor.p).addScaledVector(mouthAnchor.n, -0.003);
  mouth.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), mouthAnchor.n);

  /* ----- flippers: front pair (plump paddles) + rear pair (small round paddles) ----- */
  const flipMat = skinMaterial({ instanced: true, flipper: true });
  const flipMesh = (geo) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(2 * 3), 3);
    geo.setAttribute('aFlex', a);
    const m = new THREE.InstancedMesh(geo, flipMat, 2);
    m.frustumCulled = false;
    rig.add(m);
    return { m, a };
  };
  // front: plump paddles (soft thick root, broad rounded tip, a gentle backward sweep), not blades
  const frontF = flipMesh(flipperGeometry({ len: 1, chord: 0.58, thick: 0.22, sweep: 0.26, taper: 0.3, tipPow: 2.2, thinTip: 0.4, trail: 0.72, nS: 22, nR: 18 }));
  const rearF = flipMesh(flipperGeometry({ len: 1, chord: 0.66, thick: 0.22, sweep: 0.12, round: true, thinTip: 0.4, trail: 0.72 }));
  // root positions (shell frame), span length, chord scale
  const FL = [
    { p: new THREE.Vector3(0.24, -0.06, 0.3), len: 0.47, ch: 1.0, side: 1, front: true, M: frontF, k: 0 },
    { p: new THREE.Vector3(0.24, -0.06, -0.3), len: 0.47, ch: 1.0, side: -1, front: true, M: frontF, k: 1 },
    { p: new THREE.Vector3(-0.36, -0.08, 0.22), len: 0.27, ch: 1.0, side: 1, front: false, M: rearF, k: 0 },
    { p: new THREE.Vector3(-0.36, -0.08, -0.22), len: 0.27, ch: 1.0, side: -1, front: false, M: rearF, k: 1 },
  ];

  /* ---------- per-frame ---------- */
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v1 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const L1 = new THREE.Vector3(-3, 6, 8).normalize(), L2 = new THREE.Vector3(0.9, -0.6, 1).normalize(), V = new THREE.Vector3(0, 0, 1);
  const invQ = new THREE.Quaternion(), fb = new THREE.Matrix4(), fy = new THREE.Vector3(), fxv = new THREE.Vector3();
  function frameFromNormal(n, out) {
    fy.copy(up).addScaledVector(n, -n.dot(up)); if (fy.lengthSq() < 1e-6) fy.set(1, 0, 0); fy.normalize();
    fxv.crossVectors(fy, n);
    fb.makeBasis(fxv, fy, n);
    return out.setFromRotationMatrix(fb);
  }
  const gd = new THREE.Vector3(), gp = new THREE.Vector3(), gq = new THREE.Quaternion(), hFill = new THREE.Vector3();
  const qs = new THREE.Quaternion(), qr = new THREE.Quaternion();
  const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
  const LID_ROLL = 0.32;

  function update(pose, expr) {
    U.uTime.value = pose.time; U.uBreath.value = pose.breath;

    /* head: turn on the neck, slide back into the shell when tucked */
    const tuck = clamp(pose.headTuck, 0, 1);
    head.position.set(NECK.x - 0.21 * tuck, NECK.y - 0.035 * tuck + pose.breath * 0.6, 0);
    head.rotation.set(0, pose.headYaw * (1 - 0.7 * tuck), pose.headPitch * (1 - 0.5 * tuck) - 0.12 * tuck);
    const hs = 1 - 0.06 * tuck;
    head.scale.setScalar(hs);

    head.updateWorldMatrix(true, false);
    head.getWorldQuaternion(invQ).invert();
    const hMain = v3.copy(L1).add(V).normalize().applyQuaternion(invQ);
    hFill.copy(L2).add(V).normalize().applyQuaternion(invQ);

    /* eyes */
    eyes.forEach((E, i) => {
      const S = sockets[i];
      frameFromNormal(E.n, S.quat);
      // roll the lid line so heavy lids droop toward the outer corner (sleepy, never cross)
      S.quat.multiply(qr.setFromAxisAngle(AZ, E.side * LID_ROLL));
      const er = EYE_R * (1 + 0.08 * expr.eyeWide);
      S.pos.copy(E.p).addScaledVector(E.n, -er * 0.4);
      qb.copy(S.quat);
      if (expr.gaze && expr.gazeAmt > 0.001) {
        v1.copy(expr.gaze); head.worldToLocal(v1).sub(S.pos).normalize();
        const ang = Math.acos(clamp(v1.dot(E.n), -1, 1));
        const k = Math.min(1, 0.42 * expr.gazeAmt / Math.max(ang, 1e-4));
        qa.setFromUnitVectors(E.n, v1); qa.slerp(q.identity(), 1 - k);
        qb.premultiply(qa);
      }
      eyeMesh.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(er)));
      const open = 1 - smooth(0.35, 0.75, Math.max(expr.lidU, Math.min(1, expr.lidL) * 0.9, (expr.lidL - 0.9) * 2));
      const glint = (dir, k, size, slot, flat) => {
        gd.copy(dir);
        const cosA = gd.dot(E.n);
        if (cosA < 0.55) gd.addScaledVector(E.n, 0.55 - cosA).normalize();
        gp.copy(S.pos).addScaledVector(gd, er * 0.975);
        frameFromNormal(gd, gq);
        const z = size * er * open;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * flat)));
      };
      glint(hMain, 0.8, 0.32, i * 2, 0.22);
      glint(hFill, 1, 0.14, i * 2 + 1, 0.3);
      const lr = er * 1.05;
      const lu = clamp(expr.lidU, 0, 1), ll = clamp(expr.lidL, 0, 1);
      const upA = -1.0 + 1.12 * lu - 0.75 * (1 - smooth(0, 0.06, lu));
      const loA = 1.05 - 1.21 * ll + 0.75 * (1 - smooth(0, 0.06, ll)) - Math.max(0, expr.lidL - 1) * 0.8;
      qa.setFromAxisAngle(AX, upA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(lr)));
      qa.setFromAxisAngle(AX, Math.PI + loA); qb.copy(S.quat).multiply(qa);
      lids.setMatrixAt(2 + i, m4.compose(S.pos, qb, sc.setScalar(lr * 0.995)));
    });
    eyeMesh.instanceMatrix.needsUpdate = true; hl.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;

    /* blush */
    cheeks.forEach((C, i) => {
      frameFromNormal(C.n, qa);
      tmpP.copy(C.p).addScaledVector(C.n, 0.004);
      const s = 0.1 * (1 + 0.15 * (expr.munch ?? 0));
      blush.setMatrixAt(i, m4.compose(tmpP, qa, sc.set(s, s * 0.7, 1)));
    });
    blush.instanceMatrix.needsUpdate = true;
    blushMat.opacity = clamp(expr.blush, 0, 1);

    /* mouth */
    mouth.scale.setScalar(0.036);
    const o = clamp(expr.mouthO, 0, 1.4), sm = clamp(expr.smile, 0, 1.3);
    oMouth.visible = o > 0.02; smile.visible = sm > 0.02 && o < 0.6;
    oMouth.scale.set(1, 0.3 + 0.55 * o, 0.45 + 0.4 * o);
    oMouth.position.y = -0.1;
    smile.scale.set(1, 0.6 + 0.5 * sm, (0.75 + 0.55 * sm) * (1 - smooth(0, 0.6, o)));
    smile.position.y = 0.05;

    /* flippers */
    const ft = clamp(pose.finTuck, 0, 1);
    FL.forEach((F, i) => {
      const s = F.side;
      let elev, sweep, feather, bend, twistFlex, len = F.len;
      if (F.front) {
        elev = pose.flap * (1 - 0.55 * ft) - 0.25 * ft;
        sweep = pose.sweep * (1 - ft) - 0.95 * ft;
        feather = pose.feather * (1 - ft);
        bend = pose.bend; twistFlex = -pose.feather * 0.3;
        len *= 1 - 0.18 * ft;
      } else {
        // rear flippers: rudders. They spread and angle with the turn, and paddle a little in time
        const st = pose.rearSteer * s;
        elev = -0.22 + pose.rearPitch + 0.06 * pose.rear * Math.sin(pose.time * 1.7 + i * 1.3);
        sweep = -0.7 + 0.25 * st - 0.35 * ft;
        feather = 0.25 * pose.rear + 0.3 * st;
        bend = 0.25 * pose.rear; twistFlex = 0;
        len *= 1 - 0.3 * ft;
      }
      // base frame: span out to the side (±Z), leading edge forward (+X), thickness ±Y; the right
      // flipper is the left one turned 180° about the chord axis (the blade is symmetric)
      qs.setFromRotationMatrix(fb.makeBasis(v1.set(0, 0, s), v3.set(1, 0, 0), tmpP.set(0, s, 0)));
      // feather about the span, elevation about model X (tip up), then sweep about model Y (tip forward)
      qa.setFromAxisAngle(AY, sweep * s);
      qb.setFromAxisAngle(AX, -elev * s);
      qr.setFromAxisAngle(AX, feather * s);
      q.copy(qa).multiply(qb).multiply(qs).multiply(qr);
      F.M.m.setMatrixAt(F.k, m4.compose(F.p, q, sc.set(len, len * F.ch, len)));
      F.M.a.setXYZ(F.k, bend * s, twistFlex * s, 0);
    });
    for (const M of [frontF, rearF]) { M.m.instanceMatrix.needsUpdate = true; M.a.needsUpdate = true; }
  }

  // clicks: a simple ellipsoid around shell + head
  const pickBall = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ visible: false }));
  pickBall.scale.set(1.35, 0.75, 1.05); pickBall.position.x = 0.1;
  rig.add(pickBall);
  for (const o of [eyeMesh, hl, lids, blush, frontF.m, rearF.m, smile, oMouth, bodyMesh, headMesh]) o.raycast = () => {};

  return { root, rig, head, mouth, pick: pickBall, update };
}
