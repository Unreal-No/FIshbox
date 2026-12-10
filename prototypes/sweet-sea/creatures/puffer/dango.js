// dango.js: the pufferfish's home: a skewer of hanami dango (pink, white, green) lying on a little
// wooden plate. The puffer nestles on top of the dango like a fourth dumpling.
// Local frame: base of the plate at y=0, the home is ~1.2 wide. The puffer's centre sits at SEAT.
//
// makeDango(dangoMesh) → { group, squash, bump(amount), update(dt, { home, time, pufferPos? }) }
//   squash   1 = rest; index.js scales the seat height by it
//   bump(a)  a push from the puffer (≈0.7 landing, 1.4 launch, 2 click): the dumplings squish and
//            rock on the plate, then settle
import * as THREE from 'three';

export const SEAT = 0.78;
const PLATE_H = 0.07;
const BALL_Y = PLATE_H + 0.185;     // dango centre height
const YAW = 0.32;                   // the skewer lies at a slight angle on the plate

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// a shallow round wooden plate (lathe profile: foot, flat top with a soft raised rim), wood rings
// baked into vertex colours
function plateGeometry() {
  const R = 0.6;
  const prof = [
    [0.0, 0.0], [0.46, 0.0], [0.5, 0.012], [0.53, 0.03], [R - 0.02, PLATE_H * 0.55], [R, PLATE_H * 0.85],
    [R - 0.005, PLATE_H + 0.012], [R - 0.035, PLATE_H + 0.016], [R - 0.07, PLATE_H + 0.004], [R - 0.11, PLATE_H - 0.002],
    [0.3, PLATE_H - 0.004], [0.0, PLATE_H - 0.004],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve(prof);
  const g = new THREE.LatheGeometry(curve.getPoints(18), 44);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const a = new THREE.Color('#f0d3ab'), b = new THREE.Color('#e2bb8c'), rim = new THREE.Color('#e9c79b'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    const ring = 0.5 + 0.5 * Math.sin(r * 70 + Math.sin(Math.atan2(z, x) * 3) * 0.6);
    c.copy(a).lerp(b, 0.35 * ring * ring);
    if (y < PLATE_H - 0.01) c.lerp(rim, 0.6);
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function gauss(g, cx, cy, rx, ry, a, rgb, sigma = 0.55) {
  g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i <= 16; i++) { const x = i / 16; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / (sigma * sigma)) * (1 - x ** 4)).toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}
function shadowMesh(w, d, draw) {
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * d / w);
  draw(c.getContext('2d'), c.width, c.height);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1;
  return m;
}

