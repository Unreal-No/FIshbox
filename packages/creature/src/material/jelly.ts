import * as THREE from 'three'
import { PULSE_GLSL } from '../pulse'

/**
 * Candy Jelly material (draft D1). Outputs PREMULTIPLIED alpha, which a transparent overlay
 * window needs: straight alpha leaves bright halos over the desktop.
 */

/** Uniforms shared by every material of one jellyfish (updated once per frame). */
export interface JellyShared {
  uTime: THREE.IUniform<number>
  uPhase: THREE.IUniform<number>
  uSize: THREE.IUniform<number>
  uDrag: THREE.IUniform<THREE.Vector3>
  uBellH: THREE.IUniform<number>
  uBellR: THREE.IUniform<number>
  uStrength: THREE.IUniform<number>
  uFlare: THREE.IUniform<number>
}

export function createShared(
  radius: number,
  height: number,
  strength: number,
  flare: number,
): JellyShared {
  return {
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uSize: { value: radius },
    uDrag: { value: new THREE.Vector3() },
    uBellH: { value: height },
    uBellR: { value: radius },
    uStrength: { value: strength },
    uFlare: { value: flare },
  }
}

const COMMON = /* glsl */ `
  uniform float uTime, uPhase, uSize, uStrength, uFlare;
  uniform vec3 uDrag;
  ${PULSE_GLSL}
`

const FRAG = /* glsl */ `
  uniform vec3 uColor, uDeep;
  uniform float uOpacity, uCanals, uCanalCount, uSolid, uFlat;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.2);
    vec3 L = normalize(vec3(-0.45, 0.8, 0.6));
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.0);
    float spec = pow(nh, 110.0) * 1.5 + pow(nh, 16.0) * 0.16;
    float canal = uCanalCount > 0.5
      ? smoothstep(0.90, 1.0, cos(vUv.x * 6.2831853 * uCanalCount)) * (1.0 - vS) * uCanals
      : 0.0;
    float rim = smoothstep(0.8, 1.0, vS) * uCanals;
    vec3 col = mix(uDeep, uColor, 0.30 + 0.70 * fres);
    col += uColor * (canal * 0.55 + rim * 0.5 + vD * 0.25);
    float back = gl_FrontFacing ? 1.0 : 0.55;
    col += vec3(1.0) * spec * back;
    float a = uOpacity * mix(0.20 + 0.80 * fres, 0.85 - 0.35 * vD, uFlat) + canal * 0.35 + rim * 0.35;
    col = mix(col, mix(uColor, vec3(1.0), 0.25 + 0.3 * vD), uFlat * 0.6);
    a = mix(a, 0.92, uSolid) * back + spec * 0.85 * back;
    a = clamp(a, 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`

