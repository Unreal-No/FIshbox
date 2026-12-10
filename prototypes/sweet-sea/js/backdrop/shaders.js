// shaders.js: the backdrop's two passes.
//   SEA_*   one full-screen triangle pair: water gradient, god rays, caustics, far silhouettes (ridges,
//           a rock arch, candy-ribbon kelp, a whale gliding by), the sugar-sand seabed and the painted
//           props (decor.js), fogged by distance, then a soft vignette.
//   MOTE_*  one point cloud: marine snow, glowing plankton and bubble streams in 3 parallax layers.
// Both write sRGB straight to the screen (no tone mapping) and sit behind everything.

export const SEA_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }
`;

export const SEA_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uTime, uHW, uHH, uFloor, uTop, uAspectFix;
uniform vec3 uPointer; // x, y, active (0..1 eased)
uniform sampler2D uBack, uMid, uSway;
uniform vec3 cTop, cMid, cDeep, cBottom, cRay, cSandFar, cSandNear, cGlow;
uniform float kRays, kCaustic, kSil, kWhale, kVignette, kFogBack, kFogMid, kFogSway, kSunX, kSandLift;

float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n11(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
float n21(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm1(float x) { return n11(x) * 0.55 + n11(x * 2.1 + 3.7) * 0.3 + n11(x * 4.3 + 9.1) * 0.15; }

// soft caustic web (a few trig iterations; values ~0..1, sharp bright lines)
float caustic(vec2 q, float t) {
  vec2 p = mod(q, 6.2831853) - 250.0; // tileable; the large offset keeps the web thin everywhere
  vec2 i = p; float c = 1.0; const float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.0; c = 1.17 - pow(c, 1.4);
  return clamp(pow(max(c, 0.0), 8.0), 0.0, 1.0);
}

vec3 water(float h) {
  vec3 c = mix(cBottom, cDeep, smoothstep(0.0, 0.4, h));
  c = mix(c, cMid, smoothstep(0.3, 0.82, h));
  c = mix(c, cTop, pow(smoothstep(0.62, 1.05, h), 1.6));
  return c;
}

// whale: smooth union of ellipses, swimming +x, gentle tail beat
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float whale(vec2 q, float t) {
  float beat = sin(t * 0.9);
  float body = sdEll(q, vec2(1.6, 0.42));
  body = smin(body, sdEll(q - vec2(0.55, -0.12), vec2(1.0, 0.36)), 0.3);
  vec2 tq = q - vec2(-1.55, 0.05 + 0.08 * beat); // tail stock
  float stock = sdEll(tq, vec2(0.6, 0.16));
  vec2 fq = q - vec2(-2.1, 0.1 + 0.18 * beat);
  fq = mat2(cos(0.3 * beat), -sin(0.3 * beat), sin(0.3 * beat), cos(0.3 * beat)) * fq;
  float fluke = min(sdEll(fq - vec2(-0.1, 0.22), vec2(0.18, 0.32)), sdEll(fq - vec2(-0.1, -0.2), vec2(0.18, 0.3)));
  float fin = sdEll(q - vec2(0.45, -0.42), vec2(0.4, 0.09));
  return smin(smin(body, stock, 0.2), min(fluke, fin), 0.15);
}

void main() {
  float t = uTime;
  vec2 p = vec2((vUv.x * 2.0 - 1.0) * uHW, (vUv.y * 2.0 - 1.0) * uHH);
  float span = uHH - uFloor;
  float h = clamp((p.y - uFloor) / span, -0.2, 1.0); // 0 at the seabed, 1 at the top
  vec3 col = water(h);

  // surface glow, brighter around the sun
  vec2 sun = vec2(kSunX * uHW + sin(t * 0.05) * 1.2, uHH + 5.5);
  float sunD = length((p - vec2(sun.x, uHH)) * vec2(0.35, 1.0));
  col += cGlow * (0.55 * exp(-sunD * 0.45) * smoothstep(0.35, 1.0, h));

  // far ridges and a rock arch (two depth layers), fogged toward the water colour
  float rid1 = uFloor + 1.4 + fbm1(p.x * 0.18 + 11.0) * 2.4;
  float rid2 = uFloor + 0.7 + fbm1(p.x * 0.33 + 2.0) * 1.3;
  vec2 aq = p - vec2(-0.32 * uHW, uFloor + 0.4);
  float ar = length(aq * vec2(0.85, 1.0));
  float arch = (1.0 - smoothstep(0.0, 0.08, abs(ar - 2.55) - 0.55 - 0.15 * n11(atan(aq.y, aq.x) * 6.0))) * step(-0.2, aq.y);
  float far = max(1.0 - smoothstep(-0.05, 0.05, p.y - rid1), arch);
  float far2 = 1.0 - smoothstep(-0.04, 0.04, p.y - rid2);
  vec3 sil = col * vec3(0.8, 0.84, 0.92);
  col = mix(col, mix(sil, col, 0.45 + 0.35 * exp(-max(rid1 - p.y, 0.0) * 1.5)), far * kSil * 0.75);
  col = mix(col, sil * 0.92, far2 * kSil * 0.75);

  // candy-ribbon kelp, far away and swaying
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float x0 = (fract(fi * 0.371 + 0.13) * 2.0 - 1.0) * uHW;
    float tall = 0.45 + 0.35 * h11(fi * 3.1);
    float yy = (p.y - uFloor) / span;
    float sway = sin(yy * 4.0 + t * 0.35 + fi * 1.7) * 0.35 * yy + sin(t * 0.2 + fi) * 0.25 * yy * yy;
    float w = 0.16 * (1.0 - yy / tall * 0.7) * (0.7 + 0.3 * abs(cos(yy * 9.0 + fi)));
    float k = (1.0 - smoothstep(w * 0.6, w, abs(p.x - x0 - sway))) * step(0.0, yy) * (1.0 - smoothstep(tall - 0.08, tall, yy));
    vec3 kc = mix(col * vec3(1.05, 0.88, 1.08), col * vec3(0.82, 0.86, 1.0), step(0.5, fract(yy * 7.0 + fi)));
    col = mix(col, kc, k * kSil * 0.55);
  }

  // whale gliding far away (one pass every ~3 minutes)
  if (kWhale > 0.0) {
    float wt = t / 190.0;
    float wx = (fract(wt + 0.62) * 2.0 - 1.0) * (uHW + 6.0);
    float wy = uFloor + span * 0.62 + sin(t * 0.07) * 0.5;
    float d = whale((p - vec2(wx, wy)) / 1.15, t) * 1.15;
    float wm = 1.0 - smoothstep(-0.05, 0.12, d);
    col = mix(col, col * vec3(0.74, 0.8, 0.92), wm * kWhale);
    col += cGlow * 0.06 * kWhale * (1.0 - smoothstep(0.0, 0.15, abs(d + 0.06))) * step(wy + 0.1, p.y); // faint rim from above
  }

  // god rays from the surface, slanting and slowly swaying
  vec2 rp = p - sun;
  float a = atan(rp.x, -rp.y) + sin(t * 0.11) * 0.02;
  float r1 = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(a * 26.0 + t * 0.16));
  float r2 = smoothstep(0.65, 1.0, 0.5 + 0.5 * sin(a * 43.0 - t * 0.12 + 1.3));
  float r3 = smoothstep(0.4, 1.0, 0.5 + 0.5 * sin(a * 11.0 + t * 0.07 + 2.0));
  float rays = (r1 * 0.55 + r2 * 0.35 + r3 * 0.45) * (0.65 + 0.35 * n11(a * 30.0 + t * 0.2));
  rays *= smoothstep(-0.1, 0.95, h) * (0.35 + 0.65 * smoothstep(0.3, 1.0, h)) * smoothstep(0.75, 0.15, abs(a));
  col += cRay * rays * kRays;

  // caustic shimmer near the surface
  float cs = caustic(p * vec2(1.3, 2.0) + vec2(0.0, t * 0.1), t * 0.35);
  col += cRay * cs * kCaustic * 0.35 * smoothstep(0.78, 1.0, h);

  // seabed: back sand rising a little behind the homes, the flat front strip under them
  float dune = uFloor + kSandLift + (fbm1(p.x * 0.4 + 5.0) - 0.5) * 0.28;
  float sand = 1.0 - smoothstep(-0.03, 0.03, p.y - dune);
  if (sand > 0.0) {
    float dz = clamp((dune - p.y) / (dune + uHH), 0.0, 1.0); // 0 far (dune edge) → 1 near (bottom)
    vec3 sc = mix(cSandFar, cSandNear, smoothstep(0.0, 1.0, dz));
    sc *= 0.92 + 0.08 * n21(vec2(p.x * 3.0, p.y * 9.0)); // ripples in the sugar sand
    sc *= 0.95 + 0.05 * sin(p.x * 4.0 + n11(p.y * 7.0) * 3.0 + p.y * 18.0);
    float persp = 1.0 / (0.4 + dz * 1.2);
    float sc2 = caustic(vec2(p.x * 1.9, (dune - p.y) * 4.5 * persp + 30.0), t * 0.4);
    sc += cRay * sc2 * kCaustic * (0.3 + 0.4 * dz);
    vec2 gp = floor(p * vec2(38.0, 70.0));
    float g = h21(gp); // sugar-grain glints
    sc += vec3(1.0, 0.95, 1.0) * step(0.985, g) * pow(0.5 + 0.5 * sin(t * (1.0 + g * 3.0) + g * 40.0), 12.0) * 0.6 * dz;
    sc = mix(col, sc, 0.55 + 0.45 * smoothstep(0.0, 0.35, dz)); // far sand dissolves into the water
    col = mix(col, sc, sand);
  }
  // haze band where the seabed meets the water
  col += cGlow * 0.07 * exp(-abs(p.y - dune - 0.25) * 2.2);

  // painted props: far (heavily fogged), sway grass (bent by the current), near
  float dv = (uTop - p.y) / (uTop + uHH);
  if (dv > 0.0) {
    vec2 du = vec2(vUv.x, 1.0 - dv);
    vec4 b = texture2D(uBack, du);
    col = mix(col, mix(b.rgb, water(h) * 1.05, kFogBack), b.a);
    float lift = max(p.y - uFloor + 0.2, 0.0);
    vec2 sw = du + vec2((sin(t * 0.8 + p.x * 1.3) * 0.06 + sin(t * 1.7 + p.x * 3.1) * 0.015) * pow(lift, 1.4) / (2.0 * uHW), 0.0);
    vec4 s = texture2D(uSway, sw);
    col = mix(col, mix(s.rgb, water(h), kFogSway), s.a);
    vec4 m = texture2D(uMid, du);
    float fm = kFogMid * mix(0.08, 1.0, smoothstep(uFloor - 0.3, uFloor + 0.4, p.y)); // the strip is close: little fog
    vec3 mc = mix(m.rgb, water(max(h, 0.12)), fm);
    mc += cRay * caustic(p * vec2(2.0, 2.8) + 7.0, t * 0.4) * kCaustic * 0.25;
    col = mix(col, mc, m.a);
  }

  // vignette keeps the eye in the middle and the edges calm
  vec2 vq = vUv - 0.5; vq.x *= uAspectFix;
  col *= 1.0 - kVignette * smoothstep(0.35, 0.95, length(vq * vec2(1.0, 1.15)));
  // dithering stops banding in the long gradients
  col += (h21(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const MOTE_VERT = /* glsl */`
