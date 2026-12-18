use crate::gir::{
    AnalysisDiagnostic, ConfigBeanBinding, EvidenceItem, EvidenceKind, LocalVariableFact,
    OperationalCoverage, RelationOccurrence, ResolutionState, TypedParameter, GIR_SCHEMA_VERSION,
};
use serde::{Deserialize, Serialize};

fn default_java_lang() -> String {
    "java".to_string()
}

fn default_complete_status() -> String {
    "complete".to_string()
}

fn default_callable_kind() -> String {
    "method".to_string()
}

fn default_call_kind() -> String {
    "method".to_string()
}

fn default_one() -> usize {
    1
}

fn default_schema_version() -> u32 {
    GIR_SCHEMA_VERSION
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentRecord {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub languages: Vec<String>,
    pub projects_count: usize,
    pub total_classes: usize,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MavenDependency {
    pub group_id: String,
    pub artifact_id: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: i64,
    pub environment_id: i64,
    pub name: String,
    pub root_path: String,
    pub primary_language: String,
    pub language_version: Option<String>,
    pub build_system: Option<String>,
    pub technologies: Vec<String>,
    pub group_id: Option<String>,
    pub artifact_id: Option<String>,
    #[serde(default)]
    pub artifact_version: Option<String>,
    pub dependencies: Vec<MavenDependency>,
    pub java_files_count: usize,
    pub xml_files_count: usize,
    pub wsdl_files_count: usize,
    #[serde(default)]
    pub cobol_files_count: usize,
    #[serde(default)]
    pub web_files_count: usize,
    #[serde(default)]
    pub modules: Vec<String>,
    #[serde(default)]
    pub coverage: OperationalCoverage,
    pub classes_count: usize,
    pub methods_count: usize,
    pub entrypoints_count: usize,
    pub last_indexed_ms: u64,
    pub scan_duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolField {
    pub name: String,
    pub field_type: String,
    pub required: bool,
    pub max_length: Option<usize>,
    #[serde(default)]
    pub annotations: Vec<String>,
    #[serde(default)]
    pub level: Option<u8>,
    #[serde(default)]
    pub picture: Option<String>,
    #[serde(default)]
    pub line: usize,
    #[serde(default)]
    pub enum_args: Option<String>,
    #[serde(default)]
    pub enum_arg_names: Vec<String>,
    #[serde(default)]
    pub enum_code_arg: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MethodCallSite {
    pub qualifier: Option<String>,
    pub method_name: String,
    pub arg_literals: Vec<String>,
    #[serde(default)]
    pub arguments: Vec<String>,
    #[serde(default)]
    pub condition: Option<String>,
    pub line: usize,
    #[serde(default)]
    pub column: usize,
    #[serde(default = "default_call_kind")]
    pub call_kind: String,
    #[serde(default)]
    pub chained_from: Option<String>,
    #[serde(default)]
    pub is_noise: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThrownExceptionSite {
    pub exception_type: String,
    pub condition: Option<String>,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReturnSite {
    pub expression: Option<String>,
    pub condition: Option<String>,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum FlowInstruction {
    Call { index: usize },
    Throw { index: usize },
    Return { index: usize },
    Decision {
        condition: String,
        line: usize,
        when_true: Vec<FlowInstruction>,
        when_false: Vec<FlowInstruction>,
    },
    Inspect { construct: String, line: usize },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceFact {
    pub text: String,
    pub line: usize,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MethodSummary {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub signature: String,
    #[serde(default = "default_callable_kind")]
    pub callable_kind: String,
    pub return_type: String,
    pub parameters: Vec<String>,
    #[serde(default)]
    pub typed_parameters: Vec<TypedParameter>,
    #[serde(default)]
    pub local_variables: Vec<LocalVariableFact>,
    #[serde(default)]
    pub modifiers: Vec<String>,
    #[serde(default)]
    pub annotations: Vec<String>,
    pub start_line: usize,
    pub end_line: usize,
    #[serde(default)]
    pub start_column: usize,
    #[serde(default)]
    pub end_column: usize,
    pub http_method: Option<String>,
    #[serde(default)]
    pub http_methods: Vec<String>,
    pub route_path: Option<String>,
    #[serde(default)]
    pub route_paths: Vec<String>,
    pub soap_operation: Option<String>,
    pub calls: Vec<MethodCallSite>,
    pub throws: Vec<ThrownExceptionSite>,
    pub sql_tables: Vec<String>,
    #[serde(default)]
    pub conditions: Vec<SourceFact>,
    #[serde(default)]
    pub sql_queries: Vec<SourceFact>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub return_sites: Option<Vec<ReturnSite>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control_flow: Option<Vec<FlowInstruction>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolRecord {
    pub id: String,
    pub project_id: i64,
    pub project_name: String,
    #[serde(default = "default_java_lang")]
    pub language: String,
    #[serde(default)]
    pub module_name: Option<String>,
    #[serde(default)]
    pub qualified_name: String,
    #[serde(default)]
    pub enclosing_symbol_id: Option<String>,
    pub package_name: String,
    pub name: String,
    pub kind: String,
    pub stereotype: String,
    #[serde(default)]
    pub modifiers: Vec<String>,
    #[serde(default)]
    pub annotations: Vec<String>,
    pub superclass: Option<String>,
    pub implements: Vec<String>,
    pub imports: Vec<String>,
    #[serde(default)]
    pub source_facts: Vec<SourceFact>,
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
    #[serde(default)]
    pub start_column: usize,
    #[serde(default)]
    pub end_column: usize,
    #[serde(default = "default_complete_status")]
    pub parse_status: String,
    pub fields: Vec<SymbolField>,
    pub methods: Vec<MethodSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeRecord {
    pub source_id: String,
    pub target_id: String,
    pub source_method: Option<String>,
    pub target_method: Option<String>,
    #[serde(default)]
    pub source_callable_id: Option<String>,
    #[serde(default)]
    pub target_callable_id: Option<String>,
    pub edge_kind: String,
    pub label: Option<String>,
    #[serde(default)]
    pub resolution_state: ResolutionState,
    #[serde(default)]
    pub evidence_kind: EvidenceKind,
    #[serde(default)]
    pub evidences: Vec<EvidenceItem>,
    #[serde(default = "default_one")]
    pub occurrence_count: usize,
    #[serde(default)]
    pub runtime_dependent: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLink {
    pub from_project_id: i64,
    pub to_project_id: i64,
    pub link_kind: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalBoundary {
    pub id: String,
    pub project_id: i64,
    pub project_name: String,
    pub boundary_kind: String,
    pub name: String,
    pub detail: String,
    pub source_symbol_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentSnapshot {
    #[serde(default)]
    pub index_revision: i64,
    pub environment: EnvironmentRecord,
    pub projects: Vec<ProjectRecord>,
    pub symbols: Vec<SymbolRecord>,
    pub edges: Vec<EdgeRecord>,
    pub project_links: Vec<ProjectLink>,
    pub boundaries: Vec<ExternalBoundary>,
    #[serde(default)]
    pub occurrences: Vec<RelationOccurrence>,
    #[serde(default)]
    pub diagnostics: Vec<AnalysisDiagnostic>,
    #[serde(default)]
    pub config_beans: Vec<ConfigBeanBinding>,
    #[serde(default)]
    pub coverage: OperationalCoverage,
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStats {
    pub db_path: String,
    pub db_size_bytes: u64,
    pub environments_count: usize,
    pub projects_count: usize,
    pub symbols_count: usize,
}
