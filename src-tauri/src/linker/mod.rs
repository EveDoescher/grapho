use crate::models::{EdgeRecord, ExternalBoundary, ProjectLink, ProjectRecord, SymbolRecord};
use std::collections::{HashMap, HashSet};

pub fn build_environment_edges(symbols: &[SymbolRecord]) -> Vec<EdgeRecord> {
    let mut by_simple_name: HashMap<&str, Vec<&SymbolRecord>> = HashMap::new();
    for sym in symbols {
        by_simple_name
            .entry(sym.name.as_str())
            .or_default()
            .push(sym);
    }

    // Match a declared interface in its own source context before linking implementations.
    let mut impls_by_interface_id: HashMap<&str, Vec<&SymbolRecord>> = HashMap::new();
    for sym in symbols {
        if sym.kind == "Class" {
            for iface in &sym.implements {
                if let Some(contract) = resolve_declared_type(sym, iface, &by_simple_name) {
                    if contract.kind == "Interface" {
                        impls_by_interface_id.entry(contract.id.as_str()).or_default().push(sym);
                    }
                }
            }
        }
    }

    let mut edges = Vec::new();
    let mut dedup = HashSet::new();

    for sym in symbols {
        // 1. Interface -> Implementation
        for iface_name in &sym.implements {
            if let Some(iface_sym) = resolve_declared_type(sym, iface_name, &by_simple_name) {
                if iface_sym.kind == "Interface" {
                    if iface_sym.id != sym.id {
                        let key = (
                            iface_sym.id.clone(),
                            sym.id.clone(),
                            None::<String>,
                            "IMPLEMENTS",
                        );
                        if dedup.insert(key) {
                            edges.push(EdgeRecord {
                                source_id: iface_sym.id.clone(),
                                target_id: sym.id.clone(),
                                source_method: None,
                                target_method: None,
                                edge_kind: "IMPLEMENTS".to_string(),
                                label: Some("implementada por".to_string()),
                            });
                        }
                    }
                }
            }
        }

        // Map field variable name -> declared type simple name
        let mut field_types: HashMap<&str, &str> = HashMap::new();
        for f in &sym.fields {
            let base = extract_base_type(&f.field_type);
            field_types.insert(f.name.as_str(), base);

            // Structural dependency edge
            let resolved_targets = resolve_concrete_targets(
                sym,
                base,
                &by_simple_name,
                &impls_by_interface_id,
            );
            for target in resolved_targets {
                if target.id != sym.id {
                    let key = (
                        sym.id.clone(),
                        target.id.clone(),
                        None::<String>,
                        "DEPENDS_ON",
                    );
                    if dedup.insert(key) {
                        edges.push(EdgeRecord {
                            source_id: sym.id.clone(),
                            target_id: target.id.clone(),
                            source_method: None,
                            target_method: None,
                            edge_kind: "DEPENDS_ON".to_string(),
                            label: Some(f.name.clone()),
                        });
                    }
                }
            }
        }

        // 2. Method-to-method call resolution (traversing Interface -> Impl automatically!)
        for method in &sym.methods {
            for call in &method.calls {
                let candidate_type = match call.qualifier.as_deref() {
                    Some(q) => field_types.get(q).copied().or(Some(q)),
                    None => Some(sym.name.as_str()),
                };

                if let Some(type_name) = candidate_type {
                    let targets = resolve_concrete_targets(
                        sym,
                        type_name,
                        &by_simple_name,
                        &impls_by_interface_id,
                    );
                    for target_sym in targets {
                        if target_sym.id == sym.id && call.method_name == method.name {
                            continue;
                        }
                        let has_method = target_sym
                            .methods
                            .iter()
                            .any(|tm| tm.name == call.method_name);
                        if has_method || target_sym.stereotype == "CICS" || target_sym.stereotype == "DB" {
                            let key = (
                                sym.id.clone(),
                                target_sym.id.clone(),
                                Some(format!("{}->{}", method.name, call.method_name)),
                                "CALLS",
                            );
                            if dedup.insert(key) {
                                let label = if !call.arg_literals.is_empty() {
                                    format!("{} ({})", call.method_name, call.arg_literals[0])
                                } else {
                                    format!("{}()", call.method_name)
                                };
                                edges.push(EdgeRecord {
                                    source_id: sym.id.clone(),
                                    target_id: target_sym.id.clone(),
                                    source_method: Some(method.name.clone()),
                                    target_method: Some(call.method_name.clone()),
                                    edge_kind: "CALLS".to_string(),
                                    label: Some(label),
                                });
                            }
                        }
                    }
                }
            }

            // 3. Thrown exception edges
            for thr in &method.throws {
                let clean_exc = thr.exception_type.split('.').last().unwrap_or(&thr.exception_type);
                if let Some(exc_sym) = resolve_declared_type(sym, &thr.exception_type, &by_simple_name) {
                        let key = (
                            sym.id.clone(),
                            exc_sym.id.clone(),
                            Some(method.name.clone()),
                            "THROWS",
                        );
                        if dedup.insert(key) {
                            edges.push(EdgeRecord {
                                source_id: sym.id.clone(),
                                target_id: exc_sym.id.clone(),
                                source_method: Some(method.name.clone()),
                                target_method: None,
                                edge_kind: "THROWS".to_string(),
                                label: thr.condition.clone().or_else(|| Some(clean_exc.to_string())),
                            });
                        }
                }
            }
        }
    }

    edges
}

