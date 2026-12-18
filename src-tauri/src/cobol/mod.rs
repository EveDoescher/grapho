use crate::gir::{AnalysisDiagnostic, FileInventoryEntry};
use crate::models::{MethodCallSite, MethodSummary, SourceFact, SymbolField, SymbolRecord};
use crate::parser::detect_sql_tables;
use crate::scanner::read_source_resilient;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub struct CobolParseOutput {
    pub symbols: Vec<SymbolRecord>,
    pub inventory: Vec<FileInventoryEntry>,
    pub diagnostics: Vec<AnalysisDiagnostic>,
    pub complete_count: usize,
    pub partial_count: usize,
    pub failed_count: usize,
    pub missing_copybooks: usize,
    pub encoding_fallbacks: usize,
}

#[derive(Clone)]
struct LogicalLine {
    line_no: usize,
    area_a: bool, // true when token starts in Area A (columns 8..=11 in fixed format, or label-like in free)
    text: String,
}

pub fn parse_cobol_and_copybooks(
    project_name: &str,
    project_root: Option<&Path>,
    cobol_files: &[PathBuf],
    copybook_files: &[PathBuf],
) -> CobolParseOutput {
    parse_cobol_and_copybooks_cancellable(project_name, project_root, cobol_files, copybook_files, &|| false)
        .expect("a análise sem cancelamento deve terminar")
}

pub fn parse_cobol_and_copybooks_cancellable(
    project_name: &str,
    project_root: Option<&Path>,
    cobol_files: &[PathBuf],
    copybook_files: &[PathBuf],
    is_cancelled: &dyn Fn() -> bool,
) -> Option<CobolParseOutput> {
    parse_cobol_and_copybooks_with_progress(project_name, project_root, cobol_files, copybook_files, is_cancelled, &|_, _| {})
}

