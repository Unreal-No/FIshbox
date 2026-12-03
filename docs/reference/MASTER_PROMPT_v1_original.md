# MOCHIMON CREATURE STUDIO
## Master Project Brief & Claude Code Implementation Prompt

> **Purpose:** Give this file to Claude Code as the primary project specification and implementation instruction.
>
> **Project type:** New Windows desktop application  
> **Product:** Procedural 3D Creature Creation Studio with AI-assisted generation and editing  
> **Primary language:** Thai-friendly UI; Thai and English natural-language AI input  
> **Development approach:** Build incrementally, test every milestone, and never report unfinished work as complete.

---

# 1. Repository and GitHub Working Instructions

The user has a GitHub workspace/repository shown as:

- **Repository/workspace name:** `nakhon-rayong-data-center`
- **Branch shown:** `main`

Before making changes:

1. Inspect the current repository, branch, directory structure, existing files, Git status, and recent commits.
2. Confirm whether this repository already contains an unrelated application or production data-center project.
3. Do not delete, overwrite, rename, or restructure existing files without explicit approval.
4. If the repository is unrelated to Mochimon, create Mochimon as a clearly separated subdirectory:
   `apps/mochimon-creature-studio/`
   If the repository is empty or the user explicitly wants Mochimon at the root, use the root instead.
5. Do not assume that a GitHub repository is already cloned or that GitHub credentials are configured. Verify the available environment.
6. Do not expose, print, commit, or store API keys, access tokens, passwords, or other secrets.
7. Do not push to GitHub unless the user has explicitly authorized pushing. Local commits may also be made only when requested.
8. Before any destructive or repository-wide operation, explain the impact and request approval.

If Claude Code is running in a cloud GitHub workspace, use the currently opened repository and branch. Do not create a second repository unless asked.

---

# 2. Product Vision

Build **Mochimon Creature Studio**, a professional desktop application for creating, editing, animating, saving, and exporting original fantasy creatures.

The application must generate **real, editable 3D geometry from code**. It must not be merely:

- A static image generator
- A gallery of pre-rendered images
- A UI mockup with nonfunctional controls
- A viewer that only displays imported models

The first showcase creature is an original **Manta Jelly**: a glossy, fantasy manta-ray/jellyfish-inspired creature with a central body, broad wings, fins, and a tail. Its parts, proportions, colors, materials, and style should be editable independently.

Do not copy copyrighted character designs. Create original geometry and original designs.

## Core product goals

1. Generate creatures procedurally from parameters.
2. Select and edit individual body parts.
3. Change proportions, shape, materials, colors, and patterns.
4. Support multiple visual styles through extensible presets.
5. Create procedural and rig-based animations.
6. Generate creatures from natural-language descriptions using AI.
7. Edit existing creatures through natural-language instructions.
8. Save projects and reopen them with editable parameters.
9. Import and export supported 3D formats.
10. Provide extension points for future genetics, inheritance, mutation, and breeding systems.

---

# 3. Target Platform and Technology

## Platform

- Windows 10 and Windows 11 desktop
- Offline-first for core modeling and editing
- AI features require a configured provider and network access unless a local provider is added later

## Preferred technology stack

### Desktop shell
- Tauri 2
- Rust

### Frontend
- Svelte 5
- TypeScript
- Vite

### 3D engine
- Three.js
- WebGL2
- `BufferGeometry`
- `ShaderMaterial` where appropriate
- OrbitControls or equivalent camera controls
- GLTFLoader and GLTFExporter

### Data and persistence
- SQLite
- Versioned JSON project format
- A storage abstraction such as `SaveStore`

### Testing and tooling
- pnpm
- Vitest
- Playwright where appropriate
- TypeScript strict mode
- Rust unit tests
- Formatting and linting tools compatible with the selected stack

Use maintained, mutually compatible package versions. Document the versions actually installed. Do not invent version numbers or claim compatibility without checking.

**Important:** Verify the available Node.js, pnpm, Rust toolchain, Windows build tools, and WebView2 environment before implementation. If the current environment is Linux or a cloud container, build and test what is supported there, and clearly document which Windows-specific packaging checks still require a Windows machine.

---

# 4. Application Architecture

Keep the application modular and separate the following concerns.

## A. Desktop layer

- Window and application lifecycle
- Native file dialogs
- Secure file operations
- Application settings
- Credential storage integration
- Platform-specific functionality

## B. UI layer

- Main workspace
- Toolbar
- Creature library
- Parts explorer
- Properties inspector
- Material editor
- Animation timeline
- AI assistant
- Logs and diagnostics

