use crate::gir::{AnalysisDiagnostic, FileInventoryEntry, OperationalCoverage};
use crate::models::MavenDependency;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};
use walkdir::{DirEntry, WalkDir};

pub struct ScannedProjectFiles {
    pub project_name: String,
    pub primary_language: String,
    pub language_version: Option<String>,
    pub build_system: Option<String>,
    pub technologies: Vec<String>,
    pub group_id: Option<String>,
    pub artifact_id: Option<String>,
    pub artifact_version: Option<String>,
    pub dependencies: Vec<MavenDependency>,
    pub modules: Vec<String>,
    pub java_files: Vec<PathBuf>,
    pub cobol_files: Vec<PathBuf>,
    pub copybook_files: Vec<PathBuf>,
    pub xml_config_files: Vec<PathBuf>,
    pub web_files: Vec<PathBuf>,
    pub archive_files: Vec<PathBuf>,
    pub xml_files_count: usize,
    pub wsdl_files_count: usize,
    pub inventory: Vec<FileInventoryEntry>,
    pub diagnostics: Vec<AnalysisDiagnostic>,
    pub coverage: OperationalCoverage,
}

pub struct DecodedSource {
    pub text: String,
    pub encoding: &'static str,
    pub used_fallback: bool,
}

/// Reads source files resiliently without failing on legacy Windows-1252 / ISO-8859-1 or UTF-16 BOM files.
pub fn read_source_resilient(path: &Path) -> Result<DecodedSource, String> {
    let bytes = std::fs::read(path)
        .map_err(|e| format!("Não foi possível ler o arquivo {}: {e}", path.display()))?;

    if let Some(stripped) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        if let Ok(s) = std::str::from_utf8(stripped) {
            return Ok(DecodedSource {
                text: s.to_string(),
                encoding: "utf-8-bom",
                used_fallback: false,
            });
        }
    }

    if bytes.starts_with(&[0xFF, 0xFE]) && bytes.len() % 2 == 0 {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return Ok(DecodedSource {
            text: String::from_utf16_lossy(&units),
            encoding: "utf-16le",
            used_fallback: true,
        });
    }

    if bytes.starts_with(&[0xFE, 0xFF]) && bytes.len() % 2 == 0 {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return Ok(DecodedSource {
            text: String::from_utf16_lossy(&units),
            encoding: "utf-16be",
            used_fallback: true,
        });
    }

    let bytes = match String::from_utf8(bytes) {
        Ok(text) => return Ok(DecodedSource { text, encoding: "utf-8", used_fallback: false }),
        Err(err) => err.into_bytes(),
    };

    // Windows-1252 / ISO-8859-1 lossless single-byte mapping common in corporate Java & COBOL
    let mut text = String::with_capacity(bytes.len());
    for &b in &bytes {
        text.push(decode_cp1252_byte(b));
    }
    Ok(DecodedSource {
        text,
        encoding: "windows-1252",
        used_fallback: true,
    })
}

pub(crate) fn decode_cp1252_byte(b: u8) -> char {
    match b {
        0x80 => '\u{20AC}',
        0x82 => '\u{201A}',
        0x83 => '\u{0192}',
        0x84 => '\u{201E}',
        0x85 => '\u{2026}',
        0x86 => '\u{2020}',
        0x87 => '\u{2021}',
        0x88 => '\u{02C6}',
        0x89 => '\u{2030}',
        0x8A => '\u{0160}',
        0x8B => '\u{2039}',
        0x8C => '\u{0152}',
        0x8E => '\u{017D}',
        0x91 => '\u{2018}',
        0x92 => '\u{2019}',
        0x93 => '\u{201C}',
        0x94 => '\u{201D}',
        0x95 => '\u{2022}',
        0x96 => '\u{2013}',
        0x97 => '\u{2014}',
        0x98 => '\u{02DC}',
        0x99 => '\u{2122}',
        0x9A => '\u{0161}',
        0x9B => '\u{203A}',
        0x9C => '\u{0153}',
        0x9E => '\u{017E}',
        0x9F => '\u{0178}',
        other => char::from(other),
    }
}

pub(crate) fn default_ignored_dir_reason(entry: &DirEntry) -> Option<&'static str> {
    if !entry.file_type().is_dir() {
        return None;
    }
    let name = entry.file_name().to_str()?;
    match name {
        ".git" | ".svn" => Some("diretório de controle de versão (política padrão)"),
        "target" | "build" | "out" | "bin" => Some("diretório de saída de compilação (política padrão)"),
        "node_modules" | ".gradle" => Some("cache/dependências externas de build (política padrão)"),
        ".idea" | ".vscode" => Some("metadados locais de IDE (política padrão)"),
        _ => None,
    }
}

