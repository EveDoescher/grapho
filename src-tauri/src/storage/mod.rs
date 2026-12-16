use crate::models::{
    EdgeRecord, EnvironmentRecord, MavenDependency, ProjectRecord, StorageStats, SymbolRecord,
};
use rusqlite::{params, Connection, Result as SqlResult};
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
        CREATE TABLE IF NOT EXISTS environments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            color TEXT NOT NULL DEFAULT 'violet',
            icon TEXT NOT NULL DEFAULT 'layers',
            updated_at_ms INTEGER NOT NULL DEFAULT 0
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
            dependencies_json TEXT NOT NULL DEFAULT '[]',
            java_files_count INTEGER NOT NULL DEFAULT 0,
            xml_files_count INTEGER NOT NULL DEFAULT 0,
            wsdl_files_count INTEGER NOT NULL DEFAULT 0,
            classes_count INTEGER NOT NULL DEFAULT 0,
            methods_count INTEGER NOT NULL DEFAULT 0,
            entrypoints_count INTEGER NOT NULL DEFAULT 0,
            last_indexed_ms INTEGER NOT NULL DEFAULT 0,
            scan_duration_ms INTEGER NOT NULL DEFAULT 0,
            UNIQUE(environment_id, root_path),
            FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS symbols (
            id TEXT PRIMARY KEY,
            environment_id INTEGER NOT NULL,
            project_id INTEGER NOT NULL,
            package_name TEXT NOT NULL,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            stereotype TEXT NOT NULL,
            superclass TEXT,
            implements_json TEXT NOT NULL DEFAULT '[]',
            imports_json TEXT NOT NULL DEFAULT '[]',
            file_path TEXT NOT NULL,
            start_line INTEGER NOT NULL,
            end_line INTEGER NOT NULL,
            fields_json TEXT NOT NULL DEFAULT '[]',
            methods_json TEXT NOT NULL DEFAULT '[]',
            FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS edges (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            environment_id INTEGER NOT NULL,
            source_id TEXT NOT NULL,
            target_id TEXT NOT NULL,
            source_method TEXT,
            target_method TEXT,
            edge_kind TEXT NOT NULL,
            label TEXT,
            FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_projects_env ON projects(environment_id);
        CREATE INDEX IF NOT EXISTS idx_symbols_env ON symbols(environment_id);
        CREATE INDEX IF NOT EXISTS idx_symbols_proj ON symbols(project_id);
        CREATE INDEX IF NOT EXISTS idx_edges_env ON edges(environment_id);
        ",
    )?;

    // Non-destructive column upgrades for existing workspaces
    ensure_column(&conn, "environments", "color", "TEXT NOT NULL DEFAULT 'violet'");
    ensure_column(&conn, "environments", "icon", "TEXT NOT NULL DEFAULT 'layers'");
    ensure_column(&conn, "projects", "primary_language", "TEXT NOT NULL DEFAULT 'java'");
    ensure_column(&conn, "projects", "language_version", "TEXT");
    ensure_column(&conn, "projects", "build_system", "TEXT");
    ensure_column(&conn, "projects", "technologies_json", "TEXT NOT NULL DEFAULT '[]'");
    ensure_column(&conn, "projects", "input_fingerprint", "TEXT");

    Ok(())
}

