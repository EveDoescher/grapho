use crate::gir::{
    ConfigBeanBinding, EvidenceItem, EvidenceKind, RelationOccurrence, ResolutionState,
};
use crate::models::{
    EdgeRecord, ExternalBoundary, MavenDependency, MethodCallSite, MethodSummary, ProjectLink, ProjectRecord,
    SymbolRecord,
};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Default)]
pub struct CallResolutionStats {
    pub resolved_calls: usize,
    pub ambiguous_calls: usize,
    pub unresolved_calls: usize,
    pub external_calls: usize,
}

pub struct LinkerOutput {
    pub edges: Vec<EdgeRecord>,
    pub occurrences: Vec<RelationOccurrence>,
    pub coverage_by_project: HashMap<i64, CallResolutionStats>,
}

pub fn build_environment_edges(symbols: &[SymbolRecord]) -> Vec<EdgeRecord> {
    resolve_environment_graph(&[], symbols, &[]).edges
}

struct ResolverContext<'a> {
    by_id: HashMap<&'a str, &'a SymbolRecord>,
    by_simple_name: HashMap<String, Vec<&'a SymbolRecord>>,
    by_fqn_normalized: HashMap<String, Vec<&'a SymbolRecord>>,
    cobol_programs: HashMap<String, Vec<&'a SymbolRecord>>,
    cobol_copybooks: HashMap<String, Vec<&'a SymbolRecord>>,
    allowed_dep_projects: HashMap<i64, HashSet<i64>>,
    confirmed_dep_projects: HashMap<i64, HashSet<i64>>,
    has_project_metadata: bool,
    beans_by_id: HashMap<&'a str, Vec<&'a ConfigBeanBinding>>,
    beans_by_owner_class: HashMap<String, Vec<&'a ConfigBeanBinding>>,
}

enum TypeResolution<'a> {
    Resolved {
        symbol: &'a SymbolRecord,
        evidence_kind: EvidenceKind,
        rule: &'static str,
    },
    Ambiguous {
        candidates: Vec<&'a SymbolRecord>,
        rule: &'static str,
    },
    External {
        qualified_or_name: String,
        rule: &'static str,
    },
    Primitive,
    Unresolved,
}

struct EdgeKey {
    source_id: String,
    target_id: String,
    source_callable: Option<String>,
    target_callable: Option<String>,
    edge_kind: String,
}

impl PartialEq for EdgeKey {
    fn eq(&self, other: &Self) -> bool {
        self.source_id == other.source_id
            && self.target_id == other.target_id
            && self.source_callable == other.source_callable
            && self.target_callable == other.target_callable
            && self.edge_kind == other.edge_kind
    }
}
impl Eq for EdgeKey {}
impl std::hash::Hash for EdgeKey {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.source_id.hash(state);
        self.target_id.hash(state);
        self.source_callable.hash(state);
        self.target_callable.hash(state);
        self.edge_kind.hash(state);
    }
}

struct EdgeCollector {
    order: Vec<EdgeKey>,
    map: HashMap<EdgeKey, EdgeRecord>,
}

impl EdgeCollector {
    fn new() -> Self {
        Self {
            order: Vec::new(),
            map: HashMap::new(),
        }
    }

    fn record(&mut self, edge: EdgeRecord) {
        let key = EdgeKey {
            source_id: edge.source_id.clone(),
            target_id: edge.target_id.clone(),
            source_callable: edge
                .source_callable_id
                .clone()
                .or_else(|| edge.source_method.clone()),
            target_callable: edge
                .target_callable_id
                .clone()
                .or_else(|| edge.target_method.clone()),
            edge_kind: edge.edge_kind.clone(),
        };
        if let Some(existing) = self.map.get_mut(&key) {
            existing.occurrence_count += 1;
            if edge.runtime_dependent {
                existing.runtime_dependent = true;
            }
            if edge.resolution_state == ResolutionState::MultipleCandidates {
                existing.resolution_state = ResolutionState::MultipleCandidates;
            }
            if existing.evidences.len() < 16 {
                for ev in edge.evidences {
                    let dup = existing
                        .evidences
                        .iter()
                        .any(|e| e.file_path == ev.file_path && e.line == ev.line && e.rule == ev.rule);
                    if !dup && existing.evidences.len() < 16 {
                        existing.evidences.push(ev);
                    }
                }
            }
        } else {
            self.order.push(key);
            let last_key = EdgeKey {
                source_id: edge.source_id.clone(),
                target_id: edge.target_id.clone(),
                source_callable: edge
                    .source_callable_id
                    .clone()
                    .or_else(|| edge.source_method.clone()),
                target_callable: edge
                    .target_callable_id
                    .clone()
                    .or_else(|| edge.target_method.clone()),
                edge_kind: edge.edge_kind.clone(),
            };
            self.map.insert(last_key, edge);
        }
    }

    fn finish(mut self) -> Vec<EdgeRecord> {
        let mut out = Vec::with_capacity(self.order.len());
        for k in self.order {
            if let Some(e) = self.map.remove(&k) {
                out.push(e);
            }
        }
        out
    }
}

pub fn resolve_environment_graph(
    projects: &[ProjectRecord],
    symbols: &[SymbolRecord],
    config_beans: &[ConfigBeanBinding],
) -> LinkerOutput {
    resolve_environment_graph_cancellable(projects, symbols, config_beans, &|| false).expect("A resolução sem cancelamento deve concluir")
}

