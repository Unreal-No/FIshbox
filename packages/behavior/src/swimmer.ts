import * as THREE from 'three'
import { pulse, type Rng } from '@fishbox/creature'

/**
 * Jellyfish swimming for the full-screen overlay (tuned in draft D1, passed review round 3).
 *
 * - roams between random goals; when the goal is lower it stops pulsing hard and sinks
 *   instead of diving head-first
 * - propulsion only while the bell contracts
 * - tilt is capped (jellyfish rarely lie flat), more when startled
 * - keeps personal space, flees the pointer, startles on click
 * - the bell never leaves the screen
 *
 * World units: the camera sees x ∈ [-hw, hw], y ∈ [-hh, hh] at z = 0.
 */

export interface Bounds {
  hw: number
  hh: number
  /** world y of the usable bottom (top edge of the taskbar); defaults to -hh */
  floor?: number
}

/** Lowest y a bell may reach: high enough that most of the tentacles stay above the floor. */
export function bellFloor(bounds: Bounds, size: number): number {
  return (bounds.floor ?? -bounds.hh) + 2.4 * size
}

export interface Pointer {
  active: boolean
  x: number
  y: number
}

export interface SwimEnv {
  t: number
  bounds: Bounds
  others: readonly Swimmer[]
  pointer: Pointer
  rng: Rng
}

export interface SwimmerOptions {
  size: number
  /** seconds per pulse */
  period: number
  /** max tilt in radians when calm */
  tiltMax: number
  rng: Rng
  bounds: Bounds
  /** start x in world units (spread a school across the screen); random if omitted */
  spawnX?: number
}

const UP = new THREE.Vector3(0, 1, 0)
// scratch objects: update() allocates nothing
const want = new THREE.Vector3()
const tmp = new THREE.Vector3()
const qRoll = new THREE.Quaternion()
const qInv = new THREE.Quaternion()

export class Swimmer {
  readonly size: number
  readonly period: number
  readonly tiltMax: number
  readonly seed: number
  readonly pos = new THREE.Vector3()
  readonly vel = new THREE.Vector3()
  readonly up = new THREE.Vector3()
  readonly goal = new THREE.Vector3()
  /** orientation to apply to the model */
  readonly quaternion = new THREE.Quaternion()
  /** strand trail in the model's local space (shader uniform) */
  readonly dragLocal = new THREE.Vector3()
  phase: number
  excite = 0
  sinking = false
  private goalTimer = 0
  private wander: number
  private prevK = 0

  constructor(opts: SwimmerOptions) {
    const { rng, bounds } = opts
    this.size = opts.size
    this.period = opts.period
    this.tiltMax = opts.tiltMax
    this.seed = rng() * 100
    this.phase = rng()
    this.wander = rng() * Math.PI * 2
    const low = bellFloor(bounds, this.size)
    const high = bounds.hh - 1.6 * this.size
    this.pos.set(
      opts.spawnX ?? (rng() * 2 - 1) * bounds.hw * 0.7,
      low + rng() * Math.max(high - low, 0),
      -2 + rng() * 3,
    )
    this.up.set(rng() - 0.5, 1, 0).normalize()
    this.quaternion.setFromUnitVectors(UP, this.up)
  }

  /** Clicked: dash away in a random upward direction. */
  startle(rng: Rng): void {
    this.excite = 1.5
    this.up.set(rng() - 0.5, 1, 0).normalize()
  }

  /** Current contraction 0..1 (for the shader and for tests). */
  get contraction(): number {
    return pulse(this.phase)
  }

