# Grapho Design System

Single source of truth for the visual language. Tokens live in `src/index.css`; component patterns are CSS classes in the same file (`@layer components`); iconography lives in `src/components/icons/`. New screens should only compose these, never introduce raw colors or ad hoc icon styles.

## Character

Serious engineering workbench that is visually alive. Inspired by JetBrains New UI "Islands" (floating panels over a recessed bed, generous icon size, colored file/symbol glyphs) with a matte, lightly frosted finish. Color carries meaning; it is never decoration. No emojis anywhere.

## Themes

Two themes via `data-theme="dark|light"` on `<html>`, persisted in `localStorage` (`grapho-theme`), default dark. Every color is a CSS variable, so adding a theme means adding one variable block.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bed` | `#121418` | `#e3e7ee` | Window background, with a 22px registration dot grid (`--dot`) |
| `--island` | `rgba(30,33,40,.86)` | `rgba(251,252,254,.88)` | Panels (blurred 16px, matte) |
| `--island-solid` / `--island-2` | `#1e2128` / `#262a33` | `#fbfcfe` / `#f0f2f7` | Node cards, table headers, subtle fills |
| `--raised` / `--raised-hover` | `#2c313b` / `#363c49` | `#ffffff` / `#f2f4f9` | Buttons, hovered rows |
| `--field` | `#171a20` | `#ffffff` | Inputs, code surfaces |
| `--line` / `--line-strong` | white 7.5% / 14% | ink 9% / 18% | Hairlines and control borders |
| `--ink` / `--ink-2` / `--ink-3` | `#e9ebf0` / `#a6acb9` / `#757c8b` | `#1a2030` / `#4b5468` / `#7b8497` | Primary, secondary, tertiary text |
| `--accent` | `#4f8cff` | `#2f6df0` | Primary action, focus, current selection only |

### Diagram colors

Diagram color tokens live in both theme blocks in `src/index.css`. The registry in `src/lib/palette.ts` maps concepts and symbols to those tokens. For canvas edges that require a concrete color, use `readDiagramColor`. Use `diagramColor` for CSS styles.

| Token | Meaning | Visual cue |
|---|---|---|
| `--diagram-class` | Class | C |
| `--diagram-interface` | Interface | I |
| `--diagram-method` | Method or call | m |
| `--diagram-object` | Data object, DTO, or record | O / R |
| `--diagram-field` | Field | f |
| `--diagram-enum` | Enum and its connection | E |
| `--diagram-annotation` | Annotation | @ |
| `--diagram-program` | Program | P |
| `--diagram-copybook` | Copybook | B |
| `--diagram-page` | Web page | W |
| `--diagram-entry` | System entry or incoming request | Entry arrow, cyan |
| `--diagram-decision` | Decision | Split arrow, amber |
| `--diagram-failure` | Failure or exception | Alert icon, red |
| `--diagram-exit` | Normal return or outgoing response | Check icon, green |
| `--diagram-service` | Service layer | Controls icon |
| `--diagram-integration` | External integration | Network icon |
| `--diagram-data` | Data access | Database icon |
| `--diagram-support` | Support layer | Layers icon |
| `--diagram-link` | General connection | Neutral arrow |

Diagram surfaces stay neutral. Muted colors are carried by glyphs, labels, and connectors. Shared surface, border, and glyph tint strengths keep the accent treatment consistent in both themes. Card accents identify the card's main concept. A method card can contain a class glyph in the class color. A layer can contain symbols with their own colors. Branches use `Sim` and `Não` labels. An uncertain call uses the `Destino candidato` label and a dashed connection. The collapsible legend lists the meanings in each canvas.

Environment colors remain user-chosen identity colors. Shell actions and focus use the existing interface theme.

## Typography

System stacks. Sans: Segoe UI Variable Text. Mono: JetBrains Mono, Cascadia Mono, Consolas (code, identifiers, paths, counts). Body 12.5px; panel titles 11px semibold; screen titles 17-18px semibold; node titles 13.5px semibold. Identifiers always wrap (`break-words`/`break-all`); never truncate with ellipsis inside diagrams or inspector.

## Shape, depth, motion

Radius: panels 12px, controls 8px, chips 6px, environment tiles 28% of size. Depth is one soft ambient shadow plus a 1px inner highlight (`--shadow-island`); no colored halos, no hard offset shadows. Transitions 120-150ms, state only.

## Layout

