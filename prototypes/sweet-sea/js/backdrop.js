// backdrop.js: optional painted worlds behind the creatures (owner: backdrop designer).
// The real desktop app is a transparent overlay, so mode 'none' must draw nothing. Other modes
// render an opaque underwater scene behind everything (an "aquarium mode" / screensaver look).
//
// API (used by main.js):
//   makeBackdrop({ THREE, scene, renderer, camera }) → {
//     modes: [{ id, label }]          // extra background choices shown in the dock (Thai labels)
//     setMode(id)                     // 'none' or one of modes[].id
//     update(dt, { time, hw, hh, floorY, pointer })   // every frame; hw/hh: half screen in world units
//   }
// The camera looks down -Z from z=20 at the z=0 plane where creatures swim; the backdrop should sit
// behind them (negative z, or a full-screen pass drawn first) and never intercept clicks.
//
// How it is built (2 draw calls, ~300 points, no post-processing):
//   1. a full-screen quad in clip space (SEA_FRAG): water gradient, god rays, caustics, far
//      silhouettes, a whale, the sugar-sand seabed and the painted props from decor.js
//   2. one THREE.Points cloud (MOTE_*): marine snow, glowing plankton, bubble streams
// Both are opaque-queue objects with renderOrder far below everything, depthTest/depthWrite off, so
// they are drawn first and every creature, home and effect lands on top. They are not in any pick
// list, so clicks never hit them. In mode 'none' the group is hidden and update() returns at once.
import { SEA_VERT, SEA_FRAG, MOTE_VERT, MOTE_FRAG } from './backdrop/shaders.js';
import { paintDecor } from './backdrop/decor.js';

// palettes are sRGB (the shaders write straight to the screen)
const THEMES = {
  deep: {
    label: 'ใต้ทะเลลึก', seed: 7,
    water: { top: '#5cc0cc', mid: '#2f7fa6', deep: '#22457f', bottom: '#1b2a5e' },
    ray: '#bff3f4', glow: '#6fd8e2', sandFar: '#46579a', sandNear: '#aca5d6',
    k: { rays: 0.16, caustic: 0.75, sil: 1, whale: 0.7, vignette: 0.42, fogBack: 0.72, fogMid: 0.24, fogSway: 0.45, sunX: -0.3, sandLift: 0.42 },
    backLift: 0.42, midScale: 1, grassScale: 1, pebbles: 2.2,
    motes: { snow: 210, plankton: 32, bubbles: 54 },
    palette: {
      coral: ['#ff9fc4', '#ffb69a', '#d7a6ff', '#ff8fb1'],
      crystal: ['#c9b8ff', '#a8ecff', '#ffc4e1', '#b9f3d0'],
      rock: ['#7f7fb8', '#8f86c0', '#6f7fb0'],
      pearl: ['#ffd1e4', '#d9ccff', '#c4f1ff', '#fff0b8', '#c9f5dc'],
      grass: ['#8fe3c8', '#ff9fc4', '#b7a6ff', '#7fd7e8'],
      far: ['#9a8fd0', '#7f9bd0', '#b58fc8'],
    },
  },
  reef: {
    label: 'แนวปะการังขนม', seed: 21,
    water: { top: '#86dcdf', mid: '#4fb3cc', deep: '#3685b6', bottom: '#2f679e' },
    ray: '#fff6dc', glow: '#9fe9e6', sandFar: '#6aa0c4', sandNear: '#c7b8d6',
    k: { rays: 0.15, caustic: 0.7, sil: 0.8, whale: 0, vignette: 0.3, fogBack: 0.45, fogMid: 0.12, fogSway: 0.22, sunX: 0.25, sandLift: 0.5 },
    backLift: 0.5, midScale: 1.25, grassScale: 0.9, pebbles: 3,
    motes: { snow: 90, plankton: 20, bubbles: 42 },
    palette: {
      coral: ['#ff8fb1', '#ffb07a', '#ff9fd6', '#ffd27a', '#c99bff'],
      crystal: ['#ffc4e1', '#b9f3d0', '#fff0a8', '#a8ecff'],
      rock: ['#b7a6d6', '#c6b2d8', '#a8b8d8'],
      pearl: ['#ffd1e4', '#d9ccff', '#c4f1ff', '#fff0b8', '#c9f5dc'],
      grass: ['#7fe0b4', '#ffb3c7', '#9fe7ff', '#c9b8ff'],
      far: ['#c9a6e0', '#a6b8f0', '#f0b0cc'],
    },
  },
};

