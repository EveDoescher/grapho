use crate::detectors::classify_stereotype;
use crate::gir::{
    build_callable_signature, AnalysisDiagnostic, FileInventoryEntry, LocalVariableFact,
    TypedParameter,
};
use crate::models::{
    MethodCallSite, MethodSummary, SourceFact, SymbolField, SymbolRecord, ThrownExceptionSite,
};
use crate::scanner::read_source_resilient;
use rayon::prelude::*;
use std::path::{Path, PathBuf};
use tree_sitter::{Node, Parser};

pub struct JavaParseOutput {
    pub symbols: Vec<SymbolRecord>,
    pub inventory: Vec<FileInventoryEntry>,
    pub diagnostics: Vec<AnalysisDiagnostic>,
    pub complete_count: usize,
    pub partial_count: usize,
    pub failed_count: usize,
    pub encoding_fallbacks: usize,
}

struct SingleFileParse {
    symbols: Vec<SymbolRecord>,
    inventory: FileInventoryEntry,
    diagnostics: Vec<AnalysisDiagnostic>,
    used_encoding_fallback: bool,
}

pub fn parse_java_files(project_name: &str, files: &[PathBuf]) -> Vec<SymbolRecord> {
    parse_java_files_with_diagnostics(project_name, None, files).symbols
}

pub fn parse_java_files_with_diagnostics(
    project_name: &str,
    project_root: Option<&Path>,
    files: &[PathBuf],
) -> JavaParseOutput {
    let per_file: Vec<SingleFileParse> = files
        .par_iter()
        .map(|path| parse_single_java_file(project_name, project_root, path))
        .collect();

    let mut out = JavaParseOutput {
        symbols: Vec::new(),
        inventory: Vec::with_capacity(per_file.len()),
        diagnostics: Vec::new(),
        complete_count: 0,
        partial_count: 0,
        failed_count: 0,
        encoding_fallbacks: 0,
    };

    for item in per_file {
        if item.used_encoding_fallback {
            out.encoding_fallbacks += 1;
        }
        match item.inventory.status.as_str() {
            "complete" => out.complete_count += 1,
            "partial" => out.partial_count += 1,
            _ => out.failed_count += 1,
        }
        out.symbols.extend(item.symbols);
        out.inventory.push(item.inventory);
        out.diagnostics.extend(item.diagnostics);
    }

    out
}

fn derive_module_name(project_root: Option<&Path>, file_path: &Path) -> Option<String> {
    let root = project_root?;
    let rel = file_path.strip_prefix(root).ok()?;
    let mut comps = rel.components();
    let first = comps.next()?.as_os_str().to_str()?;
    // If file is not directly under top-level `src/`, the first folder is typically the Maven/Gradle submodule
    if first != "src" && rel.components().count() >= 3 {
        Some(first.to_string())
    } else {
        None
    }
}

fn parse_single_java_file(
    project_name: &str,
    project_root: Option<&Path>,
    path: &Path,
) -> SingleFileParse {
    let file_path_str = path.to_string_lossy().to_string();
    let rel_path = project_root
        .and_then(|r| path.strip_prefix(r).ok())
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/");

    let mut diagnostics = Vec::new();

    let decoded = match read_source_resilient(path) {
        Ok(d) => d,
        Err(err) => {
            diagnostics.push(AnalysisDiagnostic {
                severity: "error".into(),
                code: "UNREADABLE_FILE".into(),
                file_path: file_path_str.clone(),
                line: 1,
                column: 1,
                message: err.clone(),
            });
            return SingleFileParse {
                symbols: Vec::new(),
                inventory: FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel_path,
                    language: "java".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err),
                    lines_count: 0,
                },
                diagnostics,
                used_encoding_fallback: false,
            };
        }
    };

    if decoded.used_fallback {
        diagnostics.push(AnalysisDiagnostic {
            severity: "info".into(),
            code: "ENCODING_FALLBACK".into(),
            file_path: file_path_str.clone(),
            line: 1,
            column: 1,
            message: format!(
                "Arquivo decodificado com fallback {} (não era UTF-8 estrito).",
                decoded.encoding
            ),
        });
    }

    let source = &decoded.text;
    let lines_count = source.lines().count();

    let mut parser = Parser::new();
    let language = tree_sitter_java::LANGUAGE.into();
    if let Err(err) = parser.set_language(&language) {
        let msg = format!("Falha ao configurar gramática Java: {err}");
        diagnostics.push(AnalysisDiagnostic {
            severity: "error".into(),
            code: "GRAMMAR_INIT_ERROR".into(),
            file_path: file_path_str.clone(),
            line: 1,
            column: 1,
            message: msg.clone(),
        });
        return SingleFileParse {
            symbols: Vec::new(),
            inventory: FileInventoryEntry {
                file_path: file_path_str,
                relative_path: rel_path,
                language: "java".into(),
                status: "failed".into(),
                encoding: decoded.encoding.into(),
                reason: Some(msg),
                lines_count,
            },
            diagnostics,
            used_encoding_fallback: decoded.used_fallback,
        };
    }

    let Some(tree) = parser.parse(source, None) else {
        let msg = "Tree-sitter não produziu árvore sintática para o arquivo.".to_string();
        diagnostics.push(AnalysisDiagnostic {
            severity: "error".into(),
            code: "PARSE_FAILED".into(),
            file_path: file_path_str.clone(),
            line: 1,
            column: 1,
            message: msg.clone(),
        });
        return SingleFileParse {
            symbols: Vec::new(),
            inventory: FileInventoryEntry {
                file_path: file_path_str,
                relative_path: rel_path,
                language: "java".into(),
                status: "failed".into(),
                encoding: decoded.encoding.into(),
                reason: Some(msg),
                lines_count,
            },
            diagnostics,
            used_encoding_fallback: decoded.used_fallback,
        };
    };

    let root = tree.root_node();
    let has_syntax_error = root.has_error();
    let status = if has_syntax_error {
        if let Some((err_line, err_col)) = find_first_error_pos(root) {
            diagnostics.push(AnalysisDiagnostic {
                severity: "warning".into(),
                code: "SYNTAX_PARTIAL".into(),
                file_path: file_path_str.clone(),
                line: err_line,
                column: err_col,
                message: "Erro sintático detectado; estruturas válidas foram recuperadas parcialmente."
                    .into(),
            });
        }
        "partial"
    } else {
        "complete"
    };

    let bytes = source.as_bytes();
    let package_name = extract_package_name(root, bytes);
    let imports = extract_imports(root, bytes);
    let module_name = derive_module_name(project_root, path);

    let mut symbols = Vec::new();
    let ctx = FileExtractContext {
        project_name,
        module_name: module_name.as_deref(),
        package_name: &package_name,
        imports: &imports,
        file_path_str: &file_path_str,
        source,
        bytes,
        file_parse_status: status,
    };

    collect_type_declarations(root, &ctx, None, None, &mut symbols);

    SingleFileParse {
        symbols,
        inventory: FileInventoryEntry {
            file_path: file_path_str,
            relative_path: rel_path,
            language: "java".into(),
            status: status.into(),
            encoding: decoded.encoding.into(),
            reason: if has_syntax_error {
                Some("árvore sintática parcial com recuperação de erros".into())
            } else {
                None
            },
            lines_count,
        },
        diagnostics,
        used_encoding_fallback: decoded.used_fallback,
    }
}

