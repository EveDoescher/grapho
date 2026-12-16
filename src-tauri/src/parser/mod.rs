use crate::detectors::classify_stereotype;
use crate::models::{
    MethodCallSite, MethodSummary, SymbolField, SymbolRecord, ThrownExceptionSite,
};
use rayon::prelude::*;
use std::path::PathBuf;
use tree_sitter::{Node, Parser};

pub fn parse_java_files(project_name: &str, files: &[PathBuf]) -> Vec<SymbolRecord> {
    files
        .par_iter()
        .flat_map(|path| parse_single_java_file(project_name, path))
        .collect()
}

fn parse_single_java_file(project_name: &str, path: &PathBuf) -> Vec<SymbolRecord> {
    let Ok(source) = std::fs::read_to_string(path) else {
        return Vec::new();
    };

    let mut parser = Parser::new();
    let language = tree_sitter_java::LANGUAGE.into();
    if parser.set_language(&language).is_err() {
        return Vec::new();
    }

    let Some(tree) = parser.parse(&source, None) else {
        return Vec::new();
    };

    let root = tree.root_node();
    let bytes = source.as_bytes();
    let package_name = extract_package_name(root, bytes);
    let imports = extract_imports(root, bytes);
    let file_path_str = path.to_string_lossy().to_string();

    let mut symbols = Vec::new();
    let mut cursor = root.walk();

    for child in root.children(&mut cursor) {
        let kind = match child.kind() {
            "class_declaration" => "Class",
            "interface_declaration" => "Interface",
            "enum_declaration" => "Enum",
            _ => continue,
        };

        let Some(name_node) = child.child_by_field_name("name") else {
            continue;
        };
        let Ok(name) = name_node.utf8_text(bytes) else {
            continue;
        };
        let name = name.trim().to_string();

        let id = if package_name.is_empty() {
            name.clone()
        } else {
            format!("{package_name}.{name}")
        };

        let annotations = extract_modifiers_annotations(child, bytes);
        let class_route_prefix = extract_route_from_annotations(&annotations);
        let superclass = extract_superclass(child, bytes);
        let implements = extract_implements(child, bytes);
        let stereotype = classify_stereotype(kind, &name, &annotations, &source);

        let (fields, methods) = if let Some(body) = child.child_by_field_name("body") {
            (
                extract_fields(body, bytes),
                extract_methods(body, bytes, &id, class_route_prefix.as_deref()),
            )
        } else {
            (Vec::new(), Vec::new())
        };

        symbols.push(SymbolRecord {
            id,
            project_id: 0,
            project_name: project_name.to_string(),
            package_name: package_name.clone(),
            name,
            kind: kind.to_string(),
            stereotype,
            superclass,
            implements,
            imports: imports.clone(),
            file_path: file_path_str.clone(),
            start_line: child.start_position().row + 1,
            end_line: child.end_position().row + 1,
            fields,
            methods,
        });
    }

    symbols
}

fn extract_package_name(root: Node<'_>, bytes: &[u8]) -> String {
    let mut cursor = root.walk();
    for child in root.children(&mut cursor) {
        if child.kind() == "package_declaration" {
            if let Ok(text) = child.utf8_text(bytes) {
                return text
                    .trim_start_matches("package")
                    .trim_end_matches(';')
                    .trim()
                    .to_string();
            }
        }
    }
    String::new()
}

fn extract_imports(root: Node<'_>, bytes: &[u8]) -> Vec<String> {
    let mut imports = Vec::new();
    let mut cursor = root.walk();
    for child in root.children(&mut cursor) {
        if child.kind() == "import_declaration" {
            if let Ok(text) = child.utf8_text(bytes) {
                let cleaned = text
                    .trim_start_matches("import")
                    .trim_start_matches("static")
                    .trim_end_matches(';')
                    .trim()
                    .to_string();
                if !cleaned.is_empty() {
                    imports.push(cleaned);
                }
            }
        }
    }
    imports
}

fn extract_modifiers_annotations(node: Node<'_>, bytes: &[u8]) -> Vec<String> {
    let mut list = Vec::new();
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if child.kind() == "modifiers" {
            let mut mod_cursor = child.walk();
            for m in child.children(&mut mod_cursor) {
                if m.kind().contains("annotation") {
                    if let Ok(txt) = m.utf8_text(bytes) {
                        list.push(txt.trim().to_string());
                    }
                }
            }
        }
    }
    list
}

