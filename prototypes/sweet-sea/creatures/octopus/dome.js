// dome.js: the pudding head. Surface (custard, glossy caramel, cream, cherry) and the custard wobble.
// Dome local frame: +Y up, face toward +Z, y=0 the flat underside where the arms come out, custard
// top at y≈0.58, cream/cherry up to y≈0.95, base radius ≈0.41.
//
// The wobble is a handful of damped springs (modes), fed by the body's own acceleration (inertia: when
// the octopus stops, the top keeps going and sways back), plus kicks from clicks and landings:
//   shear (x, z)  the top sways over a fixed base, ~3 Hz, lightly damped: the custard jiggle
//   vert          stretch (+) / squash (−) with the volume kept, ~4 Hz
//   twist         a small turn of the top over the base (happy spins)
//   top (x, z)    the cream and cherry lag the custard a little more (a second, softer spring)
//   ripple        a fine surface shiver that rides on the energy of the other modes
// The vertex shader applies all of it (caramel, drips and toppings are part of the same mesh, so they
// stay attached and move with the custard). deformPoint() is the same maths on the CPU, used to glue
// the eyes, mouth and arm roots to the moving surface.
import * as THREE from 'three';

export const TOP_Y = 0.58;
const clamp = THREE.MathUtils.clamp;

const DEFORM_GLSL = /* glsl */`
uniform vec4 uWob;   // shear x, shear z, vert, twist
uniform vec4 uWob2;  // squeeze, ripple, time, breath
uniform vec2 uTop;   // extra sway of the toppings
vec3 domeDeform(vec3 p) {
  float h = max(p.y, 0.0) / ${TOP_Y.toFixed(3)};
  float hc = min(h, 1.0);
  vec3 q = p;
  // jet squeeze: the mantle narrows most around the middle and stretches up
  float sq = uWob2.x;
  float mid = sin(3.14159 * clamp(h * 0.9 + 0.05, 0.0, 1.0));
  q.xz *= 1.0 - sq * (0.045 + 0.12 * mid);
  q.y *= 1.0 + 0.15 * sq;
  // breathing (sleepy) and the vertical mode, volume kept (the base is held by the arms a bit)
  float v = uWob.z;
  q.y *= 1.0 + v - 0.008 * uWob2.w;
  q.xz *= 1.0 - 0.5 * v * (0.45 + 0.55 * hc) + 0.012 * uWob2.w * (1.0 - 0.5 * hc);
  // twist grows with height
  float a = uWob.w * min(h, 1.4);
  float ca = cos(a), sa = sin(a);
  q.xz = vec2(ca * q.x + sa * q.z, -sa * q.x + ca * q.z);
  // sway: the top swings over a fixed base and dips a touch on the arc; toppings swing a bit more
  vec2 sh = uWob.xy;
  q.xz += sh * h * h + uTop * smoothstep(0.95, 1.5, h);
  q.y -= 0.55 * dot(sh, sh) * h * h / ${TOP_Y.toFixed(3)};
  // a fine shiver running up the sides
  float r = length(p.xz);
  q.xz += (r > 1e-3 ? p.xz / r : vec2(0.0)) * uWob2.y * 0.007 * sin(h * 15.0 - uWob2.z * 21.0) * hc * (1.0 - 0.6 * hc);
  return q;
}
`;

// zones → surface: [caramel, cherry, cream, greens]
const ZONE_SURF = { body: [0, 0, 0, 0], caramel: [1, 0, 0, 0], cherry: [0, 1, 0, 0], cream: [0, 0, 1, 0], stem: [0, 0, 0, 1], leaf: [0, 0, 0, 1] };

/**
 * @param {THREE.Mesh} mesh the baked dome (vertex colours + _zone)
 * @param {string[]} zoneNames from the glTF extras (index → name)
 */