pub fn parse_cobol_and_copybooks_with_progress(
    project_name: &str,
    project_root: Option<&Path>,
    cobol_files: &[PathBuf],
    copybook_files: &[PathBuf],
    is_cancelled: &dyn Fn() -> bool,
    on_progress: &dyn Fn(usize, usize),
) -> Option<CobolParseOutput> {
    let mut out = CobolParseOutput {
        symbols: Vec::new(),
        inventory: Vec::new(),
        diagnostics: Vec::new(),
        complete_count: 0,
        partial_count: 0,
        failed_count: 0,
        missing_copybooks: 0,
        encoding_fallbacks: 0,
    };

    // Index available copybooks by uppercase stem (e.g. `ENDOCPY` -> path & extracted fields)
    let mut copybook_fields_by_name: HashMap<String, Vec<Vec<SymbolField>>> = HashMap::new();

    let total = copybook_files.len() + cobol_files.len();
    if is_cancelled() { return None; }
    on_progress(0, total);
    for (index, cpy_path) in copybook_files.iter().enumerate() {
        if is_cancelled() { return None; }
        if index > 0 { on_progress(index, total); }
        if is_cancelled() { return None; }
        let stem = cpy_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("COPYBOOK")
            .to_ascii_uppercase();
        let file_path_str = cpy_path.to_string_lossy().to_string();
        let rel = project_root
            .and_then(|r| cpy_path.strip_prefix(r).ok())
            .unwrap_or(cpy_path)
            .to_string_lossy()
            .replace('\\', "/");

        match read_source_resilient(cpy_path) {
            Ok(decoded) => {
                if decoded.used_fallback {
                    out.encoding_fallbacks += 1;
                }
                let lines_count = decoded.text.lines().count();
                let logical = normalize_cobol_lines(&decoded.text);
                let fields = extract_cobol_data_items(&logical);
                let end_line = lines_count.max(1);

                copybook_fields_by_name.entry(stem.clone()).or_default().push(fields.clone());

                let qualified_name = format!("cobol::copybook::{stem}");
                let id = format!("file::{rel}::{qualified_name}");
                out.symbols.push(SymbolRecord {
                    id: id.clone(),
                    project_id: 0,
                    project_name: project_name.to_string(),
                    language: "cobol".into(),
                    module_name: Some("copybooks".into()),
                    qualified_name,
                    enclosing_symbol_id: None,
                    package_name: "COPYBOOK".into(),
                    name: stem,
                    kind: "Copybook".into(),
                    stereotype: "PAYLOAD".into(),
                    modifiers: vec!["copybook".into()],
                    annotations: Vec::new(),
                    superclass: None,
                    implements: Vec::new(),
                    imports: Vec::new(),
                    source_facts: Vec::new(),
                    file_path: file_path_str.clone(),
                    start_line: 1,
                    end_line,
                    start_column: 1,
                    end_column: 1,
                    parse_status: "complete".into(),
                    fields,
                    methods: Vec::new(),
                });
                out.complete_count += 1;
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "cobol".into(),
                    status: "complete".into(),
                    encoding: decoded.encoding.into(),
                    reason: None,
                    lines_count,
                });
            }
            Err(err) => {
                out.failed_count += 1;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "error".into(),
                    code: "UNREADABLE_FILE".into(),
                    file_path: file_path_str.clone(),
                    line: 1,
                    column: 1,
                    message: err.clone(),
                });
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "cobol".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err),
                    lines_count: 0,
                });
            }
        }
    }

    for (index, cbl_path) in cobol_files.iter().enumerate() {
        if is_cancelled() { return None; }
        let completed = copybook_files.len() + index;
        if completed > 0 { on_progress(completed, total); }
        if is_cancelled() { return None; }
        let file_path_str = cbl_path.to_string_lossy().to_string();
        let rel = project_root
            .and_then(|r| cbl_path.strip_prefix(r).ok())
            .unwrap_or(cbl_path)
            .to_string_lossy()
            .replace('\\', "/");

        let decoded = match read_source_resilient(cbl_path) {
            Ok(d) => d,
            Err(err) => {
                out.failed_count += 1;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "error".into(),
                    code: "UNREADABLE_FILE".into(),
                    file_path: file_path_str.clone(),
                    line: 1,
                    column: 1,
                    message: err.clone(),
                });
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "cobol".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err),
                    lines_count: 0,
                });
                continue;
            }
        };

        if decoded.used_fallback {
            out.encoding_fallbacks += 1;
        }
        let lines_count = decoded.text.lines().count();
        let fallback_prog = cbl_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("PROGRAM")
            .to_ascii_uppercase();

        let logical = normalize_cobol_lines(&decoded.text);
        let program_id = extract_program_id(&logical).unwrap_or(fallback_prog);
        let qualified_name = format!("cobol::program::{program_id}");
        let sym_id = format!("file::{rel}::{qualified_name}");

        let copy_refs = extract_copy_directives(&logical);
        let mut imports = Vec::new();
        let mut has_missing_copy = false;
        let mut has_ambiguous_copy = false;
        for (copy_name, line_no) in &copy_refs {
            let target_id = format!("cobol::copybook::{copy_name}");
            imports.push(target_id);
            if !copybook_fields_by_name.contains_key(copy_name) {
                has_missing_copy = true;
                out.missing_copybooks += 1;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "warning".into(),
                    code: "MISSING_COPYBOOK".into(),
                    file_path: file_path_str.clone(),
                    line: *line_no,
                    column: 1,
                    message: format!(
                        "Copybook '{copy_name}' referenciado via COPY na linha {line_no} não foi encontrado nos diretórios analisados."
                    ),
                });
            } else if copybook_fields_by_name[copy_name].len() > 1 {
                has_ambiguous_copy = true;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "warning".into(),
                    code: "AMBIGUOUS_COPYBOOK".into(),
                    file_path: file_path_str.clone(),
                    line: *line_no,
                    column: 1,
                    message: format!("COPY '{copy_name}' corresponde a mais de um copybook; a ordem de bibliotecas não é conhecida."),
                });
            }
        }

        let mut fields = extract_cobol_data_items(&logical);
        // Include resolved copybook fields when not already duplicated so contracts are inspectable
        for (copy_name, _) in &copy_refs {
            if let Some([cpy_fields]) = copybook_fields_by_name.get(copy_name).map(Vec::as_slice) {
                for cf in cpy_fields {
                    if !fields.iter().any(|existing| existing.name == cf.name) {
                        fields.push(cf.clone());
                    }
                }
            }
        }

        let (methods, uses_cics, uses_sql) =
            extract_procedure_callables(&logical, &sym_id, lines_count.max(1));

        let stereotype = if uses_cics || decoded.text.to_ascii_uppercase().contains("DFHCOMMAREA") {
            "CICS"
        } else if uses_sql {
            "DB"
        } else {
            "SERVICE"
        };

        let status = if has_missing_copy || has_ambiguous_copy { "partial" } else { "complete" };
        if has_missing_copy || has_ambiguous_copy {
            out.partial_count += 1;
        } else {
            out.complete_count += 1;
        }

        out.symbols.push(SymbolRecord {
            id: sym_id.clone(),
            project_id: 0,
            project_name: project_name.to_string(),
            language: "cobol".into(),
            module_name: Some("cobol".into()),
            qualified_name,
            enclosing_symbol_id: None,
            package_name: "COBOL".into(),
            name: program_id,
            kind: "Program".into(),
            stereotype: stereotype.into(),
            modifiers: Vec::new(),
            annotations: Vec::new(),
            superclass: None,
            implements: Vec::new(),
            imports,
            source_facts: copy_refs.iter().map(|(name, line)| SourceFact {
                text: name.clone(), line: *line, kind: "cobol_copy".into(),
            }).collect(),
            file_path: file_path_str.clone(),
            start_line: 1,
            end_line: lines_count.max(1),
            start_column: 1,
            end_column: 1,
            parse_status: status.into(),
            fields,
            methods,
        });

        out.inventory.push(FileInventoryEntry {
            file_path: file_path_str,
            relative_path: rel,
            language: "cobol".into(),
            status: status.into(),
            encoding: decoded.encoding.into(),
            reason: if has_missing_copy || has_ambiguous_copy {
                Some("um ou mais copybooks ausentes ou ambíguos".into())
            } else {
                None
            },
            lines_count,
        });
    }

    if is_cancelled() { return None; }
    if total > 0 { on_progress(total, total); }
    if is_cancelled() { None } else { Some(out) }
}

