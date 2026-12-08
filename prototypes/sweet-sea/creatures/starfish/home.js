// home.js: the starfish's home, a pastel mint ceramic cookie jar on a paper doily. The lid has been
// pushed off and leans against the jar's side; the starfish sits in the open mouth with its lower
// arms inside and its side arms resting on the rim. When it is out you can see the iced cookies
// still in the jar, and one more lies on the doily.
// The jar is springy: a bump (the starfish hopping out or in, a click) squashes it and rocks the
// leaning lid, and both settle softly.
//
// API
//   makeHome(cookieGeo) → { group, pick, seat(out) → world point for the star's centre, bump(a),
//                           update(dt, {home}) }
import * as THREE from 'three';
import { PALETTE, tintedMaterial, canvasTexture, shadowMesh, gauss } from './materials.js';

export const JAR = { x: -0.07, h: 0.54, seatY: 0.62 };

function heart(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.35);
  g.bezierCurveTo(x - s * 0.1, y + s * 0.1, x - s * 0.55, y + s * 0.05, x - s * 0.5, y - s * 0.25);
  g.bezierCurveTo(x - s * 0.45, y - s * 0.55, x - s * 0.08, y - s * 0.55, x, y - s * 0.28);
  g.bezierCurveTo(x + s * 0.08, y - s * 0.55, x + s * 0.45, y - s * 0.55, x + s * 0.5, y - s * 0.25);
  g.bezierCurveTo(x + s * 0.55, y + s * 0.05, x + s * 0.1, y + s * 0.1, x, y + s * 0.35);
  g.closePath();
}

function jarTexture() {
  return canvasTexture(1024, 256, (g, w, h) => {
    // v = 0 at the bottom of the canvas (flipY): draw with y = h * (1 - v)
    const Y = (v) => h * (1 - v);
    const base = g.createLinearGradient(0, Y(0), 0, Y(1));
    base.addColorStop(0, '#93d8c4'); base.addColorStop(0.5, PALETTE.jar); base.addColorStop(1, '#c8f1e4');
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    // pink glaze band with a white scalloped edge around the shoulder
    g.fillStyle = PALETTE.jarBand; g.fillRect(0, Y(0.86), w, Y(0.72) - Y(0.86));
    g.fillStyle = '#fffaf6';
    for (let x = 0; x <= w; x += 32) { g.beginPath(); g.arc(x + 16, Y(0.72), 13, 0, Math.PI); g.fill(); }
    g.fillRect(0, Y(0.735), w, 4);
    g.fillStyle = '#ffffff';
    for (let x = 0; x <= w; x += 32) { g.beginPath(); g.arc(x, Y(0.79), 3.2, 0, Math.PI * 2); g.fill(); }
    // polka dots on the belly (not behind the heart)
    g.fillStyle = 'rgba(255,255,255,0.92)';
    for (let row = 0; row < 4; row++) for (let x = (row % 2) * 36; x < w + 40; x += 72) {
      const v = 0.14 + row * 0.13, px = x;
      if (Math.abs(px - w / 2) < 95 && v > 0.2 && v < 0.62) continue;
      g.beginPath(); g.arc(px, Y(v), 9, 0, Math.PI * 2); g.fill();
    }
    // a pink heart label in front
    g.save(); g.translate(w / 2, Y(0.42)); g.scale(0.5, 1);
    heart(g, 0, 0, 120); g.fillStyle = '#ffffff'; g.fill();
    heart(g, 0, 0, 100); g.fillStyle = '#ff9fbb'; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.ellipse(-22, -12, 9, 6, -0.5, 0, Math.PI * 2); g.fill();
    g.restore();
  });
}

