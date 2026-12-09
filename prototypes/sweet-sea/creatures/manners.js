// manners.js: small shared courtesies between the tank's creatures (not a creature itself).
//
// - Table manners: a sugar resting on the taskbar is the floor walkers' food. A swimmer leaves a
//   landed (or nearly landed) star alone when the crab or the starfish is close to it or already on
//   its way to it, so the walkers get their share in a busy tank. Nobody chases a star that is off
//   screen.
// - The dock: the glass control panel (world.dock, world units {x0, x1, y0, y1}, or null) is a soft
//   no-go zone; swimmers keep their wander targets out of it and are nudged out when they drift in.
const WALKERS = ['crab', 'starfish'];
const claims = new Map(); // sugar → { id, until } (a walker heading for it)

/** a walker says it is going for this sugar (call every frame while it is) */
export function claim(sugar, id, time) {
  if (!sugar) return;
  claims.set(sugar, { id, until: time + 0.4 });
  if (claims.size > 64) for (const [s, c] of claims) if (s.eaten || c.until < time) claims.delete(s);
}

const onScreen = (s, w) => Math.abs(s.pos.x) < w.hw - 0.1 && s.pos.y < w.hh + 0.2;
const low = (s, w) => s.landed || s.pos.y < w.floorY + 0.45 * (w.size ?? 1);

/** the sugars a swimmer may go for: on screen, and not a walker's landed star */
export function swimmerSugars(w) {
  const list = w.sugars ?? [];
  if (!list.length) return list;
  const S = w.size ?? 1, t = w.time ?? 0;
  const walkers = (w.others ?? []).filter((o) => WALKERS.includes(o.id));
  return list.filter((s) => {
    if (s.eaten) return true; // the brains skip eaten ones themselves
    if (!onScreen(s, w)) return false;
    if (!walkers.length) return true;
    // a walker is on its way to it (or waiting under it) and it is coming down into its reach
    const c = claims.get(s);
    // (each walker keeps at most one star this way; stars fall slowly, so it waits a while)
    if (c && c.until > t) {
      const o = walkers.find((k) => k.id === c.id);
      if (o && (s.pos.y < w.floorY + 2.4 * S || Math.abs(o.pos.x - s.pos.x) < 2.5 * S)) return false;
    }
    if (!low(s, w)) return true;
    // landed: a walker within about one and a half body lengths along the taskbar
    for (const o of walkers) if (Math.abs(o.pos.x - s.pos.x) < 1.6 * S && o.pos.y < w.floorY + 1.6 * S) return false;
    return true;
  });
}

/** the sugars a walker may go for: on screen, and not the one the other walker is going for */
export function walkerSugars(w, id) {
  const list = w.sugars ?? [];
  const t = w.time ?? 0;
  const mine = (s) => { const c = claims.get(s); return !c || c.id === id || c.until < t; };
  return list.filter((s) => s.eaten || (onScreen(s, w) && mine(s)));
}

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
export function dockNudge(w, pos, vel, S, dt) {
  if (!w.dock) return;
  const p = dockPush(w, pos, S, _push);
  if (!p.x && !p.y) return;
  if (vel) { vel.x += p.x * 2 * dt; vel.y += p.y * 2 * dt; }
  pos.x += p.x * 0.4 * dt; pos.y += p.y * 0.4 * dt;
}