fn extract_superclass(node: Node<'_>, bytes: &[u8]) -> Option<String> {
    let sup = node.child_by_field_name("superclass")?;
    let txt = sup.utf8_text(bytes).ok()?;
    let cleaned = txt
        .trim_start_matches("extends")
        .split('<')
        .next()
        .unwrap_or("")
        .trim();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_string())
    }
}

fn extract_implements(node: Node<'_>, bytes: &[u8]) -> Vec<String> {
    let mut result = Vec::new();
    if let Some(interfaces) = node.child_by_field_name("interfaces") {
        if let Ok(txt) = interfaces.utf8_text(bytes) {
            let cleaned = txt
                .trim_start_matches("implements")
                .trim_start_matches("extends")
                .trim();
            for part in cleaned.split(',') {
                let simple = part.split('<').next().unwrap_or(part).trim().to_string();
                if !simple.is_empty() {
                    result.push(simple);
                }
            }
        }
    }
    result
}

fn extract_fields(body: Node<'_>, bytes: &[u8]) -> Vec<SymbolField> {
    let mut fields = Vec::new();
    let mut cursor = body.walk();

    for child in body.children(&mut cursor) {
        if child.kind() != "field_declaration" {
            continue;
        }

        let annotations = extract_modifiers_annotations(child, bytes);
        let required = annotations.iter().any(|a| {
            a.contains("NotNull")
                || a.contains("NotBlank")
                || a.contains("NotEmpty")
                || a.contains("required = true")
                || a.contains("required=true")
        });
        let max_length = extract_max_length(&annotations);

        let field_type = child
            .child_by_field_name("type")
            .and_then(|t| t.utf8_text(bytes).ok())
            .unwrap_or("Object")
            .trim()
            .to_string();

        if let Some(declarator) = child.child_by_field_name("declarator") {
            if let Some(name_node) = declarator.child_by_field_name("name") {
                if let Ok(name) = name_node.utf8_text(bytes) {
                    fields.push(SymbolField {
                        name: name.trim().to_string(),
                        field_type,
                        required,
                        max_length,
                    });
                }
            }
        }
    }

    fields
}

fn extract_methods(
    body: Node<'_>,
    bytes: &[u8],
    owner_id: &str,
    class_route_prefix: Option<&str>,
) -> Vec<MethodSummary> {
    let mut methods = Vec::new();
    let mut cursor = body.walk();

    for child in body.children(&mut cursor) {
        if child.kind() != "method_declaration" {
            continue;
        }

        let Some(name_node) = child.child_by_field_name("name") else {
            continue;
        };
        let Ok(name) = name_node.utf8_text(bytes) else {
            continue;
        };
        let name = name.trim().to_string();

        let return_type = child
            .child_by_field_name("type")
            .and_then(|t| t.utf8_text(bytes).ok())
            .unwrap_or("void")
            .trim()
            .to_string();

        let mut parameters = Vec::new();
        if let Some(params_node) = child.child_by_field_name("parameters") {
            let mut p_cursor = params_node.walk();
            for p in params_node.children(&mut p_cursor) {
                if p.kind() == "formal_parameter" {
                    if let Ok(ptxt) = p.utf8_text(bytes) {
                        parameters.push(ptxt.trim().to_string());
                    }
                }
            }
        }

        let annotations = extract_modifiers_annotations(child, bytes);
        let http_method = detect_http_verb(&annotations);
        let method_route = extract_route_from_annotations(&annotations);
        let route_path = if http_method.is_some() || method_route.is_some() {
            Some(join_routes(class_route_prefix, method_route.as_deref()))
        } else {
            None
        };

        let soap_operation = annotations.iter().find(|a| a.contains("WebMethod")).map(|annotation| {
            annotation.split_once("operationName")
                .and_then(|(_, value)| value.split_once('='))
                .and_then(|(_, value)| value.trim_start().strip_prefix('"'))
                .and_then(|value| value.split_once('"').map(|(name, _)| name))
                .filter(|name| !name.is_empty())
                .unwrap_or(&name).to_string()
        });

        let mut calls = Vec::new();
        let mut throws = Vec::new();
        let mut sql_tables = Vec::new();
        let mut conditions = Vec::new();
        let mut sql_queries = Vec::new();

        if let Some(method_body) = child.child_by_field_name("body") {
            collect_method_facts(method_body, bytes, &mut conditions, &mut sql_queries);
            walk_method_body(
                method_body,
                bytes,
                None,
                &mut calls,
                &mut throws,
                &mut sql_tables,
            );
        }

        methods.push(MethodSummary {
            id: format!("{owner_id}#{name}"),
            name,
            return_type,
            parameters,
            start_line: child.start_position().row + 1,
            end_line: child.end_position().row + 1,
            http_method,
            route_path,
            soap_operation,
            calls,
            throws,
            sql_tables,
            conditions,
            sql_queries,
        });
    }

    methods
}