function doilyTexture() {
  return canvasTexture(256, 256, (g, w) => {
    const c = w / 2, R = w * 0.49;
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i <= 360; i++) { const a = i / 360 * Math.PI * 2, r = R * (0.93 + 0.07 * Math.abs(Math.cos(a * 12))); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
    g.fill();
    // lace holes
    g.globalCompositeOperation = 'destination-out';
    for (const [rr, n, s] of [[0.84, 24, 5], [0.72, 24, 3.5], [0.62, 16, 4]]) for (let i = 0; i < n; i++) {
      const a = (i + (rr === 0.72 ? 0.5 : 0)) / n * Math.PI * 2; g.beginPath(); g.arc(c + Math.cos(a) * R * rr, c + Math.sin(a) * R * rr, s, 0, Math.PI * 2); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(235,215,225,0.9)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(c, c, R * 0.55, 0, Math.PI * 2); g.stroke();
  });
}

export function makeHome(cookieGeo) {
  const group = new THREE.Group(); group.name = 'starfish-home';
  const jarG = new THREE.Group(); jarG.position.x = JAR.x; group.add(jarG);

  /* the jar: a lathe with a rolled lip, hollow inside */
  const P = [[0, 0.0], [0.24, 0.0], [0.285, 0.01], [0.31, 0.04], [0.345, 0.1], [0.37, 0.18], [0.378, 0.25], [0.37, 0.32], [0.345, 0.38], [0.31, 0.425],
    [0.285, 0.455], [0.278, 0.48], [0.285, 0.5], [0.302, 0.513], [0.31, 0.527], [0.303, 0.541], [0.285, 0.545], [0.266, 0.535], [0.255, 0.51], [0.252, 0.47],
    [0.27, 0.43], [0.32, 0.36], [0.335, 0.25], [0.31, 0.12], [0.2, 0.06], [0, 0.055]];
  const jarGeo = new THREE.LatheGeometry(P.map(([r, y]) => new THREE.Vector2(r, y)), 72, Math.PI);
  const uv = jarGeo.attributes.uv, pos = jarGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getY(i) / JAR.h);
  const jarMat = new THREE.MeshPhysicalMaterial({ map: jarTexture(), roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.18, envMapIntensity: 0.8, emissive: '#ffffff', emissiveIntensity: 0.06, side: THREE.DoubleSide });
  jarMat.onBeforeCompile = (sh) => { // the same soft self-light as the creatures, so the jar keeps its pastel on the dark sea
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.12;');
  };
  const jar = new THREE.Mesh(jarGeo, jarMat); jar.name = 'jar';
  jarG.add(jar);

  /* the lid, leaning on the jar's right side */
  const LP = [[0, 0.125], [0.03, 0.123], [0.042, 0.105], [0.03, 0.088], [0.035, 0.075], [0.12, 0.066], [0.22, 0.05], [0.29, 0.03], [0.312, 0.018], [0.31, 0.004], [0.29, 0.0], [0.27, -0.02], [0.255, -0.022], [0.255, 0.0], [0, 0.0]];
  const lidGeo = new THREE.LatheGeometry(LP.map(([r, y]) => new THREE.Vector2(r, y)), 56);
  const lc = [], lp = lidGeo.attributes.position, mint = new THREE.Color(PALETTE.jar), pink = new THREE.Color('#ff9fbb'), band = new THREE.Color(PALETTE.jarBand), cc = new THREE.Color();
  for (let i = 0; i < lp.count; i++) {
    const r = Math.hypot(lp.getX(i), lp.getZ(i)), y = lp.getY(i);
    if (y > 0.07 && r < 0.05) cc.copy(pink); else if (r > 0.27 && y > 0.0) cc.copy(band); else cc.copy(mint);
    lc.push(cc.r, cc.g, cc.b);
  }
  lidGeo.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  const lidMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.18, envMapIntensity: 0.8, emissive: '#ffffff', emissiveIntensity: 0.06 });
  lidMat.onBeforeCompile = jarMat.onBeforeCompile;
  const lid = new THREE.Mesh(lidGeo, lidMat); lid.name = 'lid';
  const LID_TILT = -1.25; // standing on its rim, knob outward, leaning back onto the jar
  const lidPivot = new THREE.Group(); // on the floor, where the lid's rim touches it
  lidPivot.position.set(0.36, 0, -0.05); // tucked in against the jar so the home stays within its slot
  lidPivot.rotation.set(0, -0.78, 0);
  lidPivot.add(lid);
  function placeLid(tilt) { // keep the rim point (0.31, 0, 0) on the pivot
    lid.rotation.set(0, 0, tilt);
    lid.position.set(-0.31 * Math.cos(tilt), -0.31 * Math.sin(tilt), 0).add(new THREE.Vector3(0, 0.006, 0));
  }
  placeLid(LID_TILT);
  group.add(lidPivot);

  /* iced mini cookies: two in the jar's mouth, one on the doily */
  const cmat = tintedMaterial({ zoneMix: [0, 1, 0, 0] });
  const cookies = new THREE.InstancedMesh(cookieGeo, cmat, 4); cookies.name = 'cookies';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  [[JAR.x - 0.08, 0.44, 0.03, 0.7, 0, 0.35, 1.0, '#cdb6ff'], [JAR.x + 0.1, 0.43, -0.06, 0.5, 0.4, -0.45, 1.0, '#ffe48a'], [-0.3, 0.0, 0.36, 0, 0.6, 0, 0.95, '#ffb4c8'], [-0.35, 0.06, 0.27, -0.9, 0.3, 0.1, 0.95, '#a8ecd4']]
    .forEach(([x, y, z, rx, ry, rz, s, col], i) => {
      cookies.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(s, s, s)));
      cookies.setColorAt(i, new THREE.Color(col));
    });
  group.add(cookies);

  /* the doily and the shadow */
  const doily = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), new THREE.MeshStandardMaterial({ map: doilyTexture(), transparent: true, roughness: 0.9, emissive: '#ffffff', emissiveIntensity: 0.12, alphaTest: 0.02 }));
  doily.rotation.x = -Math.PI / 2; doily.position.set(-0.02, 0.003, 0.02); doily.name = 'doily';
  group.add(doily);
  const shadow = shadowMesh(1.6, 1.0, (g, w, h) => {
    const u = w / 1.6;
    gauss(g, w / 2 + 0.06 * u, h / 2 - 0.05 * u, 0.62 * u, 0.4 * u, 0.26, '28,36,78', 0.5);
    gauss(g, w / 2, h / 2, 0.46 * u, 0.3 * u, 0.42, '22,28,64', 0.6);
  });
  shadow.position.y = 0.002;
  group.add(shadow);

  // springs: the jar squashes; the leaning lid rocks on its rim
  const sq = { s: 1, v: 0 }, rock = { a: 0, v: 0 };
  const W0 = 2 * Math.PI * 2.6, WL = 2 * Math.PI * 1.8;
  const seatL = new THREE.Vector3();

  return {
    group, pick: group,
    seat(out) { group.updateMatrixWorld(); return out.copy(seatL.set(JAR.x, JAR.seatY * sq.s, 0)).applyMatrix4(group.matrixWorld); },
    bump(a) { sq.v -= a * 0.8; rock.v += a * (Math.random() < 0.5 ? -0.5 : 0.5); },
    update(dt, { home = false } = {}) {
      const rest = home ? 0.99 : 1;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        sq.v += (-(sq.s - rest) * W0 * W0 - sq.v * 2 * 0.3 * W0) * h; sq.s += sq.v * h;
        rock.v += (-rock.a * WL * WL - rock.v * 2 * 0.18 * WL) * h; rock.a += rock.v * h;
      }
      sq.s = THREE.MathUtils.clamp(sq.s, 0.88, 1.1); rock.a = THREE.MathUtils.clamp(rock.a, -0.12, 0.12);
      jarG.scale.set(1 / Math.sqrt(sq.s), sq.s, 1 / Math.sqrt(sq.s));
      placeLid(LID_TILT + rock.a);
    },
  };
}
