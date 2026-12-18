import type {
  EdgeRecord,
  EnvironmentSnapshot,
  MethodSummary,
  RelationOccurrence,
  Stereotype,
  SymbolRecord,
  TypedParameter,
} from "../types/grapho";

/* ---------------------------------------------------------------------------
   Shared, view-agnostic model derived from an EnvironmentSnapshot.
   Views never re-derive this themselves, so they stay consistent.
   ------------------------------------------------------------------------- */

export interface SymbolIndex {
  byId: Map<string, SymbolRecord>;
  byName: Map<string, SymbolRecord[]>;
  callsByMethod: Map<string, EdgeRecord[]>;
  implementationsByInterface: Map<string, string[]>;
  occurrencesBySourceLine: Map<string, RelationOccurrence[]>;
  edgesBySource: Map<string, EdgeRecord[]>;
  edgesByTarget: Map<string, EdgeRecord[]>;
  visibleProjects: Map<number, Set<number>>;
  incomingCalls?: Map<string, string[]>;
  entryPoints?: EntryPoint[];
}

const indexCache = new WeakMap<EnvironmentSnapshot, SymbolIndex>();

const BEHAVIORAL_EDGE_KINDS = new Set([
  "CALLS",
  "INSTANTIATES",
  "CICS_LINKS",
  "WEB_REQUESTS",
]);

export function indexSymbols(snapshot: EnvironmentSnapshot): SymbolIndex {
  const cached = indexCache.get(snapshot);
  if (cached) return cached;
  const byId = new Map<string, SymbolRecord>();
  const byName = new Map<string, SymbolRecord[]>();
  const callsByMethod = new Map<string, EdgeRecord[]>();
  const implementationsByInterface = new Map<string, string[]>();
  const occurrencesBySourceLine = new Map<string, RelationOccurrence[]>();
  const edgesBySource = new Map<string, EdgeRecord[]>();
  const edgesByTarget = new Map<string, EdgeRecord[]>();
  const visibleProjects = new Map<number, Set<number>>();
  const projectsByCoordinates = new Map<string, EnvironmentSnapshot["projects"]>();
  for (const project of snapshot.projects) {
    if (!project.groupId || !project.artifactId) continue;
    const key = `${project.groupId}:${project.artifactId}`;
    projectsByCoordinates.set(key, [...(projectsByCoordinates.get(key) ?? []), project]);
  }
  for (const project of snapshot.projects) {
    const visible = new Set([project.id]);
    for (const dependency of project.dependencies ?? []) {
      if (!dependency.groupId || !dependency.artifactId || dependency.groupId.includes("${") || dependency.artifactId.includes("${")) continue;
      for (const target of projectsByCoordinates.get(`${dependency.groupId}:${dependency.artifactId}`) ?? []) {
        const exact = (value?: string | null) => {
          const v = value?.trim();
          return v && !v.includes("${") && !/[\[\](),+]/.test(v) && v !== "LATEST" && v !== "RELEASE" ? v : null;
        };
        const requested = exact(dependency.version);
        const actual = exact(target.artifactVersion);
        if (requested && actual && requested === actual) visible.add(target.id);
      }
    }
    visibleProjects.set(project.id, visible);
  }
  for (const s of snapshot.symbols) {
    byId.set(s.id, s);
    const arr = byName.get(s.name) ?? [];
    arr.push(s);
    byName.set(s.name, arr);
  }
  for (const edge of snapshot.edges) {
    const sourceEdges = edgesBySource.get(edge.sourceId) ?? [];
    sourceEdges.push(edge);
    edgesBySource.set(edge.sourceId, sourceEdges);
    const targetEdges = edgesByTarget.get(edge.targetId) ?? [];
    targetEdges.push(edge);
    edgesByTarget.set(edge.targetId, targetEdges);
    if (BEHAVIORAL_EDGE_KINDS.has(edge.edgeKind) && edge.sourceMethod && edge.targetMethod) {
      const key = `${edge.sourceId}#${edge.sourceMethod}->${edge.targetMethod}`;
      const list = callsByMethod.get(key) ?? [];
      list.push(edge);
      callsByMethod.set(key, list);
      if (edge.sourceCallableId) {
        const callableKey = `${edge.sourceCallableId}->${edge.targetMethod}`;
        const cList = callsByMethod.get(callableKey) ?? [];
        cList.push(edge);
        callsByMethod.set(callableKey, cList);
      }
    } else if (edge.edgeKind === "IMPLEMENTS") {
      const list = implementationsByInterface.get(edge.sourceId) ?? [];
      list.push(edge.targetId);
      implementationsByInterface.set(edge.sourceId, list);
    }
  }
  for (const occurrence of snapshot.occurrences ?? []) {
    const key = `${occurrence.sourceSymbolId}:${occurrence.line}`;
    const list = occurrencesBySourceLine.get(key) ?? [];
    list.push(occurrence);
    occurrencesBySourceLine.set(key, list);
  }
  const result = { byId, byName, callsByMethod, implementationsByInterface, occurrencesBySourceLine, edgesBySource, edgesByTarget, visibleProjects };
  indexCache.set(snapshot, result);
  return result;
}

/** `List<ItemDTO>` -> `ItemDTO`, `a.b.Foo[]` -> `Foo`. */
export function simpleType(raw: string): string {
  let t = raw.trim();
  const generic = t.match(/<([^<>]+)>/);
  if (generic) t = generic[1].split(",").pop()!.trim();
  t = t.replace(/\[\]$/, "");
  return t.split(".").pop() ?? t;
}

export function resolveType(
  idx: SymbolIndex,
  typeName: string,
  context?: number | SymbolRecord
): SymbolRecord | null {
  const found = idx.byName.get(simpleType(typeName));
  if (!found || found.length === 0) return null;
  const declared = typeName.trim().match(/<([^<>]+)>/)?.[1].split(",").pop()?.trim() ?? typeName.trim().replace(/\[\]$/, "");
  const qualifiedName = (s: SymbolRecord) => s.packageName ? `${s.packageName}.${s.name}` : s.name;
  const preferProjectId = typeof context === "number" ? context : context?.projectId;
  const unique = (candidates: SymbolRecord[]): SymbolRecord | null => {
    if (context && typeof context !== "number") {
      const visible = idx.visibleProjects.get(context.projectId) ?? new Set([context.projectId]);
      candidates = candidates.filter(candidate => visible.has(candidate.projectId));
    }
    if (new Set(candidates.map(qualifiedName)).size > 1) return null;
    const local = candidates.filter(s => s.projectId === preferProjectId);
    return local.length === 1 ? local[0] : local.length > 1 ? null : candidates.length === 1 ? candidates[0] : null;
  };
  if (/^[\w$]+(?:\.[\w$]+)+$/.test(declared)) return unique(found.filter(s => qualifiedName(s) === declared));
  if (context && typeof context !== "number") {
    const explicit = context.imports.filter(name => !name.startsWith("static ") && !name.endsWith(".*") && name.split(".").pop() === declared);
    if (explicit.length > 0) return new Set(explicit).size === 1 ? unique(found.filter(s => explicit.includes(qualifiedName(s)))) : null;
    const samePackage = found.filter(s => s.projectId === context.projectId && s.packageName === context.packageName);
    if (samePackage.length > 0) return samePackage.length === 1 ? samePackage[0] : null;
    const wildcards = context.imports.filter(name => !name.startsWith("static ") && name.endsWith(".*")).map(name => name.slice(0, -2));
    return unique(found.filter(s => wildcards.includes(s.packageName)));
  }
  const local = found.filter((s) => s.projectId === preferProjectId);
  return local.length === 1 ? local[0] : found.length === 1 ? found[0] : null;
}

