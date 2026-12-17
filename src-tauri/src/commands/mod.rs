use crate::gir::{OperationalCoverage, GIR_SCHEMA_VERSION};
use crate::linker::{
    compute_project_links, extract_external_boundaries, resolve_environment_graph_cancellable,
};
use crate::models::{EnvironmentRecord, EnvironmentSnapshot, ProjectRecord, StorageStats};
use crate::parser::parse_java_files_cancellable_with_progress;
use crate::scanner::{read_source_resilient, scan_project_directory_cancellable};
use crate::storage::{self, ProjectArtifactsPayload};
use crate::AppState;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use std::sync::{Arc, Mutex, atomic::{AtomicU8, Ordering}};
use tauri::State;
use serde::Serialize;
use rusqlite::OptionalExtension;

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
pub async fn load_environment_snapshot(
    env_id: i64,
    state: State<'_, AppState>,
) -> Result<EnvironmentSnapshot, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    tauri::async_runtime::spawn_blocking(move || build_compact_snapshot(&db_path, env_id))
        .await
        .map_err(|e| format!("Falha ao carregar ambiente: {e}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentOverview {
    environment: EnvironmentRecord,
    projects: Vec<ProjectRecord>,
    index_revision: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectConnectionSummary {
    from_project_id: i64,
    to_project_id: i64,
    kind: String,
    count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchitectureOverview {
    declared_links: Vec<crate::models::ProjectLink>,
    static_connections: Vec<ProjectConnectionSummary>,
    truncated: bool,
}

pub(crate) fn architecture_at_revision(db_path: &Path, env_id: i64, expected_revision: i64, project_id: Option<i64>) -> Result<ArchitectureOverview, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let projects = storage::list_projects_for_env_on(&tx, env_id).map_err(|e| e.to_string())?;
    let declared_links = compute_project_links(&projects, &[], &[]).into_iter()
        .filter(|link| project_id.is_none_or(|id| link.from_project_id == id || link.to_project_id == id)).collect();
    let (static_connections, truncated) = {
        let mut stmt = tx.prepare("SELECT src.project_id, dst.project_id, e.edge_kind, count(*)
            FROM edges e JOIN symbols src ON src.id=e.source_id AND src.environment_id=e.environment_id
            JOIN symbols dst ON dst.id=e.target_id AND dst.environment_id=e.environment_id
            WHERE e.environment_id=?1 AND src.project_id<>dst.project_id
              AND (?2 IS NULL OR src.project_id=?2 OR dst.project_id=?2)
            GROUP BY src.project_id,dst.project_id,e.edge_kind
            ORDER BY src.project_id,dst.project_id,e.edge_kind LIMIT 501").map_err(|e| e.to_string())?;
        let rows = stmt.query_map(rusqlite::params![env_id, project_id], |row| Ok(ProjectConnectionSummary {
            from_project_id: row.get(0)?, to_project_id: row.get(1)?, kind: row.get(2)?, count: row.get::<_, i64>(3)?.max(0) as usize,
        })).map_err(|e| e.to_string())?;
        let mut links = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
        let truncated = links.len() > 500;
        links.truncate(500);
        (links, truncated)
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok(ArchitectureOverview { declared_links, static_connections, truncated })
}

#[tauri::command]
pub async fn get_architecture_overview(env_id: i64, expected_revision: i64, project_id: Option<i64>, state: State<'_, AppState>) -> Result<ArchitectureOverview, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || architecture_at_revision(&db_path, env_id, expected_revision, project_id))
        .await.map_err(|e| format!("Falha ao consultar arquitetura: {e}"))?
}

fn environment_overview(db_path: &Path, env_id: i64) -> Result<EnvironmentOverview, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let overview = EnvironmentOverview {
        environment: storage::get_environment_on(&tx, env_id).map_err(|e| e.to_string())?,
        projects: storage::list_projects_for_env_on(&tx, env_id).map_err(|e| e.to_string())?,
        index_revision: storage::index_revision_on(&tx, env_id).map_err(|e| e.to_string())?,
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok(overview)
}

#[tauri::command]
pub async fn load_environment_overview(env_id: i64, state: State<'_, AppState>) -> Result<EnvironmentOverview, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || environment_overview(&db_path, env_id))
        .await.map_err(|e| format!("Falha ao carregar ambiente: {e}"))?
}

pub(crate) fn compact_snapshot(mut snapshot: EnvironmentSnapshot) -> EnvironmentSnapshot {
    for occurrence in &mut snapshot.occurrences { occurrence.evidences.clear(); }
    for edge in &mut snapshot.edges { edge.evidences.clear(); }
    snapshot
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolDetails {
    occurrences: Vec<crate::gir::RelationOccurrence>,
    edges: Vec<crate::models::EdgeRecord>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallableDetailsPage {
    symbol_name: String,
    package_name: String,
    project_name: String,
    file_path: String,
    method: CallableHeader,
    occurrences: Vec<crate::gir::RelationOccurrence>,
    candidates: Vec<CallableCandidate>,
    candidates_truncated: bool,
    has_more: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallableHeader {
    id: String,
    name: String,
    signature: String,
    return_type: String,
    parameters: Vec<String>,
    start_line: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallableCandidate {
    id: String,
    name: String,
    qualified_name: String,
    project_name: String,
    file_path: String,
    start_line: usize,
}

fn callable_details_at_revision(db_path: &Path, env_id: i64, expected_revision: i64, symbol_id: &str, callable_id: &str, offset: usize, limit: usize) -> Result<CallableDetailsPage, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let (symbol_name, package_name, project_name, file_path, method_id, method_name, signature, return_type, parameters_json, start_line): (String, String, String, String, String, String, String, String, String, i64) = tx.query_row(
        "SELECT s.name, s.package_name, p.name, s.file_path,
                json_extract(m.value,'$.id'), json_extract(m.value,'$.name'), coalesce(json_extract(m.value,'$.signature'),''),
                coalesce(json_extract(m.value,'$.returnType'),''), coalesce(json_extract(m.value,'$.parameters'),'[]'), coalesce(json_extract(m.value,'$.startLine'),0)
         FROM symbols s JOIN projects p ON p.id=s.project_id JOIN json_each(s.methods_json) m
         WHERE s.environment_id=?1 AND s.id=?2 AND json_extract(m.value,'$.id')=?3",
        rusqlite::params![env_id, symbol_id, callable_id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?, row.get(6)?, row.get(7)?, row.get(8)?, row.get(9)?))
    ).optional().map_err(|e| e.to_string())?.ok_or_else(|| "Entrada não encontrada na revisão atual.".to_string())?;
    let parameters = serde_json::from_str(&parameters_json).map_err(|e| format!("Não foi possível ler os parâmetros: {e}"))?;
    let method = CallableHeader { id: method_id, name: method_name, signature, return_type, parameters, start_line: start_line.max(0) as usize };
    let (occurrences, has_more) = storage::query_callable_occurrences_page_on(&tx, env_id, symbol_id, callable_id, offset, limit).map_err(|e| e.to_string())?;
    let mut candidate_ids = std::collections::BTreeSet::new();
    for occurrence in &occurrences { candidate_ids.extend(occurrence.candidate_symbol_ids.iter().cloned()); }
    let candidates_truncated = candidate_ids.len() > 100;
    let mut candidates = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT s.id, s.name, s.qualified_name, p.name, s.file_path, s.start_line FROM symbols s JOIN projects p ON p.id=s.project_id WHERE s.environment_id=?1 AND s.id=?2").map_err(|e| e.to_string())?;
        for id in candidate_ids.into_iter().take(100) {
            let candidate = stmt.query_row(rusqlite::params![env_id, id], |row| Ok(CallableCandidate {
                id: row.get(0)?, name: row.get(1)?, qualified_name: row.get(2)?, project_name: row.get(3)?,
                file_path: row.get(4)?, start_line: row.get::<_, i64>(5)?.max(0) as usize,
            })).optional().map_err(|e| e.to_string())?;
            if let Some(candidate) = candidate { candidates.push(candidate); }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(CallableDetailsPage { symbol_name, package_name, project_name, file_path, method, occurrences, candidates, candidates_truncated, has_more })
}

#[tauri::command]
pub async fn get_callable_details(env_id: i64, expected_revision: i64, symbol_id: String, callable_id: String, offset: usize, limit: usize, state: State<'_, AppState>) -> Result<CallableDetailsPage, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || callable_details_at_revision(&db_path, env_id, expected_revision, &symbol_id, &callable_id, offset, limit))
        .await.map_err(|e| format!("Falha ao consultar detalhes: {e}"))?
}

fn check_snapshot_revision(conn: &rusqlite::Connection, env_id: i64, expected_revision: i64) -> Result<(), String> {
    let actual = storage::index_revision_on(conn, env_id).map_err(|e| format!("Não foi possível verificar a versão da análise: {e}"))?;
    if actual != expected_revision {
        return Err("A análise foi atualizada. Reabra o ambiente para consultar detalhes da versão atual.".into());
    }
    Ok(())
}

fn structural_search_at_revision(db_path: &Path, env_id: i64, expected_revision: i64, query: &str, offset: usize, limit: usize, category: Option<&str>, project_id: Option<i64>, cancelled: impl Fn() -> bool) -> Result<crate::structural_search::SearchPage, String> {
    if category.is_some_and(|value| value != "Entrada") { return Err("Categoria de busca inválida.".into()); }
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let page = crate::structural_search::search_filtered_page(&tx, env_id, query, offset, limit, category, project_id, cancelled).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(page)
}

#[tauri::command]
pub async fn search_environment_structure(env_id: i64, expected_revision: i64, query: String, offset: usize, limit: usize, category: Option<String>, project_id: Option<i64>, state: State<'_, AppState>) -> Result<crate::structural_search::SearchPage, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    let generation = if category.as_deref() == Some("Entrada") { state.entrypoint_search_generation.clone() } else { state.structural_search_generation.clone() };
    let current = generation.fetch_add(1, Ordering::Relaxed) + 1;
    tauri::async_runtime::spawn_blocking(move || structural_search_at_revision(&db_path, env_id, expected_revision, &query, offset, limit, category.as_deref(), project_id, || generation.load(Ordering::Relaxed) != current))
        .await.map_err(|e| format!("Falha ao pesquisar elementos: {e}"))?
}

fn relation_search_at_revision(db_path: &Path, env_id: i64, expected_revision: i64, project_id: Option<i64>, query: &str, offset: usize, limit: usize, cancelled: impl Fn() -> bool) -> Result<crate::relation_search::RelationSearchPage, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let page = crate::relation_search::search(&tx, env_id, project_id, query, offset, limit, cancelled).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(page)
}

#[tauri::command]
pub async fn search_environment_relations(env_id: i64, expected_revision: i64, project_id: Option<i64>, query: String, offset: usize, limit: usize, state: State<'_, AppState>) -> Result<crate::relation_search::RelationSearchPage, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    let generation = state.relation_search_generation.clone();
    let current = generation.fetch_add(1, Ordering::Relaxed) + 1;
    tauri::async_runtime::spawn_blocking(move || relation_search_at_revision(&db_path, env_id, expected_revision, project_id, &query, offset, limit, || generation.load(Ordering::Relaxed) != current))
        .await.map_err(|e| format!("Falha ao pesquisar relações: {e}"))?
}

fn symbol_details_at_revision(db_path: &Path, env_id: i64, symbol_id: &str, expected_revision: i64) -> Result<SymbolDetails, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let occurrences = storage::query_occurrences_for_symbol_on(&tx, env_id, symbol_id).map_err(|e| e.to_string())?;
    let edges = storage::query_edges_for_symbol_on(&tx, env_id, symbol_id).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(SymbolDetails { occurrences, edges })
}

#[tauri::command]
pub async fn get_symbol_details(env_id: i64, symbol_id: String, expected_revision: i64, state: State<'_, AppState>) -> Result<SymbolDetails, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || symbol_details_at_revision(&db_path, env_id, &symbol_id, expected_revision))
        .await.map_err(|e| format!("Falha ao carregar detalhes: {e}"))?
}

#[tauri::command]
pub async fn list_environment_projects(env_id: i64, state: State<'_, AppState>) -> Result<Vec<ProjectRecord>, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || storage::list_projects_for_env(&db_path, env_id).map_err(|e| e.to_string()))
        .await.map_err(|e| format!("Falha ao listar projetos: {e}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryPage {
    entries: Vec<crate::gir::FileInventoryEntry>,
    has_more: bool,
    diagnostics: Vec<crate::gir::AnalysisDiagnostic>,
    diagnostics_truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiagnosticsPage {
    diagnostics: Vec<crate::gir::AnalysisDiagnostic>,
    has_more: bool,
}

#[tauri::command]
pub async fn get_file_diagnostics(env_id: i64, project_id: i64, expected_revision: i64, file_path: String, offset: usize, limit: usize, state: State<'_, AppState>) -> Result<FileDiagnosticsPage, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = storage::open_connection(&db_path).map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        check_snapshot_revision(&tx, env_id, expected_revision)?;
        let (diagnostics, has_more) = storage::query_file_diagnostics_on(&tx, env_id, project_id, &file_path, offset, limit).map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(FileDiagnosticsPage { diagnostics, has_more })
    }).await.map_err(|e| format!("Falha ao consultar diagnósticos: {e}"))?
}

#[tauri::command]
pub async fn get_project_inventory(
    env_id: i64, project_id: i64, expected_revision: i64, status: Option<String>, offset: usize, limit: usize, state: State<'_, AppState>,
) -> Result<InventoryPage, String> {
    if status.as_deref().is_some_and(|s| !matches!(s, "complete" | "partial" | "failed" | "excluded" | "metadata_only")) {
        return Err("Filtro de situação inválido.".into());
    }
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    tauri::async_runtime::spawn_blocking(move || inventory_at_revision(&db_path, env_id, project_id, expected_revision, status.as_deref(), offset, limit))
        .await.map_err(|e| format!("Falha ao consultar inventário: {e}"))?
}

pub(crate) fn inventory_at_revision(db_path: &Path, env_id: i64, project_id: i64, expected_revision: i64, status: Option<&str>, offset: usize, limit: usize) -> Result<InventoryPage, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    check_snapshot_revision(&tx, env_id, expected_revision)?;
    let (entries, has_more) = storage::query_project_inventory_page_on(&tx, env_id, project_id, status, offset, limit).map_err(|e| e.to_string())?;
    let (diagnostics, diagnostics_truncated) = storage::query_inventory_diagnostics_on(&tx, env_id, project_id, &entries).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(InventoryPage { entries, has_more, diagnostics, diagnostics_truncated })
}

#[tauri::command]
pub async fn search_project_text(env_id: i64, query: String, excluded_directories: Vec<String>, state: State<'_, AppState>) -> Result<crate::text_search::TextSearchResult, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    let generation = state.text_search_generation.clone();
    let current = generation.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    tauri::async_runtime::spawn_blocking(move || {
        let projects = storage::list_projects_for_env(&db_path, env_id).map_err(|e| e.to_string())?;
        let roots = projects.into_iter().map(|p| (p.id, p.name, PathBuf::from(p.root_path))).collect::<Vec<_>>();
        Ok(crate::text_search::search(&roots, &query, &excluded_directories, 100, || generation.load(std::sync::atomic::Ordering::Relaxed) != current))
    }).await.map_err(|e| format!("Falha ao pesquisar arquivos: {e}"))?
}

#[tauri::command]
pub fn cancel_project_text_search(state: State<'_, AppState>) {
    state.text_search_generation.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
}

// 0 = idle, 1 = analysing, 2 = cancellation requested, 3 = committing/relinking.
struct IndexLease(Arc<AtomicU8>);
impl Drop for IndexLease {
    fn drop(&mut self) { self.0.store(0, Ordering::Release); }
}
fn begin_indexing(control: Arc<AtomicU8>) -> Result<IndexLease, String> {
    control.compare_exchange(0, 1, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "Já existe uma análise em andamento.".to_string())?;
    Ok(IndexLease(control))
}
fn check_index_cancellation(control: Option<&AtomicU8>) -> Result<(), String> {
    if control.is_some_and(|c| c.load(Ordering::Acquire) == 2) {
        Err("Análise cancelada antes de salvar as alterações.".into())
    } else { Ok(()) }
}
#[tauri::command]
pub fn cancel_project_indexing(state: State<'_, AppState>) -> bool {
    state.index_control.compare_exchange(1, 2, Ordering::AcqRel, Ordering::Acquire).is_ok()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub stage: String,
    pub completed: Option<usize>,
    pub total: Option<usize>,
}

#[tauri::command]
pub fn get_index_progress(state: State<'_, AppState>) -> Option<IndexProgress> {
    state.index_progress.lock().ok().and_then(|p| p.clone())
}

struct ProgressLease(Arc<Mutex<Option<IndexProgress>>>);
impl Drop for ProgressLease {
    fn drop(&mut self) { if let Ok(mut current) = self.0.lock() { *current = None; } }
}

fn update_index_progress(progress: &Mutex<Option<IndexProgress>>, stage: &str, counts: Option<(usize, usize)>) {
    if let Ok(mut current) = progress.lock() {
        *current = Some(IndexProgress { stage: stage.into(), completed: counts.map(|c| c.0), total: counts.map(|c| c.1) });
    }
}

#[tauri::command]
pub async fn add_project_to_environment(
    env_id: i64,
    folder_path: String,
    excluded_directories: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EnvironmentOverview, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let lease = begin_indexing(state.index_control.clone())?;
    let progress = state.index_progress.clone();
    update_index_progress(&progress, "starting", None);

    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let _progress_lease = ProgressLease(progress.clone());
        let report = |stage: &str, counts| update_index_progress(&progress, stage, counts);
        index_project_in_env_with_progress(&db_path, env_id, PathBuf::from(folder_path), excluded_directories.as_deref().unwrap_or(&[]), Some(&_lease.0), &report)?;
        report("snapshot", None);
        environment_overview(&db_path, env_id)
    }).await.map_err(|e| format!("Falha ao analisar projeto: {e}"))?
}

#[tauri::command]
pub async fn rescan_project(
    project_id: i64,
    excluded_directories: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EnvironmentOverview, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let lease = begin_indexing(state.index_control.clone())?;
    let progress = state.index_progress.clone();
    update_index_progress(&progress, "starting", None);

    tauri::async_runtime::spawn_blocking(move || {
    let _lease = lease;
    let _progress_lease = ProgressLease(progress.clone());
    let report = |stage: &str, counts| update_index_progress(&progress, stage, counts);
    let envs = storage::list_environments(&db_path).map_err(|e| e.to_string())?;
    for env in envs {
        let projs = storage::list_projects_for_env(&db_path, env.id).map_err(|e| e.to_string())?;
        if let Some(target) = projs.into_iter().find(|p| p.id == project_id) {
            index_project_in_env_with_progress(&db_path, env.id, PathBuf::from(target.root_path), excluded_directories.as_deref().unwrap_or(&[]), Some(&_lease.0), &report)?;
            report("snapshot", None);
            return environment_overview(&db_path, env.id);
        }
    }

    Err("Projeto nao encontrado.".to_string())
    }).await.map_err(|e| format!("Falha ao reanalisar projeto: {e}"))?
}

#[tauri::command]
pub async fn remove_project(
    project_id: i64,
    state: State<'_, AppState>,
) -> Result<Option<EnvironmentSnapshot>, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    let lease = begin_indexing(state.index_control.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        _lease.0.compare_exchange(1, 3, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Operação cancelada antes de salvar as alterações.".to_string())?;
        let env_id_opt = remove_project_and_relink(&db_path, project_id)?;
        if let Some(env_id) = env_id_opt {
            return Ok(Some(build_compact_snapshot(&db_path, env_id)?));
        }
        Ok(None)
    }).await.map_err(|e| format!("Falha ao remover projeto: {e}"))?
}

fn remove_project_and_relink(db_path: &Path, project_id: i64) -> Result<Option<i64>, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let env = storage::delete_project_on(&tx, project_id).map_err(|e| e.to_string())?;
    if let Some(env_id) = env { relink_environment_on(&tx, env_id)?; }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(env)
}

#[tauri::command]
pub async fn read_symbol_source(
    file_path: String,
    start_line: usize,
    end_line: usize,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_symbol_source_blocking(&file_path, start_line, end_line))
        .await.map_err(|e| format!("Falha ao ler código-fonte: {e}"))?
}

