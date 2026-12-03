import { describe, expect, it } from 'vitest'
import {
  COLOR_PRESETS,
  JellyfishModel,
  bellScale,
  createRng,
  defaultJellyfish,
  parseCreature,
  pulse,
} from '../src'

describe('pulse', () => {
  it('stays in 0..1 and is continuous across the whole cycle', () => {
    let prev = pulse(0)
    for (let i = 1; i <= 2000; i++) {
      const v = pulse(i / 1000)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      expect(Math.abs(v - prev)).toBeLessThan(0.02)
      prev = v
    }
  })

  it('contracts fast and relaxes slowly', () => {
    expect(pulse(0)).toBe(0)
    expect(pulse(0.28)).toBeCloseTo(1)
    expect(pulse(0.14)).toBeCloseTo(0.5, 1)
    expect(pulse(0.64)).toBeCloseTo(0.5, 1)
  })

  it('squeezes the rim more than the apex, and the whole bell visibly', () => {
    const rim = bellScale(1, 1, 0.36, 0.08)
    const apex = bellScale(0, 1, 0.36, 0.08)
    expect(rim).toBeLessThan(apex)
    expect(1 - rim).toBeGreaterThan(0.3)
    expect(bellScale(1, 0, 0.36, 0.08)).toBeGreaterThan(1)
  })
})

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = createRng(42)
    const b = createRng(42)
    const c = createRng(43)
    const sa = [a(), a(), a()]
    expect([b(), b(), b()]).toEqual(sa)
    expect([c(), c(), c()]).not.toEqual(sa)
    sa.forEach((v) => expect(v).toBeGreaterThanOrEqual(0))
    sa.forEach((v) => expect(v).toBeLessThan(1))
  })
})

describe('creature document', () => {
  const doc = defaultJellyfish(7, COLOR_PRESETS[0]!)

  it('fills defaults and round-trips through JSON', () => {
    const again = parseCreature(JSON.parse(JSON.stringify(doc)))
    expect(again.ok).toBe(true)
    if (again.ok) expect(again.doc).toEqual(doc)
  })

  it('clamps out-of-range numbers instead of breaking geometry', () => {
    const raw = JSON.parse(JSON.stringify(doc))
    raw.parts[0].params.radius = 99
    raw.parts[3].params.count = -5
    raw.motion.pulseStrength = 3
    const r = parseCreature(raw)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const bell = r.doc.parts.find((p) => p.type === 'bell')!
    expect(bell.type === 'bell' && bell.params.radius).toBe(2)
    const tent = r.doc.parts.find((p) => p.type === 'tentacles')!
    expect(tent.type === 'tentacles' && tent.params.count).toBe(0)
    expect(r.doc.motion.pulseStrength).toBe(0.5)
  })

  it('rejects unknown keys, bad colours, dangling references and missing bells', () => {
    const extra = { ...JSON.parse(JSON.stringify(doc)), script: 'alert(1)' }
    expect(parseCreature(extra).ok).toBe(false)

    const color = JSON.parse(JSON.stringify(doc))
    color.materials.body.base = 'red'
    expect(parseCreature(color).ok).toBe(false)

    const dangling = JSON.parse(JSON.stringify(doc))
    dangling.parts[1].material = 'nope'
    const r = parseCreature(dangling)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.join()).toContain('unknown material')

    const noBell = JSON.parse(JSON.stringify(doc))
    noBell.parts = noBell.parts.filter((p: { type: string }) => p.type !== 'bell')
    noBell.parts.forEach((p: { parent: string | null }) => (p.parent = null))
    expect(parseCreature(noBell).ok).toBe(false)

    expect(parseCreature(null).ok).toBe(false)
    expect(parseCreature({ ...JSON.parse(JSON.stringify(doc)), version: 2 }).ok).toBe(false)
  })
})

function hashModel(model: JellyfishModel): number {
  let h = 0
  model.group.traverse((o) => {
    const mesh = o as unknown as {
      geometry?: { attributes: { position: { array: ArrayLike<number> } } }
    }
    const arr = mesh.geometry?.attributes.position.array
    if (!arr) return
    for (let i = 0; i < arr.length; i += 7) h = (h * 31 + Math.round(arr[i]! * 1e4)) | 0
  })
  return h
}

describe('jellyfish model', () => {
  it('builds valid geometry deterministically from the seed', () => {
    const a = new JellyfishModel(defaultJellyfish(11, COLOR_PRESETS[1]!))
    const b = new JellyfishModel(defaultJellyfish(11, COLOR_PRESETS[2]!))
    const c = new JellyfishModel(defaultJellyfish(12, COLOR_PRESETS[1]!))
    expect(hashModel(a)).toBe(hashModel(b))
    expect(hashModel(a)).not.toBe(hashModel(c))
    ;[a, b, c].forEach((m) => m.dispose())
  })

  it('stays inside the per-creature budget (≤ 40k triangles, ≤ 8 draw calls)', () => {
    const m = new JellyfishModel(defaultJellyfish(3, COLOR_PRESETS[0]!))
    expect(m.triangleCount()).toBeLessThanOrEqual(40_000)
    expect(m.group.children.length).toBeLessThanOrEqual(8)
    m.dispose()
  })

  it('handles zero tentacles and arms', () => {
    const doc = defaultJellyfish(5, COLOR_PRESETS[0]!)
    const parsed = parseCreature({
      ...doc,
      parts: doc.parts.map((p) =>
        p.type === 'tentacles' || p.type === 'oralArms' || p.type === 'gonads'
          ? { ...p, params: { ...p.params, count: 0 } }
          : p,
      ),
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) new JellyfishModel(parsed.doc).dispose()
  })

  it('re-colours without touching geometry', () => {
    const m = new JellyfishModel(defaultJellyfish(9, COLOR_PRESETS[0]!))
    const before = hashModel(m)
    m.setAllMaterials({ base: '#72f0c9', deep: '#0f6f62', clarity: 0.2 })
    expect(hashModel(m)).toBe(before)
    expect(m.document.materials.body?.base).toBe('#72f0c9')
    m.dispose()
  })
})
