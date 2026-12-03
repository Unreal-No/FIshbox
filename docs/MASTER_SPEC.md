# FIshbox × Mochimon Creature Studio — Master Spec v2

> Supersedes `docs/reference/MASTER_PROMPT_v1_original.md` (kept for traceability).
> Read together with `docs/BRIEF.md` (the user's original FIshbox request and kickoff decisions).
> Give this file to Claude Code as the primary project specification.

---

## 0. สรุปภาษาไทย (สำหรับผู้ใช้)

ฉบับนี้ต่อยอดจาก Master Prompt v1 โดยปรับให้ตรงกับของที่มีอยู่จริง:

- **แก้ข้อมูลที่ไม่ตรง:** v1 อ้างถึง repo `nakhon-rayong-data-center` และให้เริ่มจากศูนย์ด้วย Svelte ทั้งที่มีโค้ด Mochimon เดิม (Tauri overlay ที่ลองบน Windows แล้ว, ตัวสร้างสัตว์, ระบบยีนส์) และแบบร่างแมงกะพรุนของ FIshbox อยู่แล้ว
- **สองแอป เอนจินเดียว:** **FIshbox** (ตู้ปลาลอยทั่วหน้าจอ ที่ผู้ใช้เลือกไว้) กับ **Creature Studio** (โปรแกรมปั้นสัตว์ตาม v1) ใช้แพ็กเกจสร้างสัตว์ร่วมกัน สัตว์ที่ปั้นใน Studio เอาไปปล่อยใน FIshbox ได้
- **ทิศทางภาพจาก 3 ภาพอ้างอิง:** แมงกะพรุนแก้วใสมีฟองข้างใน / กระเบนราหูแบบของเล่นไวนิลลายจุด / ปลาครีบระบายสีชมพูเรืองแสง แปลงเป็นค่าที่ shader ต้องทำได้จริง
- **ตัดขอบเขต V1 ให้ทำเสร็จได้:** สไตล์ 14 แบบเหลือ 3 แบบที่ตรงกับภาพอ้างอิงก่อน, ใช้ไฟล์ JSON ก่อน SQLite, ระบุชัดว่าอะไรทำบน overlay โปร่งใสไม่ได้ (เช่น transmission จริง)
- **เพิ่มสิ่งที่ v1 ไม่มี:** schema ตัวอย่าง, สูตรท่าว่าย, งบประสิทธิภาพเป็นตัวเลข, ขั้นตอนตรวจงานแบบ "Check ดูอย่างเดียว" ที่ใช้ได้ผลแล้วกับแบบร่างแมงกะพรุน, ลำดับ milestone ใหม่พร้อมสถานะ
- **คำถามที่รอผู้ใช้ตัดสินใจ:** อยู่ท้ายเอกสาร (หัวข้อ 15)

---

## 1. Ground truth (verify before acting; do not trust older docs over this)

| Item                             | Fact                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working repo                     | `Unreal-No/FIshbox`, branch `claude/fishbox-brief` (repo had no default branch at creation)                                                                                                                                                                                                                                                                                      |
| Existing FIshbox code            | `prototypes/jelly-draft/index.html`: browser prototype, procedural jellyfish, jelly shader, pulse swim, roaming. Passed 3 review rounds (shape / skin / motion)                                                                                                                                                                                                                  |
| Legacy Mochimon code (read-only) | `Unreal-No/app` branch `claude/desktop-hybrid-pet-8vizyo`. Pushing there failed with 403 earlier; treat as read-only source to port from                                                                                                                                                                                                                                         |
| Legacy stack                     | pnpm 10 workspaces, Vite, TypeScript, three.js (no UI framework), Vitest, Prettier, Tauri 2 + Rust                                                                                                                                                                                                                                                                               |
| Legacy assets worth porting      | Tauri overlay (transparent, always-on-top, click-through via cursor polling, tray): `apps/desktop/src-tauri/src/` (**verified on real Windows by the user**). Procedural creature builder + plush shader: `packages/creature/`. Genetics (44 loci, mutation, linkage, unit-tested): `packages/core/src/genetics/`. Species data: `packages/data/`. Creature Lab app: `apps/lab/` |
| Toolchain in the cloud container | Node 22.23, pnpm 10.28, cargo 1.97. Chromium + Playwright available (SwiftShader, no GPU: ~15–25 fps for the draft)                                                                                                                                                                                                                                                              |
| Cannot be verified here          | Real transparent window, click-through, GPU frame rate, installer. These need CI-built Windows installers tested by the user                                                                                                                                                                                                                                                     |

---

## 2. Product: two apps, one engine

```text
packages/creature   ← procedural geometry, materials/shaders, animation, schema, validation (pure TS, no DOM UI)
packages/behavior   ← swimming/steering for the overlay (pure functions, unit-tested)
apps/fishbox        ← Tauri overlay: creatures swim across the whole desktop (user's chosen product)
apps/studio         ← Tauri editor: create/edit creatures, styles, animation, AI assist (v1 prompt's product)
```

- A creature is a **document** (`*.creature.json`, section 4). Studio writes it; FIshbox reads it.
- FIshbox ships first, as decided at kickoff (full-screen roaming, jellyfish first, ambient viewing before any pet/genetics systems, standalone app). Studio reuses the same engine and adds editing tools on top.
- Genetics stays out of V1. It plugs in later by mapping genes to the same validated parameters (section 13, M11).

---

## 3. Art direction (from the three reference images)

References live in `docs/reference/`. Use them for **look and feel only**. Build original geometry and do not trace them. Every style must read well on **both** a light desktop and a dark background, because the overlay has no background of its own.

### Style A: Glass Jelly (`ref-glass-jelly.jpg`)

- Clear glass dome with a thick, rolled, transparent rim (a torus-like lip), visibly thicker than the dome wall.
- **Internal bubbles:** many tiny spheres suspended inside the bell and arms. Each has a bright highlight and a dark edge. Use instanced geometry, sized 0.5–3% of bell radius, density-controllable.
- **Iridescence:** violet ↔ teal hue shift driven by view angle (thin-film approximation: hue offset = f(1 − N·V)).
- Warm inner glow (amber) near the bell base, cool tint at the top.
- Arms are **thick, tapered, wavy ribbons** (4–8), not hair-thin tentacles. Bubbles inside the arms too.
- Sharp, broad specular streaks along the dome's curvature.

### Style B: Vinyl Toy (`ref-vinyl-manta.jpg`)

- Saturated cobalt top surface, **white underside that wraps up around the wing edges** (a rim band visible from above).
- **White oval spots** scattered on the top. Density fades toward the center line; spot size varies. Generate procedurally with seeded jittered Poisson points in wing UV space.
- Glossy soft plastic: medium roughness, one large soft highlight, no fresnel glow.
- Small, round, glossy black eyes at the base of the cephalic fins. The cephalic fins curl down and inward like a horseshoe.
- Short dorsal fin and a long, thin tail. A soft contact shadow is optional (drawn as a blurred ellipse sprite under the creature only in Studio).

### Style C: Glow Frill (`ref-glow-frill-fish.jpg`)

- Soft pink body with subsurface-like falloff: brighter at the thin parts, a peach core.
- **Ruffled, layered membranes** (many frills along the back, belly and tail). Each is translucent bluish-lilac with fine **radial veins**, drawn in the shader from membrane UVs.
- **Glow bulbs:** thin filaments ending in small bright bulbs (warm white). Sparse on the body, clustered at the frill tips. Render them with additive blending, plus a cheap bloom sprite (no full-screen post-process on the overlay).
- Small dark-purple glossy eye, rounded head, small paddle-shaped pectoral fins.

### Style D (already built): Candy Jelly

This is the current draft's look: a fresnel rim, sharp highlight, darker core, adjustable clarity, and colored radial canals. Keep it as the default.

---

## 4. Creature document (schema)

Versioned JSON, validated with a strict schema (zod or valibot) in `packages/creature/schema`. Generation is **deterministic** for the same document and seed.

```jsonc
{
  "schema": "fishbox.creature",
  "version": 1,
  "id": "c_01J…", // stable
  "name": "Lilac Glass",
  "archetype": "jellyfish", // jellyfish | manta | frillfish
  "seed": 48213,
  "style": "glass-jelly", // candy-jelly | glass-jelly | vinyl-toy | glow-frill
  "parts": [
    {
      "id": "bell",
      "type": "bell",
      "parent": null,
      "params": { "radius": 1.0, "height": 0.82, "rimThickness": 0.12, "flare": 0.08 },
      "material": "m_body",
      "visible": true,
      "locked": false,
    },
    {
      "id": "arms",
      "type": "oralArms",
      "parent": "bell",
      "params": { "count": 6, "length": 2.4, "width": 0.15, "frill": 0.6 },
      "material": "m_arms",
    },
  ],
  "materials": {
    "m_body": {
      "base": "#a78bfa",
      "deep": "#3b1d8f",
      "clarity": 0.7,
      "iridescence": 0.5,
      "bubbles": { "density": 0.4, "size": [0.005, 0.03] },
    },
  },
  "motion": { "pulsePeriod": 2.2, "pulseStrength": 0.36, "waveAmp": 0.24, "tiltMax": 0.45 },
}
```

### Parameter ranges (V1)

| Archetype | Part                  | Parameters (range)                                                                   |
| --------- | --------------------- | ------------------------------------------------------------------------------------ |
| jellyfish | bell                  | radius 0.4–2, height 0.4–1.2 × radius, rimThickness 0–0.25, flare 0–0.2, canals 0–16 |
|           | tentacles             | count 0–32, length 1–6, thickness 0.005–0.06                                         |
|           | oralArms              | count 0–8, length 0.5–4, width 0.03–0.3, frill 0–1                                   |
| manta     | body                  | width 0.5–2, length 0.4–1.5, thickness 0.05–0.4                                      |
|           | wings (mirrored pair) | span 1–4, chord 0.4–1.5, sweep −10°–40°, tipCurl 0–1, thickness 0.02–0.2             |
|           | cephalicFins          | length 0.1–0.6, curl 0–1                                                             |
|           | tail                  | length 0.5–4, thickness 0.01–0.08, segments 8–64                                     |
| frillfish | body                  | length 0.6–2.5, girth 0.2–0.8                                                        |
|           | frills                | rows 1–6, perRow 3–20, ruffle 0–1, veinDensity 0–1                                   |
|           | glowFilaments         | count 0–200, length 0.05–0.4, bulbSize 0.01–0.05                                     |

Validation clamps values to these ranges and rejects unknown keys. The app never silently drops data.

---

## 5. Rendering

### Material system

- One "uber" `ShaderMaterial` per style family with feature flags (`#define`), sharing common GLSL (pulse functions, fresnel, iridescence, veins, spots).
- Port the jelly shader from the draft as the baseline.
- `MeshPhysicalMaterial` is acceptable only in Studio's opaque viewport, and for GLB export (section 10).

### Transparency on a transparent overlay (hard constraints learned from the draft)

- The renderer uses `alpha: true, premultipliedAlpha: true`. Shaders output **premultiplied** color (`vec4(col * a, a)`). Otherwise edges halo over the desktop.
- **No real transmission or refraction on the overlay:** there is no opaque background to sample. Fake it with a darker core, fresnel rims, bubble highlights, and iridescence.
- Draw order per creature: bell back faces → inner organs → arms and tentacles → bell front faces. Across creatures, sort far to near every frame. `depthWrite: false` on translucent parts.
- Glow uses additive blending, which on the overlay adds light to the desktop below. Cap the intensity so white desktops don't blow out.

### Performance budgets (targets; measure on the user's Windows machine)

- Per creature: ≤ 40k triangles and ≤ 8 draw calls (merge strands; instance bubbles and bulbs).
- FIshbox: 60 fps with 10 creatures on an integrated GPU. Drop to 30 fps when idle or on battery. Pause when a full-screen app is in front.
- Never allocate per frame in the hot path (the draft still does; fix when porting).

---

## 6. Animation and behavior

All formulas are pure functions in `packages/creature/anim` and `packages/behavior`, with unit tests.

- **Jellyfish pulse** (from the draft): `pulse(ph)` contracts fast (28% of the period) and relaxes slowly. Bell scale is `1 − 0.36·k·(0.3 + 0.7·s)`, with height stretch `+0.32·k`. Phase lags with distance from the apex. Tentacles carry a travelling wave whose phase lags with length. Propulsion happens only on contraction.
- **Manta flap:** wing vertical displacement is `A·(x/span)^1.5 · sin(ωt − k·x)`, a wave travelling from root to tip. The tail follows with delay, and the body bobs slightly at 2ω. Cephalic fins sway softly. The tail must never be rigid (it was the reviewer's first rejection in the reference video).
- **Frill fish:** the body swims with an S-wave (amplitude rising toward the tail). Frills flutter with high-frequency, low-amplitude waves that vary per frill. Glow filaments behave like damped springs that trail the motion.
- **Overlay behavior:** roam between random goals; creatures sink instead of diving. Tilt is capped (0.45 rad, 0.9 when startled). Bodies keep apart through a separation force, flee the pointer, and startle on click. Bells stay inside the screen bounds.

---

## 7. FIshbox overlay (apps/fishbox)

- Port the legacy Tauri overlay: transparent, always on top, skip-taskbar, tray menu (show/hide, creature count, style, pause, quit).
- **Click-through except on creatures:** poll the cursor (the legacy approach). Hit-test against creature screen-space bounds (a coarse ellipse first, then a pixel alpha readback at 1×1 if needed). Toggle ignore-cursor-events accordingly.
- Multi-monitor: V1 covers the primary monitor. Spanning all monitors is a setting for later.
- Settings and creature roster are saved as JSON in the app data directory.

---

## 8. Creature Studio (apps/studio), V1 scope

This replaces v1 prompt sections 7–9 with a scope that can be finished:

- **Viewport:** orbit, zoom and pan. Grid, axis helpers, wireframe toggle. Front, side, top and perspective views. Reset camera.
- **Parts tree:** select, hide/show, lock, rename. Selecting a part highlights it in the viewport.
- **Inspector:** sliders generated from the schema ranges in section 4, plus a material panel (color, deep color, clarity, iridescence, spots, veins, bubbles).
- **Undo/redo** via a command pattern. Every edit, including AI edits, is a command.
- **Styles:** the 4 styles from section 3, plus "save custom preset". The other 10 styles from v1 are planned and must not appear in the UI until implemented.
- **Mirror** for paired parts (wings, fins). Duplicate and delete parts where the archetype allows.
- Free transform gizmos come in a later milestone. Parameter-driven editing comes first.
- **UI framework:** Svelte 5 for Studio's many panels (decided by the user); FIshbox stays framework-free.
- **Thai-friendly UI:** Thai labels, IBM Plex Sans Thai / Noto Sans Thai, no fixed-width text boxes.

---

## 9. AI creator and editor

- The **provider interface** lives on the Rust side. The API key is stored in Windows Credential Manager (`keyring` crate) and never reaches the webview, logs, files or git.
- **Model choice:** the model ID is a setting, not hardcoded in source.
- **Creator:** a Thai or English description becomes a structured `CreatureDocument` (JSON schema sent as tool input), validated against section 4, then built. Show a preview with Accept / Retry / Discard.
- **Editor:** an instruction becomes an allowlisted command list, for example:
  ```json
  [
    { "op": "scaleParam", "target": "wings", "param": "span", "factor": 1.3 },
    { "op": "setMaterial", "target": "m_body", "field": "base", "value": "#7c3aed" }
  ]
  ```
  Allowed ops: `setParam`, `scaleParam`, `setMaterial`, `setStyle`, `addPart`, `removePart`, `setVisibility`.
  - Each command validates its target and range; the user sees a diff preview and must confirm.
  - Accepted commands enter undo/redo.
- If a request asks for something unsupported, say so and offer the closest supported result.
- Never execute AI-produced code, shell commands or SQL.
- The app stays fully usable without AI.

---

## 10. Persistence and export

- **V1 persistence:** versioned JSON files plus autosave and backups in the app data directory. Migrations are keyed by `version`; an unknown future version gives a clear error.
- **SQLite** comes only when the library needs search, tags and thumbnails at scale (M8).
- **GLB export:** custom shaders do not survive. Bake to `MeshPhysicalMaterial` approximations plus vertex colors. Export procedural animation as sampled morph targets or a skinned approximation where practical. Report what was lost in an export summary dialog.
- **Round-trip test:** export → re-import → compare triangle counts and bounds.

---

## 11. QA process (the "Check" loop, proven on the jellyfish draft)

Every visual change goes through this loop before reaching the user:

1. **Deterministic capture:** the page exposes `step(n)`. Playwright disables `requestAnimationFrame`, steps at 30 fps, and screenshots each frame. Real-time video is too slow on SwiftShader. Produce a 12 s clip per background (light desktop, dark sea), contact sheets (1 fps, 4×3), and a close-up pulse strip of one large creature.
2. A **read-only reviewer subagent** grades PASS/FAIL with frame-cited evidence for:
   - **Shape:** silhouette reads as the archetype; proportions are within schema ranges; no broken or dotted strands.
   - **Skin:** gloss, rim and translucency; readable on both backgrounds; no halos or sorting pops.
   - **Motion:** pulse or flap visible across frames 0.2 s apart; trailing parts flow; posture is natural; nothing clips the screen edge; no heavy overlap.
   - **UI:** controls do what they say; Thai text is not clipped.
3. Fix until it passes, then send the user a short clip plus a playable page. Record the rounds (✗ ✗ ✓) in the report.
4. **Unit tests:** schema validation, command application and undo, pulse/steering math, deterministic generation (same seed gives the same vertex hash), geometry validity (no NaN, indices in range).
5. **CI:**
   - typecheck, test, format check on Linux;
   - `cargo check` for the Windows target;
   - a Windows installer build as an artifact for the user to try.

---

## 12. Working rules

- Reply to the user in Thai. Report honestly what was tested and what was not, especially anything Windows-only.
- Never ask the user to paste secrets into chat. Use the environment's credential mechanism.
- No AI model names in code, comments, commit messages or PR text.
- Work on feature branches and open draft PRs. Never push to a default branch directly, and never force-push someone else's work. (The user approved this policy; see section 15.)
- No destructive repository operations without explicit approval.
- Do not build empty placeholder panels. Planned features are labelled as planned or left out.

---

## 13. Milestones (revised order and status)

Status: ✅ done and verified · 🟡 partial · ⬜ not started

| #   | Milestone                                                                                                                                                                  | Exit criteria                                                                                   | Status                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| D1  | Jellyfish draft (browser)                                                                                                                                                  | 3-round review passed; playable page + clip delivered                                           | ✅                                                |
| M0  | Monorepo foundation in FIshbox: pnpm workspaces, `packages/creature`, `apps/fishbox` (Tauri), CI, docs                                                                     | `pnpm typecheck`, `pnpm test` and `cargo check` (Windows target) pass; CI produces an installer | 🟡 local checks pass; waiting for CI + installer  |
| M1  | Port the draft into `packages/creature` + `packages/behavior`: schema v1, deterministic builder, jelly material, unit tests, no per-frame allocation                       | Same visual result as D1, reviewer PASS, tests green                                            | ✅ reviewer PASS (2 rounds), 18 unit tests        |
| M2  | FIshbox overlay on Windows: transparent full screen, click-through except creatures, tray, settings JSON, pause rules                                                      | **User confirms on Windows**: swims smoothly and clicks pass through to the desktop             | 🟡 built; waiting for the user to test on Windows |
| M3  | Styles A–C + archetypes: glass jelly (bubbles, iridescence, thick rim), vinyl manta (spots, white rim, curled cephalic fins, flap), glow frill fish (frills, veins, bulbs) | Reviewer PASS per archetype against its reference image's look                                  | ⬜                                                |
| M4  | Studio vertical slice: viewport, parts tree, schema-driven inspector, reset, save/open JSON                                                                                | Edit manta wing span, body width and tail length live; save, reopen, identical result           | ⬜                                                |
| M5  | Studio editing: undo/redo, mirror, duplicate/delete, lock/hide, custom style presets                                                                                       | Edits never corrupt unrelated parts (tests)                                                     | ⬜                                                |
| M6  | Send creature Studio → FIshbox (shared roster file)                                                                                                                        | A creature made in Studio swims on the desktop                                                  | ⬜                                                |
| M7  | AI creator (Rust provider, keyring, structured output, preview/accept)                                                                                                     | A Thai prompt yields a valid document and real geometry                                         | ⬜                                                |
| M8  | AI editor (allowlisted commands, diff preview, undo) + library (SQLite, search, thumbnails)                                                                                | "ทำปีกให้กว้างขึ้น 30%" changes the mesh and is undoable                                             | ⬜                                                |
| M9  | Export: GLB with baked materials + loss report; project backup/restore                                                                                                     | Round-trip test passes; file opens in an external viewer                                        | ⬜                                                |
| M10 | Release: signed installer, docs, tested-hardware notes                                                                                                                     | Installed and verified on the user's Windows machine                                            | ⬜                                                |
| M11 | Genetics bridge (port Mochimon genetics; genes → schema params)                                                                                                            | Deterministic inheritance tests; offspring renders                                              | ⬜ (deferred)                                     |

Implement one milestone at a time. After each one, report:

- what was built and which files changed;
- how to try it;
- test, typecheck and build results;
- what is not verified (Windows/GPU) and any known defects;
- the next milestone.

---

## 14. What changed from v1 (and why)

1. **Repo and context corrected:** the wrong repo name was replaced. Existing Mochimon code and the FIshbox draft are now the starting point instead of a greenfield rebuild.
2. **The two products are unified:** FIshbox (the user's chosen overlay app) and the Studio share one engine. FIshbox goes first because it was the kickoff decision.
3. **First showcase follows the user's choice:** jellyfish first (decided at kickoff, already drafted). Manta follows in M3 with the vinyl look from the new reference.
4. **Art direction is concrete:** three references became measurable shader features.
5. **Feasibility notes added:** no real transmission on a transparent overlay; premultiplied alpha is mandatory; draw-order rules apply.
6. **Scope trimmed for V1:** 14 styles → 4; SQLite deferred to M8; transform gizmos deferred.
7. **Additions:** schema example, parameter ranges, animation formulas, performance budgets, the QA "Check" loop, a revised milestone table with status.
8. **AI security tightened:** the key stays on the Rust side, the model ID is a setting, and AI output is limited to allowlisted commands.

---

## 15. Decisions and open questions

Decided by the user (2026-12-03):

1. **Studio location:** in this repo, as `apps/studio`, sharing the engine.
2. **Studio UI framework:** Svelte 5.
3. **Push policy:** Claude may push to feature branches and open draft PRs on its own. Never push straight to the default branch.
4. **Order:** M0–M2 first (the FIshbox overlay on Windows).

Still open:

5. **Next archetype after M2:** glass jelly, vinyl manta, or glow frill fish?
6. Is an AI provider account available for M7? (Do not paste keys in chat. They go into the app's secure settings or the environment's credential store.)
