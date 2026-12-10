// rig.js: the crab's meshes and how a pose is put on them (no behaviour here).
//
// Frames
//   root   world group: x/z on the floor lane, y = the ground under the crab, scale = global size.
//          Legs, claws, eyes and the shadow live in root space (units of size).
//   body   child of root: origin at the bottom centre of the macaron shell. brain.js poses it
//          (lift, bob, pitch, roll, yaw, squash). The face decals are children of the shell mesh.
// Draw calls: shell, limbs (one CPU-skinned mesh for 18 segments), claws, fingers, eyes, lids,
// shadow (+ mouth and cheeks from face.js).
import * as THREE from 'three';
import { PALETTE, tintedMaterial, limbMaterial, eyeMaterial, shadowMesh, gauss } from './materials.js';

const SHELL_SCALE = 0.96; // macaron bake (0.83 wide) → shell ≈ 0.8 wide
export const BODY = {
  shellScale: SHELL_SCALE,
  // body-local anchors (body frame, already scaled)
  hip: (s, k) => new THREE.Vector3(s * 0.29, 0.11, [0.15, 0.0, -0.15][k]),
  shoulder: (s) => new THREE.Vector3(s * 0.2, 0.135, 0.26),
  stalk: (s) => new THREE.Vector3(s * 0.105, 0.385, 0.16),
  // surface points on the front of the dome for the face (body-local)
  mouth: new THREE.Vector3(0, 0.305, 0.36),
  cheek: (s) => new THREE.Vector3(s * 0.175, 0.31, 0.318),
};
export const LEG = { femur: 0.23, tibia: 0.29 };
export const ARM = { upper: 0.12, fore: 0.12 };
export const EYE_R = 0.085 * 1.08;
const FINGER_PIVOT = new THREE.Vector3(0.1, 0.045, 0);

/* ---------- CPU-skinned limb segments ---------- */
// Each segment is a capsule that tapers from r0 (at A) to r1 (at B), built once as a template
// (axial fraction, cap offset, ring direction, radius, normal split) and placed every frame.
function segmentTemplate(r0, r1, colA, colB, radial = 10, rings = 5, capRings = 3) {
  const verts = []; // [t, capOff, cosθ, sinθ, rho, nAxial, nRadial, colour mix]
  const slope = Math.atan2(r0 - r1, 1); // small, ignored in the normals except via caps
  for (let i = 0; i <= capRings; i++) { // cap at A (from the pole to the equator)
    const phi = (i / capRings) * Math.PI / 2; // 0 = pole
    for (let j = 0; j < radial; j++) { const th = j / radial * Math.PI * 2; verts.push([0, -Math.cos(phi) * r0, Math.cos(th), Math.sin(th), Math.sin(phi) * r0, -Math.cos(phi), Math.sin(phi), 0]); }
  }
  for (let i = 1; i < rings; i++) {
    const t = i / rings;
    for (let j = 0; j < radial; j++) { const th = j / radial * Math.PI * 2; verts.push([t, 0, Math.cos(th), Math.sin(th), r0 + (r1 - r0) * t, Math.sin(slope) * 0, 1, t]); }
  }
  for (let i = capRings; i >= 0; i--) { // cap at B (from the equator to the pole)
    const phi = (i / capRings) * Math.PI / 2;
    for (let j = 0; j < radial; j++) { const th = j / radial * Math.PI * 2; verts.push([1, Math.cos(phi) * r1, Math.cos(th), Math.sin(th), Math.sin(phi) * r1, Math.cos(phi), Math.sin(phi), 1]); }
  }
  const nRings = verts.length / radial, idx = [];
  for (let i = 0; i < nRings - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial, c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const ca = new THREE.Color(colA), cb = new THREE.Color(colB);
  return { verts, idx, ca, cb };
}

function makeLimbs(segDefs) {
  const temps = segDefs.map((d) => segmentTemplate(d.r0, d.r1, d.c0, d.c1));
  const nv = temps.reduce((n, t) => n + t.verts.length, 0);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = []; let base = 0;
  const offs = [];
  const c = new THREE.Color();
  for (const t of temps) {
    offs.push(base);
    for (const i of t.idx) idx.push(base + i);
    t.verts.forEach((v, k) => { c.copy(t.ca).lerp(t.cb, Math.pow(v[7], 1.6)); col.set([c.r, c.g, c.b], (base + k) * 3); });
    base += t.verts.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0), 2.5);
  const mesh = new THREE.Mesh(geo, limbMaterial());
  mesh.frustumCulled = false; mesh.name = 'limbs';
  const X = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), ref = new THREE.Vector3();
  return {
    mesh,
    /** place segment i from a to b (root space) */
    set(i, a, b) {
      const t = temps[i], o = offs[i];
      X.subVectors(b, a); const len = Math.max(1e-5, X.length()); X.multiplyScalar(1 / len);
      ref.set(0, 0, 1); if (Math.abs(X.z) > 0.9) ref.set(0, 1, 0);
      P.crossVectors(ref, X).normalize(); Q.crossVectors(X, P);
      for (let k = 0; k < t.verts.length; k++) {
        const [tt, cap, cs, sn, rho, na, nr] = t.verts[k];
        const ax = tt * len + cap, rx = P.x * cs + Q.x * sn, ry = P.y * cs + Q.y * sn, rz = P.z * cs + Q.z * sn;
        const q = (o + k) * 3;
        pos[q] = a.x + X.x * ax + rx * rho; pos[q + 1] = a.y + X.y * ax + ry * rho; pos[q + 2] = a.z + X.z * ax + rz * rho;
        nor[q] = X.x * na + rx * nr; nor[q + 1] = X.y * na + ry * nr; nor[q + 2] = X.z * na + rz * nr;
      }
    },
    commit() { geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; },
  };
}

