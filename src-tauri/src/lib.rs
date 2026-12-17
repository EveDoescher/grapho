pub mod cobol;
pub mod commands;
pub mod detectors;
pub mod ecosystem;
pub mod gir;
pub mod linker;
pub mod models;
pub mod parser;
pub mod relation_search;
pub mod payload_engine;
pub mod scanner;
pub mod storage;
pub mod structural_search;
pub mod text_search;

#[cfg(test)]
mod corpus_tests;

use std::sync::{Arc, Mutex, atomic::{AtomicU64, AtomicU8}};
use tauri::Manager;

pub struct AppState {
    pub db_path: Mutex<std::path::PathBuf>,
    pub text_search_generation: Arc<AtomicU64>,
    pub structural_search_generation: Arc<AtomicU64>,
    pub entrypoint_search_generation: Arc<AtomicU64>,
    pub relation_search_generation: Arc<AtomicU64>,
    pub index_control: Arc<AtomicU8>,
    pub index_progress: Arc<Mutex<Option<commands::IndexProgress>>>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("grapho"));

            std::fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("grapho_workspace.db");

            storage::initialize_database(&db_path)
                .map_err(|e| format!("Falha ao inicializar banco SQLite local: {e}"))?;

            app.manage(AppState {
                db_path: Mutex::new(db_path),
                text_search_generation: Arc::new(AtomicU64::new(0)),
                structural_search_generation: Arc::new(AtomicU64::new(0)),
                entrypoint_search_generation: Arc::new(AtomicU64::new(0)),
                relation_search_generation: Arc::new(AtomicU64::new(0)),
                index_control: Arc::new(AtomicU8::new(0)),
                index_progress: Arc::new(Mutex::new(None)),
            });

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_environments,
            commands::create_environment,
            commands::delete_environment,
            commands::load_environment_snapshot,
            commands::load_environment_overview,
            commands::get_architecture_overview,
            commands::list_environment_projects,
            commands::get_project_inventory,
            commands::get_file_diagnostics,
            commands::search_project_text,
            commands::search_environment_structure,
            commands::search_environment_relations,
            commands::cancel_project_text_search,
            commands::cancel_project_indexing,
            commands::get_index_progress,
            commands::get_symbol_details,
            commands::get_callable_details,
            commands::add_project_to_environment,
            commands::remove_project,
            commands::rescan_project,
            commands::read_symbol_source,
            commands::check_editor_executable,
            commands::open_in_editor,
            commands::check_environment_freshness,
            commands::get_storage_stats,
            commands::vacuum_database,
        ])
        .run(tauri::generate_context!())
        .expect("Erro fatal ao iniciar aplicacao Tauri Grapho");
}
