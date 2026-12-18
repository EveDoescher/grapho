export type AccentKey =
  | "violet"
  | "sky"
  | "jade"
  | "amber"
  | "rose"
  | "teal"
  | "orange"
  | "orchid";

/** Colors a user can pick for an Environment. */
export const ENV_COLORS: { key: AccentKey; label: string }[] = [
  { key: "violet", label: "Violeta" },
  { key: "sky", label: "Azul" },
  { key: "jade", label: "Verde" },
  { key: "amber", label: "Ambar" },
  { key: "rose", label: "Rosa" },
  { key: "teal", label: "Turquesa" },
  { key: "orange", label: "Laranja" },
];

export const accentVar = (key: string): string => `var(--c-${key})`;

export const accentTint = (key: string, percent = 16): string =>
  `color-mix(in srgb, var(--c-${key}) ${percent}%, transparent)`;

export const DIAGRAM_LABELS = {
  class: "Classe",
  interface: "Interface",
  method: "Método",
  object: "Objeto de dados",
  enum: "Enum",
  field: "Campo",
  annotation: "Anotação",
  program: "Programa",
  copybook: "Copybook",
  page: "Página",
  entry: "Entrada",
  decision: "Decisão",
  failure: "Falha ou exceção",
  exit: "Saída",
  service: "Camada de serviço",
  integration: "Integração externa",
  data: "Acesso a dados",
  support: "Camada de apoio",
  link: "Conexão",
} as const;

export type DiagramColor = keyof typeof DIAGRAM_LABELS;

export const diagramColor = (key: DiagramColor): string => `var(--diagram-${key})`;

export const readDiagramColor = (key: DiagramColor): string => readCssVar(`diagram-${key}`);

const SYMBOL_COLORS: Record<string, DiagramColor> = {
  Class: "class", Interface: "interface", Method: "method", Object: "object",
  Record: "object", Enum: "enum", Field: "field", Annotation: "annotation",
  Program: "program", Copybook: "copybook", WebPage: "page",
};

export function diagramSymbolColor(kind: string, stereotype?: string): DiagramColor {
  return kind === "Class" && stereotype === "PAYLOAD" ? "object" : SYMBOL_COLORS[kind] ?? "class";
}

/** Resolve a theme color to a concrete value (needed for SVG markers). */
export function readThemeColor(key: string, fallback = "#888888"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(`--c-${key}`)
    .trim();
  return v || fallback;
}

export function readCssVar(name: string, fallback = "#888888"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(`--${name}`)
    .trim();
  return v || fallback;
}