/** two-bone IK: the joint between a (root) and c (end), bending toward `pole` */
export function solveTwoBone(a, c, l1, l2, pole, outJoint, outEnd) {
  const d = new THREE.Vector3().subVectors(c, a);
  let dist = d.length();
  const maxR = l1 + l2 - 1e-4, minR = Math.abs(l1 - l2) + 1e-3;
  if (dist < 1e-6) { d.set(0, -1, 0); dist = 1e-6; }
  d.multiplyScalar(1 / dist);
  const dd = THREE.MathUtils.clamp(dist, minR, maxR);
  outEnd.copy(a).addScaledVector(d, dd);
  const x = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) p.set(0, 1, 0);
  p.normalize();
  outJoint.copy(a).addScaledVector(d, x).addScaledVector(p, h);
  return outJoint;
}

/**
 * @param {{claw, finger, macaron}} geos baked geometries
 */
export function makeRig(geos) {
  const root = new THREE.Group(); root.name = 'crab';
  const body = new THREE.Group(); root.add(body);
  const shellMat = tintedMaterial({ tint: PALETTE.shell, zoneMix: [1, 0.14, 0, 0], glow: 0.17 });
  const shell = new THREE.Mesh(geos.macaron, shellMat);
  shell.scale.setScalar(SHELL_SCALE); shell.name = 'shell';
  body.add(shell);

  // limbs: 6 legs × (femur, tibia), 2 arms × (upper, fore), 2 eyestalks
  const segDefs = [];
  for (let s of [-1, 1]) for (let k = 0; k < 3; k++) {
    segDefs.push({ r0: 0.042, r1: 0.037, c0: PALETTE.limb, c1: PALETTE.limb });
    segDefs.push({ r0: 0.037, r1: 0.017, c0: PALETTE.limb, c1: PALETTE.limbTip });
  }
  for (let s of [-1, 1]) { segDefs.push({ r0: 0.034, r1: 0.031, c0: PALETTE.limb, c1: PALETTE.limb }); segDefs.push({ r0: 0.031, r1: 0.04, c0: PALETTE.limb, c1: PALETTE.limb }); }
  for (let s of [-1, 1]) segDefs.push({ r0: 0.034, r1: 0.026, c0: PALETTE.shell, c1: PALETTE.limb });
  const limbs = makeLimbs(segDefs);
  root.add(limbs.mesh);
  const SEG = { leg: (i) => i * 2, arm: (s) => 12 + (s > 0 ? 2 : 0), stalk: (s) => 16 + (s > 0 ? 1 : 0) };

  const clawMat = tintedMaterial({ tint: PALETTE.shell, zoneMix: [1, 0.25, 0, 0], glow: 0.17 });
  const claws = new THREE.InstancedMesh(geos.claw, clawMat, 2); claws.name = 'claws';
  const fingers = new THREE.InstancedMesh(geos.finger, clawMat, 2); fingers.name = 'fingers';
  const eyeMat = eyeMaterial();
  const eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(EYE_R, 32, 22), eyeMat, 2); eyes.name = 'eyes';
  const lidGeo = new THREE.SphereGeometry(EYE_R * 1.07, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2 + 0.06);
  const lidMat = new THREE.MeshPhysicalMaterial({ color: PALETTE.shell, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color('#fff4ee'), side: THREE.DoubleSide, emissive: PALETTE.shell, emissiveIntensity: 0.14 });
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4); lids.name = 'lids';
  for (const m of [claws, fingers, eyes, lids]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); }

  // contact shadow (stays on the floor; fades and grows while the crab is up in the air)
  const shadow = shadowMesh(1.5, 1.0, (g, w, h) => {
    const u = w / 1.5;
    gauss(g, w / 2 + 0.06 * u, h / 2 - 0.04 * u, 0.7 * u, 0.42 * u, 0.3, '30,36,80', 0.5);
    gauss(g, w / 2, h / 2, 0.46 * u, 0.3 * u, 0.42, '22,26,62', 0.6);
  });
  shadow.position.y = 0.004;
  root.add(shadow);

  /* scratch */
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const v = new THREE.Vector3(), w = new THREE.Vector3(), knee = new THREE.Vector3(), end = new THREE.Vector3(), pole = new THREE.Vector3();
  const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), basis = new THREE.Matrix4();
  const toRoot = (p, out) => out.copy(p).applyMatrix4(body.matrix);

  /** a rotation whose +X is `fwd` and +Y is as close to `up` as it can be */
  function frame(fwd, up, out) {
    bx.copy(fwd).normalize(); by.copy(up).addScaledVector(bx, -up.dot(bx));
    if (by.lengthSq() < 1e-6) by.set(0, 1, 0).addScaledVector(bx, -bx.y);
    by.normalize(); bz.crossVectors(bx, by);
    basis.makeBasis(bx, by, bz); return out.setFromRotationMatrix(basis);
  }
  /** a rotation whose +Z (pupil) points along `fwd`, +Y toward `up` */
  function lookFrame(fwd, up, out) {
    bz.copy(fwd).normalize(); by.copy(up).addScaledVector(bz, -up.dot(bz)).normalize(); bx.crossVectors(by, bz);
    basis.makeBasis(bx, by, bz); return out.setFromRotationMatrix(basis);
  }

  const out = { eyeWorld: [new THREE.Vector3(), new THREE.Vector3()], clawWorld: [new THREE.Vector3(), new THREE.Vector3()], mouthWorld: new THREE.Vector3() };

  /**
   * P (pose, all in root/body units):
   *   body {y, pitch, yaw, roll, squash}
   *   feet[6] Vector3 root space (index = side*3 + k, side 0 = left)
   *   wrist[2] Vector3 body space, clawDir[2] Vector3 body space, clawUp[2], open[2] 0..1
   *   stalk[2] {droop, splay, len}, gaze[2] Vector3 root-space direction, lidUp[2], lidLo[2] 0..1
   *   shadow {opacity, scale}
   */
  function apply(P) {
    body.position.set(0, P.body.y, 0);
    body.rotation.set(P.body.pitch, P.body.yaw, P.body.roll, 'YXZ');
    const sq = P.body.squash, side = 1 / Math.sqrt(sq);
    body.scale.set(side, sq, side);
    body.updateMatrix();

    // legs
    for (let si = 0; si < 2; si++) for (let k = 0; k < 3; k++) {
      const s = si ? 1 : -1, i = si * 3 + k;
      const hip = toRoot(BODY.hip(s, k), v);
      const foot = P.feet[i];
      pole.set(s * 0.35, 1, (k - 1) * -0.3);
      solveTwoBone(hip, foot, LEG.femur, LEG.tibia, pole, knee, end);
      limbs.set(SEG.leg(i), hip, knee); limbs.set(SEG.leg(i) + 1, knee, end);
    }
    // arms and claws
    for (let si = 0; si < 2; si++) {
      const s = si ? 1 : -1;
      const sh = toRoot(BODY.shoulder(s), v.clone());
      const wr = toRoot(P.wrist[si], w.clone());
      pole.set(s * 0.8, -0.7, -0.2);
      solveTwoBone(sh, wr, ARM.upper, ARM.fore, pole, knee, end);
      limbs.set(SEG.arm(s), sh, knee); limbs.set(SEG.arm(s) + 1, knee, end);
      // claw at the wrist, pointing along clawDir (body space → root space)
      const fwd = P.clawDir[si].clone().transformDirection(body.matrix);
      const up = P.clawUp[si].clone().transformDirection(body.matrix);
      frame(fwd, up, q);
      const cs = P.clawScale ?? 1;
      m4.compose(end, q, v.set(cs, cs, cs)); claws.setMatrixAt(si, m4);
      // the upper finger opens about the claw's Z at its pivot
      q2.setFromAxisAngle(bz.set(0, 0, 1), P.open[si] * 0.62);
      const piv = FINGER_PIVOT.clone().multiplyScalar(cs).applyQuaternion(q).add(end);
      m4.compose(piv, q.clone().multiply(q2), v.set(cs, cs, cs)); fingers.setMatrixAt(si, m4);
      out.clawWorld[si].copy(end).addScaledVector(fwd.normalize(), 0.15 * cs);
    }
    // eyestalks and eyes
    for (let si = 0; si < 2; si++) {
      const s = si ? 1 : -1, st = P.stalk[si];
      const base = toRoot(BODY.stalk(s), v.clone());
      // the stalk leans out a little, droops forward/outward when sleepy
      const len = st.len ?? 0.1;
      const dir = new THREE.Vector3(s * (0.16 + st.splay), 1, -0.08).normalize();
      dir.applyAxisAngle(new THREE.Vector3(1, 0, 0), st.droop * 0.9).applyAxisAngle(new THREE.Vector3(0, 0, 1), -s * st.droop * 0.5);
      dir.transformDirection(body.matrix);
      const eyeC = base.clone().addScaledVector(dir, len + EYE_R * 0.75);
      limbs.set(SEG.stalk(s), base, base.clone().addScaledVector(dir, len));
      lookFrame(P.gaze[si], dir, q);
      m4.compose(eyeC, q, one); eyes.setMatrixAt(si, m4);
      // lids ride the stalk's frame (facing the body's front), not the gaze
      const front = new THREE.Vector3(0, 0, 1).transformDirection(body.matrix).lerp(P.gaze[si], 0.35).normalize();
      lookFrame(front, dir, q);
      // upper lid: the cap's rim is at the equator when closed; open = rotated back over the top
      q2.setFromAxisAngle(bx.set(1, 0, 0), -1.25 * (1 - P.lidUp[si]) + 0.04);
      m4.compose(eyeC, q.clone().multiply(q2), one); lids.setMatrixAt(si, m4);
      q2.setFromAxisAngle(bx.set(1, 0, 0), Math.PI + (1.3 * (1 - P.lidLo[si]) - 0.04));
      m4.compose(eyeC, q.clone().multiply(q2), one); lids.setMatrixAt(2 + si, m4);
      out.eyeWorld[si].copy(eyeC);
    }
    limbs.commit();
    for (const m of [claws, fingers, eyes, lids]) m.instanceMatrix.needsUpdate = true;
    shadow.material.opacity = P.shadow.opacity;
    shadow.scale.set(P.shadow.scale, 1, P.shadow.scale);
    shadow.position.y = 0.004 + (P.shadow.y ?? 0);
    out.mouthWorld.copy(toRoot(BODY.mouth, v));
    if (P.pupil) eyeMat.userData.U.uPupil.value = P.pupil;
  }

  return { root, body, shell, shellMat, eyeMat, limbs, claws, fingers, eyes, lids, shadow, apply, out, pick: [shell, claws, fingers, eyes, limbs.mesh] };
}