fn resolve_concrete_targets<'a>(
    owner: &SymbolRecord,
    type_name: &str,
    by_simple_name: &HashMap<&str, Vec<&'a SymbolRecord>>,
    impls_by_interface_id: &HashMap<&str, Vec<&'a SymbolRecord>>,
) -> Vec<&'a SymbolRecord> {
    let Some(declared) = resolve_declared_type(owner, type_name, by_simple_name) else { return Vec::new(); };
    if let Some(impls) = impls_by_interface_id.get(declared.id.as_str()) { return impls.clone(); }
    vec![declared]
}

fn resolve_declared_type<'a>(owner: &SymbolRecord, type_name: &str, by_simple_name: &HashMap<&str, Vec<&'a SymbolRecord>>) -> Option<&'a SymbolRecord> {
    let type_name = type_name.trim();
    let simple = type_name.rsplit('.').next()?;
    let candidates = by_simple_name.get(simple)?;
    let qualified = if type_name.contains('.') {
        Some(type_name.to_string())
    } else {
        let matches: Vec<_> = owner.imports.iter().filter(|name| name.rsplit('.').next() == Some(simple)).collect();
        if matches.len() > 1 { return None; }
        matches.first().map(|name| (*name).clone())
    };
    if let Some(qualified) = qualified {
        let exact: Vec<_> = candidates.iter().copied().filter(|s| format!("{}.{}", s.package_name, s.name) == qualified).collect();
        return match exact.as_slice() { [only] => Some(*only), _ => None };
    }
    let same_package: Vec<_> = candidates.iter().copied().filter(|s| s.package_name == owner.package_name && s.project_id == owner.project_id).collect();
    if let [only] = same_package.as_slice() { return Some(*only); }
    if !same_package.is_empty() { return None; }
    match candidates.as_slice() { [only] => Some(*only), _ => None }
}

pub fn compute_project_links(
    projects: &[ProjectRecord],
    symbols: &[SymbolRecord],
    edges: &[EdgeRecord],
) -> Vec<ProjectLink> {
    let mut links = Vec::new();
    let mut seen = HashSet::new();

    // 1. Maven pom.xml dependencies between projects loaded in the Environment
    for p_from in projects {
        for dep in &p_from.dependencies {
            for p_to in projects {
                if p_from.id == p_to.id {
                    continue;
                }
                if p_to.artifact_id.as_deref() == Some(dep.artifact_id.as_str()) {
                    if seen.insert((p_from.id, p_to.id, "MAVEN")) {
                        links.push(ProjectLink {
                            from_project_id: p_from.id,
                            to_project_id: p_to.id,
                            link_kind: "MAVEN".to_string(),
                            detail: format!("pom.xml -> {}", dep.artifact_id),
                        });
                    }
                }
            }
        }
    }

    // 2. Cross-project symbol edges (calls / implements / dependencies across projects)
    let proj_by_symbol: HashMap<&str, i64> =
        symbols.iter().map(|s| (s.id.as_str(), s.project_id)).collect();

    for edge in edges {
        if let (Some(&from_pid), Some(&to_pid)) = (
            proj_by_symbol.get(edge.source_id.as_str()),
            proj_by_symbol.get(edge.target_id.as_str()),
        ) {
            if from_pid != to_pid && seen.insert((from_pid, to_pid, "CODE_REF")) {
                links.push(ProjectLink {
                    from_project_id: from_pid,
                    to_project_id: to_pid,
                    link_kind: edge.edge_kind.clone(),
                    detail: edge.label.clone().unwrap_or_else(|| "chamada direta".into()),
                });
            }
        }
    }

    links
}

