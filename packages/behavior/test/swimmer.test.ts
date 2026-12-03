import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createRng } from '@fishbox/creature'
import {
  DEFAULT_SETTINGS,
  Swimmer,
  bellFloor,
  capTilt,
  normalizeSettings,
  parseTrayCommand,
  type Pointer,
} from '../src'

const bounds = { hw: 11.2, hh: 6.3, floor: -5.9 }

function school(n: number, seed: number) {
  const rng = createRng(seed)
  const fish: Swimmer[] = []
  for (let i = 0; i < n; i++) {
    const size = 0.55 + rng() * 0.55
    fish.push(new Swimmer({ size, period: 1.6 + size * 0.9, tiltMax: 0.45, rng, bounds }))
  }
  return { fish, rng }
}

function run(
  fish: Swimmer[],
  rng: () => number,
  seconds: number,
  pointer: Pointer,
  each?: () => void,
) {
  const dt = 1 / 30
  for (let i = 0; i < seconds * 30; i++) {
    const t = i * dt
    for (const f of fish) f.update(dt, { t, bounds, others: fish, pointer, rng })
    each?.()
  }
}

const noPointer: Pointer = { active: false, x: 0, y: 0 }

describe('swimmer', () => {
  it('keeps every bell on screen, upright and finite for two minutes', () => {
    const { fish, rng } = school(8, 1)
    let worstTilt = 0
    run(fish, rng, 120, noPointer, () => {
      for (const f of fish) {
        expect(Number.isFinite(f.pos.x + f.pos.y + f.pos.z)).toBe(true)
        expect(Math.abs(f.pos.x)).toBeLessThanOrEqual(bounds.hw - 0.9 * f.size + 1e-9)
        expect(f.pos.y).toBeLessThanOrEqual(bounds.hh - 1.25 * f.size + 1e-9)
        expect(f.pos.y).toBeGreaterThanOrEqual(bellFloor(bounds, f.size) - 1e-9)
        worstTilt = Math.max(worstTilt, Math.acos(Math.min(1, f.up.y)))
      }
    })
    expect(worstTilt).toBeLessThanOrEqual(0.45 + 0.1 + 1e-6)
  })

  it('is deterministic for the same seed', () => {
    const a = school(4, 9)
    const b = school(4, 9)
    run(a.fish, a.rng, 20, noPointer)
    run(b.fish, b.rng, 20, noPointer)
    a.fish.forEach((f, i) => expect(f.pos.toArray()).toEqual(b.fish[i]!.pos.toArray()))
  })

  it('actually travels and does not clump', () => {
    const { fish, rng } = school(5, 3)
    const start = fish.map((f) => f.pos.clone())
    let closeFrames = 0
    let frames = 0
    run(fish, rng, 60, noPointer, () => {
      frames++
      for (let i = 0; i < fish.length; i++)
        for (let j = i + 1; j < fish.length; j++) {
          const a = fish[i]!
          const b = fish[j]!
          if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) < 0.6 * (a.size + b.size))
            closeFrames++
        }
    })
    fish.forEach((f, i) => expect(f.pos.distanceTo(start[i]!)).toBeGreaterThan(0.5))
    expect(closeFrames / frames).toBeLessThan(0.1)
  })

  it('moves away from a nearby pointer', () => {
    const { fish, rng } = school(1, 5)
    const f = fish[0]!
    f.pos.set(0, 0, 0)
    f.vel.set(0, 0, 0)
    const pointer: Pointer = { active: true, x: 0.6, y: 0 }
    run(fish, rng, 3, pointer)
    expect(f.pos.x).toBeLessThan(0)
    expect(f.excite).toBeGreaterThan(0)
  })

  it('caps tilt even for degenerate directions', () => {
    const v = new THREE.Vector3(0, -1, 0)
    capTilt(v, 0.45)
    expect(v.length()).toBeCloseTo(1)
    expect(Math.acos(v.y)).toBeCloseTo(0.45)
    const w = new THREE.Vector3(1, 0, 0)
    capTilt(w, 0.45)
    expect(Math.acos(w.y)).toBeCloseTo(0.45)
    expect(w.x).toBeGreaterThan(0)
  })
})

describe('overlay settings', () => {
  const ids = ['blue', 'pink']
  it('repairs broken or foreign files', () => {
    expect(normalizeSettings(null, ids)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings('garbage', ids)).toEqual(DEFAULT_SETTINGS)
    expect(
      normalizeSettings({ count: 99, color: 'gold', clarity: -1, paused: 'yes' }, ids),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      count: 10,
      clarity: 0,
    })
    expect(normalizeSettings({ count: 3, color: 'pink', paused: true }, ids)).toMatchObject({
      count: 3,
      color: 'pink',
      paused: true,
    })
  })

  it('parses only the tray commands it knows', () => {
    expect(parseTrayCommand('count-8')).toEqual({ kind: 'count', value: 8 })
    expect(parseTrayCommand('count-7')).toBeNull()
    expect(parseTrayCommand('color-mint')).toEqual({ kind: 'color', value: 'mint' })
    expect(parseTrayCommand('clarity-50')).toEqual({ kind: 'clarity', value: 0.5 })
    expect(parseTrayCommand('pause-on')).toEqual({ kind: 'pause', value: true })
    expect(parseTrayCommand('fshide-off')).toEqual({ kind: 'fshide', value: false })
    expect(parseTrayCommand('quit')).toEqual({ kind: 'quit' })
    expect(parseTrayCommand('rm -rf')).toBeNull()
  })
})
