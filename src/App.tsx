import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  ChevronRight,
  Code2,
  FolderKanban,
  GitFork,
  GitBranch,
  Layers,
  Network,
  Orbit,
  PanelLeft,
  Search,
  Settings,
  Waypoints,
  X,
} from "lucide-react";
import { EnvironmentLauncher } from "./components/environments/EnvironmentLauncher";
import { EnvironmentProjectsView } from "./components/environments/EnvironmentProjectsView";
import { ArchitectureView } from "./components/views/ArchitectureView";
import { ArchitectureOverview } from "./components/views/ArchitectureOverview";
import { EntrypointsCatalogView } from "./components/views/EntrypointsCatalogView";
import { EntrypointsOverview } from "./components/views/EntrypointsOverview";
import { ExecutionFlowView } from "./components/views/ExecutionFlowView";
import { LayersView } from "./components/views/LayersView";
import { ClassAnatomyView } from "./components/views/ClassAnatomyView";
import { Sidebar } from "./components/sidebar/Sidebar";
import { SourcePanel } from "./components/inspector/SourcePanel";
import { CommandPalette } from "./components/shared/CommandPalette";
import { SettingsModal } from "./components/settings/SettingsModal";
import { WorkspaceTooltips } from "./components/shared/WorkspaceTooltips";
import { EnvTile } from "./components/icons/EnvIcons";
import { LanguageIcon } from "./components/icons/LanguageIcon";
import { SymbolIcon } from "./components/icons/SymbolIcon";
import { useWorkspaceStore } from "./stores/useWorkspaceStore";
import type { WorkspaceTab } from "./types/grapho";
import { isTauriRuntime } from "./lib/tauriClient";
import { CancelIndexButton } from "./components/shared/CancelIndexButton";
import { findMethodByReference } from "./lib/flowModel";

function useResize(initial: number, min: number, max: number) {
  const [width, setWidth] = useState(initial);
  const start = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const base = width;
      const move = (ev: MouseEvent) =>
        setWidth(Math.max(min, Math.min(max, base + ev.clientX - startX)));
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [width, min, max]
  );
  return [width, start] as const;
}

function ResizeHandle({ onMouseDown }: { onMouseDown: (e: React.MouseEvent) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onMouseDown={onMouseDown}
      className="workspace-resize w-1.5 shrink-0 cursor-col-resize rounded transition-colors hover:bg-accent/40"
    />
  );
}

