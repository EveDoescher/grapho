import { create } from "zustand";
import type {
  EnvironmentRecord,
  EnvironmentSnapshot,
  InspectorTab,
  ThemeMode,
  ToolRailSection,
  WorkspaceTab,
} from "../types/grapho";

function readStoredTheme(): ThemeMode {
  try {
    return localStorage.getItem("grapho-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}
import {
  apiAddProjectToEnvironment,
  apiCreateEnvironment,
  apiDeleteEnvironment,
  apiListEnvironments,
  apiLoadEnvironmentSnapshot,
  apiRemoveProject,
  apiRescanProject,
  pickProjectFolder,
} from "../lib/tauriClient";

export interface NavEntry {
  tab: WorkspaceTab;
  symbolId: string | null;
  methodName: string | null;
  filterProjectId: number | null;
  flowRootSymbolId?: string | null;
  flowRootMethodName?: string | null;
  inspectorTab?: InspectorTab;
}

export interface RecentProject {
  projectId: number;
  environmentId: number;
  name: string;
  environmentName: string;
  rootPath: string;
  language: string;
  openedAt: number;
}

function readPreference<T>(key: string, fallback: T): T {
  try { const value = JSON.parse(localStorage.getItem(key) ?? "null"); return typeof value === typeof fallback && value !== null ? value : fallback; } catch { return fallback; }
}
function persistPreference(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* local storage unavailable */ } }

interface WorkspaceState {
  recentProjects: RecentProject[];
  openProject: (projectId: number) => void;
  openRecentProject: (environmentId: number, projectId: number) => Promise<void>;
  excludedDirectories: string;
  setExcludedDirectories: (value: string) => void;
  codeFontSize: number;
  codeWrap: boolean;
  setCodeFontSize: (size: number) => void;
  setCodeWrap: (wrap: boolean) => void;
  recentEnvironments: Record<string, number>;

  environments: EnvironmentRecord[];
  activeSnapshot: EnvironmentSnapshot | null;
  isLoading: boolean;
  isIndexing: boolean;
  errorMessage: string | null;

  theme: ThemeMode;
  toggleTheme: () => void;

  activeTab: WorkspaceTab;
  railSection: ToolRailSection;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  inspectorTab: InspectorTab;

  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  showSupportLayer: boolean;
  setShowSupportLayer: (show: boolean) => void;

  flowRootSymbolId: string | null;
  flowRootMethodName: string | null;
  inspectSymbol: (symbolId: string, methodName?: string | null) => void;
  history: NavEntry[];
  historyIndex: number;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;

  searchQuery: string;
  filterProjectId: number | null;
  selectedSymbolId: string | null;
  selectedMethodName: string | null;

  loadEnvironments: () => Promise<void>;
  createNewEnvironment: (
    name: string,
    description: string,
    color: string,
    icon: string
  ) => Promise<void>;
  removeEnvironment: (envId: number) => Promise<void>;
  openEnvironment: (envId: number) => Promise<void>;
  closeEnvironmentToLauncher: () => Promise<void>;

  promptAndAddProject: () => Promise<void>;
  rescanProject: (projectId: number) => Promise<void>;
  removeProject: (projectId: number) => Promise<void>;

  setActiveTab: (tab: WorkspaceTab) => void;
  toggleRailSection: (section: ToolRailSection) => void;
  setRightPanelOpen: (open: boolean) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setSearchQuery: (q: string) => void;
  setFilterProjectId: (projectId: number | null) => void;
  selectSymbol: (symbolId: string | null, methodName?: string | null) => void;
  focusSymbolInTab: (
    symbolId: string,
    tab: WorkspaceTab,
    methodName?: string | null
  ) => void;
  clearError: () => void;
}

function appendHistory(state: WorkspaceState, next: NavEntry): NavEntry[] {
  const entries = state.history.slice(0, state.historyIndex + 1);
  const current: NavEntry = {
    tab: state.activeTab, symbolId: state.selectedSymbolId,
    methodName: state.selectedMethodName, filterProjectId: state.filterProjectId,
    flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName,
    inspectorTab: state.inspectorTab,
  };
  if (entries.length) entries[entries.length - 1] = current;
  else entries.push(current);
  return [...entries, next].slice(-35);
}

function pickInitialSymbolAndMethod(snapshot: EnvironmentSnapshot): {
  symbolId: string | null;
  methodName: string | null;
} {
  // Prefer an entrypoint symbol first if available
  const epSym = snapshot.symbols.find(
    (s) =>
      s.stereotype === "REST" ||
      s.stereotype === "SOAP" ||
      s.methods.some((m) => m.httpMethod || m.soapOperation)
  );
  const chosen = epSym ?? snapshot.symbols[0] ?? null;
  if (!chosen) return { symbolId: null, methodName: null };

  const epMethod =
    chosen.methods.find((m) => m.httpMethod || m.soapOperation) ??
    chosen.methods[0] ??
    null;

  return {
    symbolId: chosen.id,
    methodName: epMethod?.name ?? null,
  };
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  recentProjects: (() => {
    const value = readPreference<unknown>("grapho-recent-projects", []);
    return Array.isArray(value) ? value.filter((p): p is RecentProject =>
      p && typeof p.projectId === "number" && typeof p.environmentId === "number" && typeof p.name === "string"
      && typeof p.environmentName === "string" && typeof p.rootPath === "string" && typeof p.language === "string"
      && typeof p.openedAt === "number").slice(0, 20) : [];
  })(),
  openProject: (projectId) => {
    const state = get();
    const snapshot = state.activeSnapshot;
    const project = snapshot?.projects.find(p => p.id === projectId);
    if (!snapshot || !project) return;
    const recent: RecentProject = { projectId, environmentId: snapshot.environment.id,
      name: project.name, environmentName: snapshot.environment.name, rootPath: project.rootPath,
      language: project.primaryLanguage, openedAt: Date.now() };
    const recentProjects = [recent, ...state.recentProjects.filter(p => p.projectId !== projectId || p.environmentId !== recent.environmentId)].slice(0, 20);
    persistPreference("grapho-recent-projects", recentProjects);
    set({ recentProjects });
    get().setFilterProjectId(projectId);
    get().setActiveTab("systems");
  },
  openRecentProject: async (environmentId, projectId) => {
    await get().openEnvironment(environmentId);
    if (get().activeSnapshot?.environment.id !== environmentId) return;
    if (!get().activeSnapshot?.projects.some(p => p.id === projectId)) {
      const recentProjects = get().recentProjects.filter(p => p.environmentId !== environmentId || p.projectId !== projectId);
      persistPreference("grapho-recent-projects", recentProjects);
      set({ recentProjects, errorMessage: "Este projeto não está mais vinculado ao ambiente." });
      return;
    }
    get().openProject(projectId);
  },
  excludedDirectories: readPreference("grapho-excluded-directories", ""),
  setExcludedDirectories: (excludedDirectories) => { persistPreference("grapho-excluded-directories", excludedDirectories); set({ excludedDirectories }); },
  codeFontSize: Math.max(10, Math.min(20, readPreference("grapho-code-size", 12))),
  codeWrap: readPreference("grapho-code-wrap", false),
  setCodeFontSize: (size) => { const codeFontSize = Math.max(10, Math.min(20, size)); persistPreference("grapho-code-size", codeFontSize); set({ codeFontSize }); },
  setCodeWrap: (codeWrap) => { persistPreference("grapho-code-wrap", codeWrap); set({ codeWrap }); },
  recentEnvironments: readPreference("grapho-recent-environments", {}),
  environments: [],
  activeSnapshot: null,
  isLoading: false,
  isIndexing: false,
  errorMessage: null,

  theme: readStoredTheme(),
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("grapho-theme", next);
    } catch {
      /* storage unavailable */
    }
    set({ theme: next });
  },

  activeTab: "systems",
  railSection: "projects",
  leftPanelOpen: true,
  rightPanelOpen: true,
  inspectorTab: "contract",

  commandPaletteOpen: false,
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  showSupportLayer: readPreference("grapho-support-layer", false),
  setShowSupportLayer: (showSupportLayer) => { persistPreference("grapho-support-layer", showSupportLayer); set({ showSupportLayer }); },

  flowRootSymbolId: null,
  flowRootMethodName: null,
  inspectSymbol: (selectedSymbolId, selectedMethodName = null) => set({ selectedSymbolId, selectedMethodName, rightPanelOpen: true }),
  history: [],
  historyIndex: -1,
  canGoBack: () => get().historyIndex > 0,
  canGoForward: () => get().historyIndex < get().history.length - 1,
  goBack: () => {
    const state = get();
    const { history, historyIndex } = state;
    if (historyIndex <= 0) return;
    const target = history[historyIndex - 1];
    const updatedHistory = [...history];
    updatedHistory[historyIndex] = { tab: state.activeTab, symbolId: state.selectedSymbolId, methodName: state.selectedMethodName, filterProjectId: state.filterProjectId, flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName, inspectorTab: state.inspectorTab };
    set({
      history: updatedHistory,
      historyIndex: historyIndex - 1,
      activeTab: target.tab,
      selectedSymbolId: target.symbolId,
      selectedMethodName: target.methodName,
      filterProjectId: target.filterProjectId,
      flowRootSymbolId: target.flowRootSymbolId ?? target.symbolId,
      flowRootMethodName: target.flowRootMethodName ?? target.methodName,
      inspectorTab: target.inspectorTab ?? "contract",
    });
  },
  goForward: () => {
    const state = get();
    const { history, historyIndex } = state;
    if (historyIndex >= history.length - 1) return;
    const target = history[historyIndex + 1];
    const updatedHistory = [...history];
    updatedHistory[historyIndex] = { tab: state.activeTab, symbolId: state.selectedSymbolId, methodName: state.selectedMethodName, filterProjectId: state.filterProjectId, flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName, inspectorTab: state.inspectorTab };
    set({
      history: updatedHistory,
      historyIndex: historyIndex + 1,
      activeTab: target.tab,
      selectedSymbolId: target.symbolId,
      selectedMethodName: target.methodName,
      filterProjectId: target.filterProjectId,
      flowRootSymbolId: target.flowRootSymbolId ?? target.symbolId,
      flowRootMethodName: target.flowRootMethodName ?? target.methodName,
      inspectorTab: target.inspectorTab ?? "contract",
    });
  },

  searchQuery: "",
  filterProjectId: null,
  selectedSymbolId: null,
  selectedMethodName: null,

  loadEnvironments: async () => {
    try {
      set({ isLoading: true, errorMessage: null });
      const environments = await apiListEnvironments();
      set({ environments, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  createNewEnvironment: async (
    name: string,
    description: string,
    color: string,
    icon: string
  ) => {
    try {
      set({ isLoading: true, errorMessage: null });
      const created = await apiCreateEnvironment(name, description, color, icon);
      const snapshot = await apiLoadEnvironmentSnapshot(created.id);
      const environments = await apiListEnvironments();
      set({
        environments,
        activeSnapshot: snapshot,
        activeTab: "projects",
        flowRootSymbolId: null,
        flowRootMethodName: null,
        history: [],
        historyIndex: -1,
        railSection: "projects",
        selectedSymbolId: null,
        selectedMethodName: null,
        filterProjectId: null,
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  removeEnvironment: async (envId: number) => {
    try {
      await apiDeleteEnvironment(envId);
      const environments = await apiListEnvironments();
      const current = get().activeSnapshot;
      const recentProjects = get().recentProjects.filter(p => p.environmentId !== envId);
      persistPreference("grapho-recent-projects", recentProjects);
      set({
        environments,
        recentProjects,
        activeSnapshot: current?.environment.id === envId ? null : current,
      });
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  openEnvironment: async (envId: number) => {
    try {
      set({ isLoading: true, errorMessage: null });
      const snapshot = await apiLoadEnvironmentSnapshot(envId);
      const recentEnvironments = { ...get().recentEnvironments, [envId]: Date.now() };
      persistPreference("grapho-recent-environments", recentEnvironments);
      set({ recentEnvironments });
      const initial = pickInitialSymbolAndMethod(snapshot);
      set({
        activeSnapshot: snapshot,
        activeTab: snapshot.projects.length === 0 ? "projects" : "systems",
        selectedSymbolId: initial.symbolId,
        selectedMethodName: initial.methodName,
        flowRootSymbolId: initial.symbolId,
        flowRootMethodName: initial.methodName,
        filterProjectId: null,
        searchQuery: "",
        history: [
          {
            tab: snapshot.projects.length === 0 ? "projects" : "systems",
            symbolId: initial.symbolId,
            methodName: initial.methodName,
            filterProjectId: null,
          },
        ],
        historyIndex: 0,
        isLoading: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  closeEnvironmentToLauncher: async () => {
    const environments = await apiListEnvironments().catch(() => get().environments);
    set({
      environments,
      activeSnapshot: null,
      flowRootSymbolId: null,
      flowRootMethodName: null,
      history: [],
      historyIndex: -1,
      selectedSymbolId: null,
      selectedMethodName: null,
      errorMessage: null,
    });
  },

  promptAndAddProject: async () => {
    const current = get().activeSnapshot;
    if (!current) return;
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;

      set({ isIndexing: true, errorMessage: null });
      const snapshot = await apiAddProjectToEnvironment(
        current.environment.id,
        folder,
        get().excludedDirectories.split(/[\n,]/).map(s => s.trim()).filter(Boolean)
      );
      const initial = pickInitialSymbolAndMethod(snapshot);
      const environments = await apiListEnvironments();

      set({
        environments,
        activeSnapshot: snapshot,
        selectedSymbolId: get().selectedSymbolId ?? initial.symbolId,
        selectedMethodName: get().selectedMethodName ?? initial.methodName,
        activeTab: snapshot.projects.length === 1 ? "systems" : get().activeTab,
        isIndexing: false,
      });
    } catch (err) {
      set({
        isIndexing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  rescanProject: async (projectId: number) => {
    try {
      set({ isIndexing: true, errorMessage: null });
      const snapshot = await apiRescanProject(projectId, get().excludedDirectories.split(/[\n,]/).map(s => s.trim()).filter(Boolean));
      const environments = await apiListEnvironments();
      set({
        environments,
        activeSnapshot: snapshot,
        isIndexing: false,
      });
    } catch (err) {
      set({
        isIndexing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  removeProject: async (projectId: number) => {
    try {
      set({ isIndexing: true, errorMessage: null });
      const snapshot = await apiRemoveProject(projectId);
      const recentProjects = get().recentProjects.filter(p => p.projectId !== projectId);
      persistPreference("grapho-recent-projects", recentProjects);
      set({ recentProjects });
      const environments = await apiListEnvironments();
      if (snapshot) {
        const initial = pickInitialSymbolAndMethod(snapshot);
        set({
          environments,
          activeSnapshot: snapshot,
          selectedSymbolId: initial.symbolId,
          selectedMethodName: initial.methodName,
          filterProjectId:
            get().filterProjectId === projectId ? null : get().filterProjectId,
          isIndexing: false,
        });
      } else {
        set({ environments, isIndexing: false });
      }
    } catch (err) {
      set({
        isIndexing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  setActiveTab: (activeTab) => {
    const s = get();
    if (s.activeTab === activeTab) return;
    const entry: NavEntry = {
      tab: activeTab,
      symbolId: s.selectedSymbolId,
      methodName: s.selectedMethodName,
      filterProjectId: s.filterProjectId,
      flowRootSymbolId: s.flowRootSymbolId,
      flowRootMethodName: s.flowRootMethodName,
    };
    if (activeTab === "flow") { entry.flowRootSymbolId = s.selectedSymbolId; entry.flowRootMethodName = s.selectedMethodName; }
    const nextHist = appendHistory(s, { ...entry, inspectorTab: s.inspectorTab });
    set({ activeTab, flowRootSymbolId: activeTab === "flow" ? s.selectedSymbolId : s.flowRootSymbolId, flowRootMethodName: activeTab === "flow" ? s.selectedMethodName : s.flowRootMethodName, history: nextHist, historyIndex: nextHist.length - 1 });
  },

  toggleRailSection: (section) => {
    const { railSection, leftPanelOpen } = get();
    if (railSection === section && leftPanelOpen) {
      set({ leftPanelOpen: false });
    } else {
      set({ railSection: section, leftPanelOpen: true });
    }
  },

  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterProjectId: (filterProjectId) => set({ filterProjectId }),

  selectSymbol: (symbolId, methodName) => {
    const s = get();
    const snap = s.activeSnapshot;
    const sym = snap?.symbols.find((item) => item.id === symbolId) ?? null;
    const resolvedMethod =
      methodName !== undefined
        ? methodName
        : sym?.methods.find((m) => m.httpMethod || m.soapOperation)?.name ??
          sym?.methods[0]?.name ??
          null;
    const entry: NavEntry = {
      tab: s.activeTab,
      symbolId,
      methodName: resolvedMethod,
      filterProjectId: s.filterProjectId,
      flowRootSymbolId: s.flowRootSymbolId,
      flowRootMethodName: s.flowRootMethodName,
    };
    if (s.activeTab === "flow") { entry.flowRootSymbolId = symbolId; entry.flowRootMethodName = resolvedMethod; }
    const nextHist = appendHistory(s, { ...entry, inspectorTab: s.inspectorTab });
    set({
      flowRootSymbolId: entry.flowRootSymbolId,
      flowRootMethodName: entry.flowRootMethodName,
      selectedSymbolId: symbolId,
      selectedMethodName: resolvedMethod,
      rightPanelOpen: true,
      history: nextHist,
      historyIndex: nextHist.length - 1,
    });
  },

  focusSymbolInTab: (symbolId, tab, methodName) => {
    const s = get();
    const snap = s.activeSnapshot;
    const sym = snap?.symbols.find((item) => item.id === symbolId) ?? null;
    const resolvedMethod =
      methodName !== undefined
        ? methodName
        : sym?.methods.find((m) => m.httpMethod || m.soapOperation)?.name ??
          sym?.methods[0]?.name ??
          null;
    const entry: NavEntry = {
      tab,
      symbolId,
      methodName: resolvedMethod,
      filterProjectId: s.filterProjectId,
      flowRootSymbolId: s.flowRootSymbolId,
      flowRootMethodName: s.flowRootMethodName,
    };
    if (tab === "flow") { entry.flowRootSymbolId = symbolId; entry.flowRootMethodName = resolvedMethod; }
    const nextHist = appendHistory(s, { ...entry, inspectorTab: s.inspectorTab });
    set({
      flowRootSymbolId: entry.flowRootSymbolId,
      flowRootMethodName: entry.flowRootMethodName,
      activeTab: tab,
      selectedSymbolId: symbolId,
      selectedMethodName: resolvedMethod,
      rightPanelOpen: true,
      history: nextHist,
      historyIndex: nextHist.length - 1,
    });
  },

  clearError: () => set({ errorMessage: null }),
}));