fn is_noise_method(qualifier: Option<&str>, _method_name: &str) -> bool {
    if let Some(q) = qualifier {
        let ql = q.to_ascii_lowercase();
        if matches!(ql.as_str(), "log" | "logger" | "system.out" | "system.err" | "string" | "objects") {
            return true;
        }
    }
    false
}

fn walk_method_body(
    node: Node<'_>,
    bytes: &[u8],
    active_if_condition: Option<&str>,
    calls: &mut Vec<MethodCallSite>,
    throws: &mut Vec<ThrownExceptionSite>,
    sql_tables: &mut Vec<String>,
) {
    match node.kind() {
        "if_statement" => {
            if let Some(condition) = node.child_by_field_name("condition") {
                let text = condition.utf8_text(bytes).unwrap_or("").trim();
                walk_method_body(condition, bytes, active_if_condition, calls, throws, sql_tables);
                let combine = |branch: &str| match active_if_condition {
                    Some(parent) => format!("({parent}) && ({branch})"),
                    None => branch.to_string(),
                };
                if let Some(branch) = node.child_by_field_name("consequence") {
                    let guard = combine(text);
                    walk_method_body(branch, bytes, Some(&guard), calls, throws, sql_tables);
                }
                if let Some(branch) = node.child_by_field_name("alternative") {
                    let guard = combine(&format!("!({text})"));
                    walk_method_body(branch, bytes, Some(&guard), calls, throws, sql_tables);
                }
                return;
            }
        }
        "method_invocation" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                if let Ok(m_name) = name_node.utf8_text(bytes) {
                    let qualifier = node
                        .child_by_field_name("object")
                        .and_then(|o| o.utf8_text(bytes).ok())
                        .map(|s| s.trim().trim_start_matches("this.").to_string())
                        .filter(|s| !s.is_empty());

                    if !is_noise_method(qualifier.as_deref(), m_name) {
                        let mut arg_literals = Vec::new();
                        if let Some(args_node) = node.child_by_field_name("arguments") {
                            let mut a_cur = args_node.walk();
                            for arg in args_node.children(&mut a_cur) {
                                if arg.kind() == "string_literal" {
                                    if let Ok(lit) = arg.utf8_text(bytes) {
                                        let unquoted = lit.trim_matches('"').trim();
                                        if !unquoted.is_empty() && unquoted.len() <= 60 {
                                            arg_literals.push(unquoted.to_string());
                                        }
                                    }
                                }
                            }
                        }

                        let arguments = node.child_by_field_name("arguments").map(|args| {
                            let mut cursor = args.walk();
                            args.named_children(&mut cursor).filter_map(|arg| arg.utf8_text(bytes).ok().map(String::from)).collect()
                        }).unwrap_or_default();
                        calls.push(MethodCallSite {
                            qualifier,
                            method_name: m_name.trim().to_string(),
                            arg_literals,
                            arguments,
                            condition: active_if_condition.map(String::from),
                            line: node.start_position().row + 1,
                        });
                    }
                }
            }
        }
        "throw_statement" => {
            if let Ok(txt) = node.utf8_text(bytes) {
                let exc_type = txt
                    .trim_start_matches("throw")
                    .trim()
                    .trim_start_matches("new")
                    .trim()
                    .split('(')
                    .next()
                    .unwrap_or("Exception")
                    .trim()
                    .to_string();
                throws.push(ThrownExceptionSite {
                    exception_type: exc_type,
                    condition: active_if_condition.map(String::from),
                    line: node.start_position().row + 1,
                });
            }
        }
        "string_literal" => {
            if let Ok(lit) = node.utf8_text(bytes) {
                for table in detect_sql_tables(lit) {
                    if !sql_tables.contains(&table) {
                        sql_tables.push(table);
                    }
                }
            }
        }
        _ => {}
    }

    let cond_ref = active_if_condition;
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        walk_method_body(child, bytes, cond_ref, calls, throws, sql_tables);
    }
}

