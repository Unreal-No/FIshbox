// Marching cubes over a compiled SDF → an indexed, welded mesh with gradient normals,
// blended part colours and per-vertex zones.
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js'
import { compile, hexToRgb } from './sdf.mjs'

// corner offsets in the order the tables expect (Paul Bourke)
const CORNER = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
]
// each edge: [corner a, corner b, axis, origin offset of the grid edge]
const EDGE = [
  [0, 1, 0, [0, 0, 0]],
  [1, 2, 1, [1, 0, 0]],
  [3, 2, 0, [0, 1, 0]],
  [0, 3, 1, [0, 0, 0]],
  [4, 5, 0, [0, 0, 1]],
  [5, 6, 1, [1, 0, 1]],
  [7, 6, 0, [0, 1, 1]],
  [4, 7, 1, [0, 0, 1]],
  [0, 4, 2, [0, 0, 0]],
  [1, 5, 2, [1, 0, 0]],
  [2, 6, 2, [1, 1, 0]],
  [3, 7, 2, [0, 1, 0]],
]

/**
 * @param {object} spec  sculpt spec (see AGENTS.md)
 * @returns {{positions: Float32Array, normals: Float32Array, colors: Float32Array, zones: Float32Array,
 *            zoneNames: string[], indices: Uint32Array, stats: object}}
 */
export function meshSpec(spec) {
  const t0 = Date.now()
  const { field, parts } = compile(spec)
  const base = meshField({
    field,
    bounds: spec.bounds,
    resolution: spec.resolution,
    smooth: spec.smooth,
  })
  const { positions, vcount, step } = base
  return {
    ...base,
    ...paintParts(spec, parts, positions, vcount, step),
    stats: { ...base.stats, ms: Date.now() - t0 },
  }
}

/**
 * Marching cubes for any signed field (negative inside): welded, smoothed, gradient normals,
 * outward winding. Used by sculpt specs and by image → 3D.
 */
export function meshField({ field, bounds, resolution, smooth }) {
  const t0 = Date.now()
  const spec = { smooth }
  const [[x0, y0, z0], [x1, y1, z1]] = bounds
  const res = resolution ?? 128
  const longest = Math.max(x1 - x0, y1 - y0, z1 - z0)
  const step = longest / res
  const nx = Math.ceil((x1 - x0) / step) + 1,
    ny = Math.ceil((y1 - y0) / step) + 1,
    nz = Math.ceil((z1 - z0) / step) + 1
  const idx = (i, j, k) => (k * ny + j) * nx + i

  // sample the field
  const values = new Float32Array(nx * ny * nz)
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        values[idx(i, j, k)] = field(x0 + i * step, y0 + j * step, z0 + k * step)

  // warn if the surface touches the bounds (it would be cut open)
  let clipped = false
  for (let k = 0; k < nz && !clipped; k++)
    for (let j = 0; j < ny && !clipped; j++)
      for (const i of [0, nx - 1])
        if (values[idx(i, j, k)] < 0) {
          clipped = true
          break
        }
  for (let k = 0; k < nz && !clipped; k++)
    for (let i = 0; i < nx && !clipped; i++)
      for (const j of [0, ny - 1])
        if (values[idx(i, j, k)] < 0) {
          clipped = true
          break
        }
  for (let j = 0; j < ny && !clipped; j++)
    for (let i = 0; i < nx && !clipped; i++)
      for (const k of [0, nz - 1])
        if (values[idx(i, j, k)] < 0) {
          clipped = true
          break
        }

  const pos = []
  const index = []
  const edgeVertex = new Map() // grid edge id → vertex index (welding)
  const cornerVal = new Float64Array(8)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let cube = 0
        for (let c = 0; c < 8; c++) {
          const o = CORNER[c]
          const v = values[idx(i + o[0], j + o[1], k + o[2])]
          cornerVal[c] = v
          if (v < 0) cube |= 1 << c
        }
        if (edgeTable[cube] === 0) continue
        const local = new Array(12)
        for (let e = 0; e < 12; e++) {
          if (!(edgeTable[cube] & (1 << e))) continue
          const [ca, cb, axis, off] = EDGE[e]
          const gi = i + off[0],
            gj = j + off[1],
            gk = k + off[2]
          const key = idx(gi, gj, gk) * 3 + axis
          let vi = edgeVertex.get(key)
          if (vi === undefined) {
            const va = cornerVal[ca],
              vb = cornerVal[cb]
            const t = va / (va - vb)
            const pa = CORNER[ca],
              pb = CORNER[cb]
            pos.push(
              x0 + (i + pa[0] + (pb[0] - pa[0]) * t) * step,
              y0 + (j + pa[1] + (pb[1] - pa[1]) * t) * step,
              z0 + (k + pa[2] + (pb[2] - pa[2]) * t) * step,
            )
            vi = pos.length / 3 - 1
            edgeVertex.set(key, vi)
          }
          local[e] = vi
        }
        const base = cube * 16
        for (let t = 0; triTable[base + t] !== -1; t += 3)
          index.push(
            local[triTable[base + t]],
            local[triTable[base + t + 1]],
            local[triTable[base + t + 2]],
          )
      }

  const positions = new Float32Array(pos)
  const vcount = positions.length / 3
  if ((spec.smooth ?? 1) > 0) taubin(positions, index, vcount, spec.smooth ?? 1)

  // normals from the field gradient (smooth, independent of triangle quality)
  const normals = new Float32Array(vcount * 3)
  const h = step * 0.5
  for (let v = 0; v < vcount; v++) {
    const x = positions[3 * v],
      y = positions[3 * v + 1],
      z = positions[3 * v + 2]
    let gx = field(x + h, y, z) - field(x - h, y, z)
    let gy = field(x, y + h, z) - field(x, y - h, z)
    let gz = field(x, y, z + h) - field(x, y, z - h)
    const l = Math.hypot(gx, gy, gz) || 1
    normals[3 * v] = gx / l
    normals[3 * v + 1] = gy / l
    normals[3 * v + 2] = gz / l
  }
  // make triangle winding agree with the outward normals
  const indices = new Uint32Array(index)
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t],
      b = indices[t + 1],
      c = indices[t + 2]
    const ux = positions[3 * b] - positions[3 * a],
      uy = positions[3 * b + 1] - positions[3 * a + 1],
      uz = positions[3 * b + 2] - positions[3 * a + 2]
    const wx = positions[3 * c] - positions[3 * a],
      wy = positions[3 * c + 1] - positions[3 * a + 1],
      wz = positions[3 * c + 2] - positions[3 * a + 2]
    const fx = uy * wz - uz * wy,
      fy = uz * wx - ux * wz,
      fz = ux * wy - uy * wx
    if (fx * normals[3 * a] + fy * normals[3 * a + 1] + fz * normals[3 * a + 2] < 0) {
      indices[t + 1] = c
      indices[t + 2] = b
    }
  }

  return {
    positions,
    normals,
    indices,
    vcount,
    step,
    stats: meshStats(positions, vcount, indices, [nx, ny, nz], t0, clipped),
  }
}

