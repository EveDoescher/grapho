# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Software engineers, solution architects, QA engineers, and technical analysts who need to understand, map, and validate multi-repository backend systems on their local machines without modifying or compiling the target codebases.

## Product Purpose

Grapho is a 100% local, offline desktop application (built with Tauri v2, Rust, and React) for structural visualization and static contract analysis of software projects. Users organize work into named Environments (*Ambientes*), link multiple local project directories that interact with one another, explore architecture maps, method-level execution flows, and class blueprints, and statically generate or validate large request/response payloads (JSON and XML) offline.

## Positioning

Unlike manual diagramming tools that drift out of sync or IDE plugins that require a working compiler/JDK setup for a single repository, Grapho parses multiple local repositories statically in read-only mode via Rust + Tree-sitter, stitches cross-project dependencies, interface-to-implementation paths, external integration boundaries, and conditional exception branches into clear multi-level diagrams, and validates large payloads directly against extracted code contracts offline.

## Operating Context

- Runs as a native Windows desktop application (`grapho.exe`) backed by an isolated local SQLite database per workspace.
- Target repositories live locally on the user's machine under strict corporate privacy rules: source code never leaves the machine and Grapho never writes files into target repositories.
- Current parser support starts with Java (from older Java 7 enterprise systems with REST, SOAP/WSDL, mainframe CICS connectors, and SQL DAOs up to modern Java), with an explicit product roadmap to expand to modern Java ecosystems and additional programming languages.

## Capabilities and Constraints

- **Environment & Multi-Project Management:** Users create custom Environments (with a chosen visual accent color and thematic icon) and attach multiple local project folders to map how projects connect.
- **Three Distinct Structural Views:**
  1. Environment Architecture Map (cross-project links and integration boundaries).
  2. Execution Flow (sequential method call chain, data passed, SQL tables touched, and exception branches).
  3. Class Diagram / Neighborhood (full attributes and method signatures without truncation, incoming callers, and outgoing dependencies).
- **Offline Payload Studio:** Explores deeply nested contracts, generates valid minimal or complete payloads, and validates pasted JSON/XML payloads line by line without sending network requests or connecting to databases.
- **Universal Software Terminology (Strict Copy Rule):** Even though initial parser coverage starts with legacy Java, all UI copy, labels, empty states, and placeholders must use clean, universal software engineering language (e.g., "Adicionar Projeto", "Selecionar Diretório", "Plataforma Core"). Never hardcode "Insira seu projeto Java legado" or repeat conversational domain examples from user chats in the interface.
- **No Emojis in UI:** Never use emojis or Unicode pictographs anywhere in the application UI; rely exclusively on authored vector SVG icons and color-coded semantic badges.

## Brand Commitments

- **Name:** Grapho
- **Personality & Visual Voice:** Serious, trustworthy engineering craftsmanship that is visually alive, colorful, clean, and slightly frosted (*fosco*) — inspired by JetBrains IntelliJ New UI (Islands layout, larger expressive tool icons, colored project monograms, rich per-language and per-symbol colored vector icons, icon-annotated breadcrumbs) blended with tactile frosted surfaces, illustrative vector empty states, and seamless Dark and Light modes.

## Evidence on Hand

- Reference interface benchmark inspected from `C:\Users\Evelynn_Doescher\Downloads\interface_ref\image-1_orig.webp` (JetBrains IntelliJ New UI dark Islands frame with colored avatar monogram, large 18–20px rail icons, colored semantic file/language/symbol icons, search magnifying glass, and icon-rich bottom breadcrumb bar).
- Multi-project test repositories under `exemplos-java-legado/` for local verification only (not to be referenced in UI copy).

## Product Principles

1. **Read-Only Trust:** Never mutate target repositories or transmit source code over the network.
2. **Clarity Over Hairballs:** Separate macro system topology, step-by-step execution flows, and class blueprints so no view becomes an unreadable web or clips identifier names.
3. **Language-Agnostic Architecture:** Present projects through detected language badges and universal engineering concepts so new languages plug in without UI redesign.
4. **Expressive Visual Wayfinding:** Use color, custom language/symbol iconography, and clear spatial hierarchy to carry meaning at a glance without clutter or childishness.
