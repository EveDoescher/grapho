import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { parseEndpointSearch, searchStructural, type StructuralSearchItem as PaletteItem } from "../../lib/structuralSearch";
import { searchDesktopStructure } from "../../lib/desktopStructuralSearch";
import { BoundaryIcon, RoleBadge } from "../icons/EnvIcons";
import { LanguageIcon } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { apiCancelProjectTextSearch, apiOpenInEditor, apiSearchProjectText, isTauriRuntime, type TextSearchResult } from "../../lib/tauriClient";
import { useEditorsStore } from "../../stores/useEditorsStore";
import { RelationSearchPanel } from "./RelationSearchPanel";

export function CommandPalette() {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const openEndpoints = useWorkspaceStore((s) => s.commandPaletteEndpoints);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const loadProjection = useWorkspaceStore((s) => s.loadProjection);
  const activeTab = useWorkspaceStore((s) => s.activeTab);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const excludedDirectories = useWorkspaceStore((s) => s.excludedDirectories);
  const openEditorSettings = useWorkspaceStore((s) => s.openEditorSettings);
  const editors = useEditorsStore((s) => s.editors);
  const defaultEditorId = useEditorsStore((s) => s.defaultId);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [mode, setMode] = useState<"elements" | "endpoints" | "relations" | "text">("elements");
  const [textResult, setTextResult] = useState<TextSearchResult | null>(null);
  const [textError, setTextError] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchStopped, setSearchStopped] = useState(false);
  const [editorMessage, setEditorMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const endpointRef = useRef<HTMLTextAreaElement>(null);
  const endpointSearch = parseEndpointSearch(query);
  const isCurl = /^\s*curl(?:\.exe)?(?:\s|$)/i.test(query);
  const isStructural = mode === "elements" || mode === "endpoints";
  const entriesOnly = mode === "endpoints" || endpointSearch.request !== null;
  const projectScope = mode === "endpoints" ? filterProjectId : null;
  const opensContract = mode === "endpoints" && activeTab === "entrypoints" && !isCurl;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      setSearchStopped(false);
      setMode(openEndpoints ? "endpoints" : "elements");
    }
  }, [open, openEndpoints]);

  useEffect(() => {
    if (open) {
      setCursor(0);
      (mode === "endpoints" ? endpointRef.current : inputRef.current)?.focus();
    }
  }, [open, mode]);

  useEffect(() => {
    if (!open || mode !== "text" || !snapshot || query.trim().length < 2 || searchStopped) {
      setTextResult(null); setTextError(""); setSearching(false); return;
    }
    let active = true;
    setSearching(true); setTextError(""); setTextResult(null);
    const timer = window.setTimeout(() => {
      const excluded = excludedDirectories.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
      apiSearchProjectText(snapshot.environment.id, query, excluded)
        .then(result => { if (active) setTextResult(result); })
        .catch(error => { if (active) setTextError(String(error)); })
        .finally(() => { if (active) setSearching(false); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, mode, query, snapshot?.environment.id, excludedDirectories, searchStopped]);

  const [filtered, setFiltered] = useState<PaletteItem[]>([]);
  const [structuralSearching, setStructuralSearching] = useState(false);
  const [structuralHasMore, setStructuralHasMore] = useState(false);
  const [structuralError, setStructuralError] = useState("");
  const structuralGeneration = useRef(0);

  useEffect(() => {
    const generation = ++structuralGeneration.current;
    if (!snapshot || !open || !isStructural || endpointSearch.error) {
      setFiltered([]); setStructuralSearching(false); setStructuralHasMore(false); return;
    }
    let active = true;
    setFiltered([]); setStructuralHasMore(false); setStructuralSearching(true); setStructuralError("");
    const timer = window.setTimeout(() => {
      const limit = query.trim() ? 28 : 24;
      const revision = snapshot.indexRevision;
      const request = isTauriRuntime() && revision !== undefined
        ? searchDesktopStructure(snapshot, endpointSearch.query, 0, limit, entriesOnly, projectScope)
        : searchStructural(snapshot, endpointSearch.query, limit, () => !active, entriesOnly, projectScope);
      void request
        .then(result => {
          if (active && result) { setFiltered(result.items); setStructuralHasMore(result.hasMore); }
        })
        .catch(error => { if (active) setStructuralError(String(error)); })
        .finally(() => { if (active) setStructuralSearching(false); });
    }, query.trim() ? 100 : 0);
    return () => { active = false; if (structuralGeneration.current === generation) structuralGeneration.current++; window.clearTimeout(timer); };
  }, [snapshot, open, isStructural, entriesOnly, projectScope, query]);

  if (!open || !snapshot) return null;

  const loadMore = () => {
    if (structuralSearching || snapshot.indexRevision === undefined) return;
    const generation = structuralGeneration.current;
    setStructuralSearching(true); setStructuralError("");
    void searchDesktopStructure(snapshot, endpointSearch.query, filtered.length, 28, entriesOnly, projectScope)
      .then(page => {
        if (generation === structuralGeneration.current && page) {
          setFiltered(items => [...items, ...page.items]);
          setStructuralHasMore(page.hasMore);
        }
      })
      .catch(error => { if (generation === structuralGeneration.current) setStructuralError(String(error)); })
      .finally(() => { if (generation === structuralGeneration.current) setStructuralSearching(false); });
  };

  const activate = (item: PaletteItem) => {
    if (item.projectId !== undefined) {
      setFilterProjectId(item.projectId);
      setActiveTab(item.tab);
    } else if (item.symbolId) {
      focusSymbolInTab(item.symbolId, opensContract ? "entrypoints" : item.tab, item.methodName);
      if (opensContract) void loadProjection();
    }
    setOpen(false);
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    setCursor(0);
    setSearchStopped(false);
  };

  const navigateResults = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!isStructural || event.shiftKey) return;
    if (event.key === "ArrowDown" && filtered.length) {
      event.preventDefault();
      setCursor(current => Math.min(current + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp" && filtered.length) {
      event.preventDefault();
      setCursor(current => Math.max(current - 1, 0));
    } else if (event.key === "Enter" && filtered[cursor] && !structuralSearching && !endpointSearch.error) {
      event.preventDefault();
      activate(filtered[cursor]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 pb-3 pt-[min(11vh,5rem)]"
      style={{ background: "rgba(0, 0, 0, 0.45)", backdropFilter: "blur(4px)" }}
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-label="Busca rapida"
        aria-modal="true"
        className="island flex max-h-full w-full max-w-[620px] flex-col overflow-hidden [overflow-wrap:anywhere]"
        style={{ background: "var(--island-solid)", boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
          <Search size={17} strokeWidth={1.8} className="shrink-0 text-ink-3" />
          {mode === "endpoints" ? <textarea
            ref={endpointRef}
            rows={2}
            value={query}
            onChange={event => changeQuery(event.target.value)}
            onKeyDown={navigateResults}
            aria-label="Buscar endpoint ou fluxo por cURL"
            placeholder="GET /api/pedidos/{id} ou cole um comando cURL"
            className="min-w-0 flex-1 resize-none bg-transparent font-mono text-[12px] text-ink placeholder:text-ink-3 focus:outline-none"
          /> : <input
            ref={inputRef}
            type="text"
            aria-label="Buscar no ambiente"
            value={query}
            onChange={event => changeQuery(event.target.value)}
            onPaste={event => {
              const pasted = event.clipboardData.getData("text");
              if (mode !== "elements" || !/^\s*curl(?:\.exe)?(?:\s|$)/i.test(pasted)) return;
              event.preventDefault();
              setMode("endpoints");
              changeQuery(pasted);
            }}
            onKeyDown={navigateResults}
            placeholder="Buscar projeto, endpoint, classe, método, tabela ou integração"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-3 focus:outline-none"
          />}
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-6 !w-6"
            aria-label="Fechar busca"
            onClick={() => setOpen(false)}
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-line px-3.5 py-2" role="group" aria-label="Tipo de busca">
          <button type="button" className="btn aria-pressed:!bg-select" aria-pressed={mode === "elements"} onClick={() => setMode("elements")}>Elementos</button>
          <button type="button" className="btn aria-pressed:!bg-select" aria-pressed={mode === "endpoints"} onClick={() => setMode("endpoints")}>Endpoints e cURL</button>
          <button type="button" className="btn aria-pressed:!bg-select" aria-pressed={mode === "relations"} onClick={() => setMode("relations")}>Relações</button>
          <button type="button" className="btn aria-pressed:!bg-select" aria-pressed={mode === "text"} onClick={() => setMode("text")}>Texto nos arquivos</button>
        </div>

        {isStructural && endpointSearch.request && <p className="m-0 border-b border-line px-4 py-2 font-mono text-[11px] text-ink-2">{endpointSearch.request}</p>}
        <div className="min-h-0 max-h-[380px] overflow-y-auto p-1.5">
          {mode === "relations" ? <RelationSearchPanel snapshot={snapshot} query={query} /> : mode === "text" ? (
            <div className="space-y-2 p-2 text-[12px] text-ink-2" aria-live="polite">
              {query.trim().length < 2 ? <p>Digite ao menos dois caracteres para buscar nos arquivos dos projetos abertos.</p> : textError ? <p>Não foi possível concluir a operação: {textError}</p> : searchStopped ? <p>Busca cancelada. Altere o texto para pesquisar novamente.</p> : searching ? <div className="flex items-center gap-3"><span>Pesquisando arquivos…</span><button type="button" className="btn" onClick={() => { setSearchStopped(true); void apiCancelProjectTextSearch().catch(error => setTextError(String(error))); }}>Cancelar busca</button></div> : textResult && <>
                <p>{textResult.filesSearched} arquivos pesquisados · {textResult.matches.length} ocorrências{textResult.truncated ? " · limite de 100 resultados atingido; refine a busca" : ""}{textResult.skippedFiles ? ` · ${textResult.skippedFiles} arquivos ou pastas não puderam ser pesquisados` : ""}</p>
                <p>Arquivos binários e pastas excluídas não são pesquisados.</p>
                {textResult.skippedDetails.length > 0 && <details><summary className="cursor-pointer">Ver arquivos ou pastas não pesquisados</summary><ul className="mt-1 space-y-1">{textResult.skippedDetails.map((item, i) => <li key={`${item.path}:${i}`} className="break-all">{item.projectName} · {item.path}: {item.reason}</li>)}</ul>{textResult.skippedFiles > textResult.skippedDetails.length && <p>Exibindo os primeiros {textResult.skippedDetails.length} itens.</p>}</details>}
                {textResult.matches.length === 0 && <p>Nenhuma ocorrência encontrada nos arquivos pesquisados.</p>}
                {editorMessage && <p role="status">{editorMessage}</p>}
                {textResult.matches.map((match, i) => <div key={`${match.filePath}:${match.line}:${i}`} className="rounded-md border border-line p-2">
                  <div className="break-all font-mono text-ink">{match.projectName} · {match.relativePath}:{match.line}</div>
                  <div className="mt-1 break-all font-mono text-ink-2">{match.excerpt}</div>
                  <button type="button" className="btn mt-2" onClick={() => {
                    const editor = editors.find(e => e.id === defaultEditorId) ?? editors[0];
                    if (!editor) { setOpen(false); openEditorSettings(); return; }
                    setEditorMessage("Abrindo arquivo no editor…");
                    apiOpenInEditor(editor.executable, editor.kind, match.filePath, match.line, snapshot.environment.id)
                      .then(() => setEditorMessage(`Solicitação enviada para ${editor.name}.`))
                      .catch(error => setEditorMessage(`Não foi possível abrir o arquivo: ${String(error)}`));
                  }}>Abrir no editor · linha {match.line}</button>
                </div>)}
              </>}
            </div>
          ) : endpointSearch.error ? (
            <div className="p-6 text-center text-[12px] text-ink-3" role="status">{endpointSearch.error}</div>
          ) : structuralSearching && filtered.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-ink-3" role="status">Pesquisando elementos…</div>
          ) : structuralError && filtered.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-ink-3" role="alert">Não foi possível pesquisar elementos: {structuralError}</div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-ink-3">
              {entriesOnly ? "Nenhuma entrada encontrada para esta busca." : "Nenhum elemento encontrado."}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-selected={idx === cursor}
                className="row flex w-full items-center gap-3 px-3 py-2 text-left"
                onMouseEnter={() => setCursor(idx)}
                onClick={() => activate(item)}
              >
                {item.language ? (
                  <LanguageIcon language={item.language} version={item.version} size={20} />
                ) : item.boundaryKind ? (
                  <BoundaryIcon kind={item.boundaryKind} size={17} />
                ) : item.kindIcon ? (
                  <SymbolIcon kind={item.kindIcon} stereotype={item.stereotype} size={17} />
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 font-mono text-[12px] font-medium text-ink">
                      {item.title}
                    </span>
                    {item.stereotype && <RoleBadge stereotype={item.stereotype} />}
                  </div>
                  <div className="text-[11px] text-ink-3">{item.subtitle}</div>
                </div>

                <span className="chip shrink-0">{item.category === "Entrada" ? opensContract ? "Contrato" : "Fluxo" : item.category}</span>
                {idx === cursor && (
                  <CornerDownLeft size={13} className="shrink-0 text-ink-3" />
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-1.5 font-mono text-[10.5px] text-ink-3">
          <span>{mode === "endpoints" ? projectScope === null ? "Todos os projetos · Enter para abrir" : `Projeto ${snapshot.projects.find(project => project.id === projectScope)?.name ?? projectScope} · Enter para abrir` : mode === "elements" ? "Setas para navegar · Enter para abrir" : mode === "relations" ? "Relações registradas pela análise estática" : "Busca textual independente da análise"}</span>
          {structuralError && filtered.length > 0 && <span role="alert">Falha ao carregar mais: {structuralError}</span>}
          {isStructural && !endpointSearch.error && structuralHasMore && isTauriRuntime() && snapshot.indexRevision !== undefined &&
            <button type="button" className="btn" onClick={loadMore} disabled={structuralSearching}>{structuralSearching ? "Carregando…" : "Mostrar mais"}</button>}
          <span>ESC para fechar</span>
        </div>
      </div>
    </div>
  );
}