Islands separated by 6px over the bed: top bar 46px, tool rail 50px (21px icons), side panels resizable (240-560), center canvas, inspector resizable (300-680), breadcrumb status bar 30px.

## Component patterns (`src/index.css`)

`.island`, `.btn` (+ `.btn-primary`, `.btn-ghost`, `.btn-icon`), `.input`, `.chip`, `.tab` (`aria-selected`), `.row` (`aria-selected`), `.panel-title`.

## Iconography (`src/components/icons/`)

- `LanguageIcon` (`LanguageIcon.tsx`): powered by **official multi-color vector brand SVGs** (`devicon/icons/...`), with era-aware visual distinction (`version` prop):
  - Java classic (`<= 8`, e.g., 7, 8): official multicolor Oracle Java emblem on warm orange tile + version badge.
  - Java LTS intermediate (`11..17`): official Java vector silhouette in amber/gold + version badge.
  - Java current (`>= 21`, e.g., 21 and 25 share the same unified modern sapphire/cyan OpenJDK-styled official Java vector emblem + exact version badge).
  - Unversioned projects show the official neutral vector emblem without fabricating a version number.
- `TechBadge` & `TechIconOnly`: official brand vector SVGs for `spring-boot`, `spring-classic`, `maven`, `gradle`, `docker`, `postgresql`, `oracle`, `hibernate`, `soap` (XML/WSDL), `rest` (OpenAPI), `javaee`/`jakartaee`, plus clean semantic badges for `db2` and `cics`.
- `SymbolIcon`: IntelliJ-style disc with letter (C, I, E, O, R, m, f).
- `EnvTile` + `ENV_ICONS`: user-chosen environment identity (color + icon).
- `RoleBadge`, `BoundaryIcon`: REST, SOAP, Service, CICS, DB, Payload, Error.
- `Illustrations.tsx`: sober geometric empty and creation art built from tokens.

## Specialized Interactive Canvases (`src/components/views/`)

Every primary exploration tab is a purpose-built interactive spatial canvas (`@xyflow/react` + `ELK`), sharing `src/lib/flowModel.ts`:
- `ArchitectureView`: Interactive spatial architecture canvas with frosted Zone backdrops (`Entry Interfaces` | `Projects & Layer Matrix + Collapsible Packages` | `External Mainframe & Databases`), pan/zoom, MiniMap, and focus-isolated animated routing.
- `EntrypointsCatalogView`: Interactive **Contract & Data-Flow Canvas** (`@xyflow/react` + `ELK` mapping Nested Sub-DTOs -> Request DTO -> Endpoint Port & Handler -> Response DTO) paired with a collapsible nested Schema Tree and embedded offline JSON/XML `PayloadStudioPanel`.
- `ExecutionFlowView`: Flagship interactive **Spatial Execution Flowchart Canvas** (`@xyflow/react` + `ELK` with 6 distinct node shapes: Entry Port Capsule with inline DTO preview, Execution Operation Card with on-canvas `[+ Expandir N chamadas]` and `</> Codigo`, Amber AST Condition Gate, Mainframe/SOAP External Boundary Card, SQL Table Node, and separated Success/Exception Outcome Capsules) + **Camera-Guided Step-by-Step Player** + **Vector SVG UML Sequence Diagram** toggle.
- `LayersView`: Interactive **Architectural Swimlane Canvas** (`@xyflow/react`) positioning components inside frosted layer swimlanes (`Entrada`, `Servico`, `Integracao`, `Dados`, toggleable `Apoio`) with live cross-layer animated caller (`jade`) and dependency (`sky`) wires.
- `ClassAnatomyView`: JetBrains-inspired **Interactive Multi-Compartment UML Class Diagram Canvas** (`@xyflow/react` + `ELK`) with toggleable Attributes/Methods/Parameters compartments, AST-confirmed vs type-inferred UML edges (`CALLS`, `IMPLEMENTS`, `DEPENDS_ON`, `THROWS`), and progressive on-canvas `+N conexoes` neighbor expansion.

Icon sizes: rail 21px, tabs 17px, tree rows 16-18px, project tiles 22-34px, status bar 15-16px. Stroke 1.65-1.8.

## Copy rules

Universal engineering language ("Adicionar projeto", "Selecionar pasta"). Never mention a specific language or domain example in UI text; language is shown through its icon.

## Accessibility

Focus ring 2px accent offset 1px; radiogroups for color/icon pickers; `aria-selected` on tabs and rows; `aria-live` on payload diagnostics; text contrast tokens tuned for both themes.