## C. 3D engine layer

- Scene management
- Renderer
- Camera
- Lighting and environment
- Geometry generation
- Materials and shaders
- Selection and transforms
- Animation
- Resource lifecycle and disposal

## D. Creature layer

- Creature document/schema
- Creature parameters
- Body-part definitions
- Generator registry
- Geometry generators
- Style presets
- Validation

## E. AI layer

- Provider abstraction
- Prompt construction
- Structured output schemas
- Command validation
- Preview and confirmation
- Error handling and usage reporting

## F. Persistence layer

- SQLite repository
- Versioned project files
- Autosave
- Undo/redo history
- Backup and restore
- Migration strategy

Avoid giant components, circular dependencies, and monolithic files. Keep core modeling logic independent of Svelte components.

---

# 5. Procedural Creature Generator

Build a parameter-driven procedural modeling engine.

## Initial body-part types

- Main body
- Head
- Eyes
- Mouth
- Wings
- Fins
- Tail
- Tentacles
- Legs
- Arms
- Horns
- Ears
- Spikes
- Decorative elements

Each component should have, as appropriate:

- Stable unique ID
- Component type
- Display name
- Parent/child relationship
- Transform (position, rotation, scale)
- Geometry parameters
- Material reference
- Visibility
- Lock state
- Editable state

## Geometry requirements

Implement reusable geometry-generation utilities for:

- Vertex and index generation
- Normals
- UV coordinates
- Smooth and flat shading
- Symmetry and mirroring
- Curves and tapered forms
- Mesh validation
- Geometry regeneration
- Correct disposal of replaced GPU resources

Geometry must be generated from parameters rather than static images.

Use stable component IDs. Editing one part must not unnecessarily destroy or recreate unrelated parts.

Use deterministic generation when the same parameters and seed are supplied.

---

# 6. First Showcase Creature: Manta Jelly

The first vertical slice must generate a complete, original Manta Jelly creature.

## Initial editable parameters

### Body
- Width
- Length
- Height/thickness
- Front/back profile
- Smoothness
- Symmetry

### Wings
- Enabled/disabled
- Span
- Width
- Thickness
- Curvature
- Tip shape
- Sweep/back angle

### Tail
- Enabled/disabled
- Length
- Thickness
- Segment count
- Curvature
- Tip shape

### Optional details
- Eyes
- Fins
- Tentacles
- Glow markings
- Decorative patterns

The initial Manta Jelly does not need a complex production-grade anatomical mesh, but it must be a coherent, visually recognizable 3D creature with real editable geometry.

## Required first-slice interactions

- Display the creature in a real Three.js viewport.
- Orbit, zoom, and pan the camera.
- Select the body, left wing, right wing, and tail independently.
- Adjust wing span and see the actual mesh update.
- Adjust body width and tail length and see the actual mesh update.
- Change material color and roughness.
- Reset the creature to its initial parameters.
- Save and reopen the creature project.

---

# 7. Creature Parts Editor

Implement:

- Select individual parts
- Move, rotate, and scale
- Mirror
- Duplicate
- Delete
- Parent/unparent
- Lock/unlock
- Hide/show
- Rename
- Selection highlighting
- Transform gizmos
- Undo/redo

Geometry-specific controls should be shown in the inspector for the selected component.

Provide:

- Grid and axis helpers
- Wireframe mode
- Solid mode
- Normal visualization if practical
- Front, side, top, and perspective camera views
- Reset camera

Do not present controls that do nothing. If a feature is not implemented, label it as planned or omit it from the active UI.

---

# 8. Style Engine

Create an extensible style-preset system. Styles must be independent of creature geometry wherever practical.

Initial style families:

1. Glossy 3D
2. Jelly
3. Vinyl Toy
4. Ceramic
5. Metallic
6. Realistic Fantasy
7. Stylized Fantasy
8. Chibi
9. Toon
10. Cel Shading
11. Low Poly
12. Soft Clay
13. Holographic
14. Translucent

Each preset should define compatible rendering and material settings. Allow users to save custom presets.

Do not claim physically accurate transparency or transmission unless the renderer implementation actually supports it. Provide graceful fallbacks for unsupported GPU features.

---

# 9. Material and Texture Studio

Implement editable material properties:

- Base color
- Roughness
- Metalness
- Transparency/opacity
- Emissive color and intensity
- Clearcoat where supported
- Transmission where supported
- Normal map support
- Procedural patterns

Initial procedural pattern types:

- Gradient
- Noise
- Spots
- Stripes
- Scales
- Glow patterns