pub fn extract_external_boundaries(symbols: &[SymbolRecord]) -> Vec<ExternalBoundary> {
    let mut boundaries = Vec::new();
    let mut seen = HashSet::new();

    for sym in symbols {
        if sym.stereotype == "CICS" {
            let key = format!("{}::CICS::{}", sym.project_id, sym.name);
            if seen.insert(key.clone()) {
                boundaries.push(ExternalBoundary {
                    id: key,
                    project_id: sym.project_id,
                    project_name: sym.project_name.clone(),
                    boundary_kind: "CICS".to_string(),
                    name: sym.name.clone(),
                    detail: "Conector / Book Mainframe CICS".to_string(),
                    source_symbol_id: sym.id.clone(),
                });
            }
        } else if sym.stereotype == "SOAP" {
            let ops = sym
                .methods
                .iter()
                .filter_map(|m| m.soap_operation.as_deref())
                .collect::<Vec<_>>();
            let detail = if ops.is_empty() {
                "Contrato WebService SOAP".to_string()
            } else {
                format!("Operacoes: {}", ops.join(", "))
            };
            let key = format!("{}::SOAP::{}", sym.project_id, sym.name);
            if seen.insert(key.clone()) {
                boundaries.push(ExternalBoundary {
                    id: key,
                    project_id: sym.project_id,
                    project_name: sym.project_name.clone(),
                    boundary_kind: "SOAP".to_string(),
                    name: sym.name.clone(),
                    detail,
                    source_symbol_id: sym.id.clone(),
                });
            }
        } else if sym.stereotype == "REST" {
            let routes = sym
                .methods
                .iter()
                .filter_map(|m| {
                    m.http_method
                        .as_ref()
                        .map(|v| format!("{} {}", v, m.route_path.as_deref().unwrap_or("/")))
                })
                .collect::<Vec<_>>();
            let detail = if routes.is_empty() {
                "Recurso HTTP REST".to_string()
            } else {
                routes.join(" · ")
            };
            let key = format!("{}::REST::{}", sym.project_id, sym.name);
            if seen.insert(key.clone()) {
                boundaries.push(ExternalBoundary {
                    id: key,
                    project_id: sym.project_id,
                    project_name: sym.project_name.clone(),
                    boundary_kind: "REST".to_string(),
                    name: sym.name.clone(),
                    detail,
                    source_symbol_id: sym.id.clone(),
                });
            }
        }

        // Extract SQL tables discovered inside methods
        for m in &sym.methods {
            for table in &m.sql_tables {
                let key = format!("{}::DB::{}", sym.project_id, table);
                if seen.insert(key.clone()) {
                    boundaries.push(ExternalBoundary {
                        id: key,
                        project_id: sym.project_id,
                        project_name: sym.project_name.clone(),
                        boundary_kind: "DB".to_string(),
                        name: table.clone(),
                        detail: format!("Acessada por {}.{}()", sym.name, m.name),
                        source_symbol_id: sym.id.clone(),
                    });
                }
            }
        }
    }

    boundaries
}

fn extract_base_type(raw_type: &str) -> &str {
    let trimmed = raw_type.trim();
    if let Some(start) = trimmed.find('<') {
        if let Some(end) = trimmed.rfind('>') {
            let inner = trimmed[start + 1..end].trim();
            return inner.split(',').last().unwrap_or(inner).trim();
        }
    }
    trimmed.trim_end_matches("[]")
}

#[cfg(test)]
mod reform_tests {
    use super::*;

    fn symbol(id: &str, package: &str, name: &str, kind: &str) -> SymbolRecord {
        SymbolRecord { id: id.into(), project_id: 1, project_name: "test".into(),
            package_name: package.into(), name: name.into(), kind: kind.into(), stereotype: "CLASS".into(),
            superclass: None, implements: vec![], imports: vec![], file_path: String::new(),
            start_line: 1, end_line: 1, fields: vec![], methods: vec![] }
    }

    #[test]
    fn implementation_links_respect_imported_package_and_skip_ambiguity() {
        let a = symbol("a.Port", "a", "Port", "Interface");
        let b = symbol("b.Port", "b", "Port", "Interface");
        let mut implementation = symbol("impl.Worker", "impl", "Worker", "Class");
        implementation.implements.push("Port".into());
        implementation.imports.push("a.Port".into());
        let edges = build_environment_edges(&[a.clone(), b.clone(), implementation.clone()]);
        assert!(edges.iter().any(|e| e.edge_kind == "IMPLEMENTS" && e.source_id == a.id && e.target_id == implementation.id));
        assert!(!edges.iter().any(|e| e.edge_kind == "IMPLEMENTS" && e.source_id == b.id));
        implementation.imports.clear();
        let ambiguous = build_environment_edges(&[a, b, implementation]);
        assert!(!ambiguous.iter().any(|e| e.edge_kind == "IMPLEMENTS"));
    }
}
