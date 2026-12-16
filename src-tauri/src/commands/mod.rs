use crate::linker::{
    build_environment_edges, compute_project_links, extract_external_boundaries,
};
use crate::models::{EnvironmentRecord, EnvironmentSnapshot, ProjectRecord, StorageStats};
use crate::parser::parse_java_files;
use crate::scanner::scan_project_directory_with_exclusions;
use crate::storage;
use crate::AppState;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
pub fn list_environments(state: State<'_, AppState>) -> Result<Vec<EnvironmentRecord>, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    storage::list_environments(&db_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_environment(
    name: String,
    description: String,
    color: Option<String>,
    icon: Option<String>,
    state: State<'_, AppState>,
) -> Result<EnvironmentRecord, String> {
    if name.trim().is_empty() {
        return Err("Informe um nome para o ambiente.".to_string());
    }
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let resolved_color = color.unwrap_or_else(|| "violet".to_string());
    let resolved_icon = icon.unwrap_or_else(|| "layers".to_string());

    storage::create_environment(
        &db_path,
        &name,
        &description,
        &resolved_color,
        &resolved_icon,
        now_epoch_ms(),
    )
    .map_err(|e| format!("Nao foi possivel criar o ambiente: {e}"))
}

#[tauri::command]
pub fn delete_environment(env_id: i64, state: State<'_, AppState>) -> Result<(), String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    storage::delete_environment(&db_path, env_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_environment_snapshot(
    env_id: i64,
    state: State<'_, AppState>,
) -> Result<EnvironmentSnapshot, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    build_snapshot(&db_path, env_id)
}

#[tauri::command]
pub fn add_project_to_environment(
    env_id: i64,
    folder_path: String,
    excluded_directories: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EnvironmentSnapshot, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    index_project_in_env(&db_path, env_id, PathBuf::from(folder_path), excluded_directories.as_deref().unwrap_or(&[]))?;
    relink_environment(&db_path, env_id)?;
    build_snapshot(&db_path, env_id)
}

#[tauri::command]
pub fn rescan_project(
    project_id: i64,
    excluded_directories: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EnvironmentSnapshot, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let envs = storage::list_environments(&db_path).map_err(|e| e.to_string())?;
    for env in envs {
        let projs = storage::list_projects_for_env(&db_path, env.id).map_err(|e| e.to_string())?;
        if let Some(target) = projs.into_iter().find(|p| p.id == project_id) {
            index_project_in_env(&db_path, env.id, PathBuf::from(target.root_path), excluded_directories.as_deref().unwrap_or(&[]))?;
            relink_environment(&db_path, env.id)?;
            return build_snapshot(&db_path, env.id);
        }
    }

    Err("Projeto nao encontrado.".to_string())
}

#[tauri::command]
pub fn remove_project(
    project_id: i64,
    state: State<'_, AppState>,
) -> Result<Option<EnvironmentSnapshot>, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let env_id_opt = storage::delete_project(&db_path, project_id).map_err(|e| e.to_string())?;
    if let Some(env_id) = env_id_opt {
        relink_environment(&db_path, env_id)?;
        return Ok(Some(build_snapshot(&db_path, env_id)?));
    }
    Ok(None)
}

#[tauri::command]
pub fn read_symbol_source(
    file_path: String,
    start_line: usize,
    end_line: usize,
) -> Result<String, String> {
    let content = std::fs::read_to_string(&file_path)
        .map_err(|e| format!("Nao foi possivel ler o arquivo {file_path}: {e}"))?;

    let lines: Vec<&str> = content.lines().collect();
    if lines.is_empty() {
        return Ok(String::new());
    }

    let from = start_line.saturating_sub(1).min(lines.len().saturating_sub(1));
    let to = end_line.min(lines.len()).max(from + 1);

    let snippet = lines[from..to]
        .iter()
        .enumerate()
        .map(|(idx, line)| format!("{:>4} | {}", from + idx + 1, line))
        .collect::<Vec<_>>()
        .join("\n");

    Ok(snippet)
}

#[tauri::command]
pub fn get_storage_stats(state: State<'_, AppState>) -> Result<StorageStats, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    storage::get_storage_stats(&db_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn vacuum_database(state: State<'_, AppState>) -> Result<StorageStats, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    storage::vacuum_database(&db_path).map_err(|e| e.to_string())
}

fn index_project_in_env(
    db_path: &Path,
    env_id: i64,
    root: PathBuf,
    excluded_directories: &[String],
) -> Result<ProjectRecord, String> {
    let started = Instant::now();
    if excluded_directories.iter().any(|name| name.trim().is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\\')) {
        return Err("Informe apenas nomes de pastas nas exclusões, sem caminhos.".to_string());
    }
    let scanned = scan_project_directory_with_exclusions(&root, excluded_directories)?;
    let symbols = parse_java_files(&scanned.project_name, &scanned.java_files);

    let methods_count: usize = symbols.iter().map(|s| s.methods.len()).sum();
    let entrypoints_count: usize = symbols
        .iter()
        .map(|s| {
            let method_eps = s
                .methods
                .iter()
                .filter(|m| m.http_method.is_some() || m.soap_operation.is_some())
                .count();
            if method_eps > 0 {
                method_eps
            } else if s.stereotype == "REST" || s.stereotype == "SOAP" {
                1
            } else {
                0
            }
        })
        .sum();

    let record = ProjectRecord {
        id: 0,
        environment_id: env_id,
        name: scanned.project_name,
        root_path: root.to_string_lossy().to_string(),
        primary_language: scanned.primary_language,
        language_version: scanned.language_version,
        build_system: scanned.build_system,
        technologies: scanned.technologies,
        group_id: scanned.group_id,
        artifact_id: scanned.artifact_id,
        dependencies: scanned.dependencies,
        java_files_count: scanned.java_files.len(),
        xml_files_count: scanned.xml_files_count,
        wsdl_files_count: scanned.wsdl_files_count,
        classes_count: symbols.len(),
        methods_count,
        entrypoints_count,
        last_indexed_ms: now_epoch_ms(),
        scan_duration_ms: started.elapsed().as_millis() as u64,
    };

    storage::upsert_project_and_symbols(db_path, &record, &symbols).map_err(|e| e.to_string())
}

fn relink_environment(db_path: &Path, env_id: i64) -> Result<(), String> {
    let all_symbols = storage::query_symbols_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let edges = build_environment_edges(&all_symbols);
    storage::replace_environment_edges(db_path, env_id, &edges).map_err(|e| e.to_string())
}

fn build_snapshot(db_path: &Path, env_id: i64) -> Result<EnvironmentSnapshot, String> {
    let environment = storage::get_environment(db_path, env_id).map_err(|e| e.to_string())?;
    let projects = storage::list_projects_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let symbols = storage::query_symbols_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let edges = storage::query_edges_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let project_links = compute_project_links(&projects, &symbols, &edges);
    let boundaries = extract_external_boundaries(&symbols);

    Ok(EnvironmentSnapshot {
        environment,
        projects,
        symbols,
        edges,
        project_links,
        boundaries,
    })
}
