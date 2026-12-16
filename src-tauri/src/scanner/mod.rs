use crate::models::MavenDependency;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::hash::{Hash, Hasher};
use std::io::Read;
use walkdir::{DirEntry, WalkDir};

pub struct ScannedProjectFiles {
    pub project_name: String,
    pub primary_language: String,
    pub language_version: Option<String>,
    pub build_system: Option<String>,
    pub technologies: Vec<String>,
    pub group_id: Option<String>,
    pub artifact_id: Option<String>,
    pub dependencies: Vec<MavenDependency>,
    pub java_files: Vec<PathBuf>,
    pub xml_files_count: usize,
    pub wsdl_files_count: usize,
}

fn is_ignored_dir(entry: &DirEntry) -> bool {
    if !entry.file_type().is_dir() {
        return false;
    }
    entry
        .file_name()
        .to_str()
        .map(|name| {
            matches!(
                name,
                ".git"
                    | ".svn"
                    | "target"
                    | "build"
                    | "node_modules"
                    | ".idea"
                    | ".vscode"
                    | "out"
                    | "bin"
                    | ".gradle"
            )
        })
        .unwrap_or(false)
}

/// A local fingerprint of relevant input bytes; never stores source content.
pub fn project_fingerprint(root: &Path, excluded_directories: &[String]) -> Result<String, String> {
    if !root.is_dir() { return Err(format!("Pasta indisponível: {}", root.display())); }
    let mut paths = Vec::new();
    for entry in WalkDir::new(root).follow_links(false).into_iter().filter_entry(|e|
        e.depth() == 0 || (!is_ignored_dir(e) && !(e.file_type().is_dir() && excluded_directories.iter().any(|n| e.file_name().to_str() == Some(n.as_str()))))) {
        let entry = entry.map_err(|e| format!("Não foi possível verificar os arquivos: {e}"))?;
        if !entry.file_type().is_file() { continue; }
        let path = entry.path();
        let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
        let filename = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if matches!(ext.as_str(), "java" | "xml" | "xsd" | "wsdl" | "gradle" | "kts" | "properties" | "yml" | "yaml")
            || matches!(filename, "Dockerfile" | "package.json" | "Cargo.toml") {
            paths.push(path.to_path_buf());
        }
    }
    paths.sort();
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let mut excluded = excluded_directories.to_vec(); excluded.sort(); excluded.dedup();
    excluded.hash(&mut hasher);
    let mut buffer = [0u8; 16384];
    for path in paths {
        path.strip_prefix(root).unwrap_or(&path).to_string_lossy().hash(&mut hasher);
        let mut file = std::fs::File::open(&path).map_err(|e| format!("Não foi possível ler {}: {e}", path.display()))?;
        loop { let n = file.read(&mut buffer).map_err(|e| format!("Não foi possível ler {}: {e}", path.display()))?;
            if n == 0 { break; } hasher.write(&buffer[..n]); }
    }
    Ok(format!("v1:{:016x}", hasher.finish()))
}

