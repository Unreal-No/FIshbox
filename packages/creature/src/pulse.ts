/**
 * Jellyfish bell pulse. One cycle: a fast contraction (first 28% of the period), then a slow
 * relaxation. Returns 0 (relaxed) .. 1 (fully contracted). Continuous at every phase.
 */
export const CONTRACT_PORTION = 0.28

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}

export function pulse(phase: number): number {
  const x = phase - Math.floor(phase)
  return x < CONTRACT_PORTION
    ? smoothstep(0, CONTRACT_PORTION, x)
    : 1 - smoothstep(CONTRACT_PORTION, 1, x)
}

/**
 * Radial scale of the bell at normalized depth `s` (0 = apex, 1 = rim) for contraction `k`.
 * The whole bell squeezes (rim most); when relaxed the rim flares slightly.
 */
export function bellScale(s: number, k: number, strength: number, flare: number): number {
  return 1 - strength * k * (0.3 + 0.7 * s) + flare * (1 - k) * s * s
}

/** GLSL twins of the functions above; keep them in sync. */
export const PULSE_GLSL = /* glsl */ `
  float pulse(float ph){ float x = fract(ph); return x < ${CONTRACT_PORTION.toFixed(2)} ? smoothstep(0.0, ${CONTRACT_PORTION.toFixed(2)}, x) : 1.0 - smoothstep(${CONTRACT_PORTION.toFixed(2)}, 1.0, x); }
  float bellScale(float s, float k, float strength, float flare){ return 1.0 - strength*k*(0.3 + 0.7*s) + flare*(1.0-k)*s*s; }
`