export function makeDome(mesh, zoneNames = []) {
  const geo = mesh.geometry;
  // per-vertex surface kind from the zones
  const zone = geo.attributes._zone, n = geo.attributes.position.count;
  const surf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const s = ZONE_SURF[zoneNames[zone ? Math.round(zone.getX(i)) : 0]] ?? ZONE_SURF.body;
    surf.set(s, i * 4);
  }
  geo.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4));

  const U = {
    uWob: { value: new THREE.Vector4() }, uWob2: { value: new THREE.Vector4() }, uTop: { value: new THREE.Vector2() },
    uBlush: { value: 0.15 }, uBlushCol: { value: new THREE.Color('#ff8fa8') },
    uCheekA: { value: new THREE.Vector3(-0.235, 0.19, 0) }, uCheekB: { value: new THREE.Vector3(0.235, 0.19, 0) },
    uRimCol: { value: new THREE.Color('#ffd27a') }, uEmis: { value: 0.2 },
    uMouth: { value: new THREE.Vector4(0.4, 1, 0.05, 0) }, uMouthC: { value: new THREE.Vector2(0, 0.196) },
  };
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.38, metalness: 0, clearcoat: 0.28, clearcoatRoughness: 0.3,
    sheen: 0.15, sheenColor: new THREE.Color('#ffe9b0'), sheenRoughness: 0.5, envMapIntensity: 0.45,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = DEFORM_GLSL + 'attribute vec4 aSurf;\nvarying vec4 vSurf;\nvarying vec3 vRest;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `
        vec3 dN0 = normalize(normal);
        vec3 dT1 = normalize(cross(dN0, abs(dN0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 dT2 = cross(dN0, dT1);
        vec3 dPos = domeDeform(position);
        vec3 dNrm = cross(domeDeform(position + dT1 * 0.01) - dPos, domeDeform(position + dT2 * 0.01) - dPos);
        vec3 objectNormal = dot(dNrm, dNrm) > 1e-14 ? normalize(dNrm) : dN0;
        vSurf = aSurf; vRest = position;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = dPos;');
    sh.fragmentShader = `uniform float uBlush, uEmis;\nuniform vec3 uBlushCol, uCheekA, uCheekB, uRimCol;\nuniform vec4 uMouth;\nuniform vec2 uMouthC;\nvarying vec4 vSurf;\nvarying vec3 vRest;\nfloat dMouth = 0.0;\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // blush: two soft ovals on the cheeks, in the rest pose so they ride the wobble
          vec2 a = (vRest.xy - uCheekA.xy) / vec2(0.075, 0.05), b = (vRest.xy - uCheekB.xy) / vec2(0.075, 0.05);
          float m = (exp(-dot(a, a) * 1.1) + exp(-dot(b, b) * 1.1)) * smoothstep(0.1, 0.25, vRest.z);
          m *= 1.0 - vSurf.x;
          diffuseColor.rgb = mix(diffuseColor.rgb, uBlushCol, clamp(m * uBlush, 0.0, 0.85));
          // mouth: a smile crescent that opens into a D, a pink tongue in the lower part
          float open = uMouth.x, w = uMouth.z;
          vec2 q = vRest.xy - uMouthC;
          float u = q.x / w, u2 = min(u * u, 1.0);
          float yT = uMouth.y * 0.016 * u * u - 0.002 * open;
          float yB = yT - (0.008 * sqrt(1.0 - u2) + 0.0006) - open * 0.042 * pow(1.0 - u2, 0.75);
          float aa = fwidth(q.y) * 0.9 + 1e-5, ax = fwidth(u) * 0.9 + 1e-5;
          float inM = smoothstep(yB - aa, yB + aa, q.y) * (1.0 - smoothstep(yT - aa, yT + aa, q.y)) * (1.0 - smoothstep(1.0 - ax, 1.0 + ax, abs(u)));
          inM *= smoothstep(0.15, 0.25, vRest.z);
          float f = clamp((yT - q.y) / max(1e-4, yT - yB), 0.0, 1.0);
          float tongue = smoothstep(0.4, 0.85, f) * smoothstep(0.15, 0.6, open) * smoothstep(0.95, 0.4, abs(u));
          vec3 mc = mix(vec3(0.24, 0.045, 0.07), vec3(1.0, 0.38, 0.45), tongue);
          diffuseColor.rgb = mix(diffuseColor.rgb, mc, inM);
          dMouth = inM;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.09, vSurf.x);   // caramel: wet gloss
        roughnessFactor = mix(roughnessFactor, 0.14, vSurf.y);   // cherry
        roughnessFactor = mix(roughnessFactor, 0.62, vSurf.z);   // cream: soft matte
        roughnessFactor = mix(roughnessFactor, 0.42, vSurf.w);
        roughnessFactor = mix(roughnessFactor, 0.25, dMouth);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat = clamp(material.clearcoat + 0.72 * (vSurf.x + vSurf.y) - 0.3 * vSurf.z, 0.0, 1.0);
        material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.06, vSurf.x + vSurf.y);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = diffuseColor.rgb * (uEmis * (1.0 - 0.55 * vSurf.x) + 0.3 * vSurf.z) * (1.0 - dMouth);`)
      .replace('#include <opaque_fragment>', `
        {
          // light glowing through the custard near the silhouette (a soft subsurface cue)
          float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float custard = 1.0 - clamp(vSurf.x + vSurf.y + vSurf.z + vSurf.w, 0.0, 1.0);
          outgoingLight += uRimCol * pow(1.0 - ndv, 3.0) * 0.16 * custard;
          // caramel: light through the amber at the edges
          outgoingLight += vec3(0.55, 0.22, 0.03) * pow(1.0 - ndv, 2.0) * 0.35 * vSurf.x;
          // soft highlight compression: keeps the pale custard golden under the room light (the tone
          // mapper would bleach it to white), hue kept
          float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)), knee = 0.72;
          if (L > knee) outgoingLight *= (knee + (L - knee) / (1.0 + (L - knee) / 0.45)) / L;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'octo-dome';
  mesh.material = m;

  /* ---------- springs ---------- */
  const W = {
    sx: 0, sxv: 0, sz: 0, szv: 0, v: 0, vv: 0, tw: 0, twv: 0, tx: 0, txv: 0, tz: 0, tzv: 0, ripple: 0,
    squeeze: 0, squeezeV: 0, squeezeT: 0, vRest: 0,
  };
  const FS = 2 * Math.PI * 3.1, ZS = 0.11;  // sway
  const FV = 2 * Math.PI * 4.2, ZV = 0.16;  // vertical
  const FT = 2 * Math.PI * 2.4, ZT = 0.2;   // twist
  const FP = 2 * Math.PI * 2.2, ZP = 0.18;  // toppings
  const FQ = 2 * Math.PI * 3.6, ZQ = 0.5;   // squeeze follows its target with a small overshoot
  let time = 0;

  const api = {
    mesh, uniforms: U, W,
    /** a kick: dir in dome-local x/z (model units/s of top speed), vert (+ stretch / − squash), twist */
    poke(x = 0, z = 0, vert = 0, twist = 0) {
      W.sxv += x; W.szv += z; W.vv += vert; W.twv += twist;
      // keep it believable under many quick clicks
      W.sxv = clamp(W.sxv, -2.2, 2.2); W.szv = clamp(W.szv, -2.2, 2.2); W.vv = clamp(W.vv, -3, 3); W.twv = clamp(W.twv, -6, 6);
    },
    /**
     * @param {number} dt
     * @param {{acc: THREE.Vector3 (dome-local acceleration, model units/s²), squeeze: number, vertRest?: number,
     *          breath?: number, yawAcc?: number}} d
     */
    update(dt, d) {
      time += dt;
      W.squeezeT = d.squeeze ?? 0; W.vRest = d.vertRest ?? 0;
      const ax = clamp(d.acc?.x ?? 0, -30, 30), ay = clamp(d.acc?.y ?? 0, -30, 30), az = clamp(d.acc?.z ?? 0, -30, 30);
      const ya = clamp(d.yawAcc ?? 0, -60, 60);
      const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
      for (let i = 0; i < n; i++) {
        // inertia: the top lags the base's acceleration
        W.sxv += (-FS * FS * W.sx - 2 * ZS * FS * W.sxv - ax * 0.011) * h; W.sx += W.sxv * h;
        W.szv += (-FS * FS * W.sz - 2 * ZS * FS * W.szv - az * 0.011) * h; W.sz += W.szv * h;
        W.vv += (-FV * FV * (W.v - W.vRest) - 2 * ZV * FV * W.vv - ay * 0.0042) * h; W.v += W.vv * h;
        W.twv += (-FT * FT * W.tw - 2 * ZT * FT * W.twv - ya * 0.004) * h; W.tw += W.twv * h;
        // the toppings ride on the custard's sway: driven by its acceleration
        const sAx = -FS * FS * W.sx - 2 * ZS * FS * W.sxv, sAz = -FS * FS * W.sz - 2 * ZS * FS * W.szv;
        W.txv += (-FP * FP * W.tx - 2 * ZP * FP * W.txv - sAx * 0.35 - ax * 0.004) * h; W.tx += W.txv * h;
        W.tzv += (-FP * FP * W.tz - 2 * ZP * FP * W.tzv - sAz * 0.35 - az * 0.004) * h; W.tz += W.tzv * h;
        W.squeezeV += (FQ * FQ * (W.squeezeT - W.squeeze) - 2 * ZQ * FQ * W.squeezeV) * h; W.squeeze += W.squeezeV * h;
      }
      // soft limits (a very hard bump saturates instead of tearing the pudding)
      const lim = (x, L) => L * Math.tanh(x / L);
      W.sx = lim(W.sx, 0.1); W.sz = lim(W.sz, 0.1); W.v = clamp(W.v, -0.28, 0.24); W.tw = lim(W.tw, 0.35);
      W.tx = lim(W.tx, 0.05); W.tz = lim(W.tz, 0.05);
      const energy = Math.hypot(W.sx * 10, W.sz * 10, W.v * 6, W.sxv, W.szv, W.vv * 0.5);
      W.ripple += (Math.min(1, energy * 0.7) - W.ripple) * (1 - Math.exp(-dt * 6));
      U.uWob.value.set(W.sx, W.sz, W.v, W.tw);
      U.uWob2.value.set(W.squeeze, W.ripple, time, d.breath ?? 0);
      U.uTop.value.set(W.tx, W.tz);
    },
    /** CPU copy of the vertex deformation: rest point (dome local) → where it is drawn now */
    deformPoint(p, out = new THREE.Vector3()) {
      const [sx, sz, v, tw] = U.uWob.value.toArray(), [sq, rip, t, br] = U.uWob2.value.toArray();
      const h = Math.max(p.y, 0) / TOP_Y, hc = Math.min(h, 1);
      let x = p.x, y = p.y, z = p.z;
      const mid = Math.sin(Math.PI * clamp(h * 0.9 + 0.05, 0, 1));
      let k = 1 - sq * (0.045 + 0.12 * mid); x *= k; z *= k; y *= 1 + 0.15 * sq;
      y *= 1 + v - 0.008 * br;
      k = 1 - 0.5 * v * (0.45 + 0.55 * hc) + 0.012 * br * (1 - 0.5 * hc); x *= k; z *= k;
      const a = tw * Math.min(h, 1.4), ca = Math.cos(a), sa = Math.sin(a);
      const nx = ca * x + sa * z, nz = -sa * x + ca * z; x = nx; z = nz;
      const ss = (e0, e1, q) => { const u = clamp((q - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); };
      const tp = ss(0.95, 1.5, h);
      x += sx * h * h + U.uTop.value.x * tp; z += sz * h * h + U.uTop.value.y * tp;
      y -= 0.55 * (sx * sx + sz * sz) * h * h / TOP_Y;
      const r = Math.hypot(p.x, p.z);
      if (r > 1e-3) { const rr = rip * 0.007 * Math.sin(h * 15 - t * 21) * hc * (1 - 0.6 * hc); x += p.x / r * rr; z += p.z / r * rr; }
      return out.set(x, y, z);
    },
  };
  return api;
}