export function makeBackdrop({ THREE, scene, renderer }) {
  const group = new THREE.Group(); group.name = 'backdrop'; group.visible = false;
  scene.add(group);
  let mode = 'none', theme = null, built = false;
  let sea, motes, seaU, moteU, decor, decorKey = '', pendingKey = '', pendingAt = 0, ease = 0;
  const col = (h) => new THREE.Color().setRGB(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

  function build() {
    built = true;
    const tex = () => {
      const c = document.createElement('canvas'); c.width = c.height = 4;
      const t = new THREE.CanvasTexture(c);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.premultiplyAlpha = false;
      return { c, t };
    };
    decor = { back: tex(), mid: tex(), sway: tex() };
    seaU = {
      uTime: { value: 0 }, uHW: { value: 1 }, uHH: { value: 1 }, uFloor: { value: -1 }, uTop: { value: 0 }, uAspectFix: { value: 1 },
      uPointer: { value: new THREE.Vector3() },
      uBack: { value: decor.back.t }, uMid: { value: decor.mid.t }, uSway: { value: decor.sway.t },
    };
    for (const k of ['cTop', 'cMid', 'cDeep', 'cBottom', 'cRay', 'cSandFar', 'cSandNear', 'cGlow']) seaU[k] = { value: new THREE.Color() };
    for (const k of ['kRays', 'kCaustic', 'kSil', 'kWhale', 'kVignette', 'kFogBack', 'kFogMid', 'kFogSway', 'kSunX', 'kSandLift']) seaU[k] = { value: 0 };
    const seaMat = new THREE.ShaderMaterial({ vertexShader: SEA_VERT, fragmentShader: SEA_FRAG, uniforms: seaU, depthTest: false, depthWrite: false });
    sea = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), seaMat);
    sea.frustumCulled = false; sea.renderOrder = -1000; sea.raycast = () => {};

    moteU = { uTime: seaU.uTime, uHW: seaU.uHW, uHH: seaU.uHH, uFloor: seaU.uFloor, uPointer: seaU.uPointer, uPxPerUnit: { value: 100 } };
    const moteMat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, uniforms: moteU, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    motes = new THREE.Points(new THREE.BufferGeometry(), moteMat);
    motes.frustumCulled = false; motes.renderOrder = -999; motes.raycast = () => {};
    group.add(sea, motes);
  }

  function applyTheme(th) {
    theme = th;
    const W = th.water;
    [['cTop', W.top], ['cMid', W.mid], ['cDeep', W.deep], ['cBottom', W.bottom], ['cRay', th.ray], ['cGlow', th.glow], ['cSandFar', th.sandFar], ['cSandNear', th.sandNear]]
      .forEach(([k, h]) => seaU[k].value.copy(col(h)));
    for (const [k, v] of Object.entries(th.k)) seaU['k' + k[0].toUpperCase() + k.slice(1)].value = v;
    // motes: [x0, y0, layer, kind + rand]
    const n = th.motes.snow + th.motes.plankton + th.motes.bubbles;
    const seed = new Float32Array(n * 4);
    let i = 0, s = th.seed * 9973;
    const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const put = (count, kind) => { for (let j = 0; j < count; j++, i++) seed.set([R(), R(), Math.floor(R() * 3), kind + Math.min(0.999, R())], i * 4); };
    put(th.motes.snow, 0); put(th.motes.plankton, 1);
    for (let j = 0; j < th.motes.bubbles; j++, i++) seed.set([Math.floor(j / (th.motes.bubbles / 3)) / 3 + 0.01, (j % (th.motes.bubbles / 3)) / (th.motes.bubbles / 3) + R() * 0.02, 1, 2 + Math.min(0.999, R())], i * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    motes.geometry.dispose(); motes.geometry = g;
    decorKey = '';
  }

  function repaint(hw, hh, floorY) {
    const top = floorY + 3.8;
    const pr = Math.min(renderer.getPixelRatio(), 1.5);
    const W = Math.min(2560, Math.round(innerWidth * pr));
    const H = Math.max(8, Math.round(((top + hh) / (2 * hh)) * innerHeight * pr));
    paintDecor({ back: decor.back.c, mid: decor.mid.c, sway: decor.sway.c }, { hw, hh, floorY, top, W, H }, theme);
    for (const d of Object.values(decor)) { d.t.dispose(); d.t.image = d.c; d.t.needsUpdate = true; }
    seaU.uTop.value = top;
  }

  return {
    modes: Object.entries(THEMES).map(([id, t]) => ({ id, label: t.label })),
    setMode(id) {
      mode = THEMES[id] ? id : 'none';
      group.visible = mode !== 'none';
      if (mode === 'none') return;
      if (!built) build();
      if (theme !== THEMES[mode]) applyTheme(THEMES[mode]);
    },
    update(dt, { time, hw, hh, floorY, pointer }) {
      if (mode === 'none') return;
      seaU.uTime.value = time;
      seaU.uHW.value = hw; seaU.uHH.value = hh; seaU.uFloor.value = floorY;
      seaU.uAspectFix.value = hw / hh;
      moteU.uPxPerUnit.value = (innerHeight * renderer.getPixelRatio()) / (2 * hh);
      // ease the pointer in/out so plankton glide rather than jump
      ease += ((pointer?.active ? 1 : 0) - ease) * Math.min(1, dt * 3);
      const P = seaU.uPointer.value;
      if (pointer?.active) { P.x += (pointer.pos.x - P.x) * Math.min(1, dt * 6); P.y += (pointer.pos.y - P.y) * Math.min(1, dt * 6); }
      P.z = ease;
      // repaint the props when the screen shape changes (debounced while a resize is dragging)
      const key = `${hw.toFixed(3)}|${hh.toFixed(3)}|${floorY.toFixed(3)}|${innerWidth}x${innerHeight}`;
      if (key !== decorKey) {
        if (key !== pendingKey) { pendingKey = key; pendingAt = performance.now(); }
        if (!decorKey || performance.now() - pendingAt > 180) { repaint(hw, hh, floorY); decorKey = key; }
      }
    },
  };
}
