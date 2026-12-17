use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchItem {
    id: String,
    category: String,
    title: String,
    subtitle: String,
    tab: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    symbol_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    method_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    project_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind_icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    boundary_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stereotype: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub items: Vec<SearchItem>,
    pub has_more: bool,
    pub cancelled: bool,
    pub matched_count: usize,
}

// Each query streams just the fields shown in the palette, rather than loading
// symbols and their call graphs. The order matches the existing palette.
const QUERIES: &[&str] = &[
    "SELECT 'proj-' || p.id, 'Projeto', p.name,
       CASE WHEN coalesce(p.group_id,'') != '' OR coalesce(p.artifact_id,'') != ''
         THEN trim(coalesce(p.group_id,'') || ':' || coalesce(p.artifact_id,''), ':') ELSE p.root_path END,
       'layers', NULL, NULL, p.id, NULL, NULL, p.primary_language, p.language_version, NULL
     FROM projects p WHERE p.environment_id = ?1 AND (?2 IS NULL OR p.id=?2) ORDER BY p.id",
    "SELECT 'ep-' || json_extract(m.value,'$.id'), 'Entrada',
       CASE WHEN json_extract(m.value,'$.httpMethod') IS NOT NULL OR json_extract(m.value,'$.routePath') IS NOT NULL
         THEN coalesce((SELECT group_concat(value, ' | ') FROM json_each(m.value,'$.httpMethods')), json_extract(m.value,'$.httpMethod'), 'HTTP') || ' ' ||
              coalesce((SELECT group_concat(value, ' | ') FROM json_each(m.value,'$.routePaths')), json_extract(m.value,'$.routePath'), '/')
         ELSE json_extract(m.value,'$.soapOperation') END,
       s.name || '.' || coalesce(nullif(json_extract(m.value,'$.signature'),''), json_extract(m.value,'$.name') || '()') || ' · ' || p.name,
       'flow', s.id, json_extract(m.value,'$.id'), NULL, NULL,
       CASE WHEN json_extract(m.value,'$.httpMethod') IS NOT NULL OR json_extract(m.value,'$.routePath') IS NOT NULL THEN 'REST' ELSE 'SOAP' END,
       NULL, NULL, NULL,
       coalesce(nullif(json_extract(m.value,'$.httpMethods'),'[]'), json_array(json_extract(m.value,'$.httpMethod'))),
       coalesce(nullif(json_extract(m.value,'$.routePaths'),'[]'), json_array(json_extract(m.value,'$.routePath')))
     FROM symbols s JOIN projects p ON p.id=s.project_id JOIN json_each(s.methods_json) m
     WHERE s.environment_id=?1 AND (?2 IS NULL OR p.id=?2) AND (json_extract(m.value,'$.httpMethod') IS NOT NULL OR json_extract(m.value,'$.routePath') IS NOT NULL OR json_extract(m.value,'$.soapOperation') IS NOT NULL) ORDER BY s.id, CAST(m.key AS INTEGER)",
    "SELECT 'sym-' || s.id, CASE WHEN s.kind='Enum' THEN 'Enum' ELSE 'Classe' END, s.name,
       coalesce(nullif(s.package_name,''),p.name) || ' · ' || p.name,
       'class-diagram', s.id, NULL, NULL, s.kind, NULL, NULL, NULL, s.stereotype
     FROM symbols s JOIN projects p ON p.id=s.project_id WHERE s.environment_id=?1 AND (?2 IS NULL OR p.id=?2) ORDER BY s.id",
    "SELECT 'field-' || s.id || '-' || json_extract(f.value,'$.name') || '-' || coalesce(json_extract(f.value,'$.line'),0),
       CASE WHEN s.kind='Enum' AND json_extract(f.value,'$.fieldType')='enum_constant' THEN 'Valor de enum' ELSE 'Campo' END,
       s.name || '.' || json_extract(f.value,'$.name'),
       CASE WHEN s.kind='Enum' AND json_extract(f.value,'$.fieldType')='enum_constant' THEN 'Constante declarada' ELSE coalesce(json_extract(f.value,'$.fieldType'),'') END ||
         ' · ' || coalesce(nullif(s.package_name,''),p.name) || ' · ' || p.name ||
         CASE WHEN coalesce(json_extract(f.value,'$.line'),0)>0 THEN ' · L' || json_extract(f.value,'$.line') ELSE '' END,
       'class-diagram', s.id, NULL, NULL,
       CASE WHEN s.kind='Enum' AND json_extract(f.value,'$.fieldType')='enum_constant' THEN 'Enum' ELSE 'Field' END, NULL, NULL, NULL, NULL
     FROM symbols s JOIN projects p ON p.id=s.project_id JOIN json_each(s.fields_json) f WHERE s.environment_id=?1 AND (?2 IS NULL OR p.id=?2) ORDER BY s.id, CAST(f.key AS INTEGER)",
    "SELECT 'met-' || json_extract(m.value,'$.id'), 'Metodo',
       s.name || '.' || coalesce(nullif(json_extract(m.value,'$.signature'),''), json_extract(m.value,'$.name') || '()'),
       p.name || ' · ' || coalesce(nullif(s.package_name,''),'pacote padrão') || ' · Retorna ' || coalesce(json_extract(m.value,'$.returnType'),'') || ' · L' || coalesce(json_extract(m.value,'$.startLine'),0),
       'flow', s.id, json_extract(m.value,'$.id'), NULL, 'Method', NULL, NULL, NULL, NULL
     FROM symbols s JOIN projects p ON p.id=s.project_id JOIN json_each(s.methods_json) m WHERE s.environment_id=?1 AND (?2 IS NULL OR p.id=?2) ORDER BY s.id, CAST(m.key AS INTEGER)",
];

