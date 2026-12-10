// manners.js: small shared courtesies between the tank's creatures (not a creature itself).
//
// - Table manners (sugar sharing): once a frame the diners here are matched to the free sugars, one
//   star each, so no two creatures ever chase the same one. A creature's world.sugars then holds just
//   its own star (or none: it carries on with its day; its face still glances at the others).
//   * Swimmers prefer stars still falling high up. A star resting on (or nearly on) the taskbar is the
//     floor walkers' food whenever a walker can get there in good time; else a swimmer may have it.
//   * Someone who just ate lets the others have the next one for a few seconds (unless nobody else is
//     free), and whoever has had less lately gets a small head start.
//   * Once someone is on its way, the star stays theirs, unless they make no headway for a few seconds
//     or take too long: then they let it go and leave that star alone for a while.
//   * Nobody chases a star that is off screen or behind the dock where it cannot be reached.
// - The dock: the glass control panel (world.dock, world units {x0, x1, y0, y1}, or null) is a soft
//   no-go zone; swimmers keep their wander targets out of it and are nudged out when they drift in.
const WALKERS = new Set(['crab', 'starfish']);
const WALK_V = { crab: 1.5, starfish: 0.85 }; // rough pace along the taskbar (body units / s, cartwheels included)
const SWIM_V = 1.6;     // rough pace of a swimmer (body units / s)
const FALL_V = 0.35;    // sugars drift down at about this (body units / s)
const REACH = 0.9;      // a walker can take a star this high above the taskbar (body units)
const FULL = { swim: 5, walk: 1.5 }; // satiety: seconds after eating it lets the others go first
const HALF_LIFE = 90;   // how long "lately" is for the share bookkeeping (s)

const diners = new Map(); // id → { id, walker, pos, seen, sugar, since, best, gain, ate, share, blocked: Map }
const owner = new Map();  // sugar → id (who it is matched to, or who holds it)
let lastW = null, lastT = -1;
const stats = { matched: 0, eaten: 0, eatenByOther: 0, letGo: 0 };
// for the review probe: counters, and who is going for what
globalThis.__manners = { stats, diners, owner, eta: (d, s, w) => walkerEta(d, s, w) };

const onScreen = (s, w) => Math.abs(s.pos.x) < w.hw - 0.1 && s.pos.y < w.hh + 0.2;
const heightOf = (s, w) => s.landed ? 0 : Math.max(0, (s.pos.y - w.floorY) / (w.size ?? 1));

/** a walker says which star it is going for (kept for the walkers' index files; the table decides) */
export function claim() {}

function diner(id, w) {
  let d = diners.get(id);
  if (!d) diners.set(id, d = { id, walker: WALKERS.has(id), pos: null, seen: -1, sugar: null, since: 0, best: Infinity, gain: 0, ate: -99, stall: -99, share: 0, blocked: new Map() });
  return d;
}

/* how soon walker d can take sugar s (seconds), Infinity when it cannot (too far, behind the dock) */
function walkerEta(d, s, w) {
  const S = w.size ?? 1;
  if (s.pos.x < dockFloorEdge(w) - 0.2 * S || Math.abs(s.pos.x) > w.hw - 0.5 * S) return Infinity;
  const walk = Math.abs(s.pos.x - d.pos.x) / (WALK_V[d.id] * S);
  const fall = Math.max(0, heightOf(s, w) - REACH) / FALL_V;
  if (walk > 12 || (fall > 4 && walk > fall + 6)) return Infinity; // too far to be worth it
  return Math.max(walk, fall);
}

/* the price of sugar s for diner d: about the seconds to get it, plus manners (Infinity: not for it) */
function cost(d, s, w, walkersHere, mean) {
  const t = w.time ?? 0, S = w.size ?? 1;
  const b = d.blocked.get(s); if (b && b > t) return Infinity;
  let c;
  if (d.walker) {
    const eta = walkerEta(d, s, w);
    if (!isFinite(eta)) return Infinity;
    // waiting for a star to come down is cheap for a walker (it is its food); the nearer walker first
    // (but a long wait under a star still high up is better left to a free swimmer)
    c = 0.6 * Math.min(eta, 6) + 1.0 * Math.max(0, eta - 6) + 0.15 * Math.abs(s.pos.x - d.pos.x) / S + 0.4;
  } else {
    c = Math.hypot(s.pos.x - d.pos.x, s.pos.y - d.pos.y) / (SWIM_V * S);
    // a low star is the walkers' when one of them can take it in good time
    const h = heightOf(s, w);
    if (h < REACH + 2.5 && walkersHere.some((k) => walkerEta(k, s, w) < 9)) c += 6 * Math.min(1, 1 - (h - REACH) / 2.5);
    // the next star a hungry walker has its eye on (it is busy with one now): leave it to come down
    if (saved.has(s)) c += 8;
    if (inDock(w, s.pos.x, s.pos.y, 0.3 * S)) c += 2; // behind the dock: fetched, but not first
  }
  // satiety and the share: the one who just ate (or has had more lately) waits a little
  const full = d.walker ? FULL.walk : FULL.swim, since = t - d.ate;
  if (since < full) c += 7 * (1 - since / full);
  if (t - d.stall < 6) c += 2; // it let its last one go (busy, sleepy, on its way home): others first
  c += Math.max(-5, Math.min(6, 2.5 * (d.share - mean)));
  return c;
}
const saved = new Set(); // this frame's stars a walker has its eye on next

