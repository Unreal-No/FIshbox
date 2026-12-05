import { describe, expect, it } from 'vitest'
import { encodePng, decodeImage, edt, segment, inflate, imageToMesh } from '../src/image.mjs'
import { writeGlb } from '../src/glb.mjs'

// a red disc on a light blue background
function discPng(w = 120, h = 90, r = 30) {
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const inside = (x - w / 2) ** 2 + (y - h / 2) ** 2 < r * r
      data.set(inside ? [220, 40, 50, 255] : [170, 200, 235, 255], i)
    }
  return encodePng({ w, h, data })
}

describe('image -> 3D', () => {
  it('png round-trips', () => {
    const img = decodeImage(discPng())
    expect([img.w, img.h]).toEqual([120, 90])
  })

  it('distance transform is euclidean', () => {
    const w = 21,
      h = 21
    // distance from every 0-pixel to the nearest 1-pixel
    const m = new Uint8Array(w * h)
    m[10 * w + 10] = 1
    const d = edt(m, w, h)
    expect(d[10 * w + 13]).toBeCloseTo(3)
    expect(d[13 * w + 14]).toBeCloseTo(5)
  })

  it('colour cut-out finds the disc', () => {
    const seg = segment(decodeImage(discPng()), {})
    expect(seg.method).toBe('colour')
    expect(seg.coverage).toBeGreaterThan(0.24)
    expect(seg.coverage).toBeLessThan(0.28) // π·30² / (120·90) ≈ 0.262
  })

  it('inflation is tallest in the middle and zero outside', () => {
    const { mask, w, h } = segment(decodeImage(discPng()), {})
    const H = inflate(mask, w, h, { thickness: 1 })
    const mid = H[Math.floor(h / 2) * w + Math.floor(w / 2)]
    expect(mid).toBeGreaterThan(20)
    expect(H[0]).toBe(0)
  })

  it('builds a textured mesh and GLB without the AI model', async () => {
    const mesh = await imageToMesh(discPng(), { cutout: 'colour', resolution: 60, thickness: 1 })
    expect(mesh.stats.cutout).toBe('colour')
    expect(mesh.uvs.length).toBe((mesh.positions.length / 3) * 2)
    for (const u of mesh.uvs) expect(u >= 0 && u <= 1).toBe(true)
    // width normalised to 2, depth about the same for a disc at thickness 1
    const [lo, hi] = mesh.stats.bbox
    expect(hi[0] - lo[0]).toBeCloseTo(2, 0)
    expect(hi[2] - lo[2]).toBeGreaterThan(1.2)
    const glb = writeGlb(mesh, { name: 'disc' })
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'))
    expect(json.meshes[0].primitives[0].attributes.TEXCOORD_0).toBe(5)
    expect(json.images[0].mimeType).toBe('image/png')
  })
})
