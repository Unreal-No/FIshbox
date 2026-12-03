import * as THREE from 'three'
import {
  armRoots,
  assertValidGeometry,
  buildBell,
  buildGonads,
  buildStrands,
  rimRoots,
} from './geometry/jellyfish'
import {
  applyLook,
  createJellyMaterial,
  createShared,
  type JellyMaterial,
  type JellyPartKind,
  type JellyShared,
} from './material/jelly'
import { createRng } from './rng'
import { partOf, type CreatureDocument, type Material } from './schema'

/** Draw order inside one jellyfish, back to front. */
const ORDER: readonly JellyPartKind[] = ['bellBack', 'tentacles', 'arms', 'gonads', 'bellFront']

const MATERIAL_OF: Record<JellyPartKind, 'bell' | 'gonads' | 'oralArms' | 'tentacles'> = {
  bellBack: 'bell',
  bellFront: 'bell',
  gonads: 'gonads',
  arms: 'oralArms',
  tentacles: 'tentacles',
}

/**
 * Renderable jellyfish built from a validated document. Geometry is deterministic for the same
 * document (seeded). Motion lives elsewhere (@fishbox/behavior); this class only exposes the
 * per-frame inputs the shaders need.
 */
export class JellyfishModel {
  readonly group = new THREE.Group()
  readonly shared: JellyShared
  readonly bellRadius: number
  readonly bellHeight: number
  private readonly meshes = new Map<
    JellyPartKind,
    THREE.Mesh<THREE.BufferGeometry, JellyMaterial>
  >()
  private readonly geometries: THREE.BufferGeometry[] = []
  private doc: CreatureDocument

  constructor(doc: CreatureDocument) {
    this.doc = doc
    const bell = partOf(doc, 'bell')
    if (!bell) throw new Error('jellyfish document has no bell')
    const r = bell.params.radius
    const h = bell.params.height * r
    this.bellRadius = r
    this.bellHeight = h
    this.shared = createShared(r, h, doc.motion.pulseStrength, bell.params.flare)

    const rng = createRng(doc.seed)
    const tentacles = partOf(doc, 'tentacles')
    const arms = partOf(doc, 'oralArms')
    const gonads = partOf(doc, 'gonads')

    const bellGeo = buildBell({ radius: r, height: h })
    const tentGeo = tentacles
      ? buildStrands(
          rimRoots(tentacles.params.count, r),
          {
            length: tentacles.params.length * r,
            rTop: tentacles.params.thickness * r,
            rBot: tentacles.params.thickness * r * 0.5,
            radial: 6,
            segments: 64,
            jitter: 0.3,
          },
          rng,
        )
      : null
    const armGeo = arms
      ? buildStrands(
          armRoots(arms.params.count, r, h),
          {
            length: arms.params.length * r,
            rTop: arms.params.width * r,
            rBot: arms.params.width * r * 0.27,
            radial: 12,
            segments: 56,
            jitter: 0.15,
          },
          rng,
        )
      : null
    const gonadGeo = gonads ? buildGonads(gonads.params.count, gonads.params.size, r, h) : null

    const geoOf: Record<JellyPartKind, THREE.BufferGeometry | null> = {
      bellBack: bellGeo,
      bellFront: bellGeo,
      tentacles: tentGeo,
      arms: armGeo,
      gonads: gonadGeo,
    }
    for (const g of [bellGeo, tentGeo, armGeo, gonadGeo]) {
      if (!g) continue
      assertValidGeometry(g, 'jellyfish')
      this.geometries.push(g)
    }
    for (const kind of ORDER) {
      const geo = geoOf[kind]
      if (!geo) continue
      const material = createJellyMaterial(kind, this.shared)
      if (arms && kind === 'arms') material.uniforms.uFrill.value = arms.params.frill
      if (kind === 'bellBack' || kind === 'bellFront')
        material.uniforms.uCanalCount.value = bell.params.canals
      material.uniforms.uWave.value =
        kind === 'arms' ? doc.motion.waveAmp * 0.5 : doc.motion.waveAmp
      const mesh = new THREE.Mesh(geo, material)
      mesh.frustumCulled = false
      const part = doc.parts.find((p) => p.type === MATERIAL_OF[kind])
      mesh.visible = part?.visible ?? true
      this.meshes.set(kind, mesh)
      this.group.add(mesh)
    }
    this.applyLooks()
  }

  get document(): CreatureDocument {
    return this.doc
  }

  /** Re-colour without rebuilding geometry. */
  setMaterial(id: string, look: Material): void {
    this.doc = { ...this.doc, materials: { ...this.doc.materials, [id]: look } }
    this.applyLooks()
  }

  /** Apply one look to every material (FIshbox tray: colour / clarity for all). */
  setAllMaterials(look: Material, organsUseBase = true): void {
    const materials: Record<string, Material> = {}
    for (const id of Object.keys(this.doc.materials)) {
      materials[id] = id === 'organs' && organsUseBase ? { ...look, deep: look.base } : look
    }
    this.doc = { ...this.doc, materials }
    this.applyLooks()
  }

  private applyLooks(): void {
    for (const [kind, mesh] of this.meshes) {
      const part = this.doc.parts.find((p) => p.type === MATERIAL_OF[kind])
      const look = part ? this.doc.materials[part.material] : undefined
      if (look) applyLook(mesh.material, kind, look)
    }
  }

  /** Per-frame shader inputs. `dragLocal` is the strand trail offset in the model's local space. */
  setFrame(time: number, phase: number, dragLocal: THREE.Vector3): void {
    this.shared.uTime.value = time
    this.shared.uPhase.value = phase
    this.shared.uDrag.value.copy(dragLocal)
  }

  /** Assign render orders so this jellyfish draws as a unit at slot `slot` (far = low). */
  setRenderSlot(slot: number): void {
    ORDER.forEach((kind, k) => {
      const mesh = this.meshes.get(kind)
      if (mesh) mesh.renderOrder = slot * 10 + k
    })
  }

  triangleCount(): number {
    let tris = 0
    for (const [kind, mesh] of this.meshes) {
      if (kind === 'bellBack') continue // shares geometry with bellFront
      const g = mesh.geometry
      tris += (g.index ? g.index.count : g.attributes.position!.count) / 3
    }
    return tris
  }

  dispose(): void {
    this.group.removeFromParent()
    this.geometries.forEach((g) => g.dispose())
    this.meshes.forEach((m) => m.material.dispose())
    this.meshes.clear()
  }
}
