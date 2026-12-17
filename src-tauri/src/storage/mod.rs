use crate::gir::{
    AnalysisDiagnostic, ConfigBeanBinding, EvidenceItem, EvidenceKind, FileInventoryEntry,
    OperationalCoverage, RelationOccurrence, ResolutionState, COBOL_ADAPTER_VERSION,
    ENGINE_VERSION, GIR_SCHEMA_VERSION, JAVA_GRAMMAR_VERSION,
};
use crate::models::{
    EdgeRecord, EnvironmentRecord, MavenDependency, ProjectRecord, StorageStats, SymbolRecord,
};
use rusqlite::{params, Connection, OptionalExtension, Result as SqlResult};
use std::path::Path;

pub fn open_connection(db_path: &Path) -> SqlResult<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;",
    )?;
    Ok(conn)
}

fn ensure_column(conn: &Connection, table: &str, column: &str, definition: &str) {
    let sql = format!("ALTER TABLE {table} ADD COLUMN {column} {definition}");
    let _ = conn.execute(&sql, []);
}

pub fn initialize_database(db_path: &Path) -> SqlResult<()> {
    let conn = open_connection(db_path)?;

    let has_env_table: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='environments'",
        [],
        |r| r.get(0),
    )?;

    if has_env_table == 0 {
        conn.execute_batch(
            "DROP TABLE IF EXISTS edges;
             DROP TABLE IF EXISTS symbols;
             DROP TABLE IF EXISTS projects;",
        )?;
    }

    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS environments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            color TEXT NOT NULL DEFAULT 'violet',
            icon TEXT NOT NULL DEFAULT 'layers',
            updated_at_ms INTEGER NOT NULL DEFAULT 0,
            index_revision INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            environment_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            root_path TEXT NOT NULL,
            primary_language TEXT NOT NULL DEFAULT 'java',
            language_version TEXT,
            build_system TEXT,
            technologies_json TEXT NOT NULL DEFAULT '[]',
            group_id TEXT,
            artifact_id TEXT,
            artifact_version TEXT,
            dependencies_json TEXT NOT NULL DEFAULT '[]',
            java_files_count INTEGER NOT NULL DEFAULT 0,
            xml_files_count INTEGER NOT NULL DEFAULT 0,
            wsdl_files_count INTEGER NOT NULL DEFAULT 0,
            cobol_files_count INTEGER NOT NULL DEFAULT 0,
            web_files_count INTEGER NOT NULL DEFAULT 0,
            modules_json TEXT NOT NULL DEFAULT '[]',
            coverage_json TEXT NOT NULL DEFAULT '{}',
            classes_count INTEGER NOT NULL DEFAULT 0,
            methods_count INTEGER NOT NULL DEFAULT 0,
            entrypoints_count INTEGER NOT NULL DEFAULT 0,
            last_indexed_ms INTEGER NOT NULL DEFAULT 0,
            scan_duration_ms INTEGER NOT NULL DEFAULT 0,
            input_fingerprint TEXT,
            UNIQUE(environment_id, root_path),
            FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS symbols (
            id TEXT PRIMARY KEY,
            environment_id INTEGER NOT NULL,
            project_id INTEGER NOT NULL,
            language TEXT NOT NULL DEFAULT 'java',
            module_name TEXT,
            qualified_name TEXT NOT NULL DEFAULT '',
            enclosing_symbol_id TEXT,
            package_name TEXT NOT NULL,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            stereotype TEXT NOT NULL,
            modifiers_json TEXT NOT NULL DEFAULT '[]',
            annotations_json TEXT NOT NULL DEFAULT '[]',
            superclass TEXT,
            implements_json TEXT NOT NULL DEFAULT '[]',
            imports_json TEXT NOT NULL DEFAULT '[]',
            file_path TEXT NOT NULL,
            start_line INTEGER NOT NULL,
            end_line INTEGER NOT NULL,
            start_column INTEGER NOT NULL DEFAULT 0,
            end_column INTEGER NOT NULL DEFAULT 0,
            parse_status TEXT NOT NULL DEFAULT 'complete',
            fields_json TEXT NOT NULL DEFAULT '[]',
            methods_json TEXT NOT NULL DEFAULT '[]',
            source_facts_json TEXT NOT NULL DEFAULT '[]',
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS edges (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            environment_id INTEGER NOT NULL,
            source_id TEXT NOT NULL,
            target_id TEXT NOT NULL,
            source_method TEXT,
            target_method TEXT,
            source_callable_id TEXT,
            target_callable_id TEXT,
            edge_kind TEXT NOT NULL,
            label TEXT,
            resolution_state TEXT NOT NULL DEFAULT 'resolved_statically',
            evidence_kind TEXT NOT NULL DEFAULT 'static_deduction',
            evidences_json TEXT NOT NULL DEFAULT '[]',
            occurrence_count INTEGER NOT NULL DEFAULT 1,
            runtime_dependent INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS relation_occurrences (
            id TEXT PRIMARY KEY,
            environment_id INTEGER NOT NULL,
            project_id INTEGER NOT NULL,
            source_symbol_id TEXT NOT NULL,
            relation_kind TEXT NOT NULL,
            resolution_state TEXT NOT NULL,
            occurrence_json TEXT NOT NULL,
            FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS project_diagnostics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            environment_id INTEGER NOT NULL,
            project_id INTEGER NOT NULL,
            severity TEXT NOT NULL,
            code TEXT NOT NULL,
            file_path TEXT NOT NULL,
            line INTEGER NOT NULL,
            column_num INTEGER NOT NULL DEFAULT 0,
            message TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS file_inventory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            file_path TEXT NOT NULL,
            relative_path TEXT NOT NULL,
            language TEXT NOT NULL,
            status TEXT NOT NULL,
            encoding TEXT NOT NULL DEFAULT 'utf-8',
            reason TEXT,
            lines_count INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS config_beans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            environment_id INTEGER NOT NULL,
            project_id INTEGER NOT NULL,
            bean_id TEXT NOT NULL,
            class_name TEXT NOT NULL,
            bean_json TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_projects_env ON projects(environment_id);
        CREATE INDEX IF NOT EXISTS idx_symbols_env ON symbols(environment_id);
        CREATE INDEX IF NOT EXISTS idx_symbols_proj ON symbols(project_id);
        CREATE INDEX IF NOT EXISTS idx_edges_env ON edges(environment_id);
        CREATE INDEX IF NOT EXISTS idx_edges_env_source ON edges(environment_id, source_id);
        CREATE INDEX IF NOT EXISTS idx_occ_env ON relation_occurrences(environment_id);
        CREATE INDEX IF NOT EXISTS idx_occ_env_source ON relation_occurrences(environment_id, source_symbol_id);
        CREATE INDEX IF NOT EXISTS idx_diag_env ON project_diagnostics(environment_id);
        CREATE INDEX IF NOT EXISTS idx_diag_proj ON project_diagnostics(project_id);
        CREATE INDEX IF NOT EXISTS idx_diag_project_file_line ON project_diagnostics(project_id, file_path, line);
        CREATE INDEX IF NOT EXISTS idx_inv_proj ON file_inventory(project_id);
        CREATE INDEX IF NOT EXISTS idx_inv_project_path ON file_inventory(project_id, relative_path, id);
        CREATE INDEX IF NOT EXISTS idx_inv_project_status_path ON file_inventory(project_id, status, relative_path, id);
        CREATE INDEX IF NOT EXISTS idx_beans_env ON config_beans(environment_id);
        ",
    )?;

    // Non-destructive schema migration for v1 -> v2 workspaces (preserves all environments & projects)
    ensure_column(&conn, "environments", "color", "TEXT NOT NULL DEFAULT 'violet'");
    ensure_column(&conn, "environments", "icon", "TEXT NOT NULL DEFAULT 'layers'");

    ensure_column(&conn, "projects", "primary_language", "TEXT NOT NULL DEFAULT 'java'");
    ensure_column(&conn, "projects", "language_version", "TEXT");
    ensure_column(&conn, "projects", "build_system", "TEXT");
    ensure_column(&conn, "projects", "technologies_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "projects", "input_fingerprint", "TEXT");
    ensure_column(&conn, "projects", "artifact_version", "TEXT");
    ensure_column(&conn, "projects", "cobol_files_count", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "projects", "web_files_count", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "projects", "modules_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "projects", "coverage_json", "TEXT NOT NULL DEFAULT '{}'");

    ensure_column(&conn, "symbols", "language", "TEXT NOT NULL DEFAULT 'java'");
    ensure_column(&conn, "environments", "index_revision", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "symbols", "module_name", "TEXT");
    ensure_column(&conn, "symbols", "qualified_name", "TEXT NOT NULL DEFAULT ''");
    ensure_column(&conn, "symbols", "enclosing_symbol_id", "TEXT");
    ensure_column(&conn, "symbols", "modifiers_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "symbols", "annotations_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "symbols", "start_column", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "symbols", "end_column", "INTEGER NOT NULL DEFAULT 0");
    ensure_column(&conn, "symbols", "parse_status", "TEXT NOT NULL DEFAULT 'complete'");
    ensure_column(&conn, "symbols", "source_facts_json", "TEXT NOT NULL DEFAULT '[]'");

    ensure_column(&conn, "edges", "source_callable_id", "TEXT");
    ensure_column(&conn, "edges", "target_callable_id", "TEXT");
    ensure_column(&conn, "edges", "resolution_state", "TEXT NOT NULL DEFAULT 'resolved_statically'");
    ensure_column(&conn, "edges", "evidence_kind", "TEXT NOT NULL DEFAULT 'static_deduction'");
    ensure_column(&conn, "edges", "evidences_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "edges", "occurrence_count", "INTEGER NOT NULL DEFAULT 1");
    ensure_column(&conn, "edges", "runtime_dependent", "INTEGER NOT NULL DEFAULT 0");

    // Record versioned metadata so schema/grammar upgrades invalidate stale fingerprints cleanly
    let prev_schema: Option<String> = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_version'",
            [],
            |r| r.get(0),
        )
        .ok();
    let current_schema = GIR_SCHEMA_VERSION.to_string();
    if prev_schema.as_deref() != Some(current_schema.as_str()) {
        // Mark existing project fingerprints as needing fresh v2 re-analysis on next freshness check
        let _ = conn.execute("UPDATE projects SET input_fingerprint = NULL", []);
    }

    for (k, v) in [
        ("schema_version", current_schema.as_str()),
        ("engine_version", ENGINE_VERSION),
        ("java_grammar_version", JAVA_GRAMMAR_VERSION),
        ("cobol_adapter_version", COBOL_ADAPTER_VERSION),
    ] {
        conn.execute(
            "INSERT INTO schema_meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )?;
    }

    Ok(())
}

pub fn read_schema_meta(db_path: &Path) -> SqlResult<Vec<(String, String)>> {
    let conn = open_connection(db_path)?;
    let mut stmt = conn.prepare("SELECT key, value FROM schema_meta ORDER BY key ASC")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

fn collect_env_languages(conn: &Connection, env_id: i64) -> Vec<String> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT DISTINCT primary_language, wsdl_files_count, xml_files_count, cobol_files_count
         FROM projects WHERE environment_id = ?1",
    ) else {
        return Vec::new();
    };

    let mut langs = Vec::new();
    if let Ok(rows) = stmt.query_map(params![env_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3).unwrap_or(0),
        ))
    }) {
        for row in rows.flatten() {
            if !langs.contains(&row.0) {
                langs.push(row.0);
            }
            if row.3 > 0 && !langs.contains(&"cobol".to_string()) {
                langs.push("cobol".to_string());
            }
            if row.1 > 0 && !langs.contains(&"wsdl".to_string()) {
                langs.push("wsdl".to_string());
            } else if row.2 > 0 && !langs.contains(&"xml".to_string()) {
                langs.push("xml".to_string());
            }
        }
    }
    langs
}