Allow different body parts to use different materials.

Provide reusable material presets and real-time viewport updates.

---

# 10. Animation System

Design an extensible animation architecture.

Initial animation targets:

- Idle
- Floating
- Swimming
- Flying
- Walking
- Wing flapping
- Tail movement
- Turning

Support a practical combination of:

- Procedural animation
- Bone-based animation where implemented
- Adjustable animation parameters
- Playback and pause
- Looping
- Timeline or simple clip controls
- Animation preview

Do not claim skeletal rigging is complete if only procedural transforms are implemented. Document the distinction.

---

# 11. AI Creature Creator

Users should be able to describe a creature in Thai or English.

Example:

> Create a blue fantasy manta ray with wide wings, a long tail, glowing eyes, and glossy translucent skin.

The AI workflow must:

1. Interpret the request.
2. Produce a structured creature specification.
3. Validate that specification against a strict schema.
4. Pass valid parameters to the procedural engine.
5. Generate actual geometry.
6. Apply material and style settings.
7. Display the result in the viewport.
8. Let the user accept, revise, or reject it.

AI must never claim a creature was generated if no actual geometry was created.

If a request includes unsupported features, explain the limitation and offer the closest supported result.

---

# 12. AI Creature Editor

Users should be able to edit an existing creature using natural language.

Example instructions:

- Make the wings 30% wider.
- Make the body shorter.
- Add two extra tails.
- Change the material to glossy purple.
- Make the eyes larger.
- Add translucent fins.
- Change the style to Chibi.
- Make the creature more realistic.

Convert AI output into validated structured edit commands.

Requirements:

- Strict command schema
- Allowlisted operations
- Parameter range validation
- Target component validation
- Preview before applying
- Explicit user confirmation
- Undo/redo integration
- Clear error messages

**Security rule:** Never execute arbitrary AI-generated JavaScript, TypeScript, Python, Rust, shell commands, or SQL. AI may only return structured data interpreted by trusted application code.

---

# 13. AI Provider Architecture

Create a provider-independent interface.

Initial provider:
- Anthropic Claude API

Prepare extension points for:
- Other hosted AI providers
- OpenAI-compatible APIs
- Local AI providers in a future release

Requirements:

- Provider configuration
- Model selection
- Connection testing
- Request timeout
- Retry policy where safe
- Error handling
- Usage tracking where available
- Provider-specific request/response adapters

Never hardcode API keys.

Do not place secrets in source files, project JSON, logs, screenshots, or Git commits. Use an appropriate secure credential-storage mechanism for Windows. If secure storage is unavailable in the current environment, document the limitation and use a safe development-only approach that does not commit credentials.

The application must remain usable without AI connectivity.

---

# 14. Creature Library and Persistence

Implement:

- Create project
- Save project
- Open project
- Duplicate creature
- Rename creature
- Delete creature with confirmation
- Search
- Categories
- Tags
- Favorites
- Thumbnails
- Autosave
- Version history where practical
- Backup and restore

Store editable creature parameters and document structure, not only exported meshes.

Use a versioned project schema. Include migration handling or a clear incompatibility message for unsupported project versions.

---

# 15. Import and Export

Initial target formats:

- GLB
- glTF
- Mochimon project JSON

Support:

- Export complete creatures
- Export selected parts where supported
- Import GLB/glTF
- Save project backups
- Restore projects

Preserve material and animation information where supported by the implementation.

Clearly report unsupported features, lost data, or export limitations. Validate exported files with a real round-trip test where possible.

---

# 16. Future Genetics Architecture

Prepare clean extension points for a future genetics system, without allowing it to delay the first usable editor.

Potential future data concepts:

- Genome
- Genotype
- Alleles
- Dominant/recessive traits
- Polygenic traits
- Mutation
- Inheritance
- Breeding
- Lineage
- Pedigree

Genetics should eventually map inherited traits to the same validated creature parameters used by the procedural engine.

Do not build a fake genetics UI in the initial release.

---

# 17. User Interface and Experience

Create a professional desktop creative-tool interface.

Visual direction:

- Clean
- Modern
- Professional 3D software
- Clear typography
- Neutral workspace
- Useful visual hierarchy
- Dark and light themes if practical
- Thai-friendly text layout

Suggested main layout:

### Left panel
- Project explorer
- Creature library
- Parts explorer

### Center
- 3D viewport
- Camera controls
- Selection and transform tools

### Right panel
- Properties inspector
- Geometry parameters
- Material settings

### Bottom panel
- Animation timeline
- History
- Logs

