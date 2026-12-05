import { describe, expect, it } from 'vitest'
import { compile, sdEllipsoid, sdRoundCone, smin, hexToRgb } from '../src/sdf.mjs'
import { meshSpec } from '../src/mesh.mjs'
import { writeGlb } from '../src/glb.mjs'

const ball = (extra = []) => ({
  bounds: [
    [-1.5, -1.5, -1.5],
    [1.5, 1.5, 1.5],
  ],
  resolution: 48,
  smooth: 0,
  parts: [{ id: 'ball', shape: 'sphere', radius: 1, color: '#ff0000', zone: 'body' }, ...extra],
})

describe('sdf', () => {
  it('ellipsoid and round cone are signed distances', () => {
    expect(sdEllipsoid(0, 0, 0, 1, 1, 1)).toBeCloseTo(-1)
    expect(sdEllipsoid(2, 0, 0, 1, 1, 1)).toBeCloseTo(1)
    expect(sdRoundCone(0, 2, 0, [0, 0, 0], [1, 0, 0], 0.5, 0.25)).toBeCloseTo(1.5)
    expect(sdRoundCone(0.5, 0, 0, [0, 0, 0], [1, 0, 0], 0.5, 0.5)).toBeLessThan(0)
  })
  it('smooth union never exceeds the hard union and is equal far apart', () => {
    expect(smin(1, 5, 0.2)).toBe(1)
    expect(smin(1, 1.05, 0.2)).toBeLessThan(1)
  })
  it('mirror duplicates a part across z', () => {
    const { parts } = compile(
      ball([
        { id: 'ear', shape: 'sphere', center: [0, 0, 1], radius: 0.3, mirror: true, blend: 0.1 },
      ]),
    )
    expect(parts.map((p) => p.id)).toEqual(['ball', 'ear', 'ear~mirror'])
    expect(parts[2].d(0, 0, -1)).toBeCloseTo(-0.3)
  })
  it('rejects unknown shapes and ops with a clear message', () => {
    expect(() => compile(ball([{ id: 'x', shape: 'blob' }]))).toThrow(/unknown shape/)
    expect(() => compile(ball([{ id: 'x', shape: 'sphere', radius: 1, op: 'melt' }]))).toThrow(
      /op must be/,
    )
  })
  it('converts sRGB hex to linear', () => {
    expect(hexToRgb('#ffffff')).toEqual([1, 1, 1])
    expect(hexToRgb('#808080')[0]).toBeCloseTo(0.216, 2)
    expect(hexToRgb('red')).toBeNull()
  })
})

describe('mesh', () => {
  it('meshes a unit sphere close to its true radius, closed and outward-facing', () => {
    const m = meshSpec(ball())
    expect(m.stats.clippedByBounds).toBe(false)
    let maxErr = 0
    for (let v = 0; v < m.positions.length; v += 3) {
      const r = Math.hypot(m.positions[v], m.positions[v + 1], m.positions[v + 2])
      maxErr = Math.max(maxErr, Math.abs(r - 1))
      // normal points outward
      expect(
        m.normals[v] * m.positions[v] +
          m.normals[v + 1] * m.positions[v + 1] +
          m.normals[v + 2] * m.positions[v + 2],
      ).toBeGreaterThan(0)
    }
    expect(maxErr).toBeLessThan(0.03)
    // closed: every edge shared by exactly two triangles
    const edges = new Map()
    for (let t = 0; t < m.indices.length; t += 3)
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const i = m.indices[t + a],
          j = m.indices[t + b]
        const k = i < j ? `${i}_${j}` : `${j}_${i}`
        edges.set(k, (edges.get(k) ?? 0) + 1)
      }
    expect([...edges.values()].every((n) => n === 2)).toBe(true)
  })
  it('flags a surface cut open by the bounds', () => {
    const spec = ball()
    spec.bounds = [
      [-0.5, -1.5, -1.5],
      [1.5, 1.5, 1.5],
    ]
    expect(meshSpec(spec).stats.clippedByBounds).toBe(true)
  })
  it('subtraction carves, colours and zones follow parts', () => {
    const m = meshSpec(
      ball([
        {
          id: 'bite',
          shape: 'sphere',
          center: [1, 0, 0],
          radius: 0.5,
          op: 'sub',
          color: '#0000ff',
          zone: 'mouth',
        },
      ]),
    )
    expect(m.stats.bbox[1][0]).toBeLessThan(0.95)
    expect(m.zoneNames).toEqual(['body', 'mouth'])
    let sawMouth = false
    for (let v = 0; v < m.zones.length; v++) if (m.zones[v] === 1) sawMouth = true
    expect(sawMouth).toBe(true)
  })
})

describe('glb', () => {
  it('writes a valid glTF binary header and JSON chunk', () => {
    const glb = writeGlb(meshSpec(ball()), { name: 'ball' })
    expect(glb.readUInt32LE(0)).toBe(0x46546c67)
    expect(glb.readUInt32LE(4)).toBe(2)
    expect(glb.readUInt32LE(8)).toBe(glb.length)
    const jsonLen = glb.readUInt32LE(12)
    const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'))
    expect(json.meshes[0].primitives[0].attributes).toMatchObject({
      POSITION: 0,
      NORMAL: 1,
      COLOR_0: 2,
      _ZONE: 3,
    })
    expect(json.accessors[0].min.length).toBe(3)
  })
})

describe('solid parts', () => {
  it('paint their own surface without blending', () => {
    const m = meshSpec(
      ball([
        {
          id: 'eye',
          shape: 'sphere',
          center: [0.95, 0, 0],
          radius: 0.2,
          color: '#000000',
          solid: true,
          zone: 'eye',
        },
      ]),
    )
    let black = 0
    for (let v = 0; v < m.colors.length; v += 3)
      if (m.colors[v] === 0 && m.colors[v + 1] === 0) black++
    expect(black).toBeGreaterThan(10)
  })
})