pub fn list_environments(db_path: &Path) -> SqlResult<Vec<EnvironmentRecord>> {
    let conn = open_connection(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT e.id, e.name, e.description, e.color, e.icon, e.updated_at_ms,
                COUNT(p.id) as proj_count,
                COALESCE(SUM(p.classes_count), 0) as total_classes
         FROM environments e
         LEFT JOIN projects p ON p.environment_id = e.id
         GROUP BY e.id
         ORDER BY e.updated_at_ms DESC, e.name ASC",
    )?;

    let mut records: Vec<EnvironmentRecord> = stmt
        .query_map([], |row| {
            Ok(EnvironmentRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                color: row.get(3)?,
                icon: row.get(4)?,
                languages: Vec::new(),
                updated_at_ms: row.get::<_, i64>(5)? as u64,
                projects_count: row.get::<_, i64>(6)? as usize,
                total_classes: row.get::<_, i64>(7)? as usize,
            })
        })?
        .collect::<SqlResult<Vec<_>>>()?;

    for rec in &mut records {
        rec.languages = collect_env_languages(&conn, rec.id);
    }

    Ok(records)
}

pub fn create_environment(
    db_path: &Path,
    name: &str,
    description: &str,
    color: &str,
    icon: &str,
    now_ms: u64,
) -> SqlResult<EnvironmentRecord> {
    let conn = open_connection(db_path)?;
    conn.execute(
        "INSERT INTO environments (name, description, color, icon, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![name.trim(), description.trim(), color.trim(), icon.trim(), now_ms as i64],
    )?;
    let id = conn.last_insert_rowid();
    Ok(EnvironmentRecord {
        id,
        name: name.trim().to_string(),
        description: description.trim().to_string(),
        color: color.trim().to_string(),
        icon: icon.trim().to_string(),
        languages: Vec::new(),
        projects_count: 0,
        total_classes: 0,
        updated_at_ms: now_ms,
    })
}

