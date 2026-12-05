// Horizontal swimmers (manta, fish): roam between goals across the screen, U-turn through depth
// instead of flipping, bank into turns, flee the pointer, keep personal space.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const want = new THREE.Vector3();
const prevDir = new THREE.Vector3();
const basis = new THREE.Matrix4();
const qTarget = new THREE.Quaternion();
const fwd = new THREE.Vector3();
const upv = new THREE.Vector3();
const side = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const qTilt = new THREE.Quaternion();
const seg = new THREE.Vector3();

export class Glider {
  /**
   * @param {object} o
   * @param {number} o.size     world scale of the model
   * @param {number} o.radius   personal-space radius (world)
   * @param {number} o.speed    cruise speed (world units / s)
   * @param {number} o.turn     turn responsiveness
   * @param {number} o.bank     how much it rolls into turns
   * @param {THREE.Vector3} o.upHint  where the dorsal side should point (normalized)
   */
  constructor(o, env) {
    Object.assign(this, { size: o.size, radius: o.radius, speed: o.speed, turn: o.turn, bank: o.bank });
    this.maxPitch = o.maxPitch ?? 0.35;
    this.maxRoll = o.maxRoll ?? 0.3;
    this.viewTilt = o.viewTilt ?? 0; // lean the back toward the viewer whatever the heading
    this.maxDepthYaw = o.maxDepthYaw ?? 1; // |dir.z| allowed outside U-turns
    this.uturnRate = o.uturnRate ?? 4; // rad/s → a U-turn takes π / rate seconds
    this.uturnYaw = 1;
    this.floorMargin = o.floorMargin ?? 0.9; // fish swim level; no steep climbs or dives
    this.upHint = o.upHint.clone().normalize();
    const { bounds } = env;
    const low = (bounds.floor ?? -bounds.hh) + this.radius * 0.9;
    const high = bounds.hh - this.radius * 0.7;
    this.pos = new THREE.Vector3(
      o.spawnX ?? (Math.random() * 2 - 1) * bounds.hw * 0.7,
      low + Math.random() * Math.max(high - low, 0),
      -2.5 + Math.random() * 2.5,
    );
    this.dir = new THREE.Vector3(Math.random() < 0.5 ? -1 : 1, 0, 0);
    this.vel = this.dir.clone().multiplyScalar(this.speed);
    this.goal = new THREE.Vector3();
    this.goalTimer = 0;
    this.excite = 0;
    this.roll = 0;
    this.uturn = 0; // -1/1 while turning around through depth
    this.quaternion = new THREE.Quaternion();
    this.orient(1, true);
  }

  pickGoal(bounds) {
    const mx = bounds.hw - this.radius;
    const low = (bounds.floor ?? -bounds.hh) + this.radius * 0.9;
    const high = bounds.hh - this.radius * 0.7;
    // prefer crossing the screen: aim for the far side most of the time
    const side = this.pos.x > 0 ? -1 : 1;
    const x = Math.random() < 0.8 ? side * (0.35 + Math.random() * 0.6) * mx : (Math.random() * 2 - 1) * mx;
    // keep to the middle band most of the time
    this.goal.set(x, low + (0.2 + 0.65 * Math.random()) * Math.max(high - low, 0), -2.5 + Math.random() * 2.5);
    this.goalTimer = 9 + Math.random() * 8;
  }

