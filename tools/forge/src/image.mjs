// Image → 3D: cut the creature out of a reference picture, inflate its silhouette into a rounded
// body (thick where the shape is wide, thin at fins and tails), and project the picture onto it
// as a texture so every painted detail (eyes, spots, glow) comes along at full resolution.
//
// Limits: it reconstructs the side of the creature that faces the camera and mirrors it to the
// back; it reads best from the original viewing angle and roughly ±60° around it.
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import { meshField } from './mesh.mjs'

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

export function decodeImage(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const png = PNG.sync.read(buf)
    return { w: png.width, h: png.height, data: png.data }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 })
    return { w: img.width, h: img.height, data: img.data }
  }
  throw new Error('unsupported image: use PNG or JPEG')
}

export function encodePng({ w, h, data }) {
  const png = new PNG({ width: w, height: h })
  png.data = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return PNG.sync.write(png)
}

/** Box-downscale RGBA to fit `maxSide`; returns float RGB in 0..1 plus the scale used. */
function downscale(img, maxSide) {
  const s = Math.max(1, Math.max(img.w, img.h) / maxSide)
  const w = Math.max(1, Math.round(img.w / s)),
    h = Math.max(1, Math.round(img.h / s))
  const rgb = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * s),
        sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * s))
      const sy0 = Math.floor(y * s),
        sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * s))
      let r = 0,
        g = 0,
        b = 0,
        n = 0
      for (let yy = sy0; yy < Math.min(sy1, img.h); yy++)
        for (let xx = sx0; xx < Math.min(sx1, img.w); xx++) {
          const i = (yy * img.w + xx) * 4
          r += img.data[i]
          g += img.data[i + 1]
          b += img.data[i + 2]
          n++
        }
      const o = (y * w + x) * 3
      rgb[o] = r / n / 255
      rgb[o + 1] = g / n / 255
      rgb[o + 2] = b / n / 255
    }
  return { w, h, rgb, scale: s }
}

/** k-means on border pixels → a few background colours (handles gradients and vignettes). */
function backgroundColours(small, k = 8) {
  const { w, h, rgb } = small
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03))
  const samples = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < band || y < band || x >= w - band || y >= h - band)
        samples.push([rgb[(y * w + x) * 3], rgb[(y * w + x) * 3 + 1], rgb[(y * w + x) * 3 + 2]])
  const centres = Array.from({ length: k }, (_, i) =>
    samples[Math.floor(((i + 0.5) * samples.length) / k)].slice(),
  )
  for (let it = 0; it < 12; it++) {
    const acc = centres.map(() => [0, 0, 0, 0])
    for (const s of samples) {
      let best = 0,
        bd = Infinity
      centres.forEach((c, i) => {
        const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2
        if (d < bd) {
          bd = d
          best = i
        }
      })
      const a = acc[best]
      a[0] += s[0]
      a[1] += s[1]
      a[2] += s[2]
      a[3]++
    }
    acc.forEach((a, i) => {
      if (a[3]) centres[i] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]
    })
  }
  return centres
}

/** Smoothly varying background estimate from the four borders (handles gradients and vignettes). */
function localBackground(small) {
  const { w, h, rgb } = small
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03))
  const edgeAvg = (count, get) => {
    const out = new Float64Array(count * 3)
    for (let k = 0; k < count; k++) {
      let r = 0,
        g = 0,
        b = 0
      for (let t = 0; t < band; t++) {
        const i = get(k, t)
        r += rgb[3 * i]
        g += rgb[3 * i + 1]
        b += rgb[3 * i + 2]
      }
      out[3 * k] = r / band
      out[3 * k + 1] = g / band
      out[3 * k + 2] = b / band
    }
    return out
  }
  const L = edgeAvg(h, (y, t) => y * w + t),
    R = edgeAvg(h, (y, t) => y * w + (w - 1 - t))
  const T = edgeAvg(w, (x, t) => t * w + x),
    B = edgeAvg(w, (x, t) => (h - 1 - t) * w + x)
  const out = new Float64Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const wl = 1 / (x + 1),
        wr = 1 / (w - x),
        wt = 1 / (y + 1),
        wb = 1 / (h - y)
      const sum = wl + wr + wt + wb
      for (let c = 0; c < 3; c++)
        out[3 * (y * w + x) + c] =
          (L[3 * y + c] * wl + R[3 * y + c] * wr + T[3 * x + c] * wt + B[3 * x + c] * wb) / sum
    }
  return out
}