pub fn delete_environment(db_path: &Path, env_id: i64) -> SqlResult<()> {
    let conn = open_connection(db_path)?;
    conn.execute("DELETE FROM environments WHERE id = ?1", params![env_id])?;
    Ok(())
}

pub fn get_environment(db_path: &Path, env_id: i64) -> SqlResult<EnvironmentRecord> {
    let conn = open_connection(db_path)?;
    get_environment_on(&conn, env_id)
}

pub(crate) fn index_revision_on(conn: &Connection, env_id: i64) -> SqlResult<i64> {
    conn.query_row("SELECT index_revision FROM environments WHERE id = ?1", params![env_id], |row| row.get(0))
}

pub(crate) fn advance_index_revision_on(conn: &Connection, env_id: i64) -> SqlResult<()> {
    conn.execute("UPDATE environments SET index_revision = index_revision + 1 WHERE id = ?1", params![env_id])?;
    Ok(())
}

pub(crate) fn get_environment_on(conn: &Connection, env_id: i64) -> SqlResult<EnvironmentRecord> {
    let mut rec = conn.query_row(
        "SELECT e.id, e.name, e.description, e.color, e.icon, e.updated_at_ms,
                COUNT(p.id), COALESCE(SUM(p.classes_count), 0)
         FROM environments e
         LEFT JOIN projects p ON p.environment_id = e.id
         WHERE e.id = ?1
         GROUP BY e.id",
        params![env_id],
        |row| {
            Ok(EnvironmentRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                color: row.get(3)?,
                icon: row.get(4)?,
                languages: Vec::new(),
                updated_at_ms: row.get::<_, i64>(5)? as u64,
                projects_count: row.get::<_, i64>(6)? as usize,
                total_classes: row.get::<_, i64>(7)? as usize,
            })
        },
    )?;
    rec.languages = collect_env_languages(conn, env_id);
    Ok(rec)
}

pub struct ProjectArtifactsPayload<'a> {
    pub inventory: &'a [FileInventoryEntry],
    pub diagnostics: &'a [AnalysisDiagnostic],
    pub config_beans: &'a [ConfigBeanBinding],
}

pub fn upsert_project_and_symbols(
    db_path: &Path,
    project: &ProjectRecord,
    raw_symbols: &[SymbolRecord],
    input_fingerprint: Option<&str>,
) -> SqlResult<ProjectRecord> {
    upsert_project_symbols_and_artifacts(
        db_path,
        project,
        raw_symbols,
        input_fingerprint,
        ProjectArtifactsPayload {
            inventory: &[],
            diagnostics: &[],
            config_beans: &[],
        },
    )
}

pub fn upsert_project_symbols_and_artifacts(
    db_path: &Path,
    project: &ProjectRecord,
    raw_symbols: &[SymbolRecord],
    input_fingerprint: Option<&str>,
    artifacts: ProjectArtifactsPayload<'_>,
) -> SqlResult<ProjectRecord> {
    let mut conn = open_connection(db_path)?;
    let tx = conn.transaction()?;
    let saved = upsert_project_symbols_and_artifacts_on(&tx, project, raw_symbols, input_fingerprint, artifacts)?;
    tx.commit()?;
    Ok(saved)
}

pub(crate) fn upsert_project_symbols_and_artifacts_on(
    tx: &Connection,
    project: &ProjectRecord,
    raw_symbols: &[SymbolRecord],
    input_fingerprint: Option<&str>,
    artifacts: ProjectArtifactsPayload<'_>,
) -> SqlResult<ProjectRecord> {
    upsert_project_symbols_and_artifacts_cancellable_on(tx, project, raw_symbols, input_fingerprint, artifacts, &|| false)
}

fn check_cancelled(cancelled: &dyn Fn() -> bool) -> SqlResult<()> {
    if cancelled() { Err(rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_INTERRUPT), Some("Análise cancelada antes da publicação".into()))) } else { Ok(()) }
}

