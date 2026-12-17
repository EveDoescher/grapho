import { useEffect, useRef, useState } from "react";
import { apiSearchEnvironmentRelations, type RelationSearchHit } from "../../lib/tauriClient";
import type { EnvironmentSnapshot } from "../../types/grapho";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

const STATES: Record<string, string> = {
  resolved_statically: "resolvida estaticamente", multiple_candidates: "múltiplos candidatos",
  unresolved: "não resolvida", external: "externa",
};

export function RelationSearchPanel({ snapshot, query }: { snapshot: EnvironmentSnapshot; query: string }) {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [items, setItems] = useState<RelationSearchHit[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const focus = useWorkspaceStore(s => s.focusSymbolInTab);
  const close = useWorkspaceStore(s => s.setCommandPaletteOpen);

  const request = (offset: number, current: number) => {
    if (snapshot.indexRevision === undefined) { setError("Revisão da análise indisponível."); return; }
    setLoading(true); setError("");
    void apiSearchEnvironmentRelations(snapshot.environment.id, snapshot.indexRevision, projectId, query, offset)
      .then(page => {
        if (generation.current !== current || page.cancelled) return;
        setItems(previous => offset ? [...previous, ...page.items] : page.items);
        setHasMore(page.hasMore);
      })
      .catch(reason => { if (generation.current === current) setError(String(reason)); })
      .finally(() => { if (generation.current === current) setLoading(false); });
  };

  useEffect(() => {
    const current = ++generation.current;
    setItems([]); setHasMore(false); setError("");
    const timer = window.setTimeout(() => request(0, current), query.trim() ? 150 : 0);
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [snapshot.environment.id, snapshot.indexRevision, projectId, query]);

  return <div className="space-y-2 p-2 text-[12px] text-ink-2">
    <p className="m-0">Relações extraídas pela análise estática, inclusive referências ambíguas e não resolvidas.</p>
    <label className="flex items-center gap-2">Projeto
      <select className="input !h-8" value={projectId ?? ""} onChange={event => setProjectId(event.target.value ? Number(event.target.value) : null)}>
        <option value="">Todos os projetos</option>
        {snapshot.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </label>
    {error && <p role="alert">Não foi possível pesquisar relações: {error}</p>}
    {!loading && !error && items.length === 0 && <p>Nenhuma relação encontrada na análise. A busca textual pode encontrar referências não extraídas.</p>}
    <ul className="m-0 list-none space-y-1 p-0">{items.map(hit => <li key={hit.id}>
      <button type="button" className="row flex w-full flex-col items-start gap-1 border border-line px-3 py-2 text-left"
        onClick={() => { focus(hit.sourceSymbolId, "flow", hit.sourceCallableId); close(false); }}>
        <span className="break-all font-mono text-ink">{hit.expression || hit.targetName}</span>
        <span>{hit.relationKind} · {STATES[hit.resolutionState] ?? hit.resolutionState}{hit.candidateCount ? ` · ${hit.candidateCount} candidato(s)` : ""}</span>
        <span className="break-all">{hit.projectName} · {hit.sourceName} · {hit.filePath}:{hit.line}</span>
      </button>
    </li>)}</ul>
    {loading && <p role="status">Pesquisando relações…</p>}
    {hasMore && <button type="button" className="btn" disabled={loading} onClick={() => request(items.length, generation.current)}>Mostrar mais</button>}
  </div>;
}