/// Normalizes both fixed-format (cols 1-6 seq, col 7 indicator, cols 8-72 code) and free-format COBOL.
fn normalize_cobol_lines(source: &str) -> Vec<LogicalLine> {
    let raw_lines: Vec<&str> = source.lines().collect();
    let is_explicit_free = raw_lines
        .iter()
        .take(10)
        .any(|l| l.to_ascii_uppercase().contains("SOURCE FORMAT") && l.to_ascii_uppercase().contains("FREE"));

    // Heuristic: fixed format if non-empty lines consistently start after 6 sequence chars or have `*` at index 6
    let fixed_votes = raw_lines
        .iter()
        .filter(|l| l.chars().count() >= 7)
        .take(40)
        .filter(|l| {
            let chars: Vec<char> = l.chars().collect();
            let prefix_seq = chars[..6]
                .iter()
                .all(|c| c.is_ascii_digit() || *c == ' ');
            let ind = chars[6];
            prefix_seq && matches!(ind, ' ' | '*' | '/' | '-' | 'D' | 'd')
        })
        .count();
    let non_empty_sample = raw_lines
        .iter()
        .filter(|l| !l.trim().is_empty())
        .take(40)
        .count();
    let is_fixed = !is_explicit_free && non_empty_sample > 0 && fixed_votes * 2 >= non_empty_sample;

    let mut out = Vec::new();
    for (idx, raw) in raw_lines.iter().enumerate() {
        let line_no = idx + 1;
        if is_fixed {
            let chars: Vec<char> = raw.chars().collect();
            if chars.len() < 7 {
                continue;
            }
            let indicator = chars[6];
            if matches!(indicator, '*' | '/') {
                continue;
            }
            let end = chars.len().min(72);
            let content_slice: String = chars[7..end].iter().collect();
            let stripped = strip_inline_cobol_comment(&content_slice);
            if stripped.trim().is_empty() {
                continue;
            }
            // Area A is columns 8..=11 (indices 0..4 of content_slice)
            let leading_spaces = stripped.chars().take_while(|c| *c == ' ').count();
            out.push(LogicalLine {
                line_no,
                area_a: leading_spaces < 4,
                text: stripped.trim().to_string(),
            });
        } else {
            let trimmed_start = raw.trim_start();
            if trimmed_start.starts_with('*') || trimmed_start.starts_with('/') {
                continue;
            }
            let stripped = strip_inline_cobol_comment(raw);
            if stripped.trim().is_empty() {
                continue;
            }
            let leading_spaces = stripped.chars().take_while(|c| *c == ' ').count();
            out.push(LogicalLine {
                line_no,
                area_a: leading_spaces <= 4,
                text: stripped.trim().to_string(),
            });
        }
    }
    out
}