fn matches_route(route: &str, path: &str, allow_partial: bool) -> bool {
    let route = route.to_lowercase();
    let route = route.strip_suffix('/').unwrap_or(&route);
    let path = path.strip_suffix('/').unwrap_or(path);
    if route == path || (allow_partial && !path.is_empty() && route.contains(path)) {
        return true;
    }
    let route_segments: Vec<_> = route.trim_start_matches('/').split('/').collect();
    let path_segments: Vec<_> = path.trim_start_matches('/').split('/').collect();
    // ponytail: aceita prefixos extras (host, contexto, /service) na URL buscada
    path_segments.len() >= route_segments.len() && !route_segments[0].is_empty()
        && route_segments.iter().rev().zip(path_segments.iter().rev()).all(|(segment, actual)| {
            let parameter = segment.strip_prefix('{').and_then(|name| name.strip_suffix('}'));
            segment == actual || (!actual.is_empty() && parameter.is_some_and(|name| !name.is_empty() && !name.contains(['{', '}', ':'])))
        })
}

#[cfg(test)]
mod tests {
    use super::matches_route;

    #[test]
    fn resolves_concrete_paths_without_matching_adjacent_routes() {
        assert!(matches_route("/api/pedidos/{id}", "/api/pedidos/42", false));
        assert!(matches_route("/api/pedidos/42/", "/api/pedidos/42", false));
        assert!(!matches_route("/api/pedidos/{id}/itens", "/api/pedidos/42", false));
        assert!(!matches_route("/api/pedidos/421", "/api/pedidos/42", false));
        assert!(matches_route("/api/pedidos/42", "/pedidos", true));
        assert!(matches_route("/calculo/endosso/x", "/ctx/service/calculo/endosso/x", false));
        assert!(!matches_route("/calculo/endosso/x", "/ctx/calculo/endosso/y", false));
    }
}

pub fn search(conn: &Connection, env_id: i64, query: &str, limit: usize, cancelled: impl Fn() -> bool) -> rusqlite::Result<SearchPage> {
    search_page(conn, env_id, query, 0, limit, cancelled)
}

pub fn search_page(conn: &Connection, env_id: i64, query: &str, offset: usize, limit: usize, cancelled: impl Fn() -> bool) -> rusqlite::Result<SearchPage> {
    search_filtered_page(conn, env_id, query, offset, limit, None, None, cancelled)
}

pub fn search_filtered_page(conn: &Connection, env_id: i64, query: &str, offset: usize, limit: usize, category: Option<&str>, project_id: Option<i64>, cancelled: impl Fn() -> bool) -> rusqlite::Result<SearchPage> {
    let needle = query.trim().to_lowercase();
    let http_query = if needle.starts_with('/') {
        Some((None, needle.as_str()))
    } else { needle.split_once(char::is_whitespace).and_then(|(verb, path)| {
        let path = path.trim_start();
        let valid_verb = verb.starts_with(|c: char| c.is_ascii_alphabetic()) && verb.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-');
        (valid_verb && path.starts_with('/') && !path.contains(char::is_whitespace)).then_some((Some(verb), path))
    }) };
    let terms: Vec<_> = needle.split_whitespace().collect();
    let limit = limit.clamp(1, 100);
    let mut page = SearchPage { items: Vec::new(), has_more: false, cancelled: false, matched_count: 0 };
    for (section, sql) in QUERIES.iter().enumerate() {
        if (category == Some("Entrada") || http_query.is_some()) && section != 1 { continue; }
        if cancelled() { page.cancelled = true; return Ok(page); }
        let mut stmt = conn.prepare(sql)?;
        let mut rows = stmt.query(params![env_id, project_id])?;
        while let Some(row) = rows.next()? {
            if cancelled() { page.cancelled = true; return Ok(page); }
            let title = if let Some((verb, path)) = http_query {
                if row.get::<_, String>(9)? != "REST" { continue; }
                let methods: String = row.get(13)?;
                let methods: Vec<String> = serde_json::from_str::<Vec<Option<String>>>(&methods)
                    .unwrap_or_default().into_iter().flatten().collect();
                if verb.is_some_and(|verb| !methods.iter().any(|method| method.eq_ignore_ascii_case(verb))) { continue; }

                let routes: String = row.get(14)?;
                let mut routes: Vec<String> = serde_json::from_str::<Vec<Option<String>>>(&routes)
                    .unwrap_or_default().into_iter().flatten().collect();
                if routes.is_empty() { routes.push("/".into()); }
                routes.retain(|route| matches_route(route, path, verb.is_none()));
                if routes.is_empty() { continue; }
                let verbs = verb.map(str::to_uppercase).unwrap_or_else(|| if methods.is_empty() { "HTTP".into() } else { methods.join(" | ") });
                format!("{} {}", verbs, routes.join(" | "))
            } else { row.get(2)? };
            let item = SearchItem {
                id: row.get(0)?, category: row.get(1)?, title, subtitle: row.get(3)?,
                tab: row.get(4)?, symbol_id: row.get(5)?, method_name: row.get(6)?, project_id: row.get(7)?,
                kind_icon: row.get(8)?, boundary_kind: row.get(9)?, language: row.get(10)?, version: row.get(11)?, stereotype: row.get(12)?,
            };
            let searchable = [&item.title, &item.subtitle, &item.category, item.boundary_kind.as_deref().unwrap_or("")]
                .map(str::to_lowercase);
            if http_query.is_some() || terms.iter().all(|term| searchable.iter().any(|field| field.contains(term))) {
                page.matched_count += 1;
                if page.matched_count <= offset { continue; }
                if page.items.len() == limit { page.has_more = true; return Ok(page); }
                page.items.push(item);
            }
        }
    }
    Ok(page)
}
