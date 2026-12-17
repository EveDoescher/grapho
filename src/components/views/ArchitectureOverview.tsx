import { useEffect, useState } from "react";
import { apiGetArchitectureOverview, type ArchitectureOverview as Overview } from "../../lib/tauriClient";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { LanguageIcon } from "../icons/LanguageIcon";

export function ArchitectureOverview() {
  const snapshot = useWorkspaceStore(s => s.activeSnapshot);
  const projectId = useWorkspaceStore(s => s.filterProjectId);
  const setProjectId = useWorkspaceStore(s => s.setFilterProjectId);
  const setActiveTab = useWorkspaceStore(s => s.setActiveTab);
  const loadProjection = useWorkspaceStore(s => s.loadProjection);
  const projectionLoading = useWorkspaceStore(s => s.projectionLoading);
  const projectionError = useWorkspaceStore(s => s.projectionError);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!snapshot || snapshot.indexRevision === undefined) return;
    let active = true;
    setOverview(null); setError("");
    void apiGetArchitectureOverview(snapshot.environment.id, snapshot.indexRevision, projectId)
      .then(result => { if (active) setOverview(result); })
      .catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [snapshot?.environment.id, snapshot?.indexRevision, projectId]);

  if (!snapshot) return null;
  const projects = snapshot.projects;
  const name = (id: number) => projects.find(project => project.id === id)?.name ?? `Projeto ${id}`;
  const visible = projects.filter(project => projectId === null || project.id === projectId);
  return <div className="h-full min-w-0 overflow-y-auto p-5 [overflow-wrap:anywhere]">
    <div className="mx-auto max-w-[1100px] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div><h2 className="m-0 text-[16px] font-semibold text-ink">Arquitetura do ambiente</h2>
          <p className="mb-0 mt-1 text-[12px] text-ink-2">Resumo dos projetos e das conexões registradas pela análise estática.</p></div>
        <button type="button" className="btn" disabled={projectionLoading} onClick={() => void loadProjection()}>{projectionLoading ? "Carregando visão completa…" : "Abrir mapa completo"}</button>
      </div>
      {projectionError && <p role="alert" className="text-[12px] text-ink">Não foi possível carregar o mapa completo: {projectionError}</p>}
      <label className="flex items-center gap-2 text-[12px] text-ink-2"><span className="shrink-0">Projeto</span>
        <select className="input min-w-0 flex-1 !h-8" value={projectId ?? ""} onChange={event => setProjectId(event.target.value ? Number(event.target.value) : null)}>
          <option value="">Todos os projetos</option>{projects.map(project => <option value={project.id} key={project.id}>{project.name}</option>)}
        </select>
      </label>
      <div className="grid gap-2 md:grid-cols-2">{visible.map(project => <div key={project.id} className="rounded-xl border border-line bg-island-2 p-4">
        <div className="flex items-center gap-3"><LanguageIcon language={project.primaryLanguage} version={project.languageVersion} size={34} />
          <div className="min-w-0"><strong className="block break-words text-[13px] text-ink">{project.name}</strong><span className="break-all text-[11px] text-ink-2">{[project.groupId, project.artifactId, project.artifactVersion].filter(Boolean).join(":") || project.rootPath}</span></div></div>
        <p className="mb-0 mt-3 text-[11px] text-ink-2">{project.classesCount} estruturas · {project.methodsCount} métodos · {project.entrypointsCount} entradas</p>
        <button type="button" className="btn mt-3" onClick={() => { setProjectId(project.id); setActiveTab("entrypoints"); }}>Ver contratos</button>
      </div>)}</div>
      {error && <p role="alert" className="text-[12px] text-ink">Não foi possível consultar as conexões: {error}</p>}
      {!overview && !error && <p role="status" className="text-[12px] text-ink-2">Carregando conexões entre projetos…</p>}
      {overview && <>
        <section className="rounded-xl border border-line p-4"><h3 className="m-0 text-[13px] font-semibold text-ink">Dependências declaradas</h3>
          <p className="mt-1 text-[11px] text-ink-2">Declarações de build não comprovam chamadas em execução. Versões não verificadas aparecem como candidatas.</p>
          {overview.declaredLinks.length === 0 ? <p className="text-[12px] text-ink-2">Nenhuma dependência entre os projetos abertos foi identificada.</p> : <ul className="m-0 list-none space-y-1 p-0">{overview.declaredLinks.map((link, index) => <li key={`${link.fromProjectId}:${link.toProjectId}:${index}`} className="rounded-md bg-island-2 px-3 py-2 text-[12px] text-ink-2"><strong className="text-ink">{name(link.fromProjectId)} → {name(link.toProjectId)}</strong> · {link.linkKind === "MAVEN_CANDIDATE" ? "candidata" : "declarada"} · {link.detail}</li>)}</ul>}
        </section>
        <section className="rounded-xl border border-line p-4"><h3 className="m-0 text-[13px] font-semibold text-ink">Conexões identificadas no código</h3>
          <p className="mt-1 text-[11px] text-ink-2">Contagem das relações estáticas entre projetos; não representa execução observada.</p>
          {overview.staticConnections.length === 0 ? <p className="text-[12px] text-ink-2">Nenhuma conexão entre projetos foi identificada nesta análise.</p> : <ul className="m-0 list-none space-y-1 p-0">{overview.staticConnections.map(link => <li key={`${link.fromProjectId}:${link.toProjectId}:${link.kind}`} className="rounded-md bg-island-2 px-3 py-2 text-[12px] text-ink-2"><strong className="text-ink">{name(link.fromProjectId)} → {name(link.toProjectId)}</strong> · {link.kind} · {link.count} relação(ões)</li>)}</ul>}
          {overview.truncated && <p className="text-[11px] text-ink-2">Exibindo os primeiros 500 grupos; filtre por projeto para restringir os resultados.</p>}
        </section>
      </>}
    </div>
  </div>;
}