attribute vec4 aSeed; // x0, y0, layer (0 far .. 2 near), kind (0 snow, 1 plankton, 2 bubble) + rand
uniform float uTime, uHW, uHH, uFloor, uPxPerUnit;
uniform vec3 uPointer;
varying vec4 vCol;
varying float vKind;
float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
void main() {
  float layer = aSeed.z, kind = floor(aSeed.w), rnd = fract(aSeed.w);
  float t = uTime;
  float near = 0.55 + 0.3 * layer;
  float w = 2.0 * uHW + 1.0, top = uHH + 0.4, bot = uFloor - 0.2;
  vec2 pos; float size; vec4 col;
  if (kind < 0.5) { // marine snow: slow fall, side drift
    float fall = 0.05 + 0.06 * layer + 0.03 * rnd;
    pos.y = bot + fract(aSeed.y - t * fall / (top - bot)) * (top - bot);
    pos.x = -uHW - 0.5 + fract(aSeed.x + t * 0.004 * (layer + 1.0)) * w + sin(t * 0.3 + rnd * 40.0) * 0.15;
    size = (0.026 + 0.02 * layer) * (0.7 + 0.6 * rnd);
    col = vec4(0.85, 0.93, 1.0, (0.16 + 0.12 * layer) * (0.6 + 0.4 * rnd));
  } else if (kind < 1.5) { // glowing plankton: slow wander, pulse
    pos.x = -uHW + aSeed.x * 2.0 * uHW + sin(t * (0.05 + 0.05 * rnd) + rnd * 30.0) * 1.2;
    pos.y = uFloor + 0.5 + aSeed.y * (uHH - uFloor - 0.7) + cos(t * (0.04 + 0.05 * rnd) + rnd * 17.0) * 0.7;
    size = (0.1 + 0.08 * layer) * (0.8 + 0.4 * rnd);
    vec3 c = rnd < 0.33 ? vec3(0.55, 0.95, 1.0) : rnd < 0.66 ? vec3(1.0, 0.68, 0.88) : vec3(0.8, 0.7, 1.0);
    float pulse = 0.55 + 0.45 * sin(t * (0.7 + rnd) + rnd * 50.0);
    col = vec4(c, (0.22 + 0.2 * layer) * pulse);
  } else { // bubble streams from three vents on the back sand, on for a while then quiet
    float vent = floor(aSeed.x * 3.0);
    float vx = (fract(vent * 0.618 + 0.21) * 1.7 - 0.85) * uHW;
    float rise = 0.55 + 0.15 * rnd;
    float life = (top - uFloor) / rise;
    float age = fract(aSeed.y + t / life) * life;
    float born = t - age;
    float gate = fract(born / 26.0 + vent * 0.37);
    float on = step(gate, 0.38);
    pos.y = uFloor + 0.35 + age * rise;
    pos.x = vx + sin(age * 2.4 + rnd * 6.0) * 0.06 * (1.0 + age * 0.1);
    size = (0.05 + 0.05 * rnd) * (1.0 + age * 0.03);
    col = vec4(0.8, 0.95, 1.0, 0.55 * on * smoothstep(0.0, 0.6, age));
    layer = 1.0;
  }
  // parallax: the near layers lean a touch away from the pointer
  pos += (uPointer.xy * 0.02) * (layer - 1.0) * uPointer.z;
  // plankton brighten and drift out of the pointer's way
  if (kind > 0.5 && kind < 1.5) {
    vec2 d = pos - uPointer.xy; float l = length(d);
    float k = uPointer.z * (1.0 - smoothstep(0.0, 2.6, l));
    pos += normalize(d + 1e-4) * k * 0.9;
    col.a *= 1.0 + 1.6 * k;
    size *= 1.0 + 0.5 * k;
  }
  // fade near the seabed so motes do not float in front of the sand
  col.a *= smoothstep(uFloor - 0.1, uFloor + 0.5, pos.y);
  vCol = col; vKind = kind;
  gl_Position = vec4(pos.x / uHW, pos.y / uHH, 0.9998, 1.0);
  gl_PointSize = max(1.5, size * uPxPerUnit * (kind > 0.5 && kind < 1.5 ? 2.6 : 2.0));
}
`;

export const MOTE_FRAG = /* glsl */`
precision mediump float;
varying vec4 vCol;
varying float vKind;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q);
  if (r > 1.0) discard;
  float a;
  if (vKind < 0.5) a = 1.0 - smoothstep(0.2, 1.0, r);
  else if (vKind < 1.5) a = exp(-r * r * 9.0) * 1.2 + exp(-r * r * 2.5) * 0.35; // core + halo
  else {
    a = smoothstep(0.62, 0.86, r) * (1.0 - smoothstep(0.86, 1.0, r)) * 0.9 + 0.08;
    a += (1.0 - smoothstep(0.0, 0.28, length(q - vec2(-0.35, -0.35)))) * 0.9; // glint
  }
  gl_FragColor = vec4(vCol.rgb * a * vCol.a, 0.0);
}
`;
