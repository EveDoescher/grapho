import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Code2,
  FileCheck2,
  ExternalLink,
  Settings2,
  GitFork,
  TableProperties,
  Waypoints,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { apiGetSymbolDetails, apiOpenInEditor, apiReadSymbolSource, isTauriRuntime } from "../../lib/tauriClient";
import { useEditorsStore } from "../../stores/useEditorsStore";
import { EditorIcon } from "../settings/EditorSettings";
import {
  getEndpointsUsingSymbol,
  findMethodByReference,
  getSymbolCallers,
  getSymbolDependencies,
  indexSymbols,
  listEntryPoints,
  resolveCallTarget,
  possibleDispatchTargets,
  parseParam,
} from "../../lib/flowModel";
import { PayloadStudioPanel } from "../payload-studio/PayloadStudioPanel";
import { CodeViewer } from "../shared/CodeViewer";
import { BoundaryIcon, RoleBadge } from "../icons/EnvIcons";
import { LanguageIcon, languageLabel } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import type { EdgeRecord, EvidenceKind, InspectorTab, RelationOccurrence, ResolutionState, Stereotype } from "../../types/grapho";

function resolutionStateLabel(state?: ResolutionState, runtimeDependent?: boolean): string {
  switch (state) {
    case "resolved_statically":
      return runtimeDependent ? "Resolvido estaticamente · depende de execução" : "Resolvido estaticamente";
    case "multiple_candidates":
      return "Múltiplos candidatos possíveis";
    case "external":
      return "Dependência externa (fora das fontes)";
    case "unresolved":
    default:
      return "Não resolvido no escopo analisado";
  }
}

function evidenceKindLabel(kind?: EvidenceKind): string {
  switch (kind) {
    case "explicit_declaration":
      return "declaração explícita";
    case "configuration_binding":
      return "vinculação por configuração";
    case "static_deduction":
    default:
      return "dedução estática";
  }
}

function explainRole(stereotype: Stereotype, kind: string): string {
  switch (stereotype) {
    case "REST":
      return "Estrutura classificada como HTTP/REST pelos indícios encontrados no código.";
    case "SOAP":
      return "Servico ou cliente SOAP baseado em contratos XML/WSDL.";
    case "SERVICE":
      return kind === "Interface"
        ? "Interface classificada como contrato de serviço pelos indícios encontrados."
        : "Componente classificado como serviço pelos indícios encontrados.";
    case "CICS":
      return "Conector ou estrutura de comunicacao com rotinas Mainframe/CICS.";
    case "DB":
      return "Componente de acesso a dados ou entidade persistente.";
    case "PAYLOAD":
      return "Estrutura de dados (DTO/Request/Response) usada para trafegar informacoes.";
    case "ERROR":
      return "Tipo de exceção identificado. Tratamento e propagação precisam ser consultados no código.";
    default:
      return "Estrutura de codigo indexada estaticamente no projeto.";
  }
}

