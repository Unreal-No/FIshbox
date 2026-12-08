// rig.js: the starfish's meshes and how a pose is put on them (no behaviour here).
//
// Frames
//   root    world group at the centre of the star, scale = global size.
//   squash  child of root: squash and stretch along the world vertical (landing, breathing, munching).
//   body    child of squash: the star itself. rotation = 'YXZ' (roll in its own plane first, the
//           cartwheel; then a little pitch and yaw so it shows its thickness when it turns).
//           Holds the cookie (arms bent in the vertex shader), eyes, lids and the face decals.
//   shadow  lives in the scene on the taskbar (index.js places it from the pose).
// Draw calls: body, eyes, lids, shadow (+ mouth and cheeks from face.js).
import * as THREE from 'three';
import { PALETTE, bodyMaterial, setArms, eyeMaterial, shadowMesh, gauss } from './materials.js';
import { armPoint, tipPoint } from './deform.js';

export const FACE = {
  eye: [new THREE.Vector3(-0.064, 0.03, 0.084), new THREE.Vector3(0.064, 0.03, 0.084)],
  eyeR: 0.049,
  mouth: new THREE.Vector3(0, -0.06, 0.1),
  cheek: (s) => new THREE.Vector3(s * 0.112, -0.045, 0.088),
};

export function makeRig(bodyGeo) {
  const root = new THREE.Group(); root.name = 'starfish';
  const squash = new THREE.Group(); root.add(squash);
  const body = new THREE.Group(); body.rotation.order = 'YXZ'; squash.add(body);
  const mat = bodyMaterial();
  const cookie = new THREE.Mesh(bodyGeo, mat);
  cookie.name = 'cookie'; cookie.frustumCulled = false;
  body.add(cookie);

  const eyeMat = eyeMaterial();
  const eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(FACE.eyeR, 40, 28), eyeMat, 2); eyes.name = 'eyes';
  const lidGeo = new THREE.SphereGeometry(FACE.eyeR * 1.08, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2 + 0.06);
  const lidMat = new THREE.MeshPhysicalMaterial({ color: PALETTE.icing, roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.35, sheen: 0.3, sheenColor: new THREE.Color('#fff4ee'), side: THREE.DoubleSide, emissive: PALETTE.icing, emissiveIntensity: 0.14 });
  const lids = new THREE.InstancedMesh(lidGeo, lidMat, 4); lids.name = 'lids';
  for (const m of [eyes, lids]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); body.add(m); }

  // contact shadow (on the taskbar, placed by index.js)
  const shadow = shadowMesh(1.3, 0.7, (g, w, h) => {
    const u = w / 1.3;
    gauss(g, w / 2 + 0.04 * u, h / 2 - 0.02 * u, 0.58 * u, 0.3 * u, 0.28, '30,36,80', 0.5);
    gauss(g, w / 2, h / 2, 0.4 * u, 0.2 * u, 0.4, '22,26,62', 0.6);
  });

  /* scratch */
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), basis = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0), FRONT = new THREE.Vector3(0, 0, 1), XA = new THREE.Vector3(1, 0, 0);
  /** a rotation whose +Z (pupil) points along `fwd`, +Y toward `up` */
  function lookFrame(fwd, up, out) {
    bz.copy(fwd).normalize(); by.copy(up).addScaledVector(bz, -up.dot(bz)).normalize(); bx.crossVectors(by, bz);
    basis.makeBasis(bx, by, bz); return out.setFromRotationMatrix(basis);
  }

  const out = { mouthWorld: new THREE.Vector3(), tips: Array.from({ length: 5 }, () => new THREE.Vector3()) };
  const tmp = new THREE.Vector3();

  /**
   * P (body units; root position and size are set by index.js):
   *   roll, pitch, yaw, squash, arms[5] {curl, bend, stretch}, ripple {amp, phase}
   *   gaze[2] body-frame directions, lidUp, lidLo 0..1, pupil
   */
  function apply(P) {
    const sq = P.squash, side = 1 / Math.sqrt(sq);
    squash.scale.set(side, sq, side);
    body.rotation.set(P.pitch, P.yaw, P.roll, 'YXZ');
    setArms(mat, P.arms, P.ripple);
    for (let si = 0; si < 2; si++) {
      const c = FACE.eye[si];
      lookFrame(P.gaze[si], UP, q);
      m4.compose(c, q, one); eyes.setMatrixAt(si, m4);
      // lids ride the face (looking out of the cookie), leaning a little toward the gaze
      lookFrame(tmp.copy(FRONT).lerp(P.gaze[si], 0.3), UP, q);
      q2.setFromAxisAngle(XA, -1.25 * (1 - P.lidUp) + 0.04);
      m4.compose(c, q.clone().multiply(q2), one); lids.setMatrixAt(si, m4);
      q2.setFromAxisAngle(XA, Math.PI + (1.3 * (1 - P.lidLo) - 0.04));
      m4.compose(c, q.clone().multiply(q2), one); lids.setMatrixAt(2 + si, m4);
    }
    eyes.instanceMatrix.needsUpdate = true; lids.instanceMatrix.needsUpdate = true;
    if (P.pupil) eyeMat.userData.U.uPupil.value = P.pupil;
    root.updateMatrixWorld(true);
    out.mouthWorld.copy(FACE.mouth).applyMatrix4(body.matrixWorld);
    for (let k = 0; k < 5; k++) out.tips[k].copy(tipPoint(P.arms, k, tmp)).applyMatrix4(body.matrixWorld);
  }

  /** a point on arm k (body frame → world), e.g. where a hugging arm holds the sugar */
  const armWorld = (arms, k, along, z, o) => armPoint(arms, k, along, z, o).applyMatrix4(body.matrixWorld);

  return { root, squash, body, cookie, mat, eyes, lids, eyeMat, shadow, apply, out, armWorld, pick: [cookie, eyes] };
}
