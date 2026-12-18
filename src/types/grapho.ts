export type Stereotype =
  | "REST"
  | "SOAP"
  | "SERVICE"
  | "CICS"
  | "DB"
  | "PAYLOAD"
  | "ERROR"
  | "CLASS";

export type ResolutionState =
  | "resolved_statically"
  | "multiple_candidates"
  | "unresolved"
  | "external";

export type EvidenceKind =
  | "explicit_declaration"
  | "static_deduction"
  | "configuration_binding";

export interface EvidenceItem {
  kind: EvidenceKind;
  rule: string;
  filePath: string;
  line: number;
  column: number;
  detail: string;
  runtimeDependent?: boolean;
  limitation?: string | null;
}

export interface AnalysisDiagnostic {
  severity: string;
  code: string;
  filePath: string;
  line: number;
  column: number;
  message: string;
}

export interface OperationalCoverage {
  discoveredFiles: number;
  analyzedComplete: number;
  analyzedPartial: number;
  excludedFiles: number;
  failedFiles: number;
  encodingFallbacks: number;
  missingDependencies: number | null;
  dependenciesWithoutWorkspaceMatch?: number;
  missingCopybooks: number;
  resolvedCalls: number;
  ambiguousCalls: number;
  unresolvedCalls: number;
  externalCalls: number;
}

export interface LocalVariableFact {
  name: string;
  declaredType: string;
  line: number;
  scopeKind: string;
}

export interface TypedParameter {
  name: string;
  paramType: string;
  annotations: string[];
  raw: string;
}

export interface ConfigBeanBinding {
  id: string;
  className: string;
  filePath: string;
  line: number;
  properties: [string, string][];
  profileOrCondition?: string | null;
}

export interface RelationOccurrence {
  id: string;
  projectId: number;
  sourceSymbolId: string;
  sourceCallableId?: string | null;
  sourceMethod?: string | null;
  relationKind: string;
  expression: string;
  receiver?: string | null;
  targetName: string;
  arity?: number | null;
  filePath: string;
  line: number;
  column: number;
  resolutionState: ResolutionState;
  candidateSymbolIds: string[];
  candidateCallableIds: string[];
  evidences: EvidenceItem[];
}

export type ThemeMode = "dark" | "light";
export type ThemePreference = ThemeMode | "system";
export interface ProjectFreshness {
  projectId: number;
  state: "current" | "changed" | "unknown" | "unavailable";
  detail: string | null;
  gitBranch: string | null;
  gitCommit: string | null;
}

export type WorkspaceTab =
  | "systems"
  | "entrypoints"
  | "flow"
  | "layers"
  | "class-diagram"
  | "projects";

export type ToolRailSection = "projects" | "entrypoints" | "classes" | "boundaries";


export interface EnvironmentRecord {
  id: number;
  name: string;
  description: string;
  color: string;
  icon: string;
  languages: string[];
  projectsCount: number;
  totalClasses: number;
  updatedAtMs: number;
}

export interface MavenDependency {
  groupId: string;
  artifactId: string;
  version?: string | null;
  scope?: string | null;
}

export interface ProjectRecord {
  id: number;
  environmentId: number;
  name: string;
  rootPath: string;
  primaryLanguage: string;
  languageVersion: string | null;
  buildSystem: string | null;
  technologies: string[];
  groupId: string | null;
  artifactId: string | null;
  artifactVersion?: string | null;
  dependencies: MavenDependency[];
  javaFilesCount: number;
  xmlFilesCount: number;
  wsdlFilesCount: number;
  cobolFilesCount?: number;
  webFilesCount?: number;
  modules?: string[];
  coverage?: OperationalCoverage;
  classesCount: number;
  methodsCount: number;
  entrypointsCount: number;
  lastIndexedMs: number;
  scanDurationMs: number;
}

export interface SymbolField {
  name: string;
  fieldType: string;
  required: boolean;
  maxLength: number | null;
  annotations?: string[];
  level?: number | null;
  picture?: string | null;
  line?: number;
  enumArgs?: string | null;
  enumArgNames?: string[];
  enumCodeArg?: number | null;
}

export interface MethodCallSite {
  qualifier: string | null;
  methodName: string;
  argLiterals: string[];
  arguments?: string[];
  condition?: string | null;
  line: number;
  column?: number;
  callKind?: string;
  chainedFrom?: string | null;
  isNoise?: boolean;
}

export interface ThrownExceptionSite {
  exceptionType: string;
  condition: string | null;
  line: number;
}

export type FlowInstruction =
  | { kind: "call" | "throw" | "return"; index: number }
  | { kind: "decision"; condition: string; line: number; whenTrue: FlowInstruction[]; whenFalse: FlowInstruction[] }
  | { kind: "inspect"; construct: string; line: number };

export interface MethodSummary {
  id: string;
  name: string;
  signature?: string;
  callableKind?: string;
  returnType: string;
  parameters: string[];
  typedParameters?: TypedParameter[];
  localVariables?: LocalVariableFact[];
  modifiers?: string[];
  annotations?: string[];
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
  httpMethod: string | null;
  httpMethods?: string[];
  routePath: string | null;
  routePaths?: string[];
  soapOperation: string | null;
  calls: MethodCallSite[];
  throws: ThrownExceptionSite[];
  sqlTables: string[];
  conditions?: { text: string; line: number; kind: string }[];
  sqlQueries?: { text: string; line: number; kind: string }[];
  returnSites?: { expression: string | null; condition: string | null; line: number }[];
  controlFlow?: FlowInstruction[];
}

export interface SymbolRecord {
  id: string;
  projectId: number;
  projectName: string;
  language?: string;
  moduleName?: string | null;
  qualifiedName?: string;
  enclosingSymbolId?: string | null;
  packageName: string;
  name: string;
  kind: string;
  stereotype: Stereotype;
  modifiers?: string[];
  annotations?: string[];
  superclass: string | null;
  implements: string[];
  imports: string[];
  filePath: string;
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
  parseStatus?: string;
  fields: SymbolField[];
  methods: MethodSummary[];
}

export interface EdgeRecord {
  sourceId: string;
  targetId: string;
  sourceMethod: string | null;
  targetMethod: string | null;
  sourceCallableId?: string | null;
  targetCallableId?: string | null;
  edgeKind: string;
  label: string | null;
  resolutionState?: ResolutionState;
  evidenceKind?: EvidenceKind;
  evidences?: EvidenceItem[];
  occurrenceCount?: number;
  runtimeDependent?: boolean;
}

export interface ProjectLink {
  fromProjectId: number;
  toProjectId: number;
  linkKind: string;
  detail: string;
}

export interface ExternalBoundary {
  id: string;
  projectId: number;
  projectName: string;
  boundaryKind: string;
  name: string;
  detail: string;
  sourceSymbolId: string;
}

export interface EnvironmentSnapshot {
  /** Only project metadata is available until the graph finishes loading. */
  partial?: boolean;
  indexRevision?: number;
  environment: EnvironmentRecord;
  projects: ProjectRecord[];
  symbols: SymbolRecord[];
  edges: EdgeRecord[];
  projectLinks: ProjectLink[];
  boundaries: ExternalBoundary[];
  occurrences?: RelationOccurrence[];
  diagnostics?: AnalysisDiagnostic[];
  configBeans?: ConfigBeanBinding[];
  coverage?: OperationalCoverage;
  schemaVersion?: number;
}

export interface StorageStats {
  dbPath: string;
  dbSizeBytes: number;
  environmentsCount: number;
  projectsCount: number;
  symbolsCount: number;
}