  update(dt, t, env, speedMod = 1) {
    const { bounds } = env;
    this.excite = Math.max(0, this.excite - dt * 0.5);
    this.goalTimer -= dt;
    if (this.goalTimer <= 0 || this.goal.distanceTo(this.pos) < this.radius) this.pickGoal(bounds);

    want.copy(this.goal).sub(this.pos);
    const goalBehind = (want.x * this.dir.x + want.z * this.dir.z) < -0.2 * Math.hypot(want.x, want.z) && Math.abs(want.x) > this.radius;
    want.y = THREE.MathUtils.clamp(want.y, -0.35 * Math.abs(want.x) - 0.3, 0.35 * Math.abs(want.x) + 0.3);
    want.normalize();

    // soft walls
    const mx = bounds.hw - this.radius * 0.8;
    const low = (bounds.floor ?? -bounds.hh) + this.radius * (this.floorMargin + 0.2);
    const high = bounds.hh - this.radius * 0.6;
    if (this.pos.x > mx) want.x -= (this.pos.x - mx) * 2;
    if (this.pos.x < -mx) want.x += (-mx - this.pos.x) * 2;
    if (this.pos.y > high) want.y -= (this.pos.y - high) * 2;
    if (this.pos.y < low) want.y += (low - this.pos.y) * 2;
    if (this.pos.z > 0.5) want.z -= 0.8;
    if (this.pos.z < -2.5) want.z += 0.8;

    // flee the pointer
    const p = env.pointer;
    if (p.active) {
      tmp.set(this.pos.x - p.world.x, this.pos.y - p.world.y, 0);
      const d = tmp.length();
      if (d < this.radius + 1.2 && d > 1e-4) {
        want.addScaledVector(tmp.divideScalar(d), 2.2);
        this.excite = Math.max(this.excite, 0.6);
      }
    }
    // personal space
    for (const o of env.creatures) {
      if (o.swim === this) continue;
      const zone = o.avoidSegment ? o.avoidSegment() : { a: o.pos, b: o.pos, r: o.radius };
      // closest point on the segment a-b
      // judged on screen (x, y): in front of or behind still looks like overlap
      seg.copy(zone.b).sub(zone.a).setZ(0);
      const len2 = seg.lengthSq();
      const k = len2 > 1e-6 ? THREE.MathUtils.clamp(tmp.copy(this.pos).sub(zone.a).setZ(0).dot(seg) / len2, 0, 1) : 0;
      tmp.copy(this.pos).sub(seg.multiplyScalar(k).add(zone.a)).setZ(0);
      const r = (this.radius + zone.r) * 1.05;
      const l = tmp.length();
      if (l < r && l > 1e-3) {
        tmp.divideScalar(l);
        want.addScaledVector(tmp, ((r - l) / r) * 4);
        // also slide apart directly, so a creature that starts inside another gets out
        this.pos.x += tmp.x * ((r - l) / r) * 3.2 * dt;
        this.pos.y += tmp.y * ((r - l) / r) * 3.2 * dt;
        this.goalTimer = Math.min(this.goalTimer, 1);
      }
    }
    // gentle pull toward the middle height so nobody camps at an edge
    want.y += (((low + high) / 2 - this.pos.y) / Math.max(high - low, 1)) * 0.6;
    want.y = THREE.MathUtils.clamp(want.y, -0.6, 0.6);
    want.z = THREE.MathUtils.clamp(want.z, -0.5, 0.5);
    want.normalize();

    // turning around: a timed yaw about the vertical axis (passes through depth briefly, never sticks)
    this.uturnCooldown = Math.max(0, (this.uturnCooldown ?? 0) - dt);
    const wallBehind = (this.pos.x > mx && this.dir.x > 0) || (this.pos.x < -mx && this.dir.x < 0);
    if (!this.uturn && this.uturnCooldown <= 0 && (goalBehind || wallBehind)) {
      this.uturn = this.pos.z < -1.5 ? 1 : this.pos.z > 0 ? -1 : Math.random() < 0.5 ? 1 : -1;
      // sign of the yaw that swings the nose toward +z (viewer) when uturn = 1
      this.uturnYaw = Math.sign(this.dir.x || 1) * this.uturn * -1;
    }
    prevDir.copy(this.dir);
    if (this.uturn) {
      this.dir.applyAxisAngle(UP, this.uturnYaw * this.uturnRate * dt);
      this.dir.y *= 0.9;
      this.dir.normalize();
      if (this.dir.dot(want) > 0.5 || Math.abs(this.dir.z) < 0.2 && this.dir.x * (want.x || 1) > 0) {
        this.uturn = 0;
        this.uturnCooldown = 2;
      }
    } else {
      // outside a U-turn, never steer backward: drop the component of want that points behind
      const back = Math.min(0, this.dir.dot(want));
      if (back < 0) want.addScaledVector(this.dir, -back * 1.05).normalize();
      this.dir.lerp(want, 1 - Math.exp(-dt * this.turn * (1 + this.excite))).normalize();
      if (Math.abs(this.dir.z) > this.maxDepthYaw) {
        const h = Math.hypot(this.dir.x, this.dir.y) || 1;
        const z = Math.sign(this.dir.z) * this.maxDepthYaw;
        const k = Math.sqrt(1 - z * z) / h;
        this.dir.set(this.dir.x * k, this.dir.y * k, z);
      }
    }
    const lim = Math.sin(this.maxPitch);
    if (Math.abs(this.dir.y) > lim) {
      const h = Math.hypot(this.dir.x, this.dir.z) || 1;
      const k = Math.sqrt(1 - lim * lim) / h;
      this.dir.set(this.dir.x * k, Math.sign(this.dir.y) * lim, this.dir.z * k);
    }
    const speed = this.speed * speedMod * (1 + this.excite * 1.4);
    this.vel.copy(this.dir).multiplyScalar(THREE.MathUtils.lerp(this.vel.length(), speed, 1 - Math.exp(-dt * 1.5)));
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -bounds.hw + this.radius * 0.7, bounds.hw - this.radius * 0.7);
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, (bounds.floor ?? -bounds.hh) + this.radius * this.floorMargin, bounds.hh - this.radius * 0.8);
    // narrow depth band: on-screen size stays within ~0.87–1.05x
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -3, 1);

    // bank into turns (screen-plane turn rate)
    const turnRate = (prevDir.x * this.dir.y - prevDir.y * this.dir.x) / Math.max(dt, 1e-4);
    const yawRate = (prevDir.x * this.dir.z - prevDir.z * this.dir.x) / Math.max(dt, 1e-4);
    const target = THREE.MathUtils.clamp(-(turnRate * 0.5 + yawRate) * this.bank, -this.maxRoll, this.maxRoll);
    this.roll += (target - this.roll) * (1 - Math.exp(-dt * 3));
    this.orient(dt);
  }

  orient(dt, snap = false) {
    fwd.copy(this.dir);
    upv.copy(this.upHint).addScaledVector(fwd, -fwd.dot(this.upHint));
    if (upv.lengthSq() < 1e-6) upv.copy(UP);
    upv.normalize().applyAxisAngle(fwd, this.roll);
    side.crossVectors(fwd, upv);
    basis.makeBasis(fwd, upv, side);
    qTarget.setFromRotationMatrix(basis);
    if (this.viewTilt) qTarget.premultiply(qTilt.setFromAxisAngle(X_AXIS, this.viewTilt));
    if (snap) this.quaternion.copy(qTarget);
    else this.quaternion.slerp(qTarget, 1 - Math.exp(-dt * 6));
  }

}
