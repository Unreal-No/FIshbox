// Review capture for agents: serves this draft, routes three.js to the local copy (the CDN is
// blocked in the sandbox), steps the simulation deterministically and saves screenshots.
// usage (from the repo root): node prototypes/jelly-cupcake-draft/tools/capture.cjs <outDir> [scenario]
//   scenario: tour (default) | idle | close | cup | sleep | stress   — see SCENARIOS below
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
// three.js from the repo's forge tool; a git worktree has no node_modules, so fall back to the main checkout
const THREE_DIR = [path.resolve(__dirname, '../../../tools/forge/node_modules/three'), '/home/user/FIshbox/tools/forge/node_modules/three']
  .filter((d) => fs.existsSync(d)).map((d) => fs.realpathSync(d))[0];
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const out = path.resolve(process.argv[2] ?? 'capture-out');
const scenario = process.argv[3] ?? 'tour';
fs.mkdirSync(out, { recursive: true });

const SCENARIOS = {
  // full behaviour loop at screen scale
  tour: [
    ['0-home', 'jellyDraft.step(0.3)'],
    ['1-launch', 'jellyDraft.launch(); jellyDraft.step(0.35)'],
    ['2-swim', 'jellyDraft.step(4)'],
    ['3-swim', 'jellyDraft.step(3.3)'],
    ['4-chase', 'jellyDraft.dropSugar(-3, 2.5); jellyDraft.step(2.5)'],
    ['5-return', 'jellyDraft.goHome(); jellyDraft.step(10)'],
  ],
  // the jelly sitting at home over ~6 s (breathing, blinking, idle moods)
  idle: [0, 1, 2, 3, 4, 5].map((i) => [`idle-${i}`, 'jellyDraft.step(1)']),
  // left alone at home (auto off): drowsy, then asleep with the lids closed
  sleep: [['sleep-0', "document.getElementById('auto').click(); jellyDraft.step(1)"], ['sleep-12', 'jellyDraft.step(11)'], ['sleep-40', 'jellyDraft.step(28)']],
  // stress: 25 rapid clicks on the swimming jelly, then 'home' pressed during the launch crouch
  stress: [
    ['st-spam', 'jellyDraft.launch(); jellyDraft.step(3); for (let i = 0; i < 25; i++) { jellyDraft.happy(); jellyDraft.step(0.05); }'],
    ['st-after', 'jellyDraft.step(2)'],
    ['st-crouch-home', 'jellyDraft.goHome(); jellyDraft.step(12); jellyDraft.launch(); jellyDraft.step(0.15); jellyDraft.goHome(); jellyDraft.step(1)'],
  ],
  // cupcake close-ups: jelly at home, then the empty cupcake while the jelly is away
  cup: [['cup-home', 'jellyDraft.step(0.5)'], ['cup-away', 'jellyDraft.launch(); jellyDraft.step(3)'], ['cup-land', 'jellyDraft.goHome(); jellyDraft.step(12)']],
  // close-ups: camera follows the jelly through one swim pulse cycle (8 frames, 0.2 s apart)
  close: [['c-launch', 'jellyDraft.launch(); jellyDraft.step(2)'], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`c-${i}`, 'jellyDraft.step(0.2)'])],
};

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
server.listen(0, async () => {
  const port = server.address().port;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, (r) => {
    const rel = r.request().url().replace(/^.*three@[^/]+\//, '');
    r.fulfill({ path: path.join(THREE_DIR, rel), contentType: 'application/javascript' });
  });
  await p.goto(`http://localhost:${port}/?manual`);
  await p.waitForFunction(() => window.jellyDraft, null, { timeout: 60000 });
  for (const [name, code] of SCENARIOS[scenario]) {
    await p.evaluate(code);
    if (scenario === 'close') await p.evaluate(() => jellyDraft.closeup(jellyDraft.J.state === 'home' ? 'cup' : 'jelly'));
    if (scenario === 'cup' || scenario === 'sleep') await p.evaluate(() => jellyDraft.closeup('cup'));
    await p.screenshot({ path: path.join(out, `${name}.png`) });
  }
  const st = await p.evaluate(() => ({ state: jellyDraft.J.state, pos: jellyDraft.J.pos.toArray().map((v) => +v.toFixed(2)), squash: +jellyDraft.J.squash.toFixed(3), yaw: +jellyDraft.J.yaw.toFixed(2) }));
  console.log(JSON.stringify({ ok: errs.length === 0, scenario, out, final: st, errors: errs.slice(0, 10) }));
  await b.close(); server.close();
});
