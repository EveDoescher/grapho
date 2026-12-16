use serde::{Deserialize, Serialize};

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
    pub dependencies: Vec<MavenDependency>,
    pub java_files_count: usize,
    pub xml_files_count: usize,
    pub wsdl_files_count: usize,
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
    pub return_type: String,
    pub parameters: Vec<String>,
    pub start_line: usize,
    pub end_line: usize,
    pub http_method: Option<String>,
    pub route_path: Option<String>,
    pub soap_operation: Option<String>,
    pub calls: Vec<MethodCallSite>,
    pub throws: Vec<ThrownExceptionSite>,
    pub sql_tables: Vec<String>,
    #[serde(default)]
    pub conditions: Vec<SourceFact>,
    #[serde(default)]
    pub sql_queries: Vec<SourceFact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolRecord {
    pub id: String,
    pub project_id: i64,
    pub project_name: String,
    pub package_name: String,
    pub name: String,
    pub kind: String,
    pub stereotype: String,
    pub superclass: Option<String>,
    pub implements: Vec<String>,
    pub imports: Vec<String>,
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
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
    pub edge_kind: String,
    pub label: Option<String>,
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
    pub environment: EnvironmentRecord,
    pub projects: Vec<ProjectRecord>,
    pub symbols: Vec<SymbolRecord>,
    pub edges: Vec<EdgeRecord>,
    pub project_links: Vec<ProjectLink>,
    pub boundaries: Vec<ExternalBoundary>,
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
