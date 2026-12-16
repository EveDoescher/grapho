import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { EnvironmentRecord, EnvironmentSnapshot, ProjectFreshness, StorageStats } from "../types/grapho";

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DESKTOP_ONLY =
  "Esta funcao exige a janela Desktop do Grapho (grapho.exe). Nao abra pelo navegador em localhost.";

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

export async function apiAddProjectToEnvironment(
  envId: number,
  folderPath: string,
  excludedDirectories: string[] = []
): Promise<EnvironmentSnapshot> {
  return invoke<EnvironmentSnapshot>("add_project_to_environment", {
    envId,
    folderPath,
    excludedDirectories,
  });
}

export async function apiRescanProject(
  projectId: number,
  excludedDirectories: string[] = []
): Promise<EnvironmentSnapshot> {
  return invoke<EnvironmentSnapshot>("rescan_project", { projectId, excludedDirectories });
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
