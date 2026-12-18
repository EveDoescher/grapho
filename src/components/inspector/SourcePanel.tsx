import { useEffect, useState } from "react";
import { ArrowLeft, Code2, ExternalLink, Settings2 } from "lucide-react";
import { apiOpenInEditor, apiReadSymbolSource } from "../../lib/tauriClient";
import { findMethodByReference, parseParam } from "../../lib/flowModel";
import { useEditorsStore } from "../../stores/useEditorsStore";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import type { MethodSummary, SymbolRecord } from "../../types/grapho";
import { CodeViewer } from "../shared/CodeViewer";

type Scope = "method" | "type" | "file";

export function SourcePanel() {
  const snapshot = useWorkspaceStore(state => state.activeSnapshot);
  const target = useWorkspaceStore(state => state.sourceTarget);
  const activeTab = useWorkspaceStore(state => state.activeTab);
  const projectionError = useWorkspaceStore(state => state.projectionError);
  const loadProjection = useWorkspaceStore(state => state.loadProjection);
  const closeSource = useWorkspaceStore(state => state.closeSource);
  const symbol = snapshot?.symbols.find(item => item.id === target?.symbolId);
  const method = symbol && target ? findMethodByReference(symbol, target.methodName) : null;
  const project = snapshot?.projects.find(item => item.id === symbol?.projectId);
  const path = symbol?.filePath.replaceAll("\\", "/");
  const projectRoot = project?.rootPath.replaceAll("\\", "/").replace(/\/$/, "");
  const relativePath = path && projectRoot && path.toLowerCase().startsWith(`${projectRoot.toLowerCase()}/`)
    ? path.slice(projectRoot.length + 1) : path;
  const fileName = relativePath?.slice(relativePath.lastIndexOf("/") + 1);

  return (
    <section id="workspace-source" aria-label="Código-fonte" className="island workspace-source flex h-full min-h-0 flex-col overflow-hidden"
      onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented) closeSource(); }}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-5 py-3">
        <button autoFocus type="button" className="btn" onClick={closeSource}><ArrowLeft size={15} /> {activeTab === "flow" ? "Voltar ao fluxo" : "Voltar à visão"}</button>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Code2 size={19} className="shrink-0 text-accent" />
          <div className="min-w-0">
            <h1 className="m-0 truncate text-base font-semibold text-ink" title={symbol?.filePath}>{fileName ?? "Código-fonte"}</h1>
            {relativePath && <p className="m-0 truncate font-mono text-xs text-ink-2" title={symbol?.filePath}>{project ? `${project.name} · ` : ""}{relativePath}</p>}
          </div>
        </div>
        {method && <p className="m-0 max-w-[32%] truncate font-mono text-xs text-ink-2" title={method.signature}>{method.signature || `${method.name}()`}</p>}
      </header>
      {snapshot && target && symbol
        ? <SourceContent key={JSON.stringify([snapshot.environment.id, snapshot.indexRevision, target.symbolId, target.methodName, target.line])} envId={snapshot.environment.id} symbol={symbol} method={method} line={target.line} />
        : <div className="flex flex-wrap items-center gap-3 p-4">
          <p className="m-0 text-sm text-ink-2" role="status">{snapshot?.partial
            ? projectionError ? `Não foi possível localizar o código. ${projectionError}` : "Localizando o arquivo indexado…"
            : "A estrutura selecionada está indisponível na análise atual."}</p>
          {snapshot?.partial && projectionError && <button type="button" className="btn" onClick={() => void loadProjection()}>Tentar novamente</button>}
        </div>}
    </section>
  );
}