/* ------------------------------ Entry points ------------------------------ */

export interface ParsedParam {
  type: string;
  name: string;
  source: "body" | "path" | "query" | "header" | "cookie";
}

/** Referências antigas por nome só identificam um método quando não há sobrecarga. */
export function findMethodByReference(symbol: SymbolRecord, reference: string | null | undefined): MethodSummary | null {
  if (!reference) return null;
  const exact = symbol.methods.find(method => method.id === reference);
  if (exact) return exact;
  const named = symbol.methods.filter(method => method.name === reference);
  return named.length === 1 ? named[0] : null;
}

export function parseParam(raw: string, typed?: TypedParameter): ParsedParam {
  const annotations = typed?.annotations.join(" ") || (raw.match(/@(?:[\w$]+\.)*[\w$]+/g) ?? []).join(" ");
  const cleaned = raw
    .replace(/@\w+(\([^)]*\))?\s*/g, "")
    .replace(/\bfinal\s+/, "")
    .trim();
  const parts = cleaned.split(/\s+/);
  const fallbackName = parts.pop() ?? "";
  const name = typed?.name || fallbackName;
  const type = typed?.paramType || parts.join(" ");
  const annotationNames = new Set((annotations.match(/@(?:[\w$]+\.)*[\w$]+/g) ?? []).map(name => name.slice(1).split(".").pop()));
  const source = annotationNames.has("PathParam") || annotationNames.has("PathVariable")
    ? "path"
    : annotationNames.has("QueryParam") || annotationNames.has("RequestParam")
    ? "query"
    : annotationNames.has("HeaderParam") || annotationNames.has("RequestHeader")
    ? "header"
    : annotationNames.has("CookieParam") || annotationNames.has("CookieValue")
    ? "cookie"
    : "body";
  return { type, name, source };
}

export interface EntryPoint {
  key: string;
  symbol: SymbolRecord;
  method: MethodSummary;
  protocol: "REST" | "SOAP";
  title: string;
  bodyParam: ParsedParam | null;
  otherParams: ParsedParam[];
  bodySymbol: SymbolRecord | null;
  responseType: string;
  responseSymbol: SymbolRecord | null;
}

export function listEntryPoints(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex
): EntryPoint[] {
  if (idx.entryPoints) return idx.entryPoints;
  const out: EntryPoint[] = [];
  for (const sym of snapshot.symbols) {
    for (const m of sym.methods) {
      const isRest = !!(m.httpMethod || m.routePath);
      const isSoap = !!m.soapOperation;
      if (!isRest && !isSoap) continue;

      const params = m.parameters.map((raw, i) => parseParam(raw, m.typedParameters?.[i]));
      const bodyParam = params.find((p) => p.source === "body") ?? null;
      const otherParams = params.filter((p) => p !== bodyParam);

      out.push({
        key: m.id,
        symbol: sym,
        method: m,
        protocol: isRest ? "REST" : "SOAP",
        title: isRest
          ? `${m.httpMethods?.length ? m.httpMethods.join(" | ") : m.httpMethod ?? "HTTP"} ${m.routePaths?.length ? m.routePaths.join(" | ") : m.routePath ?? "/"}`
          : (m.soapOperation as string),
        bodyParam,
        otherParams,
        bodySymbol: bodyParam ? resolveType(idx, bodyParam.type, sym) : null,
        responseType: m.returnType,
        responseSymbol: resolveType(idx, m.returnType, sym),
      });
    }
  }
  idx.entryPoints = out.sort((a, b) => a.title.localeCompare(b.title));
  return idx.entryPoints;
}

/* ------------------------------ Contract tree ------------------------------ */

export interface FieldNode {
  name: string;
  type: string;
  required: boolean;
  maxLength: number | null;
  children: FieldNode[];
  enumDeclaredValues?: string[];
  enumSymbol?: SymbolRecord;
  enumLookup?: string | null;
  enumEvidence?: "type" | "conversion" | "name";
}