pub fn resolve_environment_graph_cancellable(
    projects: &[ProjectRecord],
    symbols: &[SymbolRecord],
    config_beans: &[ConfigBeanBinding],
    cancelled: &dyn Fn() -> bool,
) -> Option<LinkerOutput> {
    if cancelled() { return None; }
    let ctx = build_resolver_context(projects, symbols, config_beans);
    if cancelled() { return None; }
    let mut collector = EdgeCollector::new();
    let mut occurrences: Vec<RelationOccurrence> = Vec::new();
    let mut coverage_by_project: HashMap<i64, CallResolutionStats> = HashMap::new();
    let mut occ_seq: usize = 0;

    let mut next_occ_id = |project_id: i64| -> String {
        occ_seq += 1;
        format!("occ::p{project_id}::{occ_seq}")
    };

    // 1. Build Interface -> Implementation and Subclass -> Superclass hierarchy (CHA)
    let mut impls_by_interface_id: HashMap<&str, Vec<&SymbolRecord>> = HashMap::new();
    let mut super_by_symbol_id: HashMap<&str, &SymbolRecord> = HashMap::new();

    for sym in symbols {
        if cancelled() { return None; }
        if let Some(sup_raw) = &sym.superclass {
            if let TypeResolution::Resolved {
                symbol: sup_sym,
                evidence_kind,
                rule,
            } = resolve_type_in_context(sym, sup_raw, &ctx)
            {
                if sup_sym.id != sym.id {
                    super_by_symbol_id.insert(sym.id.as_str(), sup_sym);
                    let ev = EvidenceItem {
                        kind: evidence_kind.clone(),
                        rule: rule.into(),
                        file_path: sym.file_path.clone(),
                        line: sym.start_line,
                        column: sym.start_column.max(1),
                        detail: format!("{} extends {}", sym.name, sup_sym.name),
                        runtime_dependent: false,
                        limitation: None,
                    };
                    collector.record(EdgeRecord {
                        source_id: sym.id.clone(),
                        target_id: sup_sym.id.clone(),
                        source_method: None,
                        target_method: None,
                        source_callable_id: None,
                        target_callable_id: None,
                        edge_kind: "EXTENDS".into(),
                        label: Some(format!("extends {}", sup_sym.name)),
                        resolution_state: ResolutionState::ResolvedStatically,
                        evidence_kind: EvidenceKind::ExplicitDeclaration,
                        evidences: vec![ev.clone()],
                        occurrence_count: 1,
                        runtime_dependent: false,
                    });
                    occurrences.push(RelationOccurrence {
                        id: next_occ_id(sym.project_id),
                        project_id: sym.project_id,
                        source_symbol_id: sym.id.clone(),
                        source_callable_id: None,
                        source_method: None,
                        relation_kind: "EXTENDS".into(),
                        expression: format!("extends {sup_raw}"),
                        receiver: None,
                        target_name: sup_sym.name.clone(),
                        arity: None,
                        file_path: sym.file_path.clone(),
                        line: sym.start_line,
                        column: sym.start_column.max(1),
                        resolution_state: ResolutionState::ResolvedStatically,
                        candidate_symbol_ids: vec![sup_sym.id.clone()],
                        candidate_callable_ids: Vec::new(),
                        evidences: vec![ev],
                    });
                }
            } else if let TypeResolution::Ambiguous { candidates, rule } = resolve_type_in_context(sym, sup_raw, &ctx) {
                let version_unverified = rule == "dependency_version_unverified";
                occurrences.push(RelationOccurrence {
                    id: next_occ_id(sym.project_id), project_id: sym.project_id,
                    source_symbol_id: sym.id.clone(), source_callable_id: None, source_method: None,
                    relation_kind: "EXTENDS".into(), expression: format!("extends {sup_raw}"), receiver: None,
                    target_name: sup_raw.clone(), arity: None, file_path: sym.file_path.clone(),
                    line: sym.start_line, column: sym.start_column.max(1),
                    resolution_state: if version_unverified { ResolutionState::Unresolved } else { ResolutionState::MultipleCandidates },
                    candidate_symbol_ids: candidates.iter().map(|candidate| candidate.id.clone()).collect(),
                    candidate_callable_ids: Vec::new(),
                    evidences: vec![EvidenceItem {
                        kind: EvidenceKind::StaticDeduction, rule: rule.into(), file_path: sym.file_path.clone(),
                        line: sym.start_line, column: sym.start_column.max(1),
                        detail: format!("Superclasse '{sup_raw}' possui destino não confirmado"),
                        runtime_dependent: false,
                        limitation: Some(if version_unverified { "Versão Maven ausente, dinâmica ou em intervalo não foi resolvida".into() } else { "Há múltiplas declarações candidatas".into() }),
                    }],
                });
            }
        }

        for iface_raw in &sym.implements {
            match resolve_type_in_context(sym, iface_raw, &ctx) {
                TypeResolution::Resolved {
                    symbol: iface_sym,
                    rule,
                    ..
                } if iface_sym.kind == "Interface" && iface_sym.id != sym.id => {
                    impls_by_interface_id
                        .entry(iface_sym.id.as_str())
                        .or_default()
                        .push(sym);
                    let ev = EvidenceItem {
                        kind: EvidenceKind::ExplicitDeclaration,
                        rule: rule.into(),
                        file_path: sym.file_path.clone(),
                        line: sym.start_line,
                        column: sym.start_column.max(1),
                        detail: format!("{} implements {}", sym.name, iface_sym.name),
                        runtime_dependent: false,
                        limitation: None,
                    };
                    collector.record(EdgeRecord {
                        source_id: iface_sym.id.clone(),
                        target_id: sym.id.clone(),
                        source_method: None,
                        target_method: None,
                        source_callable_id: None,
                        target_callable_id: None,
                        edge_kind: "IMPLEMENTS".into(),
                        label: Some("implementada por".into()),
                        resolution_state: ResolutionState::ResolvedStatically,
                        evidence_kind: EvidenceKind::ExplicitDeclaration,
                        evidences: vec![ev.clone()],
                        occurrence_count: 1,
                        runtime_dependent: false,
                    });
                    occurrences.push(RelationOccurrence {
                        id: next_occ_id(sym.project_id),
                        project_id: sym.project_id,
                        source_symbol_id: sym.id.clone(),
                        source_callable_id: None,
                        source_method: None,
                        relation_kind: "IMPLEMENTS".into(),
                        expression: format!("implements {iface_raw}"),
                        receiver: None,
                        target_name: iface_sym.name.clone(),
                        arity: None,
                        file_path: sym.file_path.clone(),
                        line: sym.start_line,
                        column: sym.start_column.max(1),
                        resolution_state: ResolutionState::ResolvedStatically,
                        candidate_symbol_ids: vec![iface_sym.id.clone()],
                        candidate_callable_ids: Vec::new(),
                        evidences: vec![ev],
                    });
                }
                TypeResolution::Ambiguous { candidates, rule } => {
                    let version_unverified = rule == "dependency_version_unverified";
                    occurrences.push(RelationOccurrence {
                        id: next_occ_id(sym.project_id),
                        project_id: sym.project_id,
                        source_symbol_id: sym.id.clone(),
                        source_callable_id: None,
                        source_method: None,
                        relation_kind: "IMPLEMENTS".into(),
                        expression: format!("implements {iface_raw}"),
                        receiver: None,
                        target_name: iface_raw.clone(),
                        arity: None,
                        file_path: sym.file_path.clone(),
                        line: sym.start_line,
                        column: sym.start_column.max(1),
                        resolution_state: if version_unverified { ResolutionState::Unresolved } else { ResolutionState::MultipleCandidates },
                        candidate_symbol_ids: candidates.iter().map(|c| c.id.clone()).collect(),
                        candidate_callable_ids: Vec::new(),
                        evidences: vec![EvidenceItem {
                            kind: EvidenceKind::StaticDeduction,
                            rule: rule.into(),
                            file_path: sym.file_path.clone(),
                            line: sym.start_line,
                            column: sym.start_column.max(1),
                            detail: if version_unverified { format!("Interface '{iface_raw}' é candidata, mas a versão da dependência não foi verificada") } else { format!("Referência ambígua a interface '{iface_raw}'") },
                            runtime_dependent: false,
                            limitation: Some(if version_unverified { "Versão Maven ausente, dinâmica ou em intervalo não foi resolvida".into() } else { "Múltiplos tipos candidatos no escopo analisado".into() }),
                        }],
                    });
                }
                _ => {}
            }
        }
    }

    // 2. Index REST / Servlet endpoints for Web jQuery/AJAX resolution
    let rest_endpoints = collect_http_endpoints(symbols);

    // 3. Emit Spring XML `<bean>` wiring edges (`CONFIG_WIRES`)
    for bean in config_beans {
        if cancelled() { return None; }
        let owner_candidates = ctx
            .by_fqn_normalized
            .get(&bean.class_name.replace('$', "."))
            .cloned()
            .unwrap_or_default();
        let Some(&owner_sym) = owner_candidates.first() else {
            continue;
        };
        for (prop_name, ref_bean_id) in &bean.properties {
            if let Some(target_beans) = ctx.beans_by_id.get(ref_bean_id.as_str()) {
                for tb in target_beans {
                    if let Some(target_syms) = ctx
                        .by_fqn_normalized
                        .get(&tb.class_name.replace('$', "."))
                    {
                        if let Some(&target_sym) = target_syms.first() {
                            let is_cond = bean.profile_or_condition.is_some()
                                || tb.profile_or_condition.is_some();
                            let cond_note = bean
                                .profile_or_condition
                                .clone()
                                .or_else(|| tb.profile_or_condition.clone());
                            let ev = EvidenceItem {
                                kind: EvidenceKind::ConfigurationBinding,
                                rule: "spring_xml_bean_ref".into(),
                                file_path: bean.file_path.clone(),
                                line: bean.line,
                                column: 1,
                                detail: format!(
                                    "bean '{}' injeta ref '{}' na propriedade '{}'",
                                    bean.id, ref_bean_id, prop_name
                                ),
                                runtime_dependent: true,
                                limitation: cond_note.clone(),
                            };
                            collector.record(EdgeRecord {
                                source_id: owner_sym.id.clone(),
                                target_id: target_sym.id.clone(),
                                source_method: None,
                                target_method: None,
                                source_callable_id: None,
                                target_callable_id: None,
                                edge_kind: "CONFIG_WIRES".into(),
                                label: Some(format!("XML bean: {prop_name}")),
                                resolution_state: if is_cond {
                                    ResolutionState::MultipleCandidates
                                } else {
                                    ResolutionState::ResolvedStatically
                                },
                                evidence_kind: EvidenceKind::ConfigurationBinding,
                                evidences: vec![ev.clone()],
                                occurrence_count: 1,
                                runtime_dependent: true,
                            });
                            occurrences.push(RelationOccurrence {
                                id: next_occ_id(owner_sym.project_id),
                                project_id: owner_sym.project_id,
                                source_symbol_id: owner_sym.id.clone(),
                                source_callable_id: None,
                                source_method: None,
                                relation_kind: "CONFIG_WIRES".into(),
                                expression: format!("<property name=\"{prop_name}\" ref=\"{ref_bean_id}\"/>"),
                                receiver: Some(bean.id.clone()),
                                target_name: target_sym.name.clone(),
                                arity: None,
                                file_path: bean.file_path.clone(),
                                line: bean.line,
                                column: 1,
                                resolution_state: if is_cond {
                                    ResolutionState::MultipleCandidates
                                } else {
                                    ResolutionState::ResolvedStatically
                                },
                                candidate_symbol_ids: vec![target_sym.id.clone()],
                                candidate_callable_ids: Vec::new(),
                                evidences: vec![ev],
                            });
                        }
                    }
                }
            }
        }
    }

    // 4. Per-symbol structural & behavioral resolution
    for sym in symbols {
        if cancelled() { return None; }
        // 4a. COBOL COPY -> INCLUDES_COPYBOOK
        if sym.language == "cobol" && sym.kind == "Program" {
            let facts: Vec<_> = sym.source_facts.iter().filter(|f| f.kind == "cobol_copy").collect();
            let copies: Vec<(&str, usize, bool)> = if facts.is_empty() {
                sym.imports.iter().filter_map(|imp| imp.strip_prefix("cobol::copybook::")
                    .map(|name| (name, sym.start_line, false))).collect()
            } else {
                facts.iter().map(|fact| (fact.text.as_str(), fact.line, true)).collect()
            };
            for (copy_name, copy_line, has_exact_line) in copies {
                    let copy_syms: Vec<_> = ctx.cobol_copybooks.get(copy_name)
                        .into_iter().flatten().copied()
                        .filter(|candidate| candidate.project_id == sym.project_id)
                        .collect();
                    if copy_syms.len() > 1 {
                        occurrences.push(RelationOccurrence {
                            id: next_occ_id(sym.project_id),
                            project_id: sym.project_id,
                            source_symbol_id: sym.id.clone(),
                            source_callable_id: None,
                            source_method: None,
                            relation_kind: "INCLUDES_COPYBOOK".into(),
                            expression: format!("COPY {copy_name}"),
                            receiver: None,
                            target_name: copy_name.to_string(),
                            arity: None,
                            file_path: sym.file_path.clone(),
                            line: copy_line,
                            column: 1,
                            resolution_state: ResolutionState::MultipleCandidates,
                            candidate_symbol_ids: copy_syms.iter().map(|s| s.id.clone()).collect(),
                            candidate_callable_ids: Vec::new(),
                            evidences: vec![EvidenceItem {
                                kind: EvidenceKind::ExplicitDeclaration,
                                rule: "cobol_copy_ambiguous".into(),
                                file_path: sym.file_path.clone(),
                                line: copy_line,
                                column: 1,
                                detail: format!("COPY {copy_name}: {} candidatos", copy_syms.len()),
                                runtime_dependent: false,
                                limitation: Some(if has_exact_line {
                                    "A ordem de bibliotecas de copybooks não foi determinada".into()
                                } else {
                                    "Ordem de bibliotecas desconhecida e localização exata indisponível; reindexe o projeto".into()
                                }),
                            }],
                        });
                    } else if !copy_syms.is_empty() {
                        for cpy_sym in copy_syms {
                            let ev = EvidenceItem {
                                kind: EvidenceKind::ExplicitDeclaration,
                                rule: "cobol_copy_directive".into(),
                                file_path: sym.file_path.clone(),
                                line: copy_line,
                                column: 1,
                                detail: format!("COPY {copy_name}"),
                                runtime_dependent: false,
                                limitation: if has_exact_line { None } else { Some("Localização exata indisponível; reindexe o projeto".into()) },
                            };
                            collector.record(EdgeRecord {
                                source_id: sym.id.clone(),
                                target_id: cpy_sym.id.clone(),
                                source_method: None,
                                target_method: None,
                                source_callable_id: None,
                                target_callable_id: None,
                                edge_kind: "INCLUDES_COPYBOOK".into(),
                                label: Some(format!("COPY {copy_name}")),
                                resolution_state: ResolutionState::ResolvedStatically,
                                evidence_kind: EvidenceKind::ExplicitDeclaration,
                                evidences: vec![ev.clone()],
                                occurrence_count: 1,
                                runtime_dependent: false,
                            });
                            occurrences.push(RelationOccurrence {
                                id: next_occ_id(sym.project_id),
                                project_id: sym.project_id,
                                source_symbol_id: sym.id.clone(),
                                source_callable_id: None,
                                source_method: None,
                                relation_kind: "INCLUDES_COPYBOOK".into(),
                                expression: format!("COPY {copy_name}"),
                                receiver: None,
                                target_name: copy_name.to_string(),
                                arity: None,
                                file_path: sym.file_path.clone(),
                                line: copy_line,
                                column: 1,
                                resolution_state: ResolutionState::ResolvedStatically,
                                candidate_symbol_ids: vec![cpy_sym.id.clone()],
                                candidate_callable_ids: Vec::new(),
                                evidences: vec![ev],
                            });
                        }
                    } else {
                        occurrences.push(RelationOccurrence {
                            id: next_occ_id(sym.project_id),
                            project_id: sym.project_id,
                            source_symbol_id: sym.id.clone(),
                            source_callable_id: None,
                            source_method: None,
                            relation_kind: "INCLUDES_COPYBOOK".into(),
                            expression: format!("COPY {copy_name}"),
                            receiver: None,
                            target_name: copy_name.to_string(),
                            arity: None,
                            file_path: sym.file_path.clone(),
                            line: copy_line,
                            column: 1,
                            resolution_state: ResolutionState::Unresolved,
                            candidate_symbol_ids: Vec::new(),
                            candidate_callable_ids: Vec::new(),
                            evidences: vec![EvidenceItem {
                                kind: EvidenceKind::ExplicitDeclaration,
                                rule: "cobol_copy_missing".into(),
                                file_path: sym.file_path.clone(),
                                line: copy_line,
                                column: 1,
                                detail: format!("Copybook '{copy_name}' não encontrado"),
                                runtime_dependent: false,
                                limitation: Some(if has_exact_line {
                                    "Arquivo .cpy ausente nos diretórios analisados".into()
                                } else {
                                    "Arquivo .cpy ausente; localização exata indisponível, reindexe o projeto".into()
                                }),
                            }],
                        });
                    }
            }
        }

        // 4b. Field & inherited field map + DEPENDS_ON edges
        let mut field_types: HashMap<String, String> = HashMap::new();
        let mut cur_anc = super_by_symbol_id.get(sym.id.as_str()).copied();
        let mut guard = 0usize;
        while let Some(anc) = cur_anc {
            if guard > 16 {
                break;
            }
            guard += 1;
            for f in &anc.fields {
                field_types
                    .entry(f.name.clone())
                    .or_insert_with(|| f.field_type.clone());
            }
            cur_anc = super_by_symbol_id.get(anc.id.as_str()).copied();
        }
        for f in &sym.fields {
            field_types.insert(f.name.clone(), f.field_type.clone());
            if sym.language == "java" {
                for dep_type in extract_referenced_type_tokens(&f.field_type) {
                    resolve_and_emit_field_dependency(
                        sym,
                        &f.name,
                        f.line.max(sym.start_line),
                        &dep_type,
                        &ctx,
                        &impls_by_interface_id,
                        &mut collector,
                    );
                }
            }
        }

        // 4c. Methods / Constructors / COBOL Paragraphs / WebPage Requests
        for method in &sym.methods {
            // Build method-local variable & parameter type table
            let mut local_types: HashMap<&str, &str> = HashMap::new();
            for tp in &method.typed_parameters {
                if !tp.name.is_empty() {
                    local_types.insert(tp.name.as_str(), tp.param_type.as_str());
                }
            }
            for lv in &method.local_variables {
                if !lv.name.is_empty() {
                    local_types.insert(lv.name.as_str(), lv.declared_type.as_str());
                }
            }

            // Track return types of earlier calls in the same method so chained calls `a.b().c()` resolve!
            let mut expr_return_types: HashMap<String, String> = HashMap::new();

            for call in &method.calls {
                if cancelled() { return None; }
                let stats = coverage_by_project.entry(sym.project_id).or_default();

                // Dispatch specialized cross-language / ecosystem call kinds first
                match call.call_kind.as_str() {
                    "cobol_perform" => {
                        resolve_cobol_perform(
                            sym,
                            method,
                            call,
                            &mut collector,
                            &mut occurrences,
                            stats,
                            &mut next_occ_id,
                        );
                        continue;
                    }
                    "cobol_call" | "cobol_call_dynamic" | "cics_link" => {
                        resolve_cobol_or_cics_program_call(
                            sym,
                            method,
                            call,
                            &ctx,
                            &mut collector,
                            &mut occurrences,
                            stats,
                            &mut next_occ_id,
                        );
                        continue;
                    }
                    "jquery_ajax" => {
                        resolve_web_ajax_call(
                            sym,
                            method,
                            call,
                            &rest_endpoints,
                            &mut collector,
                            &mut occurrences,
                            stats,
                            &mut next_occ_id,
                        );
                        continue;
                    }
                    _ => {}
                }

                // Standard & advanced Java call resolution (constructors, chained, locals, fields, super, static, interface + XML beans)
                let resolved_return = resolve_java_call_site(
                    sym,
                    method,
                    call,
                    &local_types,
                    &field_types,
                    &expr_return_types,
                    &ctx,
                    &impls_by_interface_id,
                    &super_by_symbol_id,
                    &mut collector,
                    &mut occurrences,
                    stats,
                    &mut next_occ_id,
                );

                if let Some(ret_type) = resolved_return {
                    register_call_expression_return(&mut expr_return_types, call, &ret_type);
                }
            }

            // 4d. Thrown exceptions -> THROWS
            for thr in &method.throws {
                let clean_exc = thr
                    .exception_type
                    .split('.')
                    .next_back()
                    .unwrap_or(&thr.exception_type);
                if let TypeResolution::Resolved {
                    symbol: exc_sym,
                    rule,
                    ..
                } = resolve_type_in_context(sym, &thr.exception_type, &ctx)
                {
                    let ev = EvidenceItem {
                        kind: EvidenceKind::ExplicitDeclaration,
                        rule: rule.into(),
                        file_path: sym.file_path.clone(),
                        line: thr.line,
                        column: 1,
                        detail: format!("{} throws {}", method.name, exc_sym.name),
                        runtime_dependent: thr.condition.is_some(),
                        limitation: None,
                    };
                    collector.record(EdgeRecord {
                        source_id: sym.id.clone(),
                        target_id: exc_sym.id.clone(),
                        source_method: Some(method.name.clone()),
                        target_method: None,
                        source_callable_id: Some(method.id.clone()),
                        target_callable_id: None,
                        edge_kind: "THROWS".into(),
                        label: thr
                            .condition
                            .clone()
                            .or_else(|| Some(clean_exc.to_string())),
                        resolution_state: ResolutionState::ResolvedStatically,
                        evidence_kind: EvidenceKind::ExplicitDeclaration,
                        evidences: vec![ev.clone()],
                        occurrence_count: 1,
                        runtime_dependent: thr.condition.is_some(),
                    });
                    occurrences.push(RelationOccurrence {
                        id: next_occ_id(sym.project_id),
                        project_id: sym.project_id,
                        source_symbol_id: sym.id.clone(),
                        source_callable_id: Some(method.id.clone()),
                        source_method: Some(method.name.clone()),
                        relation_kind: "THROWS".into(),
                        expression: format!("throw {}", thr.exception_type),
                        receiver: None,
                        target_name: exc_sym.name.clone(),
                        arity: None,
                        file_path: sym.file_path.clone(),
                        line: thr.line,
                        column: 1,
                        resolution_state: ResolutionState::ResolvedStatically,
                        candidate_symbol_ids: vec![exc_sym.id.clone()],
                        candidate_callable_ids: Vec::new(),
                        evidences: vec![ev],
                    });
                }
            }
        }
    }

    if cancelled() { return None; }
    Some(LinkerOutput {
        edges: collector.finish(),
        occurrences,
        coverage_by_project,
    })
}

