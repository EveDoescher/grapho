use serde::{Deserialize, Serialize};

pub const GIR_SCHEMA_VERSION: u32 = 2;
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const JAVA_GRAMMAR_VERSION: &str = "tree-sitter-java-0.23";
pub const COBOL_ADAPTER_VERSION: &str = "grapho-cobol-scanner-0.1";

/// Separates resolution outcome from how the evidence was obtained.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ResolutionState {
    /// Uniquely resolved in the static scope/type hierarchy (still not proof of runtime execution).
    ResolvedStatically,
    /// Two or more candidate targets remain plausible statically (e.g. polymorphism or ambiguity).
    MultipleCandidates,
    /// Referenced target could not be matched to any analyzed or known external declaration.
    Unresolved,
    /// Target belongs to a declared/imported external namespace or dependency outside analyzed sources.
    External,
}

impl Default for ResolutionState {
    fn default() -> Self {
        Self::Unresolved
    }
}

/// Nature of the evidence backing a relation or candidate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvidenceKind {
    /// Explicit syntactic declaration (`extends`, `implements`, explicit import, `COPY`, `PERFORM`).
    ExplicitDeclaration,
    /// Contextual type/scope deduction (local variable, parameter, field, return type chain, arity).
    StaticDeduction,
    /// External configuration or descriptor (`beans.xml`, `web.xml`, `@Qualifier`, CICS program mapping).
    ConfigurationBinding,
}

impl Default for EvidenceKind {
    fn default() -> Self {
        Self::StaticDeduction
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceItem {
    pub kind: EvidenceKind,
    pub rule: String,
    pub file_path: String,
    pub line: usize,
    pub column: usize,
    pub detail: String,
    #[serde(default)]
    pub runtime_dependent: bool,
    #[serde(default)]
    pub limitation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisDiagnostic {
    pub severity: String, // "warning" | "error" | "info"
    pub code: String,     // e.g. "SYNTAX_PARTIAL", "ENCODING_FALLBACK", "MISSING_COPYBOOK", "UNREADABLE_FILE"
    pub file_path: String,
    pub line: usize,
    pub column: usize,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationalCoverage {
    pub discovered_files: usize,
    pub analyzed_complete: usize,
    pub analyzed_partial: usize,
    pub excluded_files: usize,
    pub failed_files: usize,
    pub encoding_fallbacks: usize,
    #[serde(default)]
    pub missing_dependencies: Option<usize>,
    #[serde(default)]
    pub dependencies_without_workspace_match: usize,
    pub missing_copybooks: usize,
    pub resolved_calls: usize,
    pub ambiguous_calls: usize,
    pub unresolved_calls: usize,
    pub external_calls: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInventoryEntry {
    pub file_path: String,
    pub relative_path: String,
    pub language: String,
    pub status: String, // "complete" | "partial" | "excluded" | "failed" | "metadata_only"
    pub encoding: String,
    pub reason: Option<String>,
    pub lines_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalVariableFact {
    pub name: String,
    pub declared_type: String,
    pub line: usize,
    pub scope_kind: String, // "parameter" | "local" | "loop" | "catch" | "resource" | "pattern"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypedParameter {
    pub name: String,
    pub param_type: String,
    pub annotations: Vec<String>,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigBeanBinding {
    pub id: String,
    pub class_name: String,
    pub file_path: String,
    pub line: usize,
    pub properties: Vec<(String, String)>, // (property_name, ref_bean_id_or_value)
    pub profile_or_condition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebEndpointCallFact {
    pub file_path: String,
    pub line: usize,
    pub column: usize,
    pub client_kind: String, // "jquery_ajax" | "jquery_post" | "jquery_get" | "form_action"
    pub http_method: Option<String>,
    pub target_url: String,
    pub dynamic_url: bool,
}

/// Every distinct occurrence of a call, reference, instantiation, copybook inclusion, or integration link.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationOccurrence {
    pub id: String,
    pub project_id: i64,
    pub source_symbol_id: String,
    pub source_callable_id: Option<String>,
    pub source_method: Option<String>,
    pub relation_kind: String, // "CALLS" | "INSTANTIATES" | "IMPLEMENTS" | "EXTENDS" | "DEPENDS_ON" | "THROWS" | "INCLUDES_COPYBOOK" | "CONFIG_WIRES" | "CICS_LINKS" | "WEB_REQUESTS" | "QUERIES_SQL"
    pub expression: String,
    pub receiver: Option<String>,
    pub target_name: String,
    pub arity: Option<usize>,
    pub file_path: String,
    pub line: usize,
    pub column: usize,
    pub resolution_state: ResolutionState,
    pub candidate_symbol_ids: Vec<String>,
    pub candidate_callable_ids: Vec<String>,
    pub evidences: Vec<EvidenceItem>,
}

/// Normalizes a parameter type for overload signature identity (`List<com.foo.Bar>` -> `List<Bar>`, `java.lang.String` -> `String`).
pub fn normalize_signature_type(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches("...");
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(lt) = trimmed.find('<') {
        if let Some(gt) = trimmed.rfind('>') {
            let outer = normalize_signature_type(&trimmed[..lt]);
            let inner = trimmed[lt + 1..gt]
                .split(',')
                .map(normalize_signature_type)
                .collect::<Vec<_>>()
                .join(",");
            let suffix = &trimmed[gt + 1..].trim();
            return format!("{outer}<{inner}>{suffix}");
        }
    }
    let array_dims = trimmed.matches("[]").count();
    let base = trimmed.replace("[]", "");
    let simple = base
        .trim()
        .rsplit('.')
        .next()
        .unwrap_or(base.trim())
        .trim();
    let mut out = simple.to_string();
    for _ in 0..array_dims {
        out.push_str("[]");
    }
    out
}

pub fn build_callable_signature(name: &str, param_types: &[String]) -> String {
    let normalized: Vec<String> = param_types
        .iter()
        .map(|t| normalize_signature_type(t))
        .collect();
    format!("{}({})", name.trim(), normalized.join(","))
}