fn read_symbol_source_blocking(file_path: &str, start_line: usize, end_line: usize) -> Result<String, String> {
    let decoded = read_source_resilient(Path::new(&file_path))?;
    let content = decoded.text;

    let line_count = content.lines().count();
    if line_count == 0 {
        return Ok(String::new());
    }

    let from = start_line.saturating_sub(1).min(line_count.saturating_sub(1));
    let to = end_line.min(line_count).max(from + 1);

    let snippet = content.lines()
        .skip(from)
        .take(to - from)
        .enumerate()
        .map(|(idx, line)| format!("{:>4} | {}", from + idx + 1, line))
        .collect::<Vec<_>>()
        .join("\n");

    Ok(snippet)
}

#[tauri::command]
pub fn check_editor_executable(executable: String) -> Result<(), String> {
    let path = Path::new(&executable);
    if !path.is_absolute() || !path.is_file() {
        return Err("Selecione um executável local existente.".into());
    }
    #[cfg(target_os = "windows")]
    if !path.extension().and_then(|e| e.to_str()).is_some_and(|ext| ext.eq_ignore_ascii_case("exe")) {
        return Err("Selecione um arquivo executável .exe.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn open_in_editor(
    executable: String, editor_kind: String, file_path: String, line: usize,
    environment_id: i64, state: State<'_, AppState>,
) -> Result<(), String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    launch_indexed_file(&db_path, environment_id, &executable, &editor_kind, &file_path, line)
}

fn launch_indexed_file(db_path: &Path, environment_id: i64, executable: &str, editor_kind: &str, file_path: &str, line: usize) -> Result<(), String> {
    check_editor_executable(executable.to_owned())?;
    let file = std::fs::canonicalize(file_path).map_err(|e| format!("Arquivo indisponível: {e}"))?;
    if !file.is_file() { return Err("O caminho selecionado não é um arquivo.".into()); }
    let projects = storage::list_projects_for_env(db_path, environment_id).map_err(|e| e.to_string())?;
    if !projects.iter().filter_map(|project| std::fs::canonicalize(&project.root_path).ok()).any(|root| file.starts_with(root)) {
        return Err("O arquivo não pertence a um projeto deste ambiente.".into());
    }
    // canonicalize produces extended-length paths on Windows. Verify ownership with
    // that canonical path, then use its ordinary form for editor command lines.
    let editor_file = dunce::simplified(&file);
    let kind = effective_editor_kind(editor_kind, Path::new(executable));
    let mut command = std::process::Command::new(executable);
    if kind == "vscode" {
        // When Grapho is started from an Electron-based terminal, this inherited
        // variable can make Code.exe behave as Node instead of opening its UI.
        command.env_remove("ELECTRON_RUN_AS_NODE");
    }
    command.args(editor_arguments(kind, editor_file, line)?);
    command.spawn().map_err(|e| format!("Não foi possível iniciar o editor: {e}"))?;
    Ok(())
}

fn effective_editor_kind<'a>(configured: &'a str, executable: &Path) -> &'a str {
    // A configured name is user supplied; identify well-known executables even
    // when an existing configuration was saved with the wrong compatibility.
    match executable.file_name().and_then(|name| name.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "devenv.exe" => "visualstudio",
        "code.exe" | "code - insiders.exe" => "vscode",
        "idea64.exe" | "idea.exe" => "intellij",
        _ => configured,
    }
}

