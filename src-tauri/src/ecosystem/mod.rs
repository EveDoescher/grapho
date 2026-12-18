use crate::gir::{
    AnalysisDiagnostic, ConfigBeanBinding, FileInventoryEntry, WebEndpointCallFact,
};
use crate::models::{MethodCallSite, MethodSummary, SymbolRecord};
use crate::scanner::read_source_resilient;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub struct EcosystemParseOutput {
    pub config_beans: Vec<ConfigBeanBinding>,
    pub servlet_mappings: Vec<(String, String, String, usize)>, // (class_name, url_pattern, file_path, line)
    pub jaxrs_servers: Vec<(String, String)>, // (address, bean id ou classe)
    pub web_symbols: Vec<SymbolRecord>,
    pub web_calls: Vec<WebEndpointCallFact>,
    pub inventory: Vec<FileInventoryEntry>,
    pub diagnostics: Vec<AnalysisDiagnostic>,
    pub complete_count: usize,
    pub partial_count: usize,
    pub failed_count: usize,
}

pub fn parse_corporate_ecosystem(
    project_name: &str,
    project_root: Option<&Path>,
    xml_files: &[PathBuf],
    web_files: &[PathBuf],
) -> EcosystemParseOutput {
    parse_corporate_ecosystem_with_progress(project_name, project_root, xml_files, web_files, &|| false, &|_, _| {})
        .expect("análise sem solicitação de cancelamento")
}

