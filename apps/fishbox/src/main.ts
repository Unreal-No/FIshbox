import * as THREE from 'three'
import {
  COLOR_PRESETS,
  JellyfishModel,
  createRng,
  defaultJellyfish,
  presetById,
  type ColorPreset,
} from '@fishbox/creature'
import {
  Swimmer,
  normalizeSettings,
  parseTrayCommand,
  type Bounds,
  type OverlaySettings,
  type Pointer,
} from '@fishbox/behavior'
import {
  isDesktop,
  loadSettings,
  onCursor,
  onTray,
  quitNow,
  setHitShapes,
  storeSettings,
  syncMenu,
  taskbarInset,
  type HitCircle,
} from './platform'

/* ---------- renderer: transparent, premultiplied (see MASTER_SPEC §5) ---------- */
const canvas = document.querySelector<HTMLCanvasElement>('#sea')!
const renderer = new THREE.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  premultipliedAlpha: true,
})
renderer.setClearColor(0x000000, 0)
// a full-screen overlay at 4K is expensive; 1.5x is visually enough for soft jelly
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
const scene = new THREE.Scene()
const CAMERA_Z = 20
const FOV = 35
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100)
camera.position.set(0, 0, CAMERA_Z)
const bounds: Bounds = { hw: 8, hh: 6 }

/** CSS px from the bottom of the window to the top of the taskbar (0 if hidden). */
let floorInsetPx = 0
function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / Math.max(innerHeight, 1)
  camera.updateProjectionMatrix()
  bounds.hh = CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  bounds.hw = bounds.hh * camera.aspect
  bounds.floor = -bounds.hh + (floorInsetPx / Math.max(innerHeight, 1)) * 2 * bounds.hh
}
addEventListener('resize', resize)
resize()

/* ---------- aquarium ---------- */
interface Jelly {
  model: JellyfishModel
  swimmer: Swimmer
  slotColor: ColorPreset
}

const rng = createRng((Date.now() & 0xffffffff) >>> 0)
const jellies: Jelly[] = []
let settings: OverlaySettings = normalizeSettings(
  null,
  COLOR_PRESETS.map((p) => p.id),
)

function colorFor(index: number): ColorPreset {
  return settings.color === 'mix'
    ? COLOR_PRESETS[index % COLOR_PRESETS.length]!
    : presetById(settings.color)
}

/** Spread new jellies across the width (slot by index, with jitter) so they don't start clumped. */
function spawnX(index: number): number {
  const slots = Math.max(settings.count, index + 1)
  const slot = (index * 3) % slots // interleave so the screen fills evenly
  const w = bounds.hw * 0.85
  return -w + ((slot + 0.5) / slots) * 2 * w + (rng() - 0.5) * (w / slots)
}

function addJelly(): void {
  const index = jellies.length
  const color = colorFor(index)
  const doc = defaultJellyfish(Math.floor(rng() * 1e9), color, settings.clarity)
  const model = new JellyfishModel(doc)
  const size = 0.55 + rng() * 0.55
  model.group.scale.setScalar(size)
  scene.add(model.group)
  const swimmer = new Swimmer({
    size,
    period: doc.motion.pulsePeriod * (0.73 + size * 0.41),
    tiltMax: doc.motion.tiltMax,
    rng,
    bounds,
    spawnX: spawnX(index),
  })
  jellies.push({ model, swimmer, slotColor: color })
}

function setCount(n: number): void {
  while (jellies.length < n) addJelly()
  while (jellies.length > n) jellies.pop()!.model.dispose()
}

function applyLooks(): void {
  jellies.forEach((j, i) => {
    j.slotColor = colorFor(i)
    j.model.setAllMaterials({
      base: j.slotColor.base,
      deep: j.slotColor.deep,
      clarity: settings.clarity,
    })
  })
}

/* ---------- pointer: flee, startle ---------- */
const pointer: Pointer = { active: false, x: 0, y: 0 }
function toWorldX(px: number): number {
  return (px / innerWidth) * 2 * bounds.hw - bounds.hw
}
function toWorldY(py: number): number {
  return bounds.hh - (py / innerHeight) * 2 * bounds.hh
}
onCursor(
  (x, y) => {
    pointer.active = true
    pointer.x = toWorldX(x)
    pointer.y = toWorldY(y)
  },
  () => (pointer.active = false),
)

