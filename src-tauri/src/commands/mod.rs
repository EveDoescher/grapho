use crate::gir::{OperationalCoverage, GIR_SCHEMA_VERSION};
use crate::linker::{
    compute_project_links, extract_external_boundaries, resolve_environment_graph,
};
use crate::models::{EnvironmentRecord, EnvironmentSnapshot, ProjectRecord, StorageStats};
use crate::parser::parse_java_files_with_diagnostics;
use crate::scanner::{read_source_resilient, scan_project_directory_with_exclusions};
use crate::storage::{self, ProjectArtifactsPayload};
use crate::AppState;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::State;
use serde::Serialize;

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
pub async fn add_project_to_environment(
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

    tauri::async_runtime::spawn_blocking(move || {
        index_project_in_env(&db_path, env_id, PathBuf::from(folder_path), excluded_directories.as_deref().unwrap_or(&[]))?;
        relink_environment(&db_path, env_id)?;
        build_snapshot(&db_path, env_id)
    }).await.map_err(|e| format!("Falha ao analisar projeto: {e}"))?
}

#[tauri::command]
pub async fn rescan_project(
    project_id: i64,
    excluded_directories: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EnvironmentSnapshot, String> {
    let db_path = state
        .db_path
        .lock()
        .map_err(|_| "Falha ao acessar estado do banco".to_string())?
        .clone();

    tauri::async_runtime::spawn_blocking(move || {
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
    }).await.map_err(|e| format!("Falha ao reanalisar projeto: {e}"))?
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
    let decoded = read_source_resilient(Path::new(&file_path))?;
    let content = decoded.text;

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
        std::fs::remove_dir_all(&temp).unwrap();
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
        index_project_in_env(&database, env.id, project.clone(), &[]).unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "current");
        let symbols = storage::query_symbols_for_env(&database, env.id).unwrap();
        assert!(symbols.iter().any(|s| s.project_id == indexed.id && s.methods.iter().any(|m| m.name == "changed")));
        std::fs::remove_dir_all(&project).unwrap();
        assert_eq!(inspect_environment_freshness(&database, env.id, &[]).unwrap()[0].state, "unavailable");
        std::fs::remove_dir_all(&temp).unwrap();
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
    let started = Instant::now();
    if excluded_directories.iter().any(|name| {
        name.trim().is_empty()
            || name == "."
            || name == ".."
            || name.contains('/')
            || name.contains('\\')
    }) {
        return Err("Informe apenas nomes de pastas nas exclusões, sem caminhos.".to_string());
    }
    let before = crate::scanner::project_fingerprint(&root, excluded_directories).ok();
    let scanned = scan_project_directory_with_exclusions(&root, excluded_directories)?;

    let mut java_parsed =
        parse_java_files_with_diagnostics(&scanned.project_name, Some(&root), &scanned.java_files);
    let cobol_parsed = crate::cobol::parse_cobol_and_copybooks(
        &scanned.project_name,
        Some(&root),
        &scanned.cobol_files,
        &scanned.copybook_files,
    );
    let eco_parsed = crate::ecosystem::parse_corporate_ecosystem(
        &scanned.project_name,
        Some(&root),
        &scanned.xml_config_files,
        &scanned.web_files,
    );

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
                        if m.route_path.is_none() {
                            m.route_path = Some(url_pattern.clone());
                        }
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
        missing_dependencies: 0,
        missing_copybooks: cobol_parsed.missing_copybooks,
        resolved_calls: 0,
        ambiguous_calls: 0,
        unresolved_calls: 0,
        external_calls: 0,
    };

    let after = crate::scanner::project_fingerprint(&root, excluded_directories).ok();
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

    storage::upsert_project_symbols_and_artifacts(
        db_path,
        &record,
        &symbols,
        stable.as_deref(),
        ProjectArtifactsPayload {
            inventory: &inventory,
            diagnostics: &diagnostics,
            config_beans: &eco_parsed.config_beans,
        },
    )
    .map_err(|e| e.to_string())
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
    let projects = storage::list_projects_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let all_symbols = storage::query_symbols_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let config_beans =
        storage::query_config_beans_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let linked = resolve_environment_graph(&projects, &all_symbols, &config_beans);

    storage::replace_environment_edges_and_occurrences(
        db_path,
        env_id,
        &linked.edges,
        &linked.occurrences,
    )
    .map_err(|e| e.to_string())?;

    for proj in &projects {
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
        cov.missing_dependencies = proj
            .dependencies
            .iter()
            .filter(|dep| {
                !projects.iter().any(|other| {
                    other.artifact_id.as_deref() == Some(dep.artifact_id.as_str())
                        || other.name == dep.artifact_id
                        || other.modules.iter().any(|m| m == &dep.artifact_id)
                })
            })
            .count();
        storage::update_project_coverage(db_path, proj.id, &cov).map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub(crate) fn build_snapshot(db_path: &Path, env_id: i64) -> Result<EnvironmentSnapshot, String> {
    let environment = storage::get_environment(db_path, env_id).map_err(|e| e.to_string())?;
    let projects = storage::list_projects_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let symbols = storage::query_symbols_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let edges = storage::query_edges_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let occurrences =
        storage::query_occurrences_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let diagnostics =
        storage::query_diagnostics_for_env(db_path, env_id).map_err(|e| e.to_string())?;
    let config_beans =
        storage::query_config_beans_for_env(db_path, env_id).map_err(|e| e.to_string())?;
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
        total_cov.missing_dependencies += p.coverage.missing_dependencies;
        total_cov.missing_copybooks += p.coverage.missing_copybooks;
        total_cov.resolved_calls += p.coverage.resolved_calls;
        total_cov.ambiguous_calls += p.coverage.ambiguous_calls;
        total_cov.unresolved_calls += p.coverage.unresolved_calls;
        total_cov.external_calls += p.coverage.external_calls;
    }

    Ok(EnvironmentSnapshot {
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