pub fn parse_corporate_ecosystem_with_progress(
    project_name: &str,
    project_root: Option<&Path>,
    xml_files: &[PathBuf],
    web_files: &[PathBuf],
    is_cancelled: &dyn Fn() -> bool,
    on_progress: &dyn Fn(usize, usize),
) -> Option<EcosystemParseOutput> {
    let mut out = EcosystemParseOutput {
        config_beans: Vec::new(),
        servlet_mappings: Vec::new(),
        jaxrs_servers: Vec::new(),
        web_symbols: Vec::new(),
        web_calls: Vec::new(),
        inventory: Vec::new(),
        diagnostics: Vec::new(),
        complete_count: 0,
        partial_count: 0,
        failed_count: 0,
    };

    let total = xml_files.len() + web_files.len();
    if is_cancelled() { return None; }
    on_progress(0, total);
    for (index, xml_path) in xml_files.iter().enumerate() {
        if is_cancelled() { return None; }
        if index > 0 { on_progress(index, total); }
        if is_cancelled() { return None; }
        let file_path_str = xml_path.to_string_lossy().to_string();
        let rel = project_root
            .and_then(|r| xml_path.strip_prefix(r).ok())
            .unwrap_or(xml_path)
            .to_string_lossy()
            .replace('\\', "/");

        let decoded = match read_source_resilient(xml_path) {
            Ok(d) => d,
            Err(err) => {
                out.failed_count += 1;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "warning".into(),
                    code: "UNREADABLE_CONFIG".into(),
                    file_path: file_path_str.clone(),
                    line: 1,
                    column: 1,
                    message: err.clone(),
                });
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "xml".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err),
                    lines_count: 0,
                });
                continue;
            }
        };

        let lines_count = decoded.text.lines().count();
        let doc = match roxmltree::Document::parse(&decoded.text) {
            Ok(d) => d,
            Err(err) => {
                out.partial_count += 1;
                out.diagnostics.push(AnalysisDiagnostic {
                    severity: "warning".into(),
                    code: "XML_PARSE_ERROR".into(),
                    file_path: file_path_str.clone(),
                    line: err.pos().row as usize,
                    column: err.pos().col as usize,
                    message: format!("XML malformado ou incompleto: {err}"),
                });
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "xml".into(),
                    status: "partial".into(),
                    encoding: decoded.encoding.into(),
                    reason: Some(err.to_string()),
                    lines_count,
                });
                continue;
            }
        };

        extract_spring_beans(&doc, &decoded.text, &file_path_str, &mut out.config_beans);
        extract_web_xml_servlets(&doc, &decoded.text, &file_path_str, &mut out.servlet_mappings);
        extract_jaxrs_servers(&doc, &mut out.jaxrs_servers);

        out.complete_count += 1;
        out.inventory.push(FileInventoryEntry {
            file_path: file_path_str,
            relative_path: rel,
            language: "xml".into(),
            status: "complete".into(),
            encoding: decoded.encoding.into(),
            reason: None,
            lines_count,
        });
    }

    for (index, web_path) in web_files.iter().enumerate() {
        if is_cancelled() { return None; }
        let completed = xml_files.len() + index;
        if completed > 0 { on_progress(completed, total); }
        if is_cancelled() { return None; }
        let file_path_str = web_path.to_string_lossy().to_string();
        let rel = project_root
            .and_then(|r| web_path.strip_prefix(r).ok())
            .unwrap_or(web_path)
            .to_string_lossy()
            .replace('\\', "/");

        let decoded = match read_source_resilient(web_path) {
            Ok(d) => d,
            Err(err) => {
                out.failed_count += 1;
                out.inventory.push(FileInventoryEntry {
                    file_path: file_path_str,
                    relative_path: rel,
                    language: "web".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err),
                    lines_count: 0,
                });
                continue;
            }
        };

        let lines_count = decoded.text.lines().count();
        let found_calls = extract_jquery_and_ajax_calls(&decoded.text, &file_path_str);
        if !found_calls.is_empty() {
            let page_name = web_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("page.jsp")
                .to_string();
            let sym_id = format!("web::page::{rel}");
            let method_calls: Vec<MethodCallSite> = found_calls
                .iter()
                .map(|fc| {
                    let verb = fc.http_method.clone().unwrap_or_else(|| "HTTP".into());
                    MethodCallSite {
                        qualifier: Some(fc.client_kind.clone()),
                        method_name: format!("{verb} {}", fc.target_url),
                        arg_literals: vec![fc.target_url.clone()],
                        arguments: vec![fc.target_url.clone()],
                        condition: if fc.dynamic_url {
                            Some("URL contém interpolação dinâmica".into())
                        } else {
                            None
                        },
                        line: fc.line,
                        column: fc.column,
                        call_kind: "jquery_ajax".into(),
                        chained_from: None,
                        is_noise: false,
                    }
                })
                .collect();

            out.web_symbols.push(SymbolRecord {
                id: sym_id.clone(),
                project_id: 0,
                project_name: project_name.to_string(),
                language: "xml".into(),
                module_name: Some("web".into()),
                qualified_name: sym_id.clone(),
                enclosing_symbol_id: None,
                package_name: "WEB".into(),
                name: page_name.clone(),
                kind: "WebPage".into(),
                stereotype: "REST".into(),
                modifiers: Vec::new(),
                annotations: Vec::new(),
                superclass: None,
                implements: Vec::new(),
                imports: Vec::new(),
                source_facts: Vec::new(),
                file_path: file_path_str.clone(),
                start_line: 1,
                end_line: lines_count.max(1),
                start_column: 1,
                end_column: 1,
                parse_status: "complete".into(),
                fields: Vec::new(),
                methods: vec![MethodSummary {
                    id: format!("{sym_id}#page_requests()"),
                    name: "page_requests".into(),
                    signature: "page_requests()".into(),
                    callable_kind: "method".into(),
                    return_type: "void".into(),
                    parameters: Vec::new(),
                    typed_parameters: Vec::new(),
                    local_variables: Vec::new(),
                    modifiers: Vec::new(),
                    annotations: Vec::new(),
                    start_line: 1,
                    end_line: lines_count.max(1),
                    start_column: 1,
                    end_column: 1,
                    http_method: None,
                    http_methods: Vec::new(),
                    route_path: None,
                    route_paths: Vec::new(),
                    soap_operation: None,
                    calls: method_calls,
                    throws: Vec::new(),
                    sql_tables: Vec::new(),
                    conditions: Vec::new(),
                    sql_queries: Vec::new(),
                    return_sites: None,
        control_flow: None,
                }],
            });
            out.web_calls.extend(found_calls);
        }

        out.complete_count += 1;
        out.inventory.push(FileInventoryEntry {
            file_path: file_path_str,
            relative_path: rel,
            language: "web".into(),
            status: "complete".into(),
            encoding: decoded.encoding.into(),
            reason: None,
            lines_count,
        });
    }

    if is_cancelled() { return None; }
    if total > 0 { on_progress(total, total); }
    if is_cancelled() { None } else { Some(out) }
}

