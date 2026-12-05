# Forge — sculpting tool for AI agents

Forge turns a JSON **sculpt spec** into a smooth, organic 3D model (`.glb`). It also renders **review sheets**: several camera angles on dark and light backgrounds, side by side with a reference image.

Why it exists: building creatures straight from hand-written formulas gave stiff, geometric shapes. Forge lets an agent sculpt the way an artist does with clay. You place soft blobs, tubes and carved cavities, and they melt into one continuous surface through signed-distance fields, smooth unions and marching cubes. You then look at the result next to the reference and iterate.

## Commands

Run them from the repository root. Each command prints **one JSON line** on stdout; warnings go to stderr.

```bash
node tools/forge/src/cli.mjs stats  tools/forge/specs/frillfish-body.json
node tools/forge/src/cli.mjs mesh   tools/forge/specs/frillfish-body.json -o out/fish.glb
node tools/forge/src/cli.mjs render tools/forge/specs/frillfish-body.json -o out/fish.png \
     --views side,3q,front,top --bg dark,light --preset soft --size 420 \
     --ref docs/reference/ref-glow-frill-fish.jpg
```

| Option     | Values                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------- |
| `--views`  | `side`, `front`, `top`, `3q` (3/4 front), `back3q`, `below`                               |
| `--bg`     | `dark`, `light`, `transparent`                                                            |
| `--preset` | `soft` (velvety skin), `vinyl` (glossy toy plastic), `jelly` (clear, refractive), `plain` |
| `--ref`    | an image placed at the left of every row, for side-by-side comparison                     |

`render` also accepts a `.glb` file.

The output JSON includes `vertices`, `triangles`, `bbox` and `clippedByBounds`. If `clippedByBounds` is `true`, the surface touches `bounds` and has been cut open. Enlarge `bounds` and run the command again.

## Spec format

```jsonc
{
  "name": "frillfish-body",
  "bounds": [
    [-1.25, -0.62, -0.58],
    [1.18, 0.62, 0.58],
  ], // sampling box; keep ~0.08 of margin
  "resolution": 170, // cells along the longest side (detail vs speed; 120–200 is typical)
  "smooth": 2, // Taubin smoothing passes (0 = off)
  "colorSharpness": 45, // how quickly part colours fade into neighbours (higher = crisper)
  "parts": [/* applied in order */],
}
```

**Creature frame:** forward is **+X**, dorsal (up) is **+Y**, and the left flank is **+Z**. Use units of about 2 for the body length.

### Parts

Every part needs an `id`.

The optional fields are:

- **`op`:** `add` (the default), `sub` (carve) or `intersect`.
- **`blend`:** the fillet size in world units. Use 0.02 for a crisp crease or 0.25 for a very soft merge.
- **`mirror: true`:** adds a copy reflected across z = 0.
- **`color`:** an sRGB `#rrggbb` colour.
- **`zone`:** a name the app's shaders can use, such as `body`, `belly`, `eye` or `fin`.
- **`solid: true`:** the part's own surface takes its colour outright, with no blending. Use it for eyes, pupils and markings.
- **`rotate`:** `[x°, y°, z°]` for `ellipsoid`, `sphere`, `torus` and `roundBox`.

| `shape`     | Fields                                                            |
| ----------- | ----------------------------------------------------------------- |
| `sphere`    | `center`, `radius`                                                |
| `ellipsoid` | `center`, `radii: [rx, ry, rz]`                                   |
| `roundCone` | `a`, `b` (end points), `ra`, `rb` (radii at each end)             |
| `tube`      | `points: [[x,y,z]…]`, `radii: [r…]` (one per point), `jointBlend` |
| `torus`     | `center`, `major`, `minor`                                        |
| `roundBox`  | `center`, `half: [hx, hy, hz]`, `round`                           |

## Working loop (do this, don't guess)

1. **Rough the big masses first.** Use 2–4 parts: head, trunk tube, belly. Render `side` and `3q` with `--ref`.
2. **Compare the silhouette with the reference.** Check proportions, head and tail size, and where the widest point sits. Fix these before adding any detail.
3. **Add secondary forms with medium blends** (0.08–0.15): cheeks, brow, snout, gill ridge, lips.
4. **Carve with `sub` and small blends** (0.02–0.04): mouth, eye sockets. Then add the eyeballs as `solid` parts.
5. **Add small appendages** as `roundCone` fingers or spines with blends of about 0.03.
6. **Check both backgrounds**, and `front`/`below` views as well. Look for lumpy joins, colour bleeding and anything that only reads from one angle.
7. Keep the spec in `tools/forge/specs/`. Specs are the source of truth; GLBs are build outputs.

## Limits (today)

- Fins and membranes that are thinner than about 2 grid cells disappear. Keep them as separate parametric meshes, like the fans in `prototypes/sea-friends-draft/frillfish.js`. Forge is for the solid body.
- The viewer's `jelly` preset needs an opaque background to refract. The transparent desktop overlay cannot do real refraction (see `docs/MASTER_SPEC.md` §5).
- Sculpt specs have no texture painting. Colour comes from vertex colours blended between parts, and from zones for the shader. Textures only come from `image` (below).

## Image → 3D (`image`)

Turns one picture of a creature into a textured `.glb`: cut out the subject, inflate the silhouette into a rounded body, and project the picture onto it.

```bash
node tools/forge/src/cli.mjs image docs/reference/ref-glow-frill-fish.jpg -o out/fish.glb \
     --thickness 0.6 --sheet out/fish.png --views side,3q,back3q,top --bg dark
```

Outputs: the `.glb` (with `TEXCOORD_0` and an embedded PNG texture), `<out>.mask.png` (the cut-out, white on black: **always look at it first**), and the optional review sheet with the source picture on the left.

| Option         | Meaning                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| `--cutout`     | `ai` (default: U²-Net salient-object model, CPU) or `colour` (background-colour model, no AI) |
| `--mask m.png` | your own mask (non-black = subject); overrides `--cutout`                                     |
| `--thickness`  | body depth relative to local width (0.3 flat manta … 0.9 round jelly; default 0.55)           |
| `--back`       | depth of the back half relative to the front (default 1)                                      |
| `--threshold`  | cut-out threshold (AI: 0.5; colour: automatic from the border)                                |
| `--open`       | colour path only: erosion radius that removes thin filaments (default 2)                      |
| `--res`        | marching-cubes cells along the longest side (default 220)                                     |
| `--preset`     | material written into the GLB and used for the sheet (default `soft`)                         |

The AI model (`u2net.onnx`, ~176 MB) downloads once to `~/.cache/fishbox-forge/` (set `FORGE_MODEL_DIR` to move it). Never commit it.

Limits: it looks right from the picture's own angle; the back is the same picture mirrored; the top view shows a lens shape, not real anatomy; lights and glow in the picture are baked into the texture; thin filaments (tentacle tips, glow stalks) are lost or turn into lumps. Use it for a quick textured body, and sculpt a spec when you need real 3D form.