function otsu(values) {
  const bins = 256
  let max = 0
  for (const v of values) max = Math.max(max, v)
  if (max === 0) return 0
  const hist = new Float64Array(bins)
  for (const v of values) hist[Math.min(bins - 1, Math.floor((v / max) * (bins - 1)))]++
  const total = values.length
  let sum = 0
  for (let i = 0; i < bins; i++) sum += i * hist[i]
  let sumB = 0,
    wB = 0,
    best = 0,
    thr = 0
  for (let i = 0; i < bins; i++) {
    wB += hist[i]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += i * hist[i]
    const mB = sumB / wB,
      mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      thr = i
    }
  }
  return ((thr + 0.5) / (bins - 1)) * max
}

/** Exact squared Euclidean distance transform (Felzenszwalb–Huttenlocher), 1 = feature pixel. */
export function edt(mask, w, h) {
  const INF = 1e20
  const f = new Float64Array(Math.max(w, h)),
    d = new Float64Array(Math.max(w, h))
  const v = new Int32Array(Math.max(w, h)),
    z = new Float64Array(Math.max(w, h) + 1)
  const out = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = mask[i] ? 0 : INF
  const pass = (n, get, set) => {
    for (let q = 0; q < n; q++) f[q] = get(q)
    let k = 0
    v[0] = 0
    z[0] = -INF
    z[1] = INF
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) {
        k--
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      }
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++
      d[q] = (q - v[k]) ** 2 + f[v[k]]
    }
    for (let q = 0; q < n; q++) set(q, d[q])
  }
  for (let x = 0; x < w; x++)
    pass(
      h,
      (y) => out[y * w + x],
      (y, val) => (out[y * w + x] = val),
    )
  for (let y = 0; y < h; y++)
    pass(
      w,
      (x) => out[y * w + x],
      (x, val) => (out[y * w + x] = val),
    )
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(out[i])
  return out
}

function erode(mask, w, h, r) {
  const inv = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) inv[i] = mask[i] ? 0 : 1
  const d = edt(inv, w, h)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = mask[i] && d[i] > r ? 1 : 0
  return out
}
function dilate(mask, w, h, r) {
  const d = edt(mask, w, h)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = d[i] <= r ? 1 : 0
  return out
}

function largestComponent(mask, w, h) {
  const label = new Int32Array(w * h).fill(-1)
  let best = -1,
    bestSize = 0,
    id = 0
  const stack = []
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || label[i] !== -1) continue
    let size = 0
    stack.push(i)
    label[i] = id
    while (stack.length) {
      const p = stack.pop()
      size++
      const x = p % w,
        y = (p - x) / w
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const q = ny * w + nx
        if (mask[q] && label[q] === -1) {
          label[q] = id
          stack.push(q)
        }
      }
    }
    if (size > bestSize) {
      bestSize = size
      best = id
    }
    id++
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = label[i] === best ? 1 : 0
  return out
}

function fillHoles(mask, w, h) {
  // flood the background from the border; anything not reached is inside
  const outside = new Uint8Array(w * h)
  const stack = []
  for (let x = 0; x < w; x++) {
    stack.push(x, (h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    stack.push(y * w, y * w + w - 1)
  }
  while (stack.length) {
    const p = stack.pop()
    if (outside[p] || mask[p]) continue
    outside[p] = 1
    const x = p % w,
      y = (p - x) / w
    if (x > 0) stack.push(p - 1)
    if (x < w - 1) stack.push(p + 1)
    if (y > 0) stack.push(p - w)
    if (y < h - 1) stack.push(p + w)
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = outside[i] ? 0 : 1
  return out
}

/** Separable box blur on a float field (a few passes ≈ Gaussian). */
function blur(field, w, h, r, passes = 2) {
  let a = field.slice(),
    b = new Float64Array(w * h)
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let acc = 0
      for (let x = -r; x <= r; x++) acc += a[y * w + Math.min(w - 1, Math.max(0, x))]
      for (let x = 0; x < w; x++) {
        b[y * w + x] = acc / (2 * r + 1)
        acc += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x]
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (2 * r + 1)
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]
      }
    }
  }
  return a
}

/** Max filter with a square window of radius r (separable). */
function maxFilter(field, w, h, r) {
  const tmp = new Float64Array(w * h),
    out = new Float64Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++)
        m = Math.max(m, field[y * w + k])
      tmp[y * w + x] = m
    }
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h; y++) {
      let m = 0
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++)
        m = Math.max(m, tmp[k * w + x])
      out[y * w + x] = m
    }
  return out
}

/**
 * Cut out the subject. Returns a mask at working resolution.
 * @param {{threshold?: number, open?: number, maxSide?: number}} o
 */