fn normalize_java_version(raw: &str) -> Option<String> {
    let cleaned = raw
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim();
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

pub fn scan_project_directory_with_exclusions(root_path: &Path, excluded_directories: &[String]) -> Result<ScannedProjectFiles, String> {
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
    let has_package_json = root_path.join("package.json").exists();
    let has_cargo = root_path.join("Cargo.toml").exists();

    let build_system = if has_pom {
        Some("maven".to_string())
    } else if has_gradle {
        Some("gradle".to_string())
    } else if has_package_json {
        Some("npm".to_string())
    } else if has_cargo {
        Some("cargo".to_string())
    } else {
        None
    };

    let (group_id, artifact_id, pom_name, mut dependencies, pom_java_version) =
        parse_pom_file(&root_path.join("pom.xml"));
    let project_name = pom_name
        .or_else(|| artifact_id.clone())
        .unwrap_or(fallback_name);

    let mut language_version = pom_java_version
        .or_else(|| detect_gradle_java_version(root_path))
        .or_else(|| detect_eclipse_java_version(root_path));

    let mut java_files = Vec::new();
    let mut xml_files_count = 0usize;
    let mut wsdl_files_count = 0usize;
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

    let walker = WalkDir::new(root_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || (!is_ignored_dir(e) && !(e.file_type().is_dir() && excluded_directories.iter().any(|name| e.file_name().to_str() == Some(name.as_str())))));

    for entry in walker.flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");

        if file_name == "Dockerfile" || file_name.starts_with("docker-compose.") {
            tech_set.insert("docker".to_string());
        }

        if file_name == "pom.xml" && path != root_path.join("pom.xml") {
            let (_, _, _, sub_deps, sub_ver) = parse_pom_file(path);
            if language_version.is_none() {
                language_version = sub_ver;
            }
            for d in sub_deps {
                if !dependencies
                    .iter()
                    .any(|existing| existing.artifact_id == d.artifact_id)
                {
                    dependencies.push(d);
                }
            }
        }

        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            match ext.to_ascii_lowercase().as_str() {
                "java" => {
                    *lang_counts.entry("java").or_default() += 1;
                    java_files.push(path.to_path_buf());
                }
                "kt" | "kts" => *lang_counts.entry("kotlin").or_default() += 1,
                "ts" | "tsx" => *lang_counts.entry("typescript").or_default() += 1,
                "js" | "jsx" => *lang_counts.entry("javascript").or_default() += 1,
                "py" => *lang_counts.entry("python").or_default() += 1,
                "cs" => *lang_counts.entry("csharp").or_default() += 1,
                "rs" => *lang_counts.entry("rust").or_default() += 1,
                "cbl" | "cob" | "cpy" => *lang_counts.entry("cobol").or_default() += 1,
                "xml" | "xsd" => xml_files_count += 1,
                "wsdl" => {
                    wsdl_files_count += 1;
                    tech_set.insert("soap".to_string());
                }
                _ => {}
            }
        }
    }

    // Detect technologies deterministically from dependencies
    let mut has_spring_boot = false;
    let mut has_spring_core = false;
    for dep in &dependencies {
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

    // Also scan Java imports/markers deterministically for CICS, REST, SOAP, EE namespaces
    for jpath in &java_files {
        if let Ok(content) = std::fs::read_to_string(jpath) {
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

    let primary_language = lang_counts
        .into_iter()
        .max_by_key(|(_, count)| *count)
        .map(|(lang, _)| lang.to_string())
        .unwrap_or_else(|| "java".to_string());

    let mut technologies: Vec<String> = tech_set.into_iter().collect();
    technologies.sort();

    Ok(ScannedProjectFiles {
        project_name,
        primary_language,
        language_version,
        build_system,
        technologies,
        group_id,
        artifact_id,
        dependencies,
        java_files,
        xml_files_count,
        wsdl_files_count,
    })
}

fn detect_gradle_java_version(root_path: &Path) -> Option<String> {
    for fname in ["build.gradle", "build.gradle.kts"] {
        let p = root_path.join(fname);
        let Ok(content) = std::fs::read_to_string(p) else {
            continue;
        };
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("//") {
                continue;
            }
            if trimmed.contains("JavaLanguageVersion.of(") {
                if let Some(start) = trimmed.find("JavaLanguageVersion.of(") {
                    let rest = &trimmed[start + "JavaLanguageVersion.of(".len()..];
                    if let Some(end) = rest.find(')') {
                        if let Some(v) = normalize_java_version(&rest[..end]) {
                            return Some(v);
                        }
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
    let Ok(content) = std::fs::read_to_string(p) else {
        return None;
    };
    for line in content.lines() {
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
    Vec<MavenDependency>,
    Option<String>,
) {
    let Ok(content) = std::fs::read_to_string(pom_path) else {
        return (None, None, None, Vec::new(), None);
    };
    let Ok(doc) = roxmltree::Document::parse(&content) else {
        return (None, None, None, Vec::new(), None);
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
    let name = direct_text("name");

    // Extract Java version from <properties> or maven-compiler-plugin <configuration>
    let mut java_ver: Option<String> = None;
    if let Some(props) = root.children().find(|n| n.has_tag_name("properties")) {
        for key in [
            "maven.compiler.release",
            "maven.compiler.source",
            "java.version",
            "jdk.version",
        ] {
            if let Some(raw) = props
                .children()
                .find(|c| c.has_tag_name(key))
                .and_then(|c| c.text())
            {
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
                        if let Some(v) = normalize_java_version(raw) {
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

            if !dep_artifact.is_empty() {
                deps.push(MavenDependency {
                    group_id: dep_group,
                    artifact_id: dep_artifact,
                });
            }
        }
    }

    (group_id, artifact_id, name, deps, java_ver)
}

#[cfg(test)]
mod reform_tests {
    use super::*;
    #[test]
    fn custom_exclusions_preserve_default_filters_and_source_files() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("grapho-scan-test-{suffix}"));
        for directory in ["src", "generated", "target"] {
            std::fs::create_dir_all(root.join(directory)).unwrap();
            std::fs::write(root.join(directory).join("Example.java"), "class Example {}").unwrap();
        }
        let result = scan_project_directory_with_exclusions(&root, &["generated".into()]).unwrap();
        assert_eq!(result.java_files.len(), 1);
        assert!(result.java_files[0].ends_with("src/Example.java"));
        assert_eq!(std::fs::read_to_string(root.join("generated/Example.java")).unwrap(), "class Example {}");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn fingerprint_detects_edits_additions_deletions_and_exclusions() {
        let suffix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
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
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "class Example { int x; }");
        std::fs::remove_dir_all(root).unwrap();
    }
}