fn strip_inline_cobol_comment(s: &str) -> &str {
    if let Some(pos) = s.find("*>") {
        &s[..pos]
    } else {
        s
    }
}

fn extract_program_id(lines: &[LogicalLine]) -> Option<String> {
    for (i, ln) in lines.iter().enumerate() {
        let upper = ln.text.to_ascii_uppercase();
        if let Some(pos) = upper.find("PROGRAM-ID") {
            let after = ln.text[pos + "PROGRAM-ID".len()..]
                .trim_start_matches('.')
                .trim();
            let candidate = if !after.is_empty() {
                after
            } else if let Some(next) = lines.get(i + 1) {
                next.text.as_str()
            } else {
                ""
            };
            let prog = candidate
                .split(|c: char| c.is_whitespace() || c == '.')
                .find(|t| !t.is_empty())
                .map(|t| t.trim_matches('\'').trim_matches('"').to_ascii_uppercase());
            if let Some(p) = prog {
                if !p.is_empty() {
                    return Some(p);
                }
            }
        }
    }
    None
}

fn extract_copy_directives(lines: &[LogicalLine]) -> Vec<(String, usize)> {
    let mut copies = Vec::new();
    for ln in lines {
        let tokens: Vec<&str> = ln.text.split_whitespace().collect();
        for (i, tok) in tokens.iter().enumerate() {
            if tok.eq_ignore_ascii_case("COPY") {
                if let Some(target) = tokens.get(i + 1) {
                    let clean = target
                        .trim_end_matches('.')
                        .trim_matches('\'')
                        .trim_matches('"')
                        .to_ascii_uppercase();
                    if !clean.is_empty() {
                        copies.push((clean, ln.line_no));
                    }
                }
            }
        }
    }
    copies
}

fn extract_cobol_data_items(lines: &[LogicalLine]) -> Vec<SymbolField> {
    let mut fields = Vec::new();
    let mut in_procedure = false;

    for ln in lines {
        let upper = ln.text.to_ascii_uppercase();
        if upper.contains("PROCEDURE DIVISION") {
            in_procedure = true;
        }
        if in_procedure {
            break;
        }

        let tokens: Vec<&str> = ln.text.split_whitespace().collect();
        if tokens.len() < 2 {
            continue;
        }
        let Ok(level) = tokens[0].parse::<u8>() else {
            continue;
        };
        if !matches!(level, 1..=49 | 66 | 77 | 88) {
            continue;
        }
        let raw_name = tokens[1].trim_end_matches('.');
        if raw_name.eq_ignore_ascii_case("FILLER") || raw_name.is_empty() {
            continue;
        }

        let mut pic_clause: Option<String> = None;
        for (idx, t) in tokens.iter().enumerate() {
            if t.eq_ignore_ascii_case("PIC") || t.eq_ignore_ascii_case("PICTURE") {
                let mut parts = Vec::new();
                let mut cursor = idx + 1;
                if tokens
                    .get(cursor)
                    .map(|w| w.eq_ignore_ascii_case("IS"))
                    .unwrap_or(false)
                {
                    cursor += 1;
                }
                while let Some(&p) = tokens.get(cursor) {
                    let clean_p = p.trim_end_matches('.');
                    if matches!(
                        clean_p.to_ascii_uppercase().as_str(),
                        "VALUE" | "VALUES" | "OCCURS" | "REDEFINES"
                    ) {
                        break;
                    }
                    parts.push(clean_p);
                    if p.ends_with('.') {
                        break;
                    }
                    cursor += 1;
                }
                if !parts.is_empty() {
                    pic_clause = Some(parts.join(" "));
                }
                break;
            }
        }

        let (field_type, max_length) = match &pic_clause {
            Some(pic) => (format!("PIC {pic}"), parse_pic_length(pic)),
            None if level == 88 => ("CONDITION-88".to_string(), None),
            None => ("GROUP".to_string(), None),
        };

        fields.push(SymbolField {
            name: raw_name.to_string(),
            field_type,
            required: level != 88,
            max_length,
            annotations: Vec::new(),
            level: Some(level),
            picture: pic_clause,
            line: ln.line_no,
            enum_args: None,
            enum_arg_names: Vec::new(),
            enum_code_arg: None,
        });
    }

    fields
}

