// AI cut-out: salient-object segmentation with U²-Net (the model rembg uses), on CPU via onnxruntime.
// The model (~176 MB) is downloaded once into a cache directory and never committed.
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const MODEL_URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx'
const SIZE = 320
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

export function modelPath() {
  const dir = process.env.FORGE_MODEL_DIR ?? join(homedir(), '.cache', 'fishbox-forge')
  return join(dir, 'u2net.onnx')
}

async function ensureModel() {
  const path = modelPath()
  if (existsSync(path)) return path
  mkdirSync(join(path, '..'), { recursive: true })
  process.stderr.write(`downloading segmentation model (~176 MB) to ${path}\n`)
  const res = await fetch(MODEL_URL)
  if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(path + '.part', buf)
  renameSync(path + '.part', path)
  return path
}

let session = null

/**
 * @param {{w:number,h:number,data:Uint8Array}} img RGBA
 * @param {number} outW
 * @param {number} outH
 * @returns {Promise<Float32Array>} alpha 0..1 at outW×outH
 */
export async function aiMatte(img, outW, outH) {
  const ort = require('onnxruntime-node')
  if (!session) session = await ort.InferenceSession.create(await ensureModel())
  // bilinear resize to 320×320, normalise, NCHW
  const input = new Float32Array(3 * SIZE * SIZE)
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const sx = ((x + 0.5) * img.w) / SIZE - 0.5,
        sy = ((y + 0.5) * img.h) / SIZE - 0.5
      const x0 = Math.max(0, Math.floor(sx)),
        y0 = Math.max(0, Math.floor(sy))
      const x1 = Math.min(img.w - 1, x0 + 1),
        y1 = Math.min(img.h - 1, y0 + 1)
      const fx = Math.min(1, Math.max(0, sx - x0)),
        fy = Math.min(1, Math.max(0, sy - y0))
      for (let c = 0; c < 3; c++) {
        const p = (yy, xx) => img.data[(yy * img.w + xx) * 4 + c] / 255
        const v =
          (p(y0, x0) * (1 - fx) + p(y0, x1) * fx) * (1 - fy) +
          (p(y1, x0) * (1 - fx) + p(y1, x1) * fx) * fy
        input[c * SIZE * SIZE + y * SIZE + x] = (v - MEAN[c]) / STD[c]
      }
    }
  const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) }
  const out = await session.run(feeds)
  const pred = out[session.outputNames[0]].data
  let lo = Infinity,
    hi = -Infinity
  for (const v of pred) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const span = hi - lo || 1
  // bilinear upsample to the working size
  const alpha = new Float32Array(outW * outH)
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      const sx = ((x + 0.5) * SIZE) / outW - 0.5,
        sy = ((y + 0.5) * SIZE) / outH - 0.5
      const x0 = Math.max(0, Math.floor(sx)),
        y0 = Math.max(0, Math.floor(sy))
      const x1 = Math.min(SIZE - 1, x0 + 1),
        y1 = Math.min(SIZE - 1, y0 + 1)
      const fx = Math.min(1, Math.max(0, sx - x0)),
        fy = Math.min(1, Math.max(0, sy - y0))
      const p = (yy, xx) => (pred[yy * SIZE + xx] - lo) / span
      alpha[y * outW + x] =
        (p(y0, x0) * (1 - fx) + p(y0, x1) * fx) * (1 - fy) +
        (p(y1, x0) * (1 - fx) + p(y1, x1) * fx) * fy
    }
  return alpha
}