fn detect_sql_tables(literal: &str) -> Vec<String> {
    let clean = literal.trim_matches('"');
    let upper = clean.to_ascii_uppercase();
    if !(upper.contains("SELECT ")
        || upper.contains("INSERT INTO ")
        || upper.contains("UPDATE ")
        || upper.contains("DELETE FROM "))
    {
        return Vec::new();
    }

    let tokens: Vec<&str> = clean
        .split(|c: char| c.is_whitespace() || c == '(' || c == ',' || c == ';')
        .filter(|s| !s.is_empty())
        .collect();

    let mut tables = Vec::new();
    for i in 0..tokens.len().saturating_sub(1) {
        let kw = tokens[i].to_ascii_uppercase();
        if matches!(kw.as_str(), "FROM" | "INTO" | "UPDATE" | "JOIN") {
            let candidate = tokens[i + 1].trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '.');
            if candidate.len() >= 3 && !candidate.eq_ignore_ascii_case("SELECT") && !candidate.eq_ignore_ascii_case("SET") {
                tables.push(candidate.to_string());
            }
        }
    }
    tables
}

fn detect_http_verb(annotations: &[String]) -> Option<String> {
    for ann in annotations {
        if ann.starts_with("@GET") || ann.contains("GetMapping") || ann.contains("RequestMethod.GET") {
            return Some("GET".into());
        }
        if ann.starts_with("@POST") || ann.contains("PostMapping") || ann.contains("RequestMethod.POST") {
            return Some("POST".into());
        }
        if ann.starts_with("@PUT") || ann.contains("PutMapping") || ann.contains("RequestMethod.PUT") {
            return Some("PUT".into());
        }
        if ann.starts_with("@PATCH") || ann.contains("PatchMapping") || ann.contains("RequestMethod.PATCH") {
            return Some("PATCH".into());
        }
        if ann.starts_with("@DELETE") || ann.contains("DeleteMapping") || ann.contains("RequestMethod.DELETE") {
            return Some("DELETE".into());
        }
        if ann.contains("RequestMapping") {
            return Some("REQUEST".into());
        }
    }
    None
}

fn extract_route_from_annotations(annotations: &[String]) -> Option<String> {
    for ann in annotations {
        if ann.contains("Path") || ann.contains("Mapping") {
            if let Some(first_quote) = ann.find('"') {
                if let Some(second_quote) = ann[first_quote + 1..].find('"') {
                    return Some(ann[first_quote + 1..first_quote + 1 + second_quote].to_string());
                }
            }
        }
    }
    None
}

fn join_routes(prefix: Option<&str>, suffix: Option<&str>) -> String {
    let p = prefix.unwrap_or("").trim_matches('/');
    let s = suffix.unwrap_or("").trim_matches('/');
    match (p.is_empty(), s.is_empty()) {
        (true, true) => "/".to_string(),
        (false, true) => format!("/{p}"),
        (true, false) => format!("/{s}"),
        (false, false) => format!("/{p}/{s}"),
    }
}

fn extract_max_length(annotations: &[String]) -> Option<usize> {
    for ann in annotations {
        for key in ["max", "length"] {
            if let Some(idx) = ann.find(key) {
                let tail = &ann[idx + key.len()..];
                if let Some(eq_idx) = tail.find('=') {
                    let digits: String = tail[eq_idx + 1..]
                        .chars()
                        .skip_while(|c| c.is_whitespace())
                        .take_while(|c| c.is_ascii_digit())
                        .collect();
                    if let Ok(val) = digits.parse::<usize>() {
                        return Some(val);
                    }
                }
            }
        }
    }
    None
}