fn build_resolver_context<'a>(
    projects: &[ProjectRecord],
    symbols: &'a [SymbolRecord],
    config_beans: &'a [ConfigBeanBinding],
) -> ResolverContext<'a> {
    let mut by_id = HashMap::with_capacity(symbols.len());
    let mut by_simple_name: HashMap<String, Vec<&'a SymbolRecord>> = HashMap::new();
    let mut by_fqn_normalized: HashMap<String, Vec<&'a SymbolRecord>> = HashMap::new();
    let mut cobol_programs: HashMap<String, Vec<&'a SymbolRecord>> = HashMap::new();
    let mut cobol_copybooks: HashMap<String, Vec<&'a SymbolRecord>> = HashMap::new();

    for sym in symbols {
        by_id.insert(sym.id.as_str(), sym);

        if sym.language == "cobol" {
            if sym.kind == "Program" {
                cobol_programs
                    .entry(sym.name.to_ascii_uppercase())
                    .or_default()
                    .push(sym);
            } else if sym.kind == "Copybook" {
                cobol_copybooks
                    .entry(sym.name.to_ascii_uppercase())
                    .or_default()
                    .push(sym);
            }
        }

        // Index both `Outer$Inner` and inner simple name `Inner`
        by_simple_name
            .entry(sym.name.clone())
            .or_default()
            .push(sym);
        if let Some((_, inner_simple)) = sym.name.rsplit_once('$') {
            by_simple_name
                .entry(inner_simple.to_string())
                .or_default()
                .push(sym);
        }

        let qname = if sym.qualified_name.is_empty() {
            if sym.package_name.is_empty() {
                sym.name.clone()
            } else {
                format!("{}.{}", sym.package_name, sym.name)
            }
        } else {
            sym.qualified_name.clone()
        };
        by_fqn_normalized
            .entry(qname.replace('$', "."))
            .or_default()
            .push(sym);
    }

    let mut allowed_dep_projects: HashMap<i64, HashSet<i64>> = HashMap::new();
    let mut confirmed_dep_projects: HashMap<i64, HashSet<i64>> = HashMap::new();
    for p in projects {
        let mut set = HashSet::new();
        let mut confirmed = HashSet::new();
        set.insert(p.id);
        confirmed.insert(p.id);
        for dep in &p.dependencies {
            for target_p in projects {
                if project_matches_dependency(dep, target_p) {
                    set.insert(target_p.id);
                    if dependency_version_verified(dep, target_p) { confirmed.insert(target_p.id); }
                }
            }
        }
        allowed_dep_projects.insert(p.id, set);
        confirmed_dep_projects.insert(p.id, confirmed);
    }

    let mut beans_by_id: HashMap<&'a str, Vec<&'a ConfigBeanBinding>> = HashMap::new();
    let mut beans_by_owner_class: HashMap<String, Vec<&'a ConfigBeanBinding>> = HashMap::new();
    for b in config_beans {
        beans_by_id.entry(b.id.as_str()).or_default().push(b);
        beans_by_owner_class
            .entry(b.class_name.replace('$', "."))
            .or_default()
            .push(b);
    }

    ResolverContext {
        by_id,
        by_simple_name,
        by_fqn_normalized,
        cobol_programs,
        cobol_copybooks,
        allowed_dep_projects,
        confirmed_dep_projects,
        has_project_metadata: !projects.is_empty(),
        beans_by_id,
        beans_by_owner_class,
    }
}

fn exact_dependency_version(version: Option<&str>) -> Option<&str> {
    version.map(str::trim).filter(|value| !value.is_empty()
        && !value.contains("${") && !value.contains(['[', ']', '(', ')', ',', '+'])
        && !matches!(*value, "LATEST" | "RELEASE"))
}

fn dependency_version_verified(dep: &MavenDependency, target: &ProjectRecord) -> bool {
    matches!((exact_dependency_version(dep.version.as_deref()), exact_dependency_version(target.artifact_version.as_deref())), (Some(requested), Some(actual)) if requested == actual)
}

pub(crate) fn project_matches_dependency(dep: &MavenDependency, target: &ProjectRecord) -> bool {
    let group = dep.group_id.trim();
    let artifact = dep.artifact_id.trim();
    let versions_compatible = match (exact_dependency_version(dep.version.as_deref()), exact_dependency_version(target.artifact_version.as_deref())) {
        (Some(requested), Some(actual)) => requested == actual,
        _ => true, // Ranges, inherited configuration and absent versions remain unverified.
    };
    !group.is_empty() && !artifact.is_empty() && !group.contains("${") && !artifact.contains("${")
        && target.group_id.as_deref() == Some(group)
        && target.artifact_id.as_deref() == Some(artifact)
        && versions_compatible
}

fn visible_single_type<'a>(owner: &SymbolRecord, target: &'a SymbolRecord, evidence_kind: EvidenceKind, rule: &'static str, ctx: &ResolverContext<'a>) -> TypeResolution<'a> {
    if owner.project_id != target.project_id && !ctx.confirmed_dep_projects.get(&owner.project_id).is_some_and(|set| set.contains(&target.project_id)) {
        TypeResolution::Ambiguous { candidates: vec![target], rule: "dependency_version_unverified" }
    } else {
        TypeResolution::Resolved { symbol: target, evidence_kind, rule }
    }
}

fn filter_by_project_visibility<'a>(
    owner: &SymbolRecord,
    candidates: &[&'a SymbolRecord],
    ctx: &ResolverContext<'a>,
) -> Vec<&'a SymbolRecord> {
    let visible: Vec<&'a SymbolRecord> = if ctx.has_project_metadata {
        if let Some(allowed) = ctx.allowed_dep_projects.get(&owner.project_id) {
            candidates
                .iter()
                .copied()
                .filter(|s| allowed.contains(&s.project_id))
                .collect()
        } else { Vec::new() }
    } else { candidates.iter().copied().filter(|s| s.project_id == owner.project_id).collect() };
    let qualified: HashSet<_> = visible.iter().map(|s| s.qualified_name.replace('$', ".")).collect();
    if qualified.len() > 1 { return visible; }
    let same_proj: Vec<_> = visible.iter().copied().filter(|s| s.project_id == owner.project_id).collect();
    if same_proj.is_empty() { visible } else { same_proj }
}

