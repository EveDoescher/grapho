import type {
  EdgeRecord,
  EnvironmentSnapshot,
  MethodSummary,
  Stereotype,
  SymbolRecord,
} from "../types/grapho";

/* ---------------------------------------------------------------------------
   Shared, view-agnostic model derived from an EnvironmentSnapshot.
   Views never re-derive this themselves, so they stay consistent.
   ------------------------------------------------------------------------- */

export interface SymbolIndex {
  byId: Map<string, SymbolRecord>;
  byName: Map<string, SymbolRecord[]>;
}

export function indexSymbols(snapshot: EnvironmentSnapshot): SymbolIndex {
  const byId = new Map<string, SymbolRecord>();
  const byName = new Map<string, SymbolRecord[]>();
  for (const s of snapshot.symbols) {
    byId.set(s.id, s);
    const arr = byName.get(s.name) ?? [];
    arr.push(s);
    byName.set(s.name, arr);
  }
  return { byId, byName };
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
  preferProjectId?: number
): SymbolRecord | null {
  const found = idx.byName.get(simpleType(typeName));
  if (!found || found.length === 0) return null;
  const exact = found.filter(s => `${s.packageName}.${s.name}` === typeName.trim());
  if (exact.length === 1) return exact[0];
  const local = found.filter((s) => s.projectId === preferProjectId);
  return local.length === 1 ? local[0] : found.length === 1 ? found[0] : null;
}

/* ------------------------------ Entry points ------------------------------ */

export interface ParsedParam {
  type: string;
  name: string;
  source: "body" | "path" | "query" | "header";
}

