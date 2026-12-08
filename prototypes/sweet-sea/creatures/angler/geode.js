// geode.js: the angler's home: a cracked-open sugar geode lying on the taskbar, a soft plum-lavender
// shell with a cream agate band and a pink sugar-druzy hollow, with clusters of rock-candy crystals
// growing out of the rim. The crystals glow softly from inside, a little brighter when the angler's
// lantern is near and like a nightlight, breathing with it, while it sleeps.
// Local frame: base at y=0, ~1.1 wide. The angler's centre sits at SEAT, nestled in the hollow.
//
// makeGeode(geodeMesh) → { group, squash, bump(amount), update(dt, { home, time, glow, anglerPos }) }
import * as THREE from 'three';

export const SEAT = 0.62;
const clamp = THREE.MathUtils.clamp;

// a rock-candy crystal: a hexagonal prism with a pointed tip, base at y=0, height 1, radius 1
// (faceted: flat normals). uv.y = 0 at the base .. 1 at the tip.
function crystalGeometry() {
  const prof = [[0.0, -0.15], [0.86, -0.15], [1.0, 0.0], [1.0, 0.72], [0.62, 0.9], [0.0, 1.0]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 6).toNonIndexed();
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, uv.getX(i), clamp(p.getY(i), 0, 1));
  g.computeVertexNormals();
  return g;
}

// rock-candy clusters growing up out of the rim on both sides of the angler, leaning outward:
// [x, y, z (base, sunk into the shell), lean out (rad), lean back (rad), length, radius, colour]
const CRYSTALS = [
  [-0.4, 0.36, -0.08, 0.42, -0.1, 0.42, 0.07, '#ff7fb6'],
  [-0.33, 0.4, -0.2, 0.2, -0.35, 0.34, 0.06, '#ffa866'],
  [-0.48, 0.26, 0.04, 0.75, 0.15, 0.27, 0.054, '#9a7cff'],
  [-0.24, 0.42, -0.26, 0.05, -0.5, 0.26, 0.05, '#6fd6b2'],
  [-0.36, 0.22, 0.2, 0.55, 0.6, 0.16, 0.04, '#ffd965'],
  [0.41, 0.36, -0.1, -0.38, -0.12, 0.4, 0.068, '#9a7cff'],
  [0.32, 0.4, -0.22, -0.16, -0.38, 0.32, 0.058, '#ff7fb6'],
  [0.49, 0.25, 0.03, -0.72, 0.12, 0.25, 0.05, '#ffd965'],
  [0.22, 0.42, -0.28, -0.04, -0.55, 0.25, 0.05, '#ffa866'],
  [0.37, 0.22, 0.2, -0.55, 0.6, 0.15, 0.038, '#6fd6b2'],
  [-0.05, 0.46, -0.3, 0.1, -0.6, 0.3, 0.06, '#ffa866'],
];
const BACK = -0.12; // the geode sits a little behind the angler's plane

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