fn resolve_type_in_context<'a>(
    owner: &'a SymbolRecord,
    raw_type: &str,
    ctx: &ResolverContext<'a>,
) -> TypeResolution<'a> {
    let clean = strip_generics_and_arrays(raw_type);
    if clean.is_empty() {
        return TypeResolution::Unresolved;
    }
    if is_java_primitive(clean) {
        return TypeResolution::Primitive;
    }

    // 1. Qualified reference (`pkg.Foo` or `Outer.Inner`)
    if clean.contains('.') {
        let norm = clean.replace('$', ".");
        if let Some(cands) = ctx.by_fqn_normalized.get(&norm) {
            let visible = filter_by_project_visibility(owner, cands, ctx);
            return match visible.as_slice() {
                [only] => visible_single_type(owner, only, EvidenceKind::ExplicitDeclaration, "qualified_type_reference", ctx),
                many if !many.is_empty() => TypeResolution::Ambiguous {
                    candidates: many.to_vec(),
                    rule: "ambiguous_qualified_type",
                },
                _ => TypeResolution::Unresolved,
            };
        }

        // Relative nested qualification (`Outer.Inner` where `Outer` resolves in `owner`'s scope)
        if let Some((outer_part, inner_part)) = clean.split_once('.') {
            if let TypeResolution::Resolved {
                symbol: outer_sym, ..
            } = resolve_type_in_context(owner, outer_part, ctx)
            {
                let nested_fqn = if outer_sym.package_name.is_empty() {
                    format!("{}.{}", outer_sym.name.replace('$', "."), inner_part)
                } else {
                    format!(
                        "{}.{}.{}",
                        outer_sym.package_name,
                        outer_sym.name.replace('$', "."),
                        inner_part
                    )
                };
                if let Some(cands) = ctx.by_fqn_normalized.get(&nested_fqn) {
                    let visible = filter_by_project_visibility(owner, cands, ctx);
                    if let [only] = visible.as_slice() {
                        return visible_single_type(owner, only, EvidenceKind::ExplicitDeclaration, "relative_nested_type", ctx);
                    }
                }
            }
        }

        if is_known_external_fqn(clean) {
            return TypeResolution::External {
                qualified_or_name: clean.to_string(),
                rule: "external_qualified_namespace",
            };
        }
        return TypeResolution::Unresolved;
    }

    // 2. Self or enclosing/nested member type scope
    if clean == owner.name || owner.name.ends_with(&format!("${clean}")) {
        return TypeResolution::Resolved {
            symbol: owner,
            evidence_kind: EvidenceKind::ExplicitDeclaration,
            rule: "self_type_scope",
        };
    }

    let owner_q = if owner.qualified_name.is_empty() {
        if owner.package_name.is_empty() {
            owner.name.clone()
        } else {
            format!("{}.{}", owner.package_name, owner.name)
        }
    } else {
        owner.qualified_name.clone()
    };
    let nested_under_owner = format!("{}.{}", owner_q.replace('$', "."), clean);
    if let Some(cands) = ctx.by_fqn_normalized.get(&nested_under_owner) {
        let visible = filter_by_project_visibility(owner, cands, ctx);
        if let [only] = visible.as_slice() {
            return visible_single_type(owner, only, EvidenceKind::ExplicitDeclaration, "member_nested_type", ctx);
        }
    }
    if let Some(enc_id) = &owner.enclosing_symbol_id {
        if let Some(&enc_sym) = ctx.by_id.get(enc_id.as_str()) {
            if enc_sym.name == clean || enc_sym.name.ends_with(&format!("${clean}")) {
                return TypeResolution::Resolved {
                    symbol: enc_sym,
                    evidence_kind: EvidenceKind::ExplicitDeclaration,
                    rule: "enclosing_outer_type",
                };
            }
            let sibling_fqn = format!(
                "{}.{}",
                if enc_sym.package_name.is_empty() {
                    enc_sym.name.replace('$', ".")
                } else {
                    format!("{}.{}", enc_sym.package_name, enc_sym.name.replace('$', "."))
                },
                clean
            );
            if let Some(cands) = ctx.by_fqn_normalized.get(&sibling_fqn) {
                let visible = filter_by_project_visibility(owner, cands, ctx);
                if let [only] = visible.as_slice() {
                    return visible_single_type(owner, only, EvidenceKind::ExplicitDeclaration, "sibling_nested_type", ctx);
                }
            }
        }
    }

    // 3. Explicit single-type imports (`import a.b.Foo;`)
    let explicit_imports: Vec<&String> = owner
        .imports
        .iter()
        .filter(|imp| !imp.ends_with(".*"))
        .filter(|imp| {
            imp.rsplit(['.', '$'])
                .next()
                .map(|last| last == clean)
                .unwrap_or(false)
        })
        .collect();

    if explicit_imports.len() > 1 {
        return TypeResolution::Ambiguous {
            candidates: Vec::new(),
            rule: "conflicting_explicit_imports",
        };
    }
    if let [imp] = explicit_imports.as_slice() {
        let norm_imp = imp.replace('$', ".");
        if let Some(cands) = ctx.by_fqn_normalized.get(&norm_imp) {
            let visible = filter_by_project_visibility(owner, cands, ctx);
            return match visible.as_slice() {
                [only] => visible_single_type(owner, only, EvidenceKind::ExplicitDeclaration, "explicit_import", ctx),
                [] => TypeResolution::External {
                    qualified_or_name: (*imp).clone(),
                    rule: "imported_type_not_visible_in_project_dependencies",
                },
                many => TypeResolution::Ambiguous {
                    candidates: many.to_vec(),
                    rule: "duplicate_imported_fqn_across_projects",
                },
            };
        }
        return TypeResolution::External {
            qualified_or_name: (*imp).clone(),
            rule: "imported_external_type",
        };
    }

    // 4. Same package (`owner.package_name`)
    if let Some(cands) = ctx.by_simple_name.get(clean) {
        let same_pkg_same_proj: Vec<&'a SymbolRecord> = cands
            .iter()
            .copied()
            .filter(|s| {
                s.package_name == owner.package_name
                    && s.project_id == owner.project_id
                    && s.enclosing_symbol_id.is_none()
            })
            .collect();
        if let [only] = same_pkg_same_proj.as_slice() {
            return TypeResolution::Resolved {
                symbol: *only,
                evidence_kind: EvidenceKind::StaticDeduction,
                rule: "same_package_same_project",
            };
        }
        if same_pkg_same_proj.len() > 1 {
            return TypeResolution::Ambiguous {
                candidates: same_pkg_same_proj,
                rule: "duplicate_type_in_same_package",
            };
        }

        let same_pkg_any: Vec<&'a SymbolRecord> = cands
            .iter()
            .copied()
            .filter(|s| s.package_name == owner.package_name && s.enclosing_symbol_id.is_none())
            .collect();
        if !same_pkg_any.is_empty() {
            let visible = filter_by_project_visibility(owner, &same_pkg_any, ctx);
            return match visible.as_slice() {
                [only] => visible_single_type(owner, only, EvidenceKind::StaticDeduction, "same_package_cross_module", ctx),
                [] => TypeResolution::Unresolved,
                many => TypeResolution::Ambiguous {
                    candidates: many.to_vec(),
                    rule: "ambiguous_split_package",
                },
            };
        }
    }

    // 5. Wildcard imports (`import pkg.*;`)
    let wildcard_pkgs: Vec<&str> = owner
        .imports
        .iter()
        .filter_map(|imp| imp.strip_suffix(".*"))
        .collect();
    if !wildcard_pkgs.is_empty() {
        let mut wildcard_matches: Vec<&'a SymbolRecord> = Vec::new();
        for pkg in &wildcard_pkgs {
            let candidate_fqn = format!("{pkg}.{clean}");
            if let Some(cands) = ctx.by_fqn_normalized.get(&candidate_fqn) {
                wildcard_matches.extend(cands.iter().copied());
            }
        }
        if !wildcard_matches.is_empty() {
            // Deduplicate by symbol ID
            let mut seen = HashSet::new();
            wildcard_matches.retain(|s| seen.insert(s.id.as_str()));
            let visible = filter_by_project_visibility(owner, &wildcard_matches, ctx);
            return match visible.as_slice() {
                [only] => visible_single_type(owner, only, EvidenceKind::StaticDeduction, "wildcard_import_unique", ctx),
                [] => TypeResolution::Unresolved,
                many => TypeResolution::Ambiguous {
                    candidates: many.to_vec(),
                    rule: "ambiguous_wildcard_imports",
                },
            };
        }
        if wildcard_pkgs.iter().any(|pkg| is_known_external_fqn(pkg)) && is_common_jdk_simple_type(clean)
        {
            return TypeResolution::External {
                qualified_or_name: clean.to_string(),
                rule: "wildcard_external_jdk_type",
            };
        }
    }

    // 6. Implicit `java.lang.*`
    if is_java_lang_type(clean) {
        return TypeResolution::External {
            qualified_or_name: format!("java.lang.{clean}"),
            rule: "implicit_java_lang",
        };
    }

    TypeResolution::Unresolved
}