struct FileExtractContext<'a> {
    project_name: &'a str,
    module_name: Option<&'a str>,
    package_name: &'a str,
    imports: &'a [String],
    file_path_str: &'a str,
    source: &'a str,
    bytes: &'a [u8],
    file_parse_status: &'a str,
}

fn find_first_error_pos(node: Node<'_>) -> Option<(usize, usize)> {
    if node.is_error() || node.is_missing() {
        let p = node.start_position();
        return Some((p.row + 1, p.column + 1));
    }
    if !node.has_error() {
        return None;
    }
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if let Some(pos) = find_first_error_pos(child) {
            return Some(pos);
        }
    }
    let p = node.start_position();
    Some((p.row + 1, p.column + 1))
}

fn recover_partial_type_header<'a>(
    err_node: Node<'a>,
    bytes: &'a [u8],
) -> Option<(&'static str, &'a str)> {
    let mut cursor = err_node.walk();
    let mut seen_kw: Option<&'static str> = None;
    for sub in err_node.children(&mut cursor) {
        match sub.kind() {
            "class" | "record" => seen_kw = Some("Class"),
            "interface" => seen_kw = Some("Interface"),
            "enum" => seen_kw = Some("Enum"),
            "identifier" if seen_kw.is_some() => {
                let name = sub.utf8_text(bytes).ok()?.trim();
                if !name.is_empty() {
                    return Some((seen_kw.unwrap(), name));
                }
            }
            _ => {}
        }
    }
    None
}

