use crate::detectors::classify_stereotype;
use crate::gir::{
    build_callable_signature, AnalysisDiagnostic, FileInventoryEntry, LocalVariableFact,
    TypedParameter,
};
use crate::models::{
    FlowInstruction, MethodCallSite, MethodSummary, ReturnSite, SourceFact, SymbolField, SymbolRecord, ThrownExceptionSite,
};
use crate::scanner::read_source_resilient;
use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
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
    parse_java_files_cancellable(project_name, project_root, files, &|| false)
        .expect("análise sem solicitação de cancelamento")
}

pub fn parse_java_files_cancellable(
    project_name: &str,
    project_root: Option<&Path>,
    files: &[PathBuf],
    cancelled: &(impl Fn() -> bool + Sync),
) -> Option<JavaParseOutput> {
    parse_java_files_cancellable_with_progress(project_name, project_root, files, cancelled, &|_, _| {})
}

pub fn parse_java_files_cancellable_with_progress(
    project_name: &str,
    project_root: Option<&Path>,
    files: &[PathBuf],
    cancelled: &(impl Fn() -> bool + Sync),
    on_progress: &(impl Fn(usize, usize) + Sync),
) -> Option<JavaParseOutput> {
    let parallelism = std::thread::available_parallelism().map(usize::from).unwrap_or(1).min(4);
    parse_java_files_with_budget(project_name, project_root, files, cancelled, on_progress, parallelism, 64 * 1024 * 1024)
}

fn parse_java_files_with_budget(
    project_name: &str,
    project_root: Option<&Path>,
    files: &[PathBuf],
    cancelled: &(impl Fn() -> bool + Sync),
    on_progress: &(impl Fn(usize, usize) + Sync),
    max_parallel_files: usize,
    max_batch_bytes: u64,
) -> Option<JavaParseOutput> {
    if cancelled() { return None; }
    let mut out = JavaParseOutput {
        symbols: Vec::new(),
        inventory: Vec::with_capacity(files.len()),
        diagnostics: Vec::new(),
        complete_count: 0,
        partial_count: 0,
        failed_count: 0,
        encoding_fallbacks: 0,
    };

    let mut start = 0;
    on_progress(0, files.len());
    while start < files.len() {
        if cancelled() { return None; }
        let end = java_batch_end(files, start, max_parallel_files, max_batch_bytes, |path| {
            std::fs::metadata(path).map(|m| m.len()).unwrap_or(max_batch_bytes.max(1))
        });
        let per_file: Option<Vec<SingleFileParse>> = files[start..end].par_iter().map(|path| {
            if cancelled() { None } else { Some(parse_single_java_file(project_name, project_root, path)) }
        }).collect();
        for item in per_file? {
            if cancelled() { return None; }
            if item.used_encoding_fallback { out.encoding_fallbacks += 1; }
            match item.inventory.status.as_str() {
                "complete" => out.complete_count += 1,
                "partial" => out.partial_count += 1,
                _ => out.failed_count += 1,
            }
            out.symbols.extend(item.symbols);
            out.inventory.push(item.inventory);
            out.diagnostics.extend(item.diagnostics);
        }
        start = end;
        on_progress(start, files.len());
    }

    let mut qualified_counts = HashMap::<&str, usize>::new();
    for symbol in &out.symbols { *qualified_counts.entry(&symbol.qualified_name).or_default() += 1; }
    for symbol in &out.symbols {
        if qualified_counts.get(symbol.qualified_name.as_str()).copied().unwrap_or(0) > 1 {
            out.diagnostics.push(AnalysisDiagnostic {
                severity: "warning".into(), code: "DUPLICATE_QUALIFIED_TYPE".into(),
                file_path: symbol.file_path.clone(), line: symbol.start_line, column: symbol.start_column,
                message: format!("Tipo '{}' também foi declarado em outro local; a resolução depende do contexto dos módulos.", symbol.qualified_name),
            });
        }
    }
    if cancelled() { None } else { Some(out) }
}