fn byte_offset_to_line(text: &str, offset: usize) -> usize {
    text[..offset.min(text.len())]
        .bytes()
        .filter(|&b| b == b'\n')
        .count()
        + 1
}

fn extract_jaxrs_servers(doc: &roxmltree::Document<'_>, out: &mut Vec<(String, String)>) {
    for server in doc.descendants().filter(|n| n.has_tag_name("server") && n.attribute("address").is_some()) {
        let address = server.attribute("address").unwrap_or("").trim();
        for bean in server.descendants().filter(|n| n.has_tag_name("serviceBeans")).flat_map(|n| n.children()) {
            let target = if bean.has_tag_name("ref") { bean.attribute("bean") } else if bean.has_tag_name("bean") { bean.attribute("class") } else { None };
            if let Some(target) = target.map(str::trim).filter(|t| !t.is_empty()) {
                out.push((address.to_string(), target.to_string()));
            }
        }
    }
}

fn extract_spring_beans(
    doc: &roxmltree::Document<'_>,
    raw_text: &str,
    file_path: &str,
    out: &mut Vec<ConfigBeanBinding>,
) {
    for node in doc.descendants().filter(|n| n.has_tag_name("bean")) {
        let Some(class_name) = node
            .attribute("class")
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let bean_id = node
            .attribute("id")
            .or_else(|| node.attribute("name"))
            .map(|s| s.split([',', ' ', ';']).next().unwrap_or(s).trim())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| class_name.rsplit('.').next().unwrap_or(class_name))
            .to_string();

        // Check enclosing `<beans profile="...">` or conditional attributes
        let mut profile: Option<String> = None;
        let mut cur = node.parent();
        while let Some(p) = cur {
            if p.has_tag_name("beans") {
                if let Some(prof) = p.attribute("profile") {
                    profile = Some(format!("profile={}", prof.trim()));
                    break;
                }
            }
            cur = p.parent();
        }

        let mut properties = Vec::new();
        for child in node.children().filter(|c| c.is_element()) {
            if child.has_tag_name("property") {
                let prop_name = child.attribute("name").unwrap_or("").trim().to_string();
                let target_ref = child
                    .attribute("ref")
                    .map(str::trim)
                    .map(String::from)
                    .or_else(|| {
                        child
                            .children()
                            .find(| sub| sub.has_tag_name("ref"))
                            .and_then(|r| r.attribute("bean"))
                            .map(|s| s.trim().to_string())
                    });
                if !prop_name.is_empty() {
                    if let Some(r) = target_ref {
                        if !r.is_empty() {
                            properties.push((prop_name, r));
                        }
                    }
                }
            } else if child.has_tag_name("constructor-arg") {
                if let Some(r) = child.attribute("ref").map(str::trim).filter(|s| !s.is_empty()) {
                    let arg_name = child
                        .attribute("name")
                        .unwrap_or("<constructor-arg>")
                        .trim()
                        .to_string();
                    properties.push((arg_name, r.to_string()));
                }
            }
        }

        out.push(ConfigBeanBinding {
            id: bean_id,
            class_name: class_name.to_string(),
            file_path: file_path.to_string(),
            line: byte_offset_to_line(raw_text, node.range().start),
            properties,
            profile_or_condition: profile,
        });
    }
}

