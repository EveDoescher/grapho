use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationSearchHit {
    id: String,
    relation_kind: String,
    expression: String,
    target_name: String,
    source_symbol_id: String,
    source_callable_id: Option<String>,
    source_name: String,
    project_name: String,
    file_path: String,
    line: usize,
    resolution_state: String,
    candidate_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationSearchPage {
    pub items: Vec<RelationSearchHit>,
    pub has_more: bool,
    pub cancelled: bool,
}

pub fn search(conn: &Connection, env_id: i64, project_id: Option<i64>, query: &str, offset: usize, limit: usize, cancelled: impl Fn() -> bool) -> rusqlite::Result<RelationSearchPage> {
    let mut stmt = conn.prepare("SELECT o.id, o.relation_kind, coalesce(json_extract(o.occurrence_json,'$.expression'),''),
        coalesce(json_extract(o.occurrence_json,'$.targetName'),''), o.source_symbol_id,
        json_extract(o.occurrence_json,'$.sourceCallableId'), coalesce(s.name,'origem indisponível'), p.name,
        coalesce(json_extract(o.occurrence_json,'$.filePath'),''), coalesce(json_extract(o.occurrence_json,'$.line'),0),
        o.resolution_state, coalesce(json_array_length(o.occurrence_json,'$.candidateSymbolIds'),0)
        FROM relation_occurrences o JOIN projects p ON p.id=o.project_id
        LEFT JOIN symbols s ON s.id=o.source_symbol_id AND s.environment_id=o.environment_id
        WHERE o.environment_id=?1 AND (?2 IS NULL OR o.project_id=?2) ORDER BY o.id")?;
    let mut rows = stmt.query(params![env_id, project_id])?;
    let needle = query.trim().to_lowercase();
    let mut page = RelationSearchPage { items: Vec::new(), has_more: false, cancelled: false };
    let mut matched = 0usize;
    let limit = limit.clamp(1, 100);
    while let Some(row) = rows.next()? {
        if cancelled() { page.cancelled = true; return Ok(page); }
        let hit = RelationSearchHit {
            id: row.get(0)?, relation_kind: row.get(1)?, expression: row.get(2)?, target_name: row.get(3)?,
            source_symbol_id: row.get(4)?, source_callable_id: row.get(5)?, source_name: row.get(6)?,
            project_name: row.get(7)?, file_path: row.get(8)?, line: row.get::<_, i64>(9)?.max(0) as usize,
            resolution_state: row.get(10)?, candidate_count: row.get::<_, i64>(11)?.max(0) as usize,
        };
        if !needle.is_empty() && ![&hit.relation_kind, &hit.expression, &hit.target_name, &hit.source_name, &hit.project_name, &hit.file_path, &hit.resolution_state].iter().any(|s| s.to_lowercase().contains(&needle)) { continue; }
        matched += 1;
        if matched <= offset { continue; }
        if page.items.len() == limit { page.has_more = true; return Ok(page); }
        page.items.push(hit);
    }
    Ok(page)
}