fn collect_type_declarations(
    container: Node<'_>,
    ctx: &FileExtractContext<'_>,
    enclosing_id: Option<&str>,
    enclosing_display_name: Option<&str>,
    out: &mut Vec<SymbolRecord>,
) {
    let mut cursor = container.walk();
    for child in container.children(&mut cursor) {
        if child.kind() == "ERROR" {
            if let Some((rec_kind, simple_name)) = recover_partial_type_header(child, ctx.bytes) {
                let display_name = match enclosing_display_name {
                    Some(parent_disp) => format!("{parent_disp}.{simple_name}"),
                    None => simple_name.to_string(),
                };
                let id = match enclosing_id {
                    Some(parent_id) => format!("{parent_id}${simple_name}"),
                    None if ctx.package_name.is_empty() => simple_name.to_string(),
                    None => format!("{}.{simple_name}", ctx.package_name),
                };
                let qualified_name = if ctx.package_name.is_empty() {
                    display_name.clone()
                } else {
                    format!("{}.{}", ctx.package_name, display_name)
                };
                let (modifiers, annotations) = extract_modifiers_and_annotations(child, ctx.bytes);
                let class_route_prefix = extract_route_from_annotations(&annotations);
                let node_text = child.utf8_text(ctx.bytes).unwrap_or(ctx.source);
                let stereotype =
                    classify_stereotype(rec_kind, &display_name, &annotations, node_text);
                let fields = extract_fields(child, ctx.bytes);
                let methods = extract_callables(
                    child,
                    ctx.bytes,
                    &id,
                    simple_name,
                    class_route_prefix.as_deref(),
                );
                out.push(SymbolRecord {
                    id: id.clone(),
                    project_id: 0,
                    project_name: ctx.project_name.to_string(),
                    language: "java".to_string(),
                    module_name: ctx.module_name.map(String::from),
                    qualified_name,
                    enclosing_symbol_id: enclosing_id.map(String::from),
                    package_name: ctx.package_name.to_string(),
                    name: display_name.clone(),
                    kind: rec_kind.to_string(),
                    stereotype,
                    modifiers,
                    annotations,
                    superclass: extract_superclass(child, ctx.bytes),
                    implements: extract_implements(child, ctx.bytes),
                    imports: ctx.imports.to_vec(),
                    file_path: ctx.file_path_str.to_string(),
                    start_line: child.start_position().row + 1,
                    end_line: child.end_position().row + 1,
                    start_column: child.start_position().column + 1,
                    end_column: child.end_position().column + 1,
                    parse_status: "partial".to_string(),
                    fields,
                    methods,
                });
                collect_type_declarations(child, ctx, Some(&id), Some(&display_name), out);
            } else {
                collect_type_declarations(
                    child,
                    ctx,
                    enclosing_id,
                    enclosing_display_name,
                    out,
                );
            }
            continue;
        }

        let kind = match child.kind() {
            "class_declaration" => "Class",
            "interface_declaration" => "Interface",
            "enum_declaration" => "Enum",
            "record_declaration" => "Class",
            "annotation_type_declaration" => "Interface",
            _ => continue,
        };

        let Some(name_node) = child.child_by_field_name("name") else {
            continue;
        };
        let Ok(raw_name) = name_node.utf8_text(ctx.bytes) else {
            continue;
        };
        let simple_name = raw_name.trim();
        if simple_name.is_empty() {
            continue;
        }

        let display_name = match enclosing_display_name {
            Some(parent_disp) => format!("{parent_disp}.{simple_name}"),
            None => simple_name.to_string(),
        };

        let id = match enclosing_id {
            Some(parent_id) => format!("{parent_id}${simple_name}"),
            None if ctx.package_name.is_empty() => simple_name.to_string(),
            None => format!("{}.{simple_name}", ctx.package_name),
        };

        let qualified_name = if ctx.package_name.is_empty() {
            display_name.clone()
        } else {
            format!("{}.{}", ctx.package_name, display_name)
        };

        let (modifiers, annotations) = extract_modifiers_and_annotations(child, ctx.bytes);
        let mut effective_modifiers = modifiers;
        if child.kind() == "record_declaration" && !effective_modifiers.iter().any(|m| m == "record") {
            effective_modifiers.push("record".into());
        }

        let class_route_prefix = extract_route_from_annotations(&annotations);
        let superclass = extract_superclass(child, ctx.bytes);
        let implements = extract_implements(child, ctx.bytes);
        let node_text = child.utf8_text(ctx.bytes).unwrap_or(ctx.source);
        let stereotype = classify_stereotype(kind, &display_name, &annotations, node_text);

        let mut fields = Vec::new();
        // Java 14+ record components are declared in `parameters` on `record_declaration`
        if child.kind() == "record_declaration" {
            if let Some(params_node) = child.child_by_field_name("parameters") {
                for tp in extract_typed_parameters(params_node, ctx.bytes) {
                    let required = tp.annotations.iter().any(|a| {
                        a.contains("NotNull") || a.contains("NotBlank") || a.contains("NotEmpty")
                    });
                    let max_length = extract_max_length(&tp.annotations);
                    fields.push(SymbolField {
                        name: tp.name,
                        field_type: tp.param_type,
                        required,
                        max_length,
                        annotations: tp.annotations,
                        level: None,
                        picture: None,
                        line: params_node.start_position().row + 1,
                    });
                }
            }
        }

        let mut methods = Vec::new();
        if let Some(body) = child.child_by_field_name("body") {
            fields.extend(extract_fields(body, ctx.bytes));
            methods = extract_callables(
                body,
                ctx.bytes,
                &id,
                simple_name,
                class_route_prefix.as_deref(),
            );
        }

        let node_status = if child.has_error() {
            "partial"
        } else {
            ctx.file_parse_status
        };

        out.push(SymbolRecord {
            id: id.clone(),
            project_id: 0,
            project_name: ctx.project_name.to_string(),
            language: "java".to_string(),
            module_name: ctx.module_name.map(String::from),
            qualified_name,
            enclosing_symbol_id: enclosing_id.map(String::from),
            package_name: ctx.package_name.to_string(),
            name: display_name.clone(),
            kind: kind.to_string(),
            stereotype,
            modifiers: effective_modifiers,
            annotations,
            superclass,
            implements,
            imports: ctx.imports.to_vec(),
            file_path: ctx.file_path_str.to_string(),
            start_line: child.start_position().row + 1,
            end_line: child.end_position().row + 1,
            start_column: child.start_position().column + 1,
            end_column: child.end_position().column + 1,
            parse_status: node_status.to_string(),
            fields,
            methods,
        });

        // Recurse into body (and enum_body_declarations) for nested/inner types
        if let Some(body) = child.child_by_field_name("body") {
            collect_type_declarations(body, ctx, Some(&id), Some(&display_name), out);
            let mut b_cur = body.walk();
            for b_child in body.children(&mut b_cur) {
                if b_child.kind() == "enum_body_declarations" {
                    collect_type_declarations(b_child, ctx, Some(&id), Some(&display_name), out);
                }
            }
        }
    }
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
                let raw = text.trim_start_matches("import").trim_end_matches(';').trim();
                let cleaned = if let Some(rest) = raw.strip_prefix("static") {
                    format!("static {}", rest.trim())
                } else {
                    raw.to_string()
                };
                if !cleaned.is_empty() {
                    imports.push(cleaned);
                }
            }
        }
    }
    imports
}