pub(crate) fn upsert_project_symbols_and_artifacts_cancellable_on(
    tx: &Connection,
    project: &ProjectRecord,
    raw_symbols: &[SymbolRecord],
    input_fingerprint: Option<&str>,
    artifacts: ProjectArtifactsPayload<'_>,
    cancelled: &dyn Fn() -> bool,
) -> SqlResult<ProjectRecord> {
    check_cancelled(cancelled)?;

    let deps_json = serde_json::to_string(&project.dependencies).unwrap_or_else(|_| "[]".into());
    let tech_json = serde_json::to_string(&project.technologies).unwrap_or_else(|_| "[]".into());
    let modules_json = serde_json::to_string(&project.modules).unwrap_or_else(|_| "[]".into());
    let coverage_json = serde_json::to_string(&project.coverage).unwrap_or_else(|_| "{}".into());

    tx.execute(
        "INSERT INTO projects (
            environment_id, name, root_path, primary_language, language_version, build_system,
            technologies_json, group_id, artifact_id, dependencies_json,
            java_files_count, xml_files_count, wsdl_files_count,
            cobol_files_count, web_files_count, modules_json, coverage_json,
            classes_count, methods_count, entrypoints_count,
            last_indexed_ms, scan_duration_ms, artifact_version
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)
        ON CONFLICT(environment_id, root_path) DO UPDATE SET
            name = excluded.name,
            primary_language = excluded.primary_language,
            language_version = excluded.language_version,
            build_system = excluded.build_system,
            technologies_json = excluded.technologies_json,
            group_id = excluded.group_id,
            artifact_id = excluded.artifact_id,
            artifact_version = excluded.artifact_version,
            dependencies_json = excluded.dependencies_json,
            java_files_count = excluded.java_files_count,
            xml_files_count = excluded.xml_files_count,
            wsdl_files_count = excluded.wsdl_files_count,
            cobol_files_count = excluded.cobol_files_count,
            web_files_count = excluded.web_files_count,
            modules_json = excluded.modules_json,
            coverage_json = excluded.coverage_json,
            classes_count = excluded.classes_count,
            methods_count = excluded.methods_count,
            entrypoints_count = excluded.entrypoints_count,
            last_indexed_ms = excluded.last_indexed_ms,
            scan_duration_ms = excluded.scan_duration_ms",
        params![
            project.environment_id,
            project.name,
            project.root_path,
            project.primary_language,
            project.language_version,
            project.build_system,
            tech_json,
            project.group_id,
            project.artifact_id,
            deps_json,
            project.java_files_count as i64,
            project.xml_files_count as i64,
            project.wsdl_files_count as i64,
            project.cobol_files_count as i64,
            project.web_files_count as i64,
            modules_json,
            coverage_json,
            project.classes_count as i64,
            project.methods_count as i64,
            project.entrypoints_count as i64,
            project.last_indexed_ms as i64,
            project.scan_duration_ms as i64,
            project.artifact_version,
        ],
    )?;

    let project_id: i64 = tx.query_row(
        "SELECT id FROM projects WHERE environment_id = ?1 AND root_path = ?2",
        params![project.environment_id, project.root_path],
        |row| row.get(0),
    )?;

    tx.execute(
        "UPDATE projects SET input_fingerprint = ?1 WHERE id = ?2",
        params![input_fingerprint, project_id],
    )?;

    tx.execute(
        "UPDATE environments SET updated_at_ms = ?1 WHERE id = ?2",
        params![project.last_indexed_ms as i64, project.environment_id],
    )?;

    tx.execute("DELETE FROM symbols WHERE project_id = ?1", params![project_id])?;
    tx.execute("DELETE FROM project_diagnostics WHERE project_id = ?1", params![project_id])?;
    tx.execute("DELETE FROM file_inventory WHERE project_id = ?1", params![project_id])?;
    tx.execute("DELETE FROM config_beans WHERE project_id = ?1", params![project_id])?;

    {
        let mut sym_stmt = tx.prepare(
            "INSERT INTO symbols (
                id, environment_id, project_id, language, module_name, qualified_name, enclosing_symbol_id,
                package_name, name, kind, stereotype, modifiers_json, annotations_json,
                superclass, implements_json, imports_json, file_path, start_line, end_line,
                start_column, end_column, parse_status, fields_json, methods_json, source_facts_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
        )?;

        let scope_prefix = format!("p{project_id}::");
        for sym in raw_symbols {
            check_cancelled(cancelled)?;
            let scoped_id = if sym.id.starts_with(&scope_prefix) {
                sym.id.clone()
            } else {
                format!("{scope_prefix}{}", sym.id)
            };
            let scoped_enclosing = sym.enclosing_symbol_id.as_ref().map(|enc| {
                if enc.starts_with(&scope_prefix) {
                    enc.clone()
                } else {
                    format!("{scope_prefix}{enc}")
                }
            });
            let mut scoped_methods = sym.methods.clone();
            for m in &mut scoped_methods {
                if !m.id.starts_with(&scope_prefix) {
                    m.id = format!("{scope_prefix}{}", m.id);
                }
            }

            let modifiers_json = serde_json::to_string(&sym.modifiers).unwrap_or_else(|_| "[]".into());
            let annotations_json = serde_json::to_string(&sym.annotations).unwrap_or_else(|_| "[]".into());
            let implements_json = serde_json::to_string(&sym.implements).unwrap_or_else(|_| "[]".into());
            let imports_json = serde_json::to_string(&sym.imports).unwrap_or_else(|_| "[]".into());
            let fields_json = serde_json::to_string(&sym.fields).unwrap_or_else(|_| "[]".into());
            let methods_json = serde_json::to_string(&scoped_methods).unwrap_or_else(|_| "[]".into());
            let qname = if sym.qualified_name.is_empty() {
                if sym.package_name.is_empty() {
                    sym.name.clone()
                } else {
                    format!("{}.{}", sym.package_name, sym.name)
                }
            } else {
                sym.qualified_name.clone()
            };

            sym_stmt.execute(params![
                scoped_id,
                project.environment_id,
                project_id,
                sym.language,
                sym.module_name,
                qname,
                scoped_enclosing,
                sym.package_name,
                sym.name,
                sym.kind,
                sym.stereotype,
                modifiers_json,
                annotations_json,
                sym.superclass,
                implements_json,
                imports_json,
                sym.file_path,
                sym.start_line as i64,
                sym.end_line as i64,
                sym.start_column as i64,
                sym.end_column as i64,
                sym.parse_status,
                fields_json,
                methods_json,
                serde_json::to_string(&sym.source_facts).unwrap_or_else(|_| "[]".into()),
            ])?;
        }
    }

    if !artifacts.diagnostics.is_empty() {
        let mut diag_stmt = tx.prepare(
            "INSERT INTO project_diagnostics (
                environment_id, project_id, severity, code, file_path, line, column_num, message
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;
        for d in artifacts.diagnostics {
            check_cancelled(cancelled)?;
            diag_stmt.execute(params![
                project.environment_id,
                project_id,
                d.severity,
                d.code,
                d.file_path,
                d.line as i64,
                d.column as i64,
                d.message,
            ])?;
        }
    }

    if !artifacts.inventory.is_empty() {
        let mut inv_stmt = tx.prepare(
            "INSERT INTO file_inventory (
                project_id, file_path, relative_path, language, status, encoding, reason, lines_count
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;
        for item in artifacts.inventory {
            check_cancelled(cancelled)?;
            inv_stmt.execute(params![
                project_id,
                item.file_path,
                item.relative_path,
                item.language,
                item.status,
                item.encoding,
                item.reason,
                item.lines_count as i64,
            ])?;
        }
    }

    if !artifacts.config_beans.is_empty() {
        let mut bean_stmt = tx.prepare(
            "INSERT INTO config_beans (
                environment_id, project_id, bean_id, class_name, bean_json
            ) VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        for bean in artifacts.config_beans {
            check_cancelled(cancelled)?;
            let bean_json = serde_json::to_string(bean).unwrap_or_else(|_| "{}".into());
            bean_stmt.execute(params![
                project.environment_id,
                project_id,
                bean.id,
                bean.class_name,
                bean_json,
            ])?;
        }
    }

    let mut saved = project.clone();
    saved.id = project_id;
    Ok(saved)
}

pub fn update_project_coverage(
    db_path: &Path,
    project_id: i64,
    coverage: &OperationalCoverage,
) -> SqlResult<()> {
    let conn = open_connection(db_path)?;
    update_project_coverage_on(&conn, project_id, coverage)
}

pub(crate) fn update_project_coverage_on(conn: &Connection, project_id: i64, coverage: &OperationalCoverage) -> SqlResult<()> {
    let json = serde_json::to_string(coverage).unwrap_or_else(|_| "{}".into());
    conn.execute(
        "UPDATE projects SET coverage_json = ?1 WHERE id = ?2",
        params![json, project_id],
    )?;
    Ok(())
}

pub fn project_fingerprint(db_path: &Path, project_id: i64) -> SqlResult<Option<String>> {
    let conn = open_connection(db_path)?;
    conn.query_row(
        "SELECT input_fingerprint FROM projects WHERE id = ?1",
        params![project_id],
        |row| row.get(0),
    )
}

pub fn replace_environment_edges(
    db_path: &Path,
    env_id: i64,
    edges: &[EdgeRecord],
) -> SqlResult<()> {
    replace_environment_edges_and_occurrences(db_path, env_id, edges, &[])
}

pub fn replace_environment_edges_and_occurrences(
    db_path: &Path,
    env_id: i64,
    edges: &[EdgeRecord],
    occurrences: &[RelationOccurrence],
) -> SqlResult<()> {
    let mut conn = open_connection(db_path)?;
    let tx = conn.transaction()?;
    replace_environment_edges_and_occurrences_on(&tx, env_id, edges, occurrences)?;
    tx.commit()
}

pub(crate) fn replace_environment_edges_and_occurrences_on(
    tx: &Connection,
    env_id: i64,
    edges: &[EdgeRecord],
    occurrences: &[RelationOccurrence],
) -> SqlResult<()> {
    replace_environment_edges_and_occurrences_cancellable_on(tx, env_id, edges, occurrences, &|| false)
}

pub(crate) fn replace_environment_edges_and_occurrences_cancellable_on(
    tx: &Connection, env_id: i64, edges: &[EdgeRecord], occurrences: &[RelationOccurrence], cancelled: &dyn Fn() -> bool,
) -> SqlResult<()> {
    check_cancelled(cancelled)?;
    tx.execute("DELETE FROM edges WHERE environment_id = ?1", params![env_id])?;
    tx.execute(
        "DELETE FROM relation_occurrences WHERE environment_id = ?1",
        params![env_id],
    )?;
    {
        let mut stmt = tx.prepare(
            "INSERT INTO edges (
                environment_id, source_id, target_id, source_method, target_method,
                source_callable_id, target_callable_id, edge_kind, label,
                resolution_state, evidence_kind, evidences_json, occurrence_count, runtime_dependent
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        )?;
        for e in edges {
            check_cancelled(cancelled)?;
            let res_str = serde_json::to_string(&e.resolution_state)
                .unwrap_or_else(|_| "\"resolved_statically\"".into())
                .trim_matches('"')
                .to_string();
            let ev_kind_str = serde_json::to_string(&e.evidence_kind)
                .unwrap_or_else(|_| "\"static_deduction\"".into())
                .trim_matches('"')
                .to_string();
            let evidences_json =
                serde_json::to_string(&e.evidences).unwrap_or_else(|_| "[]".into());

            stmt.execute(params![
                env_id,
                e.source_id,
                e.target_id,
                e.source_method,
                e.target_method,
                e.source_callable_id,
                e.target_callable_id,
                e.edge_kind,
                e.label,
                res_str,
                ev_kind_str,
                evidences_json,
                e.occurrence_count as i64,
                i64::from(e.runtime_dependent),
            ])?;
        }
    }

    if !occurrences.is_empty() {
        let mut occ_stmt = tx.prepare(
            "INSERT OR REPLACE INTO relation_occurrences (
                id, environment_id, project_id, source_symbol_id, relation_kind, resolution_state, occurrence_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )?;
        for occ in occurrences {
            check_cancelled(cancelled)?;
            let res_str = serde_json::to_string(&occ.resolution_state)
                .unwrap_or_else(|_| "\"unresolved\"".into())
                .trim_matches('"')
                .to_string();
            let json = serde_json::to_string(occ).unwrap_or_else(|_| "{}".into());
            occ_stmt.execute(params![
                occ.id,
                env_id,
                occ.project_id,
                occ.source_symbol_id,
                occ.relation_kind,
                res_str,
                json,
            ])?;
        }
    }

    Ok(())
}

pub fn list_projects_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<ProjectRecord>> {
    let conn = open_connection(db_path)?;
    list_projects_for_env_on(&conn, env_id)
}

pub(crate) fn list_projects_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<ProjectRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, environment_id, name, root_path, primary_language, language_version, build_system,
                technologies_json, group_id, artifact_id, dependencies_json,
                java_files_count, xml_files_count, wsdl_files_count,
                cobol_files_count, web_files_count, modules_json, coverage_json,
                classes_count, methods_count, entrypoints_count,
                last_indexed_ms, scan_duration_ms, artifact_version
         FROM projects
         WHERE environment_id = ?1
         ORDER BY name ASC",
    )?;

    let rows = stmt.query_map(params![env_id], |row| {
        let tech_str: String = row.get(7)?;
        let deps_str: String = row.get(10)?;
        let modules_str: String = row.get(16).unwrap_or_else(|_| "[]".into());
        let coverage_str: String = row.get(17).unwrap_or_else(|_| "{}".into());

        let technologies: Vec<String> = serde_json::from_str(&tech_str).unwrap_or_default();
        let dependencies: Vec<MavenDependency> =
            serde_json::from_str(&deps_str).unwrap_or_default();
        let modules: Vec<String> = serde_json::from_str(&modules_str).unwrap_or_default();
        let mut coverage: OperationalCoverage =
            serde_json::from_str(&coverage_str).unwrap_or_default();
        // Older indexes counted dependencies not matched to loaded projects as "missing".
        // Local dependency availability was not actually checked.
        if let Some(legacy_count) = coverage.missing_dependencies.take() {
            if coverage.dependencies_without_workspace_match == 0 {
                coverage.dependencies_without_workspace_match = legacy_count;
            }
        }

        Ok(ProjectRecord {
            id: row.get(0)?,
            environment_id: row.get(1)?,
            name: row.get(2)?,
            root_path: row.get(3)?,
            primary_language: row.get(4)?,
            language_version: row.get(5)?,
            build_system: row.get(6)?,
            technologies,
            group_id: row.get(8)?,
            artifact_id: row.get(9)?,
            artifact_version: row.get(23)?,
            dependencies,
            java_files_count: row.get::<_, i64>(11)? as usize,
            xml_files_count: row.get::<_, i64>(12)? as usize,
            wsdl_files_count: row.get::<_, i64>(13)? as usize,
            cobol_files_count: row.get::<_, i64>(14).unwrap_or(0) as usize,
            web_files_count: row.get::<_, i64>(15).unwrap_or(0) as usize,
            modules,
            coverage,
            classes_count: row.get::<_, i64>(18)? as usize,
            methods_count: row.get::<_, i64>(19)? as usize,
            entrypoints_count: row.get::<_, i64>(20)? as usize,
            last_indexed_ms: row.get::<_, i64>(21)? as u64,
            scan_duration_ms: row.get::<_, i64>(22)? as u64,
        })
    })?;

    rows.collect()
}

