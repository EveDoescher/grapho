import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpDown,
  Boxes,
  Clock3,
  Code2,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  GitFork,
  LayoutGrid,
  List,
  Network,
  Orbit,
  Plus,
  Search,
  Settings,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import { useWorkspaceStore, type RecentProject } from "../../stores/useWorkspaceStore";
import { ENV_COLORS } from "../../lib/palette";
import { ENV_ICONS, EnvTile } from "../icons/EnvIcons";
import {
  LanguageIcon,
  TechBadge,
  TechIconOnly,
  languageLabel,
} from "../icons/LanguageIcon";
import {
  EnvironmentTopologyPreview,
  GraphoBrandMark,
  NewEnvironmentArt,
  WelcomeBlueprintArt,
} from "../icons/Illustrations";
import { SettingsModal } from "../settings/SettingsModal";
import { CancelIndexButton } from "../shared/CancelIndexButton";

type LauncherSection = "recent" | "environments";
type ProjectViewMode = "grid" | "list";
type ProjectSortMode = "recent" | "name" | "size";

function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "agora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "ontem";
  if (diffDays < 7) return `há ${diffDays} dias`;
  return new Date(timestampMs).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

function shortenPath(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 3) return fullPath;
  const root = parts[0].includes(":") ? parts[0] : `/${parts[0]}`;
  return `${root}/…/${parts.slice(-2).join("/")}`;
}

