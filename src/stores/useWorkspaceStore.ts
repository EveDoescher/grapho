import { create } from "zustand";
import { findMethodByReference } from "../lib/flowModel";
import type {
  EnvironmentRecord,
  EnvironmentSnapshot,
  ProjectFreshness,
  ProjectRecord,
  ThemeMode,
  ThemePreference,
  ToolRailSection,
  WorkspaceTab,
} from "../types/grapho";

function readStoredTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem("grapho-theme");
    return saved === "light" || saved === "system" ? saved : "dark";
  } catch {
    return "dark";
  }
}
function resolveTheme(preference: ThemePreference): ThemeMode {
  return preference === "system" ? (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark") : preference;
}
import {
  apiAddProjectToEnvironment,
  apiCheckEnvironmentFreshness,
  apiCreateEnvironment,
  apiDeleteEnvironment,
  apiListEnvironments,
  apiListEnvironmentProjects,
  apiLoadEnvironmentSnapshot,
  apiLoadEnvironmentOverview,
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
  sourceTarget?: SourceTarget | null;
}

type SourceTarget = { symbolId: string; methodName: string | null; line?: number };

export interface RecentProject {
  projectId: number;
  environmentId: number;
  name: string;
  environmentName: string;
  rootPath: string;
  language: string;
  languageVersion?: string | null;
  buildSystem?: string | null;
  technologies?: string[];
  groupId?: string | null;
  artifactId?: string | null;
  classesCount?: number;
  methodsCount?: number;
  entrypointsCount?: number;
  javaFilesCount?: number;
  openedAt: number;
}

function normalizePathKey(p: string): string {
  return p.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
}

function syncSnapshotProjectsIntoRecents(
  existing: RecentProject[],
  snapshot: Pick<EnvironmentSnapshot, "environment" | "projects">,
  touchProjectId?: number,
  dismissedKeys?: Set<string>
): RecentProject[] {
  const envId = snapshot.environment.id;
  const envName = snapshot.environment.name;
  const validIds = new Set(snapshot.projects.map((p) => p.id));
  const now = Date.now();

  const filtered = existing
    .filter((item) => item.environmentId !== envId || validIds.has(item.projectId))
    .map((item) => {
      if (item.environmentId !== envId) return item;
      const proj = snapshot.projects.find((p) => p.id === item.projectId);
      if (!proj) return item;
      return {
        ...item,
        name: proj.name,
        environmentName: envName,
        rootPath: proj.rootPath,
        language: proj.primaryLanguage,
        languageVersion: proj.languageVersion,
        buildSystem: proj.buildSystem,
        technologies: proj.technologies,
        groupId: proj.groupId,
        artifactId: proj.artifactId,
        classesCount: proj.classesCount,
        methodsCount: proj.methodsCount,
        entrypointsCount: proj.entrypointsCount,
        javaFilesCount: proj.javaFilesCount,
        openedAt: touchProjectId === proj.id ? now : item.openedAt,
      };
    });

  const presentIds = new Set(
    filtered.filter((i) => i.environmentId === envId).map((i) => i.projectId)
  );

  const additions: RecentProject[] = snapshot.projects
    .filter((p) => {
      if (presentIds.has(p.id)) return false;
      const key = `${envId}:${p.id}`;
      if (touchProjectId !== p.id && dismissedKeys?.has(key)) return false;
      return true;
    })
    .map((p, idx) => ({
      projectId: p.id,
      environmentId: envId,
      name: p.name,
      environmentName: envName,
      rootPath: p.rootPath,
      language: p.primaryLanguage,
      languageVersion: p.languageVersion,
      buildSystem: p.buildSystem,
      technologies: p.technologies,
      groupId: p.groupId,
      artifactId: p.artifactId,
      classesCount: p.classesCount,
      methodsCount: p.methodsCount,
      entrypointsCount: p.entrypointsCount,
      javaFilesCount: p.javaFilesCount,
      openedAt:
        touchProjectId === p.id
          ? now
          : p.lastIndexedMs > 0
            ? p.lastIndexedMs
            : now - idx,
    }));

  return [...filtered, ...additions]
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, 24);
}