fn extract_web_xml_servlets(
    doc: &roxmltree::Document<'_>,
    raw_text: &str,
    file_path: &str,
    out: &mut Vec<(String, String, String, usize)>,
) {
    if !doc.root_element().has_tag_name("web-app") {
        return;
    }
    let mut class_by_servlet_name: HashMap<String, (String, usize)> = HashMap::new();
    for node in doc.descendants().filter(|n| n.has_tag_name("servlet")) {
        let s_name = node
            .children()
            .find(|c| c.has_tag_name("servlet-name"))
            .and_then(|c| c.text())
            .map(str::trim);
        let s_class = node
            .children()
            .find(|c| c.has_tag_name("servlet-class"))
            .and_then(|c| c.text())
            .map(str::trim);
        if let (Some(n), Some(c)) = (s_name, s_class) {
            if !n.is_empty() && !c.is_empty() {
                class_by_servlet_name.insert(
                    n.to_string(),
                    (c.to_string(), byte_offset_to_line(raw_text, node.range().start)),
                );
            }
        }
    }

    for mapping in doc.descendants().filter(|n| n.has_tag_name("servlet-mapping")) {
        let s_name = mapping
            .children()
            .find(|c| c.has_tag_name("servlet-name"))
            .and_then(|c| c.text())
            .map(str::trim);
        if let Some(name) = s_name {
            if let Some((class_name, line)) = class_by_servlet_name.get(name) {
                for pat in mapping
                    .children()
                    .filter(|c| c.has_tag_name("url-pattern"))
                    .filter_map(|c| c.text().map(str::trim))
                {
                    if !pat.is_empty() {
                        out.push((
                            class_name.clone(),
                            pat.to_string(),
                            file_path.to_string(),
                            *line,
                        ));
                    }
                }
            }
        }
    }
}

/// Targeted static extractor for jQuery (`$.ajax`, `$.post`, `$.get`, `$.getJSON`) and `fetch` calls.
pub fn extract_jquery_and_ajax_calls(source: &str, file_path: &str) -> Vec<WebEndpointCallFact> {
    let mut results = Vec::new();

    // 1. Shorthand calls: `$.post("url", ...)`, `$.get("url", ...)`, `$.getJSON("url", ...)`, `jQuery.post(...)`
    for (marker, kind, verb) in [
        ("$.post(", "jquery_post", Some("POST")),
        ("jQuery.post(", "jquery_post", Some("POST")),
        ("$.get(", "jquery_get", Some("GET")),
        ("jQuery.get(", "jquery_get", Some("GET")),
        ("$.getJSON(", "jquery_get", Some("GET")),
        ("jQuery.getJSON(", "jquery_get", Some("GET")),
        ("fetch(", "fetch", None),
    ] {
        let mut search_from = 0usize;
        while let Some(rel_idx) = source[search_from..].find(marker) {
            let abs_idx = search_from + rel_idx;
            let arg_start = abs_idx + marker.len();
            if let Some((raw_url, dynamic)) = extract_first_quoted_string(&source[arg_start..]) {
                let (url, norm_dyn) = normalize_jsp_or_template_url(&raw_url);
                let (line, col) = offset_to_line_col(source, abs_idx);
                results.push(WebEndpointCallFact {
                    file_path: file_path.to_string(),
                    line,
                    column: col,
                    client_kind: kind.into(),
                    http_method: verb.map(String::from),
                    target_url: url,
                    dynamic_url: dynamic || norm_dyn,
                });
            }
            search_from = arg_start;
        }
    }

    // 2. Object-config calls: `$.ajax({ url: "...", type/method: "POST" })`
    for marker in ["$.ajax(", "jQuery.ajax("] {
        let mut search_from = 0usize;
        while let Some(rel_idx) = source[search_from..].find(marker) {
            let abs_idx = search_from + rel_idx;
            let body_start = abs_idx + marker.len();
            let window_end = (body_start + 600).min(source.len());
            let snippet = &source[body_start..window_end];
            let block = extract_balanced_parens(snippet).unwrap_or(snippet);

            if let Some((raw_url, dynamic)) = extract_js_object_prop(block, "url") {
                let (url, norm_dyn) = normalize_jsp_or_template_url(&raw_url);
                let method = extract_js_object_prop(block, "type")
                    .or_else(|| extract_js_object_prop(block, "method"))
                    .map(|(m, _)| m.trim().to_ascii_uppercase())
                    .or_else(|| Some("GET".into()));
                let (line, col) = offset_to_line_col(source, abs_idx);
                results.push(WebEndpointCallFact {
                    file_path: file_path.to_string(),
                    line,
                    column: col,
                    client_kind: "jquery_ajax".into(),
                    http_method: method,
                    target_url: url,
                    dynamic_url: dynamic || norm_dyn,
                });
            }
            search_from = body_start;
        }
    }

    results.sort_by_key(|r| (r.line, r.column));
    results
}

