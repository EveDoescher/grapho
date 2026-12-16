export type Stereotype =
  | "REST"
  | "SOAP"
  | "SERVICE"
  | "CICS"
  | "DB"
  | "PAYLOAD"
  | "ERROR"
  | "CLASS";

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

export type InspectorTab = "contract" | "payload-studio" | "source";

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
  dependencies: MavenDependency[];
  javaFilesCount: number;
  xmlFilesCount: number;
  wsdlFilesCount: number;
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
}

export interface MethodCallSite {
  qualifier: string | null;
  methodName: string;
  argLiterals: string[];
  arguments?: string[];
  condition?: string | null;
  line: number;
}

export interface ThrownExceptionSite {
  exceptionType: string;
  condition: string | null;
  line: number;
}

export interface MethodSummary {
  id: string;
  name: string;
  returnType: string;
  parameters: string[];
  startLine: number;
  endLine: number;
  httpMethod: string | null;
  routePath: string | null;
  soapOperation: string | null;
  calls: MethodCallSite[];
  throws: ThrownExceptionSite[];
  sqlTables: string[];
  conditions?: { text: string; line: number; kind: string }[];
  sqlQueries?: { text: string; line: number; kind: string }[];
}

export interface SymbolRecord {
  id: string;
  projectId: number;
  projectName: string;
  packageName: string;
  name: string;
  kind: string;
  stereotype: Stereotype;
  superclass: string | null;
  implements: string[];
  imports: string[];
  filePath: string;
  startLine: number;
  endLine: number;
  fields: SymbolField[];
  methods: MethodSummary[];
}

export interface EdgeRecord {
  sourceId: string;
  targetId: string;
  sourceMethod: string | null;
  targetMethod: string | null;
  edgeKind: string;
  label: string | null;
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
  environment: EnvironmentRecord;
  projects: ProjectRecord[];
  symbols: SymbolRecord[];
  edges: EdgeRecord[];
  projectLinks: ProjectLink[];
  boundaries: ExternalBoundary[];
}

export interface StorageStats {
  dbPath: string;
  dbSizeBytes: number;
  environmentsCount: number;
  projectsCount: number;
  symbolsCount: number;
}