function readPreference<T>(key: string, fallback: T): T {
  try { const value = JSON.parse(localStorage.getItem(key) ?? "null"); return typeof value === typeof fallback && value !== null ? value : fallback; } catch { return fallback; }
}
function persistPreference(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* local storage unavailable */ } }

interface WorkspaceState {
  monitoringEnabled: boolean;
  setMonitoringEnabled: (enabled: boolean) => void;
  freshness: ProjectFreshness[];
  freshnessChecking: boolean;
  freshnessError: string | null;
  checkFreshness: () => Promise<void>;
  recentProjects: RecentProject[];
  dismissedRecentKeys: string[];
  environmentProjects: Record<number, ProjectRecord[]>;
  environmentLinksCount: Record<number, number>;
  openProject: (projectId: number) => void;
  openRecentProject: (environmentId: number, projectId: number) => Promise<void>;
  removeRecentProject: (environmentId: number, projectId: number) => void;
  openFolderQuickly: () => Promise<void>;
  addFolderToEnvironment: (envId: number) => Promise<void>;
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
  projectionError: string | null;
  projectionLoading: boolean;
  loadProjection: () => Promise<void>;
  isIndexing: boolean;
  errorMessage: string | null;

  theme: ThemeMode;
  themePreference: ThemePreference;
  setThemePreference: (preference: ThemePreference) => void;
  refreshSystemTheme: () => void;
  toggleTheme: () => void;

  activeTab: WorkspaceTab;
  railSection: ToolRailSection;
  leftPanelOpen: boolean;
  sourceTarget: SourceTarget | null;
  contractTestMethodId: string | null;

  commandPaletteOpen: boolean;
  commandPaletteEndpoints: boolean;
  setCommandPaletteOpen: (open: boolean, endpoints?: boolean) => void;
  settingsOpen: boolean;
  settingsInitialSection: "appearance" | "editors";
  setSettingsOpen: (open: boolean) => void;
  openEditorSettings: () => void;
  showSupportLayer: boolean;
  setShowSupportLayer: (show: boolean) => void;

  flowRootSymbolId: string | null;
  flowRootMethodName: string | null;
  lastEntry: { environmentId: number; symbolId: string; methodName: string } | null;
  openSource: (symbolId: string, methodName?: string | null, line?: number) => void;
  closeSource: () => void;
  openContractTests: (symbolId: string, methodId: string) => void;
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
  setLeftPanelOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setFilterProjectId: (projectId: number | null) => void;
  selectSymbol: (symbolId: string | null, methodName?: string | null) => void;
  focusSymbolInTab: (
    symbolId: string,
    tab: WorkspaceTab,
    methodName?: string | null,
    openSource?: boolean
  ) => void;
  clearError: () => void;
}

function appendHistory(state: WorkspaceState, next: NavEntry): NavEntry[] {
  const entries = state.history.slice(0, state.historyIndex + 1);
  const current: NavEntry = {
    tab: state.activeTab, symbolId: state.selectedSymbolId,
    methodName: state.selectedMethodName, filterProjectId: state.filterProjectId,
    flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName,
    sourceTarget: state.sourceTarget,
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
    methodName: epMethod?.id ?? null,
  };
}