fn offset_to_line_col(source: &str, offset: usize) -> (usize, usize) {
    let prefix = &source[..offset.min(source.len())];
    let line = prefix.bytes().filter(|&b| b == b'\n').count() + 1;
    let last_nl = prefix.rfind('\n').map(|p| p + 1).unwrap_or(0);
    let col = prefix[last_nl..].chars().count() + 1;
    (line, col)
}

fn extract_balanced_parens(s: &str) -> Option<&str> {
    let mut depth = 1i32;
    for (i, ch) in s.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(&s[..i]);
                }
            }
            _ => {}
        }
    }
    None
}

fn extract_first_quoted_string(s: &str) -> Option<(String, bool)> {
    let trimmed = s.trim_start();
    let quote = trimmed.chars().next()?;
    if !matches!(quote, '"' | '\'' | '`') {
        return None;
    }
    let rest = &trimmed[quote.len_utf8()..];
    let end = rest.find(quote)?;
    let raw_val = rest[..end].trim();
    if raw_val.is_empty() {
        return None;
    }
    let after_quote = rest[end + quote.len_utf8()..].trim_start();
    let has_concat = after_quote.starts_with('+');
    Some((raw_val.to_string(), has_concat))
}

fn extract_js_object_prop(block: &str, key: &str) -> Option<(String, bool)> {
    let mut from = 0usize;
    while let Some(pos) = block[from..].find(key) {
        let abs = from + pos;
        let before_ok = abs == 0
            || !block[..abs]
                .chars()
                .next_back()
                .map(|c| c.is_ascii_alphanumeric() || c == '_')
                .unwrap_or(false);
        let after = &block[abs + key.len()..];
        let trimmed = after.trim_start_matches([' ', '\t', '"', '\'']);
        if before_ok && trimmed.starts_with(':') {
            let val_part = &trimmed[1..];
            if let Some(found) = extract_first_quoted_string(val_part) {
                return Some(found);
            }
        }
        from = abs + key.len();
    }
    None
}