fn resolve_and_emit_field_dependency<'a>(
    sym: &'a SymbolRecord,
    field_name: &str,
    line: usize,
    dep_type: &str,
    ctx: &ResolverContext<'a>,
    impls_by_interface_id: &HashMap<&str, Vec<&'a SymbolRecord>>,
    collector: &mut EdgeCollector,
) {
    if let TypeResolution::Resolved {
        symbol: declared,
        evidence_kind,
        rule,
    } = resolve_type_in_context(sym, dep_type, ctx)
    {
        if declared.kind == "Interface" {
            if let Some(impls) = impls_by_interface_id.get(declared.id.as_str()) {
                let multi = impls.len() > 1;
                for &target in impls {
                    if target.id != sym.id {
                        collector.record(EdgeRecord {
                            source_id: sym.id.clone(),
                            target_id: target.id.clone(),
                            source_method: None,
                            target_method: None,
                            source_callable_id: None,
                            target_callable_id: None,
                            edge_kind: "DEPENDS_ON".into(),
                            label: Some(field_name.to_string()),
                            resolution_state: if multi {
                                ResolutionState::MultipleCandidates
                            } else {
                                ResolutionState::ResolvedStatically
                            },
                            evidence_kind: evidence_kind.clone(),
                            evidences: vec![EvidenceItem {
                                kind: evidence_kind.clone(),
                                rule: rule.into(),
                                file_path: sym.file_path.clone(),
                                line,
                                column: 1,
                                detail: format!(
                                    "Campo '{}' referencia contrato '{}' implementado por '{}'",
                                    field_name, declared.name, target.name
                                ),
                                runtime_dependent: true,
                                limitation: Some("Implementação concreta depende de injeção/runtime".into()),
                            }],
                            occurrence_count: 1,
                            runtime_dependent: true,
                        });
                    }
                }
                return;
            }
        }

        if declared.id != sym.id {
            collector.record(EdgeRecord {
                source_id: sym.id.clone(),
                target_id: declared.id.clone(),
                source_method: None,
                target_method: None,
                source_callable_id: None,
                target_callable_id: None,
                edge_kind: "DEPENDS_ON".into(),
                label: Some(field_name.to_string()),
                resolution_state: ResolutionState::ResolvedStatically,
                evidence_kind: evidence_kind.clone(),
                evidences: vec![EvidenceItem {
                    kind: evidence_kind,
                    rule: rule.into(),
                    file_path: sym.file_path.clone(),
                    line,
                    column: 1,
                    detail: format!("Campo '{}' declarado com tipo '{}'", field_name, declared.name),
                    runtime_dependent: false,
                    limitation: None,
                }],
                occurrence_count: 1,
                runtime_dependent: false,
            });
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_java_call_site<'a>(
    sym: &'a SymbolRecord,
    method: &MethodSummary,
    call: &MethodCallSite,
    local_types: &HashMap<&str, &str>,
    field_types: &HashMap<String, String>,
    expr_return_types: &HashMap<String, String>,
    ctx: &ResolverContext<'a>,
    impls_by_interface_id: &HashMap<&str, Vec<&'a SymbolRecord>>,
    super_by_symbol_id: &HashMap<&str, &'a SymbolRecord>,
    collector: &mut EdgeCollector,
    occurrences: &mut Vec<RelationOccurrence>,
    stats: &mut CallResolutionStats,
    next_occ_id: &mut dyn FnMut(i64) -> String,
) -> Option<String> {
    let arity = if call.call_kind == "method_ref" {
        None
    } else {
        Some(call.arguments.len())
    };
    let expr_display = match &call.qualifier {
        Some(q) if call.call_kind == "constructor" => {
            format!("new {q}({})", call.arguments.join(", "))
        }
        Some(q) => format!("{q}.{}({})", call.method_name, call.arguments.join(", ")),
        None => format!("{}({})", call.method_name, call.arguments.join(", ")),
    };

    // Determine receiver type name & provenance rule
    let mut receiver_field_name: Option<&str> = None;
    let (receiver_type_str, receiver_rule): (Option<String>, &'static str) =
        match call.call_kind.as_str() {
            "constructor" => (call.qualifier.clone(), "constructor_instantiation"),
            "super" => (sym.superclass.clone(), "super_invocation"),
            "chained" => {
                let chained_type = call
                    .chained_from
                    .as_deref()
                    .and_then(|cf| lookup_chained_return_type(expr_return_types, cf));
                (chained_type, "chained_return_type")
            }
            _ => match call.qualifier.as_deref() {
                None | Some("this") => (Some(sym.name.clone()), "implicit_this_receiver"),
                Some("super") => (sym.superclass.clone(), "super_invocation"),
                Some(q) => {
                    if let Some(&lv_t) = local_types.get(q) {
                        (Some(lv_t.to_string()), "local_or_parameter_scope")
                    } else if let Some(ft) = field_types.get(q) {
                        receiver_field_name = Some(q);
                        (Some(ft.clone()), "field_or_inherited_field")
                    } else {
                        (Some(q.to_string()), "static_or_qualified_receiver")
                    }
                }
            },
        };

    let Some(type_str) = receiver_type_str else {
        stats.unresolved_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: if call.call_kind == "constructor" {
                "INSTANTIATES".into()
            } else {
                "CALLS".into()
            },
            expression: expr_display,
            receiver: call.qualifier.clone(),
            target_name: call.method_name.clone(),
            arity,
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            resolution_state: ResolutionState::Unresolved,
            candidate_symbol_ids: Vec::new(),
            candidate_callable_ids: Vec::new(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::StaticDeduction,
                rule: receiver_rule.into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                detail: "Tipo de retorno do receptor encadeado não pôde ser deduzido estaticamente".into(),
                runtime_dependent: false,
                limitation: Some("Retorno anterior fora do escopo analisado".into()),
            }],
        });
        return None;
    };

    let declared_sym = match resolve_type_in_context(sym, &type_str, ctx) {
        TypeResolution::Resolved { symbol, .. } => symbol,
        TypeResolution::External {
            qualified_or_name,
            rule,
        } => {
            stats.external_calls += 1;
            occurrences.push(RelationOccurrence {
                id: next_occ_id(sym.project_id),
                project_id: sym.project_id,
                source_symbol_id: sym.id.clone(),
                source_callable_id: Some(method.id.clone()),
                source_method: Some(method.name.clone()),
                relation_kind: if call.call_kind == "constructor" {
                    "INSTANTIATES".into()
                } else {
                    "CALLS".into()
                },
                expression: expr_display,
                receiver: call.qualifier.clone(),
                target_name: call.method_name.clone(),
                arity,
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                resolution_state: ResolutionState::External,
                candidate_symbol_ids: Vec::new(),
                candidate_callable_ids: Vec::new(),
                evidences: vec![EvidenceItem {
                    kind: EvidenceKind::ExplicitDeclaration,
                    rule: rule.into(),
                    file_path: sym.file_path.clone(),
                    line: call.line,
                    column: call.column.max(1),
                    detail: format!("Destino pertence à dependência externa '{qualified_or_name}'"),
                    runtime_dependent: false,
                    limitation: Some("Código-fonte externo não incluído no ambiente".into()),
                }],
            });
            return None;
        }
        TypeResolution::Ambiguous { candidates, rule } => {
            let version_unverified = rule == "dependency_version_unverified";
            if version_unverified { stats.unresolved_calls += 1; } else { stats.ambiguous_calls += 1; }
            occurrences.push(RelationOccurrence {
                id: next_occ_id(sym.project_id),
                project_id: sym.project_id,
                source_symbol_id: sym.id.clone(),
                source_callable_id: Some(method.id.clone()),
                source_method: Some(method.name.clone()),
                relation_kind: if call.call_kind == "constructor" { "INSTANTIATES".into() } else { "CALLS".into() },
                expression: expr_display,
                receiver: call.qualifier.clone(),
                target_name: call.method_name.clone(),
                arity,
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                resolution_state: if version_unverified { ResolutionState::Unresolved } else { ResolutionState::MultipleCandidates },
                candidate_symbol_ids: candidates.iter().map(|c| c.id.clone()).collect(),
                candidate_callable_ids: Vec::new(),
                evidences: vec![EvidenceItem {
                    kind: EvidenceKind::StaticDeduction,
                    rule: rule.into(),
                    file_path: sym.file_path.clone(),
                    line: call.line,
                    column: call.column.max(1),
                    detail: if version_unverified { format!("Tipo receptor '{type_str}' é candidato, mas a versão da dependência não foi verificada") } else { format!("Tipo receptor '{type_str}' possui múltiplos candidatos ambíguos") },
                    runtime_dependent: false,
                    limitation: Some(if version_unverified { "Versão Maven ausente, dinâmica ou em intervalo não foi resolvida".into() } else { "Ambiguidade de pacotes/imports não resolvida".into() }),
                }],
            });
            return None;
        }
        TypeResolution::Primitive | TypeResolution::Unresolved => {
            stats.unresolved_calls += 1;
            occurrences.push(RelationOccurrence {
                id: next_occ_id(sym.project_id),
                project_id: sym.project_id,
                source_symbol_id: sym.id.clone(),
                source_callable_id: Some(method.id.clone()),
                source_method: Some(method.name.clone()),
                relation_kind: if call.call_kind == "constructor" {
                    "INSTANTIATES".into()
                } else {
                    "CALLS".into()
                },
                expression: expr_display,
                receiver: call.qualifier.clone(),
                target_name: call.method_name.clone(),
                arity,
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                resolution_state: ResolutionState::Unresolved,
                candidate_symbol_ids: Vec::new(),
                candidate_callable_ids: Vec::new(),
                evidences: vec![EvidenceItem {
                    kind: EvidenceKind::StaticDeduction,
                    rule: receiver_rule.into(),
                    file_path: sym.file_path.clone(),
                    line: call.line,
                    column: call.column.max(1),
                    detail: format!("Receptor ou tipo '{type_str}' não encontrado nas fontes analisadas"),
                    runtime_dependent: false,
                    limitation: Some("Declaração fora do conjunto analisado".into()),
                }],
            });
            return None;
        }
    };

    // Constructor instantiation (`new Foo(...)`)
    if call.call_kind == "constructor" {
        let matched_ctors = select_overload_candidates(
            declared_sym,
            &call.method_name,
            true,
            arity,
            &call.arguments,
            local_types,
            field_types,
            super_by_symbol_id,
        );
        let (res_state, target_cid, cand_cids) = match matched_ctors.as_slice() {
            [(_, only)] => (
                ResolutionState::ResolvedStatically,
                Some(only.id.clone()),
                vec![only.id.clone()],
            ),
            [] if arity == Some(0)
                && !declared_sym
                    .methods
                    .iter()
                    .any(|m| m.callable_kind == "constructor") =>
            {
                // Implicit default zero-arg Java constructor
                (ResolutionState::ResolvedStatically, None, Vec::new())
            }
            many if !many.is_empty() => (
                ResolutionState::MultipleCandidates,
                None,
                many.iter().map(|(_, m)| m.id.clone()).collect(),
            ),
            _ => (ResolutionState::Unresolved, None, Vec::new()),
        };

        match res_state {
            ResolutionState::ResolvedStatically => stats.resolved_calls += 1,
            ResolutionState::MultipleCandidates => stats.ambiguous_calls += 1,
            _ => stats.unresolved_calls += 1,
        }

        let ev = EvidenceItem {
            kind: EvidenceKind::ExplicitDeclaration,
            rule: "object_creation_expression".into(),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            detail: format!("new {}({})", declared_sym.name, call.arguments.join(", ")),
            runtime_dependent: false,
            limitation: None,
        };

        if res_state != ResolutionState::Unresolved {
            collector.record(EdgeRecord {
                source_id: sym.id.clone(),
                target_id: declared_sym.id.clone(),
                source_method: Some(method.name.clone()),
                target_method: Some(declared_sym.name.clone()),
                source_callable_id: Some(method.id.clone()),
                target_callable_id: target_cid,
                edge_kind: "INSTANTIATES".into(),
                label: Some(format!("new {}()", declared_sym.name)),
                resolution_state: res_state.clone(),
                evidence_kind: EvidenceKind::ExplicitDeclaration,
                evidences: vec![ev.clone()],
                occurrence_count: 1,
                runtime_dependent: false,
            });
        }

        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: "INSTANTIATES".into(),
            expression: expr_display,
            receiver: Some(declared_sym.name.clone()),
            target_name: declared_sym.name.clone(),
            arity,
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            resolution_state: res_state,
            candidate_symbol_ids: vec![declared_sym.id.clone()],
            candidate_callable_ids: cand_cids,
            evidences: vec![ev],
        });

        return Some(declared_sym.qualified_name.clone());
    }

    // Check if Java call invokes a CICS connector passing a COBOL program literal (e.g. `"ENDP0042"`)
    if declared_sym.stereotype == "CICS" {
        for lit in &call.arg_literals {
            let prog_key = lit.trim().to_ascii_uppercase();
            if let Some(cobol_targets) = ctx.cobol_programs.get(&prog_key) {
                for &cbl_sym in cobol_targets {
                    let cics_ev = EvidenceItem {
                        kind: EvidenceKind::ConfigurationBinding,
                        rule: "java_cics_program_literal".into(),
                        file_path: sym.file_path.clone(),
                        line: call.line,
                        column: call.column.max(1),
                        detail: format!(
                            "Conector CICS '{}' referencia programa COBOL '{}'",
                            declared_sym.name, cbl_sym.name
                        ),
                        runtime_dependent: true,
                        limitation: Some("Roteamento CICS depende da região mainframe em runtime".into()),
                    };
                    // Link both the CICS gateway and caller to the COBOL Program
                    collector.record(EdgeRecord {
                        source_id: declared_sym.id.clone(),
                        target_id: cbl_sym.id.clone(),
                        source_method: Some(call.method_name.clone()),
                        target_method: cbl_sym.methods.first().map(|m| m.name.clone()),
                        source_callable_id: None,
                        target_callable_id: cbl_sym.methods.first().map(|m| m.id.clone()),
                        edge_kind: "CICS_LINKS".into(),
                        label: Some(format!("CICS PROGRAM '{}'", cbl_sym.name)),
                        resolution_state: ResolutionState::ResolvedStatically,
                        evidence_kind: EvidenceKind::ConfigurationBinding,
                        evidences: vec![cics_ev.clone()],
                        occurrence_count: 1,
                        runtime_dependent: true,
                    });
                    occurrences.push(RelationOccurrence {
                        id: next_occ_id(sym.project_id),
                        project_id: sym.project_id,
                        source_symbol_id: sym.id.clone(),
                        source_callable_id: Some(method.id.clone()),
                        source_method: Some(method.name.clone()),
                        relation_kind: "CICS_LINKS".into(),
                        expression: expr_display.clone(),
                        receiver: Some(declared_sym.name.clone()),
                        target_name: cbl_sym.name.clone(),
                        arity: Some(call.arguments.len()),
                        file_path: sym.file_path.clone(),
                        line: call.line,
                        column: call.column.max(1),
                        resolution_state: ResolutionState::ResolvedStatically,
                        candidate_symbol_ids: vec![cbl_sym.id.clone()],
                        candidate_callable_ids: cbl_sym
                            .methods
                            .first()
                            .map(|m| vec![m.id.clone()])
                            .unwrap_or_default(),
                        evidences: vec![cics_ev],
                    });
                }
            }
        }
    }

    // Determine target symbols (handling Interface dispatch + Spring XML bean wiring!)
    let mut xml_binding_evidence: Option<(EvidenceItem, bool)> = None; // (evidence, is_conditional)
    let target_symbols: Vec<&'a SymbolRecord> = if declared_sym.kind == "Interface" {
        if let Some(field_name) = receiver_field_name {
            if let Some((wired_sym, ev, is_cond)) =
                resolve_xml_wired_implementation(sym, field_name, ctx)
            {
                xml_binding_evidence = Some((ev, is_cond));
                if !is_cond {
                    vec![wired_sym]
                } else {
                    impls_by_interface_id
                        .get(declared_sym.id.as_str())
                        .cloned()
                        .unwrap_or_else(|| vec![wired_sym])
                }
            } else {
                impls_by_interface_id
                    .get(declared_sym.id.as_str())
                    .cloned()
                    .unwrap_or_else(|| vec![declared_sym])
            }
        } else {
            impls_by_interface_id
                .get(declared_sym.id.as_str())
                .cloned()
                .unwrap_or_else(|| vec![declared_sym])
        }
    } else {
        vec![declared_sym]
    };

    let is_interface_dispatch = declared_sym.kind == "Interface";
    let mut matched_pairs: Vec<(&'a SymbolRecord, &'a MethodSummary)> = Vec::new();
    for &t_sym in &target_symbols {
        let overloads = select_overload_candidates(
            t_sym,
            &call.method_name,
            false,
            arity,
            &call.arguments,
            local_types,
            field_types,
            super_by_symbol_id,
        );
        matched_pairs.extend(overloads);
    }

    // Deduplicate in case two subclasses inherit the exact same superclass method ID
    let mut seen_callable = HashSet::new();
    matched_pairs.retain(|(ts, tm)| seen_callable.insert((ts.id.as_str(), tm.id.as_str())));

    // A return type is written in the callee's import/package context, not the caller's.
    // Only propagate a type when all resolved candidates agree; choosing the first
    // overload would invent a destination for a later chained invocation.
    let return_types: HashSet<String> = matched_pairs.iter().filter_map(|(owner, target)| {
        match resolve_type_in_context(owner, &target.return_type, ctx) {
            TypeResolution::Resolved { symbol, .. } => Some(if symbol.package_name.is_empty() {
                symbol.name.clone()
            } else {
                format!("{}.{}", symbol.package_name, symbol.name)
            }),
            _ => None,
        }
    }).collect();
    let return_type_hint = if !matched_pairs.is_empty() && return_types.len() == 1 &&
        matched_pairs.iter().all(|(owner, target)| matches!(resolve_type_in_context(owner, &target.return_type, ctx), TypeResolution::Resolved { .. })) {
        return_types.into_iter().next()
    } else { None };

    if matched_pairs.is_empty() {
        // Preserve legacy boundary behavior for CICS/DB connectors without source methods if applicable
        if declared_sym.stereotype == "CICS" || declared_sym.stereotype == "DB" {
            stats.resolved_calls += 1;
            let ev = EvidenceItem {
                kind: EvidenceKind::StaticDeduction,
                rule: receiver_rule.into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                detail: format!("Chamada de fronteira {}.{}()", declared_sym.name, call.method_name),
                runtime_dependent: true,
                limitation: None,
            };
            collector.record(EdgeRecord {
                source_id: sym.id.clone(),
                target_id: declared_sym.id.clone(),
                source_method: Some(method.name.clone()),
                target_method: Some(call.method_name.clone()),
                source_callable_id: Some(method.id.clone()),
                target_callable_id: None,
                edge_kind: "CALLS".into(),
                label: Some(format_call_label(call)),
                resolution_state: ResolutionState::ResolvedStatically,
                evidence_kind: EvidenceKind::StaticDeduction,
                evidences: vec![ev.clone()],
                occurrence_count: 1,
                runtime_dependent: true,
            });
            occurrences.push(RelationOccurrence {
                id: next_occ_id(sym.project_id),
                project_id: sym.project_id,
                source_symbol_id: sym.id.clone(),
                source_callable_id: Some(method.id.clone()),
                source_method: Some(method.name.clone()),
                relation_kind: "CALLS".into(),
                expression: expr_display,
                receiver: call.qualifier.clone(),
                target_name: call.method_name.clone(),
                arity,
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                resolution_state: ResolutionState::ResolvedStatically,
                candidate_symbol_ids: vec![declared_sym.id.clone()],
                candidate_callable_ids: Vec::new(),
                evidences: vec![ev],
            });
            return return_type_hint;
        }

        stats.unresolved_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: "CALLS".into(),
            expression: expr_display,
            receiver: call.qualifier.clone(),
            target_name: call.method_name.clone(),
            arity,
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            resolution_state: ResolutionState::Unresolved,
            candidate_symbol_ids: vec![declared_sym.id.clone()],
            candidate_callable_ids: Vec::new(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::StaticDeduction,
                rule: "callable_signature_mismatch".into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                detail: format!(
                    "Nenhum método '{}' compatível com aridade {:?} em '{}'",
                    call.method_name, arity, declared_sym.name
                ),
                runtime_dependent: false,
                limitation: Some("Método herdado de tipo externo ou assinatura incompatível".into()),
            }],
        });
        return return_type_hint;
    }

    let is_ambiguous = matched_pairs.len() > 1
        || xml_binding_evidence
            .as_ref()
            .map(|(_, cond)| *cond)
            .unwrap_or(false);
    let res_state = if is_ambiguous {
        stats.ambiguous_calls += 1;
        ResolutionState::MultipleCandidates
    } else {
        stats.resolved_calls += 1;
        ResolutionState::ResolvedStatically
    };

    let (ev_kind, mut ev_list) = if let Some((xml_ev, _)) = xml_binding_evidence {
        (EvidenceKind::ConfigurationBinding, vec![xml_ev])
    } else {
        (EvidenceKind::StaticDeduction, Vec::new())
    };

    ev_list.push(EvidenceItem {
        kind: EvidenceKind::StaticDeduction,
        rule: receiver_rule.into(),
        file_path: sym.file_path.clone(),
        line: call.line,
        column: call.column.max(1),
        detail: if is_interface_dispatch {
            format!(
                "Despacho via interface '{}' ({} candidato(s) estático(s))",
                declared_sym.name,
                matched_pairs.len()
            )
        } else {
            format!("Resolvido para {}.{}", declared_sym.name, call.method_name)
        },
        runtime_dependent: is_interface_dispatch,
        limitation: if is_interface_dispatch {
            Some("Alvo concreto depende da instância injetada/criada em runtime".into())
        } else {
            None
        },
    });

    for (target_sym, target_m) in &matched_pairs {
        let is_self_recursive = target_sym.id == sym.id && target_m.id == method.id;
        let label = if is_self_recursive {
            format!("{}() [recursiva]", call.method_name)
        } else {
            format_call_label(call)
        };
        collector.record(EdgeRecord {
            source_id: sym.id.clone(),
            target_id: target_sym.id.clone(),
            source_method: Some(method.name.clone()),
            target_method: Some(target_m.name.clone()),
            source_callable_id: Some(method.id.clone()),
            target_callable_id: Some(target_m.id.clone()),
            edge_kind: "CALLS".into(),
            label: Some(label),
            resolution_state: res_state.clone(),
            evidence_kind: ev_kind.clone(),
            evidences: ev_list.clone(),
            occurrence_count: 1,
            runtime_dependent: is_interface_dispatch || is_ambiguous,
        });
    }

    occurrences.push(RelationOccurrence {
        id: next_occ_id(sym.project_id),
        project_id: sym.project_id,
        source_symbol_id: sym.id.clone(),
        source_callable_id: Some(method.id.clone()),
        source_method: Some(method.name.clone()),
        relation_kind: "CALLS".into(),
        expression: expr_display,
        receiver: call.qualifier.clone(),
        target_name: call.method_name.clone(),
        arity,
        file_path: sym.file_path.clone(),
        line: call.line,
        column: call.column.max(1),
        resolution_state: res_state,
        candidate_symbol_ids: matched_pairs.iter().map(|(s, _)| s.id.clone()).collect(),
        candidate_callable_ids: matched_pairs.iter().map(|(_, m)| m.id.clone()).collect(),
        evidences: ev_list,
    });

    return_type_hint
}