fn is_ignored_dir(entry: &DirEntry) -> bool {
    default_ignored_dir_reason(entry).is_some()
}

pub(crate) fn is_user_excluded_dir(entry: &DirEntry, root: &Path, exclusions: &[String]) -> bool {
    if entry.depth() == 0 || !entry.file_type().is_dir() { return false; }
    fn normalize(value: &str) -> String {
        let value = value.trim().replace('\\', "/");
        let value = value.strip_prefix("./").unwrap_or(&value);
        value.trim_end_matches('/').to_string()
    }
    fn equal(a: &str, b: &str) -> bool {
        if cfg!(windows) { a.eq_ignore_ascii_case(b) } else { a == b }
    }
    let name = entry.file_name().to_string_lossy();
    let relative = normalize(&entry.path().strip_prefix(root).unwrap_or(entry.path()).to_string_lossy());
    let absolute = normalize(&entry.path().to_string_lossy());
    exclusions.iter().any(|exclusion| {
        let exclusion = normalize(exclusion);
        !exclusion.is_empty() && ((!exclusion.contains('/') && equal(&exclusion, &name)) || equal(&exclusion, &relative) || equal(&exclusion, &absolute))
    })
}

fn is_relevant_fingerprint_file(ext: &str, filename: &str) -> bool {
    matches!(
        ext,
        "java"
            | "cbl"
            | "cob"
            | "cobol"
            | "cpy"
            | "xml"
            | "xsd"
            | "wsdl"
            | "gradle"
            | "kts"
            | "properties"
            | "yml"
            | "yaml"
            | "jsp"
            | "jspx"
            | "html"
            | "htm"
            | "js"
            | "jcl"
    ) || matches!(
        filename,
        "Dockerfile" | "package.json" | "Cargo.toml" | ".project" | ".classpath" | "build.xml"
    )
}

/// A local fingerprint of relevant input bytes; never stores source content.
pub fn project_fingerprint(root: &Path, excluded_directories: &[String]) -> Result<String, String> {
    project_fingerprint_cancellable(root, excluded_directories, &|| false)
}

pub fn project_fingerprint_cancellable(root: &Path, excluded_directories: &[String], is_cancelled: &dyn Fn() -> bool) -> Result<String, String> {
    check_cancelled(is_cancelled)?;
    if !root.is_dir() {
        return Err(format!("Pasta indisponível: {}", root.display()));
    }
    let mut paths = Vec::new();
    for entry in WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || (!is_ignored_dir(e)
                    && !is_user_excluded_dir(e, root, excluded_directories))
        })
    {
        check_cancelled(is_cancelled)?;
        let entry = entry.map_err(|e| format!("Não foi possível verificar os arquivos: {e}"))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let filename = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if is_relevant_fingerprint_file(ext.as_str(), filename) {
            paths.push(path.to_path_buf());
        }
    }
    paths.sort();
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    // Bump when existing source may produce different indexed facts.
    "java-call-extraction-v4-enum-code-field".hash(&mut hasher);
    let mut excluded = excluded_directories.to_vec();
    excluded.sort();
    excluded.dedup();
    excluded.hash(&mut hasher);
    let mut buffer = [0u8; 16384];
    for path in paths {
        check_cancelled(is_cancelled)?;
        path.strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .hash(&mut hasher);
        let mut file = std::fs::File::open(&path)
            .map_err(|e| format!("Não foi possível ler {}: {e}", path.display()))?;
        loop {
            check_cancelled(is_cancelled)?;
            let n = file
                .read(&mut buffer)
                .map_err(|e| format!("Não foi possível ler {}: {e}", path.display()))?;
            if n == 0 {
                break;
            }
            hasher.write(&buffer[..n]);
        }
    }
    check_cancelled(is_cancelled)?;
    Ok(format!("v2:{:016x}", hasher.finish()))
}

fn check_cancelled(is_cancelled: &dyn Fn() -> bool) -> Result<(), String> {
    if is_cancelled() { Err("Análise cancelada antes de salvar as alterações.".into()) } else { Ok(()) }
}