fn normalize_jsp_or_template_url(raw: &str) -> (String, bool) {
    let mut dynamic = false;
    let mut s = raw.to_string();
    // Strip common JSP context prefixes like `${pageContext.request.contextPath}` or `<%=request.getContextPath()%>`
    for pat in [
        "${pageContext.request.contextPath}",
        "${contextPath}",
        "${ctx}",
        "<%=request.getContextPath()%>",
        "<%= request.getContextPath() %>",
    ] {
        if s.contains(pat) {
            dynamic = true;
            s = s.replace(pat, "");
        }
    }
    if s.contains("${") || s.contains("<%=") {
        dynamic = true;
    }
    if let Some(q) = s.find('?') {
        s.truncate(q);
    }
    if !s.starts_with('/') && !s.starts_with("http") {
        s = format!("/{s}");
    }
    (s, dynamic)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_counts_failures_and_cancellation_discards_partial_results() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-eco-progress-{suffix}"));
        std::fs::create_dir_all(&root).unwrap();
        let malformed = root.join("invalid.xml");
        std::fs::write(&malformed, "<beans>").unwrap();
        let missing = root.join("missing.jsp");
        let events = std::cell::RefCell::new(Vec::new());
        let output = parse_corporate_ecosystem_with_progress("test", Some(&root), &[malformed.clone()], &[missing.clone()],
            &|| false, &|done, total| events.borrow_mut().push((done, total))).unwrap();
        assert_eq!(output.partial_count, 1);
        assert_eq!(output.failed_count, 1);
        assert_eq!(*events.borrow(), vec![(0, 2), (1, 2), (2, 2)]);

        let cancelled = std::cell::Cell::new(false);
        let events = std::cell::RefCell::new(Vec::new());
        let result = parse_corporate_ecosystem_with_progress("test", Some(&root), &[malformed], &[missing],
            &|| cancelled.get(), &|done, total| { events.borrow_mut().push((done, total)); if done == 1 { cancelled.set(true); } });
        assert!(result.is_none());
        assert_eq!(*events.borrow(), vec![(0, 2), (1, 2)]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn extracts_cxf_jaxrs_server_address_and_bean() {
        let xml = r#"<beans xmlns="http://www.springframework.org/schema/beans" xmlns:jaxrs="http://cxf.apache.org/jaxrs">
            <jaxrs:server id="x" address="/calculo/endosso/substituir-veiculo"><jaxrs:serviceBeans><ref bean="SubstituicaoVeiculoEndossoResource"/></jaxrs:serviceBeans></jaxrs:server></beans>"#;
        let doc = roxmltree::Document::parse(xml).unwrap();
        let mut out = Vec::new();
        extract_jaxrs_servers(&doc, &mut out);
        assert_eq!(out, vec![("/calculo/endosso/substituir-veiculo".to_string(), "SubstituicaoVeiculoEndossoResource".to_string())]);
    }

    #[test]
    fn extracts_spring_xml_beans_profiles_and_jquery_ajax_calls() {
        let xml = r#"<beans profile="producao">
            <bean id="endossoService" class="br.com.seguradora.endosso.core.service.EndossoServiceImpl">
                <property name="endossoDAO" ref="daoBean"/>
            </bean>
            <bean id="daoBean" class="br.com.seguradora.endosso.core.dao.EndossoDAO"/>
        </beans>"#;
        let doc = roxmltree::Document::parse(xml).unwrap();
        let mut beans = Vec::new();
        extract_spring_beans(&doc, xml, "applicationContext.xml", &mut beans);
        assert_eq!(beans.len(), 2);
        assert_eq!(beans[0].id, "endossoService");
        assert_eq!(beans[0].profile_or_condition.as_deref(), Some("profile=producao"));
        assert_eq!(beans[0].properties, vec![("endossoDAO".into(), "daoBean".into())]);

        let jsp = r#"
        <script>
          $.ajax({
            url: "${pageContext.request.contextPath}/api/v1/endossos/calcular",
            type: "POST",
            data: JSON.stringify(payload)
          });
          $.get("/api/v1/endossos/status?id=10");
        </script>
        "#;
        let calls = extract_jquery_and_ajax_calls(jsp, "calculo.jsp");
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].http_method.as_deref(), Some("POST"));
        assert_eq!(calls[0].target_url, "/api/v1/endossos/calcular");
        assert!(calls[0].dynamic_url);
        assert_eq!(calls[1].http_method.as_deref(), Some("GET"));
        assert_eq!(calls[1].target_url, "/api/v1/endossos/status");
    }
}
