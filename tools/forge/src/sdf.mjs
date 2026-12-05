// Signed-distance sculpting: primitives + smooth boolean ops, compiled from a JSON spec.
// Negative inside, positive outside. All functions are plain math so agents can reason about them.

const hypot3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z)

/** Polynomial smooth minimum: blends two surfaces over a fillet of size k. */
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const smax = (a, b, k) => -smin(-a, -b, k)

/** Ellipsoid (good approximation of the true distance). */
export function sdEllipsoid(x, y, z, rx, ry, rz) {
  const k0 = hypot3(x / rx, y / ry, z / rz)
  const k1 = hypot3(x / (rx * rx), y / (ry * ry), z / (rz * rz))
  if (k1 === 0) return -Math.min(rx, ry, rz)
  return (k0 * (k0 - 1)) / k1
}

/** Round cone (capsule with different end radii), exact. a,b: [x,y,z]; r1 at a, r2 at b. */
export function sdRoundCone(x, y, z, a, b, r1, r2) {
  const bax = b[0] - a[0],
    bay = b[1] - a[1],
    baz = b[2] - a[2]
  const l2 = bax * bax + bay * bay + baz * baz
  const rr = r1 - r2
  const a2 = l2 - rr * rr
  const il2 = 1 / l2
  const pax = x - a[0],
    pay = y - a[1],
    paz = z - a[2]
  const yy = pax * bax + pay * bay + paz * baz
  const zz = yy - l2
  const qx = pax * l2 - bax * yy,
    qy = pay * l2 - bay * yy,
    qz = paz * l2 - baz * yy
  const x2 = qx * qx + qy * qy + qz * qz
  const y2 = yy * yy * l2
  const z2 = zz * zz * l2
  const k = Math.sign(rr) * rr * rr * x2
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1
}

export function sdTorus(x, y, z, R, r) {
  const q = Math.hypot(x, z) - R
  return Math.hypot(q, y) - r
}

/** Rounded box with half-size h and corner radius r. */
export function sdRoundBox(x, y, z, hx, hy, hz, r) {
  const qx = Math.abs(x) - hx + r,
    qy = Math.abs(y) - hy + r,
    qz = Math.abs(z) - hz + r
  const out = hypot3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
  return out + Math.min(Math.max(qx, qy, qz), 0) - r
}

/** Rotation matrix (row-major 3x3) from Euler degrees XYZ, and its inverse (= transpose). */
function eulerMatrix([dx = 0, dy = 0, dz = 0] = []) {
  const [a, b, c] = [dx, dy, dz].map((d) => (d * Math.PI) / 180)
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b),
    cc = Math.cos(c),
    sc = Math.sin(c)
  // R = Rz * Ry * Rx
  return [
    cc * cb,
    cc * sb * sa - sc * ca,
    cc * sb * ca + sc * sa,
    sc * cb,
    sc * sb * sa + cc * ca,
    sc * sb * ca - cc * sa,
    -sb,
    cb * sa,
    cb * ca,
  ]
}

export const SHAPES = ['ellipsoid', 'sphere', 'roundCone', 'tube', 'torus', 'roundBox']

/**
 * Build a distance function for one part. Positions are first moved into the part's frame:
 * p' = R^T (p - center). Shapes without a center use absolute coordinates.
 */