/* each walker that has not had more than its share keeps an eye on the next star that will come
   down near it, so the swimmers leave that one to fall */
function saveForWalkers(here, free, w, mean) {
  saved.clear();
  const t = w.time ?? 0;
  for (const d of here) {
    if (!d.walker || d.share > mean + 1) continue;
    let best = null, be = 12;
    for (const s of free) {
      if (s === d.sugar || saved.has(s) || (d.blocked.get(s) ?? 0) > t) continue;
      const e = walkerEta(d, s, w);
      if (e < be) { be = e; best = s; }
    }
    if (best) saved.add(best);
  }
}

/* once a frame: book who ate, let go of stale claims and match the diners to the free sugars */
function table(w) {
  if (w === lastW && w.time === lastT) return;
  lastW = w; lastT = w.time;
  const t = w.time ?? 0, S = w.size ?? 1, all = w.sugars ?? [];
  const here = [];
  for (const o of w.others ?? []) { const d = diner(o.id, w); d.pos = o.pos; here.push(d); }
  const decay = Math.pow(0.5, Math.max(0, t - (table.t ?? t)) / HALF_LIFE); table.t = t;
  for (const d of diners.values()) d.share *= decay;
  // who ate (or picked up) what since last frame
  for (const [s, id] of owner) {
    if (!s.eaten && !s.heldBy) continue;
    const by = s.heldBy ?? id, d = diners.get(by);
    if (s.eaten) { owner.delete(s); stats.eaten++; if (s.heldBy == null && by !== id) stats.eatenByOther++; }
    if (d && d.ate < t - 0.5 && d.lastFed !== s) { d.ate = t; d.share += 1; d.lastFed = s; }
    if (s.heldBy) owner.set(s, s.heldBy);
  }
  // keep a claim while there is headway; else let it go (and leave that star alone for a while)
  const free = all.filter((s) => !s.eaten && !s.heldBy && onScreen(s, w));
  for (const d of here) {
    const s = d.sugar;
    if (!s) continue;
    if (s.eaten || s.heldBy || !free.includes(s)) { d.sugar = null; continue; }
    const dist = d.walker ? Math.abs(s.pos.x - d.pos.x) + 0.3 * Math.max(0, heightOf(s, w) - REACH) * S
      : Math.hypot(s.pos.x - d.pos.x, s.pos.y - d.pos.y);
    if (dist < d.best - 0.25 * S) { d.best = dist; d.gain = t; }
    const close = dist < (d.walker ? 0.6 : 2.0) * S; // (some circle round for the scoop)
    const limit = d.walker ? 14 + Math.max(0, heightOf(s, w) - REACH) / FALL_V : 10;
    if ((!close && t - d.gain > (d.walker ? 4 : 3)) || t - d.since > limit) {
      d.blocked.set(s, t + 8); d.stall = t; d.sugar = null; owner.delete(s); stats.letGo++;
    }
  }
  for (const d of diners.values()) if (!here.includes(d) && d.sugar) { owner.delete(d.sugar); d.sugar = null; }
  // match: cheapest pairs first; a claim already under way gets a head start (walkers' most of all)
  const walkersHere = here.filter((d) => d.walker);
  const mean = here.reduce((a, d) => a + d.share, 0) / Math.max(1, here.length);
  saveForWalkers(here, free, w, mean);
  const pairs = [];
  for (const d of here) {
    if (holding(d.id)) continue;
    for (const s of free) {
      let c = cost(d, s, w, walkersHere, mean);
      if (!isFinite(c)) continue;
      // (a walker still in for a long wait gives way to a free swimmer: someone quicker got there)
      if (d.sugar === s) c -= d.walker ? (walkerEta(d, s, w) < 6 ? 5 : 2) : 2;
      pairs.push([c, d, s]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const taken = new Set(), seated = new Set();
  for (const [, d, s] of pairs) {
    if (taken.has(s) || seated.has(d)) continue;
    taken.add(s); seated.add(d);
    if (d.sugar !== s) {
      if (d.sugar && owner.get(d.sugar) === d.id) owner.delete(d.sugar);
      d.sugar = s; d.since = t; d.best = Infinity; d.gain = t; stats.matched++;
    }
    owner.set(s, d.id);
  }
  for (const d of here) if (d.sugar && !seated.has(d)) { if (owner.get(d.sugar) === d.id) owner.delete(d.sugar); d.sugar = null; }
  for (const d of here) for (const [s, u] of d.blocked) if (u < t || s.eaten) d.blocked.delete(s);
}
const holding = (id) => { for (const s of owner.keys()) if (s.heldBy === id && !s.eaten) return true; return false; };

/** the sugars creature `id` may go for: its own star from the table (and any it holds) */
export function mySugars(w, id) {
  const all = w.sugars ?? [];
  if (!all.length) return all;
  table(w);
  const d = diners.get(id);
  const mine = all.filter((s) => s.heldBy === id && !s.eaten);
  if (d?.sugar && !mine.includes(d.sugar)) mine.push(d.sugar);
  return mine;
}
/** the sugars a swimmer may go for */
export const swimmerSugars = (w, id) => mySugars(w, id);
/** the sugars a walker may go for */
export const walkerSugars = (w, id) => mySugars(w, id);

/* ---------- the dock ---------- */
/** is (x, y) inside the dock grown by pad? */
export function inDock(w, x, y, pad = 0) {
  const d = w.dock;
  return !!d && x > d.x0 - pad && x < d.x1 + pad && y > d.y0 - pad && y < d.y1 + pad;
}
/** move a wander target (Vector3, in place) out of the dock, to its nearer free side (right or top) */
export function dockSafe(w, p, pad = 0.6) {
  const d = w.dock;
  if (!d || !inDock(w, p.x, p.y, pad)) return p;
  const toRight = d.x1 + pad - p.x, toTop = d.y1 + pad - p.y;
  const topOk = d.y1 + pad < w.hh - 2.2; // only when there is real room above it
  if (toRight <= toTop || !topOk) p.x = Math.min(d.x1 + pad, w.hw - 0.6); else p.y = d.y1 + pad;
  return p;
}
/** soft push (added to a velocity, per second) that eases a swimmer out of / away from the dock */
export function dockPush(w, pos, S, out, pad = 0.5) {
  out.set(0, 0, 0);
  const d = w.dock;
  if (!d || !inDock(w, pos.x, pos.y, pad * S)) return out;
  // depth inside the padded box toward each free side; push toward the shallower one
  const r = d.x1 + pad * S - pos.x, u = d.y1 + pad * S - pos.y;
  const topOk = d.y1 + pad * S < w.hh - 2.2 * S;
  if (r <= u || !topOk) out.x = Math.min(1, r / S) * 2.2 * S;
  else out.y = Math.min(1, u / S) * 2.2 * S;
  return out;
}
/** the lowest x a floor walker may use when the dock comes down to the taskbar (else -Infinity) */
export function dockFloorEdge(w, pad = 0.4) {
  const d = w.dock, S = w.size ?? 1;
  // (only when the dock reaches down to the taskbar and still leaves the walkers room)
  return d && d.y0 < w.floorY + 1.2 * S && d.x1 + pad * S < w.hw - 3 * S ? d.x1 + pad * S : -Infinity;
}
/** ease a free swimmer out of the dock: a soft push on its velocity and a little on its position */
const _push = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
export function dockNudge(w, pos, vel, S, dt, id) {
  if (!w.dock) return;
  // a star that came down behind the dock: its diner may dip in and fetch it (or it would lie there)
  const s = id && diners.get(id)?.sugar;
  if (s && !s.eaten && inDock(w, s.pos.x, s.pos.y, 0.6 * S)) return;
  const p = dockPush(w, pos, S, _push);
  if (!p.x && !p.y) return;
  if (vel) { vel.x += p.x * 2 * dt; vel.y += p.y * 2 * dt; }
  pos.x += p.x * 0.4 * dt; pos.y += p.y * 0.4 * dt;
}