fn collect_method_facts(node: Node<'_>, bytes: &[u8], conditions: &mut Vec<crate::models::SourceFact>, queries: &mut Vec<crate::models::SourceFact>) {
    if matches!(node.kind(), "if_statement" | "while_statement" | "for_statement" | "switch_expression" | "do_statement") {
        if let Some(condition) = node.child_by_field_name("condition") {
            if let Ok(text) = condition.utf8_text(bytes) {
                conditions.push(crate::models::SourceFact { text: text.to_string(), line: condition.start_position().row + 1, kind: node.kind().to_string() });
            }
        }
    }
    if node.kind() == "string_literal" {
        if let Ok(literal) = node.utf8_text(bytes) {
            if !detect_sql_tables(literal).is_empty() {
                queries.push(crate::models::SourceFact { text: literal.trim_matches('"').to_string(), line: node.start_position().row + 1, kind: "sql_literal".into() });
            }
        }
    }
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) { collect_method_facts(child, bytes, conditions, queries); }
}

#[cfg(test)]
mod reform_tests {
    use super::*;

    #[test]
    fn extracts_branch_conditions_arguments_and_sql() {
        let source = r#"class Example {
            void run(boolean active, String id) {
                if (active) { worker.send(id); worker.getStatus(); }
                else { worker.reject(id); }
                String query = "SELECT * FROM orders";
            }
        }"#;
        let mut parser = Parser::new();
        parser.set_language(&tree_sitter_java::LANGUAGE.into()).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_methods(class.child_by_field_name("body").unwrap(), source.as_bytes(), "Example", None);
        let method = &methods[0];
        assert_eq!(method.conditions.len(), 1);
        assert_eq!(method.sql_queries[0].text, "SELECT * FROM orders");
        let send = method.calls.iter().find(|c| c.method_name == "send").unwrap();
        let reject = method.calls.iter().find(|c| c.method_name == "reject").unwrap();
        assert_eq!(send.arguments, vec!["id"]);
        assert!(method.calls.iter().any(|c| c.method_name == "getStatus"));
        assert!(send.condition.as_deref().unwrap().contains("active"));
        assert!(reject.condition.as_deref().unwrap().contains('!'));
    }

    #[test]
    fn detects_explicit_soap_operation_and_patch() {
        let source = r#"class Example {
            @WebMethod(operationName = "externalName") public void internalName() {}
            @PatchMapping("/items") public void update() {}
        }"#;
        let mut parser = Parser::new();
        parser.set_language(&tree_sitter_java::LANGUAGE.into()).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_methods(class.child_by_field_name("body").unwrap(), source.as_bytes(), "Example", None);
        assert_eq!(methods[0].soap_operation.as_deref(), Some("externalName"));
        assert_eq!(methods[1].http_method.as_deref(), Some("PATCH"));
    }

    #[test]
    fn indexes_example_projects_and_links_interface_dispatch() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("exemplos-java-legado");
        let mut symbols = Vec::new();
        for (index, name) in ["endosso-api-web", "endosso-core-service", "mainframe-cics-connector"].iter().enumerate() {
            let scan = crate::scanner::scan_project_directory(&root.join(name)).unwrap();
            let mut project = parse_java_files(name, &scan.java_files);
            for symbol in &mut project { symbol.project_id = index as i64 + 1; }
            symbols.extend(project);
        }
        let rest = symbols.iter().find(|s| s.name == "EndossoRestResource").unwrap();
        assert!(rest.methods.iter().any(|m| m.http_method.as_deref() == Some("POST") && m.route_path.as_deref() == Some("/api/v1/endossos/calcular")));
        let dao = symbols.iter().find(|s| s.name == "EndossoDAO").unwrap();
        assert!(dao.methods.iter().any(|m| m.sql_queries.iter().any(|q| q.text.contains("SEG.TB_APOLICE_VIGENTE"))));
        let edges = crate::linker::build_environment_edges(&symbols);
        let interface = symbols.iter().find(|s| s.name == "EndossoService" && s.kind == "Interface").unwrap();
        let implementation = symbols.iter().find(|s| s.name == "EndossoServiceImpl").unwrap();
        assert!(edges.iter().any(|e| e.edge_kind == "IMPLEMENTS" && e.source_id == interface.id && e.target_id == implementation.id));
        assert!(edges.iter().any(|e| e.edge_kind == "CALLS" && e.source_id == rest.id && e.target_id == implementation.id));
    }
}