fn collect_env_languages(conn: &Connection, env_id: i64) -> Vec<String> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT DISTINCT primary_language, wsdl_files_count, xml_files_count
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
        ))
    }) {
        for row in rows.flatten() {
            if !langs.contains(&row.0) {
                langs.push(row.0);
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
    rec.languages = collect_env_languages(&conn, env_id);
    Ok(rec)
}

pub fn upsert_project_and_symbols(
    db_path: &Path,
    project: &ProjectRecord,
    raw_symbols: &[SymbolRecord],
    input_fingerprint: Option<&str>,
) -> SqlResult<ProjectRecord> {
    let mut conn = open_connection(db_path)?;
    let tx = conn.transaction()?;

    let deps_json = serde_json::to_string(&project.dependencies).unwrap_or_else(|_| "[]".into());
    let tech_json = serde_json::to_string(&project.technologies).unwrap_or_else(|_| "[]".into());

    tx.execute(
        "INSERT INTO projects (
            environment_id, name, root_path, primary_language, language_version, build_system,
            technologies_json, group_id, artifact_id, dependencies_json,
            java_files_count, xml_files_count, wsdl_files_count,
            classes_count, methods_count, entrypoints_count,
            last_indexed_ms, scan_duration_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
        ON CONFLICT(environment_id, root_path) DO UPDATE SET
            name = excluded.name,
            primary_language = excluded.primary_language,
            language_version = excluded.language_version,
            build_system = excluded.build_system,
            technologies_json = excluded.technologies_json,
            group_id = excluded.group_id,
            artifact_id = excluded.artifact_id,
            dependencies_json = excluded.dependencies_json,
            java_files_count = excluded.java_files_count,
            xml_files_count = excluded.xml_files_count,
            wsdl_files_count = excluded.wsdl_files_count,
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
            project.classes_count as i64,
            project.methods_count as i64,
            project.entrypoints_count as i64,
            project.last_indexed_ms as i64,
            project.scan_duration_ms as i64,
        ],
    )?;

    let project_id: i64 = tx.query_row(
        "SELECT id FROM projects WHERE environment_id = ?1 AND root_path = ?2",
        params![project.environment_id, project.root_path],
        |row| row.get(0),
    )?;

    tx.execute("UPDATE projects SET input_fingerprint = ?1 WHERE id = ?2", params![input_fingerprint, project_id])?;

    tx.execute(
        "UPDATE environments SET updated_at_ms = ?1 WHERE id = ?2",
        params![project.last_indexed_ms as i64, project.environment_id],
    )?;

    tx.execute("DELETE FROM symbols WHERE project_id = ?1", params![project_id])?;

    {
        let mut sym_stmt = tx.prepare(
            "INSERT INTO symbols (
                id, environment_id, project_id, package_name, name, kind, stereotype,
                superclass, implements_json, imports_json, file_path, start_line, end_line,
                fields_json, methods_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        )?;

        for sym in raw_symbols {
            let scoped_id = format!("p{project_id}::{}", sym.id);
            let mut scoped_methods = sym.methods.clone();
            for m in &mut scoped_methods {
                m.id = format!("p{project_id}::{}", m.id);
            }

            let implements_json = serde_json::to_string(&sym.implements).unwrap_or_else(|_| "[]".into());
            let imports_json = serde_json::to_string(&sym.imports).unwrap_or_else(|_| "[]".into());
            let fields_json = serde_json::to_string(&sym.fields).unwrap_or_else(|_| "[]".into());
            let methods_json = serde_json::to_string(&scoped_methods).unwrap_or_else(|_| "[]".into());

            sym_stmt.execute(params![
                scoped_id,
                project.environment_id,
                project_id,
                sym.package_name,
                sym.name,
                sym.kind,
                sym.stereotype,
                sym.superclass,
                implements_json,
                imports_json,
                sym.file_path,
                sym.start_line as i64,
                sym.end_line as i64,
                fields_json,
                methods_json,
            ])?;
        }
    }

    tx.commit()?;

    let mut saved = project.clone();
    saved.id = project_id;
    Ok(saved)
}

pub fn project_fingerprint(db_path: &Path, project_id: i64) -> SqlResult<Option<String>> {
    let conn = open_connection(db_path)?;
    conn.query_row("SELECT input_fingerprint FROM projects WHERE id = ?1", params![project_id], |row| row.get(0))
}

pub fn replace_environment_edges(
    db_path: &Path,
    env_id: i64,
    edges: &[EdgeRecord],
) -> SqlResult<()> {
    let mut conn = open_connection(db_path)?;
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM edges WHERE environment_id = ?1", params![env_id])?;
    {
        let mut stmt = tx.prepare(
            "INSERT INTO edges (environment_id, source_id, target_id, source_method, target_method, edge_kind, label)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )?;
        for e in edges {
            stmt.execute(params![
                env_id,
                e.source_id,
                e.target_id,
                e.source_method,
                e.target_method,
                e.edge_kind,
                e.label,
            ])?;
        }
    }
    tx.commit()
}

pub fn list_projects_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<ProjectRecord>> {
    let conn = open_connection(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT id, environment_id, name, root_path, primary_language, language_version, build_system,
                technologies_json, group_id, artifact_id, dependencies_json,
                java_files_count, xml_files_count, wsdl_files_count,
                classes_count, methods_count, entrypoints_count,
                last_indexed_ms, scan_duration_ms
         FROM projects
         WHERE environment_id = ?1
         ORDER BY name ASC",
    )?;

    let rows = stmt.query_map(params![env_id], |row| {
        let tech_str: String = row.get(7)?;
        let deps_str: String = row.get(10)?;
        let technologies: Vec<String> = serde_json::from_str(&tech_str).unwrap_or_default();
        let dependencies: Vec<MavenDependency> =
            serde_json::from_str(&deps_str).unwrap_or_default();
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
            dependencies,
            java_files_count: row.get::<_, i64>(11)? as usize,
            xml_files_count: row.get::<_, i64>(12)? as usize,
            wsdl_files_count: row.get::<_, i64>(13)? as usize,
            classes_count: row.get::<_, i64>(14)? as usize,
            methods_count: row.get::<_, i64>(15)? as usize,
            entrypoints_count: row.get::<_, i64>(16)? as usize,
            last_indexed_ms: row.get::<_, i64>(17)? as u64,
            scan_duration_ms: row.get::<_, i64>(18)? as u64,
        })
    })?;

    rows.collect()
}

