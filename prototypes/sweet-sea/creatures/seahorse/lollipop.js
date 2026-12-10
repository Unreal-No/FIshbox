// lollipop.js: the seahorse's home. A swirly pastel lollipop: a twisted candy rope coiled into a
// disc, on a paper stick planted in a sugared mint gumdrop, with a satin ribbon bow under the disc.
// The seahorse hooks its tail round the stick and rests upright beside it.
//
// Local frame: floor at y=0 (bottom-centre of the home), the face of the disc toward +Z.
// The whole lollipop rocks on its base on a lightly damped spring (it wobbles a few times when the
// seahorse leaves, lands or a click bumps it); the gumdrop squashes a little under the bump.
//
// API: makeLollipop() → { group, STICK, SEAT, bump(amount, dir), update(dt, {home, time, lean}),
//   toWorld(local, out) (follows the rocking), wrapAxis(out) → {x, z, r} in world units }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { marshmallow } from './rig.js';

export const STICK = { x: -0.16, r: 0.03, top: 1.36 };
// where the seahorse's body origin sits when it is home (local, before × size)
export const SEAT = new THREE.Vector3(STICK.x + 0.14, 0.7, 0.08);
const DISC = { y: 1.36, r0: 0.035, r1: 0.3, turns: 3, tube: 0.047 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function candyMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.1;');
  };
  m.customProgramCacheKey = () => 'seahorse-candy';
  return m;
}

// the candy rope: a twisted two-ply tube along a flat spiral; one ply is cream, the other runs
// through the pastels from the centre outward
function buildDisc() {
  const { r0, r1, turns, tube } = DISC;
  const b = (r1 - r0) / (turns * Math.PI * 2);
  class Spiral extends THREE.Curve {
    getPoint(t, out = new THREE.Vector3()) {
      const th = t * turns * Math.PI * 2, r = r0 + b * th;
      return out.set(r * Math.cos(th), r * Math.sin(th), 0.006 * Math.sin(t * 9));
    }
  }
  const TS = turns * 72, RS = 16;
  const g = new THREE.TubeGeometry(new Spiral(), TS, tube, RS, false);
  const P = g.attributes.position, col = new Float32Array(P.count * 3);
  const pal = ['#ff7fb2', '#ff9f7f', '#ffcf5e', '#66d9ad', '#79c2ff', '#a988ff', '#ff7fb2'].map((h) => new THREE.Color(h));
  const cream = new THREE.Color('#fff8f1'), c = new THREE.Color();
  const len = 0.5 * (r0 + r1) * turns * Math.PI * 2;
  for (let i = 0; i <= TS; i++) {
    const t = i / TS, f = t * (pal.length - 1), k = Math.min(pal.length - 2, Math.floor(f));
    const hue = c.copy(pal[k]).lerp(pal[k + 1], f - k).clone();
    for (let j = 0; j <= RS; j++) {
      const phi = j / RS;
      const s = (phi * 2 + t * len * 7) % 1;           // two plies twisting along the rope
      const ply = 1 - smooth(0.28, 0.36, Math.abs(s - 0.5)); // soft-edged bands, colour wider than cream
      c.copy(cream).lerp(hue, ply);
      const v = i * (RS + 1) + j;
      col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // caps: a sweet bead in the centre and a round end on the outside
  const end = new Spiral().getPoint(1);
  const cap0 = new THREE.SphereGeometry(r0 + tube * 0.9, 18, 12);
  const cap1 = new THREE.SphereGeometry(tube, 16, 10).translate(end.x, end.y, end.z);
  for (const [cg, hex] of [[cap0, '#ff8cba'], [cap1, '#ff8cba']]) {
    const cc = new THREE.Color(hex), a = new Float32Array(cg.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = cc.r; a[i + 1] = cc.g; a[i + 2] = cc.b; }
    cg.setAttribute('color', new THREE.BufferAttribute(a, 3));
    cg.deleteAttribute('uv');
  }
  g.deleteAttribute('uv');
  return mergeGeometries([g, cap0, cap1]);
}

// satin bow: two flat loops, a knot and two tails with notched ends
function buildBow() {
  const parts = [];
  for (const s of [-1, 1]) {
    const loop = new THREE.TorusGeometry(0.062, 0.016, 8, 28);
    loop.scale(1, 0.62, 0.45).rotateZ(s * 0.32).translate(s * 0.068, 0.012, 0.0);
    parts.push(loop);
    // tail: a ribbon strip hanging down and out, gently S-curved
    const strip = new THREE.PlaneGeometry(0.036, 0.2, 1, 8);
    const p = strip.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), t = 0.5 - y / 0.2; // 0 top .. 1 bottom
      let x = p.getX(i) + s * (0.018 + 0.05 * t) + 0.01 * Math.sin(t * 5);
      const notch = t > 0.98 ? -Math.abs(p.getX(i)) * 0.6 : 0;
      p.setXYZ(i, x, -0.02 - t * 0.17 + notch, 0.02 + 0.03 * Math.sin(t * 3));
    }
    strip.computeVertexNormals();
    parts.push(strip);
  }
  parts.push(new THREE.SphereGeometry(0.03, 14, 10).scale(1, 0.85, 0.75));
  for (const g of parts) for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n);
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