fn parse_pic_length(pic: &str) -> Option<usize> {
    if let Some(open) = pic.find('(') {
        if let Some(close) = pic[open + 1..].find(')') {
            if let Ok(n) = pic[open + 1..open + 1 + close].trim().parse::<usize>() {
                return Some(n);
            }
        }
    }
    None
}

fn is_cobol_reserved_verb(token_upper: &str) -> bool {
    matches!(
        token_upper,
        "MOVE"
            | "PERFORM"
            | "CALL"
            | "IF"
            | "ELSE"
            | "END-IF"
            | "EVALUATE"
            | "WHEN"
            | "END-EVALUATE"
            | "EXEC"
            | "END-EXEC"
            | "DISPLAY"
            | "ACCEPT"
            | "COMPUTE"
            | "ADD"
            | "SUBTRACT"
            | "MULTIPLY"
            | "DIVIDE"
            | "INITIALIZE"
            | "STRING"
            | "UNSTRING"
            | "INSPECT"
            | "OPEN"
            | "READ"
            | "WRITE"
            | "REWRITE"
            | "DELETE"
            | "CLOSE"
            | "GOBACK"
            | "STOP"
            | "EXIT"
            | "CONTINUE"
            | "GO"
            | "SET"
            | "SEARCH"
            | "SORT"
            | "RETURN"
            | "COPY"
    )
}