fn normalize_java_version(raw: &str) -> Option<String> {
    let cleaned = raw.trim().trim_matches('"').trim_matches('\'').trim();
    if cleaned.is_empty() || cleaned.starts_with("${") {
        return None;
    }
    let normalized = match cleaned {
        "1.5" | "5" => "5",
        "1.6" | "6" => "6",
        "1.7" | "7" => "7",
        "1.8" | "8" => "8",
        "9" => "9",
        "10" => "10",
        "11" => "11",
        "12" => "12",
        "13" => "13",
        "14" => "14",
        "15" => "15",
        "16" => "16",
        "17" => "17",
        "18" => "18",
        "19" => "19",
        "20" => "20",
        "21" => "21",
        "22" => "22",
        "23" => "23",
        "24" => "24",
        "25" => "25",
        "26" => "26",
        other => {
            if let Some(rest) = other.strip_prefix("VERSION_") {
                return normalize_java_version(rest.replace('_', ".").as_str());
            }
            if other.chars().all(|c| c.is_ascii_digit()) {
                other
            } else {
                return None;
            }
        }
    };
    Some(normalized.to_string())
}

pub fn scan_project_directory(root_path: &Path) -> Result<ScannedProjectFiles, String> {
    scan_project_directory_with_exclusions(root_path, &[])
}

pub fn scan_project_directory_with_exclusions(
    root_path: &Path,
    excluded_directories: &[String],
) -> Result<ScannedProjectFiles, String> {
    scan_project_directory_cancellable(root_path, excluded_directories, &|| false)
}

