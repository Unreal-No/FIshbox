// Minimal glTF 2.0 binary writer: one mesh with POSITION, NORMAL, COLOR_0, _ZONE and uint32 indices.

function pad4(n) {
  return (n + 3) & ~3
}

/**
 * @param {{positions: Float32Array, normals: Float32Array, colors: Float32Array, zones: Float32Array,
 *          zoneNames: string[], indices: Uint32Array}} mesh
 * @param {{name?: string, material?: object}} meta
 * @returns {Buffer}
 */
export function writeGlb(mesh, meta = {}) {
  const arrays = [
    { data: mesh.positions, type: 'VEC3', comp: 5126, target: 34962 },
    { data: mesh.normals, type: 'VEC3', comp: 5126, target: 34962 },
    { data: mesh.colors, type: 'VEC3', comp: 5126, target: 34962 },
    { data: mesh.zones, type: 'SCALAR', comp: 5126, target: 34962 },
    { data: mesh.indices, type: 'SCALAR', comp: 5125, target: 34963 },
  ]
  if (mesh.uvs) arrays.push({ data: mesh.uvs, type: 'VEC2', comp: 5126, target: 34962 })
  const bufferViews = []
  const accessors = []
  let offset = 0
  const per = { VEC3: 3, VEC2: 2, SCALAR: 1 }
  for (const a of arrays) {
    const byteLength = a.data.byteLength
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength, target: a.target })
    const acc = {
      bufferView: bufferViews.length - 1,
      componentType: a.comp,
      count: a.data.length / per[a.type],
      type: a.type,
    }
    if (a === arrays[0]) {
      const min = [Infinity, Infinity, Infinity],
        max = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < a.data.length; i += 3)
        for (let c = 0; c < 3; c++) {
          min[c] = Math.min(min[c], a.data[i + c])
          max[c] = Math.max(max[c], a.data[i + c])
        }
      acc.min = min
      acc.max = max
    }
    accessors.push(acc)
    offset = pad4(offset + byteLength)
  }
  let imageView = null
  if (mesh.texture) {
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: mesh.texture.data.length })
    imageView = bufferViews.length - 1
    offset = pad4(offset + mesh.texture.data.length)
  }
  const bin = Buffer.alloc(offset)
  let o = 0
  for (const a of arrays) {
    Buffer.from(a.data.buffer, a.data.byteOffset, a.data.byteLength).copy(bin, o)
    o = pad4(o + a.data.byteLength)
  }
  if (mesh.texture) Buffer.from(mesh.texture.data).copy(bin, o)
  const gltf = {
    asset: { version: '2.0', generator: 'fishbox-forge' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: meta.name ?? 'creature' }],
    materials: [
      {
        name: 'forge',
        pbrMetallicRoughness: {
          baseColorFactor: [1, 1, 1, 1],
          metallicFactor: 0,
          roughnessFactor: meta.material?.roughness ?? 0.5,
          ...(mesh.texture ? { baseColorTexture: { index: 0 } } : {}),
        },
        doubleSided: false,
      },
    ],
    meshes: [
      {
        name: meta.name ?? 'creature',
        primitives: [
          {
            attributes: {
              POSITION: 0,
              NORMAL: 1,
              COLOR_0: 2,
              _ZONE: 3,
              ...(mesh.uvs ? { TEXCOORD_0: 5 } : {}),
            },
            indices: 4,
            material: 0,
          },
        ],
        extras: { zones: mesh.zoneNames, material: meta.material ?? null },
      },
    ],
    ...(mesh.texture
      ? {
          images: [{ bufferView: imageView, mimeType: mesh.texture.mime }],
          samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
          textures: [{ source: 0, sampler: 0 }],
        }
      : {}),
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  }
  let json = Buffer.from(JSON.stringify(gltf), 'utf8')
  json = Buffer.concat([json, Buffer.alloc(pad4(json.length) - json.length, 0x20)])
  const total = 12 + 8 + json.length + 8 + bin.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0) // 'glTF'
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const jh = Buffer.alloc(8)
  jh.writeUInt32LE(json.length, 0)
  jh.writeUInt32LE(0x4e4f534a, 4) // JSON
  const bh = Buffer.alloc(8)
  bh.writeUInt32LE(bin.length, 0)
  bh.writeUInt32LE(0x004e4942, 4) // BIN
  return Buffer.concat([header, jh, json, bh, bin])
}
