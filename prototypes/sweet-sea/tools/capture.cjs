// Review capture for agents: serves the tank, routes three.js to the local copy (the CDN is
// blocked in the sandbox), steps the simulation deterministically and saves screenshots.
// usage (from the repo root):
//   node prototypes/sweet-sea/tools/capture.cjs <outDir> <scenario> [creatureId] [--all]
// By default only <creatureId> is loaded (?only=); add --all to load the whole tank, and
// --bg=<mode> to start on a backdrop.js world (e.g. --bg=deep), and --size=WxH for the viewport
// (default 1280x760).
// Scenarios (see SCENARIOS): tour, close, home, idle, sugar, stress, dark, all, visit (use with --all)
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const ROOT = path.resolve(__dirname, '..');
const THREE_DIR = [path.resolve(__dirname, '../../../tools/forge/node_modules/three'), '/home/user/FIshbox/tools/forge/node_modules/three']
  .filter((d) => fs.existsSync(d)).map((d) => fs.realpathSync(d))[0];
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const all = process.argv.includes('--all');
const bg = (process.argv.find((a) => a.startsWith('--bg=')) ?? '').slice(5); // e.g. --bg=deep (a backdrop.js mode)
const [vw, vh] = ((process.argv.find((a) => a.startsWith('--size=')) ?? '--size=1280x760').slice(7)).split('x').map(Number);
const out = path.resolve(args[0] ?? 'capture-out');
const scenario = args[1] ?? 'tour';
const id = args[2] ?? 'jelly';
fs.mkdirSync(out, { recursive: true });

// each step: [name, code to run in the page, camera: null (screen) | 'creature' | 'home']
// creatures expose actions.go / actions.home / actions.happy (see creatures/README.md)
const C = `sea.creatures['${id}']`;
const SCENARIOS = {
  // the full loop at screen scale: home, go out, wander, sugar, back home
  tour: [
    ['0-home', 'sea.step(0.5)'],
    ['1-go', `${C}.actions.go(); sea.step(0.6)`],
    ['2-out', 'sea.step(4)'],
    ['3-out', 'sea.step(4)'],
    ['4-sugar', `sea.dropSugar(-3, 2.5); sea.step(3)`],
    ['5-home', `${C}.actions.home(); sea.step(14)`],
  ],
  // close-ups following the creature while it is out (8 frames, 0.2 s apart)
  close: [['c-go', `${C}.actions.go(); sea.step(2.5)`, 'creature'], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`c-${i}`, 'sea.step(0.2)', 'creature'])],
  // the home with the creature in it, away, and after coming back
  home: [['h-in', 'sea.step(0.5)', 'home'], ['h-away', `${C}.actions.go(); sea.step(3)`, 'home'], ['h-back', `${C}.actions.home(); sea.step(14)`, 'home']],
  // sitting at home over 6 s (auto-launch off)
  idle: [['i-0', "document.getElementById('auto').click(); sea.step(1)", 'home'], ...[1, 2, 3, 4, 5].map((i) => [`i-${i}`, 'sea.step(1)', 'home'])],
  // sugar chase and eat
  sugar: [['s-0', `sea.dropSugar(sea.creatures['${id}'].focus().x - 1.5, 2); sea.step(1.5)`], ['s-1', 'sea.step(2)'], ['s-2', 'sea.step(3)']],
  // rapid clicks while out, then home pressed right after go
  stress: [
    ['st-spam', `${C}.actions.go(); sea.step(3); for (let i = 0; i < 25; i++) { ${C}.actions.happy(); sea.step(0.05); }`],
    ['st-after', 'sea.step(2)'],
    ['st-go-home', `${C}.actions.home(); sea.step(14); ${C}.actions.go(); sea.step(0.15); ${C}.actions.home(); sea.step(2)`],
  ],
  // the same as close, on the dark background
  dark: [['d-0', `document.querySelector('[data-bg=sea]').click(); ${C}.actions.go(); sea.step(3)`, 'creature'], ['d-1', 'sea.step(1)', 'creature'], ['d-home', `${C}.actions.home(); sea.step(14)`, 'home']],
  // the whole tank at screen scale (use with --all)
  // visiting (use with --all): a guest swims in while the longest resident waves and leaves, then an
  // away creature is ticked in the dock (it comes straight away and someone else makes room)
  visit: [
    ['v-0', 'sea.step(0.5)'],
    ['v-1-wave', 'sea.visit(); sea.step(1)'],
    ['v-2', 'sea.step(1.5)'],
    ['v-3', 'sea.step(1.5)'],
    ['v-4', 'sea.step(2)'],
    ['v-5-settled', 'sea.step(8)'],
    ['v-6-pin', "sea.pin(sea.roster().find((r) => r.state === 'away').id); sea.step(2.5)"],
    ['v-7', 'sea.step(3)'],
    ['v-8-settled', 'sea.step(10)'],
    // hiding the dock frees the taskbar: more guests come, one after another
    ['v-9-dock-hidden', "document.getElementById('hide').click(); sea.step(4)"],
    ['v-10', 'sea.step(12)'],
  ],
  all: [['a-0', 'sea.step(0.5)'], ['a-1', "document.getElementById('go').click(); sea.step(5)"], ['a-2', 'sea.step(6)'], ['a-3', "document.getElementById('home').click(); sea.step(16)"]],
};

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
server.listen(0, async () => {
  const port = server.address().port;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: vw, height: vh } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, (r) => {
    const rel = r.request().url().replace(/^.*three@[^/]+\//, '');
    r.fulfill({ path: path.join(THREE_DIR, rel), contentType: 'application/javascript' });
  });
  await p.goto(`http://localhost:${port}/?manual${all ? '' : '&only=' + id}${bg ? '&bg=' + bg : ''}`);
  try {
    await p.waitForFunction(() => window.sea, null, { timeout: 90000 });
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: 'page did not start', errors: errs.slice(0, 10) }));
    await b.close(); server.close(); return;
  }
  for (const [name, code, cam] of SCENARIOS[scenario]) {
    try { await p.evaluate(code); } catch (e) { errs.push(`${name}: ${e.message}`); }
    await p.evaluate(([cid, part]) => sea.closeup(part ? cid : null, part === 'home' ? 'home' : 'creature'), [id, cam ?? null]);
    await p.screenshot({ path: path.join(out, `${name}.png`) });
  }
  const st = await p.evaluate((cid) => { const c = sea.creatures[cid]; return { ...(c ? { status: c.status(), focus: c.focus().toArray().map((v) => +v.toFixed(2)) } : {}), home: sea.roster?.().filter((r) => r.state !== 'away').map((r) => r.id + (r.pin ? '*' : '')) }; }, id);
  console.log(JSON.stringify({ ok: errs.length === 0, scenario, creature: id, out, final: st, errors: errs.slice(0, 10) }));
  await b.close(); server.close();
});
