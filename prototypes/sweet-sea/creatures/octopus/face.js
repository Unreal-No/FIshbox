// face.js: the octopus's face and personality: glossy eyes with lids, a little mouth, blush, blinking,
// gaze and moods (curious, happy, chewing, drowsy, asleep).
//
// Eyes: two glossy dark ellipsoids (one instanced draw call) half sunk into the custard, glued to the
// wobbling surface through dome.deformPoint. Their lids are painted by the eye's own fragment shader in
// the eye's front projection: skin covers the eye above the upper lid line and below the lower one,
// with a dark lash line along the lid edge; fully closed, the line is a soft U (blink, sleep) that
// morphs into ^ when happy. Highlights are tiny white dots (one instanced draw call) that shrink away
// as the lid comes down. The mouth is painted by the dome's own shader (so it sits exactly on the
// wobbling custard): a smile crescent that opens into a D with a pink tongue (happy, chewing).
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

export const EYE = { r: [0.068, 0.084, 0.052], sink: 0.026, x: 0.148, y: 0.315 };
export const MOUTH = { y: 0.196, w: 0.05 };
const SKIN = '#fbe3a6', INK = '#3b2228', EYE_COL = '#2c1c22';

function spring(k, zeta = 1) {
  const w = Math.sqrt(k);
  return {
    x: 0, v: 0,
    step(dt, target) {
      const n = Math.ceil(dt / 0.008), h = dt / n;
      for (let i = 0; i < n; i++) { this.v += (k * (target - this.x) - 2 * zeta * w * this.v) * h; this.x += this.v * h; }
      return this.x;
    },
  };
}

const LID_GLSL = /* glsl */`
  {
    vec2 e = vEye.xy;
    float x2 = e.x * e.x;
    float lid = vLid.x, low = vLid.y, hap = vLid.z;
    vec2 line = vec2(mix(-0.26, 0.3, hap), mix(0.32, -0.75, hap)); // closed line: soft U .. ^
    float yU = mix(1.25, line.x, lid) + mix(-0.45, line.y, smoothstep(0.35, 1.0, lid)) * x2;
    float yL = mix(-1.6, line.x, low) + mix(0.1, line.y, low) * x2;
    float aa = fwidth(e.y) * 1.1 + 1e-4;
    float up = smoothstep(yU - aa, yU + aa, e.y);
    float lo = 1.0 - smoothstep(yL - aa, yL + aa, e.y);
    eCover = max(up, lo) * smoothstep(0.0, 0.04, max(lid, low));
    float w = (0.075 + 0.03 * hap) * (1.0 - 0.45 * x2);
    float ln = (1.0 - smoothstep(w - aa, w + aa, abs(e.y - yU))) * smoothstep(0.03, 0.2, lid) * (1.0 - smoothstep(0.86, 1.0, length(e)));
    // a soft shading fold just above the moving lid edge
    float fold = exp(-max(e.y - yU, 0.0) / 0.25) * up * smoothstep(0.02, 0.2, lid) * (1.0 - smoothstep(0.7, 1.0, low));
    // the lid is custard skin: a touch deeper toward the eye's rim so it melts into the bell instead of
    // reading as a pale disc stuck on top
    vec3 skin = uSkin * (1.0 - 0.08 * fold) * (1.0 - 0.1 * smoothstep(0.55, 1.0, length(e)));
    diffuseColor.rgb = mix(diffuseColor.rgb, skin, eCover);
    diffuseColor.rgb = mix(diffuseColor.rgb, uInk, ln);
    eLine = ln;
  }
`;