fn extract_modifiers_and_annotations(node: Node<'_>, bytes: &[u8]) -> (Vec<String>, Vec<String>) {
    let mut modifiers = Vec::new();
    let mut annotations = Vec::new();
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if child.kind() == "modifiers" {
            let mut mod_cursor = child.walk();
            for m in child.children(&mut mod_cursor) {
                if m.kind().contains("annotation") {
                    if let Ok(txt) = m.utf8_text(bytes) {
                        annotations.push(txt.trim().to_string());
                    }
                } else if let Ok(txt) = m.utf8_text(bytes) {
                    let t = txt.trim();
                    if !t.is_empty() {
                        modifiers.push(t.to_string());
                    }
                }
            }
        }
    }
    (modifiers, annotations)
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
    for field_name in ["interfaces", "permits"] {
        let Some(interfaces) = node.child_by_field_name(field_name) else {
            continue;
        };
        if field_name == "permits" {
            continue;
        }
        if let Ok(txt) = interfaces.utf8_text(bytes) {
            let cleaned = txt
                .trim_start_matches("implements")
                .trim_start_matches("extends")
                .trim();
            for part in split_top_level_commas(cleaned) {
                let simple = part.split('<').next().unwrap_or(part).trim().to_string();
                if !simple.is_empty() {
                    result.push(simple);
                }
            }
        }
    }
    // Interface extending multiple super-interfaces uses `extends_interfaces` in tree-sitter-java
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if child.kind() == "extends_interfaces" {
            if let Ok(txt) = child.utf8_text(bytes) {
                let cleaned = txt.trim_start_matches("extends").trim();
                for part in split_top_level_commas(cleaned) {
                    let simple = part.split('<').next().unwrap_or(part).trim().to_string();
                    if !simple.is_empty() && !result.contains(&simple) {
                        result.push(simple);
                    }
                }
            }
        }
    }
    result
}

fn split_top_level_commas(s: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut start = 0usize;
    for (idx, ch) in s.char_indices() {
        match ch {
            '<' | '(' => depth += 1,
            '>' | ')' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                parts.push(&s[start..idx]);
                start = idx + 1;
            }
            _ => {}
        }
    }
    if start <= s.len() {
        parts.push(&s[start..]);
    }
    parts
}

fn extract_fields(body: Node<'_>, bytes: &[u8]) -> Vec<SymbolField> {
    let mut fields = Vec::new();
    let mut cursor = body.walk();

    for child in body.children(&mut cursor) {
        if child.kind() == "enum_constant" {
            if let Some(name_node) = child.child_by_field_name("name") {
                if let Ok(name) = name_node.utf8_text(bytes) {
                    let (_, annotations) = extract_modifiers_and_annotations(child, bytes);
                    fields.push(SymbolField {
                        name: name.trim().to_string(),
                        field_type: "enum_constant".to_string(),
                        required: true,
                        max_length: None,
                        annotations,
                        level: None,
                        picture: None,
                        line: child.start_position().row + 1,
                    });
                }
            }
            continue;
        }

        if child.kind() != "field_declaration" && child.kind() != "constant_declaration" {
            continue;
        }

        let (_, annotations) = extract_modifiers_and_annotations(child, bytes);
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

        // Extract ALL variable_declarator children (`private String a, b;`)
        let mut f_cur = child.walk();
        for sub in child.children(&mut f_cur) {
            if sub.kind() == "variable_declarator" {
                if let Some(name_node) = sub.child_by_field_name("name") {
                    if let Ok(name) = name_node.utf8_text(bytes) {
                        fields.push(SymbolField {
                            name: name.trim().to_string(),
                            field_type: field_type.clone(),
                            required,
                            max_length,
                            annotations: annotations.clone(),
                            level: None,
                            picture: None,
                            line: sub.start_position().row + 1,
                        });
                    }
                }
            }
        }
    }

    fields
}

fn extract_typed_parameters(params_node: Node<'_>, bytes: &[u8]) -> Vec<TypedParameter> {
    let mut out = Vec::new();
    let mut p_cursor = params_node.walk();
    for p in params_node.children(&mut p_cursor) {
        match p.kind() {
            "formal_parameter" => {
                let raw = p.utf8_text(bytes).unwrap_or("").trim().to_string();
                let (_, annotations) = extract_modifiers_and_annotations(p, bytes);
                let mut param_type = p
                    .child_by_field_name("type")
                    .and_then(|t| t.utf8_text(bytes).ok())
                    .unwrap_or("Object")
                    .trim()
                    .to_string();
                if let Some(dims) = p.child_by_field_name("dimensions") {
                    if let Ok(dtxt) = dims.utf8_text(bytes) {
                        param_type.push_str(dtxt.trim());
                    }
                }
                let name = p
                    .child_by_field_name("name")
                    .and_then(|n| n.utf8_text(bytes).ok())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if !raw.is_empty() {
                    out.push(TypedParameter {
                        name,
                        param_type,
                        annotations,
                        raw,
                    });
                }
            }
            "spread_parameter" => {
                let raw = p.utf8_text(bytes).unwrap_or("").trim().to_string();
                let (_, annotations) = extract_modifiers_and_annotations(p, bytes);
                let mut sub_cur = p.walk();
                let mut base_type = String::from("Object");
                let mut name = String::new();
                for sub in p.children(&mut sub_cur) {
                    if sub.kind().ends_with("type") || sub.kind() == "type_identifier" {
                        if let Ok(t) = sub.utf8_text(bytes) {
                            base_type = format!("{}[]", t.trim());
                        }
                    } else if sub.kind() == "variable_declarator" {
                        if let Some(n) = sub.child_by_field_name("name") {
                            name = n.utf8_text(bytes).unwrap_or("").trim().to_string();
                        }
                    }
                }
                if !raw.is_empty() {
                    out.push(TypedParameter {
                        name,
                        param_type: base_type,
                        annotations,
                        raw,
                    });
                }
            }
            _ => {}
        }
    }
    out
}

