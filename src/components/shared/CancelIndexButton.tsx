import { useEffect, useState } from "react";
import { apiCancelProjectIndexing, apiGetIndexProgress, type IndexProgress } from "../../lib/tauriClient";

const STAGES: Record<string, string> = {
  starting: "Preparando análise",
  fingerprint_before: "Verificando arquivos antes da análise",
  discovery: "Localizando arquivos e módulos",
  java: "Analisando arquivos Java",
  cobol: "Analisando COBOL e copybooks",
  ecosystem: "Analisando configurações e páginas",
  fingerprint_after: "Verificando alterações nos arquivos",
  commit: "Gravando resultados",
  linking: "Reconstruindo conexões",
  snapshot: "Preparando visualização",
};

/** Cancellation rolls back the update until the final publication starts. */
export function CancelIndexButton() {
  const [status, setStatus] = useState<"idle" | "requesting" | "requested" | "finishing" | "error">("idle");
  const [progress, setProgress] = useState<IndexProgress | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try { const next = await apiGetIndexProgress(); if (active) setProgress(next); }
      catch { if (active) setProgress(null); }
      if (active) timer = setTimeout(poll, 500);
    };
    void poll();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, []);
  return <div className="inline-flex flex-wrap items-center gap-2" role="status">
    <span className="text-[11px] text-ink-2">{progress ? STAGES[progress.stage] ?? "Processando" : "Preparando operação"}{progress?.completed != null && progress.total != null ? ` · ${progress.completed} de ${progress.total}` : ""}</span>
    <button type="button" className="btn" disabled={status === "requesting" || status === "requested" || status === "finishing"}
      title="A análise pode ser cancelada até a publicação final; os resultados anteriores serão preservados."
      onClick={() => {
        setStatus("requesting");
        void apiCancelProjectIndexing().then(accepted => setStatus(accepted ? "requested" : "finishing")).catch(() => setStatus("error"));
      }}>
      {status === "requesting" ? "Solicitando…" : status === "requested" ? "Cancelando após etapa atual…" : status === "finishing" ? "Finalizando gravação…" : status === "error" ? "Tentar cancelar novamente" : "Cancelar análise"}
    </button>
    {status === "error" && <span>Não foi possível solicitar o cancelamento.</span>}
  </div>;
}