const BELL_VERT = /* glsl */ `
  ${COMMON}
  uniform float uBellH;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 p = position;
    float s = clamp(1.0 - p.y / uBellH, 0.0, 1.0);
    float k = pulse(uPhase - s * 0.20);
    p.xz *= bellScale(s, k, uStrength, uFlare);
    p.y *= 1.0 + 0.9 * uStrength * k;
    float ang = atan(p.z, p.x);
    p.xz *= 1.0 + 0.03 * sin(ang * 4.0 + uTime * 1.3) * s;
    vS = s; vUv = uv; vD = 0.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

const STRAND_VERT = /* glsl */ `
  ${COMMON}
  uniform float uBellR, uBellH, uFrill, uWave;
  attribute vec4 aRoot;
  attribute float aLen;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 r = aRoot.xyz;
    vec3 l = position - r;
    float L = -l.y;
    float d = clamp(L / aLen, 0.0, 1.0);
    float rootS = clamp(length(r.xz) / uBellR, 0.0, 1.0);
    float kr = pulse(uPhase - 0.20 * clamp(1.0 - r.y / uBellH, 0.0, 1.0));
    r.xz *= bellScale(rootS, kr, uStrength, uFlare);
    r.y *= 1.0 + 0.9 * uStrength * kr;
    if (uFrill > 0.0) {
      float ang = atan(l.z, l.x);
      l.xz *= 1.0 + uFrill * sin(L * 11.0 / uSize + ang * 2.0 + aRoot.w * 9.0) * (0.4 + 0.6 * d);
    }
    float w = uTime * 2.1 + aRoot.w * 6.2831;
    float amp = uWave * uSize * pow(d, 1.15);
    float f1 = 1.7 + aRoot.w * 1.4, f2 = 1.3 + fract(aRoot.w * 7.3) * 1.2;
    vec3 off = vec3(sin(L * f1 / uSize - w) * amp, 0.0, cos(L * f2 / uSize - w * 0.85 + aRoot.w * 3.0) * amp);
    off.x += sin(L * 0.7 / uSize - uTime * 0.9 + aRoot.w * 11.0) * amp * 0.8;
    float kd = pulse(uPhase - 0.12 - d * 0.55);
    vec2 outDir = length(r.xz) > 1e-4 ? normalize(r.xz) : vec2(0.0);
    off.xz -= outDir * kd * 0.30 * d * uSize * smoothstep(0.3, 0.8, rootS);
    l.y *= 1.0 - 0.10 * kd;
    off += uDrag * pow(d, 1.5) * L;
    vec3 q = r + l + off;
    vS = 0.5; vUv = vec2(0.0); vD = d;
    vec4 mv = modelViewMatrix * vec4(q, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

export type JellyPartKind = 'bellBack' | 'bellFront' | 'gonads' | 'arms' | 'tentacles'

export interface JellyMaterialUniforms {
  uColor: THREE.IUniform<THREE.Color>
  uDeep: THREE.IUniform<THREE.Color>
  uOpacity: THREE.IUniform<number>
  uCanals: THREE.IUniform<number>
  uCanalCount: THREE.IUniform<number>
  uSolid: THREE.IUniform<number>
  uFlat: THREE.IUniform<number>
  uFrill: THREE.IUniform<number>
  uWave: THREE.IUniform<number>
}

export type JellyMaterial = THREE.ShaderMaterial & { uniforms: JellyShared & JellyMaterialUniforms }

export function createJellyMaterial(kind: JellyPartKind, shared: JellyShared): JellyMaterial {
  const isBell = kind === 'bellBack' || kind === 'bellFront' || kind === 'gonads'
  const uniforms: JellyShared & JellyMaterialUniforms = {
    ...shared,
    uColor: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uOpacity: { value: 0.5 },
    uCanals: { value: kind === 'bellBack' || kind === 'bellFront' ? 1 : 0 },
    uCanalCount: { value: 8 },
    uSolid: { value: 0 },
    uFlat: { value: kind === 'tentacles' ? 1 : kind === 'arms' ? 0.5 : 0 },
    uFrill: { value: kind === 'arms' ? 0.6 : 0 },
    uWave: { value: kind === 'arms' ? 0.12 : 0.24 },
  }
  const material = new THREE.ShaderMaterial({
    vertexShader: isBell ? BELL_VERT : STRAND_VERT,
    fragmentShader: FRAG,
    side:
      kind === 'bellBack'
        ? THREE.BackSide
        : kind === 'bellFront'
          ? THREE.FrontSide
          : THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.NormalBlending,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
  })
  return material as JellyMaterial
}

export interface JellyLook {
  base: string
  deep: string
  /** 0 = candy-solid, 1 = very clear */
  clarity: number
}

/** Map a look onto a part's material (per-part tweaks found during the D1 review rounds). */
export function applyLook(material: JellyMaterial, kind: JellyPartKind, look: JellyLook): void {
  const u = material.uniforms
  const opacity = THREE.MathUtils.lerp(0.95, 0.28, look.clarity)
  const solid = Math.max(0, 0.35 - look.clarity) * 1.6
  u.uColor.value.set(look.base)
  u.uDeep.value.set(look.deep)
  u.uOpacity.value = opacity
  u.uSolid.value = solid
  if (kind === 'gonads') {
    u.uColor.value.offsetHSL(0.03, 0.05, 0.12)
    u.uDeep.value.set(look.base)
    u.uOpacity.value = Math.min(1, opacity + 0.4)
    u.uSolid.value = Math.max(solid, 0.3)
  } else if (kind === 'tentacles') {
    u.uOpacity.value = Math.min(1, opacity + 0.3)
  } else if (kind === 'arms') {
    u.uDeep.value.set(look.base).offsetHSL(0, 0, -0.08)
    u.uOpacity.value = Math.min(1, opacity + 0.35)
  }
}