export function App() {
  const loadEnvironments = useWorkspaceStore((s) => s.loadEnvironments);
  const activeSnapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const projectionError = useWorkspaceStore((s) => s.projectionError);
  const projectionLoading = useWorkspaceStore((s) => s.projectionLoading);
  const loadProjection = useWorkspaceStore((s) => s.loadProjection);
  const activeTab = useWorkspaceStore((s) => s.activeTab);
  const leftPanelOpen = useWorkspaceStore((s) => s.leftPanelOpen);
  const sourceTarget = useWorkspaceStore((s) => s.sourceTarget);
  const isIndexing = useWorkspaceStore((s) => s.isIndexing);
  const errorMessage = useWorkspaceStore((s) => s.errorMessage);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const monitoringEnabled = useWorkspaceStore(s => s.monitoringEnabled);
  const freshness = useWorkspaceStore(s => s.freshness);
  const freshnessChecking = useWorkspaceStore(s => s.freshnessChecking);
  const freshnessError = useWorkspaceStore(s => s.freshnessError);
  const checkFreshness = useWorkspaceStore(s => s.checkFreshness);

  const canGoBack = useWorkspaceStore((s) => s.canGoBack);
  const canGoForward = useWorkspaceStore((s) => s.canGoForward);
  const goBack = useWorkspaceStore((s) => s.goBack);
  const goForward = useWorkspaceStore((s) => s.goForward);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);

  const closeEnvironmentToLauncher = useWorkspaceStore((s) => s.closeEnvironmentToLauncher);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const setLeftPanelOpen = useWorkspaceStore((s) => s.setLeftPanelOpen);
  const openSource = useWorkspaceStore((s) => s.openSource);
  const closeSource = useWorkspaceStore((s) => s.closeSource);
  const clearError = useWorkspaceStore((s) => s.clearError);

  const [leftWidth, startLeft] = useResize(310, 240, 560);

  useEffect(() => {
    loadEnvironments();
  }, [loadEnvironments]);

  useEffect(() => {
    if (activeSnapshot?.partial && activeTab !== "projects" && activeTab !== "entrypoints" && activeTab !== "systems" && !projectionLoading && !projectionError) void loadProjection();
  }, [activeSnapshot, activeTab, projectionLoading, projectionError, loadProjection]);

  useEffect(() => {
    if (!activeSnapshot || !monitoringEnabled || !isTauriRuntime()) return;
    void checkFreshness();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void checkFreshness(); }, 30000);
    const onFocus = () => { if (document.visibilityState === "visible") void checkFreshness(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onFocus); };
  }, [activeSnapshot, monitoringEnabled, checkFreshness]);

  // Global Alt+Left / Alt+Right history navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goBack, goForward]);

  if (!activeSnapshot) return <EnvironmentLauncher />;

  const { environment, projects, symbols } = activeSnapshot;
  const selectedSymbol = symbols.find((s) => s.id === selectedSymbolId) ?? null;
  const selectedMethod = selectedSymbol ? findMethodByReference(selectedSymbol, selectedMethodName) : null;
  const selectedProject = selectedSymbol
    ? projects.find((p) => p.id === selectedSymbol.projectId) ?? null
    : null;
  const selectedGit = selectedProject ? freshness.find(f => f.projectId === selectedProject.id) : null;

  const tabs: { id: WorkspaceTab; label: string; icon: typeof Network; color: string }[] = [
    { id: "projects", label: "Projetos", icon: FolderKanban, color: "amber" },
    { id: "systems", label: "Arquitetura", icon: Network, color: "sky" },
    { id: "entrypoints", label: "Contratos", icon: Waypoints, color: "jade" },
    { id: "flow", label: "Fluxos", icon: GitFork, color: "teal" },
    { id: "class-diagram", label: "Classes", icon: Orbit, color: "orchid" },
    { id: "layers", label: "Camadas", icon: Layers, color: "violet" },
  ];

  const renderCenterView = () => {
    if (activeSnapshot.partial && activeTab === "entrypoints") return <EntrypointsOverview />;
    if (activeSnapshot.partial && activeTab === "systems") return <ArchitectureOverview />;
    if (activeSnapshot.partial && activeTab !== "projects") {
      return <div className="flex h-full items-center justify-center p-8 text-center" role="status">
        <div><p className="text-[14px] font-semibold text-ink">{projectionError ? "Não foi possível carregar as visões" : "Preparando as visões do ambiente…"}</p>
          <p className="mt-2 text-[12px] text-ink-2">{projectionError ? projectionError : "Você já pode consultar projetos e pesquisar elementos enquanto os dados são carregados."}</p>
          {projectionError && <button type="button" className="btn mt-3" onClick={() => void loadProjection()}>Tentar novamente</button>}
        </div>
      </div>;
    }
    switch (activeTab) {
      case "systems":
        return <ArchitectureView />;
      case "entrypoints":
        return <EntrypointsCatalogView />;
      case "flow":
        return <ExecutionFlowView />;
      case "layers":
        return <LayersView />;
      case "class-diagram":
        return <ClassAnatomyView />;
      case "projects":
        return <EnvironmentProjectsView />;
    }
  };

  return (
    <div className="flex h-dvh w-full flex-col gap-2 p-2">
      <header className="island shrink-0 select-none">
        <div className="flex min-h-12 items-center justify-between gap-3 px-2">
          <div className="flex h-full min-w-0 items-center gap-1.5">
            <button
              type="button"
              className="btn btn-ghost !h-9 !gap-2 !px-2"
              title="Voltar para a lista de ambientes"
              aria-label={`Voltar para ambientes · ${environment.name}`}
              onClick={closeEnvironmentToLauncher}
            >
              <EnvTile color={environment.color} icon={environment.icon} size={28} />
              <span className="max-w-[150px] truncate text-[13px] font-semibold text-ink">
                {environment.name}
              </span>
            </button>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                className="btn btn-ghost btn-icon !h-7 !w-7"
                title="Voltar no histórico (Alt+←)"
                aria-label="Voltar no histórico"
                disabled={!canGoBack()}
                onClick={goBack}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon !h-7 !w-7"
                title="Avançar no histórico (Alt+→)"
                aria-label="Avançar no histórico"
                disabled={!canGoForward()}
                onClick={goForward}
              >
                <ArrowRight size={14} />
              </button>
            </div>

          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="btn"
              title="Buscar em todo o ambiente (Ctrl+K)"
              aria-label="Buscar no ambiente"
              onClick={() => setCommandPaletteOpen(true)}
            >
              <Search size={15} strokeWidth={1.8} />
              <span className="hidden sm:inline">Buscar no ambiente</span>
              <kbd className="workspace-search-shortcut text-[10px] text-ink-2">Ctrl+K</kbd>
            </button>
            {isIndexing && activeTab !== "projects" && <CancelIndexButton />}
            <button type="button" className="btn btn-ghost btn-icon" title="Configurações (Ctrl+,)" aria-label="Configurações" onClick={() => setSettingsOpen(true)}>
              <Settings size={17} strokeWidth={1.7} />
            </button>
          </div>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-t border-line px-2">
          <nav className="workspace-navigation flex min-w-0 flex-1 items-stretch overflow-x-auto" aria-label="Visões do ambiente">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  className="tab"
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={16} strokeWidth={1.7} style={{ color: active ? `var(--c-${tab.color})` : undefined }} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
          <div className="flex min-w-0 items-center gap-1.5">
            {projects.length > 1 && (
              <label className="flex min-w-0 items-center gap-2 text-xs text-ink-2">
                <span>Escopo</span>
                <select className="input !h-8 !w-auto max-w-44" value={filterProjectId ?? ""} onChange={(event) => setFilterProjectId(event.target.value ? Number(event.target.value) : null)}>
                  <option value="">Todos os projetos</option>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </label>
            )}
            {!activeSnapshot.partial && <>
              <button type="button" className="btn btn-ghost" aria-label="Explorador" title="Mostrar ou ocultar explorador" aria-pressed={leftPanelOpen} onClick={() => setLeftPanelOpen(!leftPanelOpen)}>
                <PanelLeft size={16} /><span className="hidden xl:inline">Explorador</span>
              </button>
              {activeTab !== "flow" && <button type="button" className="btn btn-ghost" aria-label="Código da seleção" aria-expanded={!!sourceTarget} aria-controls={sourceTarget ? "workspace-source" : undefined}
                title={sourceTarget ? "Fechar código" : selectedSymbolId ? "Abrir o código da seleção" : "Selecione uma estrutura para abrir o código"}
                disabled={!sourceTarget && !selectedSymbolId}
                onClick={() => sourceTarget ? closeSource() : selectedSymbolId && openSource(selectedSymbolId, selectedMethodName)}>
                <Code2 size={16} /> Código
              </button>}
            </>}
          </div>
        </div>
      </header>

      {errorMessage && (
        <div
          className="flex shrink-0 items-center justify-between rounded-lg border px-3 py-1.5 text-[12px]"
          style={{
            color: "var(--c-rose)",
            background: "color-mix(in srgb, var(--c-rose) 12%, transparent)",
            borderColor: "color-mix(in srgb, var(--c-rose) 30%, transparent)",
          }}
          role="alert"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-6 !w-6"
            aria-label="Fechar aviso"
            onClick={clearError}
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      )}

      {/* Workbench */}
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1" inert={!!sourceTarget}>
        {leftPanelOpen && !activeSnapshot.partial && (
          <>
            <Sidebar width={leftWidth} />
            <ResizeHandle onMouseDown={startLeft} />
          </>
        )}

          <main className={activeTab === "flow" ? "island workspace-flow-surface min-w-0 flex-1 overflow-hidden" : "island min-w-0 flex-1 overflow-hidden"}>
            {renderCenterView()}
          </main>
        </div>
        {sourceTarget && <div className="absolute inset-0 z-30"><SourcePanel /></div>}
      </div>

      {/* Breadcrumb status bar */}
      <footer className="island flex min-h-8 shrink-0 items-center justify-between gap-4 px-3 text-xs text-ink-2 select-none">
        <div className="flex min-w-0 items-center gap-1.5" aria-label="Localização da seleção">
          {selectedProject && selectedSymbol && (
            <>
              <LanguageIcon
                language={selectedProject.primaryLanguage}
                version={selectedProject.languageVersion}
                size={16}
              />
              <span className="truncate" title={selectedProject.name}>{selectedProject.name}</span>
              {selectedSymbol.packageName && (
                <>
                  <ChevronRight size={13} className="shrink-0 text-ink-3" />
                  <span className="truncate font-mono text-[11px] text-ink-2" title={selectedSymbol.packageName}>
                    {selectedSymbol.packageName}
                  </span>
                </>
              )}
              <ChevronRight size={13} className="shrink-0 text-ink-3" />
              <SymbolIcon kind={selectedSymbol.kind} size={15} />
              <span className="truncate text-ink">{selectedSymbol.name}</span>
              {selectedMethod && (
                <>
                  <ChevronRight size={13} className="shrink-0 text-ink-3" />
                  <SymbolIcon kind="Method" size={15} />
                  <span className="truncate font-mono text-ink">{selectedMethod.signature || `${selectedMethod.name}()`}</span>
                </>
              )}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[10.5px] text-ink-3">
          {selectedGit && (selectedGit.gitBranch || selectedGit.gitCommit) && <span className="hidden max-w-48 items-center gap-1 truncate font-mono lg:inline-flex" title={[selectedGit.gitBranch, selectedGit.gitCommit].filter(Boolean).join(" · ")}><GitBranch size={12} />{selectedGit.gitBranch ?? "HEAD destacado"}{selectedGit.gitCommit ? ` · ${selectedGit.gitCommit.slice(0, 8)}` : ""}</span>}
          {isTauriRuntime() && <button type="button" className="btn btn-ghost !h-6 !px-1.5" onClick={() => { setActiveTab("projects"); }} title={freshnessError ?? "Ver estado dos projetos"}>
            {freshness.some(f => f.state !== "current") || freshnessError ? <AlertCircle size={13} style={{color: "var(--c-amber)"}} /> : <RefreshCw size={12} />}
            {isIndexing ? "Analisando…" : freshnessChecking ? "Verificando arquivos…" : !monitoringEnabled ? "Monitoramento pausado" : freshnessError ? "Verificação indisponível" : freshness.some(f => f.state === "changed") ? "Alterações detectadas" : freshness.some(f => f.state === "unavailable") ? "Projeto indisponível" : freshness.some(f => f.state === "unknown") ? "Reindexação necessária" : freshness.length === projects.length && projects.length ? "Arquivos verificados" : "Estado não verificado"}
          </button>}
          <span className="hidden tabular-nums sm:inline">{projects.length} {projects.length === 1 ? "projeto" : "projetos"} · somente leitura</span>
        </div>
      </footer>

      <WorkspaceTooltips />
      <CommandPalette />
      <SettingsModal />
    </div>
  );
}

export default App;