fn extract_procedure_callables(
    lines: &[LogicalLine],
    owner_id: &str,
    file_end_line: usize,
) -> (Vec<MethodSummary>, bool, bool) {
    let mut proc_start_idx = None;
    for (idx, ln) in lines.iter().enumerate() {
        if ln.text.to_ascii_uppercase().contains("PROCEDURE DIVISION") {
            proc_start_idx = Some(idx);
            break;
        }
    }
    let Some(start_idx) = proc_start_idx else {
        return (Vec::new(), false, false);
    };

    // Identify sections (`FOO-SEC SECTION.`) and paragraphs (`0000-MAIN.`) in Procedure Division
    struct BlockHeader {
        name: String,
        kind: &'static str,
        line_idx: usize,
        line_no: usize,
    }

    let mut headers: Vec<BlockHeader> = Vec::new();
    for idx in (start_idx + 1)..lines.len() {
        let ln = &lines[idx];
        let trimmed = ln.text.trim();
        let tokens: Vec<&str> = trimmed.split_whitespace().collect();
        if tokens.is_empty() {
            continue;
        }

        if tokens.len() == 2
            && tokens[1].trim_end_matches('.').eq_ignore_ascii_case("SECTION")
            && !is_cobol_reserved_verb(&tokens[0].to_ascii_uppercase())
        {
            headers.push(BlockHeader {
                name: tokens[0].trim_end_matches('.').to_ascii_uppercase(),
                kind: "section",
                line_idx: idx,
                line_no: ln.line_no,
            });
            continue;
        }

        if ln.area_a && tokens.len() == 1 && tokens[0].ends_with('.') {
            let label = tokens[0].trim_end_matches('.');
            let upper = label.to_ascii_uppercase();
            if !label.is_empty()
                && !is_cobol_reserved_verb(&upper)
                && label
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                headers.push(BlockHeader {
                    name: upper,
                    kind: "paragraph",
                    line_idx: idx,
                    line_no: ln.line_no,
                });
            }
        }
    }

    // If statements appear before the first explicit paragraph/section, wrap them in `PROCEDURE-ENTRY`
    if headers.is_empty() || headers[0].line_idx > start_idx + 1 {
        headers.insert(
            0,
            BlockHeader {
                name: "PROCEDURE-ENTRY".into(),
                kind: "program_entry",
                line_idx: start_idx,
                line_no: lines[start_idx].line_no,
            },
        );
    }

    let mut methods = Vec::new();
    let mut uses_cics = false;
    let mut uses_sql = false;

    for (h_idx, hdr) in headers.iter().enumerate() {
        let body_start = hdr.line_idx + 1;
        let body_end = headers
            .get(h_idx + 1)
            .map(|nh| nh.line_idx)
            .unwrap_or(lines.len());
        let end_line = headers
            .get(h_idx + 1)
            .map(|nh| nh.line_no.saturating_sub(1).max(hdr.line_no))
            .unwrap_or(file_end_line);

        let mut calls = Vec::new();
        let mut conditions = Vec::new();
        let mut sql_tables = Vec::new();
        let mut sql_queries = Vec::new();
        let mut active_cond: Option<String> = None;

        let mut i = body_start;
        while i < body_end {
            let ln = &lines[i];
            let upper = ln.text.to_ascii_uppercase();
            let tokens: Vec<&str> = ln.text.split_whitespace().collect();

            // Multi-line EXEC SQL / EXEC CICS blocks
            if upper.starts_with("EXEC ") || upper.contains(" EXEC ") {
                let mut block_text = ln.text.clone();
                let block_line = ln.line_no;
                while !block_text.to_ascii_uppercase().contains("END-EXEC") && i + 1 < body_end {
                    i += 1;
                    block_text.push(' ');
                    block_text.push_str(&lines[i].text);
                }
                let block_upper = block_text.to_ascii_uppercase();
                if block_upper.contains("EXEC SQL") {
                    uses_sql = true;
                    let inner = extract_between_ci(&block_text, "EXEC SQL", "END-EXEC")
                        .unwrap_or(&block_text)
                        .trim()
                        .to_string();
                    for t in detect_sql_tables(&inner) {
                        if !sql_tables.contains(&t) {
                            sql_tables.push(t);
                        }
                    }
                    if !inner.is_empty() {
                        sql_queries.push(SourceFact {
                            text: inner,
                            line: block_line,
                            kind: "exec_sql".into(),
                        });
                    }
                } else if block_upper.contains("EXEC CICS") {
                    uses_cics = true;
                    if let Some((prog, is_literal, commarea)) = parse_exec_cics_target(&block_text)
                    {
                        let mut lits = Vec::new();
                        let mut args = Vec::new();
                        if is_literal {
                            lits.push(prog.clone());
                        }
                        if let Some(ca) = commarea {
                            args.push(ca);
                        }
                        calls.push(MethodCallSite {
                            qualifier: Some(if is_literal {
                                "CICS".into()
                            } else {
                                "CICS_DYNAMIC".into()
                            }),
                            method_name: prog,
                            arg_literals: lits,
                            arguments: args,
                            condition: active_cond.clone(),
                            line: block_line,
                            column: 1,
                            call_kind: "cics_link".into(),
                            chained_from: None,
                            is_noise: false,
                        });
                    }
                }
                i += 1;
                continue;
            }

            if tokens.first().map(|t| t.eq_ignore_ascii_case("IF")).unwrap_or(false) {
                let cond_txt = ln.text[2..]
                    .trim()
                    .trim_end_matches("THEN")
                    .trim()
                    .to_string();
                conditions.push(SourceFact {
                    text: cond_txt.clone(),
                    line: ln.line_no,
                    kind: "if_statement".into(),
                });
                active_cond = Some(cond_txt);
            } else if tokens
                .first()
                .map(|t| t.eq_ignore_ascii_case("ELSE"))
                .unwrap_or(false)
            {
                if let Some(prev) = &active_cond {
                    active_cond = Some(format!("NOT ({prev})"));
                }
            } else if upper.contains("END-IF") || ln.text.ends_with('.') {
                // Period in COBOL terminates all active IF scopes
                if upper.contains("END-IF") {
                    active_cond = None;
                }
            }

            // Detect PERFORM <paragraph/section>
            for (t_idx, tok) in tokens.iter().enumerate() {
                if tok.eq_ignore_ascii_case("PERFORM") {
                    if let Some(next_tok) = tokens.get(t_idx + 1) {
                        let clean = next_tok.trim_end_matches('.').to_ascii_uppercase();
                        // Ignore inline `PERFORM UNTIL ...` / `PERFORM VARYING ...`
                        if !matches!(
                            clean.as_str(),
                            "UNTIL" | "VARYING" | "WITH" | "TIMES" | ""
                        ) && !is_cobol_reserved_verb(&clean)
                        {
                            calls.push(MethodCallSite {
                                qualifier: None,
                                method_name: clean,
                                arg_literals: Vec::new(),
                                arguments: Vec::new(),
                                condition: active_cond.clone(),
                                line: ln.line_no,
                                column: 1,
                                call_kind: "cobol_perform".into(),
                                chained_from: None,
                                is_noise: false,
                            });
                        }
                    }
                } else if tok.eq_ignore_ascii_case("CALL") {
                    if let Some(target_tok) = tokens.get(t_idx + 1) {
                        let raw_target = target_tok.trim_end_matches('.');
                        let is_literal = (raw_target.starts_with('\'') && raw_target.ends_with('\''))
                            || (raw_target.starts_with('"') && raw_target.ends_with('"'));
                        let clean_target = raw_target
                            .trim_matches('\'')
                            .trim_matches('"')
                            .to_ascii_uppercase();

                        // Collect USING arguments if present
                        let mut args = Vec::new();
                        if let Some(u_pos) = tokens[t_idx + 1..]
                            .iter()
                            .position(|w| w.eq_ignore_ascii_case("USING"))
                        {
                            for arg_tok in &tokens[t_idx + 2 + u_pos..] {
                                let ca = arg_tok.trim_end_matches('.').trim_end_matches(',');
                                if matches!(
                                    ca.to_ascii_uppercase().as_str(),
                                    "BY" | "REFERENCE" | "CONTENT" | "VALUE" | "END-CALL"
                                ) {
                                    continue;
                                }
                                if !ca.is_empty() {
                                    args.push(ca.to_string());
                                }
                            }
                        }

                        if !clean_target.is_empty() {
                            calls.push(MethodCallSite {
                                qualifier: Some(if is_literal {
                                    "COBOL_PROGRAM".into()
                                } else {
                                    "COBOL_DYNAMIC".into()
                                }),
                                method_name: clean_target.clone(),
                                arg_literals: if is_literal {
                                    vec![clean_target]
                                } else {
                                    Vec::new()
                                },
                                arguments: args,
                                condition: active_cond.clone(),
                                line: ln.line_no,
                                column: 1,
                                call_kind: if is_literal {
                                    "cobol_call".into()
                                } else {
                                    "cobol_call_dynamic".into()
                                },
                                chained_from: None,
                                is_noise: false,
                            });
                        }
                    }
                }
            }

            if ln.text.ends_with('.') {
                active_cond = None;
            }
            i += 1;
        }

        let signature = format!("{}()", hdr.name);
        methods.push(MethodSummary {
            id: format!("{owner_id}#{signature}"),
            name: hdr.name.clone(),
            signature,
            callable_kind: hdr.kind.into(),
            return_type: "VOID".into(),
            parameters: Vec::new(),
            typed_parameters: Vec::new(),
            local_variables: Vec::new(),
            modifiers: Vec::new(),
            annotations: Vec::new(),
            start_line: hdr.line_no,
            end_line,
            start_column: 1,
            end_column: 1,
            http_method: None,
            http_methods: Vec::new(),
            route_path: None,
            route_paths: Vec::new(),
            soap_operation: None,
            calls,
            throws: Vec::new(),
            sql_tables,
            conditions,
            sql_queries,
            return_sites: None,
                control_flow: None,
        });
    }

    (methods, uses_cics, uses_sql)
}