### AI panel
- Natural-language input
- Generation instructions
- Editing instructions
- Preview changes
- Accept/reject

Do not make the application look like a generic AI dashboard. Prioritize the 3D workspace.

---

# 18. Suggested Project Structure

Use this as a target architecture, adapting it to the actual repository and build setup:

```text
mochimon-creature-studio/
├── src-tauri/
│   ├── src/
│   │   ├── commands/
│   │   ├── services/
│   │   ├── storage/
│   │   └── main.rs
│   └── tauri.conf.json
├── src/
│   ├── app/
│   ├── components/
│   │   ├── workspace/
│   │   ├── inspector/
│   │   ├── toolbar/
│   │   └── panels/
│   ├── engine/
│   │   ├── renderer/
│   │   ├── camera/
│   │   ├── lighting/
│   │   ├── geometry/
│   │   ├── shaders/
│   │   └── scene/
│   ├── creatures/
│   │   ├── generators/
│   │   ├── body-parts/
│   │   ├── parameters/
│   │   └── presets/
│   ├── materials/
│   ├── styles/
│   ├── animation/
│   ├── editor/
│   ├── ai/
│   │   ├── providers/
│   │   ├── commands/
│   │   ├── validation/
│   │   └── assistant/
│   ├── genetics/
│   ├── library/
│   ├── export/
│   └── stores/
├── docs/
├── tests/
├── assets/
├── package.json
└── README.md
```

Do not create every directory as an empty placeholder. Create modules when they are needed by an implemented feature.

---

# 19. Performance, Reliability, and Quality

Requirements:

- TypeScript strict mode
- Avoid unnecessary `any`
- No fake interactions
- No silent errors
- No broken geometry
- No GPU resource leaks
- Correct disposal of replaced geometries, materials, textures, and render targets
- Efficient rendering and geometry regeneration
- Adjustable rendering quality
- Responsive editor controls
- Stable project persistence
- Graceful handling of missing GPU capabilities

Performance targets are goals, not guarantees:

- Aim for 30–60 FPS depending on scene complexity and hardware.
- Avoid freezing the UI during expensive operations.
- Avoid excessive allocations.
- Support multiple creatures within reasonable hardware limits.
- Document tested hardware and known limitations.

---

# 20. Security Requirements

- Validate all AI-generated commands.
- Restrict file operations to approved user-selected paths.
- Never execute AI-generated shell commands.
- Never execute arbitrary generated code.
- Secure API credentials.
- Validate imported project files and JSON.
- Handle malformed files safely.
- Avoid exposing secrets in logs.
- Keep application permissions minimal.
- Do not commit local secrets or credentials.

---

# 21. Development Roadmap and Milestones

Implement one milestone at a time.

## M0 — Foundation and Architecture

- Inspect repository and environment.
- Confirm project location and avoid conflicts with existing repository content.
- Initialize Tauri 2, Rust, Svelte 5, TypeScript, and Vite.
- Set up package management.
- Establish application shell and basic navigation.
- Establish logging and error handling.
- Establish test and build commands.
- Create core project documentation.

**Exit criteria:** Application starts in the supported development environment; type checking and baseline tests pass.

## M1 — Procedural 3D Foundation

- Initialize Three.js renderer.
- Create scene, camera, lights, and viewport.
- Add orbit, zoom, and pan.
- Add grid and axis helpers.
- Create parameter-driven geometry utilities.
- Establish geometry lifecycle and disposal rules.

**Exit criteria:** A real 3D mesh is generated and displayed interactively.

## M2 — Manta Jelly Vertical Slice

- Generate the Manta Jelly body.
- Generate left and right wings.
- Generate tail.
- Add independent component selection.
- Add editable body, wing, and tail parameters.
- Update geometry when parameters change.
- Add initial material controls.
- Add reset-to-default behavior.

**Exit criteria:** User can edit the actual Manta Jelly geometry in the viewport.

## M3 — Parts Editor

- Parts explorer
- Selection and transform controls
- Visibility and lock
- Duplicate and delete
- Undo/redo
- Component inspector

**Exit criteria:** User can edit independent parts without corrupting unrelated geometry.

## M4 — Style and Material Engine

- Initial style presets
- Material editor
- Color and roughness
- Supported transparency/effects
- Procedural patterns
- Save custom presets

**Exit criteria:** Styles and materials can be changed and saved.

## M5 — Animation

- Initial procedural animations
- Playback controls
- Adjustable parameters
- Animation persistence where implemented

**Exit criteria:** At least one creature animation works reliably and can be previewed.

## M6 — AI Creature Creator

