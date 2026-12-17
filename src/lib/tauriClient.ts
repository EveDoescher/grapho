import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { AnalysisDiagnostic, EdgeRecord, EnvironmentRecord, EnvironmentSnapshot, MethodSummary, ProjectFreshness, ProjectLink, ProjectRecord, RelationOccurrence, StorageStats } from "../types/grapho";
import type { StructuralSearchItem } from "./structuralSearch";

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DESKTOP_ONLY =
  "Esta funcao exige a janela Desktop do Grapho (grapho.exe). Nao abra pelo navegador em localhost.";

export interface TextSearchResult {
  matches: { projectId: number; projectName: string; filePath: string; relativePath: string; line: number; excerpt: string }[];
  filesSearched: number;
  skippedFiles: number;
  truncated: boolean;
  cancelled: boolean;
  skippedDetails: { projectName: string; path: string; reason: string }[];
}

export interface CallableDetailsPage {
  symbolName: string;
  packageName: string;
  projectName: string;
  filePath: string;
  method: Pick<MethodSummary, "id" | "name" | "signature" | "returnType" | "parameters" | "startLine">;
  occurrences: RelationOccurrence[];
  candidates: { id: string; name: string; qualifiedName: string; projectName: string; filePath: string; startLine: number }[];
  candidatesTruncated: boolean;
  hasMore: boolean;
}

export interface RelationSearchHit {
  id: string; relationKind: string; expression: string; targetName: string;
  sourceSymbolId: string; sourceCallableId: string | null; sourceName: string;
  projectName: string; filePath: string; line: number; resolutionState: string; candidateCount: number;
}

export async function apiSearchEnvironmentRelations(envId: number, expectedRevision: number, projectId: number | null, query: string, offset: number, limit = 40): Promise<{ items: RelationSearchHit[]; hasMore: boolean; cancelled: boolean }> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke("search_environment_relations", { envId, expectedRevision, projectId, query, offset, limit });
}

export async function apiGetCallableDetails(envId: number, expectedRevision: number, symbolId: string, callableId: string, offset: number, limit = 50): Promise<CallableDetailsPage> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke("get_callable_details", { envId, expectedRevision, symbolId, callableId, offset, limit });
}

export async function apiSearchEnvironmentStructure(envId: number, expectedRevision: number, query: string, offset: number, limit: number, category: "Entrada" | null = null, projectId: number | null = null): Promise<{ items: StructuralSearchItem[]; hasMore: boolean; cancelled: boolean; matchedCount: number }> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke("search_environment_structure", { envId, expectedRevision, query, offset, limit, category, projectId });
}

export interface FileInventoryEntry {
  filePath: string;
  relativePath: string;
  language: string;
  status: string;
  encoding: string;
  reason: string | null;
  linesCount: number;
}

export interface InventoryPage {
  entries: FileInventoryEntry[];
  hasMore: boolean;
  diagnostics: AnalysisDiagnostic[];
  diagnosticsTruncated: boolean;
}

export async function apiGetFileDiagnostics(envId: number, projectId: number, expectedRevision: number, filePath: string, offset: number, limit = 50): Promise<{ diagnostics: AnalysisDiagnostic[]; hasMore: boolean }> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke("get_file_diagnostics", { envId, projectId, expectedRevision, filePath, offset, limit });
}

export async function apiGetProjectInventory(envId: number, projectId: number, expectedRevision: number, status: string | null, offset: number, limit = 50): Promise<InventoryPage> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<InventoryPage>("get_project_inventory", { envId, projectId, expectedRevision, status, offset, limit });
}

export async function apiSearchProjectText(envId: number, query: string, excludedDirectories: string[]): Promise<TextSearchResult> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<TextSearchResult>("search_project_text", { envId, query, excludedDirectories });
}

export async function apiCancelProjectTextSearch(): Promise<void> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<void>("cancel_project_text_search");
}

export async function apiCancelProjectIndexing(): Promise<boolean> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<boolean>("cancel_project_indexing");
}

export interface IndexProgress {
  stage: string;
  completed: number | null;
  total: number | null;
}

export async function apiGetIndexProgress(): Promise<IndexProgress | null> {
  if (!isTauriRuntime()) return null;
  return invoke<IndexProgress | null>("get_index_progress");
}

export async function pickProjectFolder(): Promise<string | null> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Selecionar diretorio raiz do projeto",
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickEditorExecutable(): Promise<string | null> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  const selected = await open({ directory: false, multiple: false, title: "Selecionar executável do editor", filters: [{ name: "Aplicativos", extensions: ["exe"] }] });
  return typeof selected === "string" ? selected : null;
}