export function makeDango(dangoMesh) {
  const group = new THREE.Group(); group.name = 'dango-home';
  const body = new THREE.Group();   // squashes; the shadows do not
  group.add(body);

  // plate
  const plate = new THREE.Mesh(plateGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, emissive: '#fff3e0', emissiveIntensity: 0.06 }));
  plate.scale.set(1, 1, 0.82);
  body.add(plate);

  // the dango and its skewer rock together on the plate
  const skewerGroup = new THREE.Group();
  skewerGroup.position.set(0, BALL_Y, -0.02);
  skewerGroup.rotation.y = YAW;
  body.add(skewerGroup);
  const ballMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.45,
    clearcoat: 0.18, clearcoatRoughness: 0.35, envMapIntensity: 0.6,
  });
  ballMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSq = uSq;
    // each dumpling squishes on its own a little (soft mochi under the puffer's weight)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSq;')
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        float bi = clamp(floor((position.x + 0.555) / 0.37), 0.0, 2.0);
        float cx = -0.37 + bi * 0.37;
        float sq = bi < 0.5 ? uSq.x : bi < 1.5 ? uSq.y : uSq.z;
        float yb = position.y + 0.19; // from the bottom of the ball
        transformed.y = -0.19 + yb * (1.0 - sq);
        transformed.xz = vec2(cx, 0.0) + (transformed.xz - vec2(cx, 0.0)) * (1.0 + sq * 0.55 * (1.0 - abs(position.y) / 0.19 * 0.5));
      `);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.1;');
  };
  const uSq = { value: new THREE.Vector3() };
  dangoMesh.material = ballMat;
  dangoMesh.position.set(0, 0, 0); dangoMesh.rotation.set(0, 0, 0); dangoMesh.scale.setScalar(1);
  skewerGroup.add(dangoMesh);
  // bamboo skewer: through all three, the handle end sticking out to the right
  const stickMat = new THREE.MeshStandardMaterial({ color: '#e6c58f', roughness: 0.6, emissive: '#e6c58f', emissiveIntensity: 0.08 });
  const stick = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 1.12, 3, 10), stickMat);
  stick.rotation.z = Math.PI / 2; stick.position.set(0.2, -0.01, 0);
  skewerGroup.add(stick);

  // contact shadow under the plate (penumbra pushed away from the upper-left key light)
  const shadow = shadowMesh(1.8, 1.4, (g, w, h) => {
    const u = w / 1.8;
    gauss(g, w / 2 + 0.12 * u, h / 2 - 0.06 * u, 0.85 * u, 0.62 * u, 0.22, '28,36,78', 0.5);
    gauss(g, w / 2 + 0.03 * u, h / 2, 0.66 * u, 0.5 * u, 0.4, '22,28,64', 0.6);
  });
  shadow.position.y = 0.003;
  group.add(shadow);
  // a soft shadow of the dango on the plate
  const plateShadow = shadowMesh(1.3, 0.6, (g, w, h) => gauss(g, w / 2 + 6, h / 2 + 2, w * 0.46, h * 0.42, 0.42, '120,70,40', 0.6));
  plateShadow.position.set(0.02, PLATE_H + 0.002, -0.0); plateShadow.rotation.z = YAW;
  body.add(plateShadow);
  // the puffer's own faint floor shadow while it swims low (update({pufferPos}))
  const pShadow = shadowMesh(1, 1, (g, w, h) => gauss(g, w / 2, h / 2, w / 2, h / 2, 0.6, '24,32,70', 0.5));
  pShadow.position.y = 0.003; pShadow.visible = false; pShadow.material.opacity = 0;
  group.add(pShadow);

  const sp = { s: 1, v: 0, rock: 0, rv: 0, b: [0, 0, 0], bv: [0, 0, 0], home: 0 };
  const W = 2 * Math.PI * 2.2, WR = 2 * Math.PI * 1.6, WB = 2 * Math.PI * 3.4;
  const tmp = new THREE.Vector3();
  const api = {
    group, squash: 1,
    bump(amount) {
      sp.v -= amount * 0.6;
      sp.rv += (Math.random() < 0.5 ? -1 : 1) * amount * 0.25;
      for (let i = 0; i < 3; i++) sp.bv[i] += amount * (i === 1 ? 1.2 : i === 2 ? 0.9 : 0.6);
    },
    update(dt, { home = false, pufferPos } = {}) {
      sp.home += ((home ? 1 : 0) - sp.home) * Math.min(1, dt * 3);
      const rest = 1 - 0.015 * sp.home;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        const acc = -(sp.s - rest) * W * W - sp.v * 2 * 0.35 * W;
        sp.v += acc * h; sp.s += sp.v * h;
        sp.rv += (-sp.rock * WR * WR - sp.rv * 2 * 0.25 * WR) * h; sp.rock += sp.rv * h;
        for (let i = 0; i < 3; i++) {
          // the middle and right dumplings carry the puffer: they settle a little lower
          const r = i === 0 ? 0 : 0.045 * sp.home * (i === 1 ? 1 : 0.7);
          sp.bv[i] += (-(sp.b[i] - r) * WB * WB - sp.bv[i] * 2 * 0.3 * WB - acc * 0.01) * h; sp.b[i] += sp.bv[i] * h;
        }
      }
      sp.s = THREE.MathUtils.clamp(sp.s, 0.8, 1.15);
      api.squash = sp.s;
      const side = 1 / Math.sqrt(sp.s);
      body.scale.set(side, sp.s, side);
      skewerGroup.rotation.x = THREE.MathUtils.clamp(sp.rock, -0.12, 0.12);
      uSq.value.set(...sp.b.map((x) => THREE.MathUtils.clamp(x, -0.12, 0.2)));
      const spread = 1 + (side - 1) * 1.4;
      shadow.scale.set(spread, 1, spread);

      if (pufferPos) {
        group.updateMatrixWorld();
        const l = group.worldToLocal(tmp.copy(pufferPos));
        const hgt = Math.max(0, l.y - 0.4);
        const op = 0.28 * Math.pow(Math.max(0, 1 - hgt / 2.6), 2) * (1 - sp.home);
        pShadow.material.opacity += (op - pShadow.material.opacity) * Math.min(1, dt * 8);
        pShadow.visible = pShadow.material.opacity > 0.004;
        const sc = 0.8 * (1 + hgt * 0.45);
        pShadow.scale.set(sc, sc * 0.8, 1);
        pShadow.position.set(l.x + 0.12 * hgt + 0.04, 0.003, l.z - 0.05);
      }
    },
    // how far the dumplings under the puffer have sunk (index.js lowers the seat by it)
    get sink() { return (sp.b[1] + sp.b[2]) * 0.5 * 0.38; },
  };
  void smooth;
  return api;
}