export function segment(img, o = {}) {
  const small = downscale(img, o.maxSide ?? 360)
  const { w, h, rgb } = small
  if (o.alpha) {
    // AI matte: keep fine parts (fingers, fin edges), drop specks, fill enclosed holes
    let mask = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) mask[i] = o.alpha[i] > (o.threshold ?? 0.5) ? 1 : 0
    mask = fillHoles(largestComponent(mask, w, h), w, h)
    let area = 0
    for (const v of mask) area += v
    return {
      mask,
      w,
      h,
      scale: small.scale,
      threshold: o.threshold ?? 0.5,
      coverage: area / (w * h),
      method: 'ai',
    }
  }
  if (o.mask) {
    // agent-supplied mask: any non-black pixel is the subject
    const m = downscale(o.mask, Math.max(w, h))
    let mask = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++)
      mask[i] = m.rgb[3 * i] + m.rgb[3 * i + 1] + m.rgb[3 * i + 2] > 0.75 ? 1 : 0
    mask = fillHoles(largestComponent(mask, w, h), w, h)
    let area = 0
    for (const v of mask) area += v
    return {
      mask,
      w,
      h,
      scale: small.scale,
      threshold: null,
      coverage: area / (w * h),
      method: 'mask',
    }
  }
  const bg = backgroundColours(small)
  const local = localBackground(small)
  const colourDist = (i, c0, c1, c2) => {
    const dr = rgb[3 * i] - c0,
      dg = rgb[3 * i + 1] - c1,
      db = rgb[3 * i + 2] - c2
    return Math.sqrt(0.3 * dr * dr + 0.45 * dg * dg + 0.25 * db * db)
  }
  const dist = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) {
    let best = colourDist(i, local[3 * i], local[3 * i + 1], local[3 * i + 2])
    for (const c of bg) best = Math.min(best, colourDist(i, c[0], c[1], c[2]))
    dist[i] = best
  }
  // threshold from how much the border (known background) itself varies
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03))
  let n = 0,
    mean = 0,
    sq = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < band || y < band || x >= w - band || y >= h - band) {
        const d = dist[y * w + x]
        n++
        mean += d
        sq += d * d
      }
  mean /= n
  const sd = Math.sqrt(Math.max(0, sq / n - mean * mean))
  const thr = o.threshold ?? Math.max(0.035, mean + 4 * sd)
  let mask = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) mask[i] = dist[i] > thr ? 1 : 0
  const r = o.open ?? 2
  if (r > 0) mask = dilate(erode(mask, w, h, r), w, h, r) // drop thin filaments and specks
  mask = largestComponent(mask, w, h)
  mask = fillHoles(mask, w, h)
  mask = erode(dilate(mask, w, h, 2), w, h, 2) // close small notches
  let area = 0
  for (const m of mask) area += m
  return {
    mask,
    w,
    h,
    scale: small.scale,
    threshold: thr,
    coverage: area / (w * h),
    method: 'colour',
  }
}

/**
 * Height map from the mask: a round profile whose thickness follows the local width of the shape.
 * @returns Float64Array heights in working pixels (0 outside)
 */
export function inflate(mask, w, h, { thickness = 0.55 } = {}) {
  const inv = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) inv[i] = mask[i] ? 0 : 1
  const din = edt(inv, w, h) // inside: distance to the edge
  // local half-width: the largest edge distance nearby (multi-scale max filter)
  const scales = [2, 4, 8, 16, 32, 64].map((r) => [r, maxFilter(din, w, h, r)])
  const height = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue
    const d = din[i]
    let R = d
    for (const [r, m] of scales)
      if (r >= d * 1.4) {
        R = m[i]
        break
      }
    if (R < d) R = scales[scales.length - 1][1][i]
    height[i] = Math.sqrt(Math.max(0, 2 * R * d - d * d)) * thickness
  }
  return blur(height, w, h, 2, 2)
}

/** Grow colours outward from the subject so texture edges never show the old background. */
function bleed(img, maskFull, iterations) {
  const { w, h } = img
  const data = new Uint8ClampedArray(img.data)
  let known = maskFull.slice()
  for (let it = 0; it < iterations; it++) {
    const next = known.slice()
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (known[i]) continue
        let r = 0,
          g = 0,
          b = 0,
          n = 0
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx,
            ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (known[q]) {
            r += data[4 * q]
            g += data[4 * q + 1]
            b += data[4 * q + 2]
            n++
          }
        }
        if (n) {
          data[4 * i] = r / n
          data[4 * i + 1] = g / n
          data[4 * i + 2] = b / n
          next[i] = 1
        }
      }
    known = next
  }
  return { w, h, data }
}

/**
 * Full pipeline. Returns a mesh ready for writeGlb, with UVs and an embedded PNG texture.
 * World frame: image right → +X, image up → +Y, toward the camera → +Z. Width normalised to `size`.
 */