function SourceContent({ envId, symbol, method, line }: { envId: number; symbol: SymbolRecord; method: MethodSummary | null; line?: number }) {
  const [scope, setScope] = useState<Scope>(() => {
    if (line !== undefined && (line < symbol.startLine || line > symbol.endLine)) return "file";
    return method && (line === undefined || (line >= method.startLine && line <= method.endLine)) ? "method" : "type";
  });
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ scope: Scope; text: string; error?: string } | null>(null);
  const [editorStatus, setEditorStatus] = useState("");
  const [editorError, setEditorError] = useState("");
  const [openingEditor, setOpeningEditor] = useState(false);
  const [chosenEditorId, setChosenEditorId] = useState("");
  const openEditorSettings = useWorkspaceStore(state => state.openEditorSettings);
  const editors = useEditorsStore(state => state.editors);
  const defaultEditorId = useEditorsStore(state => state.defaultId);
  const editor = editors.find(item => item.id === chosenEditorId) ?? editors.find(item => item.id === defaultEditorId) ?? editors[0];

  useEffect(() => {
    let active = true;
    const methodExcerpt = scope === "method" && method;
    const start = scope === "file" ? 1 : methodExcerpt ? Math.max(symbol.startLine, method.startLine - 4) : symbol.startLine;
    const end = scope === "file" ? 2147483647 : methodExcerpt ? Math.min(symbol.endLine, method.endLine + 4) : symbol.endLine;
    void apiReadSymbolSource(symbol.filePath, start, end)
      .then(text => { if (active) setResult({ scope, text }); })
      .catch(error => { if (active) setResult({ scope, text: "", error: error instanceof Error ? error.message : String(error) }); });
    return () => { active = false; };
  }, [symbol.filePath, symbol.startLine, symbol.endLine, method, scope]);

  const openEditor = async () => {
    if (!editor) return;
    setEditorStatus("");
    setEditorError("");
    setOpeningEditor(true);
    try {
      await apiOpenInEditor(editor.executable, editor.kind, symbol.filePath, line ?? method?.startLine ?? symbol.startLine, envId);
      setEditorStatus(`Arquivo enviado para ${editor.name}.`);
    } catch (error) {
      setEditorError(`Não foi possível abrir o editor. ${String(error)}`);
    } finally {
      setOpeningEditor(false);
    }
  };

  const scopes: { id: Scope; label: string }[] = [
    ...(method ? [{ id: "method" as const, label: "Método" }] : []),
    { id: "type", label: "Declaração" },
    { id: "file", label: "Arquivo completo" },
  ];
  const current = result?.scope === scope ? result : null;
  const focusLine = line ?? (method && current?.text ? findDeclarationLine(current.text, method) : undefined) ?? method?.startLine ?? symbol.startLine;

  const scopeControls = <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Trecho exibido">
    {scopes.map(option => (
      <button key={option.id} type="button" className="btn btn-ghost aria-pressed:!bg-select" aria-pressed={scope === option.id} onClick={() => { setScope(option.id); setSearch(""); }}>
        {option.label}
      </button>
    ))}
  </div>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-2.5">
        {scopeControls}
        <div className="flex flex-wrap items-center gap-2">
          {editors.length > 1 && editor && <select className="input !w-auto" aria-label="Editor externo" value={editor.id} onChange={event => setChosenEditorId(event.target.value)}>
            {editors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>}
          {editor && <button type="button" className="btn" disabled={openingEditor} onClick={() => void openEditor()}>
            <ExternalLink size={14} /> {openingEditor ? "Abrindo…" : `Abrir em ${editor.name}`}
          </button>}
          <button type="button" className="btn btn-ghost" onClick={openEditorSettings}><Settings2 size={14} /> {editor ? "Editores" : "Configurar editor externo"}</button>
        </div>
      </div>
      {editorStatus && <p role="status" className="m-0 px-5 py-2 text-xs text-ink-2">{editorStatus}</p>}
      {editorError && <p role="alert" className="m-0 px-5 py-2 text-xs text-[var(--c-rose)]">{editorError}</p>}
      {current?.error && <p role="alert" className="m-0 p-5 text-sm text-ink">Não foi possível ler o código. {current.error}</p>}
      {!current && <p role="status" className="m-0 p-5 text-sm text-ink-2">Carregando código-fonte…</p>}
      {current?.text && <CodeViewer snippet={current.text}
        focusLine={focusLine}
        parameterNames={method?.parameters.map((parameter, index) => parseParam(parameter, method.typedParameters?.[index]).name).filter(Boolean)}
        search={search} onSearchChange={setSearch} />}
      {current && !current.error && !current.text && <p className="m-0 p-5 text-sm text-ink-2">O trecho selecionado está vazio.</p>}
    </div>
  );
}

function findDeclarationLine(snippet: string, method: MethodSummary): number | undefined {
  const escapedName = method.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declaration = new RegExp(`(?:^|\\s)${escapedName}\\s*\\(`);
  for (const row of snippet.split("\n")) {
    const match = /^\s*(\d+)\s*\|\s?(.*)$/.exec(row);
    if (!match) continue;
    const line = Number(match[1]);
    if (line < method.startLine || line > method.endLine) continue;
    const text = match[2].trimStart();
    if (/^(@|\/\/|\/\*|\*)/.test(text)) continue;
    const found = declaration.exec(text);
    if (found && !/["'=]/.test(text.slice(0, found.index))) return line;
  }
  return undefined;
}