export function makeGeode(geodeMesh) {
  const group = new THREE.Group(); group.name = 'geode-home';
  const body = new THREE.Group(); // squashes; the shadow does not
  group.add(body);
  const U = { uGlow: { value: 0.3 }, uTime: { value: 0 } };

  // the shell: soft and powdery, the druzy hollow sparkles and glows faintly (zone 2 = druzy)
  const shellMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, sheen: 0.5, sheenColor: new THREE.Color('#f4eaff'), sheenRoughness: 0.5, clearcoat: 0.15 });
  shellMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _zone; varying float vDruzy, vBand; varying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDruzy = step(1.5, _zone) * step(_zone, 2.5); vBand = step(0.5, _zone) * step(_zone, 1.5); vP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow, uTime; varying float vDruzy, vBand; varying vec3 vP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // the broken front lip: dark plum rock (not a pale bowl edge); inside it, sugar crystals:
          // raspberry-lilac facets, deeper toward the back of the hollow
          vec3 q = vP * 34.0, qi = floor(q), qf = fract(q); qf = qf * qf * (3.0 - 2.0 * qf);
          #define GH(o) fract(sin(dot(qi + o, vec3(12.9898, 78.233, 37.719))) * 43758.5453)
          float vn = mix(mix(mix(GH(vec3(0,0,0)), GH(vec3(1,0,0)), qf.x), mix(GH(vec3(0,1,0)), GH(vec3(1,1,0)), qf.x), qf.y),
                         mix(mix(GH(vec3(0,0,1)), GH(vec3(1,0,1)), qf.x), mix(GH(vec3(0,1,1)), GH(vec3(1,1,1)), qf.x), qf.y), qf.z);
          float lip = vBand;
          vec3 rock = mix(vec3(0.12, 0.06, 0.2), vec3(0.22, 0.12, 0.34), vn);
          vec3 sugar = mix(vec3(0.5, 0.17, 0.45), vec3(0.85, 0.55, 0.85), smoothstep(0.3, 0.8, vn));
          sugar *= 0.7 + 0.3 * smoothstep(0.0, 0.4, vP.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, sugar, vDruzy);
          diffuseColor.rgb = mix(diffuseColor.rgb, rock, clamp(lip, 0.0, 1.0));
        }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.sheenColor *= 1.0 - 0.85 * max(vBand, 0.5 * vDruzy);')
      // the room light lifts the dark rock toward lavender: hold the lip down so it reads as plum stone
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - 0.5 * vBand - 0.12 * vDruzy;\n#include <opaque_fragment>')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * 0.08;
        // sugar druzy: a warm inner glow and tiny twinkling grains
        float grain = fract(sin(dot(floor(vP * 90.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float tw = smoothstep(0.93, 1.0, grain) * (0.5 + 0.5 * sin(uTime * 2.0 + grain * 40.0));
        totalEmissiveRadiance += vDruzy * (diffuseColor.rgb * (0.06 + 0.3 * uGlow) + vec3(1.0, 0.95, 0.9) * tw * 0.5);`);
  };
  shellMat.customProgramCacheKey = () => 'angler-geode-2';
  geodeMesh.material = shellMat;
  geodeMesh.position.set(0, 0, 0); geodeMesh.rotation.set(0, 0, 0); geodeMesh.scale.setScalar(1);
  // the zone attribute may be named _zone or _ZONE depending on the loader
  if (!geodeMesh.geometry.attributes._zone) {
    const z = geodeMesh.geometry.attributes._ZONE;
    geodeMesh.geometry.setAttribute('_zone', z ?? new THREE.BufferAttribute(new Float32Array(geodeMesh.geometry.attributes.position.count), 1));
  }
  body.add(geodeMesh);
  geodeMesh.position.z = BACK;

  // rock-candy crystals (one instanced mesh)
  const cMat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.6 });
  cMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = uv.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow; varying float vH;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        // lit from within: brighter toward the tip, a frosty pale rim on each facet
        totalEmissiveRadiance += diffuseColor.rgb * (0.08 + uGlow * (0.15 + 0.7 * vH * vH));
        totalEmissiveRadiance += vec3(1.0, 0.95, 1.0) * 0.12 * pow(1.0 - facing, 3.0);`);
  };
  cMat.customProgramCacheKey = () => 'angler-crystal';
  const crystals = new THREE.InstancedMesh(crystalGeometry(), cMat, CRYSTALS.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  CRYSTALS.forEach(([x, y, z, out, back, h, r, col], i) => {
    q.setFromEuler(new THREE.Euler(back, 0, out, 'XZY')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.9)); // spun so the facets catch the light differently
    crystals.setMatrixAt(i, m4.compose(p.set(x, y, z), q, s.set(r, h, r)));
    crystals.setColorAt(i, new THREE.Color(col));
  });
  crystals.raycast = () => {};
  crystals.position.z = BACK;
  body.add(crystals);

  // contact shadow
  const shadow = shadowMesh(1.7, 1.2, (g, w, h) => {
    const u = w / 1.7;
    gauss(g, w / 2 + 0.1 * u, h / 2 - 0.05 * u, 0.8 * u, 0.52 * u, 0.22, '28,30,78', 0.5);
    gauss(g, w / 2 + 0.03 * u, h / 2, 0.6 * u, 0.42 * u, 0.42, '22,22,64', 0.6);
  });
  shadow.position.y = 0.003;
  group.add(shadow);
  // the angler's own faint floor shadow while it swims low
  const aShadow = shadowMesh(1, 1, (g, w, h) => gauss(g, w / 2, h / 2, w / 2, h / 2, 0.6, '24,26,70', 0.5));
  aShadow.position.y = 0.003; aShadow.visible = false; aShadow.material.opacity = 0;
  group.add(aShadow);

  const sp = { s: 1, v: 0, rock: 0, rv: 0, home: 0 };
  const W = 2 * Math.PI * 2.4, WR = 2 * Math.PI * 1.5;
  const tmp = new THREE.Vector3();
  const api = {
    group, squash: 1,
    bump(amount) {
      sp.v -= amount * 0.45;
      sp.rv += (Math.random() < 0.5 ? -1 : 1) * amount * 0.18;
    },
    update(dt, { home = false, time = 0, glow = 0.3, anglerPos } = {}) {
      sp.home += ((home ? 1 : 0) - sp.home) * Math.min(1, dt * 3);
      const rest = 1 - 0.012 * sp.home;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        sp.v += (-(sp.s - rest) * W * W - sp.v * 2 * 0.32 * W) * h; sp.s += sp.v * h;
        sp.rv += (-sp.rock * WR * WR - sp.rv * 2 * 0.3 * WR) * h; sp.rock += sp.rv * h;
      }
      sp.s = clamp(sp.s, 0.85, 1.1);
      api.squash = sp.s;
      const side = 1 / Math.sqrt(sp.s);
      body.scale.set(side, sp.s, side);
      body.rotation.z = clamp(sp.rock, -0.08, 0.08);
      shadow.scale.set(1 + (side - 1) * 1.4, 1, 1 + (side - 1) * 1.4);
      U.uGlow.value = glow; U.uTime.value = time;

      if (anglerPos) {
        group.updateMatrixWorld();
        const l = group.worldToLocal(tmp.copy(anglerPos));
        const hgt = Math.max(0, l.y - 0.4);
        const op = 0.26 * Math.pow(Math.max(0, 1 - hgt / 2.6), 2) * (1 - sp.home);
        aShadow.material.opacity += (op - aShadow.material.opacity) * Math.min(1, dt * 8);
        aShadow.visible = aShadow.material.opacity > 0.004;
        const sc = 0.8 * (1 + hgt * 0.45);
        aShadow.scale.set(sc, sc * 0.8, 1);
        aShadow.position.set(l.x + 0.12 * hgt + 0.04, 0.003, l.z - 0.05);
      }
    },
  };
  return api;
}
