// eyes.js: the manta's two big glossy eyes, set into the front of its head, with glints that follow
// the light and crepe eyelids (blink, sleepy, happy ^). Children of the body group (the head never
// bends), so the sockets are fixed in the body frame.
//
// expr = { lidU, lidL (0 open .. 1 closed; lidL > 1 pushes up into a happy crescent), gaze: Vector3
//          (world point), gazeAmt, eyeWide }
import * as THREE from 'three';
import { surfacePoint } from './body.js';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// eyeball with a painted gradient, +Z forward: deep plum-navy, a warm glow low in the iris
function eyeGeometry() {
  const g = new THREE.SphereGeometry(1, 30, 20);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const core = new THREE.Color('#150f1c'), iris = new THREE.Color('#3b2638'), low = new THREE.Color('#8a5a62'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    const ang = Math.acos(clamp(z, -1, 1));
    c.copy(core).lerp(iris, smooth(0.42, 0.78, ang));
    c.lerp(low, smooth(0.1, 0.7, -y) * smooth(0.3, 0.75, ang) * (1 - smooth(1.05, 1.4, ang)) * 0.8);
    c.lerp(core, smooth(1.15, 1.5, ang) * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export const EYE_R = 0.058;

export function makeEyes(parent) {
  // sockets on the front of the head, looking forward, up and a little outward
  const sockets = [1, -1].map((side) => {
    const s = side * 0.165, th = 0.6;
    const p = surfacePoint(s, th);
    const n = new THREE.Vector3(0.78, 0.5, side * 0.38).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    // keep the eye's up (+Y) as close to the body's up as possible (so the lids close top-down)
    const upNow = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const want = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const twist = Math.atan2(new THREE.Vector3().crossVectors(upNow, want).dot(n), upNow.dot(want));
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(n, twist));
    return { pos: p.addScaledVector(n, -EYE_R * 0.35), n, q };
  });

  const eyeMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 });
  const eyes = new THREE.InstancedMesh(eyeGeometry(), eyeMat, 2);
  eyes.frustumCulled = false; eyes.renderOrder = 1;
  const hlMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const hl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), hlMat, 4);
  hl.frustumCulled = false; hl.renderOrder = 2;
  const lidGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidU = { uHappyLid: { value: 0 } };
  const lidMat = new THREE.MeshPhysicalMaterial({ color: '#e59a40', roughness: 0.6, sheen: 0.2, sheenColor: new THREE.Color('#ffd79a'), sheenRoughness: 0.6, side: THREE.DoubleSide });
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLidV = uv.y; vUpper = gl_InstanceID < 2 ? 1.0 : 0.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLidV, vUpper;\nuniform float uHappyLid;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // golden crepe lids, a soft crease above a crisp lash; when happy the upper lid meets the lower
        // arch and hides its own lash so the eye reads as a clean ^
        float lash = (1.0 - smoothstep(0.06, 0.13, vLidV)) * (1.0 - uHappyLid * vUpper);
        float crease = exp(-pow((vLidV - 0.2) / 0.08, 2.0));
        diffuseColor.rgb *= 0.94 - 0.1 * crease;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.1, 0.07), lash);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.06;');
  };
  lidMat.customProgramCacheKey = () => 'crepe-manta-lid-2';
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4);
  lids.frustumCulled = false; lids.renderOrder = 2;
  parent.add(eyes, hl, lids);
  for (const o of [eyes, hl, lids]) o.raycast = () => {};

  const L1 = new THREE.Vector3(-3, 6, 8).normalize(), L2 = new THREE.Vector3(0.9, -0.6, 1).normalize(), V = new THREE.Vector3(0, 0, 1);
  const invQ = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), gq = new THREE.Quaternion();
  const m4 = new THREE.Matrix4(), sc = new THREE.Vector3(), v1 = new THREE.Vector3(), gd = new THREE.Vector3(), gp = new THREE.Vector3();
  const hMain = new THREE.Vector3(), hFill = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0);

  function frameFromNormal(n, out) { return out.setFromUnitVectors(Z, n); }

  function update(expr) {
    parent.updateWorldMatrix(true, false);
    parent.getWorldQuaternion(invQ).invert();
    hMain.copy(L1).add(V).normalize().applyQuaternion(invQ);
    hFill.copy(L2).add(V).normalize().applyQuaternion(invQ);
    const open = 1 - smooth(0.35, 0.75, Math.max(expr.lidU, Math.min(1, expr.lidL) * 0.9, (expr.lidL - 0.9) * 2));
    sockets.forEach((S, i) => {
      const er = EYE_R * (1 + 0.08 * (expr.eyeWide ?? 0));
      // the eyeball turns toward the gaze target, at most ~0.4 rad
      qb.copy(S.q);
      if (expr.gaze && expr.gazeAmt > 0.001) {
        v1.copy(expr.gaze); parent.worldToLocal(v1).sub(S.pos).normalize();
        const ang = Math.acos(clamp(v1.dot(S.n), -1, 1));
        const k = Math.min(1, (0.4 * expr.gazeAmt) / Math.max(ang, 1e-4));
        qa.setFromUnitVectors(S.n, v1); qa.slerp(gq.identity(), 1 - k);
        qb.premultiply(qa);
      }
      eyes.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(er)));
      const glint = (dir, k, size, slot, flat) => {
        gd.copy(dir);
        const cosA = gd.dot(S.n);
        if (cosA < 0.55) gd.addScaledVector(S.n, 0.55 - cosA).normalize();
        gp.copy(S.pos).addScaledVector(gd, er * 0.975);
        frameFromNormal(gd, gq);
        const z = size * er * open;
        hl.setMatrixAt(slot, m4.compose(gp, gq, sc.set(z, z * k, z * flat)));
      };
      glint(hMain, 0.8, 0.32, i * 2, 0.22);
      glint(hFill, 1, 0.14, i * 2 + 1, 0.3);
      // lids: upper rolls down from behind, lower rolls up; both a touch larger than the eye
      const lr = er * 1.05;
      const hc = smooth(1.0, 1.25, expr.lidL); // happy: the upper lid drops to meet the arch
      lidU.uHappyLid.value = hc;
      const lu = Math.max(clamp(expr.lidU, 0, 1), 0.585 * hc), ll = clamp(expr.lidL, 0, 1);
      const upA = -1.0 + 1.12 * lu - 0.75 * (1 - smooth(0, 0.06, lu));
      const loA = 1.05 - 1.21 * ll + 0.75 * (1 - smooth(0, 0.06, ll)) - Math.max(0, expr.lidL - 1) * 0.8;
      qa.setFromAxisAngle(X, upA); qb.copy(S.q).multiply(qa);
      lids.setMatrixAt(i, m4.compose(S.pos, qb, sc.setScalar(lr * (1 - 0.012 * hc)))); // happy: tucked under the lower lid so the ^ lash stays on top
      qa.setFromAxisAngle(X, Math.PI + loA); qb.copy(S.q).multiply(qa);
      lids.setMatrixAt(2 + i, m4.compose(S.pos, qb, sc.setScalar(lr * (0.995 + 0.01 * hc))));
    });
    eyes.instanceMatrix.needsUpdate = true; hl.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;
  }
  return { update, sockets };
}