function gauss(g, cx, cy, rx, ry, a, rgb, sigma = 0.55) {
  g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i <= 16; i++) { const x = i / 16; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / (sigma * sigma)) * (1 - x ** 4)).toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}

export function makeLollipop() {
  const group = new THREE.Group(); group.name = 'lollipop';
  const rock = new THREE.Group(); // rocks about the base
  group.add(rock);

  // sugared gumdrop base (lathe), the stick planted in it
  const prof = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.17, 0)];
  for (let i = 0; i <= 16; i++) {
    const a = i / 16 * Math.PI / 2;
    prof.push(new THREE.Vector2(Math.max(0.001, 0.2 * Math.pow(Math.cos(a), 0.55)), 0.006 + 0.15 * Math.pow(Math.sin(a), 0.9)));
  }
  const baseGeo = new THREE.LatheGeometry(prof, 36);
  const baseMat = marshmallow({ vertexColors: false, color: '#79dbbb' });
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.x = STICK.x;
  rock.add(base);

  const top = new THREE.Group(); // stick, disc and bow: sinks a little as the gumdrop squashes
  rock.add(top);
  const stickMat = new THREE.MeshStandardMaterial({ color: '#fffaf2', roughness: 0.6, emissive: '#fff6ee', emissiveIntensity: 0.15 });
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(STICK.r, STICK.r, STICK.top - 0.08, 14, 1), stickMat);
  stick.position.set(STICK.x, 0.08 + (STICK.top - 0.08) / 2, 0);
  top.add(stick);

  const disc = new THREE.Mesh(buildDisc(), candyMaterial());
  disc.position.set(STICK.x, DISC.y, -0.01);
  top.add(disc);

  const bow = new THREE.Mesh(buildBow(), new THREE.MeshPhysicalMaterial({
    color: '#5fd0ae', roughness: 0.42, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.35,
    side: THREE.DoubleSide, emissive: '#5fd0ae', emissiveIntensity: 0.08, envMapIntensity: 0.6,
  }));
  bow.position.set(STICK.x, DISC.y - DISC.r1 - DISC.tube - 0.035, 0.045);
  top.add(bow);

  // contact shadow (does not rock)
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const g = c.getContext('2d');
  gauss(g, 128 + 14, 76, 112, 66, 0.22, '28,36,78', 0.5);
  gauss(g, 128 + 4, 80, 72, 44, 0.42, '22,28,64');
  gauss(g, 128, 80, 46, 28, 0.5, '16,20,48', 0.72);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(STICK.x + 0.08, 0.004, 0); shadow.renderOrder = -1; shadow.raycast = () => {};
  group.add(shadow);

  // springs: rocking angle (≈1.3 Hz, lightly damped) and gumdrop squash (≈3 Hz)
  const sp = { a: 0, v: 0, s: 1, sv: 0, rest: 0 };
  const WA = 2 * Math.PI * 1.3, WS = 2 * Math.PI * 3;
  const api = {
    group, rock, squash: 1,
    bump(amount, dir = Math.random() < 0.5 ? -1 : 1) {
      sp.v += dir * amount * 0.35;
      sp.sv -= amount * 0.9;
    },
    update(dt, { home = false, lean = 0 } = {}) {
      // the seahorse's weight leans it a touch toward the seahorse's side
      sp.rest += ((home ? -0.018 : 0) + lean - sp.rest) * Math.min(1, dt * 2);
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        sp.v += (-(sp.a - sp.rest) * WA * WA - sp.v * 2 * 0.12 * WA) * h; sp.a += sp.v * h;
        sp.sv += (-(sp.s - 1) * WS * WS - sp.sv * 2 * 0.3 * WS) * h; sp.s += sp.sv * h;
      }
      sp.a = THREE.MathUtils.clamp(sp.a, -0.16, 0.16);
      sp.s = THREE.MathUtils.clamp(sp.s, 0.82, 1.12);
      // rock about the base edge on the side it tips toward
      rock.position.set(STICK.x, 0, 0); rock.rotation.z = sp.a; rock.position.add(new THREE.Vector3(-STICK.x, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), sp.a));
      base.scale.set(1 / Math.sqrt(sp.s), sp.s, 1 / Math.sqrt(sp.s));
      top.position.y = -0.15 * (1 - sp.s);
      api.squash = sp.s;
      shadow.scale.set(1 + (1 - sp.s) * 1.2, 1, 1 + (1 - sp.s) * 1.2);
    },
    toWorld(local, out = new THREE.Vector3()) {
      top.updateMatrixWorld(true);
      return top.localToWorld(out.copy(local));
    },
    wrapAxis(y, scale) {
      const p = api.toWorld(new THREE.Vector3(STICK.x, y, 0));
      return { x: p.x, z: p.z, r: STICK.r * scale };
    },
  };
  return api;
}
