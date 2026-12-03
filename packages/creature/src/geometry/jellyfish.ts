import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rng } from '../rng'

export interface BellShape {
  radius: number
  /** absolute height */
  height: number
}

/**
 * Bell as a lathe: outer dome from apex to rim, then the inner (subumbrella) surface back to the
 * axis, which gives the rim a visible thickness. y = 0 at the rim, y = height at the apex.
 */
export function buildBell(
  { radius, height }: BellShape,
  radialSegments = 72,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  const N = 28
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * Math.PI * 0.5 * 1.04
    pts.push(
      new THREE.Vector2(
        radius * Math.sin(th) + 0.0001,
        height * Math.pow(Math.max(Math.cos(th), 0), 0.75),
      ),
    )
  }
  const lip: Array<[number, number]> = [
    [0.97, -0.03],
    [0.86, 0.05],
    [0.66, 0.2],
    [0.42, 0.33],
    [0.18, 0.4],
    [0.0001, 0.42],
  ]
  for (const [x, y] of lip) pts.push(new THREE.Vector2(x * radius, y * height))
  return new THREE.LatheGeometry(pts.reverse(), radialSegments)
}

export interface StrandOptions {
  length: number
  rTop: number
  rBot: number
  radial: number
  segments: number
  /** ± fraction of length randomization */
  jitter: number
}

/**
 * Many tapered tubes merged into one geometry (one draw call). Every vertex carries its strand's
 * root (`aRoot.xyz`), a per-strand seed (`aRoot.w`) and the strand length (`aLen`) so the vertex
 * shader can bend each strand as a travelling wave.
 */
export function buildStrands(
  roots: ReadonlyArray<readonly [number, number, number]>,
  opts: StrandOptions,
  rng: Rng,
): THREE.BufferGeometry {
  if (roots.length === 0) return new THREE.BufferGeometry()
  const parts = roots.map(([x, y, z]) => {
    const seed = rng()
    const len = opts.length * (1 - opts.jitter + rng() * opts.jitter * 2)
    const g = new THREE.CylinderGeometry(
      opts.rTop,
      opts.rBot,
      len,
      opts.radial,
      opts.segments,
      true,
    )
    g.translate(x, y - len / 2, z)
    const n = g.attributes.position!.count
    const root = new Float32Array(n * 4)
    const lens = new Float32Array(n)
    for (let k = 0; k < n; k++) {
      root.set([x, y, z, seed], k * 4)
      lens[k] = len
    }
    g.setAttribute('aRoot', new THREE.BufferAttribute(root, 4))
    g.setAttribute('aLen', new THREE.BufferAttribute(lens, 1))
    return g
  })
  const merged = mergeGeometries(parts)
  parts.forEach((g) => g.dispose())
  if (!merged) throw new Error('strand geometries could not be merged')
  return merged
}

export function rimRoots(count: number, radius: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2
    out.push([Math.cos(a) * radius * 0.95, 0, Math.sin(a) * radius * 0.95])
  }
  return out
}

export function armRoots(
  count: number,
  radius: number,
  height: number,
): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let k = 0; k < count; k++) {
    const a = (k / Math.max(count, 1)) * Math.PI * 2 + 0.4
    out.push([Math.cos(a) * radius * 0.12, height * 0.37, Math.sin(a) * radius * 0.12])
  }
  return out
}

/** Horseshoe-shaped gonads inside the bell. Uses the bell shader, so they squeeze with it. */
export function buildGonads(
  count: number,
  size: number,
  radius: number,
  height: number,
): THREE.BufferGeometry {
  if (count === 0) return new THREE.BufferGeometry()
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const g = new THREE.TorusGeometry(size * radius, size * radius * 0.22, 10, 36, Math.PI * 1.4)
    g.rotateX(Math.PI / 2)
    g.rotateY(a + 0.6)
    g.translate(Math.cos(a) * radius * 0.3, height * 0.5, Math.sin(a) * radius * 0.3)
    parts.push(g)
  }
  const merged = mergeGeometries(parts)
  parts.forEach((g) => g.dispose())
  if (!merged) throw new Error('gonad geometries could not be merged')
  return merged
}

/** Throws if a geometry has NaN positions or out-of-range indices. */
export function assertValidGeometry(g: THREE.BufferGeometry, label: string): void {
  const pos = g.attributes.position
  if (!pos) return
  const arr = pos.array as ArrayLike<number>
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i]!)) throw new Error(`${label}: non-finite position at ${i}`)
  }
  const index = g.index
  if (index) {
    const idx = index.array as ArrayLike<number>
    for (let i = 0; i < idx.length; i++) {
      if (idx[i]! >= pos.count) throw new Error(`${label}: index ${idx[i]} out of range`)
    }
  }
}
