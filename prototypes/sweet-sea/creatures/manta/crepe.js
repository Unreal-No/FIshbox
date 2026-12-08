// crepe.js: the crepe look shared by the manta and its crepe stack: a golden-cream batter with the
// lacy browned pattern a crepe gets from the pan (a network of fine brown lace, thicker in browned
// patches), and the tone knee that keeps the pastel from bleaching to white under the room light.
//
// GLSL helpers (include CREPE_GLSL in a fragment shader):
//   float crepeLace(vec2 p)       0..1 how browned the crepe is at p (model units)
//   vec3  crepeColor(vec2 p, float top)   the batter colour; top = 1 the pan side, 0 the pale side
//   float crepeHash(vec2 p)
export const CREPE_GLSL = /* glsl */`
float crepeHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 crepeHash2(vec2 p) { return vec2(crepeHash(p), crepeHash(p + 17.3)); }
float crepeNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(crepeHash(i), crepeHash(i + vec2(1, 0)), u.x), mix(crepeHash(i + vec2(0, 1)), crepeHash(i + vec2(1, 1)), u.x), u.y);
}
float crepeFbm(vec2 p) { return 0.55 * crepeNoise(p) + 0.3 * crepeNoise(p * 2.1 + 3.7) + 0.15 * crepeNoise(p * 4.3 + 9.1); }
// distance to the nearest cell border of a jittered grid (the lace network)
float crepeCells(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = g + 0.15 + 0.7 * crepeHash2(i + g) - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
float crepeLace(vec2 p) {
  float blotch = crepeFbm(p * 6.0);
  float e = crepeCells(p * 15.0 + crepeFbm(p * 9.0) * 0.9);
  float fine = 1.0 - smoothstep(0.02, 0.2, e);
  float e2 = crepeCells(p * 34.0 + 7.0);
  float tiny = (1.0 - smoothstep(0.03, 0.14, e2)) * 0.5;
  float browned = smoothstep(0.38, 0.78, blotch);
  return clamp(max(fine, tiny) * (0.3 + 0.7 * browned) + 0.45 * smoothstep(0.5, 0.9, blotch), 0.0, 1.0);
}
vec3 crepeColor(vec2 p, float top) {
  // (linear values) a warm golden pan side with toasted lace, a paler buttery underside
  vec3 batter = mix(vec3(0.9, 0.52, 0.22), vec3(0.8, 0.33, 0.075), top);
  vec3 brown = mix(vec3(0.66, 0.3, 0.1), vec3(0.4, 0.12, 0.025), top);
  float l = crepeLace(p) * mix(0.45, 1.0, top);
  return mix(batter, brown, l);
}
`;

// a soft knee on the brightest light plus some saturation back (as the other creatures do)
export const TONE_GLSL = /* glsl */`
  {
    float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float Lk = L > uKnee ? uKnee + (L - uKnee) * 0.3 : L;
    vec3 c = outgoingLight * (Lk / max(L, 1e-4));
    outgoingLight = max(vec3(0.0), Lk + (c - Lk) * uSat);
  }
`;