export function InspectorDrawer({ width }: { width: number }) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const inspectorTab = useWorkspaceStore((s) => s.inspectorTab);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const setRightPanelOpen = useWorkspaceStore((s) => s.setRightPanelOpen);
  const selectSymbol = useWorkspaceStore((s) => s.inspectSymbol);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const openEditorSettings = useWorkspaceStore((s) => s.openEditorSettings);
  const editors = useEditorsStore(s => s.editors);
  const defaultEditorId = useEditorsStore(s => s.defaultId);
  const [chosenEditorId, setChosenEditorId] = useState("");
  const [editorError, setEditorError] = useState("");
  const [editorStatus, setEditorStatus] = useState("");
  const [openingEditor, setOpeningEditor] = useState(false);
  const selectedEditor = editors.find(editor => editor.id === chosenEditorId) ?? editors.find(editor => editor.id === defaultEditorId) ?? editors[0];

  const sym = snapshot?.symbols.find((s) => s.id === selectedSymbolId) ?? null;
  const proj = sym
    ? snapshot?.projects.find((p) => p.id === sym.projectId) ?? null
    : null;
  const activeMethod =
    sym ? findMethodByReference(sym, selectedMethodName) : null;
  const symbolIndex = useMemo(() => snapshot ? indexSymbols(snapshot) : null, [snapshot]);
  const ownEntries = useMemo(() => snapshot && sym && symbolIndex
    ? listEntryPoints(snapshot, symbolIndex).filter(ep => ep.symbol.id === sym.id && (!activeMethod || ep.method.id === activeMethod.id))
    : [], [snapshot, sym, symbolIndex, activeMethod]);

  useEffect(() => { setEditorError(""); setEditorStatus(""); }, [selectedSymbolId, selectedMethodName, chosenEditorId]);

  const [source, setSource] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [sourceScope, setSourceScope] = useState<"method" | "class" | "file">("method");
  const [sourceSearch, setSourceSearch] = useState("");
  const [occurrenceDetails, setOccurrenceDetails] = useState<RelationOccurrence[] | null>(null);
  const [occurrenceError, setOccurrenceError] = useState("");
  const [occurrenceLoading, setOccurrenceLoading] = useState(false);
  const [edgeDetails, setEdgeDetails] = useState<EdgeRecord[] | null>(null);

  useEffect(() => {
    let active = true;
    setOccurrenceDetails(null); setOccurrenceError(""); setOccurrenceLoading(false); setEdgeDetails(null);
    if (!snapshot || !sym || inspectorTab !== "contract" || !isTauriRuntime()) return () => { active = false; };
    setOccurrenceLoading(true);
    if (snapshot.indexRevision == null) { setOccurrenceLoading(false); setOccurrenceError("Versão da análise indisponível. Reabra o ambiente."); return () => { active = false; }; }
    apiGetSymbolDetails(snapshot.environment.id, sym.id, snapshot.indexRevision)
      .then(details => { if (active) { setOccurrenceDetails(details.occurrences); setEdgeDetails(details.edges); } })
      .catch(error => { if (active) setOccurrenceError(String(error)); })
      .finally(() => { if (active) setOccurrenceLoading(false); });
    return () => { active = false; };
  }, [snapshot, sym, inspectorTab]);

  const { callers, dependencies, relatedEndpoints } = useMemo(() => {
    if (!snapshot || !sym || !symbolIndex) {
      return { callers: [], dependencies: [], relatedEndpoints: [] };
    }
    return {
      callers: getSymbolCallers(snapshot, symbolIndex, sym.id),
      dependencies: getSymbolDependencies(snapshot, symbolIndex, sym.id),
      relatedEndpoints: getEndpointsUsingSymbol(snapshot, symbolIndex, sym.id),
    };
  }, [snapshot, sym, symbolIndex]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!sym) {
        setSource("");
        return;
      }
      if (inspectorTab !== "source") return;
      setSource("");
      setSourceError(null);
      setSourceLoading(true);
      try {
        const text = await apiReadSymbolSource(
          sym.filePath,
          sourceScope === "file" ? 1 : activeMethod && sourceScope === "method" ? Math.max(sym.startLine, activeMethod.startLine - 4) : sym.startLine,
          sourceScope === "file" ? 2147483647 : activeMethod && sourceScope === "method" ? Math.min(sym.endLine, activeMethod.endLine + 4) : sym.endLine
        );
        if (!cancelled) setSource(text);
      } catch (err) {
        if (!cancelled) setSourceError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setSourceLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [sym, activeMethod, inspectorTab, sourceScope]);

  const tabs: {
    id: InspectorTab;
    label: string;
    icon: typeof TableProperties;
    color: string;
  }[] = [
    { id: "contract", label: "Explicação", icon: TableProperties, color: "sky" },
    { id: "payload-studio", label: "Dados de teste", icon: FileCheck2, color: "jade" },
    { id: "source", label: "Código", icon: Code2, color: "amber" },
  ];

  const allSqlTables = useMemo(() => {
    if (!sym) return [];
    const set = new Set<string>();
    for (const m of sym.methods) {
      for (const t of m.sqlTables) set.add(t);
    }
    return [...set];
  }, [sym]);

  const symbolDiagnostics = useMemo(() => {
    if (!snapshot?.diagnostics || !sym) return [];
    return snapshot.diagnostics.filter((d) => d.filePath === sym.filePath);
  }, [snapshot, sym]);

  const symbolOccurrences = useMemo(() => {
    if (!snapshot?.occurrences || !sym) return [];
    return occurrenceDetails ?? snapshot.occurrences.filter((o) => o.sourceSymbolId === sym.id);
  }, [snapshot, sym, occurrenceDetails]);

  return (
    <aside
      style={{ width }}
      className="workspace-inspector island flex h-full shrink-0 flex-col overflow-hidden"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
        <div><h2 className="m-0 text-[13px] font-semibold text-ink">Detalhes do elemento</h2></div>
        <button
          type="button"
          className="btn btn-ghost btn-icon !h-6 !w-6"
          aria-label="Ocultar inspetor"
          title="Ocultar inspetor"
          onClick={() => setRightPanelOpen(false)}
        >
          <X size={15} strokeWidth={1.8} />
        </button>
      </div>

      {!sym ? (
        <div className="p-5"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-island-2 text-ink-2"><TableProperties size={20} /></div><h3 className="m-0 mt-4 text-[14px] font-semibold text-ink">Selecione um elemento</h3><p className="m-0 mt-2 text-[12px] leading-relaxed text-ink-2">Escolha uma classe, entrada ou método no explorador para ver o que foi encontrado e consultar o código.</p></div>
      ) : (
        <>
          <div className="shrink-0 border-b border-line bg-island-2/40 px-4 py-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-field"><SymbolIcon kind={sym.kind} size={22} /></span>
                <div className="min-w-0">
                  <div className="break-words text-[15px] font-semibold leading-snug text-ink">
                    {sym.name}
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-ink-3">
                    {sym.packageName || sym.projectName}
                  </div>
                </div>
              </div>
              <RoleBadge stereotype={sym.stereotype} />
            </div>

            {proj && (
              <div className="mt-2 flex items-center gap-2">
                <LanguageIcon
                  language={proj.primaryLanguage}
                  version={proj.languageVersion}
                  size={18}
                />
                <span className="font-mono text-[11px] text-ink-2">
                  {proj.name} · {languageLabel(proj.primaryLanguage, proj.languageVersion)}
                </span>
              </div>
            )}

            {activeMethod && <div className="mt-3 flex min-w-0 items-center gap-2 rounded-md bg-field px-2.5 py-2 text-[11px] text-ink-2"><SymbolIcon kind="Method" size={15} /><span className="shrink-0">Método selecionado</span><strong className="truncate font-mono text-ink">{activeMethod.name}()</strong></div>}
            {(sym.superclass || sym.implements.length > 0) && (
              <div
                className="mt-1.5 break-words font-mono text-[11px]"
                style={{ color: "var(--c-violet)" }}
              >
                {sym.superclass ? `extends ${sym.superclass} ` : ""}
                {sym.implements.length > 0
                  ? `implements ${sym.implements.join(", ")}`
                  : ""}
              </div>
            )}
          </div>

          <div
            className="flex min-h-[42px] shrink-0 items-stretch overflow-x-auto border-b border-line px-2"
            role="group"
            aria-label="Detalhes do elemento"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={inspectorTab === t.id}
                  className="tab flex-1 justify-center whitespace-nowrap"
                  onClick={() => setInspectorTab(t.id)}
                >
                  <Icon
                    size={16}
                    strokeWidth={1.7}
                    style={{ color: `var(--c-${t.color})` }}
                  />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {inspectorTab === "contract" && (
              <div className="space-y-4 p-4">
                {(sym.parseStatus === "partial" || symbolDiagnostics.length > 0) && (
                  <section
                    className="space-y-1.5 rounded-lg p-3"
                    style={{
                      background: "color-mix(in srgb, var(--c-amber) 12%, transparent)",
                      border: "1px solid color-mix(in srgb, var(--c-amber) 36%, var(--line))",
                    }}
                  >
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                      <AlertTriangle size={14} style={{ color: "var(--c-amber)" }} />
                      <span>Análise parcial ou avisos no arquivo</span>
                    </div>
                    {symbolDiagnostics.length > 0 ? (
                      symbolDiagnostics.map((diag, idx) => (
                        <p key={idx} className="m-0 font-mono text-[11px] leading-relaxed text-ink-2">
                          L{diag.line} [{diag.code}]: {diag.message}
                        </p>
                      ))
                    ) : (
                      <p className="m-0 text-[11px] leading-relaxed text-ink-2">
                        Este arquivo apresentou recuperação sintática parcial; estruturas válidas foram preservadas.
                      </p>
                    )}
                  </section>
                )}
                <section className="space-y-1.5">
                  <h3 className="m-0 text-[13px] font-semibold text-ink">O que é</h3>
                  <p className="m-0 text-[12px] leading-relaxed text-ink-2"><strong className="text-ink">{sym.name}</strong> é {sym.kind === "Interface" ? "uma interface" : sym.kind === "Enum" ? "uma enumeração" : sym.kind === "Program" ? "um programa COBOL" : sym.kind === "Copybook" ? "um copybook COBOL" : sym.kind === "WebPage" ? "uma página web com chamadas HTTP" : "uma estrutura de código"} do projeto {sym.projectName}. {explainRole(sym.stereotype, sym.kind)}</p>
                  <p className="m-0 text-[11px] leading-relaxed text-ink-3">A classificação usa padrões do código; a responsabilidade de negócio não foi confirmada.</p>
                </section>
                <section className="space-y-1.5 border-t border-line pt-3">
                  <h3 className="m-0 text-[13px] font-semibold text-ink">O que foi encontrado</h3>
                  <p className="m-0 text-[12px] leading-relaxed text-ink-2">{sym.fields.length} {sym.fields.length === 1 ? "campo" : "campos"} e {sym.methods.length} {sym.methods.length === 1 ? "método" : "métodos"} identificados{activeMethod ? `; o método selecionado é ${activeMethod.name}().` : "."}</p>
                  {ownEntries.length > 0 ? <p className="m-0 text-[12px] text-ink-2">{ownEntries.length} {ownEntries.length === 1 ? "entrada identificada" : "entradas identificadas"} nesta seleção.</p> : <p className="m-0 text-[12px] text-ink-2">Nenhuma entrada HTTP ou SOAP foi identificada nesta seleção.</p>}
                  {ownEntries.map(entry => <p key={entry.key} className="m-0 text-[12px] leading-relaxed text-ink-2"><strong className="text-ink">{entry.title}</strong>{entry.bodyParam ? ` recebe ${entry.bodyParam.type}` : " não tem corpo de requisição identificado"} e declara retorno {entry.responseType}.</p>)}
                  {activeMethod && <p className="m-0 text-[12px] leading-relaxed text-ink-2">{activeMethod.calls.length ? `No código de ${activeMethod.name}(), ${activeMethod.calls.length === 1 ? "foi encontrada 1 chamada" : `foram encontradas ${activeMethod.calls.length} chamadas`}, incluindo ${activeMethod.calls.slice(0, 2).map(call => `${call.qualifier ? `${call.qualifier}.` : ""}${call.methodName}()`).join(" e ")}.` : `Nenhuma chamada foi extraída de ${activeMethod.name}().`} {activeMethod.conditions?.length ? `Também ${activeMethod.conditions.length === 1 ? "há 1 condição identificada" : `há ${activeMethod.conditions.length} condições identificadas`}.` : ""} <button type="button" className="cursor-pointer text-accent underline underline-offset-2" onClick={() => setInspectorTab("source")}>Conferir linha {activeMethod.startLine}</button></p>}
                </section>
                <section className="space-y-1.5 border-t border-line pt-3">
                  <h3 className="m-0 text-[13px] font-semibold text-ink">Como se relaciona</h3>
                  <p className="m-0 text-[12px] leading-relaxed text-ink-2">{callers.length} {callers.length === 1 ? "elemento relacionado que aponta para este" : "elementos relacionados que apontam para este"} e {dependencies.length} {dependencies.length === 1 ? "relação de saída identificada" : "relações de saída identificadas"}. {relatedEndpoints.length ? `${relatedEndpoints.length} ${relatedEndpoints.length === 1 ? "entrada tem" : "entradas têm"} um caminho estático até esta classe.` : "Nenhum caminho a partir de uma entrada foi identificado para esta classe."}</p>
                  {dependencies.length > 0 && <p className="m-0 text-[12px] leading-relaxed text-ink-2">Referências de saída incluem {dependencies.slice(0, 3).map((relation, index) => <span key={`${relation.symbol.id}-${relation.edgeKind}`}>{index > 0 ? ", " : ""}<button type="button" className="cursor-pointer text-accent underline underline-offset-2" onClick={() => selectSymbol(relation.symbol.id, null)}>{relation.symbol.name}</button> ({relation.edgeKind === "CALLS" ? "chamada possível" : relation.edgeKind === "DEPENDS_ON" ? "dependência" : relation.edgeKind === "IMPLEMENTS" ? "implementação" : relation.edgeKind === "EXTENDS" ? "herança" : "relação identificada"})</span>)}.</p>}
                  <p className="m-0 text-[11px] leading-relaxed text-ink-3">As relações vêm da análise estática; destinos e caminhos não comprovam execução.</p>
                  {proj?.coverage && (proj.coverage.discoveredFiles > 0 || proj.coverage.resolvedCalls > 0) && (
                    <div className="mt-2 rounded-md bg-field px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-ink-2">
                      <div>
                        Cobertura do projeto: {proj.coverage.analyzedComplete} completos
                        {proj.coverage.analyzedPartial > 0 ? ` · ${proj.coverage.analyzedPartial} parciais` : ""}
                        {proj.coverage.failedFiles > 0 ? ` · ${proj.coverage.failedFiles} falhas` : ""}
                        {proj.coverage.encodingFallbacks > 0 ? ` · ${proj.coverage.encodingFallbacks} legado/CP1252` : ""}
                        {proj.coverage.missingCopybooks > 0 ? ` · ${proj.coverage.missingCopybooks} copybooks ausentes` : ""}
                      </div>
                      <div>
                        Chamadas: {proj.coverage.resolvedCalls} estáticas · {proj.coverage.ambiguousCalls} múltiplos candidatos · {proj.coverage.externalCalls} externas · {proj.coverage.unresolvedCalls} não resolvidas
                      </div>
                    </div>
                  )}
                </section>
                <section className="space-y-2 border-t border-line pt-3">
                  <h3 className="m-0 text-[13px] font-semibold text-ink">Onde conferir</h3>
                  <div className="flex flex-wrap gap-2"><button type="button" className="btn" onClick={() => setInspectorTab("source")}><Code2 size={13} /> Ver código · linha {activeMethod?.startLine ?? sym.startLine}</button><button type="button" className="btn" onClick={() => focusSymbolInTab(sym.id, "class-diagram", activeMethod?.id ?? null)}>Ver classe</button>{activeMethod && <button type="button" className="btn" onClick={() => focusSymbolInTab(sym.id, "flow", activeMethod.id)}>Ver fluxo</button>}</div>
                </section>
                <details className="border-t border-line pt-3"><summary className="cursor-pointer text-[12px] font-semibold text-ink">Detalhes encontrados no código</summary><div className="space-y-4 pt-3">
                {/* Active method highlight */}
                {activeMethod && (
                  <section className="rounded-lg border border-line bg-field p-3">
                    <div className="panel-title mb-1.5">Método em foco</div>
                    <div className="break-words font-mono text-[11.5px] font-medium text-ink">
                      <span style={{ color: "var(--c-amber)" }}>{activeMethod.name}</span>
                      ({activeMethod.parameters.join(", ")}): {activeMethod.returnType}
                    </div>
                    {activeMethod.throws.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {activeMethod.throws.map((thr, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1.5 font-mono text-[10.5px]"
                            style={{ color: "var(--c-rose)" }}
                          >
                            <AlertTriangle size={12} className="shrink-0" />
                            <span>
                              {thr.condition ? `se (${thr.condition}) -> ` : ""}
                              {thr.exceptionType}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {activeMethod && <section className="space-y-2">
                  {occurrenceLoading && <p className="text-[11px] text-ink-2" role="status">Carregando evidências das chamadas…</p>}
                  {occurrenceError && <p className="text-[11px] text-ink-2" role="status">Não foi possível carregar as evidências detalhadas: {occurrenceError}</p>}
                  <details open><summary className="cursor-pointer text-[12px] font-semibold text-ink">Chamadas no código ({activeMethod.calls.length})</summary>
                    {activeMethod.calls.length === 0 && <p className="text-[11px] text-ink-2">Nenhuma chamada extraída neste método.</p>}
                    {activeMethod.calls.map((call, i) => {
                      const occ = symbolOccurrences.find(o =>
                        (o.sourceCallableId ? o.sourceCallableId === activeMethod.id : findMethodByReference(sym, o.sourceMethod)?.id === activeMethod.id)
                        && o.line === call.line
                        && (o.targetName === call.methodName || call.argLiterals.includes(o.targetName))
                      );
                      const target = snapshot && symbolIndex ? resolveCallTarget(snapshot, symbolIndex, sym, activeMethod, call) : null;
                      const candidates = snapshot && symbolIndex && !target ? possibleDispatchTargets(snapshot, symbolIndex, sym, activeMethod, call) : [];
                      const detailedEdge = target && edgeDetails?.find(edge => edge.sourceId === target.sourceId && edge.targetId === target.targetId
                        && edge.edgeKind === target.edgeKind && edge.sourceCallableId === target.sourceCallableId
                        && edge.targetCallableId === target.targetCallableId && edge.sourceMethod === target.sourceMethod && edge.targetMethod === target.targetMethod);
                      const primaryEv = occ?.evidences?.[0] ?? detailedEdge?.evidences?.[0] ?? target?.evidences?.[0];
                      const runtimeDep = primaryEv?.runtimeDependent ?? target?.runtimeDependent ?? (candidates.length > 0);
                      const stateText = occ
                        ? resolutionStateLabel(occ.resolutionState, runtimeDep)
                        : target
                        ? "Resolvido estaticamente"
                        : "Destino não confirmado";
                      return <div key={i} className="border-b border-line py-2 text-[11px]">
                        <div className="break-all font-mono text-ink">{call.qualifier ? call.qualifier + "." : ""}{call.methodName}()</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-ink-2"><span>L{call.line} · {stateText}</span>
                        {target && <button className="btn !h-6" onClick={() => focusSymbolInTab(target.targetId, "flow", target.targetCallableId ?? target.targetMethod)}>Aprofundar</button>}</div>
                        {primaryEv && (
                          <div className="mt-1 break-words font-mono text-[10.5px] text-ink-3">
                            Evidência: {evidenceKindLabel(primaryEv.kind)} ({primaryEv.rule}) · {primaryEv.detail}
                            {primaryEv.limitation ? ` — Limite: ${primaryEv.limitation}` : ""}
                          </div>
                        )}
                        {candidates.length > 0 && <div className="mt-2 space-y-1"><div className="text-ink-2">Candidatos possíveis · despacho em execução não verificado</div>{candidates.map(candidate => <button key={candidate.id} className="row block w-full break-all border border-line px-2 py-1 text-left font-mono text-ink" onClick={() => focusSymbolInTab(candidate.id, "flow", call.methodName)}>{candidate.name} · {candidate.projectName}</button>)}</div>}
                        {!!call.arguments?.length && <div className="mt-1 break-all font-mono text-ink-2">Argumentos no código: {call.arguments.join(", ")}</div>}
                        {call.condition && <div className="mt-1 break-all font-mono text-ink-2">Condição: {call.condition}</div>}
                        {call.argLiterals.length > 0 && <div className="mt-1 break-all font-mono text-ink-2">Literais: {call.argLiterals.join(", ")}</div>}
                      </div>;
                    })}
                  </details>
                </section>}
                {ownEntries.map(ep => <details key={ep.key} open className="border-b border-line pb-3">
                  <summary className="cursor-pointer break-all font-mono text-[12px] text-ink">{ep.title}</summary>
                  <div className="mt-2 space-y-2 text-[11px] text-ink-2">{[{label: "Requisição", symbol: ep.bodySymbol, type: ep.bodyParam?.type ?? "Sem corpo identificado"}, {label: "Resposta", symbol: ep.responseSymbol, type: ep.responseType}].map(contract => <div key={contract.label}>
                    <span>{contract.label}: </span><span className="break-all font-mono">{contract.type}</span>
                    {contract.symbol && <button className="btn ml-2 !h-6" onClick={() => selectSymbol(contract.symbol!.id, null)}>Inspecionar estrutura</button>}
                  </div>)}</div>
                </details>)}
                {snapshot?.boundaries.filter(b => b.sourceSymbolId === sym.id).map(b => <details key={b.id} className="border-b border-line pb-2"><summary className="cursor-pointer break-all text-[12px] text-ink">{b.boundaryKind} · {b.name}</summary><p className="break-all text-[11px] text-ink-2">{b.detail}</p><p className="text-[11px] text-ink-3">Referência identificada no código; conexão com o destino não executada.</p></details>)}

                {activeMethod && ((activeMethod.conditions?.length ?? 0) > 0 || (activeMethod.sqlQueries?.length ?? 0) > 0) && <section className="space-y-3">
                  {!!activeMethod.conditions?.length && <details open><summary className="cursor-pointer text-[12px] font-semibold text-ink">Condições e desvios ({activeMethod.conditions.length})</summary>{activeMethod.conditions.map((fact, i) => <div key={i} className="border-b border-line py-2"><span className="text-[10px] text-ink-3">L{fact.line} · {fact.kind.replace("_statement", "")}</span><pre className="m-0 whitespace-pre-wrap break-all font-mono text-[11px] text-ink">{fact.text}</pre></div>)}</details>}
                  {!!activeMethod.sqlQueries?.length && <details open><summary className="cursor-pointer text-[12px] font-semibold text-ink">Consultas SQL no código ({activeMethod.sqlQueries.length})</summary><p className="text-[11px] text-ink-2">Literais extraídos; concatenações e valores em execução não são avaliados.</p>{activeMethod.sqlQueries.map((fact, i) => <div key={i} className="border-b border-line py-2"><span className="text-[10px] text-ink-3">L{fact.line}</span><pre className="m-0 whitespace-pre-wrap break-all font-mono text-[11px] text-ink">{fact.text}</pre></div>)}</details>}
                </section>}
                {/* Endpoints passing through this component */}
                {relatedEndpoints.length > 0 && (
                  <section>
                    <div className="panel-title mb-2">
                      Entradas com caminho estático até aqui ({relatedEndpoints.length})
                    </div>
                    <div className="space-y-1">
                      {relatedEndpoints.map((ep) => (
                        <button
                          key={ep.key}
                          type="button"
                          onClick={() =>
                            focusSymbolInTab(ep.symbol.id, "flow", ep.method.id)
                          }
                          className="row flex w-full items-center justify-between gap-2 border border-line px-2.5 py-1.5 text-left"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Waypoints
                              size={13}
                              style={{ color: "var(--c-jade)" }}
                              className="shrink-0"
                            />
                            <span className="truncate font-mono text-[11px] text-ink">
                              {ep.title}
                            </span>
                          </span>
                          <span className="chip shrink-0">{ep.protocol}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Callers */}
                {callers.length > 0 && (
                  <section>
                    <div className="panel-title mb-2">
                      Referências recebidas ({callers.length})
                    </div>
                    <div className="space-y-1">
                      {callers.map((rel) => (
                        <button
                          key={`${rel.symbol.id}:${rel.edgeKind}`}
                          type="button"
                          onClick={() => selectSymbol(rel.symbol.id)}
                          className="row flex w-full items-center justify-between gap-2 border border-line px-2.5 py-1.5 text-left"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ArrowLeft
                              size={12}
                              style={{ color: "var(--c-jade)" }}
                              className="shrink-0"
                            />
                            <span className="truncate font-mono text-[11.5px] text-ink">
                              {rel.symbol.name}
                            </span>
                          </span>
                          <span className="chip shrink-0">
                            {rel.edgeKind} · {rel.count}x
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Dependencies */}
                {dependencies.length > 0 && (
                  <section>
                    <div className="panel-title mb-2">
                      Dependencias usadas ({dependencies.length})
                    </div>
                    <div className="space-y-1">
                      {dependencies.map((rel) => (
                        <button
                          key={`${rel.symbol.id}:${rel.edgeKind}`}
                          type="button"
                          onClick={() => selectSymbol(rel.symbol.id)}
                          className="row flex w-full items-center justify-between gap-2 border border-line px-2.5 py-1.5 text-left"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ArrowRight
                              size={12}
                              style={{ color: "var(--c-sky)" }}
                              className="shrink-0"
                            />
                            <span className="truncate font-mono text-[11.5px] text-ink">
                              {rel.symbol.name}
                            </span>
                          </span>
                          <span className="chip shrink-0">
                            {rel.edgeKind}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* SQL Tables */}
                {allSqlTables.length > 0 && (
                  <section>
                    <div className="panel-title mb-2">
                      Tabelas referenciadas em SQL ({allSqlTables.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allSqlTables.map((t) => (
                        <span key={t} className="chip">
                          <BoundaryIcon kind="DB" size={12} />
                          {t}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {/* Fields Table */}
                <section>
                  <div className="panel-title mb-2">Campos ({sym.fields.length})</div>
                  {sym.fields.length === 0 ? (
                    <p className="m-0 text-[12px] text-ink-3">
                      Nenhum campo declarado nesta estrutura.
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-line">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="bg-island-2 text-[10.5px] text-ink-3">
                            <th className="px-2.5 py-1.5 font-medium">Nome</th>
                            <th className="px-2 py-1.5 font-medium">Tipo</th>
                            <th className="px-2.5 py-1.5 text-right font-medium">
                              Regra
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line text-[11.5px]">
                          {sym.fields.map((f) => (
                            <tr key={f.name}>
                              <td className="px-2.5 py-1.5">
                                <span className="inline-flex items-start gap-1.5">
                                  <SymbolIcon kind="Field" size={14} />
                                  <span className="break-all font-mono text-ink">
                                    {f.name}
                                  </span>
                                </span>
                              </td>
                              <td
                                className="break-all px-2 py-1.5 font-mono text-[11px]"
                                style={{ color: "var(--c-violet)" }}
                              >
                                {f.fieldType}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono text-[10.5px]">
                                {f.required ? (
                                  <span style={{ color: "var(--c-orange)" }}>
                                    obrig.
                                  </span>
                                ) : (
                                  <span className="text-ink-3">não identificada</span>
                                )}
                                {f.maxLength ? (
                                  <span className="ml-1 text-ink-2">
                                    ({f.maxLength})
                                  </span>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Methods List */}
                <section>
                  <div className="panel-title mb-2">
                    Metodos ({sym.methods.length})
                  </div>
                  <div className="space-y-1.5">
                    {sym.methods.map((m) => (
                      <div
                        key={m.id}
                        aria-selected={activeMethod?.id === m.id}
                        className="row border border-line p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="inline-flex items-start gap-1.5">
                            <SymbolIcon kind="Method" size={16} />
                            <span
                              className="break-all font-mono text-[12px] font-medium"
                              style={{ color: "var(--c-amber)" }}
                            >
                              {m.name}()
                            </span>
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono text-[10.5px] tabular-nums text-ink-3">
                              L{m.startLine}-{m.endLine}
                            </span>
                            <button
                              type="button"
                              className="btn !h-6 !px-2 !text-[11px]"
                              title="Rastrear fluxo a partir deste metodo"
                              onClick={() => focusSymbolInTab(sym.id, "flow", m.id)}
                            >
                              <GitFork
                                size={13}
                                strokeWidth={1.7}
                                style={{ color: "var(--c-jade)" }}
                              />
                              Fluxo
                            </button>
                          </div>
                        </div>
                        <div className="mt-1 break-words pl-[22px] font-mono text-[11px] text-ink-2">
                          ({m.parameters.join(", ")}): {m.returnType}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
                </div></details>
              </div>
            )}

            {inspectorTab === "payload-studio" && (
              <PayloadStudioPanel key={(ownEntries[0]?.bodySymbol ?? ownEntries[0]?.responseSymbol ?? sym).id} symbol={ownEntries[0]?.bodySymbol ?? ownEntries[0]?.responseSymbol ?? sym} />
            )}

            {inspectorTab === "source" && (
              <div className="space-y-2 p-3">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Trecho do código">
                  {activeMethod && <button type="button" className="btn" aria-pressed={sourceScope === "method"} onClick={() => { setSourceScope("method"); setSourceSearch(""); }}>Método</button>}
                  <button type="button" className="btn" aria-pressed={sourceScope === "class"} onClick={() => { setSourceScope("class"); setSourceSearch(""); }}>Classe completa</button>
                  <button type="button" className="btn" aria-pressed={sourceScope === "file"} onClick={() => setSourceScope("file")}>Arquivo completo</button>
                </div>
                <div className="rounded-lg border border-line bg-field p-3">
                  <div className="text-[11px] font-semibold text-ink-2">Arquivo selecionado</div>
                  <div className="mt-1 break-all font-mono text-[10.5px] leading-relaxed text-ink-2">{sym.filePath}</div>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    {selectedEditor ? <>
                      {editors.length > 1 && <label className="min-w-[120px] flex-1 text-[11px] text-ink-2">Editor<select className="input mt-1 !h-8" value={selectedEditor.id} onChange={event => { setChosenEditorId(event.target.value); setEditorError(""); setEditorStatus(""); }}>{editors.map(editor => <option key={editor.id} value={editor.id}>{editor.name}</option>)}</select></label>}
                      <button type="button" className="btn btn-primary !h-8" disabled={openingEditor} onClick={async () => {
                        setEditorError(""); setEditorStatus(""); setOpeningEditor(true);
                        try {
                          if (!snapshot) throw new Error("Nenhum ambiente aberto.");
                          await apiOpenInEditor(selectedEditor.executable, selectedEditor.kind, sym.filePath, activeMethod?.startLine ?? sym.startLine, snapshot.environment.id);
                          setEditorStatus(`Solicitação enviada para ${selectedEditor.name}.`);
                        } catch (error) { setEditorError(String(error)); }
                        finally { setOpeningEditor(false); }
                      }}><EditorIcon kind={selectedEditor.kind} />{openingEditor ? "Abrindo…" : `Abrir em ${selectedEditor.name}`}<ExternalLink size={13} /></button>
                    </> : <p className="m-0 text-[11px] text-ink-2">Configure um editor para abrir este arquivo fora do Grapho.</p>}
                    <button type="button" className="btn btn-ghost !h-8" onClick={openEditorSettings}><Settings2 size={14} />{selectedEditor ? "Editores" : "Configurar editor"}</button>
                  </div>
                  {editorStatus && <p role="status" className="m-0 mt-2 text-[11px] text-ink-2">{editorStatus}</p>}
                  {editorError && <div role="alert" className="mt-2 text-[11px] leading-relaxed" style={{color: "var(--c-rose)"}}>Não foi possível abrir o editor: {editorError}. Confira o executável em Editores.</div>}
                </div>
                {sourceError && <p role="alert" className="text-[12px] text-ink">Não foi possível ler o código: {sourceError}</p>}
                {sourceLoading && <p role="status" className="text-[12px] text-ink-2">Carregando código-fonte…</p>}
                <CodeViewer
                  snippet={source}
                  highlightStart={activeMethod?.startLine}
                  highlightEnd={activeMethod?.endLine}
                  parameterNames={activeMethod?.parameters.map((parameter, i) => parseParam(parameter, activeMethod.typedParameters?.[i]).name).filter(Boolean)}
                  search={sourceSearch}
                  onSearchChange={value => { setSourceSearch(value); if (value) setSourceScope("file"); }}
                />
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