function eyeMaterial() {
  const U = { uSkin: { value: new THREE.Color(SKIN) }, uInk: { value: new THREE.Color(INK) } };
  const m = new THREE.MeshPhysicalMaterial({ color: EYE_COL, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec3 aLid;\nvarying vec3 vLid;\nvarying vec3 vEye;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLid = aLid; vEye = position;');
    sh.fragmentShader = 'uniform vec3 uSkin, uInk;\nvarying vec3 vLid;\nvarying vec3 vEye;\nfloat eCover = 0.0, eLine = 0.0;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + LID_GLSL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.6, eCover);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - 0.9 * eCover; material.specularColor *= 1.0 - 0.6 * eCover; material.specularF90 *= 1.0 - 0.6 * eCover;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * 0.12 * eCover;')
      .replace('#include <opaque_fragment>', '{ float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)); vec3 sat = max(vec3(0.0), L + (outgoingLight - L) * 1.42) * 0.95; outgoingLight = mix(outgoingLight, sat, eCover); }\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'octo-eye-2';
  return m;
}

/**
 * @param {THREE.Object3D} body    the group the face parts are added to (dome-local frame)
 * @param {object} dome            makeDome() api (deformPoint, uniforms)
 * @param {{eyes: [{p, n}], mouth: {p, n}}} anchors  rest-pose surface points and normals (dome local)
 */
export function makeFace(body, dome, anchors) {
  /* ---------- eyes ---------- */
  const eyeGeo = new THREE.SphereGeometry(1, 32, 20);
  const lidAttr = new THREE.InstancedBufferAttribute(new Float32Array(6), 3);
  lidAttr.setUsage(THREE.DynamicDrawUsage);
  eyeGeo.setAttribute('aLid', lidAttr);
  const eyes = new THREE.InstancedMesh(eyeGeo, eyeMaterial(), 2);
  eyes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  eyes.raycast = () => {}; eyes.frustumCulled = false; eyes.name = 'eyes';
  const glints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 4);
  glints.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glints.raycast = () => {}; glints.frustumCulled = false; glints.name = 'glints';

  body.add(eyes, glints);

  /* ---------- glue helpers ---------- */
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), scl = new THREE.Vector3();
  const zAxis = new THREE.Vector3(), xAxis = new THREE.Vector3(), yAxis = new THREE.Vector3(), basis = new THREE.Matrix4();
  // a frame on the deformed surface: position + orientation facing out (blended toward +Z)
  function surfaceFrame(a, forward, outPos) {
    dome.deformPoint(a.p, outPos);
    dome.deformPoint(tmp.copy(a.p).addScaledVector(a.n, 0.05), tmp2);
    zAxis.copy(tmp2).sub(outPos).normalize().lerp(new THREE.Vector3(0, 0, 1), forward).normalize();
    xAxis.set(0, 1, 0).cross(zAxis).normalize();
    yAxis.copy(zAxis).cross(xAxis);
    basis.makeBasis(xAxis, yAxis, zAxis);
    q.setFromRotationMatrix(basis);
    return q;
  }
  const eyeC = [new THREE.Vector3(), new THREE.Vector3()], eyeQ = [new THREE.Quaternion(), new THREE.Quaternion()];
  const GLINT = [[-0.26, 0.3, 0.02, 1], [0.3, -0.26, 0.01, 0.7]]; // eye-local x, y, radius, how late it hides

  /* ---------- personality state ---------- */
  const sp = { yaw: spring(26), pitch: spring(22), tilt: spring(30, 0.85), happy: spring(140), lidBase: spring(14), mouth: spring(220, 0.55) };
  const blink = { next: rand(1.2, 3), t: -1, dur: [0.07, 0.04, 0.17], amt: 1, queue: 0, gap: 0 };
  let homeT = 0, quietT = 0, happyT = 9, startleT = 9, curious = 0, crouchT = 9, chewT = 9, jetT = 9;
  const look = { t: rand(2, 4), yaw: 0, pitch: 0, hold: 0, force: false };
  const prevPtr = new THREE.Vector3(), ptrVel = new THREE.Vector3(); let ptrWasActive = false;
  const eyeW = new THREE.Vector3();
  const out = { yaw: 0, tilt: 0, pitch: 0, drowsy: 0, asleep: 0, happy: 0, curious: 0, near: 0 };

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.22, 0.18, 0.5] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
    if (kind === 'double') blink.queue = 1;
  }
  function blinkValue(dt) {
    if (blink.gap > 0) { blink.gap -= dt; if (blink.gap <= 0) { blink.t = 0; blink.amt = 0.85; } }
    if (blink.t < 0) return 0;
    blink.t += dt;
    const [c, h, o] = blink.dur;
    let v;
    if (blink.t < c) { const x = blink.t / c; v = x * x; }
    else if (blink.t < c + h) v = 1;
    else if (blink.t < c + h + o) { const x = (blink.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); }
    else { v = 0; blink.t = -1; if (blink.queue) { blink.queue = 0; blink.gap = rand(0.06, 0.12); } }
    return v * blink.amt;
  }

  /**
   * ctx = {time, O (brain output), pointer, events, size, sugars, mouthWorld?: Vector3}
   * returns {yaw, tilt, pitch, drowsy, asleep, happy, curious, near}
   */
  function update(dt, ctx) {
    const { time, O, pointer, events, size } = ctx;
    const S = size || 1;
    dt = Math.min(dt, 0.05);
    for (const e of events ?? []) {
      if (e.type === 'happy') { happyT = 0; quietT = 0; }
      else if (e.type === 'eat') { chewT = 0; quietT = 0; }
      else if (e.type === 'crouch') { crouchT = 0; quietT = 0; startBlink('quick'); }
      else if (e.type === 'jet') { jetT = 0; if (Math.random() < 0.25) startBlink('quick'); }
      else if (e.type === 'touchdown') { if (Math.random() < 0.8) startBlink('quick'); }
      else if (e.type === 'curious') { look.t = 0; look.hold = 0; look.force = true; }
      else if (e.type === 'state') {
        if (e.state === 'home') { homeT = 0; if (Math.random() < 0.7) startBlink(); }
        if (e.state === 'launch') quietT = 0;
        if (e.state === 'chase') startBlink('quick');
      }
    }
    const atHome = O.state === 'home' || O.state === 'land';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt;

    /* pointer */
    eyeW.set(O.pos.x, O.pos.y + 0.3 * S, 0);
    let near = 0, approach = 0, ptrDist = Infinity;
    if (pointer?.active) {
      if (ptrWasActive) ptrVel.lerp(tmp.copy(pointer.pos).sub(prevPtr).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 18));
      else ptrVel.set(0, 0, 0);
      prevPtr.copy(pointer.pos);
      const to = tmp.copy(eyeW).sub(pointer.pos); ptrDist = to.length();
      near = 1 - smooth(1.6 * S, 4.2 * S, ptrDist);
      approach = ptrVel.dot(to.divideScalar(Math.max(ptrDist, 1e-3)));
      if (near > 0.05) quietT = Math.min(quietT, 2);
      if (startleT > 2.2 && ptrDist < 2.6 * S && approach > 11 * S) {
        startleT = 0; quietT = 0;
        sp.pitch.v -= 1.2; sp.yaw.v += Math.sign(O.pos.x - pointer.pos.x || 1) * 1.5;
        blink.t = -1; blink.next = 0.35;
      }
    } else ptrVel.multiplyScalar(Math.exp(-dt * 8));
    ptrWasActive = !!pointer?.active;
    startleT += dt;
    const slowPtr = 1 - smooth(2.5 * S, 7 * S, ptrVel.length());
    curious = damp(curious, near > 0.35 && slowPtr > 0.5 && startleT > 1.2 && O.state !== 'chase' ? 1 : 0, curious < 0.5 ? 1.6 : 2.5, dt);

    /* moods */
    const drowsy = atHome ? smooth(6, 12, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(22, 34, Math.min(homeT, quietT)) : 0;
    happyT += dt; chewT += dt; jetT += dt; crouchT += dt;
    const hap = clamp(sp.happy.step(dt, happyT < 1.6 || (chewT > 0.9 && chewT < 2.2) ? 1 : 0), 0, 1.05);

    /* gaze */
    let gx = 0, gy = 0, gw = 0;
    const sugars = ctx.sugars?.filter((s) => !s.eaten);
    if (O.state === 'chase' && sugars?.length) {
      const s = sugars.reduce((a, b) => (a.pos.distanceToSquared(eyeW) < b.pos.distanceToSquared(eyeW) ? a : b));
      gx = s.pos.x - eyeW.x; gy = s.pos.y - eyeW.y; gw = 1;
    } else if (near > 0.01 && startleT > 0.6) { gx = pointer.pos.x - eyeW.x; gy = pointer.pos.y - eyeW.y; gw = near; }
    const jc = O.curious ?? 0;
    look.t -= dt * (1 + 2 * jc);
    if (look.t <= 0) {
      const busy = !atHome && O.state !== 'swim' && O.state !== 'crawl';
      const force = look.force || jc > 0.5; look.force = false;
      if (!force && (look.hold > 0 || busy || Math.random() < 0.35)) { look.yaw = 0; look.pitch = 0; look.hold = 0; look.t = rand(2, 5); }
      else {
        const big = force || Math.random() < 0.5;
        look.yaw = rand(0.12, big ? 0.34 : 0.18) * (Math.random() < 0.5 ? -1 : 1) * (1 - 0.6 * drowsy);
        look.pitch = rand(-0.12, 0.08) * (1 - 0.5 * drowsy);
        look.hold = 1; look.t = rand(1.0, 2.6);
        if (big && Math.random() < 0.6) startBlink();
      }
    }
    const lookW = (1 - gw) * (atHome ? 1 : 0.5 + 0.5 * jc) * (1 - asleep);
    const range = 3 * S;
    let yawT = gw * 0.45 * Math.tanh(gx / range) + lookW * look.yaw;
    let pitchT = -gw * 0.24 * Math.tanh(gy / range) + lookW * look.pitch;
    if (!atHome) { yawT *= 0.75; pitchT *= 0.5; }
    const side = Math.sign(gx) || 1;
    let tiltT = curious * -side * 0.1;
    pitchT += curious * 0.04;
    const breath = Math.sin(time * Math.PI * 2 / 4.8);
    tiltT += drowsy * 0.02 * Math.sin(time * 0.55) + asleep * 0.025 * Math.sin(time * 0.31);
    pitchT += asleep * (0.12 + 0.03 * breath);
    const yaw = sp.yaw.step(dt, clamp(yawT, -0.45, 0.45));
    const pitch = sp.pitch.step(dt, clamp(pitchT, -0.3, 0.3));
    const tilt = sp.tilt.step(dt, tiltT);

    /* blinking */
    blink.next -= dt;
    if (blink.next <= 0) {
      if (asleep > 0.6) startBlink('slow');
      else startBlink(drowsy > 0.5 ? 'slow' : Math.random() < 0.16 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2), Math.log(6))) * (1 - 0.3 * (O.excite ?? 0));
    }
    const b = blinkValue(dt);
    const lookDown = Math.max(0, pitch) * 0.6;
    const squint = crouchT < 0.45 ? 0.25 * Math.sin(Math.PI * crouchT / 0.45) : 0;
    const jetSquint = jetT < 0.35 ? 0.3 * Math.sin(Math.PI * jetT / 0.35) : 0; // a scrunch on each jet
    const lidRest = sp.lidBase.step(dt, clamp(drowsy * 0.32 + asleep * 0.75 + lookDown + squint + jetSquint - curious * 0.05, 0, 1));
    const lid = clamp(Math.max(lidRest + asleep * 0.04 * breath, b, hap), 0, 1);
    const low = smooth(0.62, 1.0, lid);
    const h = clamp(hap, 0, 1);
    for (let i = 0; i < 2; i++) lidAttr.setXYZ(i, lid, low, h);
    lidAttr.needsUpdate = true;

    /* mouth */
    let open = 0.4 + 0.45 * h + 0.2 * curious;
    if (chewT < 1.3) open = 0.3 + 0.5 * Math.abs(Math.sin(chewT * Math.PI * 3.2)); // nom nom
    if (O.state === 'chase' && O.grab?.phase === 'carry') open = 0.85; // ready for it
    if (jetT < 0.4) open *= 0.4;
    open *= 1 - 0.85 * asleep;
    if (crouchT < 0.45) open *= 0.5;
    mouthOpen = clamp(sp.mouth.step(dt, open), 0, 1.1); mouthCurve = 1 - 0.4 * asleep;
    placeLid = Math.max(lid, h); placeT = time;

    /* blush */
    const blush = clamp(0.12 + 0.6 * hap + 0.3 * curious + 0.12 * Math.exp(-startleT * 2) + 0.15 * asleep, 0, 1);
    dome.uniforms.uBlush.value = damp(dome.uniforms.uBlush.value, blush, 4, dt);

    Object.assign(out, { yaw, tilt, pitch, drowsy, asleep, happy: h, curious, near });
    return out;
  }

  // glue the eyes, highlights and mouth to the wobbling surface: call after dome.update() this frame
  let mouthOpen = 0.3, mouthCurve = 1, placeLid = 0, placeT = 0;
  const mouthLocal = new THREE.Vector3();
  function place() {
    const lid = placeLid, h = 0, time = placeT;
    for (let i = 0; i < 2; i++) {
      const a = anchors.eyes[i];
      const qq = surfaceFrame(a, 0.35, eyeC[i]);
      eyeQ[i].copy(qq);
      eyeC[i].addScaledVector(zAxis, -EYE.sink);
      scl.set(...EYE.r);
      eyes.setMatrixAt(i, mtx.compose(eyeC[i], eyeQ[i], scl));
      for (let g = 0; g < 2; g++) {
        const [gx2, gy2, gr, late] = GLINT[g];
        const gz = Math.sqrt(Math.max(0, 1 - gx2 * gx2 - gy2 * gy2));
        tmp.set(gx2 * EYE.r[0], gy2 * EYE.r[1], gz * EYE.r[2] + 0.002).applyQuaternion(eyeQ[i]).add(eyeC[i]);
        const hide = 1 - smooth(0.12 * late, 0.5 * late, Math.max(lid, h));
        const r = gr * hide * (1 + 0.06 * Math.sin(time * 2.2 + i));
        glints.setMatrixAt(i * 2 + g, mtx.compose(tmp, eyeQ[i], scl.set(r, r, r * 0.45)));
      }
    }
    eyes.instanceMatrix.needsUpdate = true; glints.instanceMatrix.needsUpdate = true;

    dome.uniforms.uMouth.value.set(mouthOpen, mouthCurve, MOUTH.w * (1 + 0.15 * mouthOpen), 0);
    dome.uniforms.uMouthC.value.set(0, MOUTH.y);
    surfaceFrame(anchors.mouth, 0.2, tmp);
    mouthLocal.copy(tmp).addScaledVector(zAxis, 0.035);
  }
  return { update, place, mouthLocal, eyes, glints };
}