pub fn delete_project(db_path: &Path, project_id: i64) -> SqlResult<Option<i64>> {
    let mut conn = open_connection(db_path)?;
    let tx = conn.transaction()?;
    let env = delete_project_on(&tx, project_id)?;
    tx.commit()?;
    Ok(env)
}

pub(crate) fn delete_project_on(conn: &Connection, project_id: i64) -> SqlResult<Option<i64>> {
    let env_id: Option<i64> = conn
        .query_row(
            "SELECT environment_id FROM projects WHERE id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .optional()?;
    conn.execute("DELETE FROM projects WHERE id = ?1", params![project_id])?;
    conn.execute(
        "DELETE FROM relation_occurrences WHERE project_id = ?1",
        params![project_id],
    )?;
    Ok(env_id)
}

pub fn query_symbols_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<SymbolRecord>> {
    let conn = open_connection(db_path)?;
    query_symbols_for_env_on(&conn, env_id)
}

pub fn query_project_inventory_page(
    db_path: &Path, env_id: i64, project_id: i64, status: Option<&str>, offset: usize, limit: usize,
) -> SqlResult<(Vec<FileInventoryEntry>, bool)> {
    let conn = open_connection(db_path)?;
    query_project_inventory_page_on(&conn, env_id, project_id, status, offset, limit)
}

pub(crate) fn query_project_inventory_page_on(
    conn: &Connection, env_id: i64, project_id: i64, status: Option<&str>, offset: usize, limit: usize,
) -> SqlResult<(Vec<FileInventoryEntry>, bool)> {
    let limit = limit.clamp(1, 100);
    let mut stmt = conn.prepare(
        "SELECT i.file_path, i.relative_path, i.language, i.status, i.encoding, i.reason, i.lines_count
         FROM file_inventory i JOIN projects p ON p.id = i.project_id
         WHERE p.environment_id = ?1 AND i.project_id = ?2 AND (?3 IS NULL OR i.status = ?3)
         ORDER BY i.relative_path, i.id LIMIT ?4 OFFSET ?5"
    )?;
    let rows = stmt.query_map(params![env_id, project_id, status, (limit + 1) as i64, offset.min(i64::MAX as usize) as i64], |row| {
        Ok(FileInventoryEntry {
            file_path: row.get(0)?, relative_path: row.get(1)?, language: row.get(2)?,
            status: row.get(3)?, encoding: row.get(4)?, reason: row.get(5)?,
            lines_count: row.get::<_, i64>(6)?.max(0) as usize,
        })
    })?;
    let mut entries = rows.collect::<SqlResult<Vec<_>>>()?;
    let has_more = entries.len() > limit;
    entries.truncate(limit);
    Ok((entries, has_more))
}

pub(crate) fn query_inventory_diagnostics_on(conn: &Connection, env_id: i64, project_id: i64, entries: &[FileInventoryEntry]) -> SqlResult<(Vec<AnalysisDiagnostic>, bool)> {
    let mut stmt = conn.prepare("SELECT severity, code, file_path, line, column_num, message FROM project_diagnostics
        WHERE environment_id=?1 AND project_id=?2 AND file_path=?3 ORDER BY line, id LIMIT 6")?;
    let mut diagnostics = Vec::new();
    let mut truncated = false;
    let mut seen = std::collections::HashSet::new();
    for entry in entries {
        if !seen.insert(&entry.file_path) { continue; }
        let rows = stmt.query_map(params![env_id, project_id, entry.file_path], |row| Ok(AnalysisDiagnostic {
            severity: row.get(0)?, code: row.get(1)?, file_path: row.get(2)?,
            line: row.get::<_, i64>(3)?.max(0) as usize, column: row.get::<_, i64>(4)?.max(0) as usize, message: row.get(5)?,
        }))?;
        let mut per_file = rows.collect::<SqlResult<Vec<_>>>()?;
        if per_file.len() > 5 { truncated = true; per_file.truncate(5); }
        diagnostics.extend(per_file);
    }
    Ok((diagnostics, truncated))
}

pub(crate) fn query_file_diagnostics_on(conn: &Connection, env_id: i64, project_id: i64, file_path: &str, offset: usize, limit: usize) -> SqlResult<(Vec<AnalysisDiagnostic>, bool)> {
    let limit = limit.clamp(1, 100);
    let mut stmt = conn.prepare("SELECT severity, code, file_path, line, column_num, message FROM project_diagnostics
        WHERE environment_id=?1 AND project_id=?2 AND file_path=?3 ORDER BY line, id LIMIT ?4 OFFSET ?5")?;
    let rows = stmt.query_map(params![env_id, project_id, file_path, (limit + 1) as i64, offset.min(i64::MAX as usize) as i64], |row| Ok(AnalysisDiagnostic {
        severity: row.get(0)?, code: row.get(1)?, file_path: row.get(2)?,
        line: row.get::<_, i64>(3)?.max(0) as usize, column: row.get::<_, i64>(4)?.max(0) as usize, message: row.get(5)?,
    }))?;
    let mut diagnostics = rows.collect::<SqlResult<Vec<_>>>()?;
    let has_more = diagnostics.len() > limit;
    diagnostics.truncate(limit);
    Ok((diagnostics, has_more))
}

pub(crate) fn query_symbols_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<SymbolRecord>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.project_id, p.name, s.language, s.module_name, s.qualified_name, s.enclosing_symbol_id,
                s.package_name, s.name, s.kind, s.stereotype, s.modifiers_json, s.annotations_json,
                s.superclass, s.implements_json, s.imports_json, s.file_path,
                s.start_line, s.end_line, s.start_column, s.end_column, s.parse_status,
                s.fields_json, s.methods_json, s.source_facts_json
         FROM symbols s
         JOIN projects p ON p.id = s.project_id
         WHERE s.environment_id = ?1
         ORDER BY s.name ASC",
    )?;

    let rows = stmt.query_map(params![env_id], |row| {
        let modifiers_str: String = row.get(11).unwrap_or_else(|_| "[]".into());
        let annotations_str: String = row.get(12).unwrap_or_else(|_| "[]".into());
        let implements_str: String = row.get(14)?;
        let imports_str: String = row.get(15)?;
        let fields_str: String = row.get(22)?;
        let methods_str: String = row.get(23)?;

        Ok(SymbolRecord {
            id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            language: row.get::<_, String>(3).unwrap_or_else(|_| "java".into()),
            module_name: row.get(4).unwrap_or(None),
            qualified_name: row.get::<_, String>(5).unwrap_or_default(),
            enclosing_symbol_id: row.get(6).unwrap_or(None),
            package_name: row.get(7)?,
            name: row.get(8)?,
            kind: row.get(9)?,
            stereotype: row.get(10)?,
            modifiers: serde_json::from_str(&modifiers_str).unwrap_or_default(),
            annotations: serde_json::from_str(&annotations_str).unwrap_or_default(),
            superclass: row.get(13)?,
            implements: serde_json::from_str(&implements_str).unwrap_or_default(),
            imports: serde_json::from_str(&imports_str).unwrap_or_default(),
            source_facts: serde_json::from_str(&row.get::<_, String>(24)?).unwrap_or_default(),
            file_path: row.get(16)?,
            start_line: row.get::<_, i64>(17)? as usize,
            end_line: row.get::<_, i64>(18)? as usize,
            start_column: row.get::<_, i64>(19).unwrap_or(0) as usize,
            end_column: row.get::<_, i64>(20).unwrap_or(0) as usize,
            parse_status: row
                .get::<_, String>(21)
                .unwrap_or_else(|_| "complete".into()),
            fields: serde_json::from_str(&fields_str).unwrap_or_default(),
            methods: serde_json::from_str(&methods_str).unwrap_or_default(),
        })
    })?;

    rows.collect()
}

pub fn query_edges_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<EdgeRecord>> {
    let conn = open_connection(db_path)?;
    query_edges_for_env_on(&conn, env_id)
}

pub(crate) fn query_edges_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<EdgeRecord>> {
    query_edges_on(conn, env_id, None, true)
}

pub(crate) fn query_edges_compact_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<EdgeRecord>> {
    query_edges_on(conn, env_id, None, false)
}

pub fn query_edges_for_symbol(db_path: &Path, env_id: i64, symbol_id: &str) -> SqlResult<Vec<EdgeRecord>> {
    let conn = open_connection(db_path)?;
    query_edges_for_symbol_on(&conn, env_id, symbol_id)
}

pub(crate) fn query_edges_for_symbol_on(conn: &Connection, env_id: i64, symbol_id: &str) -> SqlResult<Vec<EdgeRecord>> {
    query_edges_on(conn, env_id, Some(symbol_id), true)
}

fn query_edges_on(conn: &Connection, env_id: i64, source_id: Option<&str>, include_evidence: bool) -> SqlResult<Vec<EdgeRecord>> {
    let evidence_column = if include_evidence { "evidences_json" } else { "'[]'" };
    let predicate = if source_id.is_some() { "source_id = ?2" } else { "?2 IS NULL" };
    let query = format!("SELECT source_id, target_id, source_method, target_method,
                source_callable_id, target_callable_id, edge_kind, label,
                resolution_state, evidence_kind, {evidence_column}, occurrence_count, runtime_dependent
         FROM edges
         WHERE environment_id = ?1 AND ({predicate})");
    let mut stmt = conn.prepare(&query)?;
    let rows = stmt.query_map(params![env_id, source_id], |row| {
        let res_raw: String = row
            .get(8)
            .unwrap_or_else(|_| "resolved_statically".into());
        let ev_kind_raw: String = row.get(9).unwrap_or_else(|_| "static_deduction".into());
        let evidences_raw: String = row.get(10).unwrap_or_else(|_| "[]".into());

        let resolution_state: ResolutionState =
            serde_json::from_str(&format!("\"{res_raw}\"")).unwrap_or_default();
        let evidence_kind: EvidenceKind =
            serde_json::from_str(&format!("\"{ev_kind_raw}\"")).unwrap_or_default();
        let evidences: Vec<EvidenceItem> =
            serde_json::from_str(&evidences_raw).unwrap_or_default();

        Ok(EdgeRecord {
            source_id: row.get(0)?,
            target_id: row.get(1)?,
            source_method: row.get(2)?,
            target_method: row.get(3)?,
            source_callable_id: row.get(4).unwrap_or(None),
            target_callable_id: row.get(5).unwrap_or(None),
            edge_kind: row.get(6)?,
            label: row.get(7)?,
            resolution_state,
            evidence_kind,
            evidences,
            occurrence_count: row.get::<_, i64>(11).unwrap_or(1) as usize,
            runtime_dependent: row.get::<_, i64>(12).unwrap_or(0) != 0,
        })
    })?;
    rows.collect()
}

pub fn query_occurrences_for_env(
    db_path: &Path,
    env_id: i64,
) -> SqlResult<Vec<RelationOccurrence>> {
    let conn = open_connection(db_path)?;
    query_occurrences_for_env_on(&conn, env_id)
}

pub(crate) fn query_occurrences_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<RelationOccurrence>> {
    query_occurrences_on(conn, env_id, true)
}

pub(crate) fn query_occurrences_compact_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<RelationOccurrence>> {
    query_occurrences_on(conn, env_id, false)
}

fn query_occurrences_on(conn: &Connection, env_id: i64, include_evidence: bool) -> SqlResult<Vec<RelationOccurrence>> {
    let query = if include_evidence {
        "SELECT occurrence_json FROM relation_occurrences WHERE environment_id = ?1"
    } else {
        "SELECT CASE WHEN json_valid(occurrence_json) THEN json_set(occurrence_json, '$.evidences', json('[]')) ELSE occurrence_json END FROM relation_occurrences WHERE environment_id = ?1"
    };
    let mut stmt = conn.prepare(query)?;
    let rows = stmt.query_map(params![env_id], |row| {
        let s: String = row.get(0)?;
        Ok(serde_json::from_str::<RelationOccurrence>(&s).ok())
    })?;
    Ok(rows.flatten().flatten().collect())
}

pub fn query_occurrences_for_symbol(db_path: &Path, env_id: i64, symbol_id: &str) -> SqlResult<Vec<RelationOccurrence>> {
    let conn = open_connection(db_path)?;
    query_occurrences_for_symbol_on(&conn, env_id, symbol_id)
}

pub(crate) fn query_occurrences_for_symbol_on(conn: &Connection, env_id: i64, symbol_id: &str) -> SqlResult<Vec<RelationOccurrence>> {
    let mut stmt = conn.prepare("SELECT occurrence_json FROM relation_occurrences WHERE environment_id = ?1 AND source_symbol_id = ?2")?;
    let rows = stmt.query_map(params![env_id, symbol_id], |row| {
        let s: String = row.get(0)?;
        Ok(serde_json::from_str::<RelationOccurrence>(&s).ok())
    })?;
    Ok(rows.flatten().flatten().collect())
}

pub(crate) fn query_callable_occurrences_page_on(conn: &Connection, env_id: i64, symbol_id: &str, callable_id: &str, offset: usize, limit: usize) -> SqlResult<(Vec<RelationOccurrence>, bool)> {
    let limit = limit.clamp(1, 100);
    let mut stmt = conn.prepare("SELECT occurrence_json FROM relation_occurrences
        WHERE environment_id=?1 AND source_symbol_id=?2 AND json_extract(occurrence_json, '$.sourceCallableId')=?3
        ORDER BY id LIMIT ?4 OFFSET ?5")?;
    let rows = stmt.query_map(params![env_id, symbol_id, callable_id, (limit + 1) as i64, offset.min(i64::MAX as usize) as i64], |row| {
        let json: String = row.get(0)?;
        serde_json::from_str(&json).map_err(|error| rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(error)))
    })?;
    let mut items = rows.collect::<SqlResult<Vec<_>>>()?;
    let has_more = items.len() > limit;
    items.truncate(limit);
    Ok((items, has_more))
}

pub fn query_diagnostics_for_env(
    db_path: &Path,
    env_id: i64,
) -> SqlResult<Vec<AnalysisDiagnostic>> {
    let conn = open_connection(db_path)?;
    query_diagnostics_for_env_on(&conn, env_id)
}

pub(crate) fn query_diagnostics_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<AnalysisDiagnostic>> {
    let mut stmt = conn.prepare(
        "SELECT severity, code, file_path, line, column_num, message
         FROM project_diagnostics
         WHERE environment_id = ?1
         ORDER BY file_path ASC, line ASC",
    )?;
    let rows = stmt.query_map(params![env_id], |row| {
        Ok(AnalysisDiagnostic {
            severity: row.get(0)?,
            code: row.get(1)?,
            file_path: row.get(2)?,
            line: row.get::<_, i64>(3)? as usize,
            column: row.get::<_, i64>(4)? as usize,
            message: row.get(5)?,
        })
    })?;
    rows.collect()
}

pub fn query_config_beans_for_env(
    db_path: &Path,
    env_id: i64,
) -> SqlResult<Vec<ConfigBeanBinding>> {
    let conn = open_connection(db_path)?;
    query_config_beans_for_env_on(&conn, env_id)
}

pub(crate) fn query_config_beans_for_env_on(conn: &Connection, env_id: i64) -> SqlResult<Vec<ConfigBeanBinding>> {
    let mut stmt = conn.prepare(
        "SELECT bean_json FROM config_beans WHERE environment_id = ?1",
    )?;
    let rows = stmt.query_map(params![env_id], |row| {
        let s: String = row.get(0)?;
        Ok(serde_json::from_str::<ConfigBeanBinding>(&s).ok())
    })?;
    Ok(rows.flatten().flatten().collect())
}

pub fn get_storage_stats(db_path: &Path) -> SqlResult<StorageStats> {
    let conn = open_connection(db_path)?;
    let environments_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM environments", [], |r| r.get(0))?;
    let projects_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0))?;
    let symbols_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM symbols", [], |r| r.get(0))?;
    let db_size_bytes = std::fs::metadata(db_path).map(|m| m.len()).unwrap_or(0);

    Ok(StorageStats {
        db_path: db_path.to_string_lossy().to_string(),
        db_size_bytes,
        environments_count: environments_count as usize,
        projects_count: projects_count as usize,
        symbols_count: symbols_count as usize,
    })
}

pub fn vacuum_database(db_path: &Path) -> SqlResult<StorageStats> {
    let conn = open_connection(db_path)?;
    conn.execute_batch("VACUUM;")?;
    drop(conn);
    get_storage_stats(db_path)
}