function partSdf(part) {
  const c = part.center ?? [0, 0, 0]
  const R = part.rotate ? eulerMatrix(part.rotate) : null
  const local = (x, y, z, out) => {
    let px = x - c[0],
      py = y - c[1],
      pz = z - c[2]
    if (R) {
      // multiply by transpose
      const lx = R[0] * px + R[3] * py + R[6] * pz
      const ly = R[1] * px + R[4] * py + R[7] * pz
      const lz = R[2] * px + R[5] * py + R[8] * pz
      px = lx
      py = ly
      pz = lz
    }
    out[0] = px
    out[1] = py
    out[2] = pz
    return out
  }
  const p = [0, 0, 0]
  switch (part.shape) {
    case 'sphere': {
      const r = part.radius
      return (x, y, z) => (local(x, y, z, p), hypot3(p[0], p[1], p[2]) - r)
    }
    case 'ellipsoid': {
      const [rx, ry, rz] = part.radii
      return (x, y, z) => (local(x, y, z, p), sdEllipsoid(p[0], p[1], p[2], rx, ry, rz))
    }
    case 'torus':
      return (x, y, z) => (local(x, y, z, p), sdTorus(p[0], p[1], p[2], part.major, part.minor))
    case 'roundBox': {
      const [hx, hy, hz] = part.half
      return (x, y, z) => (
        local(x, y, z, p),
        sdRoundBox(p[0], p[1], p[2], hx, hy, hz, part.round ?? 0.02)
      )
    }
    case 'roundCone':
      return (x, y, z) => sdRoundCone(x, y, z, part.a, part.b, part.ra, part.rb)
    case 'tube': {
      // a chain of round cones through the points, softly unioned at the joints
      const pts = part.points,
        rad = part.radii
      if (!pts || pts.length < 2 || rad.length !== pts.length)
        throw new Error(`tube "${part.id}": need >=2 points and one radius per point`)
      const k = part.jointBlend ?? 0.02
      return (x, y, z) => {
        let d = Infinity
        for (let i = 0; i < pts.length - 1; i++)
          d = smin(d, sdRoundCone(x, y, z, pts[i], pts[i + 1], rad[i], rad[i + 1]), k)
        return d
      }
    }
    default:
      throw new Error(
        `part "${part.id}": unknown shape "${part.shape}" (use one of ${SHAPES.join(', ')})`,
      )
  }
}

/** Mirror a part across the z = 0 plane (left/right symmetry). */
function mirrored(part) {
  const m = structuredClone(part)
  m.id = `${part.id}~mirror`
  const flip = (v) => (v ? [v[0], v[1], -v[2]] : v)
  m.center = flip(part.center)
  m.a = flip(part.a)
  m.b = flip(part.b)
  if (part.points) m.points = part.points.map(flip)
  if (part.rotate) m.rotate = [-(part.rotate[0] ?? 0), -(part.rotate[1] ?? 0), part.rotate[2] ?? 0]
  delete m.mirror
  return m
}

/**
 * Compile a spec into:
 *  - field(x,y,z): the combined signed distance
 *  - parts: [{ id, color, zone, op, d(x,y,z) }] for colouring and zones
 */
export function compile(spec) {
  if (!Array.isArray(spec.parts) || spec.parts.length === 0)
    throw new Error('spec.parts must be a non-empty array')
  const expanded = []
  for (const part of spec.parts) {
    if (!part.id) throw new Error('every part needs an "id"')
    expanded.push(part)
    if (part.mirror) expanded.push(mirrored(part))
  }
  const parts = expanded.map((part) => ({
    id: part.id,
    op: part.op ?? 'add',
    blend: part.blend ?? 0,
    color: part.color ?? null,
    zone: part.zone ?? null,
    solid: !!part.solid,
    d: partSdf(part),
  }))
  for (const p of parts)
    if (!['add', 'sub', 'intersect'].includes(p.op))
      throw new Error(`part "${p.id}": op must be add, sub or intersect`)
  const field = (x, y, z) => {
    let d = Infinity
    for (const p of parts) {
      const v = p.d(x, y, z)
      if (p.op === 'add') d = d === Infinity ? v : smin(d, v, p.blend)
      else if (p.op === 'sub') d = smax(d, -v, p.blend)
      else d = smax(d, v, p.blend)
    }
    return d
  }
  return { field, parts }
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

/** Parse "#rrggbb" (sRGB, as designers write it) to LINEAR 0..1 floats, which glTF COLOR_0 requires. */
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255))
}