#[allow(clippy::too_many_arguments)]
fn select_overload_candidates<'a>(
    target_sym: &'a SymbolRecord,
    callable_name: &str,
    want_constructor: bool,
    arity: Option<usize>,
    call_args: &[String],
    local_types: &HashMap<&str, &str>,
    field_types: &HashMap<String, String>,
    super_by_symbol_id: &HashMap<&str, &'a SymbolRecord>,
) -> Vec<(&'a SymbolRecord, &'a MethodSummary)> {
    let mut pool: Vec<(&'a SymbolRecord, &'a MethodSummary)> = Vec::new();
    let mut cur_opt = Some(target_sym);
    let mut depth = 0usize;

    while let Some(cur) = cur_opt {
        if depth > 16 {
            break;
        }
        for m in &cur.methods {
            if want_constructor {
                if depth == 0 && m.callable_kind == "constructor" {
                    pool.push((target_sym, m));
                }
            } else if m.callable_kind != "constructor" && m.name == callable_name {
                // Subclass override shadows superclass method with identical normalized signature
                if !pool.iter().any(|(_, existing)| existing.signature == m.signature) {
                    pool.push((target_sym, m));
                }
            }
        }
        if want_constructor {
            break;
        }
        cur_opt = super_by_symbol_id.get(cur.id.as_str()).copied();
        depth += 1;
    }

    let Some(arg_count) = arity else {
        return pool;
    };

    let arity_matched: Vec<(&'a SymbolRecord, &'a MethodSummary)> = pool
        .into_iter()
        .filter(|(_, m)| {
            let p_len = m.parameters.len();
            let is_varargs = m
                .parameters
                .last()
                .map(|p| p.contains("..."))
                .unwrap_or(false);
            if is_varargs {
                arg_count + 1 >= p_len
            } else {
                p_len == arg_count
            }
        })
        .collect();

    if arity_matched.len() <= 1 {
        return arity_matched;
    }

    // Attempt static argument-type narrowing across same-arity overloads
    let inferred_arg_types: Vec<Option<String>> = call_args
        .iter()
        .map(|arg| infer_argument_simple_type(arg, local_types, field_types))
        .collect();

    if inferred_arg_types.iter().all(|t| t.is_none()) {
        return arity_matched;
    }

    let type_narrowed: Vec<(&'a SymbolRecord, &'a MethodSummary)> = arity_matched
        .iter()
        .copied()
        .filter(|(_, m)| {
            for (idx, maybe_arg_t) in inferred_arg_types.iter().enumerate() {
                let Some(arg_t) = maybe_arg_t else {
                    continue;
                };
                let Some(tp) = m.typed_parameters.get(idx) else {
                    continue;
                };
                let param_simple = strip_generics_and_arrays(&tp.param_type)
                    .rsplit(['.', '$'])
                    .next()
                    .unwrap_or(&tp.param_type);
                if !types_obviously_compatible(arg_t, param_simple) {
                    return false;
                }
            }
            true
        })
        .collect();

    if !type_narrowed.is_empty() {
        type_narrowed
    } else {
        arity_matched
    }
}

fn infer_argument_simple_type(
    arg: &str,
    local_types: &HashMap<&str, &str>,
    field_types: &HashMap<String, String>,
) -> Option<String> {
    let t = arg.trim();
    if t.is_empty() || t == "null" {
        return None;
    }
    if t.starts_with('"') && t.ends_with('"') {
        return Some("String".into());
    }
    if t.starts_with('\'') && t.ends_with('\'') {
        return Some("char".into());
    }
    if t == "true" || t == "false" {
        return Some("boolean".into());
    }
    if t.chars().all(|c| c.is_ascii_digit() || c == '_') {
        return Some("int".into());
    }
    if (t.ends_with('L') || t.ends_with('l'))
        && t[..t.len() - 1].chars().all(|c| c.is_ascii_digit())
    {
        return Some("long".into());
    }
    if let Some(rest) = t.strip_prefix("new ") {
        let ty = rest.split(['(', '<']).next().unwrap_or("").trim();
        let simple = ty.rsplit(['.', '$']).next().unwrap_or(ty);
        if !simple.is_empty() {
            return Some(simple.to_string());
        }
    }
    let clean_ident = t.trim_start_matches("this.");
    if let Some(&lt) = local_types.get(clean_ident) {
        return Some(
            strip_generics_and_arrays(lt)
                .rsplit(['.', '$'])
                .next()
                .unwrap_or(lt)
                .to_string(),
        );
    }
    if let Some(ft) = field_types.get(clean_ident) {
        return Some(
            strip_generics_and_arrays(ft)
                .rsplit(['.', '$'])
                .next()
                .unwrap_or(ft)
                .to_string(),
        );
    }
    None
}

fn types_obviously_compatible(arg_simple: &str, param_simple: &str) -> bool {
    if arg_simple.eq_ignore_ascii_case(param_simple) || param_simple == "Object" {
        return true;
    }
    matches!(
        (arg_simple, param_simple),
        ("int", "Integer" | "long" | "Long" | "double" | "Double" | "Number")
            | ("Integer", "int" | "long" | "Number")
            | ("long", "Long" | "double" | "Double" | "Number")
            | ("Long", "long" | "Number")
            | ("boolean", "Boolean")
            | ("Boolean", "boolean")
            | ("String", "CharSequence")
    )
}