function paintParts(spec, parts, positions, vcount, step) {
  // colours: blend part colours by closeness to each part's surface; zone = closest coloured part's zone
  const colored = parts.filter((p) => p.color)
  const rgb = colored.map((p) => hexToRgb(p.color))
  const zoneNames = [...new Set(parts.map((p) => p.zone).filter(Boolean))]
  const colors = new Float32Array(vcount * 3).fill(0.8)
  const zones = new Float32Array(vcount)
  const sharp = spec.colorSharpness ?? 30
  for (let v = 0; v < vcount; v++) {
    const x = positions[3 * v],
      y = positions[3 * v + 1],
      z = positions[3 * v + 2]
    let wsum = 0,
      r = 0,
      g = 0,
      b = 0,
      best = Infinity,
      bestZone = 0
    for (let i = 0; i < colored.length; i++) {
      const d = Math.abs(colored[i].d(x, y, z))
      const w = Math.exp(-d * sharp)
      wsum += w
      r += w * rgb[i][0]
      g += w * rgb[i][1]
      b += w * rgb[i][2]
      if (d < best && colored[i].zone) {
        best = d
        bestZone = zoneNames.indexOf(colored[i].zone)
      }
    }
    if (wsum > 0) {
      colors[3 * v] = r / wsum
      colors[3 * v + 1] = g / wsum
      colors[3 * v + 2] = b / wsum
    }
    zones[v] = bestZone
    // "solid" parts (eyes, pupils, markings) take their colour outright on their own surface
    for (let i = 0; i < colored.length; i++) {
      if (!colored[i].solid) continue
      const d = Math.abs(colored[i].d(x, y, z))
      if (d < step * 0.75) {
        colors[3 * v] = rgb[i][0]
        colors[3 * v + 1] = rgb[i][1]
        colors[3 * v + 2] = rgb[i][2]
        if (colored[i].zone) zones[v] = zoneNames.indexOf(colored[i].zone)
      }
    }
  }

  return { colors, zones, zoneNames }
}

function meshStats(positions, vcount, indices, grid, t0, clipped) {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity
  for (let v = 0; v < vcount; v++) {
    minX = Math.min(minX, positions[3 * v])
    maxX = Math.max(maxX, positions[3 * v])
    minY = Math.min(minY, positions[3 * v + 1])
    maxY = Math.max(maxY, positions[3 * v + 1])
    minZ = Math.min(minZ, positions[3 * v + 2])
    maxZ = Math.max(maxZ, positions[3 * v + 2])
  }
  return {
    vertices: vcount,
    triangles: indices.length / 3,
    grid,
    ms: Date.now() - t0,
    bbox: [
      [minX, minY, minZ],
      [maxX, maxY, maxZ],
    ].map((v) => v.map((n) => +n.toFixed(3))),
    clippedByBounds: clipped,
  }
}

/** Taubin smoothing (shrink-free): removes the marching-cubes stair texture. */
function taubin(positions, index, vcount, iterations) {
  const nbr = Array.from({ length: vcount }, () => new Set())
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t],
      b = index[t + 1],
      c = index[t + 2]
    nbr[a].add(b)
    nbr[a].add(c)
    nbr[b].add(a)
    nbr[b].add(c)
    nbr[c].add(a)
    nbr[c].add(b)
  }
  const tmp = new Float32Array(positions.length)
  const pass = (factor) => {
    for (let v = 0; v < vcount; v++) {
      const n = nbr[v]
      if (n.size === 0) {
        tmp[3 * v] = positions[3 * v]
        tmp[3 * v + 1] = positions[3 * v + 1]
        tmp[3 * v + 2] = positions[3 * v + 2]
        continue
      }
      let sx = 0,
        sy = 0,
        sz = 0
      for (const u of n) {
        sx += positions[3 * u]
        sy += positions[3 * u + 1]
        sz += positions[3 * u + 2]
      }
      const k = 1 / n.size
      tmp[3 * v] = positions[3 * v] + factor * (sx * k - positions[3 * v])
      tmp[3 * v + 1] = positions[3 * v + 1] + factor * (sy * k - positions[3 * v + 1])
      tmp[3 * v + 2] = positions[3 * v + 2] + factor * (sz * k - positions[3 * v + 2])
    }
    positions.set(tmp)
  }
  for (let it = 0; it < iterations; it++) {
    pass(0.5)
    pass(-0.53)
  }
}
