// decor.js: paints the seabed props (candy corals, rock-candy crystals, ribbon-candy sea grass,
// sugar-pearl pebbles) into three small canvases, once per resize. The backdrop shader samples them,
// sways the grass layer and fogs each layer by its distance, so the props cost nothing per frame.
//
// paintDecor(canvases, view, theme) where view = { hw, hh, floorY, top, W, H }:
//   canvases.back  far props on the back sand (heavily fogged by the shader)
//   canvases.mid   near props: corals, crystals, shells; pebbles on the strip where homes stand
//   canvases.sway  sea grass / ribbon candy (the shader bends it with the current)
// Each canvas maps world x ∈ [-hw, hw] → [0, W] and world y ∈ [top, -hh] → [0, H].

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgba = (h, a = 1) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
const shade = (h, k) => { // k > 0 lighten toward white, k < 0 darken toward deep indigo
  const [r, g, b] = hex(h); const t = k > 0 ? [255, 255, 255] : [40, 36, 92]; const a = Math.abs(k);
  return `rgb(${Math.round(r + (t[0] - r) * a)},${Math.round(g + (t[1] - g) * a)},${Math.round(b + (t[2] - b) * a)})`;
};

export function paintDecor(canvases, view, theme) {
  const { hw, hh, floorY, top, W, H } = view;
  const u = W / (2 * hw); // px per world unit
  const X = (x) => (x + hw) * u;
  const Y = (y) => (top - y) * (H / (top + hh));
  const P = theme.palette;
  const R = rng(theme.seed);
  const pick = (a) => a[Math.floor(R() * a.length) % a.length];

  for (const c of Object.values(canvases)) { c.width = W; c.height = H; c.getContext('2d').clearRect(0, 0, W, H); }

  /* ---------- shapes ---------- */
  // branching candy coral: thick round strokes ending in gumdrop tips
  function coral(g, x, y, s, col) {
    const tips = [];
    const branch = (bx, by, ang, len, wid, d) => {
      const ex = bx + Math.sin(ang) * len, ey = by - Math.cos(ang) * len;
      const mx = (bx + ex) / 2 + Math.cos(ang) * len * 0.12, my = (by + ey) / 2;
      for (const [off, c2, w] of [[0.18, shade(col, -0.28), 1], [0, col, 0.86], [-0.22, shade(col, 0.45), 0.32]]) {
        g.strokeStyle = c2; g.lineWidth = wid * w; g.lineCap = 'round';
        g.beginPath(); g.moveTo(bx + off * wid, by); g.quadraticCurveTo(mx + off * wid, my, ex + off * wid, ey); g.stroke();
      }
      if (d <= 0) { tips.push([ex, ey, wid]); return; }
      const n = d > 1 ? 2 : 2 + (R() < 0.4);
      for (let i = 0; i < n; i++) branch(ex, ey, ang + (i - (n - 1) / 2) * (0.55 + R() * 0.3) + (R() - 0.5) * 0.2, len * (0.66 + R() * 0.12), wid * 0.74, d - 1);
    };
    const L = s * u;
    branch(X(x), Y(y), (R() - 0.5) * 0.25, L * 0.36, L * 0.16, 2 + (R() < 0.5));
    for (const [tx, ty, w] of tips) {
      const r = w * 0.75;
      const gr = g.createRadialGradient(tx - r * 0.35, ty - r * 0.4, r * 0.1, tx, ty, r);
      gr.addColorStop(0, shade(col, 0.7)); gr.addColorStop(0.6, shade(col, 0.2)); gr.addColorStop(1, shade(col, -0.15));
      g.fillStyle = gr; g.beginPath(); g.arc(tx, ty, r, 0, Math.PI * 2); g.fill();
    }
  }
  // rock-candy crystal cluster: faceted prisms fanning out of a base
  function crystals(g, x, y, s, cols) {
    const n = 3 + Math.floor(R() * 3);
    const list = [];
    for (let i = 0; i < n; i++) list.push({ a: (i / (n - 1 || 1) - 0.5) * 1.1 + (R() - 0.5) * 0.25, h: s * (0.45 + R() * 0.55) * (1 - Math.abs(i / (n - 1 || 1) - 0.5) * 0.6), w: s * (0.13 + R() * 0.06), c: pick(cols) });
    list.sort((p, q) => q.h - p.h); // tallest behind
    for (const k of list) {
      g.save(); g.translate(X(x) + Math.sin(k.a) * k.w * u * 0.6, Y(y)); g.rotate(k.a);
      const w = k.w * u, h = k.h * u;
      const pts = [[-w, 0], [-w, -h * 0.82], [0, -h], [w, -h * 0.82], [w, 0]];
      let gr = g.createLinearGradient(-w, 0, w, 0);
      gr.addColorStop(0, shade(k.c, 0.55)); gr.addColorStop(0.45, shade(k.c, 0.15)); gr.addColorStop(0.5, k.c); gr.addColorStop(1, shade(k.c, -0.3));
      g.fillStyle = gr; g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill();
      // facet edge and a glint
      g.strokeStyle = rgba('#ffffff', 0.45); g.lineWidth = Math.max(1, w * 0.12);
      g.beginPath(); g.moveTo(-w * 0.1, -h * 0.05); g.lineTo(-w * 0.1, -h * 0.9); g.stroke();
      gr = g.createRadialGradient(-w * 0.45, -h * 0.72, 0, -w * 0.45, -h * 0.72, w * 0.7);
      gr.addColorStop(0, rgba('#ffffff', 0.9)); gr.addColorStop(1, rgba('#ffffff', 0));
      g.fillStyle = gr; g.fillRect(-w, -h, w * 2, h * 0.6);
      g.restore();
    }
  }
  // soft rounded rock (a macaron-ish mound)
  function rock(g, x, y, w, h, col) {
    const cx = X(x), cy = Y(y), rw = w * u / 2, rh = h * u;
    const gr = g.createLinearGradient(cx - rw, cy - rh, cx + rw * 0.6, cy);
    gr.addColorStop(0, shade(col, 0.35)); gr.addColorStop(0.55, col); gr.addColorStop(1, shade(col, -0.35));
    g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, rw, rh, 0, Math.PI, 0); g.closePath(); g.fill();
  }
  // a sugar pearl (glossy round candy)
  function pearl(g, x, y, r, col) {
    const cx = X(x), cy = Y(y) - r * u * 0.7, rr = r * u;
    g.fillStyle = rgba('#20184a', 0.22); g.beginPath(); g.ellipse(cx + rr * 0.15, Y(y), rr * 1.05, rr * 0.35, 0, 0, Math.PI * 2); g.fill();
    const gr = g.createRadialGradient(cx - rr * 0.35, cy - rr * 0.4, rr * 0.05, cx, cy, rr);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, shade(col, 0.25)); gr.addColorStop(1, shade(col, -0.25));
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
  }
  // scallop shell, pastel fan with ridges
  function shell(g, x, y, s, col) {
    const cx = X(x), cy = Y(y), r = s * u;
    const gr = g.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    gr.addColorStop(0, shade(col, -0.15)); gr.addColorStop(1, shade(col, 0.45));
    g.fillStyle = gr; g.beginPath(); g.moveTo(cx, cy);
    for (let i = 0; i <= 10; i++) { const a = Math.PI + (i / 10) * Math.PI; const rr = r * (0.92 + 0.08 * Math.cos(i * Math.PI)); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8); }
    g.closePath(); g.fill();
    g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = Math.max(1, r * 0.06);
    for (let i = 1; i < 6; i++) { const a = Math.PI + (i / 6) * Math.PI; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.68); g.stroke(); }
  }
  // ribbon-candy sea grass: a tapering wavy ribbon with a pale centre stripe
  function ribbon(g, x, y, h, wid, col, phase) {
    const n = 24, L = [], Rr = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, yy = y + t * h, xx = x + Math.sin(t * 5 + phase) * 0.12 * t * h + t * t * 0.15 * Math.sin(phase);
      const w = wid * (1 - t * 0.6);
      const tw = 0.35 + 0.65 * Math.abs(Math.cos(t * 6 + phase)); // the ribbon twisting: width breathes
      L.push([X(xx - w * tw * 0.5), Y(yy)]); Rr.push([X(xx + w * tw * 0.5), Y(yy)]);
    }
    const gr = g.createLinearGradient(0, Y(y), 0, Y(y + h));
    gr.addColorStop(0, shade(col, -0.3)); gr.addColorStop(1, shade(col, 0.25));
    g.fillStyle = gr; g.beginPath(); L.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    for (let i = Rr.length - 1; i >= 0; i--) g.lineTo(Rr[i][0], Rr[i][1]); g.closePath(); g.fill();
    g.strokeStyle = rgba('#ffffff', 0.55); g.lineWidth = Math.max(1, wid * u * 0.18); g.lineCap = 'round';
    g.beginPath(); for (let i = 0; i <= n - 2; i++) { const px = (L[i][0] + Rr[i][0]) / 2, py = L[i][1]; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
  }
  // tall far-off spire / coral tower silhouette (painted pale; the shader fogs it into the water)
  function spire(g, x, y, w, h, col) {
    const cx = X(x), by = Y(y), tw = w * u, th = h * u;
    const gr = g.createLinearGradient(cx - tw, 0, cx + tw, 0);
    gr.addColorStop(0, shade(col, 0.3)); gr.addColorStop(1, shade(col, -0.2));
    g.fillStyle = gr; g.beginPath(); g.moveTo(cx - tw, by);
    g.bezierCurveTo(cx - tw * 0.9, by - th * 0.5, cx - tw * 0.35, by - th * 0.8, cx - tw * 0.12, by - th);
    g.quadraticCurveTo(cx, by - th * 1.04, cx + tw * 0.14, by - th);
    g.bezierCurveTo(cx + tw * 0.4, by - th * 0.7, cx + tw * 0.85, by - th * 0.45, cx + tw, by); g.closePath(); g.fill();
    // a couple of round coral bumps
    for (let i = 0; i < 3; i++) { const t = 0.3 + i * 0.22; g.beginPath(); g.arc(cx + (i % 2 ? 1 : -1) * tw * (0.55 - t * 0.35), by - th * t, tw * 0.28, 0, Math.PI * 2); g.fill(); }
  }

  /* ---------- layout ---------- */
  const span = 2 * hw;
  const gb = canvases.back.getContext('2d'), gm = canvases.mid.getContext('2d'), gs = canvases.sway.getContext('2d');
  const back = floorY + theme.backLift; // where the far props stand on the back sand

  // far: spires, big crystal clusters and coral heads, spread evenly with jitter
  const nBack = Math.max(4, Math.round(span / 3.2));
  for (let i = 0; i < nBack; i++) {
    const x = -hw + (i + 0.2 + R() * 0.6) * span / nBack;
    const r = R();
    if (r < 0.35) spire(gb, x, back + 0.05, 0.5 + R() * 0.4, 1.6 + R() * 1.6, pick(P.far));
    else if (r < 0.65) crystals(gb, x, back + 0.05, 1.2 + R() * 0.9, P.crystal);
    else coral(gb, x, back + 0.05, 1.4 + R() * 1.0, pick(P.far));
    if (R() < 0.6) rock(gb, x + (R() - 0.5) * 1.6, back, 1.4 + R() * 1.4, 0.35 + R() * 0.4, pick(P.rock));
  }

  // near: corals and crystals on the sand just behind the home row (homes stand in front of these)
  const nMid = Math.max(5, Math.round(span / 2.1));
  for (let i = 0; i < nMid; i++) {
    const x = -hw + (i + 0.15 + R() * 0.7) * span / nMid;
    const y = floorY + 0.12 + R() * 0.18;
    const r = R();
    if (r < 0.4) coral(gm, x, y, (0.7 + R() * 0.6) * theme.midScale, pick(P.coral));
    else if (r < 0.75) crystals(gm, x, y, (0.55 + R() * 0.45) * theme.midScale, P.crystal);
    else rock(gm, x, y, 0.9 + R() * 0.8, 0.28 + R() * 0.25, pick(P.rock));
    if (R() < 0.5) pearl(gm, x + 0.4 + R() * 0.4, y - 0.02, 0.06 + R() * 0.05, pick(P.pearl));
    if (R() < 0.3) shell(gm, x - 0.5 - R() * 0.3, y - 0.03, 0.14 + R() * 0.06, pick(P.pearl));
  }
  // the strip where homes stand: only low sugar pearls and shells (keeps the ground flat and clean)
  const strip = floorY - (-hh);
  const nPebble = Math.round(span * theme.pebbles);
  for (let i = 0; i < nPebble; i++) {
    const x = -hw + R() * span, y = floorY - strip * (0.25 + R() * 0.7);
    if (R() < 0.82) pearl(gm, x, y, 0.035 + R() * 0.045, pick(P.pearl));
    else shell(gm, x, y, 0.09 + R() * 0.05, pick(P.pearl));
  }

  // sway: sea-grass clumps (far ones thinner, near ones from the back sand edge)
  const nGrass = Math.max(6, Math.round(span / 1.6));
  for (let i = 0; i < nGrass; i++) {
    const x = -hw + (i + R()) * span / nGrass;
    const col = pick(P.grass);
    const k = 2 + Math.floor(R() * 3);
    for (let j = 0; j < k; j++) ribbon(gs, x + (j - k / 2) * 0.12 + (R() - 0.5) * 0.1, floorY + 0.15 + R() * 0.15, (0.8 + R() * 1.3) * theme.grassScale, 0.2 + R() * 0.08, col, R() * 6.28);
  }
}