fn extract_callables(
    body: Node<'_>,
    bytes: &[u8],
    owner_id: &str,
    owner_simple_name: &str,
    class_route_prefix: Option<&str>,
) -> Vec<MethodSummary> {
    let mut methods = Vec::new();
    let mut cursor = body.walk();

    let mut process_callable_node = |child: Node<'_>| {
        let is_constructor = matches!(
            child.kind(),
            "constructor_declaration" | "compact_constructor_declaration"
        );
        if !is_constructor && child.kind() != "method_declaration" {
            return;
        }

        let name = child
            .child_by_field_name("name")
            .and_then(|n| n.utf8_text(bytes).ok())
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| owner_simple_name.to_string());
        if name.is_empty() {
            return;
        }

        let return_type = if is_constructor {
            owner_simple_name.to_string()
        } else {
            child
                .child_by_field_name("type")
                .and_then(|t| t.utf8_text(bytes).ok())
                .unwrap_or("void")
                .trim()
                .to_string()
        };

        let typed_parameters = child
            .child_by_field_name("parameters")
            .map(|pn| extract_typed_parameters(pn, bytes))
            .unwrap_or_default();
        let parameters: Vec<String> = typed_parameters.iter().map(|tp| tp.raw.clone()).collect();
        let param_types: Vec<String> = typed_parameters
            .iter()
            .map(|tp| tp.param_type.clone())
            .collect();

        let signature = build_callable_signature(
            if is_constructor { "<init>" } else { &name },
            &param_types,
        );

        let (modifiers, annotations) = extract_modifiers_and_annotations(child, bytes);
        let http_method = detect_http_verb(&annotations);
        let method_route = extract_route_from_annotations(&annotations);
        let route_path = if http_method.is_some() || method_route.is_some() {
            Some(join_routes(class_route_prefix, method_route.as_deref()))
        } else {
            None
        };

        let soap_operation = annotations
            .iter()
            .find(|a| a.contains("WebMethod"))
            .map(|annotation| {
                annotation
                    .split_once("operationName")
                    .and_then(|(_, value)| value.split_once('='))
                    .and_then(|(_, value)| value.trim_start().strip_prefix('"'))
                    .and_then(|value| value.split_once('"').map(|(op_name, _)| op_name))
                    .filter(|op_name| !op_name.is_empty())
                    .unwrap_or(&name)
                    .to_string()
            });

        let mut calls = Vec::new();
        let mut throws = Vec::new();
        let mut sql_tables = Vec::new();
        let mut conditions = Vec::new();
        let mut sql_queries = Vec::new();
        let mut local_variables: Vec<LocalVariableFact> = typed_parameters
            .iter()
            .filter(|tp| !tp.name.is_empty())
            .map(|tp| LocalVariableFact {
                name: tp.name.clone(),
                declared_type: tp.param_type.clone(),
                line: child.start_position().row + 1,
                scope_kind: "parameter".into(),
            })
            .collect();

        if let Some(method_body) = child.child_by_field_name("body") {
            collect_method_facts_and_locals(
                method_body,
                bytes,
                &mut conditions,
                &mut sql_queries,
                &mut local_variables,
            );
            walk_method_body(
                method_body,
                bytes,
                None,
                &mut calls,
                &mut throws,
                &mut sql_tables,
            );
        }

        // Declared `throws FooException, BarException` clause on method header
        let mut header_cur = child.walk();
        for h_child in child.children(&mut header_cur) {
            if h_child.kind() == "throws" {
                if let Ok(txt) = h_child.utf8_text(bytes) {
                    let cleaned = txt.trim_start_matches("throws").trim();
                    for part in split_top_level_commas(cleaned) {
                        let exc = part.trim();
                        if !exc.is_empty() && !throws.iter().any(|t| t.exception_type == exc) {
                            throws.push(ThrownExceptionSite {
                                exception_type: exception_type_clean(exc),
                                condition: Some("declarada na assinatura throws".into()),
                                line: h_child.start_position().row + 1,
                            });
                        }
                    }
                }
            }
        }

        methods.push(MethodSummary {
            id: format!("{owner_id}#{signature}"),
            name,
            signature,
            callable_kind: if is_constructor {
                "constructor".into()
            } else {
                "method".into()
            },
            return_type,
            parameters,
            typed_parameters,
            local_variables,
            modifiers,
            annotations,
            start_line: child.start_position().row + 1,
            end_line: child.end_position().row + 1,
            start_column: child.start_position().column + 1,
            end_column: child.end_position().column + 1,
            http_method,
            route_path,
            soap_operation,
            calls,
            throws,
            sql_tables,
            conditions,
            sql_queries,
        });
    };

    for child in body.children(&mut cursor) {
        if child.kind() == "enum_body_declarations" {
            let mut e_cur = child.walk();
            for sub in child.children(&mut e_cur) {
                process_callable_node(sub);
            }
        } else {
            process_callable_node(child);
        }
    }

    methods
}

#[inline]
fn exception_type_clean(raw: &str) -> String {
    raw.split('<').next().unwrap_or(raw).trim().to_string()
}

fn is_noise_method(qualifier: Option<&str>, _method_name: &str) -> bool {
    if let Some(q) = qualifier {
        let ql = q.to_ascii_lowercase();
        if matches!(
            ql.as_str(),
            "log" | "logger" | "system.out" | "system.err" | "string" | "objects"
        ) {
            return true;
        }
    }
    false
}