const tmp = new THREE.Vector3()
/** Screen-space circle around a jellyfish bell, in CSS px. */
function bellCircle(j: Jelly): HitCircle {
  j.swimmer.bellCentre(tmp, j.model.bellHeight)
  const depthScale = CAMERA_Z / (CAMERA_Z - tmp.z)
  tmp.project(camera)
  const x = ((tmp.x + 1) / 2) * innerWidth
  const y = ((1 - tmp.y) / 2) * innerHeight
  const r =
    ((j.swimmer.size * j.model.bellRadius * 1.3 * depthScale) / (2 * bounds.hh)) * innerHeight
  return { x, y, r }
}

canvas.addEventListener('pointerdown', (e) => {
  for (const j of jellies) {
    const c = bellCircle(j)
    if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < c.r) j.swimmer.startle(rng)
  }
})

/* ---------- settings + tray ---------- */
function commit(next: OverlaySettings): void {
  const prev = settings
  settings = next
  if (next.count !== prev.count) setCount(next.count)
  if (next.color !== prev.color || next.clarity !== prev.clarity) applyLooks()
  if (next.paused !== prev.paused) {
    if (next.paused) stopLoop()
    else startLoop()
  }
  syncMenu(settings)
  void storeSettings(settings)
}

onTray((id) => {
  const cmd = parseTrayCommand(id)
  if (!cmd) return
  switch (cmd.kind) {
    case 'count':
      return commit({ ...settings, count: cmd.value })
    case 'color':
      if (cmd.value === 'mix' || COLOR_PRESETS.some((p) => p.id === cmd.value))
        commit({ ...settings, color: cmd.value })
      return
    case 'clarity':
      return commit({ ...settings, clarity: cmd.value })
    case 'pause':
      return commit({ ...settings, paused: cmd.value })
    case 'fshide':
      return commit({ ...settings, hideOnFullscreen: cmd.value })
    case 'quit':
      void storeSettings(settings).finally(quitNow)
      return
  }
})

/* ---------- loop ---------- */
let time = 0
let last = performance.now()
let raf = 0
let lastHit = 0

function simulate(dt: number): void {
  time += dt
  for (const j of jellies) {
    j.swimmer.update(dt, { t: time, bounds, others: swimmers, pointer, rng })
    j.model.group.position.copy(j.swimmer.pos)
    j.model.group.quaternion.copy(j.swimmer.quaternion)
    j.model.setFrame(time, j.swimmer.phase, j.swimmer.dragLocal)
  }
}
const swimmers: Swimmer[] = []
function refreshSwimmerList(): void {
  swimmers.length = 0
  for (const j of jellies) swimmers.push(j.swimmer)
}

function draw(): void {
  // far jellies first; inside each, back-to-front part order is fixed by the model
  const order = [...jellies].sort((a, b) => a.swimmer.pos.z - b.swimmer.pos.z)
  order.forEach((j, i) => j.model.setRenderSlot(i))
  renderer.render(scene, camera)
}

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 1 / 20)
  last = now
  refreshSwimmerList()
  simulate(dt)
  draw()
  if (now - lastHit > 66) {
    lastHit = now
    setHitShapes(jellies.map(bellCircle))
  }
  raf = requestAnimationFrame(frame)
}

function startLoop(): void {
  if (raf) return
  last = performance.now()
  raf = requestAnimationFrame(frame)
}
function stopLoop(): void {
  cancelAnimationFrame(raf)
  raf = 0
  draw()
}

/* ---------- QA hook: deterministic stepping for Playwright captures ---------- */
declare global {
  interface Window {
    __fishbox?: {
      step(n: number): void
      stop(): void
      jellies: Jelly[]
      settings(): OverlaySettings
      hitShapes(): HitCircle[]
    }
  }
}
window.__fishbox = {
  step(n: number) {
    refreshSwimmerList()
    for (let i = 0; i < n; i++) simulate(1 / 30)
    draw()
  },
  stop: stopLoop,
  jellies,
  settings: () => settings,
  hitShapes: () => jellies.map(bellCircle),
}

/* ---------- boot ---------- */
async function boot(): Promise<void> {
  if (!isDesktop) {
    const desk = document.querySelector<HTMLElement>('#preview-desk')!
    desk.hidden = false
    const params = new URLSearchParams(location.search)
    if (params.get('bg') === 'sea') desk.dataset.bg = 'sea'
    addEventListener('keydown', (e) => {
      if (e.key === 'b') desk.dataset.bg = desk.dataset.bg === 'sea' ? '' : 'sea'
    })
  }
  floorInsetPx = isDesktop ? await taskbarInset() : 46
  resize()
  settings = normalizeSettings(
    await loadSettings(),
    COLOR_PRESETS.map((p) => p.id),
  )
  setCount(settings.count)
  syncMenu(settings)
  if (settings.paused) draw()
  else startLoop()
}
void boot()
