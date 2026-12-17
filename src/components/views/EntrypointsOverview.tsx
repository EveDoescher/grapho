import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { apiSearchEnvironmentStructure } from "../../lib/tauriClient";
import { parseEndpointSearch, type StructuralSearchItem } from "../../lib/structuralSearch";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { EntryQuickDetails } from "./EntryQuickDetails";

const PAGE_SIZE = 40;

/** List indexed entries without transferring the workspace call graph. */
export function EntrypointsOverview() {
  const snapshot = useWorkspaceStore(s => s.activeSnapshot);
  const projectId = useWorkspaceStore(s => s.filterProjectId);
  const setProjectId = useWorkspaceStore(s => s.setFilterProjectId);
  const projectionLoading = useWorkspaceStore(s => s.projectionLoading);
  const projectionError = useWorkspaceStore(s => s.projectionError);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<StructuralSearchItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const search = parseEndpointSearch(query);

  const requestPage = (offset: number, current: number) => {
    if (!snapshot || snapshot.indexRevision === undefined || search.error) return;
    setLoading(true); setError("");
    void apiSearchEnvironmentStructure(snapshot.environment.id, snapshot.indexRevision, search.query, offset, PAGE_SIZE, "Entrada", projectId)
      .then(page => {
        if (current !== generation.current || page.cancelled) return;
        setItems(previous => offset ? [...previous, ...page.items] : page.items);
        setHasMore(page.hasMore);
      })
      .catch(reason => { if (current === generation.current) setError(String(reason)); })
      .finally(() => { if (current === generation.current) setLoading(false); });
  };

  useEffect(() => {
    const current = ++generation.current;
    setItems([]); setHasMore(false); setError(""); setLoading(!search.error);
    const timer = window.setTimeout(() => requestPage(0, current), search.query ? 150 : 0);
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [snapshot?.environment.id, snapshot?.indexRevision, projectId, search.query, search.error]);

  if (!snapshot) return null;
  return <div className="flex h-full min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere]">
    <div className="shrink-0 border-b border-line px-5 py-4">
      <h2 className="m-0 text-[15px] font-semibold text-ink">Contratos</h2>
      <p className="mb-3 mt-1 text-[12px] text-ink-2">Abra uma operação para consultar a requisição, o retorno declarado e os modelos de teste. Pesquise por rota, controller ou cURL.</p>
      <label className="mb-2 flex items-center gap-2 text-[12px] text-ink-2"><span className="shrink-0">Projeto</span>
        <select className="input min-w-0 flex-1 !h-8" value={projectId ?? ""} onChange={event => setProjectId(event.target.value ? Number(event.target.value) : null)}>
          <option value="">Todos os projetos</option>
          {snapshot.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 rounded-md border border-line bg-field px-3 py-2">
        <Search size={15} className="shrink-0 text-ink-3" />
        <textarea rows={2} value={query} onChange={event => setQuery(event.target.value)} placeholder="Método e rota, operação SOAP ou comando cURL" aria-label="Buscar contratos" className="min-w-0 flex-1 resize-none bg-transparent text-[13px] text-ink focus:outline-none" />
      </label>
      {search.request && <p className="mb-0 mt-2 font-mono text-[11px] text-ink-2">{search.request}</p>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-4" aria-live="polite">
      {error && <p role="alert" className="text-[12px] text-ink">Não foi possível pesquisar entradas: {error}</p>}
      {projectionError && <p role="alert" className="text-[12px] text-ink">Não foi possível carregar os detalhes: {projectionError}</p>}
      {search.error && <p role="status" className="text-[12px] text-ink-2">{search.error}</p>}
      {!loading && !error && !search.error && items.length === 0 && <p className="text-[12px] text-ink-2">Nenhuma entrada encontrada na análise. A busca textual pode localizar rotas não reconhecidas.</p>}
      <ul className="m-0 list-none space-y-2 p-0">
        {items.map(item => {
          const expanded = selectedId === item.id;
          const open = (tab: "entrypoints" | "flow") => {
            if (!item.symbolId) return;
            const state = useWorkspaceStore.getState();
            state.focusSymbolInTab(item.symbolId, tab, item.methodName, false);
            void state.loadProjection();
          };
          return <li key={item.id} className="overflow-hidden rounded-lg border border-line bg-island-2">
            <div className="flex w-full flex-wrap items-center justify-between gap-3 px-3 py-3">
              <span className="min-w-0 flex-1 basis-48"><span className="block font-mono text-[12px] font-semibold text-ink">{item.title}</span><span className="mt-1 block text-[11px] text-ink-2">{item.subtitle}</span></span>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn" aria-label={`Abrir contrato de ${item.title}`} onClick={() => open("entrypoints")}>Abrir contrato</button>
                {search.request && <button type="button" className="btn btn-ghost" aria-label={`Abrir fluxo de ${item.title}`} onClick={() => open("flow")}>Abrir fluxo</button>}
                <button type="button" className="btn btn-ghost" aria-expanded={expanded} onClick={() => setSelectedId(expanded ? null : item.id)}>{expanded ? "Recolher referências" : "Referências"}</button>
              </div>
            </div>
            {expanded && snapshot.indexRevision !== undefined && <EntryQuickDetails key={`${snapshot.environment.id}:${snapshot.indexRevision}:${item.id}`} envId={snapshot.environment.id} revision={snapshot.indexRevision} item={item} />}
          </li>;
        })}
      </ul>
      {loading && <p role="status" className="text-[12px] text-ink-2">Pesquisando entradas…</p>}
      {projectionLoading && <p role="status" className="text-[12px] text-ink-2">Carregando detalhes e conexões…</p>}
      {hasMore && <button type="button" className="btn mt-3" disabled={loading} onClick={() => requestPage(items.length, generation.current)}>Mostrar mais entradas</button>}
    </div>
  </div>;
}