// Large or inaccessible files get their own batch; no input is omitted.
fn java_batch_end(files: &[PathBuf], start: usize, max_files: usize, max_bytes: u64, size: impl Fn(&Path) -> u64) -> usize {
    let mut end = start;
    let mut total = 0u64;
    let max_files = max_files.max(1);
    let max_bytes = max_bytes.max(1);
    while end < files.len() && end - start < max_files {
        let bytes = size(&files[end]);
        if end > start && total.saturating_add(bytes) > max_bytes { break; }
        total = total.saturating_add(bytes);
        end += 1;
        if total >= max_bytes { break; }
    }
    end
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
        relative_path: &rel_path,
        source,
        bytes,
        file_parse_status: status,
    };

    collect_type_declarations(root, &ctx, None, None, &mut symbols, &mut HashSet::new());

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
    relative_path: &'a str,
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
    seen_ids: &mut HashSet<String>,
) {
    let mut cursor = container.walk();
    for child in container.children(&mut cursor) {
        if child.kind() == "ERROR" {
            if let Some((rec_kind, simple_name)) = recover_partial_type_header(child, ctx.bytes) {
                let display_name = match enclosing_display_name {
                    Some(parent_disp) => format!("{parent_disp}.{simple_name}"),
                    None => simple_name.to_string(),
                };
                let base_id = match enclosing_id {
                    Some(parent_id) => format!("{parent_id}${simple_name}"),
                    None if ctx.package_name.is_empty() => format!("file::{}::{simple_name}", ctx.relative_path),
                    None => format!("file::{}::{}.{simple_name}", ctx.relative_path, ctx.package_name),
                };
                let id = unique_java_id(base_id, child, seen_ids);
                let qualified_name = if ctx.package_name.is_empty() {
                    display_name.clone()
                } else {
                    format!("{}.{}", ctx.package_name, display_name)
                };
                let (modifiers, annotations) = extract_modifiers_and_annotations(child, ctx.bytes);
                let class_route_prefix = extract_routes_with_constants(&annotations, &HashMap::new());
                let node_text = child.utf8_text(ctx.bytes).unwrap_or(ctx.source);
                let stereotype =
                    classify_stereotype(rec_kind, &display_name, &annotations, node_text);
                let fields = extract_fields(child, ctx.bytes);
                let methods = extract_callables(
                    child,
                    ctx.bytes,
                    &id,
                    simple_name,
                    &class_route_prefix,
                    &HashMap::new(),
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
                    source_facts: Vec::new(),
                    file_path: ctx.file_path_str.to_string(),
                    start_line: child.start_position().row + 1,
                    end_line: child.end_position().row + 1,
                    start_column: child.start_position().column + 1,
                    end_column: child.end_position().column + 1,
                    parse_status: "partial".to_string(),
                    fields,
                    methods,
                });
                collect_type_declarations(child, ctx, Some(&id), Some(&display_name), out, seen_ids);
            } else {
                collect_type_declarations(
                    child,
                    ctx,
                    enclosing_id,
                    enclosing_display_name,
                    out,
                    seen_ids,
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

        let base_id = match enclosing_id {
            Some(parent_id) => format!("{parent_id}${simple_name}"),
            None if ctx.package_name.is_empty() => format!("file::{}::{simple_name}", ctx.relative_path),
            None => format!("file::{}::{}.{simple_name}", ctx.relative_path, ctx.package_name),
        };
        let id = unique_java_id(base_id, child, seen_ids);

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

        let route_constants = child.child_by_field_name("body")
            .map(|body| extract_route_constants(body, ctx.bytes)).unwrap_or_default();
        let class_route_prefix = extract_routes_with_constants(&annotations, &route_constants);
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
                        enum_args: None,
                        enum_arg_names: Vec::new(),
                        enum_code_arg: None,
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
                &class_route_prefix,
                &route_constants,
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
            source_facts: Vec::new(),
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
            collect_type_declarations(body, ctx, Some(&id), Some(&display_name), out, seen_ids);
            let mut b_cur = body.walk();
            for b_child in body.children(&mut b_cur) {
                if b_child.kind() == "enum_body_declarations" {
                    collect_type_declarations(b_child, ctx, Some(&id), Some(&display_name), out, seen_ids);
                }
            }
        }
    }
}

fn unique_java_id(base: String, node: Node<'_>, seen: &mut HashSet<String>) -> String {
    if seen.insert(base.clone()) { return base; }
    let pos = node.start_position();
    let mut ordinal = 0usize;
    loop {
        let candidate = format!("duplicate@{}:{}:{}::{base}", pos.row + 1, pos.column + 1, ordinal);
        if seen.insert(candidate.clone()) { return candidate; }
        ordinal += 1;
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
    let mut in_string = false;
    let mut escaped = false;
    for (idx, ch) in s.char_indices() {
        if in_string {
            if escaped { escaped = false; }
            else if ch == '\\' { escaped = true; }
            else if ch == '"' { in_string = false; }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '<' | '(' | '{' | '[' => depth += 1,
            '>' | ')' | '}' | ']' => depth = depth.saturating_sub(1),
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

fn node_text<'a>(node: Node<'_>, bytes: &'a [u8]) -> &'a str {
    node.utf8_text(bytes).unwrap_or("").trim()
}

fn assigned_field(node: Node<'_>, bytes: &[u8]) -> Option<String> {
    let target = if node.kind() == "field_access" { node.child_by_field_name("field")? } else { node };
    (target.kind() == "identifier").then(|| node_text(target, bytes).to_string())
}

/// Nome do campo de cada parâmetro do construtor do enum e índice do parâmetro que é o código
/// (campo devolvido por getCodigoOriginal/getCodigo/getId...; senão campo chamado codigo/id/code).
fn enum_constructor_shape(body: Node<'_>, bytes: &[u8]) -> (Vec<String>, Option<usize>) {
    if body.kind() != "enum_body" { return (Vec::new(), None); }
    let mut cursor = body.walk();
    let members: Vec<Node<'_>> = body.children(&mut cursor)
        .flat_map(|c| if c.kind() == "enum_body_declarations" { let mut w = c.walk(); c.children(&mut w).collect::<Vec<_>>() } else { vec![c] })
        .collect();
    let Some(ctor) = members.iter().filter(|m| m.kind() == "constructor_declaration")
        .max_by_key(|m| m.child_by_field_name("parameters").map_or(0, |p| p.named_child_count())) else { return (Vec::new(), None); };
    let mut params = Vec::new();
    if let Some(list) = ctor.child_by_field_name("parameters") {
        let mut w = list.walk();
        for p in list.children(&mut w).filter(|p| p.kind() == "formal_parameter" || p.kind() == "spread_parameter") {
            if let Some(name) = p.child_by_field_name("name") { params.push(node_text(name, bytes).to_string()); }
        }
    }
    let mut names = params.clone();
    if let Some(body) = ctor.child_by_field_name("body") {
        let mut stack = vec![body];
        while let Some(n) = stack.pop() {
            if n.kind() == "assignment_expression" {
                let (Some(l), Some(r)) = (n.child_by_field_name("left"), n.child_by_field_name("right")) else { continue };
                if let (Some(field), Some(i)) = (assigned_field(l, bytes), params.iter().position(|p| p == node_text(r, bytes))) { names[i] = field; }
            }
            let mut w = n.walk();
            stack.extend(n.children(&mut w));
        }
    }
    const GETTERS: [&str; 6] = ["getCodigoOriginal", "getCodigo", "getId", "getValor", "getCode", "getValue"];
    const FIELDS: [&str; 6] = ["codigo", "codigooriginal", "id", "code", "valor", "value"];
    let returned = |getter: &str| members.iter()
        .find(|m| m.kind() == "method_declaration" && m.child_by_field_name("name").is_some_and(|n| node_text(n, bytes) == getter))
        .and_then(|m| m.child_by_field_name("body"))
        .and_then(|b| { let mut w = b.walk(); let found = b.children(&mut w).find(|s| s.kind() == "return_statement"); found })
        .and_then(|r| r.named_child(0))
        .and_then(|e| assigned_field(e, bytes));
    let code = GETTERS.iter().find_map(|g| returned(g).and_then(|f| names.iter().position(|n| *n == f)))
        .or_else(|| FIELDS.iter().find_map(|f| names.iter().position(|n| n.eq_ignore_ascii_case(f))));
    (names, code)
}

fn extract_fields(body: Node<'_>, bytes: &[u8]) -> Vec<SymbolField> {
    let enum_shape = enum_constructor_shape(body, bytes);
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
                        enum_args: child.child_by_field_name("arguments").and_then(|n| n.utf8_text(bytes).ok())
                            .map(|t| t.trim().trim_start_matches('(').trim_end_matches(')').trim().to_string()).filter(|t| !t.is_empty()),
                        enum_arg_names: enum_shape.0.clone(),
                        enum_code_arg: enum_shape.1,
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
                            enum_args: None,
                            enum_arg_names: Vec::new(),
                            enum_code_arg: None,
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
    class_route_prefix: &[String],
    route_constants: &HashMap<String, String>,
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
        let http_methods = detect_http_verbs(&annotations);
        let http_method = http_methods.first().cloned();
        let method_routes = extract_routes_with_constants(&annotations, route_constants);
        let mut route_paths = Vec::new();
        if http_method.is_some() || !method_routes.is_empty() {
            let prefixes: Vec<Option<&str>> = if class_route_prefix.is_empty() { vec![None] } else { class_route_prefix.iter().map(|s| Some(s.as_str())).collect() };
            let suffixes: Vec<Option<&str>> = if method_routes.is_empty() { vec![None] } else { method_routes.iter().map(|s| Some(s.as_str())).collect() };
            for prefix in prefixes { for suffix in &suffixes {
                let path = join_routes(prefix, *suffix);
                if !route_paths.contains(&path) { route_paths.push(path); }
            } }
        }
        let route_path = route_paths.first().cloned();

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

        let mut body_facts = MethodBodyFacts::default();
        let mut control_flow = None;
        let mut conditions = Vec::new();
        let mut sql_queries = Vec::new();
        let method_body = child.child_by_field_name("body");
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

        if let Some(method_body) = method_body {
            let mut instructions = Vec::new();
            collect_method_facts_and_locals(
                method_body,
                bytes,
                &mut conditions,
                &mut sql_queries,
                &mut local_variables,
            );
            walk_method_body(method_body, bytes, None, &mut body_facts, &mut instructions);
            if !method_body.has_error() {
                control_flow = Some(instructions);
            }
        }

        let MethodBodyFacts { calls, mut throws, sql_tables, returns } = body_facts;
        let return_sites = method_body.map(|_| returns);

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
            http_methods,
            route_path,
            route_paths,
            soap_operation,
            calls,
            throws,
            sql_tables,
            conditions,
            sql_queries,
            return_sites,
            control_flow,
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

#[derive(Default)]
struct MethodBodyFacts {
    calls: Vec<MethodCallSite>,
    throws: Vec<ThrownExceptionSite>,
    sql_tables: Vec<String>,
    returns: Vec<ReturnSite>,
}

fn walk_method_body(
    node: Node<'_>,
    bytes: &[u8],
    active_if_condition: Option<&str>,
    facts: &mut MethodBodyFacts,
    flow: &mut Vec<FlowInstruction>,
) {
    match node.kind() {
        // Do not descend into anonymous/local inner class bodies as part of the enclosing method's direct calls
        "class_declaration" | "interface_declaration" | "enum_declaration" | "record_declaration" => {
            return;
        }
        "if_statement" | "ternary_expression" => {
            if let Some(condition) = node.child_by_field_name("condition") {
                let text = condition.utf8_text(bytes).unwrap_or("").trim();
                // The decision card already shows this expression, including its calls.
                walk_method_body(condition, bytes, active_if_condition, facts, &mut Vec::new());
                let mut branch = |field: &str, expression: &str| {
                    let mut instructions = Vec::new();
                    if let Some(body) = node.child_by_field_name(field) {
                        let guard = match active_if_condition {
                            Some(parent) => format!("({parent}) && ({expression})"),
                            None => expression.to_string(),
                        };
                        walk_method_body(body, bytes, Some(&guard), facts, &mut instructions);
                    }
                    instructions
                };
                let when_true = branch("consequence", text);
                let when_false = branch("alternative", &format!("!({text})"));
                flow.push(FlowInstruction::Decision {
                    condition: text.to_string(),
                    line: condition.start_position().row + 1,
                    when_true,
                    when_false,
                });
                return;
            }
        }
        "lambda_expression" | "while_statement" | "do_statement" | "for_statement"
        | "enhanced_for_statement" | "switch_expression" | "try_statement"
        | "try_with_resources_statement" | "labeled_statement" => {
            if node.kind() != "lambda_expression" {
                flow.push(FlowInstruction::Inspect {
                    construct: node.kind().to_string(),
                    line: node.start_position().row + 1,
                });
            }
            let mut cursor = node.walk();
            let mut unmodeled = Vec::new();
            for child in node.children(&mut cursor) {
                walk_method_body(child, bytes, active_if_condition, facts, &mut unmodeled);
            }
            return;
        }
        "binary_expression" if node.child_by_field_name("operator").is_some_and(|operator| matches!(operator.kind(), "&&" | "||")) => {
            // Preserve call facts without sequencing a short-circuited operand in the diagram.
            let mut cursor = node.walk();
            let mut unmodeled = Vec::new();
            for child in node.children(&mut cursor) {
                walk_method_body(child, bytes, active_if_condition, facts, &mut unmodeled);
            }
            return;
        }
        "method_invocation" => {
            // Walk receiver/object first so chained calls `a.b().c()` appear in natural execution order!
            let object_node = node.child_by_field_name("object");
            if let Some(obj) = object_node {
                walk_method_body(obj, bytes, active_if_condition, facts, flow);
            }
            if let Some(args_node) = node.child_by_field_name("arguments") {
                walk_method_body(
                    args_node,
                    bytes,
                    active_if_condition,
                    facts,
                    flow,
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

                    let (arg_literals, arguments) =
                        extract_call_args(node.child_by_field_name("arguments"), bytes);
                    flow.push(FlowInstruction::Call { index: facts.calls.len() });
                    facts.calls.push(MethodCallSite {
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
            return;
        }
        "object_creation_expression" => {
            if let Some(args_node) = node.child_by_field_name("arguments") {
                walk_method_body(
                    args_node,
                    bytes,
                    active_if_condition,
                    facts,
                    flow,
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
                        flow.push(FlowInstruction::Call { index: facts.calls.len() });
                        facts.calls.push(MethodCallSite {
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
                        flow.push(FlowInstruction::Call { index: facts.calls.len() });
                        facts.calls.push(MethodCallSite {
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
        "return_statement" => {
            let mut cursor = node.walk();
            let expression = node.named_children(&mut cursor).find(|child| !child.is_extra());
            if let Some(expression) = expression {
                walk_method_body(expression, bytes, active_if_condition, facts, flow);
            }
            let mut ancestor = node.parent();
            while let Some(parent) = ancestor {
                match parent.kind() {
                    "lambda_expression" => break,
                    "method_declaration" | "constructor_declaration" => {
                        let expression = expression.and_then(|child| child.utf8_text(bytes).ok()).map(str::to_owned);
                        flow.push(FlowInstruction::Return { index: facts.returns.len() });
                        facts.returns.push(ReturnSite {
                            expression,
                            condition: active_if_condition.map(String::from),
                            line: node.start_position().row + 1,
                        });
                        break;
                    }
                    _ => ancestor = parent.parent(),
                }
            }
            return;
        }
        "throw_statement" => {
            let mut cursor = node.walk();
            for child in node.named_children(&mut cursor) {
                walk_method_body(child, bytes, active_if_condition, facts, flow);
            }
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
                flow.push(FlowInstruction::Throw { index: facts.throws.len() });
                facts.throws.push(ThrownExceptionSite {
                    exception_type: exc_type,
                    condition: active_if_condition.map(String::from),
                    line: node.start_position().row + 1,
                });
            }
            return;
        }
        "string_literal" => {
            if let Ok(lit) = node.utf8_text(bytes) {
                for table in detect_sql_tables(lit) {
                    if !facts.sql_tables.contains(&table) {
                        facts.sql_tables.push(table);
                    }
                }
            }
        }
        _ => {}
    }

    let cond_ref = active_if_condition;
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        walk_method_body(child, bytes, cond_ref, facts, flow);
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

fn detect_http_verbs(annotations: &[String]) -> Vec<String> {
    let mut verbs = Vec::<String>::new();
    for ann in annotations {
        let text = ann.trim().trim_start_matches('@');
        let (raw_name, args) = text.split_once('(').map_or((text, ""), |(name, rest)| (name, rest.strip_suffix(')').unwrap_or(rest)));
        let name = raw_name.rsplit('.').next().unwrap_or(raw_name);
        let mut found: Vec<String> = match name {
            "GET" | "GetMapping" => vec!["GET".into()],
            "POST" | "PostMapping" => vec!["POST".into()],
            "PUT" | "PutMapping" => vec!["PUT".into()],
            "PATCH" | "PatchMapping" => vec!["PATCH".into()],
            "DELETE" | "DeleteMapping" => vec!["DELETE".into()],
            "HEAD" => vec!["HEAD".into()],
            "OPTIONS" => vec!["OPTIONS".into()],
            "RequestMapping" => {
                let method_arg = split_top_level_commas(args).into_iter().find_map(|arg| {
                    let (key, value) = arg.split_once('=')?;
                    (key.trim() == "method").then_some(value.trim())
                });
                match method_arg {
                    None => vec!["REQUEST".into()],
                    Some(raw) => {
                        let inner = raw.strip_prefix('{').and_then(|s| s.strip_suffix('}')).unwrap_or(raw);
                        let mut list = Vec::new();
                        for item in split_top_level_commas(inner) {
                            let value = item.trim();
                            if value.is_empty() { continue; }
                            let verb = value.rsplit_once("RequestMethod.").map(|(prefix, v)| (prefix, v));
                            match verb {
                                Some((prefix, v)) if (prefix.is_empty() || prefix.ends_with('.')) && matches!(v, "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" | "TRACE") => list.push(v.to_string()),
                                _ => list.push("{método não resolvido}".into()),
                            }
                        }
                        if list.is_empty() { list.push("REQUEST".into()); }
                        list
                    }
                }
            }
            _ => Vec::new(),
        };
        for verb in found.drain(..) { if !verbs.contains(&verb) { verbs.push(verb); } }
    }
    verbs
}

fn extract_route_from_annotations(annotations: &[String]) -> Option<String> {
    extract_routes_with_constants(annotations, &HashMap::new()).into_iter().next()
}

fn extract_routes_with_constants(annotations: &[String], constants: &HashMap<String, String>) -> Vec<String> {
    for ann in annotations {
        let Some((raw_name, rest)) = ann.trim().trim_start_matches('@').split_once('(') else { continue; };
        let name = raw_name.rsplit('.').next().unwrap_or(raw_name);
        if !matches!(name, "Path" | "RequestMapping" | "GetMapping" | "PostMapping" | "PutMapping" | "PatchMapping" | "DeleteMapping") { continue; }
        let args = rest.strip_suffix(')').unwrap_or(rest).trim();
        for arg in split_top_level_commas(args) {
            let arg = arg.trim();
            let value = if arg.starts_with('"') { arg } else if let Some((key, value)) = arg.split_once('=') {
                if !matches!(key.trim(), "value" | "path") { continue; }
                value.trim()
            } else { arg };
            if value.is_empty() { continue; }
            let values = if value.starts_with('{') && value.ends_with('}') {
                split_top_level_commas(&value[1..value.len()-1])
            } else { vec![value] };
            let mut routes = Vec::new();
            for value in values {
                if value.trim().is_empty() { continue; }
                let route = evaluate_route_expression(value, constants).unwrap_or_else(|| "{caminho não resolvido}".to_string());
                if !routes.contains(&route) { routes.push(route); }
            }
            return routes;
        }
    }
    Vec::new()
}

// Only literal strings and constants declared in this class are resolved. Anything
// depending on imports, methods, arrays, or unsupported Java escapes stays unknown.
fn evaluate_route_expression(expression: &str, constants: &HashMap<String, String>) -> Option<String> {
    let mut chars = expression.chars().peekable();
    let mut output = String::new();
    let mut need_term = true;
    while let Some(&c) = chars.peek() {
        if c.is_whitespace() { chars.next(); continue; }
        if !need_term {
            if c != '+' { return None; }
            chars.next(); need_term = true; continue;
        }
        if c == '"' {
            chars.next();
            let mut closed = false;
            while let Some(c) = chars.next() {
                match c {
                    '"' => { closed = true; break; }
                    '\\' => output.push(match chars.next()? {
                        '"' => '"', '\\' => '\\', 'n' => '\n', 'r' => '\r', 't' => '\t', 'b' => '\u{0008}', 'f' => '\u{000c}', _ => return None,
                    }),
                    '\n' | '\r' => return None,
                    _ => output.push(c),
                }
            }
            if !closed { return None; }
        } else if c.is_ascii_alphabetic() || c == '_' || c == '$' {
            let mut name = String::new();
            while let Some(&ch) = chars.peek() {
                if ch.is_ascii_alphanumeric() || ch == '_' || ch == '$' { name.push(ch); chars.next(); } else { break; }
            }
            output.push_str(constants.get(&name)?);
        } else { return None; }
        need_term = false;
    }
    if need_term { None } else { Some(output) }
}

fn extract_route_constants(body: Node<'_>, bytes: &[u8]) -> HashMap<String, String> {
    let mut declarations = Vec::new();
    let mut cursor = body.walk();
    for field in body.named_children(&mut cursor).filter(|n| n.kind() == "field_declaration") {
        let (modifiers, _) = extract_modifiers_and_annotations(field, bytes);
        if !modifiers.iter().any(|m| m == "static") || !modifiers.iter().any(|m| m == "final") { continue; }
        let field_type = field.child_by_field_name("type").and_then(|n| n.utf8_text(bytes).ok()).unwrap_or("");
        if !matches!(field_type, "String" | "java.lang.String") { continue; }
        let mut inner = field.walk();
        for variable in field.named_children(&mut inner).filter(|n| n.kind() == "variable_declarator") {
            if let (Some(name), Some(value)) = (variable.child_by_field_name("name"), variable.child_by_field_name("value")) {
                if let (Ok(name), Ok(value)) = (name.utf8_text(bytes), value.utf8_text(bytes)) {
                    declarations.push((name.to_string(), value.to_string()));
                }
            }
        }
    }
    let mut counts = HashMap::<String, usize>::new();
    for (name, _) in &declarations { *counts.entry(name.clone()).or_default() += 1; }
    let mut resolved = HashMap::new();
    for _ in 0..declarations.len() {
        let mut progress = false;
        for (name, value) in &declarations {
            if counts[name] != 1 || resolved.contains_key(name) { continue; }
            if let Some(value) = evaluate_route_expression(value, &resolved) {
                resolved.insert(name.clone(), value); progress = true;
            }
        }
        if !progress { break; }
    }
    resolved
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
    fn bounded_batches_preserve_all_files_and_equivalent_results() {
        let paths: Vec<_> = ["10", "30", "150", "20", "90"].iter().map(PathBuf::from).collect();
        let size = |path: &Path| path.to_str().unwrap().parse::<u64>().unwrap();
        assert_eq!(java_batch_end(&paths, 0, 4, 100, size), 2);
        assert_eq!(java_batch_end(&paths, 2, 4, 100, size), 3, "Arquivo acima do orçamento deve ser processado sozinho");
        assert_eq!(java_batch_end(&paths, 3, 4, 100, size), 4);
        assert_eq!(java_batch_end(&paths, 0, 0, 0, size), 1, "Limites mínimos ainda precisam avançar");

        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-batches-{suffix}"));
        std::fs::create_dir_all(&root).unwrap();
        let mut files = Vec::new();
        for n in 0..5 {
            let file = root.join(format!("Type{n}.java"));
            std::fs::write(&file, format!("package sample; class Type{n} {{ void work() {{}} }}")).unwrap();
            files.push(file);
        }
        let single = parse_java_files_with_budget("test", Some(&root), &files, &|| false, &|_, _| {}, 1, 1).unwrap();
        let updates = std::sync::Mutex::new(Vec::new());
        let batched = parse_java_files_with_budget("test", Some(&root), &files, &|| false, &|done, total| updates.lock().unwrap().push((done, total)), 4, 1024 * 1024).unwrap();
        assert_eq!(single.complete_count, files.len());
        assert_eq!(batched.complete_count, files.len());
        assert_eq!(serde_json::to_string(&single.symbols).unwrap(), serde_json::to_string(&batched.symbols).unwrap());
        assert_eq!(serde_json::to_string(&single.inventory).unwrap(), serde_json::to_string(&batched.inventory).unwrap());
        assert_eq!(*updates.lock().unwrap(), vec![(0, 5), (4, 5), (5, 5)]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn cancelled_java_parse_does_not_return_partial_results() {
        let path = std::env::temp_dir().join(format!("grapho-cancel-{}.java", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::write(&path, "class Example { void action() {} }").unwrap();
        let checks = std::sync::atomic::AtomicUsize::new(0);
        let result = parse_java_files_cancellable("test", None, &[path.clone()], &|| checks.fetch_add(1, std::sync::atomic::Ordering::Relaxed) >= 2);
        assert!(result.is_none(), "A análise cancelada não deve publicar resultados parciais");
        std::fs::remove_file(path).unwrap();
    }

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
            &[],
            &HashMap::new(),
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
    fn extracts_guarded_method_returns_without_lambda_returns() {
        let source = r#"class Example {
            String run(boolean active) {
                Supplier<String> supplier = () -> { return "lambda"; };
                if (active) return supplier.get();
                else return "inactive";
            }
        }"#;
        let mut parser = Parser::new();
        parser.set_language(&tree_sitter_java::LANGUAGE.into()).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_callables(
            class.child_by_field_name("body").unwrap(),
            source.as_bytes(),
            "Example",
            "Example",
            &[],
            &HashMap::new(),
        );
        let returns = methods[0].return_sites.as_ref().unwrap();
        assert_eq!(returns.len(), 2);
        assert_eq!(returns[0].expression.as_deref(), Some("supplier.get()"));
        assert_eq!(returns[0].condition.as_deref(), Some("(active)"));
        assert_eq!(returns[0].line, 4);
        assert_eq!(returns[1].expression.as_deref(), Some("\"inactive\""));
        assert_eq!(returns[1].condition.as_deref(), Some("!((active))"));
        assert_eq!(returns[1].line, 5);
    }

    #[test]
    fn records_nested_branches_and_continuation_in_statement_order() {
        let source = r#"class Example {
            String run(boolean valid, boolean cached) {
                if (!valid) throw new IllegalStateException();
                if (cached) { if (hit()) return read(); }
                else refresh();
                while (waiting()) poll();
                return finish();
            }
        }"#;
        let mut parser = Parser::new();
        parser.set_language(&tree_sitter_java::LANGUAGE.into()).unwrap();
        let tree = parser.parse(source, None).unwrap();
        let class = tree.root_node().named_child(0).unwrap();
        let methods = extract_callables(class.child_by_field_name("body").unwrap(), source.as_bytes(), "Example", "Example", &[], &HashMap::new());
        let method = &methods[0];
        let instructions = method.control_flow.as_deref().unwrap();
        assert_eq!(instructions.len(), 5);
        let FlowInstruction::Decision { when_true, when_false, .. } = &instructions[0] else { panic!("missing guard") };
        assert!(matches!(when_true.as_slice(), [FlowInstruction::Throw { index: 0 }]));
        assert!(when_false.is_empty());
        let FlowInstruction::Decision { when_true, when_false, .. } = &instructions[1] else { panic!("missing branch") };
        assert!(matches!(when_true.as_slice(), [FlowInstruction::Decision { .. }]));
        assert!(matches!(when_false.as_slice(), [FlowInstruction::Call { index: 2 }]));
        assert!(matches!(instructions[2], FlowInstruction::Inspect { line: 6, .. }));
        assert!(matches!(instructions[3], FlowInstruction::Call { index: 5 }));
        assert!(matches!(instructions[4], FlowInstruction::Return { index: 1 }));
        assert_eq!(method.calls[5].method_name, "finish");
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
            &[],
            &HashMap::new(),
        );
        assert_eq!(methods[0].soap_operation.as_deref(), Some("externalName"));
        assert_eq!(methods[1].http_method.as_deref(), Some("PATCH"));
    }

    #[test]
    fn endpoint_route_ignores_media_types_and_preserves_unresolved_expressions() {
        assert_eq!(extract_route_from_annotations(&["@GetMapping(produces = \"application/json\", path = \"/orders\")".into()]).as_deref(), Some("/orders"));
        assert_eq!(extract_route_from_annotations(&["@RequestMapping(produces = \"application/json\")".into()]), None);
        assert_eq!(extract_route_from_annotations(&["@GetMapping(path = API_PREFIX + \"/orders\")".into()]).as_deref(), Some("{caminho não resolvido}"));
        assert_eq!(extract_routes_with_constants(&["@GetMapping(path = {\"/one\", \"/two\"})".into()], &HashMap::new()), vec!["/one", "/two"]);
        assert_eq!(extract_route_from_annotations(&["@PathVariable(\"id\")".into()]), None);
        assert_eq!(extract_route_from_annotations(&["@Path(\"/query?x=y\")".into()]).as_deref(), Some("/query?x=y"));
        assert_eq!(extract_route_from_annotations(&["@GetMapping(path = \"/a,b\" + \"/items\", produces = \"text/plain\")".into()]).as_deref(), Some("/a,b/items"));
        assert_eq!(extract_route_from_annotations(&["@GetMapping(path = \"/a\" + Unknown.ROOT)".into()]).as_deref(), Some("{caminho não resolvido}"));
    }

    #[test]
    fn enum_code_is_the_field_the_enum_itself_exposes_as_codigo() {
        let file = std::env::temp_dir().join(format!("grapho-enum-code-{}.java", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::write(&file, r#"
            enum SexoEnum {
                MASCULINO("M", "Masculino", 3, "A"), FEMININO("F", "Feminino", 4, "D");
                private final String codigo; private final String descricao; private final Integer sexoBucb; private final String sexoBol;
                SexoEnum(String id, String descricao, Integer sexoBucb, String sexoBol) { this.codigo = id; this.descricao = descricao; this.sexoBucb = sexoBucb; this.sexoBol = sexoBol; }
                public String getCodigo() { return codigo; }
            }
            enum FranquiaEnum {
                NORMAL(22, "Obrigatória (22)");
                private final Integer codigo; private final String descricao;
                FranquiaEnum(Integer codigo, String descricao) { this.codigo = codigo; this.descricao = descricao; }
                public String getCodigo() { return String.valueOf(codigo); }
                public Integer getCodigoOriginal() { return codigo; }
            }
        "#).unwrap();
        let parsed = parse_java_files_with_diagnostics("test", None, &[file.clone()]);
        let constant = |enum_name: &str| parsed.symbols.iter().find(|s| s.name == enum_name).unwrap().fields.iter().find(|f| f.field_type == "enum_constant").unwrap().clone();
        let sexo = constant("SexoEnum");
        assert_eq!(sexo.enum_arg_names, vec!["codigo", "descricao", "sexoBucb", "sexoBol"]);
        assert_eq!(sexo.enum_code_arg, Some(0));
        assert_eq!(constant("FranquiaEnum").enum_code_arg, Some(0));
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn enum_constants_keep_their_constructor_arguments() {
        let file = std::env::temp_dir().join(format!("grapho-enum-{}.java", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::write(&file, "enum Franquia { NORMAL(22, \"Obrigatória (22)\"), BAU        (2,\"Baú\"), SEM; Franquia() {} Franquia(int c, String d) {} }").unwrap();
        let parsed = parse_java_files_with_diagnostics("test", None, &[file.clone()]);
        let e = parsed.symbols.iter().find(|s| s.name == "Franquia").unwrap();
        let args = |n: &str| e.fields.iter().find(|f| f.name == n).unwrap().enum_args.clone();
        assert_eq!(args("NORMAL").as_deref(), Some("22, \"Obrigatória (22)\""));
        assert_eq!(args("BAU").as_deref(), Some("2,\"Baú\""));
        assert_eq!(args("SEM"), None);
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn resolves_only_proven_local_string_constants_in_endpoint_routes() {
        let file = std::env::temp_dir().join(format!("grapho-routes-{}.java", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::write(&file, r#"
            @RequestMapping(BASE)
            class OrdersController {
                static final String API = "/api";
                static final String BASE = API + "/v1";
                static final String ORDERS = "/orders";
                static final String LOOP1 = LOOP2, LOOP2 = LOOP1;
                String mutable = "/not-constant";
                @GetMapping(path = ORDERS + "/{id}") void byId() {}
                @PostMapping(path = "/a,b" + "/submit") void submit() {}
                @GetMapping(path = External.ROUTE) void external() {}
                @GetMapping(path = mutable) void mutable() {}
                @GetMapping(path = LOOP1) void looped() {}
            }
        "#).unwrap();
        let parsed = parse_java_files_with_diagnostics("test", None, &[file.clone()]);
        let class = parsed.symbols.iter().find(|s| s.name == "OrdersController").unwrap();
        let route = |name: &str| class.methods.iter().find(|m| m.name == name).unwrap().route_path.as_deref().unwrap();
        assert_eq!(route("byId"), "/api/v1/orders/{id}");
        assert_eq!(route("submit"), "/api/v1/a,b/submit");
        for name in ["external", "mutable", "looped"] { assert_eq!(route(name), "/api/v1/{caminho não resolvido}"); }
        std::fs::remove_file(file).unwrap();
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

        let outer = parsed.symbols.iter().find(|s| s.qualified_name == "br.corp.core.OuterService").unwrap();
        assert_eq!(outer.fields.len(), 2); // multi-declarator `a, b`
        assert_eq!(outer.methods.len(), 3); // 1 constructor + 2 overloaded `processar`

        // Overloads have distinct normalized IDs without collision
        assert!(outer.methods.iter().any(|m| m.id.ends_with("br.corp.core.OuterService#<init>(AuditClient)") && m.callable_kind == "constructor"));
        let p1 = outer.methods.iter().find(|m| m.id.ends_with("br.corp.core.OuterService#processar(String)")).unwrap();
        let p2 = outer.methods.iter().find(|m| m.id.ends_with("br.corp.core.OuterService#processar(String,int)")).unwrap();
        assert!(p1.local_variables.iter().any(|v| v.name == "exec" && v.declared_type == "Executor"));
        assert!(p1.calls.iter().any(|c| c.call_kind == "constructor" && c.method_name == "FastExecutor"));
        assert!(p2.calls.iter().any(|c| c.method_name == "getExecutor"));
        assert!(p2.calls.iter().any(|c| c.method_name == "rodar" && c.call_kind == "chained" && c.chained_from.as_deref() == Some("factory.getExecutor()")));

        let inner = parsed.symbols.iter().find(|s| s.qualified_name == "br.corp.core.OuterService.InnerConfig").unwrap();
        assert_eq!(inner.enclosing_symbol_id.as_deref(), Some(outer.id.as_str()));

        let rec = parsed.symbols.iter().find(|s| s.qualified_name == "br.corp.core.OuterService.CalculoRecord").unwrap();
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
