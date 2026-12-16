---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/components/environments/EnvironmentLauncher.tsx","src/components/canvas/StructuralCanvas.tsx"]
---

# Desktop Workbench & Environment Launcher

- **Scope:** Full desktop application shell (`src/App.tsx`), Environment Launcher (`src/components/environments/EnvironmentLauncher.tsx`), Tool Windows, Multi-level Canvas, and Payload Studio.
- **Visitor Mode:** Operate

## Audience & Task

Engineers, architects, and QA analysts organizing local software repositories into named Environments, mapping cross-project architecture, tracing method execution flows, inspecting class blueprints, and validating payloads offline.

## Constraints

- Zero emojis anywhere in UI; authored multi-tone colored SVG icons only.
- Universal software engineering copy (no "Java legado" phrasing or chat-specific domain examples in UI text).
- Larger expressive JetBrains New UI-scale icons (18-20px on rails/headers, 15-16px in trees/cards), magnifying glass on search inputs, colored language badges on projects, color + icon picker on Environment creation, sober geometric vector illustrations in empty/creation states, and complete Dark Frosted + Light Frosted theme support.

## Direction contract

- **THESIS:** A tactile frosted-islands engineering workbench that fuses JetBrains IntelliJ New UI's generous iconography and structural authority with color-coded cartographic wayfinding — refusing both dead monochrome IDE grey walls and generic neon-pill AI dashboards.
- **OWN-WORLD:** Dual-theme matte frosted islands (`backdrop-filter: blur(14px)`) floating over a recessed velvet bed (`#15171c` dark / `#e8ebf2` light), anchored by user-chosen chromatic environment tiles, bespoke multi-tone SVG glyphs for languages (`Java`, `XML`, `SQL`, `Mainframe`, future languages) and code symbols (`C` Class sky, `I` Interface jade, `E` Enum violet, `m` Method amber, `f` Field orchid), crisp 1px specular borders, and icon-annotated breadcrumbs. Raised by `wayfinding-cartography-signage-terminal-yellow-wayfinding` (strict pictogram-per-junction wayfinding), `brand-identity-canon-saville-catalog-sleeve` (chromatic identity blocks without redundant double-labeling), `design-annual-s-plate-section` (uncoated non-sterile light stock and registration dot grid), `ikeda-datamatics` (strict tabular-nums alignment), `editorial-sequence-montage-botanical-folio-season` (landmark continuity across view switches), and `rw-timetable-slide-rack` (translucent tinted island plates over a recessed bed).
- **STORY:** The user opens a serious yet visually alive desktop studio, creates or opens a color-and-icon-coded Environment, attaches local repositories that immediately display their detected language and boundaries, and moves fluidly across macro architecture, step-by-step execution flows, class blueprints, and offline payload validation.
- **FIRST VIEWPORT:** On launch without an active Environment, a frosted two-zone Islands Welcome Studio: left brand & status rail with theme switcher (`Dark` / `Light`); center Environment gallery with search magnifying glass, colorful custom Environment tiles, language badges, and sober architectural vector illustration when empty; right interactive "Novo Ambiente" studio card with visual header illustration, live preview badge, 7-color swatch picker, 8-icon selector, and primary creation action. Inside an Environment: 42px Islands top bar (colored Environment switcher pill, docked icon-rich view tabs, theme toggle, Add Project button), 46px large-icon Activity Rail, resizable frosted side panels, overlap-free canvas, and icon-annotated bottom breadcrumb status bar.
- **FORM:** Frosted Cartographic Islands Workbench, candidate 3 on grounded list, seed key `0515c1a2` (code-led desktop Tauri application).
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