pub fn scan_project_directory_cancellable(
    root_path: &Path,
    excluded_directories: &[String],
    is_cancelled: &dyn Fn() -> bool,
) -> Result<ScannedProjectFiles, String> {
    check_cancelled(is_cancelled)?;
    if !root_path.exists() || !root_path.is_dir() {
        return Err(format!(
            "Diretorio invalido ou inacessivel: {}",
            root_path.display()
        ));
    }

    let fallback_name = root_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("projeto")
        .to_string();

    let has_pom = root_path.join("pom.xml").exists();
    let has_gradle =
        root_path.join("build.gradle").exists() || root_path.join("build.gradle.kts").exists();
    let has_ant = root_path.join("build.xml").exists();
    let has_eclipse =
        root_path.join(".project").exists() || root_path.join(".classpath").exists();
    let has_package_json = root_path.join("package.json").exists();
    let has_cargo = root_path.join("Cargo.toml").exists();

    let build_system = if has_pom {
        Some("maven".to_string())
    } else if has_gradle {
        Some("gradle".to_string())
    } else if has_ant {
        Some("ant".to_string())
    } else if has_eclipse {
        Some("eclipse".to_string())
    } else if has_package_json {
        Some("npm".to_string())
    } else if has_cargo {
        Some("cargo".to_string())
    } else {
        None
    };

    let (group_id, artifact_id, artifact_version, pom_name, mut dependencies, pom_java_version, mut modules) =
        parse_pom_file(&root_path.join("pom.xml"));

    let eclipse_name = parse_eclipse_project_name(&root_path.join(".project"));
    let project_name = pom_name
        .or_else(|| artifact_id.clone())
        .or(eclipse_name)
        .unwrap_or(fallback_name);

    let mut language_version = pom_java_version
        .or_else(|| detect_gradle_java_version(root_path))
        .or_else(|| detect_eclipse_java_version(root_path));

    let mut java_files = Vec::new();
    let mut cobol_files = Vec::new();
    let mut copybook_files = Vec::new();
    let mut xml_config_files = Vec::new();
    let mut web_files = Vec::new();
    let mut archive_files = Vec::new();
    let mut xml_files_count = 0usize;
    let mut wsdl_files_count = 0usize;

    let mut inventory = Vec::new();
    let mut diagnostics = Vec::new();
    let mut coverage = OperationalCoverage::default();

    let mut lang_counts: HashMap<&'static str, usize> = HashMap::new();
    let mut tech_set: HashSet<String> = HashSet::new();

    if has_pom {
        tech_set.insert("maven".to_string());
    }
    if has_gradle {
        tech_set.insert("gradle".to_string());
    }
    if root_path.join("Dockerfile").exists()
        || root_path.join("docker-compose.yml").exists()
        || root_path.join("docker-compose.yaml").exists()
    {
        tech_set.insert("docker".to_string());
    }

    let mut it = WalkDir::new(root_path).follow_links(false).into_iter();
    while let Some(entry_res) = it.next() {
        check_cancelled(is_cancelled)?;
        let entry = match entry_res {
            Ok(e) => e,
            Err(err) => {
                coverage.failed_files += 1;
                let err_path = err
                    .path()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| root_path.to_string_lossy().to_string());
                diagnostics.push(AnalysisDiagnostic {
                    severity: "warning".into(),
                    code: "UNREADABLE_ENTRY".into(),
                    file_path: err_path.clone(),
                    line: 1,
                    column: 1,
                    message: format!("Entrada inacessível durante varredura: {err}"),
                });
                inventory.push(FileInventoryEntry {
                    file_path: err_path.clone(),
                    relative_path: err_path,
                    language: "unknown".into(),
                    status: "failed".into(),
                    encoding: "unknown".into(),
                    reason: Some(err.to_string()),
                    lines_count: 0,
                });
                continue;
            }
        };

        if entry.depth() > 0 && entry.file_type().is_dir() {
            if is_user_excluded_dir(&entry, root_path, excluded_directories) {
                coverage.excluded_files += 1;
                let rel = entry
                    .path()
                    .strip_prefix(root_path)
                    .unwrap_or(entry.path())
                    .to_string_lossy()
                    .to_string();
                inventory.push(FileInventoryEntry {
                    file_path: entry.path().to_string_lossy().to_string(),
                    relative_path: rel,
                    language: "directory".into(),
                    status: "excluded".into(),
                    encoding: "n/a".into(),
                    reason: Some("diretório excluído pelas configurações do usuário".into()),
                    lines_count: 0,
                });
                it.skip_current_dir();
                continue;
            }
            if let Some(reason) = default_ignored_dir_reason(&entry) {
                coverage.excluded_files += 1;
                let rel = entry
                    .path()
                    .strip_prefix(root_path)
                    .unwrap_or(entry.path())
                    .to_string_lossy()
                    .to_string();
                inventory.push(FileInventoryEntry {
                    file_path: entry.path().to_string_lossy().to_string(),
                    relative_path: rel,
                    language: "directory".into(),
                    status: "excluded".into(),
                    encoding: "n/a".into(),
                    reason: Some(reason.into()),
                    lines_count: 0,
                });
                it.skip_current_dir();
                continue;
            }
        }

        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();
        let rel = path
            .strip_prefix(root_path)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");

        if file_name == "Dockerfile" || file_name.starts_with("docker-compose.") {
            tech_set.insert("docker".to_string());
        }

        if file_name == "pom.xml" && path != root_path.join("pom.xml") {
            let (_, sub_art, _, _, sub_deps, sub_ver, sub_mods) = parse_pom_file(path);
            if let Some(mod_id) = sub_art {
                if !modules.contains(&mod_id) {
                    modules.push(mod_id);
                }
            }
            for m in sub_mods {
                if !modules.contains(&m) {
                    modules.push(m);
                }
            }
            if language_version.is_none() {
                language_version = sub_ver;
            }
            for d in sub_deps {
                if !dependencies
                    .iter()
                    .any(|existing| existing.group_id == d.group_id && existing.artifact_id == d.artifact_id
                        && existing.version == d.version && existing.scope == d.scope)
                {
                    dependencies.push(d);
                }
            }
        }

        if matches!(file_name, ".project" | "build.gradle" | "build.gradle.kts" | "build.xml")
            && path.parent() != Some(root_path)
        {
            if let Some(parent_name) = path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
            {
                let m = parent_name.to_string();
                if !modules.contains(&m) {
                    modules.push(m);
                }
            }
        }

        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let ext_lower = ext.to_ascii_lowercase();

        match ext_lower.as_str() {
            "java" => {
                coverage.discovered_files += 1;
                *lang_counts.entry("java").or_default() += 1;
                java_files.push(path.to_path_buf());
            }
            "cbl" | "cob" | "cobol" => {
                coverage.discovered_files += 1;
                *lang_counts.entry("cobol").or_default() += 1;
                tech_set.insert("cics".to_string());
                cobol_files.push(path.to_path_buf());
            }
            "cpy" => {
                coverage.discovered_files += 1;
                *lang_counts.entry("cobol").or_default() += 1;
                copybook_files.push(path.to_path_buf());
            }
            "xml" | "xsd" => {
                xml_files_count += 1;
                if ext_lower == "xml" && file_name != "pom.xml" {
                    coverage.discovered_files += 1;
                    xml_config_files.push(path.to_path_buf());
                }
            }
            "wsdl" => {
                coverage.discovered_files += 1;
                wsdl_files_count += 1;
                tech_set.insert("soap".to_string());
                xml_config_files.push(path.to_path_buf());
            }
            "jsp" | "jspx" | "html" | "htm" => {
                coverage.discovered_files += 1;
                web_files.push(path.to_path_buf());
            }
            "js" => {
                // Targeted jQuery/AJAX integration scan without deep general JS AST promises
                coverage.discovered_files += 1;
                web_files.push(path.to_path_buf());
            }
            "war" | "jar" | "ear" => {
                archive_files.push(path.to_path_buf());
                inventory.push(FileInventoryEntry {
                    file_path: path.to_string_lossy().to_string(),
                    relative_path: rel,
                    language: ext_lower,
                    status: "metadata_only".into(),
                    encoding: "binary".into(),
                    reason: Some("artefato empacotado inventariado localmente sem execução".into()),
                    lines_count: 0,
                });
            }
            "kt" | "kts" => *lang_counts.entry("kotlin").or_default() += 1,
            "ts" | "tsx" => *lang_counts.entry("typescript").or_default() += 1,
            "py" => *lang_counts.entry("python").or_default() += 1,
            "cs" => *lang_counts.entry("csharp").or_default() += 1,
            "rs" => *lang_counts.entry("rust").or_default() += 1,
            _ => {}
        }
    }

    // Detect technologies deterministically from dependencies
    let mut has_spring_boot = false;
    let mut has_spring_core = false;
    for dep in &dependencies {
        check_cancelled(is_cancelled)?;
        let g = dep.group_id.to_ascii_lowercase();
        let a = dep.artifact_id.to_ascii_lowercase();
        if a.contains("spring-boot") {
            has_spring_boot = true;
        } else if g.contains("springframework") || a.contains("spring-") {
            has_spring_core = true;
        }
        if a.contains("postgres") || g.contains("postgresql") {
            tech_set.insert("postgresql".to_string());
        }
        if a.contains("db2") || g.contains("com.ibm.db2") {
            tech_set.insert("db2".to_string());
        }
        if a.contains("ojdbc") || g.contains("oracle") {
            tech_set.insert("oracle".to_string());
        }
        if a.contains("hibernate") {
            tech_set.insert("hibernate".to_string());
        }
        if a.contains("jaxws") || a.contains("cxf") || a.contains("axis") || a.contains("wsdl") {
            tech_set.insert("soap".to_string());
        }
        if a.contains("jsr311")
            || a.contains("jax-rs")
            || a.contains("jersey")
            || a.contains("resteasy")
            || a.contains("spring-boot-starter-web")
            || a.contains("spring-webmvc")
        {
            tech_set.insert("rest".to_string());
        }
        if g.starts_with("javax.") || a.starts_with("javaee") {
            tech_set.insert("javaee".to_string());
        }
        if g.starts_with("jakarta.") || a.starts_with("jakartaee") {
            tech_set.insert("jakartaee".to_string());
        }
        if a.contains("cics") || a.contains("ctg") || a.contains("mainframe") {
            tech_set.insert("cics".to_string());
        }
    }

    if has_spring_boot {
        tech_set.insert("spring-boot".to_string());
    } else if has_spring_core {
        tech_set.insert("spring-classic".to_string());
    }

    // Scan Java imports/markers deterministically using resilient reader
    for jpath in &java_files {
        check_cancelled(is_cancelled)?;
        if let Ok(decoded) = read_source_resilient(jpath) {
            let content = &decoded.text;
            if content.contains("ECIRequest")
                || content.contains("JavaGateway")
                || content.contains("Commarea")
            {
                tech_set.insert("cics".to_string());
            }
            if content.contains("@WebService") || content.contains("@WebServiceClient") {
                tech_set.insert("soap".to_string());
            }
            if content.contains("@Path(")
                || content.contains("@RestController")
                || content.contains("@RequestMapping")
            {
                tech_set.insert("rest".to_string());
            }
            if content.contains("jakarta.ws.rs")
                || content.contains("jakarta.ejb")
                || content.contains("jakarta.persistence")
            {
                tech_set.insert("jakartaee".to_string());
            } else if content.contains("javax.ws.rs")
                || content.contains("javax.ejb")
                || content.contains("javax.persistence")
            {
                tech_set.insert("javaee".to_string());
            }
        }
    }

    let primary_language = if !java_files.is_empty() && !cobol_files.is_empty() {
        if cobol_files.len() > java_files.len() {
            "cobol".to_string()
        } else {
            "java".to_string()
        }
    } else {
        lang_counts
            .into_iter()
            .max_by_key(|(_, count)| *count)
            .map(|(lang, _)| lang.to_string())
            .unwrap_or_else(|| "java".to_string())
    };

    let mut technologies: Vec<String> = tech_set.into_iter().collect();
    technologies.sort();
    modules.sort();
    modules.dedup();

    Ok(ScannedProjectFiles {
        project_name,
        primary_language,
        language_version,
        build_system,
        technologies,
        group_id,
        artifact_id,
        artifact_version,
        dependencies,
        modules,
        java_files,
        cobol_files,
        copybook_files,
        xml_config_files,
        web_files,
        archive_files,
        xml_files_count,
        wsdl_files_count,
        inventory,
        diagnostics,
        coverage,
    })
}