let environmentOpenGeneration = 0;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  monitoringEnabled: readPreference("grapho-monitoring", true),
  setMonitoringEnabled: monitoringEnabled => { persistPreference("grapho-monitoring", monitoringEnabled); set({ monitoringEnabled, freshness: [], freshnessError: null }); },
  freshness: [],
  freshnessChecking: false,
  freshnessError: null,
  checkFreshness: async () => {
    const state = get();
    const snapshot = state.activeSnapshot;
    if (!snapshot || state.isIndexing || state.freshnessChecking) return;
    const envId = snapshot.environment.id;
    const excluded = state.excludedDirectories;
    set({ freshnessChecking: true, freshnessError: null });
    try {
      const freshness = await apiCheckEnvironmentFreshness(envId, excluded.split(/[\n,]/).map(s => s.trim()).filter(Boolean));
      if (get().activeSnapshot?.environment.id === envId && get().activeSnapshot === snapshot && get().excludedDirectories === excluded && get().monitoringEnabled === state.monitoringEnabled && !get().isIndexing) set({ freshness, freshnessChecking: false });
      else set({ freshnessChecking: false });
    } catch (error) {
      if (get().activeSnapshot?.environment.id === envId) set({ freshnessChecking: false, freshnessError: String(error), freshness: [] });
      else set({ freshnessChecking: false });
    }
  },
  recentProjects: (() => {
    const value = readPreference<unknown>("grapho-recent-projects", []);
    return Array.isArray(value) ? value.filter((p): p is RecentProject =>
      p && typeof p.projectId === "number" && typeof p.environmentId === "number" && typeof p.name === "string"
      && typeof p.environmentName === "string" && typeof p.rootPath === "string" && typeof p.language === "string"
      && typeof p.openedAt === "number").slice(0, 20) : [];
  })(),
  dismissedRecentKeys: readPreference<string[]>("grapho-dismissed-recents", []),
  environmentProjects: {},
  environmentLinksCount: {},
  openProject: (projectId) => {
    const state = get();
    const snapshot = state.activeSnapshot;
    const project = snapshot?.projects.find(p => p.id === projectId);
    if (!snapshot || !project) return;
    const key = `${snapshot.environment.id}:${projectId}`;
    const dismissedRecentKeys = state.dismissedRecentKeys.filter(k => k !== key);
    persistPreference("grapho-dismissed-recents", dismissedRecentKeys);
    const recentProjects = syncSnapshotProjectsIntoRecents(
      state.recentProjects,
      snapshot,
      projectId,
      new Set(dismissedRecentKeys)
    );
    persistPreference("grapho-recent-projects", recentProjects);
    set({
      recentProjects,
      dismissedRecentKeys,
      environmentProjects: { ...state.environmentProjects, [snapshot.environment.id]: snapshot.projects },
      environmentLinksCount: { ...state.environmentLinksCount, [snapshot.environment.id]: snapshot.projectLinks.length },
    });
    get().setFilterProjectId(projectId);
    get().setActiveTab("systems");
  },
  removeRecentProject: (environmentId, projectId) => {
    const key = `${environmentId}:${projectId}`;
    const dismissedRecentKeys = [...new Set([...get().dismissedRecentKeys, key])];
    persistPreference("grapho-dismissed-recents", dismissedRecentKeys);
    const recentProjects = get().recentProjects.filter(
      (p) => p.environmentId !== environmentId || p.projectId !== projectId
    );
    persistPreference("grapho-recent-projects", recentProjects);
    set({ recentProjects, dismissedRecentKeys });
  },
  openFolderQuickly: async () => {
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;
      const targetKey = normalizePathKey(folder);

      // Reuse existing indexed project if already registered in any environment
      const state = get();
      for (const [envIdStr, projs] of Object.entries(state.environmentProjects)) {
        const match = projs.find((p) => normalizePathKey(p.rootPath) === targetKey);
        if (match) {
          await get().openRecentProject(Number(envIdStr), match.id);
          return;
        }
      }
      const recentMatch = state.recentProjects.find(
        (p) => normalizePathKey(p.rootPath) === targetKey
      );
      if (recentMatch) {
        await get().openRecentProject(recentMatch.environmentId, recentMatch.projectId);
        return;
      }

      set({ isLoading: true, isIndexing: true, errorMessage: null });
      const parts = folder.replace(/[\\/]+$/, "").split(/[\\/]/);
      const baseName = parts[parts.length - 1] || "Projeto Local";
      const taken = new Set(get().environments.map((e) => e.name.toLowerCase()));
      let candidateName = baseName;
      let suffix = 2;
      while (taken.has(candidateName.toLowerCase())) {
        candidateName = `${baseName} (${suffix})`;
        suffix += 1;
      }
      const paletteCycle = ["sky", "jade", "violet", "amber", "teal", "orange"];
      const chosenColor = paletteCycle[get().environments.length % paletteCycle.length];
      const created = await apiCreateEnvironment(candidateName, folder, chosenColor, "cube");
      const excluded = get()
        .excludedDirectories.split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const snapshot = await apiAddProjectToEnvironment(created.id, folder, excluded);
      const environments = await apiListEnvironments();
      const recentEnvironments = { ...get().recentEnvironments, [created.id]: Date.now() };
      persistPreference("grapho-recent-environments", recentEnvironments);
      const newest = snapshot.projects[0];
      const recentProjects = syncSnapshotProjectsIntoRecents(
        get().recentProjects,
        snapshot,
        newest?.id,
        new Set(get().dismissedRecentKeys)
      );
      persistPreference("grapho-recent-projects", recentProjects);
      const initial = pickInitialSymbolAndMethod(snapshot);

      // The launcher remains usable while indexing; do not take the user away
      // from an environment opened in the meantime.
      if (get().activeSnapshot) {
        set({ environments, recentEnvironments, recentProjects,
          environmentProjects: { ...get().environmentProjects, [created.id]: snapshot.projects },
          environmentLinksCount: { ...get().environmentLinksCount, [created.id]: snapshot.projectLinks.length },
          isLoading: false, isIndexing: false });
        return;
      }

      set({
        environments,
        recentEnvironments,
        recentProjects,
        environmentProjects: { ...get().environmentProjects, [created.id]: snapshot.projects },
        environmentLinksCount: { ...get().environmentLinksCount, [created.id]: snapshot.projectLinks.length },
        activeSnapshot: snapshot,
        activeTab: snapshot.partial ? "projects" : "systems",
        sourceTarget: null,
        contractTestMethodId: null,
        selectedSymbolId: initial.symbolId,
        selectedMethodName: initial.methodName,
        flowRootSymbolId: initial.symbolId,
        flowRootMethodName: initial.methodName,
        filterProjectId: null,
        history: [
          {
            tab: snapshot.partial ? "projects" : "systems",
            symbolId: initial.symbolId,
            methodName: initial.methodName,
            filterProjectId: null,
          },
        ],
        historyIndex: 0,
        isLoading: false,
        isIndexing: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        isIndexing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
  addFolderToEnvironment: async (envId) => {
    try {
      const folder = await pickProjectFolder();
      if (!folder) return;
      set({ isLoading: true, isIndexing: true, errorMessage: null });
      const excluded = get()
        .excludedDirectories.split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const snapshot = await apiAddProjectToEnvironment(envId, folder, excluded);
      const environments = await apiListEnvironments();
      const recentEnvironments = { ...get().recentEnvironments, [envId]: Date.now() };
      persistPreference("grapho-recent-environments", recentEnvironments);
      const newest = [...snapshot.projects].sort((a, b) => b.lastIndexedMs - a.lastIndexedMs)[0];
      const recentProjects = syncSnapshotProjectsIntoRecents(
        get().recentProjects,
        snapshot,
        newest?.id,
        new Set(get().dismissedRecentKeys)
      );
      persistPreference("grapho-recent-projects", recentProjects);
      const initial = pickInitialSymbolAndMethod(snapshot);
      if (get().activeSnapshot) {
        set({ environments, recentEnvironments, recentProjects,
          environmentProjects: { ...get().environmentProjects, [envId]: snapshot.projects },
          environmentLinksCount: { ...get().environmentLinksCount, [envId]: snapshot.projectLinks.length },
          isLoading: false, isIndexing: false });
        return;
      }
      set({
        environments,
        recentEnvironments,
        recentProjects,
        environmentProjects: { ...get().environmentProjects, [envId]: snapshot.projects },
        environmentLinksCount: { ...get().environmentLinksCount, [envId]: snapshot.projectLinks.length },
        activeSnapshot: snapshot,
        activeTab: snapshot.partial ? "projects" : "systems",
        sourceTarget: null,
        contractTestMethodId: null,
        selectedSymbolId: initial.symbolId,
        selectedMethodName: initial.methodName,
        flowRootSymbolId: initial.symbolId,
        flowRootMethodName: initial.methodName,
        filterProjectId: newest?.id ?? null,
        history: [
          {
            tab: snapshot.partial ? "projects" : "systems",
            symbolId: initial.symbolId,
            methodName: initial.methodName,
            filterProjectId: newest?.id ?? null,
          },
        ],
        historyIndex: 0,
        isLoading: false,
        isIndexing: false,
      });
    } catch (err) {
      set({
        isLoading: false,
        isIndexing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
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
  setExcludedDirectories: (excludedDirectories) => { persistPreference("grapho-excluded-directories", excludedDirectories); set({ excludedDirectories, freshness: [] }); },
  codeFontSize: Math.max(10, Math.min(20, readPreference("grapho-code-size", 12))),
  codeWrap: readPreference("grapho-code-wrap", false),
  setCodeFontSize: (size) => { const codeFontSize = Math.max(10, Math.min(20, size)); persistPreference("grapho-code-size", codeFontSize); set({ codeFontSize }); },
  setCodeWrap: (codeWrap) => { persistPreference("grapho-code-wrap", codeWrap); set({ codeWrap }); },
  recentEnvironments: readPreference("grapho-recent-environments", {}),
  environments: [],
  activeSnapshot: null,
  isLoading: false,
  projectionError: null,
  projectionLoading: false,
  isIndexing: false,
  errorMessage: null,

  theme: resolveTheme(readStoredTheme()),
  themePreference: readStoredTheme(),
  setThemePreference: (preference) => {
    const theme = resolveTheme(preference);
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("grapho-theme", preference); } catch { /* storage unavailable */ }
    set({ themePreference: preference, theme });
  },
  refreshSystemTheme: () => {
    if (get().themePreference !== "system") return;
    const theme = resolveTheme("system");
    document.documentElement.dataset.theme = theme;
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    get().setThemePreference(next);
  },

  activeTab: "systems",
  railSection: "projects",
  leftPanelOpen: true,
  sourceTarget: null,
  contractTestMethodId: null,

  commandPaletteOpen: false,
  commandPaletteEndpoints: false,
  setCommandPaletteOpen: (commandPaletteOpen, commandPaletteEndpoints = false) => set({ commandPaletteOpen, commandPaletteEndpoints }),
  settingsOpen: false,
  settingsInitialSection: "appearance",
  setSettingsOpen: (settingsOpen) => set({ settingsOpen, ...(settingsOpen ? { settingsInitialSection: "appearance" as const } : {}) }),
  openEditorSettings: () => set({ settingsOpen: true, settingsInitialSection: "editors" }),
  showSupportLayer: readPreference("grapho-support-layer", false),
  setShowSupportLayer: (showSupportLayer) => { persistPreference("grapho-support-layer", showSupportLayer); set({ showSupportLayer }); },

  flowRootSymbolId: null,
  flowRootMethodName: null,
  lastEntry: null,
  openSource: (symbolId, methodName = null, line) => {
    set({ sourceTarget: { symbolId, methodName, line } });
    if (get().activeSnapshot?.partial) void get().loadProjection();
  },
  closeSource: () => set({ sourceTarget: null }),
  openContractTests: (symbolId, methodId) => {
    get().focusSymbolInTab(symbolId, "entrypoints", methodId);
    set({ contractTestMethodId: methodId });
  },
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
    updatedHistory[historyIndex] = { tab: state.activeTab, symbolId: state.selectedSymbolId, methodName: state.selectedMethodName, filterProjectId: state.filterProjectId, flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName, sourceTarget: state.sourceTarget };
    set({
      history: updatedHistory,
      historyIndex: historyIndex - 1,
      activeTab: target.tab,
      selectedSymbolId: target.symbolId,
      selectedMethodName: target.methodName,
      filterProjectId: target.filterProjectId,
      flowRootSymbolId: target.flowRootSymbolId ?? target.symbolId,
      flowRootMethodName: target.flowRootMethodName ?? target.methodName,
      sourceTarget: target.sourceTarget ?? null,
      contractTestMethodId: null,
    });
  },
  goForward: () => {
    const state = get();
    const { history, historyIndex } = state;
    if (historyIndex >= history.length - 1) return;
    const target = history[historyIndex + 1];
    const updatedHistory = [...history];
    updatedHistory[historyIndex] = { tab: state.activeTab, symbolId: state.selectedSymbolId, methodName: state.selectedMethodName, filterProjectId: state.filterProjectId, flowRootSymbolId: state.flowRootSymbolId, flowRootMethodName: state.flowRootMethodName, sourceTarget: state.sourceTarget };
    set({
      history: updatedHistory,
      historyIndex: historyIndex + 1,
      activeTab: target.tab,
      selectedSymbolId: target.symbolId,
      selectedMethodName: target.methodName,
      filterProjectId: target.filterProjectId,
      flowRootSymbolId: target.flowRootSymbolId ?? target.symbolId,
      flowRootMethodName: target.flowRootMethodName ?? target.methodName,
      sourceTarget: target.sourceTarget ?? null,
      contractTestMethodId: null,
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

      // The launcher needs project metadata, not every symbol, edge and diagnostic.
      const withProjects = environments.filter((e) => e.projectsCount > 0).slice(0, 16);
      if (withProjects.length > 0) {
        const summaries = await Promise.all(
          withProjects.map(async (environment) => {
            try { return { environment, projects: await apiListEnvironmentProjects(environment.id) }; }
            catch { return null; }
          })
        );
        const nextEnvProjects = { ...get().environmentProjects };
        let mergedRecents = get().recentProjects;
        const dismissed = new Set(get().dismissedRecentKeys);
        const validEnvIds = new Set(environments.map((e) => e.id));
        mergedRecents = mergedRecents.filter((r) => validEnvIds.has(r.environmentId));

        for (const snap of summaries) {
          if (!snap) continue;
          nextEnvProjects[snap.environment.id] = snap.projects;
          mergedRecents = syncSnapshotProjectsIntoRecents(
            mergedRecents,
            snap,
            undefined,
            dismissed
          );
        }
        persistPreference("grapho-recent-projects", mergedRecents);
        set({
          environmentProjects: nextEnvProjects,
          recentProjects: mergedRecents,
        });
      }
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
      const recentEnvironments = { ...get().recentEnvironments, [created.id]: Date.now() };
      persistPreference("grapho-recent-environments", recentEnvironments);
      set({
        environments,
        recentEnvironments,
        activeSnapshot: snapshot,
        activeTab: "projects",
        sourceTarget: null,
        contractTestMethodId: null,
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
    const generation = ++environmentOpenGeneration;
    try {
      set({ isLoading: true, errorMessage: null, projectionError: null, projectionLoading: false, freshness: [], freshnessError: null });
      const overview = await apiLoadEnvironmentOverview(envId);
      if (generation !== environmentOpenGeneration) return;
      const snapshot: EnvironmentSnapshot = { ...overview, partial: true, symbols: [], edges: [], projectLinks: [], boundaries: [] };
      const recentEnvironments = { ...get().recentEnvironments, [envId]: Date.now() };
      persistPreference("grapho-recent-environments", recentEnvironments);
      const recentProjects = syncSnapshotProjectsIntoRecents(get().recentProjects, snapshot);
      persistPreference("grapho-recent-projects", recentProjects);
      set({ recentEnvironments, recentProjects });
      const initial = pickInitialSymbolAndMethod(snapshot);
      set({
        activeSnapshot: snapshot,
        activeTab: "projects",
        sourceTarget: null,
        contractTestMethodId: null,
        selectedSymbolId: initial.symbolId,
        selectedMethodName: initial.methodName,
        flowRootSymbolId: initial.symbolId,
        flowRootMethodName: initial.methodName,
        filterProjectId: null,
        searchQuery: "",
        history: [
          {
            tab: "projects",
            symbolId: initial.symbolId,
            methodName: initial.methodName,
            filterProjectId: null,
          },
        ],
        historyIndex: 0,
        isLoading: false,
      });
    } catch (err) {
      if (generation !== environmentOpenGeneration) return;
      set({
        isLoading: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  loadProjection: async () => {
    const snapshot = get().activeSnapshot;
    if (!snapshot?.partial || get().projectionLoading) return;
    const generation = environmentOpenGeneration;
    set({ projectionLoading: true, projectionError: null });
    try {
      const full = await apiLoadEnvironmentSnapshot(snapshot.environment.id);
      if (generation !== environmentOpenGeneration || get().activeSnapshot !== snapshot) return;
      const state = get();
      const scoped = state.filterProjectId === null ? full : { ...full, symbols: full.symbols.filter(s => s.projectId === state.filterProjectId) };
      const initial = pickInitialSymbolAndMethod(scoped);
      const selected = full.symbols.find(symbol => symbol.id === state.selectedSymbolId);
      const selectedSymbolId = selected?.id ?? initial.symbolId;
      const selectedMethodName = selected ? state.selectedMethodName : initial.methodName;
      const flowRoot = full.symbols.find(symbol => symbol.id === state.flowRootSymbolId);
      set({ activeSnapshot: full, selectedSymbolId, selectedMethodName,
        flowRootSymbolId: flowRoot?.id ?? selectedSymbolId,
        flowRootMethodName: flowRoot ? state.flowRootMethodName : selectedMethodName });
    } catch (error) {
      if (generation === environmentOpenGeneration && get().activeSnapshot === snapshot) {
        set({ projectionError: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      if (generation === environmentOpenGeneration) set({ projectionLoading: false });
    }
  },

  closeEnvironmentToLauncher: async () => {
    environmentOpenGeneration++;
    const environments = await apiListEnvironments().catch(() => get().environments);
    set({
      environments,
      activeSnapshot: null,
      sourceTarget: null,
      contractTestMethodId: null,
      isLoading: false,
      projectionError: null,
      projectionLoading: false,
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

      set({ isIndexing: true, errorMessage: null, freshness: [] });
      const snapshot = await apiAddProjectToEnvironment(
        current.environment.id,
        folder,
        get().excludedDirectories.split(/[\n,]/).map(s => s.trim()).filter(Boolean)
      );
      const initial = pickInitialSymbolAndMethod(snapshot);
      const environments = await apiListEnvironments();
      const newestProject = [...snapshot.projects].sort((a, b) => b.lastIndexedMs - a.lastIndexedMs)[0];
      const recentProjects = syncSnapshotProjectsIntoRecents(
        get().recentProjects,
        snapshot,
        newestProject?.id
      );
      persistPreference("grapho-recent-projects", recentProjects);

      if (get().activeSnapshot?.environment.id !== current.environment.id) {
        set({ environments, recentProjects, isIndexing: false });
        return;
      }

      set({
        environments,
        recentProjects,
        activeSnapshot: snapshot,
        selectedSymbolId: get().selectedSymbolId ?? initial.symbolId,
        selectedMethodName: get().selectedMethodName ?? initial.methodName,
        activeTab: get().activeTab,
        projectionError: null,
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
    const environmentId = get().activeSnapshot?.environment.id;
    try {
      set({ isIndexing: true, errorMessage: null, freshness: [] });
      const snapshot = await apiRescanProject(projectId, get().excludedDirectories.split(/[\n,]/).map(s => s.trim()).filter(Boolean));
      const environments = await apiListEnvironments();
      if (get().activeSnapshot?.environment.id !== environmentId) {
        set({ environments, isIndexing: false });
        return;
      }
      set({
        environments,
        activeSnapshot: snapshot,
        projectionError: null,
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
    const environmentId = get().activeSnapshot?.environment.id;
    try {
      set({ isIndexing: true, errorMessage: null });
      const snapshot = await apiRemoveProject(projectId);
      const recentProjects = get().recentProjects.filter(p => p.projectId !== projectId);
      persistPreference("grapho-recent-projects", recentProjects);
      set({ recentProjects });
      const environments = await apiListEnvironments();
      if (get().activeSnapshot?.environment.id !== environmentId) {
        set({ environments, isIndexing: false });
        return;
      }
      if (snapshot) {
        const initial = pickInitialSymbolAndMethod(snapshot);
        const selected = snapshot.symbols.find(symbol => symbol.id === get().selectedSymbolId);
        set({
          environments,
          activeSnapshot: snapshot,
          selectedSymbolId: selected?.id ?? initial.symbolId,
          selectedMethodName: selected ? get().selectedMethodName : initial.methodName,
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
    const rememberedEntry = activeTab === "entrypoints" && s.lastEntry?.environmentId === s.activeSnapshot?.environment.id
      ? s.activeSnapshot?.symbols.find(symbol => symbol.id === s.lastEntry?.symbolId && (s.filterProjectId === null || symbol.projectId === s.filterProjectId))
      : null;
    const entryMethod = rememberedEntry ? findMethodByReference(rememberedEntry, s.lastEntry?.methodName) : null;
    const selectedSymbolId = rememberedEntry && entryMethod ? rememberedEntry.id : s.selectedSymbolId;
    const selectedMethodName = rememberedEntry && entryMethod && (entryMethod.httpMethod || entryMethod.soapOperation) ? entryMethod.id : s.selectedMethodName;
    const existingRoot = s.activeSnapshot?.symbols.some(symbol => symbol.id === s.flowRootSymbolId);
    const flowRootSymbolId = activeTab === "flow" && !existingRoot ? s.selectedSymbolId : s.flowRootSymbolId;
    const flowRootMethodName = activeTab === "flow" && !existingRoot ? s.selectedMethodName : s.flowRootMethodName;
    const entry: NavEntry = { tab: activeTab, symbolId: activeTab === "flow" ? flowRootSymbolId : selectedSymbolId, methodName: activeTab === "flow" ? flowRootMethodName : selectedMethodName, filterProjectId: s.filterProjectId, flowRootSymbolId, flowRootMethodName };
    const nextHist = appendHistory(s, entry);
    set({ activeTab, selectedSymbolId: entry.symbolId, selectedMethodName: entry.methodName, flowRootSymbolId, flowRootMethodName, sourceTarget: null, contractTestMethodId: null, history: nextHist, historyIndex: nextHist.length - 1 });
  },

  toggleRailSection: (section) => {
    const { railSection, leftPanelOpen } = get();
    if (railSection === section && leftPanelOpen) {
      set({ leftPanelOpen: false });
    } else {
      set({ railSection: section, leftPanelOpen: true });
    }
  },

  setLeftPanelOpen: (leftPanelOpen) => set({ leftPanelOpen }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFilterProjectId: (filterProjectId) => set({ filterProjectId }),

  selectSymbol: (symbolId, methodName) => {
    const s = get();
    const snap = s.activeSnapshot;
    const sym = snap?.symbols.find((item) => item.id === symbolId) ?? null;
    const resolvedMethod =
      methodName !== undefined
        ? methodName
        : sym?.methods.find((m) => m.httpMethod || m.soapOperation)?.id ??
          sym?.methods[0]?.id ??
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
    const nextHist = appendHistory(s, { ...entry, sourceTarget: s.sourceTarget });
    set({
      flowRootSymbolId: entry.flowRootSymbolId,
      flowRootMethodName: entry.flowRootMethodName,
      selectedSymbolId: symbolId,
      selectedMethodName: resolvedMethod,
      history: nextHist,
      historyIndex: nextHist.length - 1,
    });
  },

  focusSymbolInTab: (symbolId, tab, methodName, openSource = false) => {
    const s = get();
    const snap = s.activeSnapshot;
    const sym = snap?.symbols.find((item) => item.id === symbolId) ?? null;
    const filterProjectId = s.filterProjectId !== null && sym ? sym.projectId : s.filterProjectId;
    const resolvedMethod =
      methodName !== undefined
        ? methodName
        : sym?.methods.find((m) => m.httpMethod || m.soapOperation)?.id ??
          sym?.methods[0]?.id ??
          null;
    const entry: NavEntry = {
      tab,
      symbolId,
      methodName: resolvedMethod,
      filterProjectId,
      flowRootSymbolId: s.flowRootSymbolId,
      flowRootMethodName: s.flowRootMethodName,
    };
    if (tab === "flow") { entry.flowRootSymbolId = symbolId; entry.flowRootMethodName = resolvedMethod; }
    const sourceTarget = openSource ? { symbolId, methodName: resolvedMethod } : tab === s.activeTab ? s.sourceTarget : null;
    const nextHist = appendHistory(s, { ...entry, sourceTarget });
    set({
      flowRootSymbolId: entry.flowRootSymbolId,
      flowRootMethodName: entry.flowRootMethodName,
      activeTab: tab,
      lastEntry: tab === "entrypoints" && snap && resolvedMethod && sym && (() => { const method = findMethodByReference(sym, resolvedMethod); return !!(method?.httpMethod || method?.soapOperation); })() ? { environmentId: snap.environment.id, symbolId, methodName: resolvedMethod } : s.lastEntry,
      selectedSymbolId: symbolId,
      selectedMethodName: resolvedMethod,
      filterProjectId,
      sourceTarget,
      contractTestMethodId: null,
      history: nextHist,
      historyIndex: nextHist.length - 1,
    });
  },

  clearError: () => set({ errorMessage: null }),
}));