  update(dt: number, env: SwimEnv): void {
    const { bounds, rng } = env
    const calmSink = this.sinking && this.excite < 0.3
    this.phase += (dt / this.period) * (calmSink ? 0.55 : 1) * (1 + this.excite * 1.6)
    const k = pulse(this.phase)
    const thrust = Math.max(0, k - this.prevK)
    this.prevK = k
    this.excite = Math.max(0, this.excite - dt * 0.45)

    // roam
    this.goalTimer -= dt
    const mx = bounds.hw - 1.3 * this.size
    const my = bounds.hh - 1.6 * this.size
    if (this.goalTimer <= 0 || this.goal.distanceTo(this.pos) < 0.8) {
      const low = bellFloor(bounds, this.size)
      this.goal.set((rng() * 2 - 1) * mx, low + rng() * Math.max(my - low, 0), -2.5 + rng() * 4)
      this.goalTimer = 7 + rng() * 8
    }
    this.wander += (rng() - 0.5) * dt * 1.2
    want.copy(this.goal).sub(this.pos)
    this.sinking = want.y < -0.6
    want.y = Math.max(want.y, 0.4 * want.length())
    want.normalize()
    want.x += Math.sin(this.wander) * 0.25

    // soft walls
    if (this.pos.x > mx) want.x -= (this.pos.x - mx) * 3
    if (this.pos.x < -mx) want.x += (-mx - this.pos.x) * 3
    if (this.pos.y > my) {
      this.sinking = true
      want.y -= (this.pos.y - my) * 2
    }
    const floorY = bellFloor(bounds, this.size)
    if (this.pos.y < floorY + 0.5) want.y += (floorY + 0.5 - this.pos.y) * 3
    if (this.pos.z > 2) want.z -= 1
    if (this.pos.z < -3) want.z += 1

    // flee the pointer
    if (env.pointer.active) {
      tmp.set(this.pos.x - env.pointer.x, this.pos.y - env.pointer.y, 0)
      const dist = tmp.length()
      if (dist < 2.6 * this.size + 0.8 && dist > 1e-4) {
        want.addScaledVector(tmp.divideScalar(dist), 2.5)
        this.excite = Math.max(this.excite, 0.6)
      }
    }

    // personal space
    for (const o of env.others) {
      if (o === this) continue
      tmp.copy(this.pos).sub(o.pos)
      tmp.z *= 0.3
      const r = 2.4 * (this.size + o.size)
      const l = tmp.length()
      if (l < r && l > 1e-3) {
        const push = (r - l) / r
        tmp.divideScalar(l)
        want.addScaledVector(tmp, push * 3)
        this.vel.addScaledVector(tmp, push * 1.6 * dt)
        this.goalTimer = Math.min(this.goalTimer, 1.5)
      }
    }
    want.normalize()

    // posture
    const maxTilt = this.excite > 0.8 ? Math.max(this.tiltMax * 2, 0.9) : this.tiltMax
    capTilt(want, maxTilt)
    this.up.lerp(want, 1 - Math.exp(-dt * (0.55 + this.excite))).normalize()
    capTilt(this.up, maxTilt + 0.1)

    // propulsion on contraction, drag, gentle sinking between beats
    const effort = calmSink ? 0.18 : 1
    this.vel.addScaledVector(
      this.up,
      thrust * 1.15 * effort * (0.75 + this.size * 0.4) * (1 + this.excite),
    )
    this.vel.y -= (this.sinking ? 0.32 : 0.1) * dt
    this.vel.multiplyScalar(Math.exp(-dt * 1.1))
    this.pos.addScaledVector(this.vel, dt)
    this.pos.x = THREE.MathUtils.clamp(
      this.pos.x,
      -bounds.hw + 0.9 * this.size,
      bounds.hw - 0.9 * this.size,
    )
    this.pos.y = THREE.MathUtils.clamp(
      this.pos.y,
      Math.min(floorY, bounds.hh - 1.25 * this.size),
      bounds.hh - 1.25 * this.size,
    )

    // orientation with a slow roll so the bell does not look pasted on
    this.quaternion.setFromUnitVectors(UP, this.up)
    qRoll.setFromAxisAngle(UP, Math.sin(env.t * 0.25 + this.seed) * 0.6)
    this.quaternion.multiply(qRoll)

    // strands trail opposite to the motion
    qInv.copy(this.quaternion).invert()
    tmp
      .copy(this.vel)
      .multiplyScalar(-0.22 / this.size)
      .applyQuaternion(qInv)
      .clampLength(0, 0.3)
    this.dragLocal.lerp(tmp, 1 - Math.exp(-dt * 3))
  }

  /** Bell centre in world space (for hit-testing). */
  bellCentre(out: THREE.Vector3, bellHeight: number): THREE.Vector3 {
    return out.copy(this.pos).addScaledVector(this.up, bellHeight * 0.4 * this.size)
  }
}

/** Limit the angle between `v` (unit) and +Y to `max` radians, keeping its heading. */
export function capTilt(v: THREE.Vector3, max: number): void {
  if (Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)) <= max) return
  const hz = Math.hypot(v.x, v.z)
  if (hz < 1e-6) {
    v.set(Math.sin(max), Math.cos(max), 0)
    return
  }
  v.set((v.x / hz) * Math.sin(max), Math.cos(max), (v.z / hz) * Math.sin(max))
}