fn editor_arguments(editor_kind: &str, file: &Path, line: usize) -> Result<Vec<std::ffi::OsString>, String> {
    let file_arg = file.as_os_str().to_os_string();
    match editor_kind {
        "vscode" => Ok(vec!["--goto".into(), format!("{}:{}:1", file.display(), line.max(1)).into()]),
        "intellij" => Ok(vec!["--line".into(), line.max(1).to_string().into(), file_arg]),
        "visualstudio" => Ok(vec!["/Edit".into(), file_arg, "/Command".into(), format!("Edit.GoTo {}", line.max(1)).into()]),
        "custom" => Ok(vec![file_arg]),
        _ => Err("Tipo de editor não reconhecido.".into()),
    }
}

#[cfg(test)]
mod editor_tests {
    use super::*;
    #[test]
    fn editor_arguments_preserve_spaces_and_position() {
        let file = Path::new("C:/Local Project/Example.java");
        assert_eq!(editor_arguments("vscode", file, 42).unwrap(), vec!["--goto", "C:/Local Project/Example.java:42:1"]);
        assert_eq!(editor_arguments("intellij", file, 42).unwrap(), vec!["--line", "42", "C:/Local Project/Example.java"]);
        assert_eq!(editor_arguments("custom", file, 0).unwrap(), vec!["C:/Local Project/Example.java"]);
        assert_eq!(editor_arguments("visualstudio", file, 42).unwrap(), vec!["/Edit", "C:/Local Project/Example.java", "/Command", "Edit.GoTo 42"]);
        assert_eq!(effective_editor_kind("vscode", Path::new("C:/VS/devenv.exe")), "visualstudio");
        assert_eq!(effective_editor_kind("custom", Path::new("C:/VS Code/Code.exe")), "vscode");
        assert!(editor_arguments("unknown", file, 1).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn editor_path_drops_windows_extended_prefix_after_canonicalization() {
        let file = std::fs::canonicalize(std::env::current_exe().unwrap()).unwrap();
        let friendly = dunce::simplified(&file);
        assert!(!friendly.to_string_lossy().starts_with(r"\\?\"));
        assert!(friendly.is_file());
    }

    #[test]
    fn launches_indexed_file_and_rejects_files_outside_the_environment() {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let temp = std::env::temp_dir().join(format!("grapho-editor-integration-{suffix}"));
        let project = temp.join("local project");
        std::fs::create_dir_all(&project).unwrap();
        let file = project.join("Example.java");
        std::fs::write(&file, "class Example {} ").unwrap();
        let helper_source = temp.join("probe.rs");
        let executable = temp.join(if cfg!(windows) { "Code.exe" } else { "Code" });
        std::fs::write(&helper_source, r#"fn main() { let output = std::env::current_exe().unwrap().with_extension("args"); let args: Vec<_> = std::env::args().skip(1).collect(); std::fs::write(output, args.join("\n")).unwrap(); }"#).unwrap();
        assert!(std::process::Command::new("rustc").arg(&helper_source).arg("-o").arg(&executable).status().unwrap().success());
        let database = temp.join("session.db");
        storage::initialize_database(&database).unwrap();
        let env = storage::create_environment(&database, "Test", "", "sky", "layers", 1).unwrap();
        index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();
        let external = temp.join("outside.java");
        std::fs::write(&external, "class Outside {} ").unwrap();
        let executable = executable.to_string_lossy().to_string();
        assert!(launch_indexed_file(&database, env.id, &executable, "vscode", &external.to_string_lossy(), 12).is_err());
        launch_indexed_file(&database, env.id, &executable, "vscode", &file.to_string_lossy(), 12).unwrap();
        let output = Path::new(&executable).with_extension("args");
        let mut captured = None;
        for _ in 0..100 {
            if let Ok(args) = std::fs::read_to_string(&output) { captured = Some(args); break; }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let expected_file = std::fs::canonicalize(&file).unwrap();
        assert_eq!(captured.expect("O editor de teste deve receber os argumentos"), format!("--goto\n{}:12:1", dunce::simplified(&expected_file).display()));
        // The probe writes its arguments just before exiting; Windows can keep its executable locked briefly.
        let mut cleanup = std::fs::remove_dir_all(&temp);
        for _ in 0..50 {
            if cleanup.is_ok() { break; }
            std::thread::sleep(std::time::Duration::from_millis(20));
            cleanup = std::fs::remove_dir_all(&temp);
        }
        cleanup.unwrap();
    }

    #[test]
    fn indexing_and_freshness_follow_the_real_project_state() {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let temp = std::env::temp_dir().join(format!("grapho-freshness-integration-{suffix}"));
        let project = temp.join("project");
        std::fs::create_dir_all(&project).unwrap();
        let source = project.join("Example.java");
        std::fs::write(&source, "class Example { void original() {} }").unwrap();
        let (branch, commit) = local_git_context(&project);
        assert!(branch.is_none() && commit.is_none(), "A non-Git folder must not invent repository context");
        let database = temp.join("session.db");
        storage::initialize_database(&database).unwrap();
        let env = storage::create_environment(&database, "Test", "", "sky", "layers", 1).unwrap();
        let indexed = index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "current");
        std::fs::write(&source, "class Example { void changed() {} }").unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "changed");
        let cancelled = AtomicU8::new(2);
        assert!(index_project_in_env_controlled(&database, env.id, project.clone(), &[], Some(&cancelled)).is_err());
        let retained = storage::query_symbols_for_env(&database, env.id).unwrap();
        assert!(retained.iter().any(|s| s.methods.iter().any(|m| m.name == "original")), "Cancelamento deve preservar o índice anterior");
        index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "current");
        let symbols = storage::query_symbols_for_env(&database, env.id).unwrap();
        assert!(symbols.iter().any(|s| s.project_id == indexed.id && s.methods.iter().any(|m| m.name == "changed")));
        std::fs::remove_dir_all(&project).unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "unavailable");
        std::fs::remove_dir_all(&temp).unwrap();
    }

    #[test]
    fn indexing_lease_rejects_concurrency_and_releases_after_completion() {
        let state = Arc::new(AtomicU8::new(0));
        let lease = begin_indexing(state.clone()).unwrap();
        assert!(begin_indexing(state.clone()).is_err());
        assert!(state.compare_exchange(1, 3, Ordering::AcqRel, Ordering::Acquire).is_ok());
        assert!(state.compare_exchange(1, 2, Ordering::AcqRel, Ordering::Acquire).is_err(), "Não cancelar depois de iniciar gravação");
        drop(lease);
        assert_eq!(state.load(Ordering::Acquire), 0);
    }

    #[test]
    fn index_progress_reports_actual_stages_and_stops_before_cancelled_commit() {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let temp = std::env::temp_dir().join(format!("grapho-progress-{suffix}"));
        let project = temp.join("project");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join("Example.java"), "class Example { void work() {} }").unwrap();
        let database = temp.join("session.db");
        storage::initialize_database(&database).unwrap();
        let env = storage::create_environment(&database, "Test", "", "sky", "layers", 1).unwrap();
        let stages = Mutex::new(Vec::new());
        index_project_in_env_with_progress(&database, env.id, project.clone(), &[], None, &|stage, counts| {
            stages.lock().unwrap().push((stage.to_owned(), counts));
        }).unwrap();
        let recorded = stages.lock().unwrap();
        assert!(recorded.contains(&("java".into(), Some((0, 1)))));
        assert!(recorded.contains(&("java".into(), Some((1, 1)))));
        let commit = recorded.iter().position(|(stage, _)| stage == "commit").unwrap();
        let linking = recorded.iter().position(|(stage, _)| stage == "linking").unwrap();
        assert!(commit < linking);
        drop(recorded);

        let control = AtomicU8::new(1);
        let cancelled_stages = Mutex::new(Vec::new());
        let result = index_project_in_env_with_progress(&database, env.id, project.clone(), &[], Some(&control), &|stage, _| {
            cancelled_stages.lock().unwrap().push(stage.to_string());
            if stage == "java" { control.store(2, Ordering::Release); }
        });
        assert!(result.is_err());
        assert!(!cancelled_stages.lock().unwrap().iter().any(|stage| stage == "commit" || stage == "linking"));
        assert_eq!(storage::list_projects_for_env(&database, env.id).unwrap().len(), 1);

        std::fs::write(project.join("config.xml"), "<beans />").unwrap();
        std::fs::write(project.join("page.jsp"), "<html></html>").unwrap();
        let control = AtomicU8::new(1);
        let cancelled_stages = Mutex::new(Vec::new());
        let result = index_project_in_env_with_progress(&database, env.id, project, &[], Some(&control), &|stage, counts| {
            cancelled_stages.lock().unwrap().push((stage.to_string(), counts));
            if stage == "ecosystem" && counts == Some((1, 2)) { control.store(2, Ordering::Release); }
        });
        assert!(result.is_err());
        let recorded = cancelled_stages.lock().unwrap();
        assert!(recorded.contains(&("ecosystem".into(), Some((1, 2)))));
        assert!(!recorded.iter().any(|(stage, _)| stage == "commit" || stage == "linking"));
        drop(recorded);
        assert_eq!(storage::list_projects_for_env(&database, env.id).unwrap().len(), 1);
        std::fs::remove_dir_all(temp).unwrap();
    }

    #[test]
    fn failed_graph_publication_rolls_back_symbols_edges_and_fingerprint() {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let temp = std::env::temp_dir().join(format!("grapho-atomic-index-{suffix}"));
        let project = temp.join("project");
        std::fs::create_dir_all(&project).unwrap();
        let source = project.join("Example.java");
        std::fs::write(&source, "class Example { Service service; void oldCall() { service.run(); } } class Service { void run() {} }").unwrap();
        let database = temp.join("session.db");
        storage::initialize_database(&database).unwrap();
        let env = storage::create_environment(&database, "Test", "", "sky", "layers", 1).unwrap();
        let indexed = index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();
        let old_edges = storage::query_edges_for_env(&database, env.id).unwrap();
        assert!(!old_edges.is_empty());
        let old_occurrences = storage::query_occurrences_for_env(&database, env.id).unwrap();
        {
            let mut conn = storage::open_connection(&database).unwrap();
            let tx = conn.transaction().unwrap();
            let checks = std::cell::Cell::new(0);
            let result = storage::replace_environment_edges_and_occurrences_cancellable_on(&tx, env.id, &old_edges, &old_occurrences, &|| {
                checks.set(checks.get() + 1); checks.get() > 2
            });
            assert!(result.is_err());
            drop(tx);
            assert_eq!(serde_json::to_string(&storage::query_edges_for_env(&database, env.id).unwrap()).unwrap(), serde_json::to_string(&old_edges).unwrap());
            assert_eq!(serde_json::to_string(&storage::query_occurrences_for_env(&database, env.id).unwrap()).unwrap(), serde_json::to_string(&old_occurrences).unwrap());
        }
        {
            let mut conn = storage::open_connection(&database).unwrap();
            let tx = conn.transaction().unwrap();
            let checks = std::cell::Cell::new(0);
            assert!(relink_environment_cancellable_on(&tx, env.id, &|| { checks.set(checks.get() + 1); checks.get() > 3 }).is_err());
            assert!(checks.get() > 3);
            drop(tx);
        }
        let old_fingerprint = storage::project_fingerprint(&database, indexed.id).unwrap();
        std::fs::write(&source, "class Example { Service service; void newCall() { service.run(); } } class Service { void run() {} }").unwrap();
        let control = AtomicU8::new(1);
        let cancelled = index_project_in_env_with_progress(&database, env.id, project.clone(), &[], Some(&control), &|stage, _| {
            if stage == "linking" { control.store(2, Ordering::Release); }
        });
        assert!(cancelled.is_err());
        assert!(storage::query_symbols_for_env(&database, env.id).unwrap().iter().any(|s| s.methods.iter().any(|m| m.name == "oldCall")));
        assert_eq!(serde_json::to_string(&storage::query_edges_for_env(&database, env.id).unwrap()).unwrap(), serde_json::to_string(&old_edges).unwrap());
        assert_eq!(storage::project_fingerprint(&database, indexed.id).unwrap(), old_fingerprint);
        let conn = storage::open_connection(&database).unwrap();
        conn.execute_batch("CREATE TRIGGER fail_graph BEFORE DELETE ON edges BEGIN SELECT RAISE(ABORT, 'injected graph failure'); END;").unwrap();
        drop(conn);
        std::fs::write(&source, "class Example { Service service; void newCall() { service.run(); } } class Service { void run() {} }").unwrap();
        assert!(index_project_in_env(&database, env.id, project.clone(), &[]).unwrap_err().contains("injected graph failure"));
        let symbols = storage::query_symbols_for_env(&database, env.id).unwrap();
        assert!(symbols.iter().any(|s| s.methods.iter().any(|m| m.name == "oldCall")));
        assert!(!symbols.iter().any(|s| s.methods.iter().any(|m| m.name == "newCall")));
        assert_eq!(serde_json::to_string(&storage::query_edges_for_env(&database, env.id).unwrap()).unwrap(), serde_json::to_string(&old_edges).unwrap());
        assert_eq!(storage::project_fingerprint(&database, indexed.id).unwrap(), old_fingerprint);
        let conn = storage::open_connection(&database).unwrap();
        conn.execute_batch("DROP TRIGGER fail_graph").unwrap();
        drop(conn);
        index_project_in_env(&database, env.id, project, &[]).unwrap();
        assert!(storage::query_symbols_for_env(&database, env.id).unwrap().iter().any(|s| s.methods.iter().any(|m| m.name == "newCall")));
        std::fs::remove_dir_all(temp).unwrap();
    }

    #[test]
    fn snapshot_is_consistent_during_reindex_and_failed_removal_is_rolled_back() {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let temp = std::env::temp_dir().join(format!("grapho-snapshot-atomic-{suffix}"));
        let project = temp.join("project");
        std::fs::create_dir_all(&project).unwrap();
        let source = project.join("Example.java");
        std::fs::write(&source, "class Example { Service service; void oldCall() { service.run(); } } class Service { void run() {} }").unwrap();
        let database = temp.join("session.db");
        storage::initialize_database(&database).unwrap();
        let env = storage::create_environment(&database, "Test", "", "sky", "layers", 1).unwrap();
        let indexed = index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();

        let mut read_conn = storage::open_connection(&database).unwrap();
        let read_tx = read_conn.transaction().unwrap();
        storage::get_environment_on(&read_tx, env.id).unwrap(); // Establish the read version before publication.
        std::fs::write(&source, "class Example { Service service; void newCall() { service.run();\n service.run(); } } class Service { void run() {} }").unwrap();
        index_project_in_env(&database, env.id, project, &[]).unwrap();
        let old = build_snapshot_on(&read_tx, env.id).unwrap();
        assert!(old.symbols.iter().any(|s| s.methods.iter().any(|m| m.name == "oldCall")));
        assert!(old.edges.iter().any(|e| e.source_method.as_deref() == Some("oldCall")));
        assert!(!old.symbols.iter().any(|s| s.methods.iter().any(|m| m.name == "newCall")));
        read_tx.commit().unwrap();
        drop(read_conn);
        let current = build_snapshot(&database, env.id).unwrap();
        let overview = environment_overview(&database, env.id).unwrap();
        assert_eq!(overview.index_revision, current.index_revision);
        assert_eq!(overview.projects.len(), current.projects.len());
        assert!(current.index_revision > old.index_revision);
        assert!(current.symbols.iter().any(|s| s.methods.iter().any(|m| m.name == "newCall")));
        assert!(current.edges.iter().any(|e| e.source_method.as_deref() == Some("newCall")));
        let symbol_id = &current.symbols.iter().find(|s| s.name == "Example").unwrap().id;
        let callable_id = &current.symbols.iter().find(|s| s.name == "Example").unwrap().methods.iter().find(|m| m.name == "newCall").unwrap().id;
        assert!(callable_details_at_revision(&database, env.id, old.index_revision, symbol_id, callable_id, 0, 1).is_err());
        let callable = callable_details_at_revision(&database, env.id, current.index_revision, symbol_id, callable_id, 0, 1).unwrap();
        assert_eq!(callable.method.name, "newCall");
        assert_eq!(callable.occurrences.len(), 1);
        assert_eq!(callable.occurrences[0].target_name, "run");
        assert_eq!(callable.candidates.len(), 1);
        assert_eq!(callable.candidates[0].name, "Service");
        let call = &callable.occurrences[0];
        assert_eq!(call.candidate_symbol_ids.len(), 1);
        assert_eq!(call.candidate_callable_ids.len(), 1);
        let destination = callable_details_at_revision(&database, env.id, current.index_revision, &call.candidate_symbol_ids[0], &call.candidate_callable_ids[0], 0, 10).unwrap();
        assert_eq!(destination.symbol_name, "Service");
        assert_eq!(destination.method.name, "run");
        assert!(callable.has_more);
        let next = callable_details_at_revision(&database, env.id, current.index_revision, symbol_id, callable_id, 1, 1).unwrap();
        assert_eq!(next.occurrences.len(), 1);
        assert_ne!(callable.occurrences[0].id, next.occurrences[0].id);
        assert!(!next.has_more);
        assert!(relation_search_at_revision(&database, env.id, old.index_revision, None, "run", 0, 1, || false).is_err());
        let relation_first = relation_search_at_revision(&database, env.id, current.index_revision, Some(indexed.id), "run", 0, 1, || false).unwrap();
        let relation_second = relation_search_at_revision(&database, env.id, current.index_revision, Some(indexed.id), "run", 1, 1, || false).unwrap();
        let relation_first = serde_json::to_value(relation_first).unwrap();
        let relation_second = serde_json::to_value(relation_second).unwrap();
        assert_eq!(relation_first["hasMore"], true);
        assert_ne!(relation_first["items"][0]["id"], relation_second["items"][0]["id"]);
        assert_eq!(relation_first["items"][0]["sourceCallableId"], callable_id.as_str());
        assert!(relation_search_at_revision(&database, env.id, current.index_revision, Some(indexed.id + 1000), "run", 0, 1, || false).unwrap().items.is_empty());
        assert!(callable_details_at_revision(&database, env.id, current.index_revision, symbol_id, "missing", 0, 1).is_err());
        assert!(symbol_details_at_revision(&database, env.id, symbol_id, old.index_revision).is_err());
        let details = symbol_details_at_revision(&database, env.id, symbol_id, current.index_revision).unwrap();
        assert!(details.edges.iter().any(|edge| !edge.evidences.is_empty()));
        assert!(inventory_at_revision(&database, env.id, indexed.id, old.index_revision, None, 0, 50).is_err());
        assert!(!inventory_at_revision(&database, env.id, indexed.id, current.index_revision, None, 0, 50).unwrap().entries.is_empty());
        assert!(structural_search_at_revision(&database, env.id, old.index_revision, "newCall", 0, 20, None, None, || false).is_err());
        let search = structural_search_at_revision(&database, env.id, current.index_revision, "newCall", 0, 20, None, None, || false).unwrap();
        assert!(!search.items.is_empty());

        let conn = storage::open_connection(&database).unwrap();
        conn.execute_batch("CREATE TRIGGER fail_removal_graph BEFORE DELETE ON edges BEGIN SELECT RAISE(ABORT, 'injected removal failure'); END;").unwrap();
        drop(conn);
        assert!(remove_project_and_relink(&database, indexed.id).unwrap_err().contains("injected removal failure"));
        let retained = build_snapshot(&database, env.id).unwrap();
        assert_eq!(retained.index_revision, current.index_revision, "A falha não deve publicar nova revisão");
        assert_eq!(retained.projects.len(), 1);
        assert_eq!(retained.symbols.len(), current.symbols.len());
        assert_eq!(retained.edges.len(), current.edges.len());
        let conn = storage::open_connection(&database).unwrap();
        conn.execute_batch("DROP TRIGGER fail_removal_graph").unwrap();
        drop(conn);
        assert_eq!(remove_project_and_relink(&database, indexed.id).unwrap(), Some(env.id));
        let empty = build_snapshot(&database, env.id).unwrap();
        assert!(empty.index_revision > current.index_revision);
        assert!(symbol_details_at_revision(&database, env.id, symbol_id, current.index_revision).is_err());
        assert!(empty.projects.is_empty() && empty.symbols.is_empty() && empty.edges.is_empty());
        std::fs::remove_dir_all(temp).unwrap();
    }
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

pub(crate) fn index_project_in_env(
    db_path: &Path,
    env_id: i64,
    root: PathBuf,
    excluded_directories: &[String],
) -> Result<ProjectRecord, String> {
    index_project_in_env_controlled(db_path, env_id, root, excluded_directories, None)
}

fn index_project_in_env_controlled(
    db_path: &Path, env_id: i64, root: PathBuf, excluded_directories: &[String], control: Option<&AtomicU8>,
) -> Result<ProjectRecord, String> {
    index_project_in_env_with_progress(db_path, env_id, root, excluded_directories, control, &|_, _| {})
}

fn index_project_in_env_with_progress(
    db_path: &Path, env_id: i64, root: PathBuf, excluded_directories: &[String], control: Option<&AtomicU8>,
    report: &(dyn Fn(&str, Option<(usize, usize)>) + Sync),
) -> Result<ProjectRecord, String> {
    let started = Instant::now();
    check_index_cancellation(control)?;
    if excluded_directories.iter().any(|name| {
        name.trim().is_empty()
            || name == "."
            || name == ".."
            || name.contains('/')
            || name.contains('\\')
    }) {
        return Err("Informe apenas nomes de pastas nas exclusões, sem caminhos.".to_string());
    }
    let is_cancelled = || control.is_some_and(|c| c.load(Ordering::Acquire) == 2);
    report("fingerprint_before", None);
    let before = crate::scanner::project_fingerprint_cancellable(&root, excluded_directories, &is_cancelled).ok();
    check_index_cancellation(control)?;
    report("discovery", None);
    let scanned = scan_project_directory_cancellable(&root, excluded_directories, &is_cancelled)?;
    check_index_cancellation(control)?;

    let mut java_parsed = parse_java_files_cancellable_with_progress(&scanned.project_name, Some(&root), &scanned.java_files,
        &|| control.is_some_and(|c| c.load(Ordering::Acquire) == 2), &|done, total| report("java", Some((done, total))))
        .ok_or_else(|| "Análise cancelada antes de salvar as alterações.".to_string())?;
    check_index_cancellation(control)?;
    let cobol_parsed = crate::cobol::parse_cobol_and_copybooks_with_progress(
        &scanned.project_name,
        Some(&root),
        &scanned.cobol_files,
        &scanned.copybook_files,
        &|| control.is_some_and(|c| c.load(Ordering::Acquire) == 2),
        &|done, total| report("cobol", Some((done, total))),
    ).ok_or_else(|| "Análise cancelada antes de salvar as alterações.".to_string())?;
    check_index_cancellation(control)?;
    let eco_parsed = crate::ecosystem::parse_corporate_ecosystem_with_progress(
        &scanned.project_name,
        Some(&root),
        &scanned.xml_config_files,
        &scanned.web_files,
        &|| control.is_some_and(|c| c.load(Ordering::Acquire) == 2),
        &|done, total| report("ecosystem", Some((done, total))),
    ).ok_or_else(|| "Análise cancelada antes de salvar as alterações.".to_string())?;
    check_index_cancellation(control)?;

    // Rotas CXF declaradas em `<jaxrs:server address>` para recursos sem `@Path` na classe
    for (address, target) in &eco_parsed.jaxrs_servers {
        let class_name = eco_parsed.config_beans.iter().find(|b| b.id == *target).map(|b| b.class_name.as_str()).unwrap_or(target);
        let simple = class_name.rsplit('.').next().unwrap_or(class_name);
        for sym in java_parsed.symbols.iter_mut().filter(|s| s.qualified_name == class_name
            || s.annotations.iter().any(|a| a.contains(&format!("\"{target}\"")))
            || s.name.eq_ignore_ascii_case(simple)) {
            for m in sym.methods.iter_mut().filter(|m| m.http_method.is_some()) {
                let routes: Vec<String> = m.route_paths.iter().map(|r| if r == "/" { address.clone() } else { format!("{}/{}", address.trim_end_matches('/'), r.trim_start_matches('/')) }).collect();
                m.route_path = routes.first().cloned();
                m.route_paths = routes;
            }
        }
    }

    // Enrich Java HttpServlet classes mapped via `web.xml` `<servlet-mapping>`
    for (servlet_class, url_pattern, _, _) in &eco_parsed.servlet_mappings {
        for sym in &mut java_parsed.symbols {
            if sym.qualified_name == *servlet_class {
                if sym.stereotype == "CLASS" {
                    sym.stereotype = "REST".into();
                }
                for m in &mut sym.methods {
                    let verb = match m.name.as_str() {
                        "doGet" => Some("GET"),
                        "doPost" => Some("POST"),
                        "doPut" => Some("PUT"),
                        "doDelete" => Some("DELETE"),
                        "service" => Some("HTTP"),
                        _ => None,
                    };
                    if let Some(v) = verb {
                        if m.http_method.is_none() {
                            m.http_method = Some(v.into());
                        }
                        if !m.http_methods.iter().any(|method| method == v) { m.http_methods.push(v.into()); }
                        if m.route_path.is_none() {
                            m.route_path = Some(url_pattern.clone());
                        }
                        if !m.route_paths.contains(url_pattern) { m.route_paths.push(url_pattern.clone()); }
                    }
                }
            }
        }
    }

    let mut symbols = Vec::with_capacity(
        java_parsed.symbols.len() + cobol_parsed.symbols.len() + eco_parsed.web_symbols.len(),
    );
    symbols.extend(java_parsed.symbols);
    symbols.extend(cobol_parsed.symbols);
    symbols.extend(eco_parsed.web_symbols);

    let mut inventory = scanned.inventory;
    inventory.extend(java_parsed.inventory);
    inventory.extend(cobol_parsed.inventory);
    inventory.extend(eco_parsed.inventory);

    let mut diagnostics = scanned.diagnostics;
    diagnostics.extend(java_parsed.diagnostics);
    diagnostics.extend(cobol_parsed.diagnostics);
    diagnostics.extend(eco_parsed.diagnostics);

    let coverage = OperationalCoverage {
        discovered_files: scanned.coverage.discovered_files,
        analyzed_complete: java_parsed.complete_count
            + cobol_parsed.complete_count
            + eco_parsed.complete_count,
        analyzed_partial: java_parsed.partial_count
            + cobol_parsed.partial_count
            + eco_parsed.partial_count,
        excluded_files: scanned.coverage.excluded_files,
        failed_files: scanned.coverage.failed_files
            + java_parsed.failed_count
            + cobol_parsed.failed_count
            + eco_parsed.failed_count,
        encoding_fallbacks: java_parsed.encoding_fallbacks + cobol_parsed.encoding_fallbacks,
        missing_dependencies: None,
        dependencies_without_workspace_match: 0,
        missing_copybooks: cobol_parsed.missing_copybooks,
        resolved_calls: 0,
        ambiguous_calls: 0,
        unresolved_calls: 0,
        external_calls: 0,
    };

    report("fingerprint_after", None);
    let after = crate::scanner::project_fingerprint_cancellable(&root, excluded_directories, &is_cancelled).ok();
    check_index_cancellation(control)?;
    let stable = if before.is_some() && before == after {
        after
    } else {
        None
    };

    let methods_count: usize = symbols.iter().map(|s| s.methods.len()).sum();
    let entrypoints_count: usize = symbols
        .iter()
        .filter(|s| s.kind != "WebPage")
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

    let cobol_files_count = scanned.cobol_files.len() + scanned.copybook_files.len();
    let web_files_count = scanned.web_files.len();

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
        artifact_version: scanned.artifact_version,
        dependencies: scanned.dependencies,
        java_files_count: scanned.java_files.len(),
        xml_files_count: scanned.xml_files_count,
        wsdl_files_count: scanned.wsdl_files_count,
        cobol_files_count,
        web_files_count,
        modules: scanned.modules,
        coverage,
        classes_count: symbols.len(),
        methods_count,
        entrypoints_count,
        last_indexed_ms: now_epoch_ms(),
        scan_duration_ms: started.elapsed().as_millis() as u64,
    };

    check_index_cancellation(control)?;
    report("commit", None);
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let cancelled = || control.is_some_and(|c| c.load(Ordering::Acquire) == 2);
    let saved = storage::upsert_project_symbols_and_artifacts_cancellable_on(
        &tx,
        &record,
        &symbols,
        stable.as_deref(),
        ProjectArtifactsPayload {
            inventory: &inventory,
            diagnostics: &diagnostics,
            config_beans: &eco_parsed.config_beans,
        },
        &cancelled,
    )
    .map_err(|e| e.to_string())?;
    report("linking", None);
    relink_environment_cancellable_on(&tx, env_id, &cancelled)?;
    if let Some(control) = control {
        control.compare_exchange(1, 3, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Análise cancelada antes de publicar as alterações.".to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(saved)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFreshness {
    pub project_id: i64,
    pub state: String,
    pub detail: Option<String>,
    pub git_branch: Option<String>,
    pub git_commit: Option<String>,
}

fn local_git_context(root: &Path) -> (Option<String>, Option<String>) {
    fn read_git(root: &Path, args: &[&str]) -> Option<String> {
        let mut command = std::process::Command::new("git");
        command.arg("-C").arg(root).args(["-c", "core.fsmonitor=false"]).args(args)
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env_remove("GIT_DIR").env_remove("GIT_WORK_TREE").env_remove("GIT_INDEX_FILE")
            .env_remove("GIT_COMMON_DIR").env_remove("GIT_OBJECT_DIRECTORY");
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
        let output = command.output().ok()?;
        if !output.status.success() { return None; }
        let value = String::from_utf8(output.stdout).ok()?.trim().to_string();
        if value.is_empty() { None } else { Some(value) }
    }
    let branch = read_git(root, &["symbolic-ref", "--quiet", "--short", "HEAD"]);
    let commit = read_git(root, &["rev-parse", "--verify", "HEAD"])
        .filter(|value| value.len() >= 7 && value.chars().all(|ch| ch.is_ascii_hexdigit()));
    (branch, commit)
}

#[tauri::command]
pub async fn check_environment_freshness(
    env_id: i64, excluded_directories: Option<Vec<String>>, state: State<'_, AppState>,
) -> Result<Vec<ProjectFreshness>, String> {
    let db_path = state.db_path.lock().map_err(|_| "Falha ao acessar estado do banco".to_string())?.clone();
    let excluded = excluded_directories.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || inspect_environment_freshness(&db_path, env_id, &excluded))
        .await.map_err(|e| format!("Falha ao verificar arquivos: {e}"))?
}

fn inspect_environment_freshness(db_path: &Path, env_id: i64, excluded: &[String]) -> Result<Vec<ProjectFreshness>, String> {
        let projects = storage::list_projects_for_env(db_path, env_id).map_err(|e| e.to_string())?;
        Ok(projects.into_iter().map(|project| {
            let baseline = storage::project_fingerprint(db_path, project.id);
            let current = crate::scanner::project_fingerprint(Path::new(&project.root_path), excluded);
            let (state, detail) = match (baseline, current) {
                (_, Err(error)) => ("unavailable", Some(error)),
                (Err(error), _) => ("unavailable", Some(error.to_string())),
                (Ok(None), _) => ("unknown", Some("Reindexe para estabelecer uma referência de comparação.".into())),
                (Ok(Some(before)), Ok(after)) if before == after => ("current", None),
                (Ok(Some(_)), Ok(_)) => ("changed", Some("Arquivos ou filtros mudaram desde a análise.".into())),
            };
            let (git_branch, git_commit) = if state == "unavailable" { (None, None) } else { local_git_context(Path::new(&project.root_path)) };
            ProjectFreshness { project_id: project.id, state: state.into(), detail, git_branch, git_commit }
        }).collect())
}

pub(crate) fn relink_environment(db_path: &Path, env_id: i64) -> Result<(), String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    relink_environment_on(&tx, env_id)?;
    tx.commit().map_err(|e| e.to_string())
}

fn relink_environment_on(conn: &rusqlite::Connection, env_id: i64) -> Result<(), String> {
    relink_environment_cancellable_on(conn, env_id, &|| false)
}

fn relink_environment_cancellable_on(conn: &rusqlite::Connection, env_id: i64, cancelled: &dyn Fn() -> bool) -> Result<(), String> {
    if cancelled() { return Err("Análise cancelada antes da publicação.".into()); }
    let projects = storage::list_projects_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let all_symbols = storage::query_symbols_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let config_beans =
        storage::query_config_beans_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let linked = resolve_environment_graph_cancellable(&projects, &all_symbols, &config_beans, cancelled).ok_or_else(|| "Análise cancelada durante a resolução de conexões.".to_string())?;

    storage::replace_environment_edges_and_occurrences_cancellable_on(
        conn,
        env_id,
        &linked.edges,
        &linked.occurrences,
        cancelled,
    )
    .map_err(|e| e.to_string())?;

    for proj in &projects {
        if cancelled() { return Err("Análise cancelada antes da publicação.".into()); }
        let mut cov = proj.coverage.clone();
        if let Some(stats) = linked.coverage_by_project.get(&proj.id) {
            cov.resolved_calls = stats.resolved_calls;
            cov.ambiguous_calls = stats.ambiguous_calls;
            cov.unresolved_calls = stats.unresolved_calls;
            cov.external_calls = stats.external_calls;
        } else {
            cov.resolved_calls = 0;
            cov.ambiguous_calls = 0;
            cov.unresolved_calls = 0;
            cov.external_calls = 0;
        }
        cov.missing_dependencies = None; // Local Maven/Gradle repositories are not inspected.
        cov.dependencies_without_workspace_match = proj
            .dependencies
            .iter()
            .filter(|dep| {
                !projects.iter().any(|other| {
                    other.id != proj.id && crate::linker::project_matches_dependency(dep, other)
                })
            })
            .count();
        storage::update_project_coverage_on(conn, proj.id, &cov).map_err(|e| e.to_string())?;
    }

    storage::advance_index_revision_on(conn, env_id).map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn build_snapshot(db_path: &Path, env_id: i64) -> Result<EnvironmentSnapshot, String> {
    build_snapshot_mode(db_path, env_id, false)
}

pub(crate) fn build_compact_snapshot(db_path: &Path, env_id: i64) -> Result<EnvironmentSnapshot, String> {
    build_snapshot_mode(db_path, env_id, true)
}

fn build_snapshot_mode(db_path: &Path, env_id: i64, compact: bool) -> Result<EnvironmentSnapshot, String> {
    let mut conn = storage::open_connection(db_path).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let snapshot = build_snapshot_on_mode(&tx, env_id, compact)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(snapshot)
}

fn build_snapshot_on(conn: &rusqlite::Connection, env_id: i64) -> Result<EnvironmentSnapshot, String> {
    build_snapshot_on_mode(conn, env_id, false)
}

fn build_snapshot_on_mode(conn: &rusqlite::Connection, env_id: i64, compact: bool) -> Result<EnvironmentSnapshot, String> {
    let environment = storage::get_environment_on(conn, env_id).map_err(|e| e.to_string())?;
    let projects = storage::list_projects_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let symbols = storage::query_symbols_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let edges = if compact { storage::query_edges_compact_for_env_on(conn, env_id) } else { storage::query_edges_for_env_on(conn, env_id) }.map_err(|e| e.to_string())?;
    let occurrences = if compact { storage::query_occurrences_compact_for_env_on(conn, env_id) } else { storage::query_occurrences_for_env_on(conn, env_id) }.map_err(|e| e.to_string())?;
    let diagnostics =
        storage::query_diagnostics_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let config_beans =
        storage::query_config_beans_for_env_on(conn, env_id).map_err(|e| e.to_string())?;
    let project_links = compute_project_links(&projects, &symbols, &edges);
    let boundaries = extract_external_boundaries(&symbols);

    let mut total_cov = OperationalCoverage::default();
    for p in &projects {
        total_cov.discovered_files += p.coverage.discovered_files;
        total_cov.analyzed_complete += p.coverage.analyzed_complete;
        total_cov.analyzed_partial += p.coverage.analyzed_partial;
        total_cov.excluded_files += p.coverage.excluded_files;
        total_cov.failed_files += p.coverage.failed_files;
        total_cov.encoding_fallbacks += p.coverage.encoding_fallbacks;
        total_cov.missing_dependencies = None;
        total_cov.dependencies_without_workspace_match += p.coverage.dependencies_without_workspace_match;
        total_cov.missing_copybooks += p.coverage.missing_copybooks;
        total_cov.resolved_calls += p.coverage.resolved_calls;
        total_cov.ambiguous_calls += p.coverage.ambiguous_calls;
        total_cov.unresolved_calls += p.coverage.unresolved_calls;
        total_cov.external_calls += p.coverage.external_calls;
    }

    Ok(EnvironmentSnapshot {
        index_revision: storage::index_revision_on(conn, env_id).map_err(|e| e.to_string())?,
        environment,
        projects,
        symbols,
        edges,
        project_links,
        boundaries,
        occurrences,
        diagnostics,
        config_beans,
        coverage: total_cov,
        schema_version: GIR_SCHEMA_VERSION,
    })
}
