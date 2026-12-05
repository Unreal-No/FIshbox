#!/usr/bin/env node
// Forge CLI — for AI agents. Every command prints one JSON line on stdout (machine-readable),
// and human notes on stderr.
//
//   forge mesh   <spec.json> -o out.glb
//   forge render <spec.json|model.glb> -o sheet.png [--views side,3q,front,top] [--bg dark,light]
//                [--preset soft|vinyl|jelly|plain] [--size 420] [--ref reference.jpg]
//   forge stats  <spec.json>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, extname, basename } from 'node:path'
import { meshSpec } from './mesh.mjs'
import { writeGlb } from './glb.mjs'

function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-o') out.o = argv[++i]
    else if (a.startsWith('--')) out[a.slice(2)] = argv[++i]
    else out._.push(a)
  }
  return out
}

function loadSpec(path) {
  const spec = JSON.parse(readFileSync(path, 'utf8'))
  if (!spec.bounds) throw new Error('spec.bounds is required: [[minX,minY,minZ],[maxX,maxY,maxZ]]')
  return spec
}

function build(specPath) {
  const spec = loadSpec(specPath)
  const mesh = meshSpec(spec)
  return {
    spec,
    mesh,
    glb: writeGlb(mesh, { name: spec.name ?? basename(specPath), material: spec.material }),
  }
}

function save(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  const a = args(rest)
  const input = a._[0]
  if (!cmd || !input) {
    process.stderr.write(
      'usage: forge <mesh|render|stats> <spec.json|model.glb> [-o out] [options]\n',
    )
    process.exit(2)
  }
  if (cmd === 'stats' || cmd === 'mesh') {
    const { mesh, glb } = build(input)
    if (cmd === 'mesh') {
      if (!a.o) throw new Error('mesh needs -o out.glb')
      save(a.o, glb)
    }
    if (mesh.stats.clippedByBounds)
      process.stderr.write(
        'warning: the surface touches spec.bounds and is cut open; enlarge bounds\n',
      )
    console.log(
      JSON.stringify({
        ok: true,
        cmd,
        out: a.o ?? null,
        bytes: glb.length,
        ...mesh.stats,
        zones: mesh.zoneNames,
      }),
    )
    return
  }
  if (cmd === 'render') {
    if (!a.o) throw new Error('render needs -o sheet.png')
    const { renderSheet } = await import('./render.mjs')
    let glb,
      stats = null
    if (extname(input).toLowerCase() === '.glb') glb = readFileSync(input)
    else {
      const built = build(input)
      glb = built.glb
      stats = built.mesh.stats
      if (stats.clippedByBounds)
        process.stderr.write(
          'warning: the surface touches spec.bounds and is cut open; enlarge bounds\n',
        )
    }
    const png = await renderSheet(glb, {
      views: (a.views ?? 'side,3q,front,top').split(','),
      bgs: (a.bg ?? 'dark,light').split(','),
      preset: a.preset ?? 'soft',
      size: Number(a.size ?? 420),
      ref: a.ref ?? null,
      title: a.title ?? basename(input),
    })
    save(a.o, png)
    console.log(JSON.stringify({ ok: true, cmd, out: a.o, ...(stats ?? {}) }))
    return
  }
  throw new Error(`unknown command "${cmd}"`)
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, error: String(e.message ?? e) }))
  process.exit(1)
})