export async function imageToMesh(buf, o = {}) {
  const t0 = Date.now()
  const img = decodeImage(buf)
  let alpha = null
  if ((o.cutout ?? 'ai') === 'ai' && !o.mask) {
    const { aiMatte } = await import('./matte.mjs')
    const maxSide = o.maxSide ?? 360
    const sc = Math.max(1, Math.max(img.w, img.h) / maxSide)
    alpha = await aiMatte(
      img,
      Math.max(1, Math.round(img.w / sc)),
      Math.max(1, Math.round(img.h / sc)),
    )
  }
  const seg = segment(img, { ...o, alpha })
  const { mask, w, h, scale } = seg
  const height = inflate(mask, w, h, { thickness: o.thickness ?? 0.55 })

  // bounding box of the subject in working pixels
  let minX = w,
    minY = h,
    maxX = 0,
    maxY = 0,
    maxH = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
        maxH = Math.max(maxH, height[y * w + x])
      }
  const size = o.size ?? 2
  const s = size / Math.max(1, maxX - minX) // world units per working pixel
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2

  // signed height: positive inside (half-thickness), negative outside (distance to the subject)
  const dout = edt(mask, w, h)
  const H = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) H[i] = mask[i] ? height[i] : -dout[i]
  const sample = (px, py) => {
    const x = Math.min(w - 1.001, Math.max(0, px)),
      y = Math.min(h - 1.001, Math.max(0, py))
    const x0 = Math.floor(x),
      y0 = Math.floor(y),
      fx = x - x0,
      fy = y - y0
    const i = y0 * w + x0
    return (
      (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fy) + (H[i + w] * (1 - fx) + H[i + w + 1] * fx) * fy
    )
  }
  const back = o.back ?? 1 // back side depth relative to the front
  const field = (X, Y, Z) => {
    const px = cx + X / s,
      py = cy - Y / s
    const hh = sample(px, py) * s
    return Z >= 0 ? Z - hh : -Z * (1 / back) - hh
  }
  const margin = 6 * s
  const bounds = [
    [(minX - cx) * s - margin, -(maxY - cy) * s - margin, -maxH * s * back - margin],
    [(maxX - cx) * s + margin, -(minY - cy) * s + margin, maxH * s + margin],
  ]
  const base = meshField({ field, bounds, resolution: o.resolution ?? 220, smooth: o.smooth ?? 2 })
  const { positions, vcount } = base

  // planar projection onto the picture (front and mirrored back)
  const uvs = new Float32Array(vcount * 2)
  const colors = new Float32Array(vcount * 3)
  for (let v = 0; v < vcount; v++) {
    const px = cx + positions[3 * v] / s,
      py = cy - positions[3 * v + 1] / s
    const u = (px * scale) / img.w,
      t = (py * scale) / img.h
    uvs[2 * v] = Math.min(1, Math.max(0, u))
    uvs[2 * v + 1] = Math.min(1, Math.max(0, t))
    const ix = Math.min(img.w - 1, Math.max(0, Math.round(u * img.w))),
      iy = Math.min(img.h - 1, Math.max(0, Math.round(t * img.h)))
    const k = (iy * img.w + ix) * 4
    colors[3 * v] = toLinear(img.data[k] / 255)
    colors[3 * v + 1] = toLinear(img.data[k + 1] / 255)
    colors[3 * v + 2] = toLinear(img.data[k + 2] / 255)
  }

  // texture: the picture with the background replaced by bled subject colours
  const maskFull = new Uint8Array(img.w * img.h)
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const mx = Math.min(w - 1, Math.floor(x / scale)),
        my = Math.min(h - 1, Math.floor(y / scale))
      maskFull[y * img.w + x] = mask[my * w + mx]
    }
  // pull the mask in a little so dark background fringes are replaced too
  const inner = erode(maskFull, img.w, img.h, Math.max(1, Math.round(scale * 1.5)))
  const tex = bleed(img, inner, Math.round(scale * 6) + 8)
  const texture = encodePng(tex)

  return {
    positions,
    normals: base.normals,
    indices: base.indices,
    uvs,
    colors,
    zones: new Float32Array(vcount),
    zoneNames: ['body'],
    texture: { mime: 'image/png', data: texture },
    mask: { w, h, mask },
    stats: {
      ...base.stats,
      ms: Date.now() - t0,
      cutout: seg.method,
      coverage: +seg.coverage.toFixed(3),
      threshold: seg.threshold === null ? null : +seg.threshold.toFixed(4),
      work: [w, h],
    },
  }
}

/** Mask preview PNG (white subject on black) so an agent can check the cut-out. */
export function maskPng({ w, h, mask }) {
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const v = mask[i] ? 255 : 0
    data[4 * i] = v
    data[4 * i + 1] = v
    data[4 * i + 2] = v
    data[4 * i + 3] = 255
  }
  return encodePng({ w, h, data })
}
