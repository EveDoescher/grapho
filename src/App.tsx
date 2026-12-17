import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  ChevronRight,
  FolderKanban,
  FolderPlus,
  GitFork,
  GitBranch,
  Layers,
  Network,
  Orbit,
  PanelRight,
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
import { InspectorDrawer } from "./components/inspector/InspectorDrawer";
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

function useResize(initial: number, min: number, max: number, dir: 1 | -1) {
  const [width, setWidth] = useState(initial);
  const start = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const base = width;
      const move = (ev: MouseEvent) =>
        setWidth(Math.max(min, Math.min(max, base + dir * (ev.clientX - startX))));
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [width, min, max, dir]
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
  const rightPanelOpen = useWorkspaceStore((s) => s.rightPanelOpen);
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
  const promptAndAddProject = useWorkspaceStore((s) => s.promptAndAddProject);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const setLeftPanelOpen = useWorkspaceStore((s) => s.setLeftPanelOpen);
  const setRightPanelOpen = useWorkspaceStore((s) => s.setRightPanelOpen);
  const clearError = useWorkspaceStore((s) => s.clearError);

  const [leftWidth, startLeft] = useResize(310, 240, 560, 1);
  const [rightWidth, startRight] = useResize(400, 300, 680, -1);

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
    { id: "projects", label: `Projetos (${projects.length})`, icon: FolderKanban, color: "amber" },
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
    <div className="flex h-screen w-screen flex-col gap-1.5 p-1.5">
      {/* Top bar */}
      <header className="island flex h-[46px] shrink-0 items-center justify-between gap-2 pl-1.5 pr-2 select-none">
        <div className="flex h-full min-w-0 items-center gap-1.5">
          <button
            type="button"
            className="btn btn-ghost !h-9 !gap-2 !px-2"
            title="Voltar para a lista de ambientes"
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
              title="Voltar (Alt+Left)"
              aria-label="Voltar"
              disabled={!canGoBack()}
              onClick={goBack}
            >
              <ArrowLeft size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon !h-7 !w-7"
              title="Avancar (Alt+Right)"
              aria-label="Avancar"
              disabled={!canGoForward()}
              onClick={goForward}
            >
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="h-5 w-px bg-line" />

          <nav className="workspace-navigation flex h-full items-stretch overflow-x-auto" aria-label="Visões do projeto">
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
                  <Icon size={16} strokeWidth={1.7} style={{ color: `var(--c-${tab.color})` }} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className="btn"
            title="Busca rapida global (Ctrl+K)"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Search size={14} strokeWidth={1.8} className="text-ink-2" />
            <span className="hidden text-ink-2 sm:inline">Buscar</span>
            <span className="workspace-search-shortcut chip !h-4 !px-1 !text-[9.5px]">Ctrl+K</span>
          </button>

          {isIndexing ? <CancelIndexButton /> : <button
            type="button"
            className="btn btn-primary"
            onClick={promptAndAddProject}
          >
            <FolderPlus size={15} strokeWidth={1.8} />
            Adicionar projeto
          </button>}

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            title="Configuracoes (Ctrl+,)"
            aria-label="Configuracoes"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} strokeWidth={1.7} />
          </button>

          <button type="button" className="btn btn-ghost" aria-label={leftPanelOpen ? "Ocultar explorador" : "Mostrar explorador"} title={leftPanelOpen ? "Ocultar explorador" : "Mostrar explorador"} aria-pressed={leftPanelOpen} onClick={() => setLeftPanelOpen(!leftPanelOpen)}><PanelLeft size={17} /><span className="hidden xl:inline">Explorador</span></button>
          <button
            type="button"
            className="btn btn-ghost"
            title="Mostrar ou ocultar detalhes do elemento"
            aria-label="Alternar inspetor"
            aria-pressed={rightPanelOpen}
            onClick={() => setRightPanelOpen(!rightPanelOpen)}
            style={rightPanelOpen ? { background: "var(--select)", color: "var(--ink)" } : undefined}
          >
            <PanelRight size={17} strokeWidth={1.7} /><span className="hidden xl:inline">Detalhes</span>
          </button>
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

      {activeSnapshot.partial && <div className="px-2 text-[11px] text-ink-2" role="status">
        {projectionError ? "Visão completa indisponível; resumos e busca continuam acessíveis." : projectionLoading ? "Carregando a visão completa; resumos e busca continuam acessíveis." : "Resumos e busca disponíveis; a visão completa será carregada quando solicitada."}
      </div>}

      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-2 text-[11px] text-ink-2" aria-label="Localização atual">
        <span>Visão:</span><strong className="text-ink">{tabs.find(tab => tab.id === activeTab)?.label}</strong>
        <ChevronRight size={12} aria-hidden="true" /><span>Projetos:</span><strong className="max-w-48 truncate text-ink">{projects.find(project => project.id === filterProjectId)?.name ?? "Todos"}</strong>
        {selectedSymbol && <><ChevronRight size={12} aria-hidden="true" /><span>Seleção:</span><strong className="max-w-56 truncate text-ink">{selectedSymbol.name}{selectedMethod ? ` · ${selectedMethod.signature || `${selectedMethod.name}()`}` : ""}</strong></>}
      </div>
      {/* Workbench */}
      <div className="relative flex min-h-0 flex-1">
        {leftPanelOpen && !activeSnapshot.partial && (
          <>
            <Sidebar width={leftWidth} />
            <ResizeHandle onMouseDown={startLeft} />
          </>
        )}
        {!leftPanelOpen && <div className="w-0" />}

        <main className="island min-w-0 flex-1 overflow-hidden">
          {renderCenterView()}
        </main>

        {rightPanelOpen && !activeSnapshot.partial && (
          <>
            <ResizeHandle onMouseDown={startRight} />
            <InspectorDrawer width={rightWidth} />
          </>
        )}
      </div>

      {/* Breadcrumb status bar */}
      <footer className="island flex h-[30px] shrink-0 items-center justify-between gap-4 px-3 text-[11.5px] text-ink-2 select-none">
        <div className="flex min-w-0 items-center gap-1.5">
          <EnvTile color={environment.color} icon={environment.icon} size={18} />
          <span className="truncate">{environment.name}</span>
          {selectedProject && selectedSymbol && (
            <>
              <ChevronRight size={13} className="shrink-0 text-ink-3" />
              <LanguageIcon
                language={selectedProject.primaryLanguage}
                version={selectedProject.languageVersion}
                size={16}
              />
              <span className="truncate">{selectedProject.name}</span>
              {selectedSymbol.packageName && (
                <>
                  <ChevronRight size={13} className="shrink-0 text-ink-3" />
                  <span className="truncate font-mono text-[11px] text-ink-3">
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
          <span className="font-mono">{projects.length} projeto(s) · {symbols.length} estruturas · somente leitura</span>
        </div>
      </footer>

      <WorkspaceTooltips />
      <CommandPalette />
      <SettingsModal />
    </div>
  );
}

export default App;