function splitEnumArgs(raw: string) {
  const parts: { text: string; quoted: boolean }[] = [];
  let current = "", quote = "", depth = 0, quoted = false;
  const push = () => { const text = current.trim(); if (text) parts.push({ text: quoted ? text.replace(/^["'](.*)["']$/s, "$1") : text, quoted }); current = ""; quoted = false; };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) { current += c; if (c === "\\") current += raw[++i] ?? ""; else if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") { quote = c; if (!current.trim()) quoted = true; current += c; continue; }
    if (c === "(" || c === "{") depth++;
    if (c === ")" || c === "}") depth--;
    if (c === "," && depth === 0) { push(); continue; }
    current += c;
  }
  push();
  return parts;
}

export interface EnumEntry { name: string; code: string | null; description: string | null; attributes: { name: string; value: string }[] }

const DESCRIPTION_FIELDS = ["descricao", "description", "nome", "label", "texto"];

/** Código = parâmetro que o próprio enum expõe como código (índice do parser); sem isso, primeiro numérico ou literal curto. */
export function enumEntries(symbol: SymbolRecord, lookupField?: string | null): EnumEntry[] {
  return symbol.fields.filter(field => field.fieldType === "enum_constant").map(field => {
    const args = field.enumArgs ? splitEnumArgs(field.enumArgs) : [];
    const names = field.enumArgNames ?? [];
    const looked = lookupField ? names.findIndex(n => n.toLowerCase() === lookupField.toLowerCase()) : -1;
    const declared = looked >= 0 ? args[looked] : field.enumCodeArg != null ? args[field.enumCodeArg] : undefined;
    const code = declared ?? args.find(a => !a.quoted && /^-?\d+$/.test(a.text)) ?? args.find(a => a.quoted && a.text.length <= 3) ?? args[0];
    const byName = args.find((a, i) => a !== code && DESCRIPTION_FIELDS.includes(names[i]?.toLowerCase()));
    const description = byName ?? args.find(a => a !== code && a.quoted && a.text.length > 0);
    const attributes = args.flatMap((a, i) => a === code || a === description ? [] : [{ name: names[i] ?? `arg${i + 1}`, value: a.text }]);
    return { name: field.name, code: code?.text ?? null, description: description?.text ?? null, attributes };
  });
}

export function enumValues(symbol: SymbolRecord, lookupField?: string | null) {
  return enumEntries(symbol, lookupField).map(e => [e.code, e.name, e.description].filter(Boolean).join(" · "));
}

export function enumValuesForType(type: string, owner: SymbolRecord, resolved: SymbolRecord | null): string[] | undefined {
  if (resolved?.kind !== "Enum") return undefined;
  const declared = type.trim().match(/<([^<>]+)>/)?.[1].split(",").pop()?.trim() ?? type.trim().replace(/\[\]$/, "");
  const qualified = `${resolved.packageName ? `${resolved.packageName}.` : ""}${resolved.name}`;
  const confirmed = declared === qualified || (!declared.includes(".") && (
    owner.imports.includes(qualified) || (resolved.projectId === owner.projectId && resolved.packageName === owner.packageName)
  ));
  return confirmed ? enumValues(resolved) : undefined;
}

const enumsByBaseName = new WeakMap<SymbolIndex, Map<string, SymbolRecord[]>>();
const enumKey = (name: string) => name.toLowerCase().replace(/^enum/, "").replace(/enum$/, "").replace(/^tipo/, "");
const CODE_TYPE = /^(?:Integer|Long|Short|Byte|Character|String|int|long|short|byte|char)$/;

// ponytail: DTOs legados guardam o código do enum em Integer/String; associa por nome (tipoFranquia -> FranquiaEnum). Só aceita correspondência única.
function enumByFieldName(idx: SymbolIndex, owner: SymbolRecord, field: { name: string; fieldType: string }): SymbolRecord | undefined {
  if (!CODE_TYPE.test(field.fieldType.trim())) return undefined;
  let map = enumsByBaseName.get(idx);
  if (!map) {
    map = new Map();
    for (const list of idx.byName.values()) for (const sym of list) if (sym.kind === "Enum") {
      const key = enumKey(sym.name);
      map.set(key, [...(map.get(key) ?? []), sym]);
    }
    enumsByBaseName.set(idx, map);
  }
  const visible = idx.visibleProjects.get(owner.projectId) ?? new Set([owner.projectId]);
  const found = (map.get(enumKey(field.name)) ?? []).filter(sym => visible.has(sym.projectId));
  return found.length === 1 ? found[0] : undefined;
}

interface EnumLink { symbol: SymbolRecord; via: string | null }
const enumLinksCache = new WeakMap<SymbolIndex, Map<string, EnumLink[]>>();
const LOOKUP_METHOD = /^(?:obterPor|buscarPor|encontrarPor|findBy|getBy|from|by|of|parse)([A-Z]\w*)$/;
const GETTER_CHAIN = /^(?:this\.)?([a-z_]\w*)((?:\s*\.\s*(?:get|is)[A-Z]\w*\(\s*\))+)$/;
const lowerFirst = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);

/**
 * Vínculos provados pelo código: `Enum.obterPorId(req.getProprietario().getTipo())` e
 * `Enum.X.getId().equals(req.getTipo())` ligam o campo `tipo` da classe do DTO ao enum.
 * A cadeia de getters é resolvida a partir de um parâmetro ou campo tipado; sem isso, nada é ligado.
 */
function enumLinks(idx: SymbolIndex): Map<string, EnumLink[]> {
  const cached = enumLinksCache.get(idx);
  if (cached) return cached;
  const links = new Map<string, EnumLink[]>();
  for (const sym of idx.byId.values()) for (const method of sym.methods) for (const call of method.calls ?? []) {
    const qualifier = call.qualifier ?? "";
    if (!/^[A-Z]/.test(qualifier) || !call.arguments?.length) continue;
    const [head, ...rest] = qualifier.split(".");
    const isEquals = rest.length > 0 && (call.methodName === "equals" || call.methodName === "equalsIgnoreCase");
    if (rest.length > 0 && !isEquals) continue;
    const enumSymbol = resolveType(idx, head, sym);
    if (enumSymbol?.kind !== "Enum") continue;
    const via = isEquals ? /^(?:get|is)(\w+)\(\s*\)$/.exec(rest[rest.length - 1])?.[1] : LOOKUP_METHOD.exec(call.methodName)?.[1];
    for (const raw of isEquals ? call.arguments.slice(0, 1) : call.arguments) {
      const arg = raw.trim().replace(/^String\.valueOf\((.*)\)$/s, "$1").replace(/\.(?:toString|trim)\(\)$/, "");
      const chain = GETTER_CHAIN.exec(arg);
      if (!chain) continue;
      const hops = [...chain[2].matchAll(/\.\s*((?:get|is)[A-Z]\w*)\(/g)].map(match => match[1]);
      const type = method.typedParameters?.find(p => p.name === chain[1])?.paramType ?? sym.fields.find(f => f.name === chain[1])?.fieldType;
      let current = type ? resolveType(idx, type, sym) : null;
      for (const hop of hops.slice(0, -1)) {
        const getter = current?.methods.find(m => m.name === hop && m.parameters.length === 0);
        current = current && getter ? resolveType(idx, getter.returnType, current) : null;
      }
      const fieldName = lowerFirst(hops[hops.length - 1].replace(/^(?:get|is)/, "")).toLowerCase();
      const field = current?.fields.find(f => f.name.toLowerCase() === fieldName);
      if (!current || !field) continue;
      const key = `${current.id}#${field.name}`;
      const list = links.get(key) ?? [];
      if (!list.some(link => link.symbol === enumSymbol)) links.set(key, [...list, { symbol: enumSymbol, via: via ? lowerFirst(via) : null }]);
    }
  }
  enumLinksCache.set(idx, links);
  return links;
}

/** Atributo do enum que o código usa para buscar o valor deste campo (obterPorId -> id), se provado. */
export function enumLookupField(idx: SymbolIndex, owner: SymbolRecord, fieldName: string): string | null {
  const proven = enumLinks(idx).get(`${owner.id}#${fieldName}`);
  return proven?.length === 1 ? proven[0].via : null;
}

/** Enum de um campo: pelo tipo declarado (confirmado) ou, para códigos Integer/String, pelo nome. */
export function enumSymbolForField(idx: SymbolIndex, owner: SymbolRecord, field: { name: string; fieldType: string }): SymbolRecord | null {
  const child = resolveType(idx, field.fieldType, owner);
  if (child) return enumValuesForType(field.fieldType, owner, child) ? child : null;
  if (!CODE_TYPE.test(field.fieldType.trim())) return null;
  const proven = enumLinks(idx).get(`${owner.id}#${field.name}`);
  return (proven?.length === 1 ? proven[0].symbol : undefined) ?? enumByFieldName(idx, owner, field) ?? null;
}

export function buildFieldTree(
  idx: SymbolIndex,
  sym: SymbolRecord,
  depth = 3,
  seen: Set<string> = new Set()
): FieldNode[] {
  if (depth <= 0 || seen.has(sym.id)) return [];
  const nextSeen = new Set(seen).add(sym.id);
  return sym.fields.map((f) => {
    const child = resolveType(idx, f.fieldType, sym);
    const enumSymbol = enumSymbolForField(idx, sym, f);
    const enumLookup = enumSymbol ? enumLookupField(idx, sym, f.name) : null;
    const conversion = enumSymbol && enumLinks(idx).get(`${sym.id}#${f.name}`);
    return {
      name: f.name,
      type: f.fieldType,
      required: f.required,
      maxLength: f.maxLength,
      ...(enumSymbol && {
        enumDeclaredValues: enumValues(enumSymbol, enumLookup),
        enumSymbol,
        enumLookup,
        enumEvidence: child === enumSymbol ? "type" : conversion && conversion.length === 1 ? "conversion" : "name",
      }),
      children: child && child.kind !== "Enum" ? buildFieldTree(idx, child, depth - 1, nextSeen) : [],
    };
  });
}

/** Campos com enum em qualquer profundidade, com o caminho como nome (ex.: alteracao.cobertura.tipoFranquia). */
export function flattenEnumFields(fields: FieldNode[], prefix = ""): FieldNode[] {
  return fields.flatMap(field => {
    const path = prefix ? `${prefix}.${field.name}` : field.name;
    return [...(field.enumDeclaredValues ? [{ ...field, name: path, children: [] }] : []), ...flattenEnumFields(field.children, path)];
  });
}

/** Campos diretos mais os enums aninhados, sem repetir. */
export function fieldsWithNestedEnums(fields: FieldNode[]): FieldNode[] {
  const nested = flattenEnumFields(fields).filter(field => field.name.includes("."));
  return [...fields, ...nested];
}

/* ------------------------------ Sequence model ----------------------------- */

export type ParticipantKind = "actor" | "class" | "cics" | "db";

export interface SeqParticipant {
  id: string;
  label: string;
  sub: string;
  kind: ParticipantKind;
  accent: string;
  symbolId?: string;
  symbolKind?: string;
  stereotype?: Stereotype;
}

export type SeqStepKind = "call" | "error" | "sql" | "return";

export interface SeqStep {
  n: number;
  from: string;
  to: string;
  kind: SeqStepKind;
  label: string;
  detail?: string;
  condition?: string;
  symbolId?: string;
  methodName?: string;
}

export interface Sequence {
  rootSymbol: SymbolRecord | null;
  rootMethod: MethodSummary | null;
  participants: SeqParticipant[];
  steps: SeqStep[];
  truncated: boolean;
}

const MAX_STEPS = 40;
const MAX_DEPTH = 4;

const ACCENT_BY_STEREOTYPE: Record<Stereotype, string> = {
  REST: "jade",
  SOAP: "sky",
  SERVICE: "violet",
  CICS: "orange",
  DB: "teal",
  PAYLOAD: "amber",
  ERROR: "rose",
  CLASS: "sky",
};

export function buildSequence(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string | null,
  methodName: string | null
): Sequence {
  const empty: Sequence = {
    rootSymbol: null,
    rootMethod: null,
    participants: [],
    steps: [],
    truncated: false,
  };
  const root = (symbolId ? idx.byId.get(symbolId) : null) ?? snapshot.symbols[0];
  if (!root) return empty;

  const rootMethod = methodName ? findMethodByReference(root, methodName) :
    root.methods.find((m) => m.httpMethod || m.soapOperation) ?? root.methods[0] ?? null;
  if (!rootMethod) return { ...empty, rootSymbol: root };

  const participants = new Map<string, SeqParticipant>();
  const steps: Omit<SeqStep, "n">[] = [];
  let truncated = false;

  const entrySub = rootMethod.httpMethod
    ? `${rootMethod.httpMethods?.length ? rootMethod.httpMethods.join(" | ") : rootMethod.httpMethod} ${rootMethod.routePath ?? "/"}`
    : rootMethod.soapOperation
    ? `SOAP ${rootMethod.soapOperation}`
    : "invocacao direta";
  participants.set("actor", {
    id: "actor",
    label: "Chamador",
    sub: entrySub,
    kind: "actor",
    accent: "amber",
  });

  const ensureClass = (sym: SymbolRecord) => {
    if (participants.has(sym.id)) return;
    const kind: ParticipantKind =
      sym.stereotype === "CICS" ? "cics" : sym.stereotype === "DB" ? "db" : "class";
    participants.set(sym.id, {
      id: sym.id,
      label: sym.name,
      sub: sym.projectName,
      kind,
      accent: ACCENT_BY_STEREOTYPE[sym.stereotype] ?? "sky",
      symbolId: sym.id,
      symbolKind: sym.kind,
      stereotype: sym.stereotype,
    });
  };
  const ensureTable = (table: string) => {
    const id = `table::${table}`;
    if (!participants.has(id)) {
      participants.set(id, {
        id,
        label: table,
        sub: "tabela SQL",
        kind: "db",
        accent: "teal",
      });
    }
    return id;
  };

  ensureClass(root);
  steps.push({
    from: "actor",
    to: root.id,
    kind: "call",
    label: `${rootMethod.name}()`,
    detail: rootMethod.parameters.length
      ? rootMethod.parameters.map((p, i) => parseParam(p, rootMethod.typedParameters?.[i]).type).join(", ")
      : undefined,
    symbolId: root.id,
    methodName: rootMethod.id,
  });

  const visit = (
    sym: SymbolRecord,
    method: MethodSummary,
    depth: number,
    stack: Set<string>
  ) => {
    type Item =
      | { line: number; t: "call"; call: MethodSummary["calls"][number] }
      | { line: number; t: "throw"; thr: MethodSummary["throws"][number] }
      | { line: number; t: "sql"; table: string };

    const sqlItems = method.sqlTables.map((table) => {
      const match = method.sqlQueries?.find(q =>
        q.text.match(/[\w.$]+/g)?.some(token => token.toLowerCase() === table.toLowerCase())
      );
      return { line: match?.line ?? Number.MAX_SAFE_INTEGER, t: "sql" as const, table, located: !!match };
    });
    const items: (Item & { located?: boolean })[] = [
      ...method.calls.map((call) => ({ line: call.line, t: "call" as const, call })),
      ...method.throws.map((thr) => ({ line: thr.line, t: "throw" as const, thr })),
      ...sqlItems,
    ].sort((a, b) => a.line - b.line);

    for (const item of items) {
      if (steps.length >= MAX_STEPS) {
        truncated = true;
        return;
      }

      if (item.t === "call") {
        const edge = resolveCallTarget(snapshot, idx, sym, method, item.call);
        if (!edge) {
          steps.push({from: sym.id, to: sym.id, kind: "call", label: `${item.call.qualifier ? item.call.qualifier + "." : ""}${item.call.methodName}() · destino não confirmado`, detail: item.call.arguments?.join(", ") || "Chamada no código; destino não resolvido", condition: item.call.condition ?? undefined, symbolId: sym.id, methodName: method.id});
          continue;
        }
        const target = idx.byId.get(edge.targetId);
        if (!target) continue;
        const targetMethod = findMethodByReference(target, edge.targetCallableId ?? item.call.methodName);
        ensureClass(target);
        steps.push({
          from: sym.id,
          to: target.id,
          kind: "call",
          label: `${item.call.methodName}()`,
          detail: item.call.arguments?.join(", ") || (item.call.argLiterals[0] ? `"${item.call.argLiterals[0]}"` : undefined),
          condition: item.call.condition ?? undefined,
          symbolId: target.id,
          methodName: targetMethod?.id,
        });
        const key = targetMethod?.id ?? `${target.id}#${item.call.methodName}`;
        if (targetMethod && (depth >= MAX_DEPTH || stack.has(key))) truncated = true;
        if (targetMethod && depth < MAX_DEPTH && !stack.has(key)) {
          const nextStack = new Set(stack).add(key);
          visit(target, targetMethod, depth + 1, nextStack);
        }
      } else if (item.t === "throw") {
        steps.push({
          from: sym.id,
          to: sym.id,
          kind: "error",
          label: `lanca ${item.thr.exceptionType}`,
          condition: item.thr.condition ?? undefined,
          symbolId: sym.id,
          methodName: method.id,
        });
      } else {
        steps.push({
          from: sym.id,
          to: ensureTable(item.table),
          kind: "sql",
          label: "referência SQL",
          detail: item.located ? `Literal na linha ${item.line}; execução não verificada` : "Posição da referência não identificada",
          symbolId: sym.id,
          methodName: method.id,
        });
      }
    }
  };

  visit(root, rootMethod, 0, new Set([rootMethod.id]));

  const ret = rootMethod.returnType;
  steps.push({
    from: root.id,
    to: "actor",
    kind: "return",
    label: ret && ret !== "void" ? `retorno declarado: ${simpleType(ret)}` : "retorno declarado: void",
  });

  const order = (p: SeqParticipant) =>
    p.kind === "actor" ? 0 : p.kind === "class" ? 1 : p.kind === "cics" ? 2 : 3;
  const list = [...participants.values()]
    .map((p, i) => ({ p, i }))
    .sort((a, b) => order(a.p) - order(b.p) || a.i - b.i)
    .map((x) => x.p);

  return {
    rootSymbol: root,
    rootMethod,
    participants: list,
    steps: steps.map((s, i) => ({ ...s, n: i + 1 })),
    truncated,
  };
}

/* ------------------------------- Layers model ------------------------------ */

export type LayerKey = "entry" | "service" | "integration" | "data" | "support";

export const LAYERS: { key: LayerKey; label: string; hint: string }[] = [
  { key: "entry", label: "Entrada", hint: "REST e SOAP" },
  { key: "service", label: "Serviço", hint: "Regras e orquestração" },
  { key: "integration", label: "Integração", hint: "Mainframe e sistemas externos" },
  { key: "data", label: "Dados", hint: "Acesso a banco" },
  { key: "support", label: "Apoio", hint: "Modelos, erros e utilitários" },
];

export function layerOf(stereotype: Stereotype): LayerKey {
  switch (stereotype) {
    case "REST":
    case "SOAP":
      return "entry";
    case "SERVICE":
      return "service";
    case "CICS":
      return "integration";
    case "DB":
      return "data";
    default:
      return "support";
  }
}

/* ------------------------- Relations & Impact queries ---------------------- */

export interface SymbolRelation {
  symbol: SymbolRecord;
  edgeKind: string;
  confirmed: boolean;
  count: number;
  labels: string[];
}

function groupEdges(
  edges: EdgeRecord[],
  pickId: (e: EdgeRecord) => string,
  idx: SymbolIndex
): SymbolRelation[] {
  const map = new Map<
    string,
    { symbol: SymbolRecord; edgeKind: string; confirmed: boolean; count: number; labels: string[] }
  >();

  for (const e of edges) {
    const id = pickId(e);
    const sym = idx.byId.get(id);
    if (!sym) continue;
    const confirmed = e.edgeKind === "IMPLEMENTS" || e.edgeKind === "EXTENDS" || e.edgeKind === "THROWS";
    const relationKey = `${id}::${e.edgeKind}`;
    const existing = map.get(relationKey);
    const label = e.label ?? e.edgeKind;
    if (existing) {
      existing.count += 1;
      if (confirmed) existing.confirmed = true;
      if (!existing.labels.includes(label)) existing.labels.push(label);
    } else {
      map.set(relationKey, {
        symbol: sym,
        edgeKind: e.edgeKind,
        confirmed,
        count: 1,
        labels: [label],
      });
    }
  }

  return [...map.values()].sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.count - a.count);
}

export function getSymbolCallers(
  _snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string
): SymbolRelation[] {
  const incoming = (idx.edgesByTarget.get(symbolId) ?? []).filter(e => e.sourceId !== symbolId);
  return groupEdges(incoming, (e) => e.sourceId, idx);
}

export function getSymbolDependencies(
  _snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string
): SymbolRelation[] {
  const outgoing = (idx.edgesBySource.get(symbolId) ?? []).filter(e => e.targetId !== symbolId);
  return groupEdges(outgoing, (e) => e.targetId, idx);
}

export function getEndpointsUsingSymbol(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string
): EntryPoint[] {
  const reachable = new Set<string>();
  const queue: string[] = [];
  const target = idx.byId.get(symbolId);
  for (const method of target?.methods ?? []) { const key = symbolId + "#" + method.id; reachable.add(key); queue.push(key); }
  if (!idx.incomingCalls) {
    const incoming = new Map<string, string[]>();
    for (const owner of snapshot.symbols) for (const method of owner.methods) for (const call of method.calls) {
      const edge = resolveCallTarget(snapshot, idx, owner, method, call);
      if (!edge) continue;
      const targetSymbol = idx.byId.get(edge.targetId);
      const targetMethod = targetSymbol ? findMethodByReference(targetSymbol, edge.targetCallableId ?? edge.targetMethod) : null;
      if (!targetMethod) continue;
      const key = edge.targetId + "#" + targetMethod.id;
      const parents = incoming.get(key) ?? [];
      parents.push(owner.id + "#" + method.id);
      incoming.set(key, parents);
    }
    idx.incomingCalls = incoming;
  }
  for (let i = 0; i < queue.length; i++) for (const parent of idx.incomingCalls.get(queue[i]) ?? []) {
    if (!reachable.has(parent)) { reachable.add(parent); queue.push(parent); }
  }
  return listEntryPoints(snapshot, idx).filter(ep => ep.symbol.id === symbolId || reachable.has(ep.symbol.id + "#" + ep.method.id));
}

/* --------------------- Expandable Execution Flow Tree ---------------------- */

export interface FlowTreeNode {
  id: string;
  symbol: SymbolRecord;
  method: MethodSummary | null;
  argHint?: string;
  confirmed: boolean;
  sqlTables: string[];
  throws: ThrownExceptionSite[];
  children: FlowTreeNode[];
  condition?: string | null;
  arguments?: string[];
  callSite?: MethodSummary["calls"][number];
  unresolvedCalls: MethodSummary["calls"];
  limited: boolean;
}

type FlowCall = MethodSummary["calls"][number];
type FlowCondition = NonNullable<MethodSummary["conditions"]>[number];
type FlowReturn = NonNullable<MethodSummary["returnSites"]>[number];

export type FlowMethodEvent =
  | { kind: "condition"; line: number; condition: FlowCondition }
  | { kind: "call"; line: number; call: FlowCall; targets: FlowTreeNode[]; unresolved: boolean }
  | { kind: "sql"; line: number; text: string }
  | { kind: "throw"; line: number; exception: ThrownExceptionSite }
  | { kind: "return"; line: number; outcome: FlowReturn };

export const isDeclaredThrow = (site: ThrownExceptionSite) => site.condition === "declarada na assinatura throws";

export function flowMethodEvents(node: FlowTreeNode): FlowMethodEvent[] {
  const method = node.method;
  if (!method) return [];
  const targetsByCall = new Map<FlowCall, FlowTreeNode[]>();
  for (const child of node.children) {
    if (!child.callSite) continue;
    const targets = targetsByCall.get(child.callSite) ?? [];
    targets.push(child);
    targetsByCall.set(child.callSite, targets);
  }
  const unresolved = new Set(node.unresolvedCalls);
  const events: FlowMethodEvent[] = [
    ...(method.conditions ?? []).map(condition => ({ kind: "condition" as const, line: condition.line, condition })),
    ...method.calls.map(call => ({ kind: "call" as const, line: call.line, call, targets: targetsByCall.get(call) ?? [], unresolved: unresolved.has(call) })),
    ...(method.sqlQueries ?? []).map(query => ({ kind: "sql" as const, line: query.line, text: query.text })),
    ...node.throws.filter(exception => !isDeclaredThrow(exception)).map(exception => ({ kind: "throw" as const, line: exception.line, exception })),
    ...(method.returnSites ?? []).map(outcome => ({ kind: "return" as const, line: outcome.line, outcome })),
  ];
  return events.sort((a, b) => a.line - b.line);
}

export function flowCallText(call: FlowCall) {
  const receiver = call.qualifier ?? "";
  if (call.callKind === "method_ref") return `${receiver || "this"}::${call.methodName}`;
  const target = call.callKind === "constructor" ? `new ${receiver || call.methodName}`
    : receiver ? `${receiver}.${call.methodName}` : call.methodName;
  return `${target}(${call.arguments?.join(", ") ?? "…"})`;
}

import type { FlowInstruction, ThrownExceptionSite } from "../types/grapho";

type DecisionInstruction = Extract<FlowInstruction, { kind: "decision" }>;

function indexedGuardPath(conditions: FlowCondition[], line: number, guard: string) {
  const path: { condition: string; line: number; yes: boolean }[] = [];
  const candidates = conditions.filter(item => item.kind === "if_statement" && item.line <= line).reverse();
  let remaining = guard;
  let latestLine = line;
  while (remaining) {
    const candidatesAtLevel = candidates.filter(item => item.line <= latestLine);
    const branches = candidatesAtLevel.flatMap(item => [
      { item, yes: true, text: item.text },
      { item, yes: false, text: `!(${item.text})` },
    ]);
    const match = branches.find(branch => remaining === branch.text
      || (remaining.startsWith("(") && remaining.endsWith(`) && (${branch.text})`)));
    if (!match) {
      path.push({ condition: remaining, line, yes: true });
      break;
    }
    path.push({ condition: match.item.text, line: match.item.line, yes: match.yes });
    latestLine = match.item.line;
    remaining = remaining === match.text ? "" : remaining.slice(1, -`) && (${match.text})`.length);
  }
  return path.reverse();
}

/** Old indexes record guards on events, without a statement tree. Preserve that provenance. */
export function methodControlFlow(node: FlowTreeNode): FlowInstruction[] {
  const method = node.method;
  if (!method) return [];
  if (method.controlFlow) return method.controlFlow;
  const instructions: FlowInstruction[] = [];
  const decisions = new WeakMap<FlowInstruction[], Map<string, DecisionInstruction>>();
  const callIndexes = new Map(method.calls.map((call, index) => [call, index]));
  const throwIndexes = new Map(method.throws.map((site, index) => [site, index]));
  const returnIndexes = new Map(method.returnSites?.map((site, index) => [site, index]));
  for (const event of flowMethodEvents(node)) {
    let instruction: FlowInstruction;
    let guard: string | null | undefined;
    switch (event.kind) {
      case "call":
        instruction = { kind: "call", index: callIndexes.get(event.call)! };
        guard = event.call.condition;
        break;
      case "throw":
        instruction = { kind: "throw", index: throwIndexes.get(event.exception)! };
        guard = event.exception.condition;
        break;
      case "return":
        instruction = { kind: "return", index: returnIndexes.get(event.outcome)! };
        guard = event.outcome.condition;
        break;
      default:
        continue;
    }
    let container = instructions;
    for (const item of guard ? indexedGuardPath(method.conditions ?? [], event.line, guard) : []) {
      const known = decisions.get(container) ?? new Map<string, DecisionInstruction>();
      decisions.set(container, known);
      const key = JSON.stringify([item.line, item.condition]);
      let decision = known.get(key);
      if (!decision) {
        decision = { kind: "decision", condition: item.condition, line: item.line, whenTrue: [], whenFalse: [] };
        container.push(decision);
        known.set(key, decision);
      }
      container = item.yes ? decision.whenTrue : decision.whenFalse;
    }
    container.push(instruction);
  }
  return instructions;
}

/** Keep calls that represent behavior across application methods. Source details retain every call. */
export function visibleControlFlow(node: FlowTreeNode, index: SymbolIndex | null = null): FlowInstruction[] {
  const method = node.method;
  if (!method) return [];
  const destinations = new Map<FlowCall, FlowTreeNode[]>();
  for (const child of node.children) {
    if (!child.callSite) continue;
    const targets = destinations.get(child.callSite) ?? [];
    targets.push(child);
    destinations.set(child.callSite, targets);
  }
  const keepCall = (call: FlowCall) => {
    if (call.isNoise || call.callKind === "method_ref" || call.callKind === "constructor") return false;
    const targets = destinations.get(call) ?? [];
    if (!call.methodName) return false;
    if (method.conditions?.some(fact => fact.line === call.line && fact.text.includes(flowCallText(call)))) return false;
    const receiver = index && call.qualifier && node.symbol.fields.find(field => field.name === call.qualifier);
    const declared = index && receiver ? resolveType(index, receiver.fieldType, node.symbol) : null;
    const repository = (symbol: SymbolRecord) => /(?:Repository|Dao)$/i.test(symbol.name);
    if (declared && repository(declared)) return true;
    if (/^(?:get|set|is|has)[A-Z]|^(?:equals|hashCode|toString)$/.test(call.methodName)) {
      return targets.some(target => repository(target.symbol));
    }
    if (declared && layerOf(declared.stereotype) === "data") return true;
    return targets.some(target => {
      const layer = layerOf(target.symbol.stereotype);
      if (layer === "data" || layer === "integration") return true;
      return target.symbol.kind !== "Enum" && (!!target.method || layer === "service");
    });
  };
  const compact = (instructions: FlowInstruction[]): FlowInstruction[] => instructions.flatMap<FlowInstruction>(instruction => {
    if (instruction.kind === "call") {
      const call = method.calls[instruction.index];
      return call && keepCall(call) ? [instruction] : [];
    }
    if (instruction.kind !== "decision") return [instruction];
    const whenTrue = compact(instruction.whenTrue);
    const whenFalse = compact(instruction.whenFalse);
    if (![...whenTrue, ...whenFalse].some(step => step.kind !== "inspect")) return [];
    const bareNegation = /^\(?\s*!\s*([A-Za-z_$][\w$]*)\s*\)?$/.exec(instruction.condition);
    return [bareNegation
      ? { ...instruction, condition: bareNegation[1], whenTrue: whenFalse, whenFalse: whenTrue }
      : { ...instruction, whenTrue, whenFalse }];
  });
  return compact(methodControlFlow(node));
}

type FlowBranch = "yes" | "no";
type ControlNode = { id: string; instruction: FlowInstruction };
type ControlTail = { id: string; branch?: FlowBranch; label?: FlowBranch; uncertain?: boolean };
type ControlEdge = { source: string; target: string; branch?: FlowBranch; label?: FlowBranch; uncertain?: boolean };

export function connectControlFlow(entry: string, instructions: FlowInstruction[], legacy = false) {
  const nodes: ControlNode[] = [];
  const edges: ControlEdge[] = [];
  const returns: { index: number; from: ControlTail[] }[] = [];
  const addNode = (instruction: ControlNode["instruction"], from: ControlTail[]) => {
    const id = `${entry}::control::${nodes.length}`;
    nodes.push({ id, instruction });
    edges.push(...from.map(tail => ({
      source: tail.id, target: id, branch: tail.branch, label: tail.label,
      uncertain: tail.uncertain || legacy,
    })));
    return id;
  };
  const walk = (steps: FlowInstruction[], start: ControlTail[], branch?: FlowBranch): ControlTail[] => {
    let next = start;
    for (const instruction of steps) {
      if (!next.length) break;
      if (instruction.kind === "inspect") {
        next = next.map(tail => ({ ...tail, uncertain: true }));
        continue;
      }
      if (instruction.kind === "return") {
        returns.push({ index: instruction.index, from: next });
        next = [];
        break;
      }
      const id = addNode(instruction, next);
      switch (instruction.kind) {
        case "decision":
          next = [
            ...walk(instruction.whenTrue, [{ id, branch: "yes", label: "yes" }], "yes"),
            ...walk(instruction.whenFalse, [{ id, branch: "no", label: "no" }], "no"),
          ];
          if (next.length === 1) next[0].branch = branch ?? next[0].branch;
          break;
        case "throw":
          next = [];
          break;
        default:
          next = [{ id, branch }];
      }
    }
    return next;
  };
  const continues = walk(instructions, [{ id: entry }]);
  return { nodes, edges, returns, continues };
}

export function buildFlowTree(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string | null,
  methodName: string | null
): FlowTreeNode | null {
  const root = (symbolId ? idx.byId.get(symbolId) : null) ?? snapshot.symbols[0];
  if (!root) return null;

  const rootMethod = methodName ? findMethodByReference(root, methodName) :
    root.methods.find((m) => m.httpMethod || m.soapOperation) ?? root.methods[0] ?? null;

  let nodeCount = 0;
  const maxNodes = 100;

  const buildNode = (
    sym: SymbolRecord,
    method: MethodSummary | null,
    argHint: string | undefined,
    confirmed: boolean,
    depth: number,
    stack: Set<string>,
    path: string,
    callSite?: MethodSummary["calls"][number]
  ): FlowTreeNode => {
    nodeCount += 1;
    const nodeId = path;
    const unresolvedCalls: MethodSummary["calls"] = [];
    let limited = depth >= 4 && !!method?.calls.length;
    const children: FlowTreeNode[] = [];

    if (depth < 4 && method) {
      const relevantCalls = method.calls;
      for (const [callIndex, call] of relevantCalls.entries()) {
        const edge = resolveCallTarget(snapshot, idx, sym, method, call);
        if (!edge) {
          unresolvedCalls.push(call);
          const candidates = possibleDispatchTargets(snapshot, idx, sym, method, call);
          for (const candidate of candidates) {
            if (nodeCount >= maxNodes) { limited = true; break; }
            const candidateMethod = findMethodByReference(candidate, call.methodName);
            const key = candidateMethod?.id ?? `${candidate.id}#${call.methodName}`;
            if (stack.has(key)) { limited = true; continue; }
            children.push(buildNode(candidate, candidateMethod, call.argLiterals[0], false,
              depth + 1, new Set(stack).add(key), `${path}/${call.line}:${callIndex}:${candidate.id}`, call));
          }
          continue;
        }
        const target = idx.byId.get(edge.targetId);
        if (!target) continue;
        if (nodeCount >= maxNodes) { limited = true; continue; }
        const tMethod = findMethodByReference(target, edge.targetCallableId ?? call.methodName);
        const key = tMethod?.id ?? `${target.id}#${call.methodName}`;
        if (stack.has(key)) { limited = true; continue; }
        const nextStack = new Set(stack).add(key);
        children.push(
          buildNode(
            target,
            tMethod,
            call.argLiterals[0],
            confirmed,
            depth + 1,
            nextStack,
            `${path}/${call.line}:${callIndex}:${target.id}`,
            call
          )
        );
      }
    }

    return {
      id: nodeId,
      symbol: sym,
      method,
      argHint,
      confirmed,
      sqlTables: method?.sqlTables ?? [],
      throws: method?.throws ?? [],
      children,
      unresolvedCalls,
      condition: callSite?.condition,
      arguments: callSite?.arguments,
      callSite,
      limited,
    };
  };

  return buildNode(
    root,
    rootMethod,
    undefined,
    true,
    0,
    new Set([rootMethod?.id ?? `${root.id}#class`]),
    `${root.id}#${rootMethod?.id ?? "class"}`
  );
}

/** Resolve only a unique statically-resolved receiver; runtime-dependent dispatch remains candidate. */
export function resolveCallTarget(
  snapshot: EnvironmentSnapshot, idx: SymbolIndex, owner: SymbolRecord,
  method: MethodSummary, call: MethodSummary["calls"][number],
  candidates = idx.callsByMethod.get(`${method.id}->${call.methodName}`)
    ?? idx.callsByMethod.get(`${owner.id}#${method.name}->${call.methodName}`)
    ?? []
): EdgeRecord | null {
  if (snapshot.occurrences && snapshot.occurrences.length > 0) {
    const occ = idx.occurrencesBySourceLine.get(`${owner.id}:${call.line}`)?.find(o =>
      o.sourceSymbolId === owner.id
      && (o.sourceCallableId ? o.sourceCallableId === method.id : findMethodByReference(owner, o.sourceMethod)?.id === method.id)
      && o.line === call.line
      && (o.targetName === call.methodName || call.argLiterals.includes(o.targetName))
    );
    if (occ) {
      if (occ.resolutionState !== "resolved_statically" || occ.candidateSymbolIds.length !== 1) {
        return null;
      }
      const targetSymId = occ.candidateSymbolIds[0];
      const targetCallId = occ.candidateCallableIds[0] ?? null;
      const direct = idx.edgesBySource.get(owner.id)?.find(e =>
        e.sourceId === owner.id
        && e.targetId === targetSymId
        && (e.sourceCallableId ? e.sourceCallableId === method.id : findMethodByReference(owner, e.sourceMethod)?.id === method.id)
        && (!targetCallId || !e.targetCallableId || e.targetCallableId === targetCallId)
        && !e.runtimeDependent
      );
      return direct ?? null;
    }
  }

  const qualifier = call.qualifier?.replace(/^this\./, "");
  const localType = method.localVariables?.find(v => v.name === qualifier)?.declaredType;
  const declaredType = !qualifier || qualifier === "this" ? owner.name
    : localType
      ?? owner.fields.find(f => f.name === qualifier)?.fieldType
      ?? method.parameters.map((p, i) => parseParam(p, method.typedParameters?.[i])).find(p => p.name === qualifier)?.type
      ?? qualifier;
  const declared = resolveType(idx, declaredType, owner);
  if (!declared) return null;
  const matches = candidates.filter(e => BEHAVIORAL_EDGE_KINDS.has(e.edgeKind) && e.sourceId === owner.id
    && (e.sourceCallableId ? e.sourceCallableId === method.id : findMethodByReference(owner, e.sourceMethod)?.id === method.id)
    && e.targetMethod === call.methodName && e.targetId === declared.id
    && !e.runtimeDependent);
  if (matches.length !== 1) return null;
  if (declared.kind.toLowerCase() === "interface") return null;
  return matches[0];
}

/** Candidates for an interface/polymorphic/config-wired receiver are possible dispatch targets, never proven runtime calls. */
export function possibleDispatchTargets(
  snapshot: EnvironmentSnapshot, idx: SymbolIndex, owner: SymbolRecord,
  method: MethodSummary, call: MethodSummary["calls"][number]
): SymbolRecord[] {
  if (snapshot.occurrences && snapshot.occurrences.length > 0) {
    const occ = idx.occurrencesBySourceLine.get(`${owner.id}:${call.line}`)?.find(o =>
      o.sourceSymbolId === owner.id
      && (o.sourceCallableId ? o.sourceCallableId === method.id : findMethodByReference(owner, o.sourceMethod)?.id === method.id)
      && o.line === call.line
      && (o.targetName === call.methodName || call.argLiterals.includes(o.targetName))
    );
    if (occ && occ.candidateSymbolIds.length > 0) {
      const seen = new Set<string>();
      const out: SymbolRecord[] = [];
      for (const cid of occ.candidateSymbolIds) {
        if (seen.has(cid)) continue;
        seen.add(cid);
        const sym = idx.byId.get(cid);
        if (sym) out.push(sym);
      }
      return out;
    }
  }

  const qualifier = call.qualifier?.replace(/^this\./, "");
  if (!qualifier || qualifier === "this") return [];
  const type = method.localVariables?.find(v => v.name === qualifier)?.declaredType
    ?? owner.fields.find(f => f.name === qualifier)?.fieldType
    ?? method.parameters.map((p, i) => parseParam(p, method.typedParameters?.[i])).find(p => p.name === qualifier)?.type;
  if (!type) return [];
  const contract = resolveType(idx, type, owner);
  if (!contract || contract.kind.toLowerCase() !== "interface") return [];
  const implementationIds = new Set(idx.implementationsByInterface.get(contract.id) ?? []);
  return [...implementationIds].map(id => idx.byId.get(id)).filter((candidate): candidate is SymbolRecord =>
    !!candidate && candidate.methods.filter(m => m.name === call.methodName).length >= 1
    && (idx.callsByMethod.get(`${owner.id}#${method.name}->${call.methodName}`) ?? []).some(e => e.targetId === candidate.id)
  );
}

/** Declared inheritance is separate from injection and method calls. */
export function structuralEdges(snapshot: EnvironmentSnapshot, idx: SymbolIndex): EdgeRecord[] {
  const edges = [...snapshot.edges];
  for (const symbol of snapshot.symbols) {
    if (!symbol.superclass) continue;
    const parent = resolveType(idx, symbol.superclass, symbol);
    if (
      parent &&
      parent.id !== symbol.id &&
      !edges.some(
        (e) =>
          e.edgeKind === "EXTENDS" &&
          e.sourceId === symbol.id &&
          e.targetId === parent.id
      )
    ) {
      edges.push({
        sourceId: symbol.id,
        targetId: parent.id,
        sourceMethod: null,
        targetMethod: null,
        edgeKind: "EXTENDS",
        label: "extends " + symbol.superclass,
      });
    }
  }
  return edges;
}