export async function apiCheckEditor(executable: string): Promise<void> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<void>("check_editor_executable", { executable });
}

export async function apiOpenInEditor(executable: string, editorKind: string, filePath: string, line: number, environmentId: number): Promise<void> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<void>("open_in_editor", { executable, editorKind, filePath, line, environmentId });
}

export async function apiCheckEnvironmentFreshness(envId: number, excludedDirectories: string[]): Promise<ProjectFreshness[]> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<ProjectFreshness[]>("check_environment_freshness", { envId, excludedDirectories });
}

export async function apiListEnvironments(): Promise<EnvironmentRecord[]> {
  if (!isTauriRuntime()) return [];
  return invoke<EnvironmentRecord[]>("list_environments");
}

export async function apiListEnvironmentProjects(envId: number): Promise<ProjectRecord[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ProjectRecord[]>("list_environment_projects", { envId });
}

export async function apiGetSymbolDetails(envId: number, symbolId: string, expectedRevision: number): Promise<{ occurrences: RelationOccurrence[]; edges: EdgeRecord[] }> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke("get_symbol_details", { envId, symbolId, expectedRevision });
}

export async function apiCreateEnvironment(
  name: string,
  description: string,
  color: string,
  icon: string
): Promise<EnvironmentRecord> {
  if (!isTauriRuntime()) throw new Error(DESKTOP_ONLY);
  return invoke<EnvironmentRecord>("create_environment", {
    name,
    description,
    color,
    icon,
  });
}

export async function apiDeleteEnvironment(envId: number): Promise<void> {
  return invoke<void>("delete_environment", { envId });
}

export async function apiLoadEnvironmentSnapshot(
  envId: number
): Promise<EnvironmentSnapshot> {
  return invoke<EnvironmentSnapshot>("load_environment_snapshot", { envId });
}

export interface EnvironmentOverview { environment: EnvironmentRecord; projects: ProjectRecord[]; indexRevision: number }

export async function apiLoadEnvironmentOverview(envId: number): Promise<EnvironmentOverview> {
  return invoke("load_environment_overview", { envId });
}

export interface ArchitectureOverview {
  declaredLinks: ProjectLink[];
  staticConnections: { fromProjectId: number; toProjectId: number; kind: string; count: number }[];
  truncated: boolean;
}

export async function apiGetArchitectureOverview(envId: number, expectedRevision: number, projectId: number | null): Promise<ArchitectureOverview> {
  return invoke("get_architecture_overview", { envId, expectedRevision, projectId });
}

function overviewSnapshot(overview: EnvironmentOverview): EnvironmentSnapshot {
  return { ...overview, partial: true, symbols: [], edges: [], projectLinks: [], boundaries: [] };
}

export async function apiAddProjectToEnvironment(
  envId: number,
  folderPath: string,
  excludedDirectories: string[] = []
): Promise<EnvironmentSnapshot> {
  const overview = await invoke<EnvironmentOverview>("add_project_to_environment", {
    envId,
    folderPath,
    excludedDirectories,
  });
  return overviewSnapshot(overview);
}

export async function apiRescanProject(
  projectId: number,
  excludedDirectories: string[] = []
): Promise<EnvironmentSnapshot> {
  return overviewSnapshot(await invoke<EnvironmentOverview>("rescan_project", { projectId, excludedDirectories }));
}

export async function apiRemoveProject(
  projectId: number
): Promise<EnvironmentSnapshot | null> {
  return invoke<EnvironmentSnapshot | null>("remove_project", { projectId });
}

export async function apiReadSymbolSource(
  filePath: string,
  startLine: number,
  endLine: number
): Promise<string> {
  if (!isTauriRuntime()) return "// Disponivel apenas na janela Desktop.";
  return invoke<string>("read_symbol_source", { filePath, startLine, endLine });
}

export async function apiGetStorageStats(): Promise<StorageStats> {
  if (!isTauriRuntime()) {
    return {
      dbPath: "modo-navegador",
      dbSizeBytes: 0,
      environmentsCount: 0,
      projectsCount: 0,
      symbolsCount: 0,
    };
  }
  return invoke<StorageStats>("get_storage_stats");
}

export async function apiVacuumDatabase(): Promise<StorageStats> {
  if (!isTauriRuntime()) {
    return apiGetStorageStats();
  }
  return invoke<StorageStats>("vacuum_database");
}