fn parse_eclipse_project_name(project_file: &Path) -> Option<String> {
    let decoded = read_source_resilient(project_file).ok()?;
    let doc = roxmltree::Document::parse(&decoded.text).ok()?;
    doc.root_element()
        .children()
        .find(|n| n.has_tag_name("name"))
        .and_then(|n| n.text())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

fn detect_gradle_java_version(root_path: &Path) -> Option<String> {
    for fname in ["build.gradle", "build.gradle.kts"] {
        let p = root_path.join(fname);
        let Ok(decoded) = read_source_resilient(&p) else {
            continue;
        };
        for line in decoded.text.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("//") {
                continue;
            }
            if let Some(start) = trimmed.find("JavaLanguageVersion.of(") {
                let rest = &trimmed[start + "JavaLanguageVersion.of(".len()..];
                if let Some(end) = rest.find(')') {
                    if let Some(v) = normalize_java_version(&rest[..end]) {
                        return Some(v);
                    }
                }
            }
            if trimmed.contains("sourceCompatibility") {
                if let Some(eq) = trimmed.find('=') {
                    let rhs = trimmed[eq + 1..].trim();
                    if let Some(v) = normalize_java_version(rhs) {
                        return Some(v);
                    }
                }
            }
        }
    }
    None
}

fn detect_eclipse_java_version(root_path: &Path) -> Option<String> {
    let p = root_path.join(".settings").join("org.eclipse.jdt.core.prefs");
    let Ok(decoded) = read_source_resilient(&p) else {
        return None;
    };
    for line in decoded.text.lines() {
        if let Some(val) = line.strip_prefix("org.eclipse.jdt.core.compiler.source=") {
            if let Some(v) = normalize_java_version(val) {
                return Some(v);
            }
        }
    }
    None
}