fn resolve_xml_wired_implementation<'a>(
    owner: &SymbolRecord,
    field_name: &str,
    ctx: &ResolverContext<'a>,
) -> Option<(&'a SymbolRecord, EvidenceItem, bool)> {
    let owner_q = if owner.qualified_name.is_empty() {
        format!("{}.{}", owner.package_name, owner.name)
    } else {
        owner.qualified_name.clone()
    }
    .replace('$', ".");

    let owner_beans = ctx.beans_by_owner_class.get(&owner_q)?;
    for ob in owner_beans {
        for (prop, ref_id) in &ob.properties {
            if prop == field_name || prop == "<constructor-arg>" {
                if let Some(target_beans) = ctx.beans_by_id.get(ref_id.as_str()) {
                    for tb in target_beans {
                        if let Some(syms) = ctx
                            .by_fqn_normalized
                            .get(&tb.class_name.replace('$', "."))
                        {
                            if let Some(&target_sym) = syms.first() {
                                let cond = ob
                                    .profile_or_condition
                                    .clone()
                                    .or_else(|| tb.profile_or_condition.clone());
                                let is_cond = cond.is_some();
                                let ev = EvidenceItem {
                                    kind: EvidenceKind::ConfigurationBinding,
                                    rule: "spring_xml_property_wiring".into(),
                                    file_path: ob.file_path.clone(),
                                    line: ob.line,
                                    column: 1,
                                    detail: format!(
                                        "XML bean '{}' vincula '{}' -> bean '{}' ({})",
                                        ob.id, prop, tb.id, target_sym.name
                                    ),
                                    runtime_dependent: true,
                                    limitation: cond,
                                };
                                return Some((target_sym, ev, is_cond));
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

fn register_call_expression_return(
    table: &mut HashMap<String, String>,
    call: &MethodCallSite,
    ret_type: &str,
) {
    let clean_ret = ret_type.trim();
    if clean_ret.is_empty() || clean_ret == "void" {
        return;
    }
    match &call.qualifier {
        Some(q) if call.call_kind == "constructor" => {
            table.insert(
                normalize_expr_key(&format!("new {q}({})", call.arguments.join(","))),
                clean_ret.to_string(),
            );
            table.insert(
                normalize_expr_key(&format!("new {q}()")),
                clean_ret.to_string(),
            );
        }
        Some(q) => {
            table.insert(
                normalize_expr_key(&format!(
                    "{q}.{}({})",
                    call.method_name,
                    call.arguments.join(",")
                )),
                clean_ret.to_string(),
            );
            table.insert(
                normalize_expr_key(&format!("{q}.{}()", call.method_name)),
                clean_ret.to_string(),
            );
        }
        None => {
            table.insert(
                normalize_expr_key(&format!(
                    "{}({})",
                    call.method_name,
                    call.arguments.join(",")
                )),
                clean_ret.to_string(),
            );
            table.insert(
                normalize_expr_key(&format!("{}()", call.method_name)),
                clean_ret.to_string(),
            );
        }
    }
}

fn lookup_chained_return_type(table: &HashMap<String, String>, raw_chain: &str) -> Option<String> {
    let key = normalize_expr_key(raw_chain);
    if let Some(found) = table.get(&key) {
        return Some(found.clone());
    }
    // Fallback: strip inner argument text (`a.b(x, y)` -> `a.b()`)
    if let Some(open) = key.rfind('(') {
        if key.ends_with(')') {
            let skeleton = format!("{}()", &key[..open]);
            if let Some(found) = table.get(&skeleton) {
                return Some(found.clone());
            }
        }
    }
    None
}

fn normalize_expr_key(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

fn resolve_cobol_perform(
    sym: &SymbolRecord,
    method: &MethodSummary,
    call: &MethodCallSite,
    collector: &mut EdgeCollector,
    occurrences: &mut Vec<RelationOccurrence>,
    stats: &mut CallResolutionStats,
    next_occ_id: &mut dyn FnMut(i64) -> String,
) {
    let target_para = sym
        .methods
        .iter()
        .find(|m| m.name.eq_ignore_ascii_case(&call.method_name));
    if let Some(tm) = target_para {
        stats.resolved_calls += 1;
        let ev = EvidenceItem {
            kind: EvidenceKind::ExplicitDeclaration,
            rule: "cobol_perform_paragraph".into(),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            detail: format!("PERFORM {}", tm.name),
            runtime_dependent: false,
            limitation: None,
        };
        collector.record(EdgeRecord {
            source_id: sym.id.clone(),
            target_id: sym.id.clone(),
            source_method: Some(method.name.clone()),
            target_method: Some(tm.name.clone()),
            source_callable_id: Some(method.id.clone()),
            target_callable_id: Some(tm.id.clone()),
            edge_kind: "CALLS".into(),
            label: Some(format!("PERFORM {}", tm.name)),
            resolution_state: ResolutionState::ResolvedStatically,
            evidence_kind: EvidenceKind::ExplicitDeclaration,
            evidences: vec![ev.clone()],
            occurrence_count: 1,
            runtime_dependent: false,
        });
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: "CALLS".into(),
            expression: format!("PERFORM {}", call.method_name),
            receiver: None,
            target_name: tm.name.clone(),
            arity: Some(0),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            resolution_state: ResolutionState::ResolvedStatically,
            candidate_symbol_ids: vec![sym.id.clone()],
            candidate_callable_ids: vec![tm.id.clone()],
            evidences: vec![ev],
        });
    } else {
        stats.unresolved_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: "CALLS".into(),
            expression: format!("PERFORM {}", call.method_name),
            receiver: None,
            target_name: call.method_name.clone(),
            arity: Some(0),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            resolution_state: ResolutionState::Unresolved,
            candidate_symbol_ids: Vec::new(),
            candidate_callable_ids: Vec::new(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::ExplicitDeclaration,
                rule: "cobol_perform_unresolved".into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: 1,
                detail: format!("Parágrafo ou seção '{}' não encontrado no programa", call.method_name),
                runtime_dependent: false,
                limitation: Some("Pode estar definido em copybook procedural ausente".into()),
            }],
        });
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_cobol_or_cics_program_call(
    sym: &SymbolRecord,
    method: &MethodSummary,
    call: &MethodCallSite,
    ctx: &ResolverContext<'_>,
    collector: &mut EdgeCollector,
    occurrences: &mut Vec<RelationOccurrence>,
    stats: &mut CallResolutionStats,
    next_occ_id: &mut dyn FnMut(i64) -> String,
) {
    let is_dynamic = matches!(
        call.qualifier.as_deref(),
        Some("COBOL_DYNAMIC" | "CICS_DYNAMIC")
    );
    let edge_kind = if call.call_kind == "cics_link" {
        "CICS_LINKS"
    } else {
        "CALLS"
    };
    let expr = if call.call_kind == "cics_link" {
        format!("EXEC CICS LINK PROGRAM({})", call.method_name)
    } else {
        format!("CALL {}", call.method_name)
    };

    if is_dynamic {
        stats.unresolved_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: edge_kind.into(),
            expression: expr,
            receiver: call.qualifier.clone(),
            target_name: call.method_name.clone(),
            arity: Some(call.arguments.len()),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            resolution_state: ResolutionState::Unresolved,
            candidate_symbol_ids: Vec::new(),
            candidate_callable_ids: Vec::new(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::StaticDeduction,
                rule: "cobol_dynamic_call_variable".into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: 1,
                detail: format!(
                    "Alvo '{}' é variável de trabalho COBOL (CALL dinâmico dependente de runtime)",
                    call.method_name
                ),
                runtime_dependent: true,
                limitation: Some("Nome do subprograma resolvido apenas em execução".into()),
            }],
        });
        return;
    }

    let target_key = call.method_name.to_ascii_uppercase();
    if let Some(progs) = ctx.cobol_programs.get(&target_key) {
        let multi = progs.len() > 1;
        let res_state = if multi {
            stats.ambiguous_calls += 1;
            ResolutionState::MultipleCandidates
        } else {
            stats.resolved_calls += 1;
            ResolutionState::ResolvedStatically
        };
        let ev = EvidenceItem {
            kind: EvidenceKind::ExplicitDeclaration,
            rule: "cobol_static_program_call".into(),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            detail: expr.clone(),
            runtime_dependent: call.call_kind == "cics_link",
            limitation: None,
        };
        for &t_prog in progs {
            let entry = t_prog.methods.first();
            collector.record(EdgeRecord {
                source_id: sym.id.clone(),
                target_id: t_prog.id.clone(),
                source_method: Some(method.name.clone()),
                target_method: entry.map(|m| m.name.clone()),
                source_callable_id: Some(method.id.clone()),
                target_callable_id: entry.map(|m| m.id.clone()),
                edge_kind: edge_kind.into(),
                label: Some(expr.clone()),
                resolution_state: res_state.clone(),
                evidence_kind: EvidenceKind::ExplicitDeclaration,
                evidences: vec![ev.clone()],
                occurrence_count: 1,
                runtime_dependent: call.call_kind == "cics_link" || multi,
            });
        }
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: edge_kind.into(),
            expression: expr,
            receiver: None,
            target_name: target_key,
            arity: Some(call.arguments.len()),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            resolution_state: res_state,
            candidate_symbol_ids: progs.iter().map(|p| p.id.clone()).collect(),
            candidate_callable_ids: progs
                .iter()
                .filter_map(|p| p.methods.first().map(|m| m.id.clone()))
                .collect(),
            evidences: vec![ev],
        });
    } else {
        stats.external_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: edge_kind.into(),
            expression: expr,
            receiver: None,
            target_name: target_key,
            arity: Some(call.arguments.len()),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: 1,
            resolution_state: ResolutionState::External,
            candidate_symbol_ids: Vec::new(),
            candidate_callable_ids: Vec::new(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::ExplicitDeclaration,
                rule: "cobol_external_program_literal".into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: 1,
                detail: format!("Programa COBOL '{}' não está presente nos diretórios carregados", call.method_name),
                runtime_dependent: false,
                limitation: Some("Subprograma externo ao ambiente atual".into()),
            }],
        });
    }
}

struct HttpEndpointTarget<'a> {
    symbol: &'a SymbolRecord,
    method: &'a MethodSummary,
    route_path: &'a str,
}

fn collect_http_endpoints<'a>(symbols: &'a [SymbolRecord]) -> Vec<HttpEndpointTarget<'a>> {
    let mut out = Vec::new();
    for sym in symbols {
        if sym.kind == "WebPage" {
            continue;
        }
        for m in &sym.methods {
            let routes: Vec<&str> = if m.route_paths.is_empty() {
                m.route_path.as_deref().into_iter().collect()
            } else { m.route_paths.iter().map(String::as_str).collect() };
            for route in routes {
                out.push(HttpEndpointTarget {
                    symbol: sym,
                    method: m,
                    route_path: route,
                });
            }
        }
    }
    out
}

fn url_matches_route_template(request_url: &str, route_template: &str) -> bool {
    if route_template.contains("{caminho não resolvido}") { return false; }
    let clean_req = request_url.trim_matches('/');
    let clean_tpl = route_template.trim_matches('/').trim_end_matches("/*");
    if clean_req == clean_tpl {
        return true;
    }
    // Support trailing context-path prefixes or exact segment-by-segment template matching `{id}`
    let req_segs: Vec<&str> = clean_req.split('/').filter(|s| !s.is_empty()).collect();
    let tpl_segs: Vec<&str> = clean_tpl.split('/').filter(|s| !s.is_empty()).collect();
    if tpl_segs.is_empty() || req_segs.len() < tpl_segs.len() {
        return false;
    }
    let offset = req_segs.len() - tpl_segs.len();
    for (r_seg, t_seg) in req_segs[offset..].iter().zip(tpl_segs.iter()) {
        if t_seg.starts_with('{') && t_seg.ends_with('}') {
            continue;
        }
        if *t_seg == "*" {
            continue;
        }
        if !r_seg.eq_ignore_ascii_case(t_seg) {
            return false;
        }
    }
    offset == 0 || req_segs.len() == tpl_segs.len() + 1
}

fn url_may_match_partial_route(request_url: &str, route_template: &str) -> bool {
    let marker = "{caminho não resolvido}";
    if !route_template.contains(marker) { return false; }
    let req: Vec<_> = request_url.trim_matches('/').split('/').filter(|s| !s.is_empty()).collect();
    let template: Vec<_> = route_template.trim_matches('/').split('/').filter(|s| !s.is_empty()).collect();
    let first = template.iter().position(|part| *part == marker);
    let last = template.iter().rposition(|part| *part == marker);
    let (Some(first), Some(last)) = (first, last) else { return true; };
    let prefix = &template[..first];
    let suffix = &template[last + 1..];
    let segment_matches = |request: &str, pattern: &str| {
        (pattern.starts_with('{') && pattern.ends_with('}')) || pattern == "*" || request.eq_ignore_ascii_case(pattern)
    };
    (0..=1).any(|offset| {
        req.len() >= offset + prefix.len() + suffix.len()
            && prefix.iter().zip(&req[offset..]).all(|(p, r)| segment_matches(r, p))
            && suffix.iter().rev().zip(req.iter().rev()).all(|(p, r)| segment_matches(r, p))
    })
}