fn extract_call_args(args_node: Option<Node<'_>>, bytes: &[u8]) -> (Vec<String>, Vec<String>) {
    let Some(args) = args_node else {
        return (Vec::new(), Vec::new());
    };
    let mut arg_literals = Vec::new();
    let mut arguments = Vec::new();
    let mut cursor = args.walk();
    for arg in args.named_children(&mut cursor) {
        if let Ok(txt) = arg.utf8_text(bytes) {
            arguments.push(txt.trim().to_string());
        }
        if arg.kind() == "string_literal" {
            if let Ok(lit) = arg.utf8_text(bytes) {
                let unquoted = lit.trim_matches('"').trim();
                if !unquoted.is_empty() && unquoted.len() <= 80 {
                    arg_literals.push(unquoted.to_string());
                }
            }
        }
    }
    (arg_literals, arguments)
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
        // Do not descend into anonymous/local inner class bodies as part of the enclosing method's direct calls
        "class_declaration" | "interface_declaration" | "enum_declaration" | "record_declaration" => {
            return;
        }
        "if_statement" => {
            if let Some(condition) = node.child_by_field_name("condition") {
                let text = condition.utf8_text(bytes).unwrap_or("").trim();
                walk_method_body(
                    condition,
                    bytes,
                    active_if_condition,
                    calls,
                    throws,
                    sql_tables,
                );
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
            // Walk receiver/object first so chained calls `a.b().c()` appear in natural execution order!
            let object_node = node.child_by_field_name("object");
            if let Some(obj) = object_node {
                walk_method_body(obj, bytes, active_if_condition, calls, throws, sql_tables);
            }
            if let Some(args_node) = node.child_by_field_name("arguments") {
                walk_method_body(
                    args_node,
                    bytes,
                    active_if_condition,
                    calls,
                    throws,
                    sql_tables,
                );
            }

            if let Some(name_node) = node.child_by_field_name("name") {
                if let Ok(m_name) = name_node.utf8_text(bytes) {
                    let raw_obj = object_node
                        .and_then(|o| o.utf8_text(bytes).ok())
                        .map(str::trim)
                        .filter(|s| !s.is_empty());

                    let is_chained = object_node
                        .map(|o| {
                            matches!(
                                o.kind(),
                                "method_invocation" | "object_creation_expression"
                            )
                        })
                        .unwrap_or(false);

                    let call_kind = match raw_obj {
                        Some("super") => "super",
                        Some(_) if is_chained => "chained",
                        Some(q)
                            if q.chars()
                                .next()
                                .map(|c| c.is_ascii_uppercase())
                                .unwrap_or(false)
                                && !q.contains('(') =>
                        {
                            "static_or_type"
                        }
                        _ => "method",
                    };

                    let qualifier = raw_obj
                        .map(|s| {
                            if s == "this" {
                                String::new()
                            } else {
                                s.trim_start_matches("this.").to_string()
                            }
                        })
                        .filter(|s| !s.is_empty());

                    let noise = is_noise_method(qualifier.as_deref(), m_name);
                    if !noise {
                        let (arg_literals, arguments) =
                            extract_call_args(node.child_by_field_name("arguments"), bytes);
                        calls.push(MethodCallSite {
                            qualifier: qualifier.clone(),
                            method_name: m_name.trim().to_string(),
                            arg_literals,
                            arguments,
                            condition: active_if_condition.map(String::from),
                            line: node.start_position().row + 1,
                            column: node.start_position().column + 1,
                            call_kind: call_kind.into(),
                            chained_from: if is_chained { qualifier } else { None },
                            is_noise: false,
                        });
                    }
                }
            }
            return;
        }
        "object_creation_expression" => {
            if let Some(args_node) = node.child_by_field_name("arguments") {
                walk_method_body(
                    args_node,
                    bytes,
                    active_if_condition,
                    calls,
                    throws,
                    sql_tables,
                );
            }
            if let Some(type_node) = node.child_by_field_name("type") {
                if let Ok(raw_type) = type_node.utf8_text(bytes) {
                    let clean_type = raw_type.split('<').next().unwrap_or(raw_type).trim();
                    let simple_ctor = clean_type.rsplit('.').next().unwrap_or(clean_type).trim();
                    // Skip recording `throw new FooException(...)` twice as both a call and a throw
                    let parent_is_throw = node
                        .parent()
                        .map(|p| p.kind() == "throw_statement")
                        .unwrap_or(false);
                    if !parent_is_throw && !clean_type.is_empty() {
                        let (arg_literals, arguments) =
                            extract_call_args(node.child_by_field_name("arguments"), bytes);
                        calls.push(MethodCallSite {
                            qualifier: Some(clean_type.to_string()),
                            method_name: simple_ctor.to_string(),
                            arg_literals,
                            arguments,
                            condition: active_if_condition.map(String::from),
                            line: node.start_position().row + 1,
                            column: node.start_position().column + 1,
                            call_kind: "constructor".into(),
                            chained_from: None,
                            is_noise: false,
                        });
                    }
                }
            }
            return;
        }
        "method_reference" => {
            if let Ok(txt) = node.utf8_text(bytes) {
                if let Some((lhs, rhs)) = txt.split_once("::") {
                    let qual = lhs.trim().trim_start_matches("this.");
                    let m_name = rhs.trim();
                    if !m_name.is_empty() {
                        calls.push(MethodCallSite {
                            qualifier: if qual.is_empty() || qual == "this" {
                                None
                            } else {
                                Some(qual.to_string())
                            },
                            method_name: if m_name == "new" {
                                qual.rsplit('.').next().unwrap_or(qual).to_string()
                            } else {
                                m_name.to_string()
                            },
                            arg_literals: Vec::new(),
                            arguments: Vec::new(),
                            condition: active_if_condition.map(String::from),
                            line: node.start_position().row + 1,
                            column: node.start_position().column + 1,
                            call_kind: if m_name == "new" {
                                "constructor".into()
                            } else {
                                "method_ref".into()
                            },
                            chained_from: None,
                            is_noise: false,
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
                    .split('<')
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

pub fn detect_sql_tables(literal: &str) -> Vec<String> {
    let clean = literal
        .trim_matches('"')
        .trim_matches('\'');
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
            let candidate =
                tokens[i + 1].trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '.');
            if candidate.len() >= 2
                && !candidate.eq_ignore_ascii_case("SELECT")
                && !candidate.eq_ignore_ascii_case("SET")
                && !candidate.eq_ignore_ascii_case("DUAL")
            {
                tables.push(candidate.to_string());
            }
        }
    }
    tables
}

fn detect_http_verb(annotations: &[String]) -> Option<String> {
    for ann in annotations {
        if ann.starts_with("@GET")
            || ann.contains("GetMapping")
            || ann.contains("RequestMethod.GET")
        {
            return Some("GET".into());
        }
        if ann.starts_with("@POST")
            || ann.contains("PostMapping")
            || ann.contains("RequestMethod.POST")
        {
            return Some("POST".into());
        }
        if ann.starts_with("@PUT")
            || ann.contains("PutMapping")
            || ann.contains("RequestMethod.PUT")
        {
            return Some("PUT".into());
        }
        if ann.starts_with("@PATCH")
            || ann.contains("PatchMapping")
            || ann.contains("RequestMethod.PATCH")
        {
            return Some("PATCH".into());
        }
        if ann.starts_with("@DELETE")
            || ann.contains("DeleteMapping")
            || ann.contains("RequestMethod.DELETE")
        {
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
                    return Some(
                        ann[first_quote + 1..first_quote + 1 + second_quote].to_string(),
                    );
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

fn infer_var_initializer_type(declarator: Node<'_>, bytes: &[u8]) -> Option<String> {
    let val = declarator.child_by_field_name("value")?;
    if val.kind() == "object_creation_expression" {
        let t = val.child_by_field_name("type")?.utf8_text(bytes).ok()?;
        return Some(t.trim().to_string());
    }
    if val.kind() == "cast_expression" {
        let t = val.child_by_field_name("type")?.utf8_text(bytes).ok()?;
        return Some(t.trim().to_string());
    }
    None
}

fn collect_method_facts_and_locals(
    node: Node<'_>,
    bytes: &[u8],
    conditions: &mut Vec<SourceFact>,
    queries: &mut Vec<SourceFact>,
    locals: &mut Vec<LocalVariableFact>,
) {
    match node.kind() {
        "class_declaration" | "interface_declaration" | "enum_declaration" | "record_declaration" => {
            return;
        }
        "if_statement" | "while_statement" | "for_statement" | "switch_expression" | "do_statement" => {
            if let Some(condition) = node.child_by_field_name("condition") {
                if let Ok(text) = condition.utf8_text(bytes) {
                    conditions.push(SourceFact {
                        text: text.to_string(),
                        line: condition.start_position().row + 1,
                        kind: node.kind().to_string(),
                    });
                }
            }
        }
        "local_variable_declaration" => {
            let raw_type = node
                .child_by_field_name("type")
                .and_then(|t| t.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim();
            let mut cur = node.walk();
            for sub in node.children(&mut cur) {
                if sub.kind() == "variable_declarator" {
                    if let Some(name_node) = sub.child_by_field_name("name") {
                        let name = name_node.utf8_text(bytes).unwrap_or("").trim().to_string();
                        let resolved_type = if raw_type == "var" || raw_type.is_empty() {
                            infer_var_initializer_type(sub, bytes)
                                .unwrap_or_else(|| "var".to_string())
                        } else {
                            raw_type.to_string()
                        };
                        if !name.is_empty() {
                            locals.push(LocalVariableFact {
                                name,
                                declared_type: resolved_type,
                                line: sub.start_position().row + 1,
                                scope_kind: "local".into(),
                            });
                        }
                    }
                }
            }
        }
        "enhanced_for_statement" => {
            let loop_type = node
                .child_by_field_name("type")
                .and_then(|t| t.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim()
                .to_string();
            let loop_name = node
                .child_by_field_name("name")
                .and_then(|n| n.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim()
                .to_string();
            if !loop_name.is_empty() && !loop_type.is_empty() {
                locals.push(LocalVariableFact {
                    name: loop_name,
                    declared_type: loop_type,
                    line: node.start_position().row + 1,
                    scope_kind: "loop".into(),
                });
            }
        }
        "resource" => {
            let res_type = node
                .child_by_field_name("type")
                .and_then(|t| t.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim()
                .to_string();
            let res_name = node
                .child_by_field_name("name")
                .and_then(|n| n.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim()
                .to_string();
            if !res_name.is_empty() && !res_type.is_empty() {
                locals.push(LocalVariableFact {
                    name: res_name,
                    declared_type: res_type,
                    line: node.start_position().row + 1,
                    scope_kind: "resource".into(),
                });
            }
        }
        "catch_formal_parameter" => {
            let mut cur = node.walk();
            let mut c_type = String::new();
            for sub in node.children(&mut cur) {
                if sub.kind() == "catch_type" {
                    c_type = sub
                        .utf8_text(bytes)
                        .unwrap_or("")
                        .split('|')
                        .next()
                        .unwrap_or("")
                        .trim()
                        .to_string();
                }
            }
            let c_name = node
                .child_by_field_name("name")
                .and_then(|n| n.utf8_text(bytes).ok())
                .unwrap_or("")
                .trim()
                .to_string();
            if !c_name.is_empty() && !c_type.is_empty() {
                locals.push(LocalVariableFact {
                    name: c_name,
                    declared_type: c_type,
                    line: node.start_position().row + 1,
                    scope_kind: "catch".into(),
                });
            }
        }
        "instanceof_expression" => {
            // Java 16+ pattern matching `if (obj instanceof ClienteVip vip)`
            let right = node.child_by_field_name("right");
            let pattern_name = node.child_by_field_name("name");
            if let (Some(r), Some(pn)) = (right, pattern_name) {
                let p_type = r.utf8_text(bytes).unwrap_or("").trim().to_string();
                let p_name = pn.utf8_text(bytes).unwrap_or("").trim().to_string();
                if !p_type.is_empty() && !p_name.is_empty() {
                    locals.push(LocalVariableFact {
                        name: p_name,
                        declared_type: p_type,
                        line: node.start_position().row + 1,
                        scope_kind: "pattern".into(),
                    });
                }
            }
        }
        "string_literal" => {
            if let Ok(literal) = node.utf8_text(bytes) {
                if !detect_sql_tables(literal).is_empty() {
                    queries.push(SourceFact {
                        text: literal.trim_matches('"').to_string(),
                        line: node.start_position().row + 1,
                        kind: "sql_literal".into(),
                    });
                }
            }
        }
        _ => {}
    }

    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        collect_method_facts_and_locals(child, bytes, conditions, queries, locals);
    }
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
        parser
            .set_language(&tree_sitter_java::LANGUAGE.into())
            .unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_callables(
            class.child_by_field_name("body").unwrap(),
            source.as_bytes(),
            "Example",
            "Example",
            None,
        );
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
        parser
            .set_language(&tree_sitter_java::LANGUAGE.into())
            .unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_callables(
            class.child_by_field_name("body").unwrap(),
            source.as_bytes(),
            "Example",
            "Example",
            None,
        );
        assert_eq!(methods[0].soap_operation.as_deref(), Some("externalName"));
        assert_eq!(methods[1].http_method.as_deref(), Some("PATCH"));
    }

    #[test]
    fn extracts_overloads_constructors_nested_types_records_locals_and_chains() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let file = std::env::temp_dir().join(format!("grapho-java21-{suffix}.java"));
        let source = r#"package br.corp.core;
        public class OuterService {
            private String a, b;
            public OuterService(AuditClient audit) {
                audit.registrar("init");
            }
            public void processar(String cpf) {
                Executor exec = new FastExecutor();
                exec.rodar(cpf);
            }
            public void processar(String cpf, int tentativas) {
                factory.getExecutor().rodar(cpf);
            }
            public static class InnerConfig {
                private int timeout;
            }
            public record CalculoRecord(String protocolo, java.math.BigDecimal valor) {}
        }"#;
        std::fs::write(&file, source).unwrap();
        let parsed = parse_java_files_with_diagnostics("core", None, &[file.clone()]);
        std::fs::remove_file(&file).unwrap();

        assert_eq!(parsed.complete_count, 1);
        assert_eq!(parsed.symbols.len(), 3);

        let outer = parsed.symbols.iter().find(|s| s.id == "br.corp.core.OuterService").unwrap();
        assert_eq!(outer.fields.len(), 2); // multi-declarator `a, b`
        assert_eq!(outer.methods.len(), 3); // 1 constructor + 2 overloaded `processar`

        // Overloads have distinct normalized IDs without collision
        assert!(outer.methods.iter().any(|m| m.id == "br.corp.core.OuterService#<init>(AuditClient)" && m.callable_kind == "constructor"));
        let p1 = outer.methods.iter().find(|m| m.id == "br.corp.core.OuterService#processar(String)").unwrap();
        let p2 = outer.methods.iter().find(|m| m.id == "br.corp.core.OuterService#processar(String,int)").unwrap();
        assert!(p1.local_variables.iter().any(|v| v.name == "exec" && v.declared_type == "Executor"));
        assert!(p1.calls.iter().any(|c| c.call_kind == "constructor" && c.method_name == "FastExecutor"));
        assert!(p2.calls.iter().any(|c| c.method_name == "getExecutor"));
        assert!(p2.calls.iter().any(|c| c.method_name == "rodar" && c.call_kind == "chained" && c.chained_from.as_deref() == Some("factory.getExecutor()")));

        let inner = parsed.symbols.iter().find(|s| s.id == "br.corp.core.OuterService$InnerConfig").unwrap();
        assert_eq!(inner.enclosing_symbol_id.as_deref(), Some("br.corp.core.OuterService"));

        let rec = parsed.symbols.iter().find(|s| s.id == "br.corp.core.OuterService$CalculoRecord").unwrap();
        assert_eq!(rec.fields.len(), 2);
        assert_eq!(rec.fields[1].field_type, "java.math.BigDecimal");
    }

    #[test]
    fn recovers_partial_syntax_and_reports_diagnostic() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let file = std::env::temp_dir().join(format!("grapho-broken-{suffix}.java"));
        let source = r#"package br.corp;
        public class BrokenService {
            public void valido() { helper.exec(); }
            public void quebrado( {
        "#;
        std::fs::write(&file, source).unwrap();
        let parsed = parse_java_files_with_diagnostics("core", None, &[file.clone()]);
        std::fs::remove_file(&file).unwrap();

        assert_eq!(parsed.partial_count, 1);
        assert!(parsed.diagnostics.iter().any(|d| d.code == "SYNTAX_PARTIAL"));
        assert!(!parsed.symbols.is_empty());
        assert_eq!(parsed.symbols[0].parse_status, "partial");
    }
}