fn parse_pom_file(
    pom_path: &Path,
) -> (
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Vec<MavenDependency>,
    Option<String>,
    Vec<String>,
) {
    let Ok(decoded) = read_source_resilient(pom_path) else {
        return (None, None, None, None, Vec::new(), None, Vec::new());
    };
    let Ok(doc) = roxmltree::Document::parse(&decoded.text) else {
        return (None, None, None, None, Vec::new(), None, Vec::new());
    };

    let root = doc.root_element();
    let direct_text = |tag: &str| -> Option<String> {
        root.children()
            .find(|n| n.has_tag_name(tag))
            .and_then(|n| n.text())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    };

    let group_id = direct_text("groupId").or_else(|| {
        root.children()
            .find(|n| n.has_tag_name("parent"))
            .and_then(|p| p.children().find(|c| c.has_tag_name("groupId")))
            .and_then(|n| n.text())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    });

    let artifact_id = direct_text("artifactId");
    let raw_version = direct_text("version").or_else(|| {
        root.children().find(|n| n.has_tag_name("parent"))
            .and_then(|p| p.children().find(|c| c.has_tag_name("version")))
            .and_then(|n| n.text()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
    });
    let name = direct_text("name");

    let mut modules = Vec::new();
    if let Some(mods_node) = root.children().find(|n| n.has_tag_name("modules")) {
        for m in mods_node.children().filter(|c| c.has_tag_name("module")) {
            if let Some(txt) = m.text().map(str::trim).filter(|s| !s.is_empty()) {
                modules.push(txt.to_string());
            }
        }
    }

    let mut java_ver: Option<String> = None;
    let mut properties_map: HashMap<String, String> = HashMap::new();
    if let Some(props) = root.children().find(|n| n.has_tag_name("properties")) {
        for child in props.children().filter(|c| c.is_element()) {
            if let Some(val) = child.text().map(str::trim) {
                properties_map.insert(child.tag_name().name().to_string(), val.to_string());
            }
        }
        for key in [
            "maven.compiler.release",
            "maven.compiler.source",
            "java.version",
            "jdk.version",
        ] {
            if let Some(raw) = properties_map.get(key) {
                if let Some(v) = normalize_java_version(raw) {
                    java_ver = Some(v);
                    break;
                }
            }
        }
    }

    if java_ver.is_none() {
        for plugin in doc.descendants().filter(|n| n.has_tag_name("plugin")) {
            let is_compiler = plugin
                .children()
                .find(|c| c.has_tag_name("artifactId"))
                .and_then(|c| c.text())
                .map(|t| t.trim() == "maven-compiler-plugin")
                .unwrap_or(false);
            if !is_compiler {
                continue;
            }
            if let Some(cfg) = plugin.children().find(|c| c.has_tag_name("configuration")) {
                for key in ["release", "source", "target"] {
                    if let Some(raw) = cfg
                        .children()
                        .find(|c| c.has_tag_name(key))
                        .and_then(|c| c.text())
                    {
                        let resolved = resolve_pom_property(raw, &properties_map);
                        if let Some(v) = normalize_java_version(&resolved) {
                            java_ver = Some(v);
                            break;
                        }
                    }
                }
            }
        }
    }

    let mut deps = Vec::new();
    for node in doc.descendants() {
        if node.has_tag_name("dependency") {
            let dep_group = node
                .children()
                .find(|c| c.has_tag_name("groupId"))
                .and_then(|c| c.text())
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            let dep_artifact = node
                .children()
                .find(|c| c.has_tag_name("artifactId"))
                .and_then(|c| c.text())
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            let dep_version = node
                .children()
                .find(|c| c.has_tag_name("version"))
                .and_then(|c| c.text())
                .map(|t| resolve_pom_property(t.trim(), &properties_map))
                .filter(|s| !s.is_empty());
            let dep_scope = node
                .children()
                .find(|c| c.has_tag_name("scope"))
                .and_then(|c| c.text())
                .map(|t| t.trim().to_string())
                .filter(|s| !s.is_empty());

            if !dep_artifact.is_empty() {
                deps.push(MavenDependency {
                    group_id: dep_group,
                    artifact_id: dep_artifact,
                    version: dep_version,
                    scope: dep_scope,
                });
            }
        }
    }

    let artifact_version = raw_version.map(|raw| resolve_pom_property(&raw, &properties_map));
    (group_id, artifact_id, artifact_version, name, deps, java_ver, modules)
}

fn resolve_pom_property(raw: &str, props: &HashMap<String, String>) -> String {
    let trimmed = raw.trim();
    if let Some(inner) = trimmed.strip_prefix("${").and_then(|s| s.strip_suffix('}')) {
        if let Some(found) = props.get(inner) {
            return found.clone();
        }
    }
    trimmed.to_string()
}

#[cfg(test)]
mod reform_tests {
    use super::*;

    #[test]
    fn maven_artifact_version_uses_local_properties_or_parent_declaration() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-pom-version-{suffix}"));
        std::fs::create_dir_all(&root).unwrap();
        let pom = root.join("pom.xml");
        std::fs::write(&pom, "<project><groupId>corp</groupId><artifactId>api</artifactId><version>${revision}</version><properties><revision>2.5</revision></properties></project>").unwrap();
        assert_eq!(parse_pom_file(&pom).2.as_deref(), Some("2.5"));
        std::fs::write(&pom, "<project><parent><groupId>corp</groupId><artifactId>parent</artifactId><version>3.0</version></parent><artifactId>api</artifactId></project>").unwrap();
        assert_eq!(parse_pom_file(&pom).2.as_deref(), Some("3.0"));
        std::fs::write(&pom, "<project><groupId>corp</groupId><artifactId>api</artifactId><version>${external.version}</version></project>").unwrap();
        assert_eq!(parse_pom_file(&pom).2.as_deref(), Some("${external.version}"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn multimodule_dependencies_with_same_artifact_keep_distinct_coordinates() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-maven-deps-{suffix}"));
        std::fs::create_dir_all(root.join("child")).unwrap();
        let pom = |group: &str, version: &str| format!("<project><groupId>corp</groupId><artifactId>module</artifactId><dependencies><dependency><groupId>{group}</groupId><artifactId>shared</artifactId><version>{version}</version></dependency></dependencies></project>");
        std::fs::write(root.join("pom.xml"), pom("a", "1")).unwrap();
        std::fs::write(root.join("child/pom.xml"), pom("b", "2")).unwrap();
        let scanned = scan_project_directory_with_exclusions(&root, &[]).unwrap();
        assert_eq!(scanned.dependencies.len(), 2);
        assert!(scanned.dependencies.iter().any(|dep| dep.group_id == "a" && dep.version.as_deref() == Some("1")));
        assert!(scanned.dependencies.iter().any(|dep| dep.group_id == "b" && dep.version.as_deref() == Some("2")));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn discovery_and_fingerprint_stop_without_returning_partial_results() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-cancel-scan-{suffix}"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("Large.java"), vec![b'a'; 65536]).unwrap();

        let scan_checks = std::cell::Cell::new(0);
        let scan = scan_project_directory_cancellable(&root, &[], &|| {
            scan_checks.set(scan_checks.get() + 1);
            scan_checks.get() > 2
        });
        assert!(scan.err().unwrap().contains("cancelada"));

        let fingerprint_checks = std::cell::Cell::new(0);
        let fingerprint = project_fingerprint_cancellable(&root, &[], &|| {
            fingerprint_checks.set(fingerprint_checks.get() + 1);
            fingerprint_checks.get() > 5
        });
        assert!(fingerprint.unwrap_err().contains("cancelada"));
        assert_eq!(fingerprint_checks.get(), 6);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn custom_exclusions_preserve_default_filters_and_source_files() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-scan-test-{suffix}"));
        for directory in ["src", "generated", "target"] {
            std::fs::create_dir_all(root.join(directory)).unwrap();
            std::fs::write(root.join(directory).join("Example.java"), "class Example {}").unwrap();
        }
        let result = scan_project_directory_with_exclusions(&root, &["generated".into()]).unwrap();
        assert_eq!(result.java_files.len(), 1);
        assert!(result.java_files[0].ends_with("src/Example.java") || result.java_files[0].ends_with("src\\Example.java"));
        assert!(result.coverage.excluded_files >= 2);
        assert_eq!(
            std::fs::read_to_string(root.join("generated/Example.java")).unwrap(),
            "class Example {}"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn path_exclusion_is_consistent_for_discovery_fingerprint_and_text_search() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-path-exclusion-{suffix}"));
        for module in ["a", "b"] {
            let dir = root.join(module).join("generated");
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("Example.java"), format!("class Example {{ // target-{module}\n}} ")).unwrap();
        }
        let excluded = vec!["a\\generated".into()];
        let result = scan_project_directory_with_exclusions(&root, &excluded).unwrap();
        assert_eq!(result.java_files.len(), 1);
        assert!(result.java_files[0].ends_with(root.join("b/generated/Example.java")));
        assert!(result.inventory.iter().any(|entry| entry.status == "excluded" && entry.relative_path.replace('\\', "/") == "a/generated"));
        let before = project_fingerprint(&root, &excluded).unwrap();
        std::fs::write(root.join("a/generated/Example.java"), "class Changed {} ").unwrap();
        assert_eq!(before, project_fingerprint(&root, &excluded).unwrap());
        let hits = crate::text_search::search(&[(1, "test".into(), root.clone())], "target", &excluded, 10, || false);
        assert_eq!(hits.matches.len(), 1);
        assert!(hits.matches[0].relative_path.replace('\\', "/").starts_with("b/generated/"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn fingerprint_detects_edits_additions_deletions_and_exclusions() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-fingerprint-test-{suffix}"));
        std::fs::create_dir_all(root.join("src")).unwrap();
        let file = root.join("src/Example.java");
        std::fs::write(&file, "class Example {}").unwrap();
        let initial = project_fingerprint(&root, &[]).unwrap();
        assert_eq!(initial, project_fingerprint(&root, &[]).unwrap());
        std::fs::write(&file, "class Example { int x; }").unwrap();
        let edited = project_fingerprint(&root, &[]).unwrap();
        assert_ne!(initial, edited);
        let extra = root.join("src/Other.java");
        std::fs::write(&extra, "class Other {}").unwrap();
        assert_ne!(edited, project_fingerprint(&root, &[]).unwrap());
        std::fs::remove_file(&extra).unwrap();
        assert_eq!(edited, project_fingerprint(&root, &[]).unwrap());
        assert_ne!(edited, project_fingerprint(&root, &["src".into()]).unwrap());
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "class Example { int x; }"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn decodes_latin1_windows_1252_legacy_sources_without_dropping_file() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let file = std::env::temp_dir().join(format!("grapho-latin1-{suffix}.java"));
        // Invalid UTF-8 bytes: "Operação" in ISO-8859-1 / Windows-1252 (0xE7 = ç, 0xE3 = ã)
        let latin1_bytes = b"class Legado { /* Opera\xE7\xE3o */ void calcular() {} }";
        std::fs::write(&file, latin1_bytes).unwrap();
        let decoded = read_source_resilient(&file).unwrap();
        assert!(decoded.used_fallback);
        assert_eq!(decoded.encoding, "windows-1252");
        assert!(decoded.text.contains("Operação"));
        std::fs::remove_file(&file).unwrap();
    }
}
