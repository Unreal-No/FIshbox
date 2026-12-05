// Headless review renders: loads a GLB into tools/forge/viewer in Chromium (Playwright) and returns a PNG sheet.
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))
const VIEWER = join(here, '..', 'viewer', 'index.html')
const THREE_DIR = dirname(dirname(require.resolve('three'))) // .../three/build/three.cjs → .../three

function loadPlaywright() {
  try {
    return require('playwright')
  } catch {
    // the cloud image ships Playwright globally
    const g = require('node:child_process').execSync('npm root -g').toString().trim()
    return require(join(g, 'playwright'))
  }
}

const MIME = {
  '.js': 'application/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

/**
 * @param {Buffer} glb
 * @param {{views?: string[], bgs?: string[], preset?: string, size?: number, ref?: string, title?: string}} opts
 * @returns {Promise<Buffer>} PNG
 */
export async function renderSheet(glb, opts = {}) {
  const { chromium } = loadPlaywright()
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/viewer')
        return route.fulfill({ body: readFileSync(VIEWER), contentType: 'text/html' })
      if (url.pathname === '/asset/model.glb')
        return route.fulfill({ body: glb, contentType: 'model/gltf-binary' })
      if (url.pathname === '/asset/ref' && opts.ref)
        return route.fulfill({
          body: readFileSync(opts.ref),
          contentType: MIME[extname(opts.ref).toLowerCase()] ?? 'image/png',
        })
      if (url.pathname.startsWith('/three/')) {
        const file = join(THREE_DIR, url.pathname.slice('/three/'.length))
        if (existsSync(file))
          return route.fulfill({ body: readFileSync(file), contentType: 'application/javascript' })
      }
      return route.fulfill({ status: 404, body: 'not found' })
    })
    await page.goto('http://forge.local/viewer')
    await page.waitForFunction(() => window.viewerReady === true, null, { timeout: 30000 })
    const dataUrl = await page.evaluate((o) => window.renderSheet(o), {
      ...opts,
      ref: opts.ref ? true : null,
    })
    if (errors.length) throw new Error(`viewer errors: ${errors.join('; ')}`)
    return Buffer.from(dataUrl.split(',')[1], 'base64')
  } finally {
    await browser.close()
  }
}