pub fn delete_project(db_path: &Path, project_id: i64) -> SqlResult<Option<i64>> {
    let conn = open_connection(db_path)?;
    let env_id: Option<i64> = conn
        .query_row(
            "SELECT environment_id FROM projects WHERE id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .ok();
    conn.execute("DELETE FROM projects WHERE id = ?1", params![project_id])?;
    Ok(env_id)
}

pub fn query_symbols_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<SymbolRecord>> {
    let conn = open_connection(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT s.id, s.project_id, p.name, s.package_name, s.name, s.kind, s.stereotype,
                s.superclass, s.implements_json, s.imports_json, s.file_path,
                s.start_line, s.end_line, s.fields_json, s.methods_json
         FROM symbols s
         JOIN projects p ON p.id = s.project_id
         WHERE s.environment_id = ?1
         ORDER BY s.name ASC",
    )?;

    let rows = stmt.query_map(params![env_id], |row| {
        let implements_str: String = row.get(8)?;
        let imports_str: String = row.get(9)?;
        let fields_str: String = row.get(13)?;
        let methods_str: String = row.get(14)?;

        Ok(SymbolRecord {
            id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            package_name: row.get(3)?,
            name: row.get(4)?,
            kind: row.get(5)?,
            stereotype: row.get(6)?,
            superclass: row.get(7)?,
            implements: serde_json::from_str(&implements_str).unwrap_or_default(),
            imports: serde_json::from_str(&imports_str).unwrap_or_default(),
            file_path: row.get(10)?,
            start_line: row.get::<_, i64>(11)? as usize,
            end_line: row.get::<_, i64>(12)? as usize,
            fields: serde_json::from_str(&fields_str).unwrap_or_default(),
            methods: serde_json::from_str(&methods_str).unwrap_or_default(),
        })
    })?;

    rows.collect()
}

pub fn query_edges_for_env(db_path: &Path, env_id: i64) -> SqlResult<Vec<EdgeRecord>> {
    let conn = open_connection(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT source_id, target_id, source_method, target_method, edge_kind, label
         FROM edges
         WHERE environment_id = ?1",
    )?;
    let rows = stmt.query_map(params![env_id], |row| {
        Ok(EdgeRecord {
            source_id: row.get(0)?,
            target_id: row.get(1)?,
            source_method: row.get(2)?,
            target_method: row.get(3)?,
            edge_kind: row.get(4)?,
            label: row.get(5)?,
        })
    })?;
    rows.collect()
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