export function parseParam(raw: string): ParsedParam {
  const annotations = (raw.match(/@\w+/g) ?? []).join(" ");
  const cleaned = raw
    .replace(/@\w+(\([^)]*\))?\s*/g, "")
    .replace(/\bfinal\s+/, "")
    .trim();
  const parts = cleaned.split(/\s+/);
  const name = parts.pop() ?? "";
  const type = parts.join(" ");
  const source = /PathParam|PathVariable/.test(annotations)
    ? "path"
    : /QueryParam|RequestParam/.test(annotations)
    ? "query"
    : /HeaderParam|RequestHeader/.test(annotations)
    ? "header"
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
  const out: EntryPoint[] = [];
  for (const sym of snapshot.symbols) {
    for (const m of sym.methods) {
      const isRest = !!(m.httpMethod || m.routePath);
      const isSoap = !!m.soapOperation;
      if (!isRest && !isSoap) continue;

      const params = m.parameters.map(parseParam);
      const bodyParam = params.find((p) => p.source === "body") ?? null;
      const otherParams = params.filter((p) => p !== bodyParam);

      out.push({
        key: `${sym.id}#${m.name}`,
        symbol: sym,
        method: m,
        protocol: isRest ? "REST" : "SOAP",
        title: isRest
          ? `${m.httpMethod ?? "HTTP"} ${m.routePath ?? "/"}`
          : (m.soapOperation as string),
        bodyParam,
        otherParams,
        bodySymbol: bodyParam ? resolveType(idx, bodyParam.type, sym.projectId) : null,
        responseType: m.returnType,
        responseSymbol: resolveType(idx, m.returnType, sym.projectId),
      });
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/* ------------------------------ Contract tree ------------------------------ */

export interface FieldNode {
  name: string;
  type: string;
  required: boolean;
  maxLength: number | null;
  children: FieldNode[];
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
    const child = resolveType(idx, f.fieldType, sym.projectId);
    return {
      name: f.name,
      type: f.fieldType,
      required: f.required,
      maxLength: f.maxLength,
      children: child ? buildFieldTree(idx, child, depth - 1, nextSeen) : [],
    };
  });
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

  const rootMethod =
    root.methods.find((m) => m.name === methodName) ??
    root.methods.find((m) => m.httpMethod || m.soapOperation) ??
    root.methods[0] ??
    null;
  if (!rootMethod) return { ...empty, rootSymbol: root };

  const callIndex = new Map<string, EdgeRecord[]>();
  for (const e of snapshot.edges) {
    if (e.edgeKind === "CALLS" && e.sourceMethod && e.targetMethod) {
      const k = `${e.sourceId}#${e.sourceMethod}->${e.targetMethod}`;
      callIndex.set(k, [...(callIndex.get(k) ?? []), e]);
    }
  }

  const participants = new Map<string, SeqParticipant>();
  const steps: Omit<SeqStep, "n">[] = [];
  let truncated = false;

  const entrySub = rootMethod.httpMethod
    ? `${rootMethod.httpMethod} ${rootMethod.routePath ?? "/"}`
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
      ? rootMethod.parameters.map((p) => parseParam(p).type).join(", ")
      : undefined,
    symbolId: root.id,
    methodName: rootMethod.name,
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

    const items: Item[] = [
      ...method.calls.map((call) => ({ line: call.line, t: "call" as const, call })),
      ...method.throws.map((thr) => ({ line: thr.line, t: "throw" as const, thr })),
      ...method.sqlTables.map((table) => ({
        line: method.endLine,
        t: "sql" as const,
        table,
      })),
    ].sort((a, b) => a.line - b.line);

    for (const item of items) {
      if (steps.length >= MAX_STEPS) {
        truncated = true;
        return;
      }

      if (item.t === "call") {
        const edge = resolveCallTarget(snapshot, idx, sym, method, item.call, callIndex.get(`${sym.id}#${method.name}->${item.call.methodName}`) ?? []);
        if (!edge) {
          steps.push({from: sym.id, to: sym.id, kind: "call", label: item.call.methodName + "() · destino não confirmado", detail: "Chamada no código; resolução estática incompleta", symbolId: sym.id, methodName: method.name});
          continue;
        }
        const target = idx.byId.get(edge.targetId);
        if (!target) continue;
        const targetMethod = target.methods.find((m) => m.name === item.call.methodName);
        ensureClass(target);
        steps.push({
          from: sym.id,
          to: target.id,
          kind: "call",
          label: `${item.call.methodName}()`,
          detail: item.call.arguments?.join(", ") || (item.call.argLiterals[0] ? `"${item.call.argLiterals[0]}"` : undefined),
          condition: item.call.condition ?? undefined,
          symbolId: target.id,
          methodName: item.call.methodName,
        });
        const key = `${target.id}#${item.call.methodName}`;
        if (targetMethod && (depth >= MAX_DEPTH || stack.has(key))) truncated = true;
        if (targetMethod && depth < MAX_DEPTH && !stack.has(key)) {
          const nextStack = new Set(stack).add(key);
          visit(target, targetMethod, depth + 1, nextStack);
        }
      } else if (item.t === "throw") {
        steps.push({
          from: sym.id,
          to: "actor",
          kind: "error",
          label: `lanca ${item.thr.exceptionType}`,
          condition: item.thr.condition ?? undefined,
          symbolId: sym.id,
          methodName: method.name,
        });
      } else {
        steps.push({
          from: sym.id,
          to: ensureTable(item.table),
          kind: "sql",
          label: "acessa tabela",
          symbolId: sym.id,
          methodName: method.name,
        });
      }
    }
  };

  visit(root, rootMethod, 0, new Set([`${root.id}#${rootMethod.name}`]));

  const ret = rootMethod.returnType;
  steps.push({
    from: root.id,
    to: "actor",
    kind: "return",
    label: ret && ret !== "void" ? `retorna ${simpleType(ret)}` : "conclui",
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

export const LAYERS: { key: LayerKey; label: string; color: string; hint: string }[] = [
  { key: "entry", label: "Entrada", color: "jade", hint: "REST e SOAP" },
  { key: "service", label: "Servico", color: "violet", hint: "Regras e orquestracao" },
  { key: "integration", label: "Integracao", color: "orange", hint: "Mainframe e sistemas externos" },
  { key: "data", label: "Dados", color: "teal", hint: "Acesso a banco" },
  { key: "support", label: "Apoio", color: "sky", hint: "Modelos, erros e utilitarios" },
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
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string
): SymbolRelation[] {
  const incoming = snapshot.edges.filter(
    (e) => e.targetId === symbolId && e.sourceId !== symbolId
  );
  return groupEdges(incoming, (e) => e.sourceId, idx);
}

export function getSymbolDependencies(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string
): SymbolRelation[] {
  const outgoing = snapshot.edges.filter(
    (e) => e.sourceId === symbolId && e.targetId !== symbolId
  );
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
  for (const method of target?.methods ?? []) { const key = symbolId + "#" + method.name; reachable.add(key); queue.push(key); }
  const incoming = new Map<string, string[]>();
  for (const owner of snapshot.symbols) for (const method of owner.methods) for (const call of method.calls) {
    const edge = resolveCallTarget(snapshot, idx, owner, method, call);
    if (!edge) continue;
    const key = edge.targetId + "#" + edge.targetMethod;
    incoming.set(key, [...(incoming.get(key) ?? []), owner.id + "#" + method.name]);
  }
  for (let i = 0; i < queue.length; i++) for (const parent of incoming.get(queue[i]) ?? []) {
    if (!reachable.has(parent)) { reachable.add(parent); queue.push(parent); }
  }
  return listEntryPoints(snapshot, idx).filter(ep => ep.symbol.id === symbolId || reachable.has(ep.symbol.id + "#" + ep.method.name));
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
  unresolvedCalls: MethodSummary["calls"];
  limited: boolean;
}

import type { ThrownExceptionSite } from "../types/grapho";

export function buildFlowTree(
  snapshot: EnvironmentSnapshot,
  idx: SymbolIndex,
  symbolId: string | null,
  methodName: string | null
): FlowTreeNode | null {
  const root = (symbolId ? idx.byId.get(symbolId) : null) ?? snapshot.symbols[0];
  if (!root) return null;

  const rootMethod =
    root.methods.find((m) => m.name === methodName) ??
    root.methods.find((m) => m.httpMethod || m.soapOperation) ??
    root.methods[0] ??
    null;

  const callEdges = snapshot.edges.filter((e) => e.edgeKind === "CALLS");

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
    const nodeId = path;
    const unresolvedCalls: MethodSummary["calls"] = [];
    let limited = depth >= 4 && !!method?.calls.length;
    const children: FlowTreeNode[] = [];

    if (depth < 4 && method) {
      const relevantCalls = method.calls;
      for (const [callIndex, call] of relevantCalls.entries()) {
        const edge = resolveCallTarget(snapshot, idx, sym, method, call, callEdges);
        if (!edge) { unresolvedCalls.push(call); continue; }
        const target = idx.byId.get(edge.targetId);
        if (!target) continue;
        const tMethod = target.methods.find((m) => m.name === call.methodName) ?? null;
        const key = `${target.id}#${call.methodName}`;
        if (stack.has(key)) { limited = true; continue; }
        const nextStack = new Set(stack).add(key);
        children.push(
          buildNode(
            target,
            tMethod,
            call.argLiterals[0],
            true,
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
      limited,
    };
  };

  return buildNode(
    root,
    rootMethod,
    undefined,
    true,
    0,
    new Set([`${root.id}#${rootMethod?.name ?? "class"}`]),
    `${root.id}#${rootMethod?.id ?? "class"}`
  );
}

/** Resolve only a unique declared receiver; interface dispatch remains uncertain. */
export function resolveCallTarget(
  snapshot: EnvironmentSnapshot, idx: SymbolIndex, owner: SymbolRecord,
  method: MethodSummary, call: MethodSummary["calls"][number], candidates = snapshot.edges
): EdgeRecord | null {
  const qualifier = call.qualifier?.replace(/^this\./, "");
  const declaredType = !qualifier || qualifier === "this" ? owner.name
    : owner.fields.find(f => f.name === qualifier)?.fieldType
      ?? method.parameters.map(parseParam).find(p => p.name === qualifier)?.type
      ?? qualifier;
  const declared = resolveType(idx, declaredType, owner.projectId);
  if (!declared) return null;
  const matches = candidates.filter(e => e.edgeKind === "CALLS" && e.sourceId === owner.id
    && e.sourceMethod === method.name && e.targetMethod === call.methodName && e.targetId === declared.id);
  if (matches.length !== 1) return null;
  if (declared.methods.filter(m => m.name === call.methodName).length !== 1) return null;
  return matches[0];
}

/** Candidates for an interface receiver are possible dispatch targets, never observed calls. */
export function possibleDispatchTargets(
  snapshot: EnvironmentSnapshot, idx: SymbolIndex, owner: SymbolRecord,
  method: MethodSummary, call: MethodSummary["calls"][number]
): SymbolRecord[] {
  const qualifier = call.qualifier?.replace(/^this\./, "");
  if (!qualifier || qualifier === "this") return [];
  const type = owner.fields.find(f => f.name === qualifier)?.fieldType
    ?? method.parameters.map(parseParam).find(p => p.name === qualifier)?.type;
  if (!type) return [];
  const contract = resolveType(idx, type, owner.projectId);
  if (!contract || contract.kind.toLowerCase() !== "interface") return [];
  const implementationIds = new Set(snapshot.edges.filter(e =>
    e.edgeKind === "IMPLEMENTS" && e.sourceId === contract.id
  ).map(e => e.targetId));
  return [...implementationIds].map(id => idx.byId.get(id)).filter((candidate): candidate is SymbolRecord =>
    !!candidate && candidate.methods.filter(m => m.name === call.methodName).length === 1
    && snapshot.edges.some(e => e.edgeKind === "CALLS" && e.sourceId === owner.id
      && e.sourceMethod === method.name && e.targetMethod === call.methodName && e.targetId === candidate.id)
  );
}

/** Declared inheritance is separate from injection and method calls. */
export function structuralEdges(snapshot: EnvironmentSnapshot, idx: SymbolIndex): EdgeRecord[] {
  const edges = [...snapshot.edges];
  for (const symbol of snapshot.symbols) {
    if (!symbol.superclass) continue;
    const parent = resolveType(idx, symbol.superclass, symbol.projectId);
    if (parent && parent.id !== symbol.id) edges.push({sourceId: symbol.id, targetId: parent.id,
      sourceMethod: null, targetMethod: null, edgeKind: "EXTENDS", label: "extends " + symbol.superclass});
  }
  return edges;
}