export function EnvironmentLauncher() {
  const recentEnvironments = useWorkspaceStore((s) => s.recentEnvironments);
  const recentProjects = useWorkspaceStore((s) => s.recentProjects);
  const environmentProjects = useWorkspaceStore((s) => s.environmentProjects);
  const environmentLinksCount = useWorkspaceStore((s) => s.environmentLinksCount);
  const openRecentProject = useWorkspaceStore((s) => s.openRecentProject);
  const removeRecentProject = useWorkspaceStore((s) => s.removeRecentProject);
  const openFolderQuickly = useWorkspaceStore((s) => s.openFolderQuickly);
  const addFolderToEnvironment = useWorkspaceStore((s) => s.addFolderToEnvironment);
  const environments = useWorkspaceStore((s) => s.environments);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const isIndexing = useWorkspaceStore((s) => s.isIndexing);
  const errorMessage = useWorkspaceStore((s) => s.errorMessage);
  const clearError = useWorkspaceStore((s) => s.clearError);
  const createNewEnvironment = useWorkspaceStore((s) => s.createNewEnvironment);
  const openEnvironment = useWorkspaceStore((s) => s.openEnvironment);
  const removeEnvironment = useWorkspaceStore((s) => s.removeEnvironment);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const openEditorSettings = useWorkspaceStore((s) => s.openEditorSettings);
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen);

  const [section, setSection] = useState<LauncherSection>("recent");
  const [viewMode, setViewMode] = useState<ProjectViewMode>("grid");
  const [sortMode, setSortMode] = useState<ProjectSortMode>("recent");
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("violet");
  const [icon, setIcon] = useState("layers");
  const [filter, setFilter] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if (e.key === "Escape" && creating) {
        e.preventDefault();
        setCreating(false);
        return;
      }
      if (!inField && e.key === "/" && !creating) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setCreating(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void openFolderQuickly();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [creating, settingsOpen, openFolderQuickly]);

  const environmentById = useMemo(() => {
    const map = new Map<number, (typeof environments)[number]>();
    for (const env of environments) {
      map.set(env.id, env);
    }
    return map;
  }, [environments]);

  const orderedEnvironments = useMemo(() => {
    return [...environments].sort((a, b) => {
      const recDiff =
        (recentEnvironments[b.id] ?? 0) - (recentEnvironments[a.id] ?? 0);
      if (recDiff !== 0) return recDiff;
      return b.updatedAtMs - a.updatedAtMs;
    });
  }, [environments, recentEnvironments]);

  const filteredProjects = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = recentProjects.filter((p) => {
      if (!q) return true;
      const techs = (p.technologies ?? []).join(" ").toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.rootPath.toLowerCase().includes(q) ||
        p.environmentName.toLowerCase().includes(q) ||
        p.language.toLowerCase().includes(q) ||
        techs.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === "name") return a.name.localeCompare(b.name);
      if (sortMode === "size")
        return (b.classesCount ?? 0) - (a.classesCount ?? 0);
      return b.openedAt - a.openedAt;
    });
  }, [recentProjects, filter, sortMode]);

  const filteredEnvironments = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return orderedEnvironments;
    return orderedEnvironments.filter((env) => {
      const projs = environmentProjects[env.id] ?? [];
      const projMatch = projs.some(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.rootPath.toLowerCase().includes(q) ||
          p.technologies.some((t) => t.toLowerCase().includes(q))
      );
      return (
        env.name.toLowerCase().includes(q) ||
        env.description.toLowerCase().includes(q) ||
        env.languages.some((l) => l.toLowerCase().includes(q)) ||
        projMatch
      );
    });
  }, [orderedEnvironments, environmentProjects, filter]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createNewEnvironment(name.trim(), description.trim(), color, icon);
    if (!useWorkspaceStore.getState().errorMessage) {
      setName("");
      setDescription("");
      setCreating(false);
    }
  };

  const cycleSortMode = () => {
    setSortMode((prev) =>
      prev === "recent" ? "name" : prev === "name" ? "size" : "recent"
    );
  };

  const sortLabel =
    sortMode === "recent"
      ? "Recentes"
      : sortMode === "name"
        ? "Nome"
        : "Tamanho";

  const hasAnyWorkspaceData =
    recentProjects.length > 0 || environments.length > 0;

  return (
    <div className="flex h-screen w-screen select-none">
      {/* ==================== CLEAN RECESSED LEFT SIDEBAR ==================== */}
      <aside className="hidden w-[216px] shrink-0 flex-col justify-between px-3 py-4 md:flex">
        <div>
          {/* Clean Brand Lockup */}
          <div className="flex items-center gap-2.5 px-2.5 pb-5 pt-1">
            <GraphoBrandMark size={30} />
            <span className="text-[15.5px] font-semibold tracking-tight text-ink">
              Grapho
            </span>
          </div>

          {/* Create Environment Action in Sidebar */}
          <button
            type="button"
            disabled={isLoading}
            onClick={() => setCreating(true)}
            className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-island-solid px-3 text-left text-[13px] font-medium text-ink transition-colors hover:bg-raised"
            style={{ boxShadow: "0 1px 3px rgba(0, 0, 0, 0.12)" }}
          >
            <Plus
              size={16}
              strokeWidth={2}
              className="shrink-0"
              style={{ color: "var(--c-violet)" }}
            />
            <span className="truncate">Criar ambiente</span>
          </button>

          {/* Generous spacing before Primary Navigation */}
          <nav aria-label="Navegação inicial" className="mt-7 space-y-1">
            <button
              type="button"
              aria-current={section === "recent" ? "page" : undefined}
              onClick={() => setSection("recent")}
              className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-3 text-left text-[13px] font-medium transition-colors"
              style={{
                background:
                  section === "recent" ? "var(--island-solid)" : "transparent",
                color: section === "recent" ? "var(--ink)" : "var(--ink-2)",
                boxShadow:
                  section === "recent"
                    ? "0 1px 3px rgba(0, 0, 0, 0.12)"
                    : "none",
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Clock3
                  size={16}
                  strokeWidth={1.85}
                  className="shrink-0"
                  style={{
                    color:
                      section === "recent" ? "var(--c-sky)" : "var(--ink-3)",
                  }}
                />
                <span className="truncate">Projetos recentes</span>
              </span>
              {recentProjects.length > 0 && (
                <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                  {recentProjects.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-current={section === "environments" ? "page" : undefined}
              onClick={() => setSection("environments")}
              className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-3 text-left text-[13px] font-medium transition-colors"
              style={{
                background:
                  section === "environments"
                    ? "var(--island-solid)"
                    : "transparent",
                color:
                  section === "environments" ? "var(--ink)" : "var(--ink-2)",
                boxShadow:
                  section === "environments"
                    ? "0 1px 3px rgba(0, 0, 0, 0.12)"
                    : "none",
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <FolderKanban
                  size={16}
                  strokeWidth={1.85}
                  className="shrink-0"
                  style={{
                    color:
                      section === "environments"
                        ? "var(--c-violet)"
                        : "var(--ink-3)",
                  }}
                />
                <span className="truncate">Ambientes</span>
              </span>
              {environments.length > 0 && (
                <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                  {environments.length}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Quiet Bottom Settings Action */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={openEditorSettings}
            className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-3 text-left text-[13px] font-medium text-ink-2 transition-colors hover:bg-island-solid/55 hover:text-ink"
          >
            <Code2 size={16} strokeWidth={1.8} className="shrink-0 text-ink-3" />
            <span className="truncate">Editores externos</span>
          </button>

          <button
            type="button"
            title="Configurações (Ctrl+,)"
            onClick={() => setSettingsOpen(true)}
            className="group flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-3 text-left text-[13px] font-medium text-ink-2 transition-colors hover:bg-island-solid/55 hover:text-ink"
          >
            <span className="flex items-center gap-2.5">
              <Settings
                size={16}
                strokeWidth={1.8}
                className="shrink-0 text-ink-3 group-hover:text-ink-2"
              />
              <span>Configurações</span>
            </span>
            <span className="font-mono text-[10.5px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100">
              Ctrl+,
            </span>
          </button>
        </div>
      </aside>

      {/* ==================== MAIN FLOATING STAGE ==================== */}
      <main
        className="my-2 mr-2 ml-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-island-solid md:ml-0"
        style={{ boxShadow: "var(--shadow-island)" }}
      >
        {/* Error Banner (only when an actual error occurs) */}
        {errorMessage && (
          <div
            role="alert"
            className="mx-7 mt-5 flex shrink-0 items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-[12px]"
            style={{
              color: "var(--c-rose)",
              background: "color-mix(in srgb, var(--c-rose) 13%, transparent)",
            }}
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={clearError}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-current opacity-80 hover:opacity-100"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Compact Mobile Navigation Header (< md) */}
        <div className="flex items-center justify-between gap-2 px-5 pt-4 md:hidden">
          <div className="flex items-center gap-2">
            <GraphoBrandMark size={26} />
            <span className="text-[14.5px] font-semibold text-ink">Grapho</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSection("recent")}
              className="h-7 cursor-pointer rounded-lg border-0 px-2.5 text-[12px] font-medium"
              style={{
                background:
                  section === "recent" ? "var(--island-2)" : "transparent",
                color: section === "recent" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              Projetos recentes
            </button>
            <button
              type="button"
              onClick={() => setSection("environments")}
              className="h-7 cursor-pointer rounded-lg border-0 px-2.5 text-[12px] font-medium"
              style={{
                background:
                  section === "environments" ? "var(--island-2)" : "transparent",
                color:
                  section === "environments" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              Ambientes
            </button>
            <button
              type="button"
              aria-label="Configurações"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-ink-2 hover:bg-island-2 hover:text-ink"
            >
              <Settings size={15} />
            </button>
          </div>
        </div>

        {/* Clean Borderless Stage Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-7 pb-2 pt-7 sm:px-10 sm:pt-8">
          <div>
            <h1 className="m-0 text-[20px] font-semibold tracking-tight text-ink">
              {section === "recent" ? "Projetos recentes" : "Ambientes"}
            </h1>
            <p className="m-0 mt-0.5 text-[12.5px] text-ink-3">
              {section === "recent"
                ? "Continue de onde parou ou abra uma pasta local."
                : "Agrupe repositórios que interagem entre si."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Borderless Tonal Search */}
            {hasAnyWorkspaceData && (
              <div className="relative w-[190px] sm:w-[235px]">
                <Search
                  size={14}
                  strokeWidth={1.85}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label={
                    section === "recent"
                      ? "Buscar projeto ou tecnologia"
                      : "Buscar ambiente"
                  }
                  className="h-8 w-full rounded-lg border-0 bg-island-2 pl-8.5 pr-7 text-[12.5px] text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/45"
                  placeholder={
                    section === "recent"
                      ? "Buscar projeto, stack..."
                      : "Buscar ambiente..."
                  }
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                {filter ? (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => setFilter("")}
                    className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-ink-3 hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                ) : (
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10.5px] text-ink-3">
                    /
                  </span>
                )}
              </div>
            )}

            {/* Sort & View Switcher (Borderless Tonal) */}
            {section === "recent" && recentProjects.length > 0 && (
              <>
                <button
                  type="button"
                  title="Alternar ordenação"
                  onClick={cycleSortMode}
                  className="hidden h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-island-2 px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:inline-flex"
                >
                  <ArrowUpDown size={13} className="text-ink-3" />
                  <span>{sortLabel}</span>
                </button>

                <div
                  className="hidden items-center rounded-lg bg-island-2 p-0.5 sm:flex"
                  role="group"
                  aria-label="Modo de exibição"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === "grid"}
                    title="Grade"
                    onClick={() => setViewMode("grid")}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
                    style={{
                      background:
                        viewMode === "grid" ? "var(--raised)" : "transparent",
                      color: viewMode === "grid" ? "var(--ink)" : "var(--ink-3)",
                    }}
                  >
                    <LayoutGrid size={14} />
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === "list"}
                    title="Lista"
                    onClick={() => setViewMode("list")}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
                    style={{
                      background:
                        viewMode === "list" ? "var(--raised)" : "transparent",
                      color: viewMode === "list" ? "var(--ink)" : "var(--ink-3)",
                    }}
                  >
                    <List size={14} />
                  </button>
                </div>
              </>
            )}

            {/* Primary Header Actions */}
            {isIndexing && <CancelIndexButton />}
            <button
              type="button"
              disabled={isLoading || isIndexing}
              onClick={() => void openFolderQuickly()}
              className="btn btn-primary !h-8 !rounded-lg !px-3.5"
            >
              <FolderOpen size={14.5} strokeWidth={1.9} />
              <span>{isIndexing ? "Analisando…" : "Abrir pasta"}</span>
            </button>

            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-island-2 px-3 text-[12px] font-medium text-ink transition-colors hover:bg-raised"
            >
              <Plus size={14.5} strokeWidth={1.9} style={{ color: "var(--c-violet)" }} />
              <span>Novo ambiente</span>
            </button>
          </div>
        </header>

        {/* ==================== SCROLLABLE CONTENT AREA ==================== */}
        <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-10 pt-9 sm:px-10 sm:pt-12">
          <div className="w-full max-w-[1380px]">
            {isLoading && !hasAnyWorkspaceData ? (
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3" role="status">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-[156px] animate-pulse rounded-xl bg-island-2/75"
                  />
                ))}
              </div>
            ) : !hasAnyWorkspaceData && section === "recent" ? (
              /* ================= FIRST-RUN ARCHITECTURAL SHOWCASE ================= */
              <div className="space-y-4 pt-2">
                <section
                  aria-label="Boas-vindas ao Grapho"
                  className="grid overflow-hidden rounded-2xl bg-island-2/60 lg:grid-cols-[1.05fr_1.15fr]"
                >
                  <div className="flex flex-col justify-between p-6 sm:p-8">
                    <div>
                      <span
                        className="inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-[11.5px] font-medium"
                        style={{
                          color: "var(--c-jade)",
                          background: "color-mix(in srgb, var(--c-jade) 13%, transparent)",
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: "var(--c-jade)" }}
                        />
                        Mapeamento estático local
                      </span>
                      <h2 className="m-0 mt-3.5 text-[21px] font-semibold leading-snug tracking-tight text-ink">
                        Compreenda a arquitetura real dos seus sistemas
                      </h2>
                      <p className="m-0 mt-2.5 max-w-[440px] text-[13px] leading-relaxed text-ink-2">
                        Abra uma pasta de código diretamente ou crie um Ambiente
                        para conectar múltiplos projetos, rastrear chamadas entre
                        métodos e validar contratos JSON e XML.
                      </p>
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={isIndexing}
                        onClick={() => void openFolderQuickly()}
                        className="btn btn-primary !h-9 !rounded-lg !px-4"
                      >
                        <FolderOpen size={15.5} strokeWidth={1.85} />
                        {isIndexing ? "Analisando pasta…" : "Abrir pasta local"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border-0 bg-raised px-3.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-raised-hover"
                      >
                        <Plus
                          size={15.5}
                          strokeWidth={1.9}
                          style={{ color: "var(--c-violet)" }}
                        />
                        Criar ambiente
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center p-5">
                    <WelcomeBlueprintArt />
                  </div>
                </section>

                {/* 4 Perspectives Strip (Borderless Tonal) */}
                <section
                  aria-label="Perspectivas de exploração"
                  className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
                >
                  {[
                    {
                      title: "Mapa de Arquitetura",
                      desc: "Topologia entre projetos, portas de entrada, pacotes e bancos.",
                      color: "sky",
                      Icon: Network,
                    },
                    {
                      title: "Fluxo de Execução",
                      desc: "Cadeia de chamadas, desvios condicionais, exceções e SQL.",
                      color: "teal",
                      Icon: GitFork,
                    },
                    {
                      title: "Entradas & Contratos",
                      desc: "Catálogo REST e SOAP com árvore de DTOs e estúdio de payloads.",
                      color: "jade",
                      Icon: Waypoints,
                    },
                    {
                      title: "Diagrama de Classes",
                      desc: "Anatomia UML interativa com atributos, assinaturas e vizinhança.",
                      color: "orchid",
                      Icon: Orbit,
                    },
                  ].map(({ title, desc, color: hue, Icon }) => (
                    <div
                      key={title}
                      className="rounded-xl bg-island-2/55 p-4"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                          style={{
                            color: `var(--c-${hue})`,
                            background: `color-mix(in srgb, var(--c-${hue}) 15%, transparent)`,
                          }}
                        >
                          <Icon size={20} strokeWidth={1.8} />
                        </span>
                        <span className="text-[13.5px] font-semibold text-ink">
                          {title}
                        </span>
                      </div>
                      <p className="m-0 mt-2 text-[12px] leading-relaxed text-ink-2">
                        {desc}
                      </p>
                    </div>
                  ))}
                </section>
              </div>
            ) : section === "recent" ? (
              /* ===================== PROJETOS RECENTES ===================== */
              <div>
                {recentProjects.length === 0 ? (
                  /* Environments exist, no projects indexed yet */
                  <div className="rounded-2xl bg-island-2/55 p-6">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="text-[14.5px] font-semibold text-ink">
                          Nenhum projeto indexado ainda
                        </div>
                        <p className="m-0 mt-1 text-[12.5px] text-ink-2">
                          Abra uma pasta diretamente ou vincule diretórios aos seus
                          ambientes existentes.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-primary !h-8 !rounded-lg"
                          onClick={() => void openFolderQuickly()}
                        >
                          <FolderOpen size={14.5} />
                          Abrir pasta
                        </button>
                        <button
                          type="button"
                          onClick={() => setSection("environments")}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover"
                        >
                          Ver ambientes
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="rounded-2xl bg-island-2/55 px-6 py-12 text-center">
                    <div className="text-[14px] font-semibold text-ink">
                      Nenhum projeto encontrado
                    </div>
                    <p className="m-0 mt-1 text-[12.5px] text-ink-2">
                      Tente outro termo ou limpe os filtros aplicados.
                    </p>
                    <button
                      type="button"
                      onClick={() => setFilter("")}
                      className="mt-4 inline-flex h-8 cursor-pointer items-center rounded-lg border-0 bg-raised px-3.5 text-[12px] font-medium text-ink hover:bg-raised-hover"
                    >
                      Limpar busca
                    </button>
                  </div>
                ) : viewMode === "grid" ? (
                  /* ---------- BORDERLESS PROJECT CARDS (GRID) ---------- */
                  <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredProjects.map((project) => (
                      <ProjectCard
                        key={`${project.environmentId}:${project.projectId}`}
                        project={project}
                        env={environmentById.get(project.environmentId)}
                        disabled={isLoading}
                        onOpenProject={() =>
                          void openRecentProject(
                            project.environmentId,
                            project.projectId
                          )
                        }
                        onOpenEnvironment={(envId) =>
                          void openEnvironment(envId)
                        }
                        onDismiss={() =>
                          removeRecentProject(
                            project.environmentId,
                            project.projectId
                          )
                        }
                      />
                    ))}
                  </div>
                ) : (
                  /* ---------- BORDERLESS COMPACT ROWS (LIST) ---------- */
                  <ul className="m-0 list-none space-y-1 p-0">
                    {filteredProjects.map((project) => {
                      const parentEnv = environmentById.get(
                        project.environmentId
                      );
                      const envColor = parentEnv?.color ?? "violet";
                      const envName = parentEnv?.name ?? project.environmentName;
                      const EnvGlyph =
                        ENV_ICONS.find((i) => i.key === parentEnv?.icon)?.Icon ??
                        FolderKanban;
                      const techs = project.technologies ?? [];

                      return (
                        <li
                          key={`${project.environmentId}:${project.projectId}`}
                          className="group flex items-center rounded-xl transition-colors hover:bg-island-2/85"
                        >
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() =>
                              void openRecentProject(
                                project.environmentId,
                                project.projectId
                              )
                            }
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 border-0 bg-transparent px-3.5 py-3 text-left"
                          >
                            <LanguageIcon
                              language={project.language}
                              version={project.languageVersion}
                              size={44}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2.5">
                                <span className="truncate text-[14px] font-semibold text-ink">
                                  {project.name}
                                </span>
                                <span className="text-[12px] text-ink-3">
                                  {languageLabel(
                                    project.language,
                                    project.languageVersion
                                  )}
                                  {project.buildSystem
                                    ? ` · ${project.buildSystem}`
                                    : ""}
                                </span>
                                {techs.length > 0 && (
                                  <span className="hidden items-center gap-2 pl-1 lg:inline-flex">
                                    {techs.slice(0, 4).map((t) => (
                                      <TechIconOnly key={t} tech={t} size={22} />
                                    ))}
                                  </span>
                                )}
                              </span>
                              <span
                                className="mt-0.5 block truncate font-mono text-[11px] text-ink-3"
                                title={project.rootPath}
                              >
                                {project.rootPath}
                              </span>
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-3 pr-3.5">
                            {typeof project.classesCount === "number" && (
                              <span className="hidden items-center gap-3 font-mono text-[11.5px] text-ink-2 tabular-nums md:inline-flex">
                                <span className="inline-flex items-center gap-1.5">
                                  <Waypoints
                                    size={16}
                                    style={{ color: "var(--c-jade)" }}
                                  />
                                  {project.entrypointsCount ?? 0}
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <Boxes
                                    size={16}
                                    style={{ color: "var(--c-sky)" }}
                                  />
                                  {project.classesCount}
                                </span>
                              </span>
                            )}

                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() =>
                                parentEnv && void openEnvironment(parentEnv.id)
                              }
                              title={`Abrir ambiente ${envName}`}
                              className="inline-flex max-w-[170px] cursor-pointer items-center gap-1.5 truncate rounded-lg border-0 px-2.5 py-1 text-[11.5px] font-medium transition-opacity hover:opacity-85"
                              style={{
                                color: `var(--c-${envColor})`,
                                background: `color-mix(in srgb, var(--c-${envColor}) 14%, transparent)`,
                              }}
                            >
                              <EnvGlyph size={14.5} strokeWidth={1.85} className="shrink-0" />
                              <span className="truncate">{envName}</span>
                            </button>

                            <span className="hidden w-[64px] text-right font-mono text-[10.5px] text-ink-3 tabular-nums sm:inline">
                              {formatRelativeTime(project.openedAt)}
                            </span>

                            <button
                              type="button"
                              aria-label={`Remover ${project.name} dos recentes`}
                              title="Remover dos recentes"
                              onClick={() =>
                                removeRecentProject(
                                  project.environmentId,
                                  project.projectId
                                )
                              }
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-3 opacity-0 transition-opacity hover:bg-raised hover:text-ink group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              /* ===================== AMBIENTES (CREATE NEW FIRST!) ===================== */
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {/* #1 FIRST CARD: Criar novo ambiente */}
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="group flex min-h-[224px] cursor-pointer flex-col justify-between rounded-xl border-0 bg-island-2/60 p-5 text-left transition-colors hover:bg-raised"
                >
                  <div>
                    <span
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl transition-transform group-hover:scale-105"
                      style={{
                        color: "var(--c-violet)",
                        background:
                          "color-mix(in srgb, var(--c-violet) 16%, transparent)",
                      }}
                    >
                      <Plus size={22} strokeWidth={1.9} />
                    </span>
                    <div className="mt-4 text-[15.5px] font-semibold text-ink">
                      Criar novo ambiente
                    </div>
                    <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed text-ink-2">
                      Defina nome, cor e ícone para agrupar múltiplos projetos
                      que se comunicam e cruzar suas dependências.
                    </p>
                  </div>

                  <div
                    className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium"
                    style={{ color: "var(--c-violet)" }}
                  >
                    <span>Configurar ambiente</span>
                    <ArrowRight
                      size={14}
                      className="transition-transform group-hover:translate-x-0.5"
                    />
                  </div>
                </button>

                {/* Existing Environments */}
                {filteredEnvironments.map((env) => {
                  const envProjs = environmentProjects[env.id] ?? [];
                  const linksCount = environmentLinksCount[env.id] ?? 0;
                  const isConfirmingDelete = confirmDeleteId === env.id;

                  return (
                    <article
                      key={env.id}
                      className="group flex flex-col justify-between overflow-hidden rounded-xl bg-island-2/65 transition-colors hover:bg-island-2"
                    >
                      <div>
                        {/* Topology Preview Header (no border line) */}
                        <div className="relative">
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => void openEnvironment(env.id)}
                            className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                            aria-label={`Abrir ambiente ${env.name}`}
                          >
                            <EnvironmentTopologyPreview
                              color={env.color}
                              projectNames={
                                envProjs.length > 0
                                  ? envProjs.map((p) => p.name)
                                  : Array.from(
                                      { length: env.projectsCount },
                                      (_, i) => `P${i + 1}`
                                    )
                              }
                              linksCount={linksCount}
                            />
                          </button>

                          <div className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1.5">
                            <span
                              className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink-2 tabular-nums"
                              style={{
                                background:
                                  "color-mix(in srgb, var(--island-solid) 86%, transparent)",
                              }}
                            >
                              {env.projectsCount}{" "}
                              {env.projectsCount === 1 ? "projeto" : "projetos"}
                            </span>
                            {linksCount > 0 && (
                              <span
                                className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums"
                                style={{
                                  background:
                                    "color-mix(in srgb, var(--island-solid) 86%, transparent)",
                                  color: "var(--c-sky)",
                                }}
                              >
                                {linksCount}{" "}
                                {linksCount === 1 ? "vínculo" : "vínculos"}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Title & Description */}
                        <div className="px-4 pb-2 pt-3.5">
                          <div className="flex items-start gap-3.5">
                            <EnvTile
                              color={env.color}
                              icon={env.icon}
                              size={44}
                            />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => void openEnvironment(env.id)}
                                className="block w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[15px] font-semibold text-ink group-hover:text-accent"
                              >
                                {env.name}
                              </button>
                              <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-ink-2">
                                {env.description ||
                                  "Projetos locais agrupados para análise estrutural."}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Embedded Projects (borderless tonal rows) */}
                        <div className="px-3.5 pb-2 pt-1">
                          {envProjs.length > 0 ? (
                            <ul className="m-0 list-none space-y-1 p-0">
                              {envProjs.slice(0, 3).map((proj) => (
                                <li key={proj.id}>
                                  <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={() =>
                                      void openRecentProject(env.id, proj.id)
                                    }
                                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left transition-colors hover:bg-island-solid/80"
                                  >
                                    <LanguageIcon
                                      language={proj.primaryLanguage}
                                      version={proj.languageVersion}
                                      size={30}
                                    />
                                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">
                                      {proj.name}
                                    </span>
                                    <span className="font-mono text-[11px] text-ink-3 tabular-nums">
                                      {proj.classesCount} classes
                                    </span>
                                  </button>
                                </li>
                              ))}
                              {envProjs.length > 3 && (
                                <li className="px-2 py-1 font-mono text-[10.5px] text-ink-3">
                                  +{envProjs.length - 3} projeto(s)
                                </li>
                              )}
                            </ul>
                          ) : (
                            <button
                              type="button"
                              disabled={isIndexing}
                              onClick={() =>
                                void addFolderToEnvironment(env.id)
                              }
                              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border-0 bg-island-solid/60 px-3 py-2 text-[12px] font-medium text-ink-2 transition-colors hover:bg-island-solid hover:text-ink"
                            >
                              <FolderPlus size={16} />
                              Vincular primeira pasta
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Card Bottom Actions (borderless) */}
                      <div className="flex items-center justify-between gap-2 px-4 pb-3.5 pt-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {env.languages.slice(0, 3).map((lang) => (
                            <LanguageIcon key={lang} language={lang} size={30} />
                          ))}
                          <span className="truncate pl-0.5 font-mono text-[11px] text-ink-3 tabular-nums">
                            {env.totalClasses} estruturas
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                className="h-7 cursor-pointer rounded-lg border-0 px-2.5 text-[11.5px] font-medium"
                                style={{
                                  background: "var(--c-rose)",
                                  color: "var(--accent-ink)",
                                }}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  void removeEnvironment(env.id);
                                }}
                              >
                                Excluir
                              </button>
                              <button
                                type="button"
                                className="h-7 cursor-pointer rounded-lg border-0 bg-transparent px-2 text-[11.5px] text-ink-2 hover:text-ink"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                title="Adicionar pasta a este ambiente"
                                aria-label={`Adicionar pasta a ${env.name}`}
                                disabled={isIndexing}
                                onClick={() =>
                                  void addFolderToEnvironment(env.id)
                                }
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-ink-3 transition-colors hover:bg-island-solid hover:text-ink"
                              >
                                <FolderPlus size={17} />
                              </button>
                              <button
                                type="button"
                                title="Excluir ambiente"
                                aria-label={`Excluir ambiente ${env.name}`}
                                onClick={() => setConfirmDeleteId(env.id)}
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-ink-3 transition-colors hover:bg-island-solid hover:text-ink"
                              >
                                <Trash2 size={17} />
                              </button>
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => void openEnvironment(env.id)}
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border-0 bg-island-solid px-2.5 text-[12px] font-medium text-ink transition-colors hover:bg-raised"
                              >
                                <span>Abrir</span>
                                <ArrowRight size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* ==================== NEW ENVIRONMENT STUDIO MODAL ==================== */}
      {creating && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4"
          style={{
            background: "rgba(0, 0, 0, 0.48)",
            backdropFilter: "blur(4px)",
          }}
          onClick={() => setCreating(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Novo ambiente"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[450px] overflow-hidden rounded-2xl bg-island-solid"
            style={{ boxShadow: "var(--shadow-pop)" }}
          >
            <div className="relative">
              <NewEnvironmentArt color={color} />
              <button
                type="button"
                aria-label="Fechar criação de ambiente"
                onClick={() => setCreating(false)}
                className="absolute right-3 top-3 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 text-ink-2 hover:text-ink"
                style={{ background: "var(--island)" }}
              >
                <X size={15} />
              </button>
              <div className="flex items-center gap-3.5 px-5 pb-2 pt-3.5">
                <EnvTile color={color} icon={icon} size={42} />
                <div className="min-w-0 flex-1">
                  <h2 className="m-0 truncate text-[15.5px] font-semibold text-ink">
                    {name.trim() || "Novo ambiente"}
                  </h2>
                  <p className="m-0 mt-0.5 truncate text-[12px] text-ink-2">
                    {description.trim() || "Agrupe projetos locais relacionados"}
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              <div>
                <label
                  htmlFor="env-name"
                  className="mb-1.5 block text-[12px] font-medium text-ink-2"
                >
                  Nome
                </label>
                <input
                  id="env-name"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Plataforma Core"
                  className="h-9 w-full rounded-lg border-0 bg-island-2 px-3 text-[13px] text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/45"
                />
              </div>

              <div>
                <label
                  htmlFor="env-desc"
                  className="mb-1.5 block text-[12px] font-medium text-ink-2"
                >
                  Descrição (opcional)
                </label>
                <textarea
                  id="env-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Escopo funcional ou serviços integrados"
                  className="w-full resize-none rounded-lg border-0 bg-island-2 px-3 py-2 text-[13px] text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent/45"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
                <div>
                  <div className="mb-2 text-[12px] font-medium text-ink-2">
                    Cor
                  </div>
                  <div
                    className="flex flex-wrap gap-2 pt-0.5"
                    role="radiogroup"
                    aria-label="Cor do ambiente"
                  >
                    {ENV_COLORS.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        role="radio"
                        aria-checked={color === c.key}
                        aria-label={c.label}
                        title={c.label}
                        onClick={() => setColor(c.key)}
                        className="h-7 w-7 cursor-pointer rounded-full border-0 transition-transform hover:scale-110"
                        style={{
                          background: `var(--c-${c.key})`,
                          boxShadow:
                            color === c.key
                              ? "0 0 0 2px var(--island-solid), 0 0 0 4px var(--ink)"
                              : "none",
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-[12px] font-medium text-ink-2">
                    Ícone
                  </div>
                  <div
                    className="grid grid-cols-5 gap-1.5"
                    role="radiogroup"
                    aria-label="Ícone do ambiente"
                  >
                    {ENV_ICONS.map(({ key, label, Icon }) => {
                      const active = icon === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={label}
                          title={label}
                          onClick={() => setIcon(key)}
                          className="flex h-10 cursor-pointer items-center justify-center rounded-lg border-0 transition-colors"
                          style={{
                            color: active ? `var(--c-${color})` : "var(--ink-2)",
                            background: active
                              ? `color-mix(in srgb, var(--c-${color}) 20%, transparent)`
                              : "var(--island-2)",
                          }}
                        >
                          <Icon size={20} strokeWidth={1.75} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="h-8 cursor-pointer rounded-lg border-0 bg-island-2 px-3.5 text-[12.5px] font-medium text-ink-2 hover:bg-raised hover:text-ink"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary !h-8 !rounded-lg !px-4"
                  disabled={isLoading || !name.trim()}
                >
                  <Plus size={15} strokeWidth={2} />
                  {isLoading ? "Criando…" : "Criar ambiente"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <SettingsModal />
    </div>
  );
}

/* ============================================================================
   BORDERLESS PROJECT CARD (GRID VIEW ITEM)
   ============================================================================ */

function ProjectCard({
  project,
  env,
  disabled,
  onOpenProject,
  onOpenEnvironment,
  onDismiss,
}: {
  project: RecentProject;
  env:
    | {
        id: number;
        name: string;
        color: string;
        icon: string;
      }
    | undefined;
  disabled: boolean;
  onOpenProject: () => void;
  onOpenEnvironment: (envId: number) => void;
  onDismiss: () => void;
}) {
  const envColor = env?.color ?? "violet";
  const envName = env?.name ?? project.environmentName;
  const EnvGlyph =
    ENV_ICONS.find((i) => i.key === env?.icon)?.Icon ?? FolderKanban;
  const techs = project.technologies ?? [];

  const ep = project.entrypointsCount ?? 0;
  const cls = project.classesCount ?? 0;
  const mth = project.methodsCount ?? 0;
  const hasStats =
    typeof project.classesCount === "number" ||
    typeof project.entrypointsCount === "number";

  return (
    <article className="group relative flex flex-col justify-between rounded-xl bg-island-2/65 p-4.5 transition-colors hover:bg-raised">
      <div>
        {/* Top Row: Language Icon + Name + Environment Pill */}
        <div className="flex items-start justify-between gap-2.5">
          <button
            type="button"
            disabled={disabled}
            onClick={onOpenProject}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 border-0 bg-transparent p-0 text-left"
          >
            <LanguageIcon
              language={project.language}
              version={project.languageVersion}
              size={48}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold text-ink group-hover:text-accent">
                {project.name}
              </span>
              <span className="mt-0.5 block truncate text-[12px] text-ink-3">
                {[
                  languageLabel(project.language, project.languageVersion),
                  project.buildSystem,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {env && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpenEnvironment(env.id)}
                title={`Abrir ambiente ${envName}`}
                className="inline-flex max-w-[136px] cursor-pointer items-center gap-1.5 truncate rounded-lg border-0 px-2.5 py-1 text-[11.5px] font-medium transition-opacity hover:opacity-85"
                style={{
                  color: `var(--c-${envColor})`,
                  background: `color-mix(in srgb, var(--c-${envColor}) 15%, transparent)`,
                }}
              >
                <EnvGlyph size={14.5} strokeWidth={1.85} className="shrink-0" />
                <span className="truncate">{envName}</span>
              </button>
            )}
            <button
              type="button"
              aria-label={`Remover ${project.name} dos recentes`}
              title="Remover dos recentes"
              onClick={onDismiss}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink-3 opacity-0 transition-opacity hover:text-ink group-hover:opacity-100 focus-visible:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Middle: Larger Borderless Tech Badges + Structural Summary */}
        <button
          type="button"
          disabled={disabled}
          onClick={onOpenProject}
          className="mt-4 block w-full cursor-pointer space-y-3.5 border-0 bg-transparent p-0 text-left"
        >
          {techs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {techs.slice(0, 3).map((t) => (
                <TechBadge key={t} tech={t} size="lg" />
              ))}
              {techs.length > 3 && (
                <span
                  className="inline-flex h-[34px] items-center rounded-lg px-2.5 text-[12px] font-medium text-ink-3"
                  style={{
                    background: "color-mix(in srgb, var(--ink) 6%, transparent)",
                  }}
                >
                  +{techs.length - 3}
                </span>
              )}
            </div>
          )}

          {hasStats && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-2 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Waypoints
                  size={17.5}
                  strokeWidth={1.85}
                  style={{ color: "var(--c-jade)" }}
                />
                <span>
                  {ep} {ep === 1 ? "entrada" : "entradas"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Boxes
                  size={17.5}
                  strokeWidth={1.85}
                  style={{ color: "var(--c-sky)" }}
                />
                <span>
                  {cls} {cls === 1 ? "classe" : "classes"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <GitFork
                  size={17.5}
                  strokeWidth={1.85}
                  style={{ color: "var(--c-violet)" }}
                />
                <span>
                  {mth} {mth === 1 ? "método" : "métodos"}
                </span>
              </span>
            </div>
          )}
        </button>
      </div>

      {/* Bottom Row: Path & Relative Time (no divider line!) */}
      <button
        type="button"
        disabled={disabled}
        onClick={onOpenProject}
        className="mt-3.5 flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left"
      >
        <span
          className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-3"
          title={project.rootPath}
        >
          {shortenPath(project.rootPath)}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] text-ink-3 tabular-nums">
          <span>{formatRelativeTime(project.openedAt)}</span>
          <ArrowRight
            size={13}
            className="text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
          />
        </span>
      </button>
    </article>
  );
}
