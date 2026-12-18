import { useEffect, useRef, useState } from "react";
import { apiGetCallableDetails, apiOpenInEditor, type CallableDetailsPage } from "../../lib/tauriClient";
import type { StructuralSearchItem } from "../../lib/structuralSearch";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { useEditorsStore } from "../../stores/useEditorsStore";

const STATES: Record<string, string> = {
  resolved_statically: "Resolvida estaticamente", multiple_candidates: "Múltiplos candidatos",
  unresolved: "Não resolvida", external: "Referência externa",
};

export function EntryQuickDetails({ envId, revision, item }: { envId: number; revision: number; item: StructuralSearchItem }) {
  const [path, setPath] = useState(() => [{ symbolId: item.symbolId ?? "", callableId: item.methodName ?? "", label: item.title }]);
  const current = path[path.length - 1];
  const generation = useRef(0);
  const [details, setDetails] = useState<CallableDetailsPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editorStatus, setEditorStatus] = useState("");
  const editors = useEditorsStore(s => s.editors);
  const defaultEditorId = useEditorsStore(s => s.defaultId);
  const openEditorSettings = useWorkspaceStore(s => s.openEditorSettings);
  const focusSymbol = useWorkspaceStore(s => s.focusSymbolInTab);
  const openIndexedSource = useWorkspaceStore(s => s.openSource);
  const loadProjection = useWorkspaceStore(s => s.loadProjection);

  useEffect(() => {
    if (!current.symbolId || !current.callableId) return;
    const request = ++generation.current;
    let active = true;
    setDetails(null); setError(""); setLoading(true);
    void apiGetCallableDetails(envId, revision, current.symbolId, current.callableId, 0)
      .then(page => { if (active) setDetails(page); })
      .catch(reason => { if (active) setError(String(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; if (generation.current === request) generation.current++; };
  }, [envId, revision, current.symbolId, current.callableId]);

  const more = () => {
    if (!current.symbolId || !current.callableId || !details || loading) return;
    const request = generation.current;
    setLoading(true); setError("");
    void apiGetCallableDetails(envId, revision, current.symbolId, current.callableId, details.occurrences.length)
      .then(page => { if (request === generation.current) setDetails(previous => previous ? { ...page, occurrences: [...previous.occurrences, ...page.occurrences], candidates: [...new Map([...previous.candidates, ...page.candidates].map(candidate => [candidate.id, candidate])).values()], candidatesTruncated: previous.candidatesTruncated || page.candidatesTruncated } : page); })
      .catch(reason => { if (request === generation.current) setError(String(reason)); }).finally(() => { if (request === generation.current) setLoading(false); });
  };

  const openSource = (path: string, line: number) => {
    const editor = editors.find(e => e.id === defaultEditorId) ?? editors[0];
    if (!editor) { openEditorSettings(); return; }
    setEditorStatus("Abrindo arquivo…");
    void apiOpenInEditor(editor.executable, editor.kind, path, line, envId)
      .then(() => setEditorStatus(`Solicitação enviada para ${editor.name}.`))
      .catch(reason => setEditorStatus(`Não foi possível abrir o arquivo: ${String(reason)}`));
  };

  return <div className="min-w-0 space-y-3 border-x border-b border-line bg-island-2 p-4 text-[12px] text-ink-2 [overflow-wrap:anywhere]">
    {path.length > 1 && <button type="button" className="btn" onClick={() => setPath(previous => previous.slice(0, -1))}>Voltar à chamada anterior</button>}
    {loading && !details && <p role="status">Carregando detalhes da entrada…</p>}
    {error && <p role="alert">Não foi possível consultar os detalhes: {error}</p>}
    {details && <>
      <div><strong className="text-ink">{details.projectName} · {details.packageName || "pacote padrão"} · {details.symbolName}</strong>
        <p className="my-1 font-mono">{details.method.signature || details.method.name} · retorna {details.method.returnType}</p>
        <p className="my-1 break-all">{details.filePath}:{details.method.startLine}</p>
        <p className="my-1">Parâmetros declarados: {details.method.parameters.length ? details.method.parameters.join(", ") : "nenhum"}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => openIndexedSource(current.symbolId, details.method.id)}>Ver código</button>
        <button type="button" className="btn" onClick={() => { focusSymbol(current.symbolId, path.length === 1 ? "entrypoints" : "flow", current.callableId); void loadProjection(); }}>{path.length === 1 ? "Abrir contrato completo" : "Abrir fluxo completo"}</button>
        {path.length === 1 && <button type="button" className="btn" onClick={() => { focusSymbol(current.symbolId, "flow", current.callableId, false); void loadProjection(); }}>Abrir fluxo</button>}
      </div>
      {editorStatus && <p role="status">{editorStatus}</p>}
      <div><strong className="text-ink">Referências desta operação</strong>
        <p className="my-1">A análise estática identifica conexões possíveis; ela não comprova execução.</p>
        {details.occurrences.length === 0 && <p className="my-1">Nenhuma referência registrada para este método. Isso não comprova ausência de conexões.</p>}
        <ul className="m-0 list-none space-y-2 p-0">{details.occurrences.map(occurrence => <li key={occurrence.id} className="rounded-md border border-line bg-field p-2">
          <div className="flex flex-wrap items-center gap-2"><span className="chip">{occurrence.relationKind}</span><span className="chip">{STATES[occurrence.resolutionState] ?? occurrence.resolutionState}</span><span className="break-all font-mono text-ink">{occurrence.expression || occurrence.targetName}</span></div>
          <div className="mt-1 break-all">{occurrence.filePath}:{occurrence.line}</div>
          {occurrence.evidences.map((evidence, index) => <p className="my-1" key={`${evidence.rule}:${index}`}>{evidence.detail}{evidence.limitation ? ` · ${evidence.limitation}` : ""}</p>)}
          {occurrence.candidateSymbolIds.map(id => details.candidates.find(candidate => candidate.id === id)).filter(candidate => candidate !== undefined).map(candidate => <p key={candidate.id} className="my-1">Candidato: {candidate.projectName} · {candidate.qualifiedName || candidate.name}</p>)}
          <button type="button" className="btn mt-1" onClick={() => occurrence.filePath === details.filePath
            ? openIndexedSource(current.symbolId, details.method.id, occurrence.line)
            : openSource(occurrence.filePath, occurrence.line)}>Abrir evidência</button>
          {occurrence.candidateSymbolIds.length === 1 && occurrence.candidateCallableIds.length === 1 && details.candidates.some(candidate => candidate.id === occurrence.candidateSymbolIds[0]) && <button type="button" className="btn ml-2 mt-1" onClick={() => setPath(previous => [...previous, { symbolId: occurrence.candidateSymbolIds[0], callableId: occurrence.candidateCallableIds[0], label: occurrence.targetName }])}>{occurrence.resolutionState === "resolved_statically" ? "Inspecionar destino" : "Inspecionar candidato"}</button>}
        </li>)}</ul>
        {details.candidatesTruncated && <p>Há candidatos adicionais não exibidos nesta página.</p>}
        {details.hasMore && <button type="button" className="btn mt-2" disabled={loading} onClick={more}>{loading ? "Carregando…" : "Mostrar mais referências"}</button>}
      </div>
    </>}
  </div>;
}