#[allow(clippy::too_many_arguments)]
fn resolve_web_ajax_call(
    sym: &SymbolRecord,
    method: &MethodSummary,
    call: &MethodCallSite,
    endpoints: &[HttpEndpointTarget<'_>],
    collector: &mut EdgeCollector,
    occurrences: &mut Vec<RelationOccurrence>,
    stats: &mut CallResolutionStats,
    next_occ_id: &mut dyn FnMut(i64) -> String,
) {
    let target_url = call
        .arg_literals
        .first()
        .map(String::as_str)
        .unwrap_or(&call.method_name);
    let verb = call
        .method_name
        .split_whitespace()
        .next()
        .filter(|v| matches!(*v, "GET" | "POST" | "PUT" | "DELETE" | "PATCH"));
    let is_dynamic = call.condition.is_some();

    // 2 = compatible, 1 = unknown, 0 = incompatible.
    let verb_match = |ep: &&HttpEndpointTarget<'_>| {
        let values: Vec<&str> = if ep.method.http_methods.is_empty() {
            ep.method.http_method.as_deref().into_iter().collect()
        } else { ep.method.http_methods.iter().map(String::as_str).collect() };
        let unknown = values.is_empty() || values.contains(&"{método não resolvido}");
        match verb {
            Some(requested) if values.iter().any(|value| value.eq_ignore_ascii_case(requested) || matches!(*value, "REQUEST" | "HTTP")) => 2,
            Some(_) if unknown => 1,
            Some(_) => 0,
            None if unknown => 1,
            None => 2,
        }
    };
    let mut matches: Vec<&HttpEndpointTarget<'_>> = endpoints
        .iter()
        .filter(|ep| verb_match(ep) == 2)
        .filter(|ep| url_matches_route_template(target_url, ep.route_path))
        .collect();
    let mut partial: Vec<&HttpEndpointTarget<'_>> = endpoints
        .iter()
        .filter(|ep| verb_match(ep) > 0)
        .filter(|ep| url_may_match_partial_route(target_url, ep.route_path)
            || (verb_match(ep) == 1 && url_matches_route_template(target_url, ep.route_path)))
        .collect();
    let mut matched_methods = HashSet::new();
    matches.retain(|ep| matched_methods.insert(ep.method.id.as_str()));
    partial.retain(|ep| matched_methods.insert(ep.method.id.as_str()));

    if matches.is_empty() {
        stats.unresolved_calls += 1;
        occurrences.push(RelationOccurrence {
            id: next_occ_id(sym.project_id),
            project_id: sym.project_id,
            source_symbol_id: sym.id.clone(),
            source_callable_id: Some(method.id.clone()),
            source_method: Some(method.name.clone()),
            relation_kind: "WEB_REQUESTS".into(),
            expression: call.method_name.clone(),
            receiver: call.qualifier.clone(),
            target_name: target_url.to_string(),
            arity: Some(1),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            resolution_state: ResolutionState::Unresolved,
            candidate_symbol_ids: partial.iter().map(|ep| ep.symbol.id.clone()).collect(),
            candidate_callable_ids: partial.iter().map(|ep| ep.method.id.clone()).collect(),
            evidences: vec![EvidenceItem {
                kind: EvidenceKind::StaticDeduction,
                rule: "web_ajax_endpoint_unresolved".into(),
                file_path: sym.file_path.clone(),
                line: call.line,
                column: call.column.max(1),
                detail: if partial.is_empty() {
                    format!("Nenhum endpoint REST/Servlet correspondente à URL '{target_url}'")
                } else {
                    format!("Endpoint candidato para '{target_url}' requer resolução adicional")
                },
                runtime_dependent: is_dynamic,
                limitation: Some(if partial.is_empty() { "Endpoint pode pertencer a outro serviço ou filtro dinâmico".into() } else { "Há rotas candidatas com caminho ou método HTTP parcialmente reconhecido".into() }),
            }],
        });
        return;
    }

    let multi = matches.len() + partial.len() > 1;
    let res_state = if multi || is_dynamic {
        if multi {
            stats.ambiguous_calls += 1;
        } else {
            stats.resolved_calls += 1;
        }
        if multi {
            ResolutionState::MultipleCandidates
        } else {
            ResolutionState::ResolvedStatically
        }
    } else {
        stats.resolved_calls += 1;
        ResolutionState::ResolvedStatically
    };

    for ep in &matches {
        let ev = EvidenceItem {
            kind: EvidenceKind::ConfigurationBinding,
            rule: "web_ajax_route_match".into(),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            detail: format!(
                "{} '{}' -> {}.{} ({})",
                call.qualifier.as_deref().unwrap_or("ajax"),
                target_url,
                ep.symbol.name,
                ep.method.name,
                ep.route_path
            ),
            runtime_dependent: is_dynamic || multi,
            limitation: if is_dynamic {
                Some("URL utiliza prefixo/interpolação de contexto JSP/JS".into())
            } else {
                None
            },
        };
        collector.record(EdgeRecord {
            source_id: sym.id.clone(),
            target_id: ep.symbol.id.clone(),
            source_method: Some(method.name.clone()),
            target_method: Some(ep.method.name.clone()),
            source_callable_id: Some(method.id.clone()),
            target_callable_id: Some(ep.method.id.clone()),
            edge_kind: "WEB_REQUESTS".into(),
            label: Some(call.method_name.clone()),
            resolution_state: res_state.clone(),
            evidence_kind: EvidenceKind::ConfigurationBinding,
            evidences: vec![ev],
            occurrence_count: 1,
            runtime_dependent: is_dynamic || multi,
        });
    }

    occurrences.push(RelationOccurrence {
        id: next_occ_id(sym.project_id),
        project_id: sym.project_id,
        source_symbol_id: sym.id.clone(),
        source_callable_id: Some(method.id.clone()),
        source_method: Some(method.name.clone()),
        relation_kind: "WEB_REQUESTS".into(),
        expression: call.method_name.clone(),
        receiver: call.qualifier.clone(),
        target_name: target_url.to_string(),
        arity: Some(1),
        file_path: sym.file_path.clone(),
        line: call.line,
        column: call.column.max(1),
        resolution_state: res_state,
        candidate_symbol_ids: matches.iter().chain(partial.iter()).map(|m| m.symbol.id.clone()).collect(),
        candidate_callable_ids: matches.iter().chain(partial.iter()).map(|m| m.method.id.clone()).collect(),
        evidences: vec![EvidenceItem {
            kind: EvidenceKind::ConfigurationBinding,
            rule: "web_ajax_route_match".into(),
            file_path: sym.file_path.clone(),
            line: call.line,
            column: call.column.max(1),
            detail: format!("Vinculação HTTP estática para '{target_url}'"),
            runtime_dependent: is_dynamic || multi,
            limitation: if partial.is_empty() { None } else { Some("Outras rotas candidatas possuem caminho ou método HTTP parcialmente desconhecido".into()) },
        }],
    });
}

fn format_call_label(call: &MethodCallSite) -> String {
    if !call.arg_literals.is_empty() {
        format!("{} ({})", call.method_name, call.arg_literals[0])
    } else {
        format!("{}()", call.method_name)
    }
}

fn strip_generics_and_arrays(raw: &str) -> &str {
    let trimmed = raw.trim().trim_end_matches("...");
    let no_gen = trimmed.split('<').next().unwrap_or(trimmed).trim();
    no_gen.trim_end_matches("[]").trim()
}

fn extract_referenced_type_tokens(raw_type: &str) -> Vec<String> {
    let mut out = Vec::new();
    for tok in raw_type.split(['<', '>', ',', '?', '&']) {
        let cleaned = tok
            .trim()
            .trim_start_matches("extends ")
            .trim_start_matches("super ")
            .trim()
            .trim_end_matches("[]")
            .trim();
        if !cleaned.is_empty() && !is_java_primitive(cleaned) && !out.iter().any(|e| e == cleaned) {
            out.push(cleaned.to_string());
        }
    }
    out
}

fn is_java_primitive(name: &str) -> bool {
    matches!(
        name,
        "void" | "boolean" | "byte" | "short" | "int" | "long" | "float" | "double" | "char" | "var"
    )
}

fn is_java_lang_type(name: &str) -> bool {
    matches!(
        name,
        "String"
            | "Object"
            | "Integer"
            | "Long"
            | "Boolean"
            | "Double"
            | "Float"
            | "Short"
            | "Byte"
            | "Character"
            | "Number"
            | "Math"
            | "System"
            | "Thread"
            | "Runnable"
            | "Throwable"
            | "Exception"
            | "RuntimeException"
            | "IllegalArgumentException"
            | "IllegalStateException"
            | "NullPointerException"
            | "UnsupportedOperationException"
            | "Comparable"
            | "Iterable"
            | "StringBuilder"
            | "StringBuffer"
            | "CharSequence"
            | "Class"
            | "Enum"
            | "Record"
    )
}

fn is_common_jdk_simple_type(name: &str) -> bool {
    matches!(
        name,
        "List"
            | "ArrayList"
            | "LinkedList"
            | "Map"
            | "HashMap"
            | "LinkedHashMap"
            | "ConcurrentHashMap"
            | "Set"
            | "HashSet"
            | "Optional"
            | "Stream"
            | "Collectors"
            | "Collection"
            | "Collections"
            | "Arrays"
            | "Objects"
            | "UUID"
            | "Date"
            | "BigDecimal"
            | "BigInteger"
            | "LocalDate"
            | "LocalDateTime"
            | "Instant"
            | "Duration"
    )
}

fn is_known_external_fqn(name: &str) -> bool {
    [
        "java.",
        "javax.",
        "jakarta.",
        "org.springframework.",
        "org.slf4j.",
        "org.apache.",
        "com.fasterxml.",
        "com.ibm.ctg.",
        "lombok.",
        "org.hibernate.",
        "io.swagger.",
    ]
    .iter()
    .any(|prefix| name.starts_with(prefix) || format!("{name}.").starts_with(prefix))
}

pub fn compute_project_links(
    projects: &[ProjectRecord],
    symbols: &[SymbolRecord],
    edges: &[EdgeRecord],
) -> Vec<ProjectLink> {
    let mut links = Vec::new();
    let mut seen = HashSet::new();

    // 1. Maven / Gradle dependencies between projects loaded in the Environment
    for p_from in projects {
        for dep in &p_from.dependencies {
            for p_to in projects {
                if p_from.id == p_to.id {
                    continue;
                }
                let matches_artifact = project_matches_dependency(dep, p_to);
                let version_confirmed = dependency_version_verified(dep, p_to);
                let confirmed_alternative = p_from.dependencies.iter().any(|candidate| project_matches_dependency(candidate, p_to) && dependency_version_verified(candidate, p_to));
                if matches_artifact && (version_confirmed || !confirmed_alternative) && seen.insert((p_from.id, p_to.id, "MAVEN")) {
                    links.push(ProjectLink {
                        from_project_id: p_from.id,
                        to_project_id: p_to.id,
                        link_kind: if version_confirmed { "MAVEN" } else { "MAVEN_CANDIDATE" }.to_string(),
                        detail: if version_confirmed { format!("dependência declarada -> {}", dep.artifact_id) } else { format!("dependência candidata -> {}; versão não verificada", dep.artifact_id) },
                    });
                }
            }
        }
    }

    // 2. Cross-project symbol edges (calls / implements / cics / web / dependencies across projects)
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
                let detail = if sym.language == "cobol" {
                    "Programa / Rotina Mainframe COBOL CICS".to_string()
                } else {
                    "Conector / Book Mainframe CICS".to_string()
                };
                boundaries.push(ExternalBoundary {
                    id: key,
                    project_id: sym.project_id,
                    project_name: sym.project_name.clone(),
                    boundary_kind: "CICS".to_string(),
                    name: sym.name.clone(),
                    detail,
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
        } else if sym.stereotype == "REST" && sym.kind != "WebPage" {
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

        // Extract SQL tables discovered inside Java methods or COBOL EXEC SQL blocks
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

#[cfg(test)]
mod reform_tests {
    use super::*;

    fn symbol(id: &str, package: &str, name: &str, kind: &str) -> SymbolRecord {
        SymbolRecord {
            id: id.into(),
            project_id: 1,
            project_name: "test".into(),
            language: "java".into(),
            module_name: None,
            qualified_name: if package.is_empty() {
                name.into()
            } else {
                format!("{package}.{name}")
            },
            enclosing_symbol_id: None,
            package_name: package.into(),
            name: name.into(),
            kind: kind.into(),
            stereotype: "CLASS".into(),
            modifiers: vec![],
            annotations: vec![],
            superclass: None,
            implements: vec![],
            imports: vec![],
            source_facts: vec![],
            file_path: "Test.java".into(),
            start_line: 1,
            end_line: 10,
            start_column: 1,
            end_column: 1,
            parse_status: "complete".into(),
            fields: vec![],
            methods: vec![],
        }
    }

    #[test]
    fn implementation_links_respect_imported_package_and_skip_ambiguity() {
        let a = symbol("a.Port", "a", "Port", "Interface");
        let b = symbol("b.Port", "b", "Port", "Interface");
        let mut implementation = symbol("impl.Worker", "impl", "Worker", "Class");
        implementation.implements.push("Port".into());
        implementation.imports.push("a.Port".into());

        let edges = build_environment_edges(&[a.clone(), b.clone(), implementation.clone()]);
        assert!(edges.iter().any(|e| e.edge_kind == "IMPLEMENTS"
            && e.source_id == a.id
            && e.target_id == implementation.id
            && e.resolution_state == ResolutionState::ResolvedStatically
            && e.evidence_kind == EvidenceKind::ExplicitDeclaration));
        assert!(!edges
            .iter()
            .any(|e| e.edge_kind == "IMPLEMENTS" && e.source_id == b.id));

        // Without import, `impl.Worker` in package `impl` must NOT falsely match `a.Port` or `b.Port`!
        implementation.imports.clear();
        let unimported = build_environment_edges(&[a.clone(), b.clone(), implementation.clone()]);
        assert!(!unimported.iter().any(|e| e.edge_kind == "IMPLEMENTS"));

        // Even if only `a.Port` exists in another package `a`, unimported `Port` in `impl` must NOT link by coincidence!
        let single_homonym = build_environment_edges(&[a.clone(), implementation.clone()]);
        assert!(!single_homonym.iter().any(|e| e.edge_kind == "IMPLEMENTS"));

        // With two conflicting wildcard imports (`import a.*; import b.*;`), ambiguity is explicitly flagged without false edge
        implementation.imports = vec!["a.*".into(), "b.*".into()];
        let out = resolve_environment_graph(&[], &[a, b, implementation], &[]);
        assert!(!out.edges.iter().any(|e| e.edge_kind == "IMPLEMENTS"));
        assert!(out.occurrences.iter().any(|o| o.relation_kind == "IMPLEMENTS"
            && o.resolution_state == ResolutionState::MultipleCandidates));
    }

    #[test]
    fn absent_project_metadata_does_not_prove_cross_project_visibility() {
        let mut external = symbol("foreign.Port", "foreign", "Port", "Interface");
        external.project_id = 2;
        let mut implementation = symbol("impl.Worker", "impl", "Worker", "Class");
        implementation.imports.push("foreign.Port".into());
        implementation.implements.push("Port".into());
        let result = resolve_environment_graph(&[], &[external, implementation], &[]);
        assert!(!result.edges.iter().any(|edge| edge.edge_kind == "IMPLEMENTS"));
    }
}