fn extract_between_ci<'a>(text: &'a str, start_kw: &str, end_kw: &str) -> Option<&'a str> {
    let upper = text.to_ascii_uppercase();
    let s = upper.find(&start_kw.to_ascii_uppercase())? + start_kw.len();
    let e = upper[s..].find(&end_kw.to_ascii_uppercase())? + s;
    Some(&text[s..e])
}

fn parse_exec_cics_target(block: &str) -> Option<(String, bool, Option<String>)> {
    let upper = block.to_ascii_uppercase();
    let prog_kw = if let Some(p) = upper.find("PROGRAM(") {
        p + "PROGRAM(".len()
    } else if let Some(p) = upper.find("TRANSID(") {
        p + "TRANSID(".len()
    } else {
        return None;
    };
    let end_p = block[prog_kw..].find(')')? + prog_kw;
    let raw_prog = block[prog_kw..end_p].trim();
    let is_literal = (raw_prog.starts_with('\'') && raw_prog.ends_with('\''))
        || (raw_prog.starts_with('"') && raw_prog.ends_with('"'));
    let clean_prog = raw_prog
        .trim_matches('\'')
        .trim_matches('"')
        .to_ascii_uppercase();

    let commarea = upper.find("COMMAREA(").and_then(|c_pos| {
        let start = c_pos + "COMMAREA(".len();
        let close = block[start..].find(')')? + start;
        Some(block[start..close].trim().to_string())
    });

    if clean_prog.is_empty() {
        None
    } else {
        Some((clean_prog, is_literal, commarea))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelled_cobol_parse_discards_partial_results() {
        let cancelled = std::cell::Cell::new(false);
        let updates = std::cell::RefCell::new(Vec::new());
        let files = [PathBuf::from("missing-one.cpy"), PathBuf::from("missing-two.cpy")];
        let result = parse_cobol_and_copybooks_with_progress("test", None, &[], &files,
            &|| cancelled.get(), &|done, total| { updates.borrow_mut().push((done, total)); if done == 1 { cancelled.set(true); } });
        assert!(result.is_none());
        assert_eq!(*updates.borrow(), vec![(0, 2), (1, 2)]);
        let complete_updates = std::cell::RefCell::new(Vec::new());
        let output = parse_cobol_and_copybooks_with_progress("test", None, &[files[1].clone()], &[files[0].clone()],
            &|| false, &|done, total| complete_updates.borrow_mut().push((done, total))).unwrap();
        assert_eq!(output.failed_count, 2);
        assert_eq!(*complete_updates.borrow(), vec![(0, 2), (1, 2), (2, 2)]);
    }

    #[test]
    fn parses_fixed_format_cobol_copybooks_perform_call_cics_and_sql() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("grapho-cobol-{suffix}"));
        std::fs::create_dir_all(&dir).unwrap();

        let cpy = dir.join("ENDOCPY.cpy");
        std::fs::write(
            &cpy,
            "000100 01  WK-ENDOSSO-REG.\n000200     05 WK-APOLICE      PIC X(12).\n000300     05 WK-VALOR        PIC S9(9)V99.\n",
        )
        .unwrap();

        let cbl = dir.join("ENDOCALC.cbl");
        std::fs::write(
            &cbl,
            concat!(
                "000100 IDENTIFICATION DIVISION.\n",
                "000200 PROGRAM-ID. ENDOCALC.\n",
                "000300 DATA DIVISION.\n",
                "000400 WORKING-STORAGE SECTION.\n",
                "000500     COPY ENDOCPY.\n",
                "000600     COPY MISSINGCPY.\n",
                "000700 01  WS-DYN-MOD         PIC X(08).\n",
                "000800 PROCEDURE DIVISION.\n",
                "000900 0000-PRINCIPAL.\n",
                "001000     IF WK-VALOR > 0\n",
                "001100        PERFORM 1000-GRAVAR\n",
                "001200     END-IF.\n",
                "001300     CALL 'SUBTAXA' USING WK-ENDOSSO-REG.\n",
                "001400     CALL WS-DYN-MOD USING WK-APOLICE.\n",
                "001500     GOBACK.\n",
                "001600 1000-GRAVAR.\n",
                "001700     EXEC SQL\n",
                "001800        SELECT NUM_APOLICE FROM SEG.TB_APOLICE_VIGENTE\n",
                "001900     END-EXEC.\n",
                "002000     EXEC CICS LINK PROGRAM('AUDITCIC') COMMAREA(WK-ENDOSSO-REG) END-EXEC.\n",
            ),
        )
        .unwrap();

        let out = parse_cobol_and_copybooks("mainframe", Some(&dir), &[cbl], &[cpy]);
        std::fs::remove_dir_all(&dir).unwrap();

        assert_eq!(out.missing_copybooks, 1);
        assert!(out.diagnostics.iter().any(|d| d.code == "MISSING_COPYBOOK"));

        let prog = out.symbols.iter().find(|s| s.name == "ENDOCALC").unwrap();
        assert_eq!(prog.kind, "Program");
        assert_eq!(prog.stereotype, "CICS");
        assert!(prog.fields.iter().any(|f| f.name == "WK-APOLICE" && f.max_length == Some(12)));

        let main_para = prog.methods.iter().find(|m| m.name == "0000-PRINCIPAL").unwrap();
        assert!(main_para.calls.iter().any(|c| c.call_kind == "cobol_perform" && c.method_name == "1000-GRAVAR"));
        assert!(main_para.calls.iter().any(|c| c.call_kind == "cobol_call" && c.method_name == "SUBTAXA"));
        assert!(main_para.calls.iter().any(|c| c.call_kind == "cobol_call_dynamic" && c.method_name == "WS-DYN-MOD"));

        let gravar = prog.methods.iter().find(|m| m.name == "1000-GRAVAR").unwrap();
        assert!(gravar.sql_tables.contains(&"SEG.TB_APOLICE_VIGENTE".to_string()));
        assert!(gravar.calls.iter().any(|c| c.call_kind == "cics_link" && c.method_name == "AUDITCIC"));
    }
}
