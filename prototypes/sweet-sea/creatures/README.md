# Sweet Sea: creature guide

Every resident of the tank is a folder `creatures/<id>/` with an `index.js`. The tank (`js/main.js`) gives each one a home slot on the taskbar (right to left), shares the effects and the sugar stars, routes clicks, and shows the creature's status in the dock. **The jelly-cupcake (`creatures/jelly/`) is the reference** for look, feel and code quality. Read it first.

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

- **`scene`:** add your objects to it.
- **`fx`:** the shared effects:
  - `fx.bubble(pos, size)`, `fx.burst(pos, size)` (happy)
  - `fx.eat(sugar)`: call this when you eat a sugar; also set `sugar.eaten = true`
  - `fx.sugars`: the sugars currently out
- **`load('media/x.gltf.json')`:** loads a baked model from your folder. **`meshOf(gltf)`** returns its first mesh.

`creature` must provide:

| member | meaning |
| --- | --- |
| `pick: { creature: Object3D, home: Object3D }` | what clicks are tested against |
| `setHome(pos: Vector3, size)` | bottom-centre of the home on the taskbar, and the global size (1 = default; scale everything by it). Called on resize and when the size slider moves. |
| `setVisible(bool)` | the dock checkbox |
| `focus(): Vector3` | the creature's centre (camera target for close-ups; other creatures avoid it) |
| `status(): string` | a short Thai label of what it is doing now (e.g. นั่งอยู่บ้าน, ว่ายเล่น, ไล่จับเม็ดน้ำตาล, กำลังกลับบ้าน, หลับ) |
| `actions: { go(), home(), happy() }` | leave home / come home / be happy (used by the dock buttons and the capture tool) |
| `onClick(part)` | `'creature'` or `'home'` was clicked |
| `onSugar(pos)` | optional: a sugar star was just dropped |
| `update(dt, world)` | every frame |
| `start()` | optional: called once after the first `setHome` |

`world` is `{ time, size, energy (0.4–1.8), auto (go out on its own now and then), hw, hh (half screen size in world units; the screen is x ∈ [−hw, hw], y ∈ [−hh, hh], z = 0 plane), floorY (top of the taskbar), sugars, pointer {active, pos}, others: [{id, pos}] }`.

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
  - `node prototypes/sweet-sea/tools/capture.cjs <outDir> <scenario> <id>`, where the scenario is one of: `tour`, `close`, `home`, `idle`, `sugar`, `stress`, `dark`.
  - Add `--all` for the whole tank.
  - It prints JSON with `errors`, which must be empty.
- **Interactive:** in Playwright, `window.sea` gives:
  - `step(sec)`, `creatures[id]` (your API, including any `debug` you expose)
  - `closeup(id, 'creature'|'home')`, `dropSugar(x, y)`, `pointer(x, y)`

## Rules

- Edit **only your own folder** `creatures/<id>/`.
- If you need something from the tank (a new `world` field, a new `fx` effect), say so in your report instead of editing `js/`. The integrator will add it.
- The page loads three.js 0.170 from a CDN. Tests run against a local 0.187, so avoid APIs that are new since 0.170.
- No AI model names in code, comments or commit messages.