- Provider abstraction
- Claude adapter
- Structured creature specification
- Schema validation
- Geometry generation from validated specification
- Preview and confirmation

**Exit criteria:** AI request produces a real procedural creature from validated data.

## M7 — AI Creature Editor

- Structured edit commands
- Component targeting
- Parameter validation
- Preview/accept/reject
- Undo integration

**Exit criteria:** AI can modify a selected existing creature through validated commands.

## M8 — Library and Persistence

- SQLite storage
- Save/open
- Search and categories
- Autosave
- Backup and restore
- Project schema versioning

**Exit criteria:** Editable projects survive application restart and can be reopened.

## M9 — Genetics Extension

- Genome and allele data structures
- Trait mapping
- Inheritance and mutation design
- Tests for deterministic inheritance

**Exit criteria:** A tested genetics prototype can produce creature parameters. This milestone may be deferred beyond V1.

## M10 — Export, Packaging, and Release

- GLB/glTF export
- Project JSON export
- Import validation
- Windows packaging
- Installer testing
- Final documentation

**Exit criteria:** A Windows build is verified on a Windows environment and export files pass validation.

---

# 22. Required Documentation

Create and maintain:

- `README.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT_ROADMAP.md`
- `docs/3D_ENGINE_DESIGN.md`
- `docs/AI_SYSTEM_DESIGN.md`
- `docs/DATA_MODEL.md`
- `docs/TEST_PLAN.md`
- `docs/BUILD_AND_RELEASE.md`

Documentation must reflect the implementation that actually exists. Clearly mark planned features as planned.

---

# 23. Acceptance Criteria for V1

The V1 release is not complete unless the following are demonstrated:

1. Windows application launches successfully.
2. A real procedural Manta Jelly model can be generated.
3. The model can be rotated and viewed from multiple angles.
4. Body, left wing, right wing, and tail can be selected independently.
5. Geometry parameters change the actual model.
6. Materials and at least the implemented style presets can be changed.
7. Creature projects can be saved and reopened.
8. AI can generate a structured creature specification when configured.
9. AI can modify an existing creature through validated commands.
10. AI modifications produce actual geometry or material changes.
11. Undo/redo works for supported edits.
12. GLB export produces a valid file.
13. TypeScript checks pass.
14. Automated tests pass.
15. Windows packaging is documented and verified on Windows.

Do not mark unavailable or untested capabilities as complete.

---

# 24. Mandatory Claude Code Workflow

## First response: inspect and plan

Before implementation:

1. Inspect the repository and current Git branch.
2. Inspect Git status and existing project files.
3. Inspect available development tools and versions.
4. Identify whether the repository contains an existing unrelated project.
5. Recommend the safest project directory.
6. Present a concise implementation plan and any blocking environment issues.

Do not overwrite existing repository files.

## Then implement M0

After inspection, implement M0 only.

Create the required documentation and minimal working application foundation.

Run all checks available in the current environment.

## Then implement M1 and M2

Prioritize the working 3D viewport and Manta Jelly vertical slice.

Do not build a large collection of empty panels or placeholder screens before the 3D engine works.

## Continue milestone by milestone

After every milestone, report:

- What was implemented
- Files created or modified
- What works and how to test it
- What remains incomplete
- Test results
- Type-check results
- Build results
- Environment limitations
- Known defects
- Next milestone

Do not report success before a command or test has actually succeeded.

Do not silently skip failing tests.

If a technical limitation occurs, explain it and propose a practical alternative.

Ask for user approval before destructive repository changes, external publishing, pushing to GitHub, or any action that could overwrite user work.

---

# 25. First Task to Execute Now

Start by inspecting the currently opened GitHub repository and environment.

Then:

1. Report the repository name, branch, Git status, and current structure.
2. Determine whether Mochimon should be created in the repository root or in `apps/mochimon-creature-studio/`.
3. Check the available Node.js, pnpm, Rust, Cargo, and platform build tools.
4. Identify any missing prerequisites.
5. Propose the exact M0 file changes.
6. Implement M0 only after confirming there is no risk of overwriting unrelated work.
7. Run available tests and builds.
8. Report the result and wait for the next milestone instruction.

**Do not attempt to implement all milestones in one run.**

---

# Final Product Principle

Build a real, extensible procedural 3D creature studio.

The highest priority is:

**A WORKING PROCEDURAL 3D ENGINE FIRST.**

Then build the Manta Jelly generator, parts editor, style and material engine, animation, AI creator/editor, creature library, genetics, and release packaging.

Quality, editability, security, and maintainability are more important than a large number of unfinished features.
