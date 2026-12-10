# Sweet Sea: creature guide

Every resident of the tank is a folder `creatures/<id>/` with an `index.js`. The tank (`js/main.js`) gives each one a home slot on the taskbar (right to left), shares the effects and the sugar stars, routes clicks, and shows the creature's status in the dock. Not everyone fits on the taskbar at once: the ones that fit live there and the others are away; every few minutes a guest visits and a resident leaves (see *Visiting* below). **The jelly-cupcake (`creatures/jelly/`) is the reference** for look, feel and code quality. Read it first.

## Style (match the jelly-cupcake)

- **Look:** a pastel dessert creature, chunky, rounded and soft (vinyl or gummy toy, not realistic). One clear main colour plus one or two accents.
- **Face:** two dark glossy round eyes, each with a white highlight; pink blush cheeks; a small smiling mouth.
- **Home:** each creature has a dessert home it lives in or on. It sits on the taskbar and reacts (squash or jiggle) when its creature leaves or lands.
- **Motion:** soft and natural. Use eased springs and momentum; nothing snaps or jitters. Movement should be true to the animal (see your brief), with a cute twist.
- **Character:** natural blinking, glancing at the cursor or sugar, a happy reaction when clicked or after eating, and a sleepy mood if left alone.
- **Backgrounds:** it must read on the light pastel desktop and on the dark sea background.

## Contract

```js
// creatures/<id>/index.js
export default {
  id: '<id>', label: 'Thai name shown in the dock',
  homeWidth: 1.2,            // model units (× size) the home takes along the taskbar
  async create(ctx) { ...; return creature; },
};
```

`ctx` is `{ THREE, scene, fx, base, load(path), meshOf(gltf) }`:

- **`scene`:** add **all** your objects to it (it is your creature's own layer, not the real scene; the tank moves your home into a second layer after `create()`, see *Visiting*). `scene.add` / `scene.remove` work as usual at any time.
- **`fx`:** the shared effects:
  - `fx.bubble(pos, size)`, `fx.burst(pos, size)` (happy)
  - `fx.eat(sugar)`: call this when you eat a sugar (falling, landed or held); also set `sugar.eaten = true`
  - `fx.sugars`: the sugars currently out. Each is `{ pos, eaten, heldBy, landed }`; `pos` is live (read it, do not keep a copy).
    Stars drift down at about 0.35 u/s at size 1 (some 12 s from mid-screen to the taskbar). `landed` is `true` while a star rests on the taskbar (fx sets it when it touches down, and clears it when the star is picked up or let go): that is the floor walkers' food. Free stars are kept inside the screen edges.
  - **Holding a sugar** (carry it in a claw, arm or snout before eating):
    - `fx.hold(sugar, id)` → `true` if you got it (`false` if it is eaten or someone else holds it). It stops falling and `sugar.heldBy = id`.
    - While you hold it, move it yourself every frame: `sugar.pos.copy(clawTipWorld)`. The star keeps its own look, halo and twinkles.
    - Then `fx.eat(sugar)` (sparkles and hearts where it is) or `fx.release(sugar)` (it drifts down again from where it is).
    - A held sugar is only in **its holder's** `world.sugars`, so others stop chasing it; if you iterate `fx.sugars` directly, skip `s.heldBy && s.heldBy !== id`.
    - The tank releases what you hold if you leave on a visit or are hidden. `fx.free(id)` lists the sugars you may go for.
    - Do not set `sugar.landed`, `sugar.vy` or `sugar.eaten` to keep a star still; that is what `hold` is for. (Old code that does still works.)
- **`load('media/x.gltf.json')`:** loads a baked model from your folder. **`meshOf(gltf)`** returns its first mesh.

`creature` must provide:

| member | meaning |
| --- | --- |
| `pick: { creature: Object3D, home: Object3D }` | what clicks are tested against |
| `setHome(pos: Vector3, size)` | bottom-centre of the home on the taskbar, and the size (1 = default; scale everything by it). Called on resize, when the size slider moves, and **every frame while the row glides** (when a neighbour arrives or leaves the home slides sideways): keep it cheap, and if the creature is at home, move it with the home. All homes on the taskbar share one size. |
| `setVisible(bool)` | `false` while the creature is away (or not shown); drop anything you hold. Away creatures get no `update()` calls. |
| `focus(): Vector3` | the creature's centre (camera target for close-ups; other creatures avoid it) |
| `status(): string` | a short Thai label of what it is doing now (e.g. นั่งอยู่บ้าน, ว่ายเล่น, ไล่จับเม็ดน้ำตาล, กำลังกลับบ้าน, หลับ) |
| `actions: { go(), home(), happy() }` | leave home / come home / be happy (used by the dock buttons, visits and the capture tool) |
| `actions.leave(dir)` | optional: go away on a visit by itself. Called after the goodbye `happy()`; `dir` is +1 (off the right edge) or −1 (left). Leave the home if at home and walk / swim / fly past that edge in your own style, ignoring sugar, the screen-edge stops and auto-return. The tank hides you once you are out (and only nudges you along with the slide if you are still on screen after 14 s). |
| `actions.arrive(dir, fromEdge)` | optional: come in on a visit by itself. `fromEdge` true: you were away; place yourself just off screen on side `dir` (on the next `update`, when you know the screen size; the tank shows you only after that update) and come home, already moving inward and facing the way you go. `fromEdge` false: you were called back while leaving; turn round and come home from where you are. Land on your own; the home grows up while you are on the way. |
| `onClick(part)` | `'creature'` or `'home'` was clicked |
| `onSugar(pos)` | optional: a sugar star was just dropped |
| `update(dt, world)` | every frame |
| `start()` | optional: called once after the first `setHome` |

`world` is `{ time, size, energy (0.4–1.8), auto (go out on its own now and then), hw, hh (half screen size in world units; the screen is x ∈ [−hw, hw], y ∈ [−hh, hh], z = 0 plane), floorY (top of the taskbar), sugars (minus the ones others hold), pointer {active, pos}, others: [{id, pos}] (only creatures that are here, your own entry included), dock }`. `dock` is the glass control panel's rectangle in world units `{ x0, x1, y0, y1 }` (y0 its bottom, y1 its top), or `null` while it is hidden; swimmers should not wander behind it (see `creatures/manners.js`: `dockSafe`, `dockNudge`, `dockFloorEdge`).

### Visiting

The taskbar holds as many homes as fit right of the dock (about 7 at 1280 px). The rest are away. Every 2–3.5 minutes:

1. **A guest arrives.** The tank shows it (`setVisible(true)`), gives it a slot next to the resident who will leave (`setHome`), calls `actions.go()` and slides its layer in from the screen edge to its own position over 3–7 s. Its home grows up out of the taskbar with a little overshoot and a burst of bubbles. Then `actions.home()`.
2. **A resident leaves** (the one home longest, never a ticked one). `actions.happy()` (a goodbye wave), then `actions.go()`; its layer drifts off toward the edge, faster and faster, while its home sinks away. Off screen: `actions.home()` and `setVisible(false)`.
3. Neighbouring homes glide apart or together (`setHome` each frame).

Every creature here provides `actions.leave` / `actions.arrive` (see the table above), so it walks, cartwheels or swims off and in by itself while the homes glide. Without them the tank falls back to sliding the creature's layer in from / out to the edge on top of its own motion (it calls `go()` and `home()` around it).

In the dock each creature is a chip: the dot shows where it is (filled: home, amber: arriving or leaving, hollow: away) and the tooltip shows `status()`. Ticking a chip keeps that creature home for good (an away one comes straight away; someone unticked makes room). With *สลับกันมาเยี่ยม* off, exactly the ticked ones live on the taskbar. With `?only=<id>`, everything loaded is home and visiting is off.

**Behaviour checklist:**

- Sits at home.
- Goes out by itself when `world.auto` is on (after 8–20 s), or when `actions.go()` is called.
- Explores in a way that suits the animal.
- Chases and eats sugar.
- Is happy on click.
- Returns home, either after a while or on `actions.home()`.
- Gets sleepy after a long idle at home.
- Stays on screen and above the taskbar.
- Gently avoids `world.others`.
- Survives rapid clicks: cap stacked reactions, throttle `fx.burst`.

## Making the models

- **Sculpt with Forge.** Read `tools/forge/AGENTS.md`; it covers SDF parts, smooth blends, `solid` parts for eyes and markings, review sheets with `forge render`, and the working loop.
  - Creature frame: forward is +X, up is +Y, the face points to +Z (toward the viewer) when the creature looks at you.
  - Keep specs in `creatures/<id>/specs/`.
- **Bake into your folder:** `node prototypes/sweet-sea/tools/bake.mjs creatures/<id>/specs/body.json prototypes/sweet-sea/creatures/<id>/media/body.gltf.json`. Vertex colours come through. If you give parts a `zone`, it is the `_zone` attribute, which you can use to drive your own shader (e.g. bend only the tail).
- **Thin parts** (fins, frills, tentacles, legs) are better as separate procedural three.js meshes (`ShapeGeometry`, `TubeGeometry`, `LatheGeometry`) animated in JS or a vertex shader. Forge loses parts thinner than about 2 grid cells.
- **Homes** can be Forge sculpts, procedural three.js geometry, or a mix.
- **Budget per creature including its home:** about 40k triangles and about 15 draw calls. Bake at a moderate resolution (120–170).

## Reviewing (required, look at the pictures)

- **Model alone:** `node tools/forge/src/cli.mjs render <spec.json> -o out.png --views side,3q,front,top --bg dark,light --preset soft`
- **In the tank:**
  - `node prototypes/sweet-sea/tools/capture.cjs <outDir> <scenario> <id>`, where the scenario is one of: `tour`, `close`, `home`, `idle`, `sugar`, `stress`, `dark`, and with `--all`: `all` (everyone out and back) and `visit` (a guest arrives while a resident leaves, then an away creature is ticked in).
  - Add `--all` for the whole tank (only the residents that fit are home; your creature may be away, use `sea.pin(id)` to bring it).
  - `--bg=deep` or `--bg=reef` starts on a painted backdrop; `--size=900x700` sets the viewport (default 1280x760).
  - It prints JSON with `errors`, which must be empty.
- **Interactive:** in Playwright, `window.sea` gives:
  - `step(sec)`, `creatures[id]` (your API, including any `debug` you expose)
  - `visit()` (swap a guest in now), `roster()` (who is here, arriving, leaving or away), `pin(id)` (toggle the tick)
  - `closeup(id, 'creature'|'home')`, `dropSugar(x, y)`, `pointer(x, y)`

## Rules

- Edit **only your own folder** `creatures/<id>/`.
- If you need something from the tank (a new `world` field, a new `fx` effect), say so in your report instead of editing `js/`. The integrator will add it.
- The page loads three.js 0.170 from a CDN. Tests run against a local 0.187, so avoid APIs that are new since 0.170.
- No AI model names in code, comments or commit messages.
