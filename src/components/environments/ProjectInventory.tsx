import { useEffect, useMemo, useState } from "react";
import { apiGetFileDiagnostics, apiGetProjectInventory, type InventoryPage } from "../../lib/tauriClient";
import type { AnalysisDiagnostic } from "../../types/grapho";

const PAGE_SIZE = 50;
const STATUS: Record<string, string> = {
  complete: "Analisado", partial: "Análise parcial", failed: "Falha", excluded: "Excluído", metadata_only: "Somente metadados",
};

function MoreFileDiagnostics({ envId, projectId, revision, filePath }: { envId: number; projectId: number; revision: number; filePath: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<{ diagnostics: AnalysisDiagnostic[]; hasMore: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setResult(null); setError("");
    void apiGetFileDiagnostics(envId, projectId, revision, filePath, 5 + page * 50)
      .then(value => { if (active) setResult(value); })
      .catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [open, envId, projectId, revision, filePath, page]);
  return <details className="mt-1" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">Ver diagnósticos adicionais</summary>
    {open && <div className="mt-1">
      {error ? <p role="alert">Não foi possível carregar os diagnósticos: {error}</p> : !result ? <p role="status">Carregando diagnósticos…</p> : <>
        {result.diagnostics.length === 0 ? <p>Não há mais diagnósticos para este arquivo.</p> : result.diagnostics.map((d, i) => <div key={`${d.code}:${d.line}:${i}`} className="mt-1 break-words">{d.severity} · {d.code}{d.line > 0 ? ` · linha ${d.line}` : ""}: {d.message}</div>)}
        <div className="mt-1 flex items-center gap-2"><button type="button" className="btn !h-7" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Anterior</button><span>Página {page + 1}</span><button type="button" className="btn !h-7" disabled={!result.hasMore} onClick={() => setPage(p => p + 1)}>Próxima</button></div>
      </>}
    </div>}
  </details>;
}

export function ProjectInventory({ envId, projectId, indexedAt, indexRevision }: {
  envId: number; projectId: number; indexedAt: number; indexRevision: number | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<InventoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const byFile = useMemo(() => {
    const grouped = new Map<string, AnalysisDiagnostic[]>();
    if (open) for (const diagnostic of result?.diagnostics ?? []) {
      const entries = grouped.get(diagnostic.filePath) ?? [];
      entries.push(diagnostic);
      grouped.set(diagnostic.filePath, entries);
    }
    return grouped;
  }, [open, result]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setError(""); setResult(null);
    if (indexRevision == null) { setLoading(false); setError("Versão da análise indisponível. Reabra o ambiente."); return () => { active = false; }; }
    void apiGetProjectInventory(envId, projectId, indexRevision, status || null, page * PAGE_SIZE, PAGE_SIZE)
      .then(value => { if (active) setResult(value); })
      .catch(reason => { if (active) setError(String(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, envId, projectId, indexedAt, indexRevision, status, page]);

  return <details className="mt-3 rounded-lg border border-line bg-island-2 p-2.5" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-[12px] font-semibold text-ink">Cobertura e arquivos analisados</summary>
    {open && <div className="mt-2 space-y-2 text-[11.5px] text-ink-2">
      <p className="m-0">A situação indica o resultado da análise registrada. Pastas excluídas aparecem como entradas, sem enumerar seus arquivos internos.</p>
      <label className="flex flex-wrap items-center gap-2">Situação
        <select className="input !h-8" value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}>
          <option value="">Todas</option><option value="complete">Analisados</option><option value="partial">Parciais</option>
          <option value="failed">Falhas</option><option value="excluded">Excluídos</option><option value="metadata_only">Somente metadados</option>
        </select>
      </label>
      {loading && <p role="status" className="m-0">Carregando arquivos…</p>}
      {error && <p role="alert" className="m-0" style={{ color: "var(--c-rose)" }}>Não foi possível consultar o inventário: {error}</p>}
      {!loading && result && <>
        {result.diagnosticsTruncated && <p className="m-0">Alguns arquivos têm mais de cinco diagnósticos; apenas os cinco primeiros de cada arquivo são exibidos.</p>}
        {result.entries.length === 0 ? <p className="m-0">Nenhuma entrada encontrada para este filtro.</p> : <ul className="m-0 list-none space-y-1 p-0">
          {result.entries.map((entry, index) => <li key={`${entry.filePath}:${index}`} className="rounded-md border border-line bg-field px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-2"><span className="chip">{STATUS[entry.status] ?? entry.status}</span><span className="break-all font-mono text-ink">{entry.relativePath}</span></div>
            <div className="mt-1">{entry.language} · {entry.encoding}{entry.linesCount ? ` · ${entry.linesCount} linhas` : ""}{entry.reason ? ` · ${entry.reason}` : ""}</div>
            {(byFile.get(entry.filePath) ?? []).map((d, i) => <div key={`${d.code}:${d.line}:${i}`} className="mt-1 break-words">{d.severity} · {d.code}{d.line > 0 ? ` · linha ${d.line}` : ""}: {d.message}</div>)}
            {result.diagnosticsTruncated && (byFile.get(entry.filePath)?.length ?? 0) === 5 && indexRevision != null && <MoreFileDiagnostics envId={envId} projectId={projectId} revision={indexRevision} filePath={entry.filePath} />}
          </li>)}
        </ul>}
        <div className="flex items-center gap-2"><button type="button" className="btn !h-7" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Anterior</button><span>Página {page + 1}</span><button type="button" className="btn !h-7" disabled={!result.hasMore} onClick={() => setPage(p => p + 1)}>Próxima</button></div>
      </>}
    </div>}
  </details>;
}
