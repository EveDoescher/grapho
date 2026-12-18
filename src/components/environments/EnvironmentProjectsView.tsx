import { FolderOpen, FolderPlus, GitCompareArrows, RefreshCw, Trash2 } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { LanguageIcon, TechBadge, languageLabel } from "../icons/LanguageIcon";
import { ProjectInventory } from "./ProjectInventory";
import { CancelIndexButton } from "../shared/CancelIndexButton";

export function EnvironmentProjectsView() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const isIndexing = useWorkspaceStore((s) => s.isIndexing);
  const promptAndAddProject = useWorkspaceStore((s) => s.promptAndAddProject);
  const rescanProject = useWorkspaceStore((s) => s.rescanProject);
  const removeProject = useWorkspaceStore((s) => s.removeProject);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const openProject = useWorkspaceStore((s) => s.openProject);
  const freshness = useWorkspaceStore(s => s.freshness);
  const freshnessChecking = useWorkspaceStore(s => s.freshnessChecking);
  const freshnessError = useWorkspaceStore(s => s.freshnessError);
  const checkFreshness = useWorkspaceStore(s => s.checkFreshness);

  if (!snapshot) return null;
  const { environment, projects, projectLinks } = snapshot;
  const visibleProjects = projects.filter(project => filterProjectId === null || project.id === filterProjectId);
  const visibleLinks = projectLinks.filter(link => filterProjectId === null || link.fromProjectId === filterProjectId || link.toProjectId === filterProjectId);
  const addProject = isIndexing ? <CancelIndexButton /> : (
    <button type="button" className="btn btn-primary" onClick={promptAndAddProject}>
      <FolderPlus size={16} /> Adicionar projeto
    </button>
  );

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-[1040px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
          <div>
            <h1 className="m-0 text-balance text-xl font-semibold text-ink">Projetos do ambiente</h1>
            <p className="m-0 mt-1 text-pretty text-sm text-ink-2">
              Gerencie as pastas vinculadas e acompanhe o estado da análise.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && <button type="button" className="btn" onClick={() => void checkFreshness()} disabled={freshnessChecking || isIndexing}><RefreshCw size={14} />{freshnessChecking ? "Verificando…" : "Verificar arquivos"}</button>}
            {projects.length > 0 && addProject}
          </div>
        </div>

        {freshnessError && <p role="alert" className="text-[12px] text-ink">Não foi possível verificar os arquivos: {freshnessError}</p>}

        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong p-10 text-center">
            <FolderOpen size={30} strokeWidth={1.5} className="mx-auto mb-3" style={{ color: "var(--c-amber)" }} />
            <div className="text-[14px] font-semibold text-ink">Nenhum projeto neste ambiente</div>
            <p className="mx-auto mb-4 mt-1 max-w-[420px] text-[12px] leading-relaxed text-ink-2">
              Selecione a pasta raiz de um projeto para iniciar a análise.
            </p>
            {addProject}
          </div>
        ) : (
          <ul className="m-0 grid list-none gap-4 p-0">
            {visibleProjects.map((p) => {
              const status = freshness.find(f => f.projectId === p.id);
              const statusText = status?.state === "current" ? "Arquivos verificados" : status?.state === "changed" ? "Alterações detectadas · reindexe para atualizar" : status?.state === "unavailable" ? "Pasta indisponível" : status?.state === "unknown" ? "Referência indisponível · reindexe" : "Ainda não verificado";
              return (
              <li key={p.id} className="rounded-xl border border-line px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-center gap-3">
                  <LanguageIcon language={p.primaryLanguage} version={p.languageVersion} size={36} />
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="m-0 break-words text-balance text-base font-semibold text-ink">{p.name}</h2>
                    <span className="chip">{languageLabel(p.primaryLanguage, p.languageVersion)}</span>
                    {p.buildSystem && <span className="chip">{p.buildSystem}</span>}
                  </div>
                    <p className="m-0 mt-1 text-xs text-ink-2" title={status?.detail ?? undefined}>{statusText}{status?.state === "unavailable" && status.detail ? ` · ${status.detail}` : ""}</p>
                  </div>
                  <button type="button" className="btn" onClick={() => openProject(p.id)}>Explorar arquitetura</button>
                </div>
                <p className="m-0 mt-3 text-xs tabular-nums text-ink-2">{p.entrypointsCount} entradas · {p.classesCount} classes · {p.methodsCount} métodos</p>
                <details className="mt-4 border-t border-line pt-3">
                  <summary className="w-fit cursor-pointer text-sm font-medium text-ink">Arquivos, tecnologias e manutenção</summary>
                  {p.technologies.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {p.technologies.map((t) => (
                        <TechBadge key={t} tech={t} size="lg" />
                      ))}
                    </div>
                  )}
                  {(p.groupId || p.artifactId) && (
                    <div className="mt-0.5 break-all font-mono text-[11px] text-ink-3">
                      {[p.groupId, p.artifactId, p.artifactVersion].filter(Boolean).join(":")}
                    </div>
                  )}
                  <div className="mt-0.5 break-all font-mono text-[11px] text-ink-3">{p.rootPath}</div>
                  {(status?.gitBranch || status?.gitCommit) && <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-2"><GitCompareArrows size={13} />{status.gitBranch && <span>Branch: {status.gitBranch}</span>}{status.gitCommit && <span title={status.gitCommit}>Commit: {status.gitCommit.slice(0, 8)}</span>}</div>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="chip">{p.javaFilesCount} fontes</span>
                    <span className="chip">{p.xmlFilesCount + p.wsdlFilesCount} xml/wsdl</span>
                    <span className="chip">{p.scanDurationMs} ms</span>
                  </div>
                  {p.coverage && <p className="m-0 mt-2 text-[11px] text-ink-2">{p.coverage.analyzedComplete} completos · {p.coverage.analyzedPartial} parciais · {p.coverage.failedFiles} falhas · {p.coverage.excludedFiles} exclusões</p>}
                  {p.coverage && p.dependencies.length > 0 && <p className="m-0 mt-1 text-[11px] text-ink-2">{p.coverage.dependenciesWithoutWorkspaceMatch ?? 0} dependências declaradas sem projeto correspondente aberto. Versões literais são comparadas quando disponíveis; intervalos, valores desconhecidos e disponibilidade das bibliotecas não são verificados.</p>}
                  <ProjectInventory envId={environment.id} projectId={p.id} indexedAt={p.lastIndexedMs} indexRevision={snapshot.indexRevision} />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Reindexar ${p.name}`}
                    disabled={isIndexing}
                    onClick={() => rescanProject(p.id)}
                  >
                    <RefreshCw size={15} strokeWidth={1.7} />
                    Reindexar projeto
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    aria-label={`Remover ${p.name}`}
                    disabled={isIndexing}
                    onClick={() => removeProject(p.id)}
                  >
                    <Trash2 size={15} strokeWidth={1.7} />
                    Remover do ambiente
                  </button>
                </div>
                </details>
              </li>
            ); })}
          </ul>
        )}

        {projects.length > 1 && !snapshot.partial && (
          <section className="rounded-xl border border-line p-4">
            <div className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-ink">
              <GitCompareArrows size={16} strokeWidth={1.7} style={{ color: "var(--c-sky)" }} />
              Conexões entre projetos ({visibleLinks.length})
            </div>
            {visibleLinks.length === 0 ? (
              <p className="m-0 text-[12px] text-ink-3">
                Nenhuma conexão identificada neste escopo.
              </p>
            ) : (
              <ul className="m-0 grid list-none gap-1.5 p-0">
                {visibleLinks.map((lnk, idx) => {
                  const from = projects.find((p) => p.id === lnk.fromProjectId);
                  const to = projects.find((p) => p.id === lnk.toProjectId);
                  return (
                    <li key={idx} className="flex items-center justify-between gap-3 rounded-lg bg-island-2 px-3 py-2 text-[12px]">
                      <span className="flex min-w-0 items-center gap-2 text-ink">
                        {from && (
                          <LanguageIcon
                            language={from.primaryLanguage}
                            version={from.languageVersion}
                            size={24}
                          />
                        )}
                        <span className="break-words">{from?.name}</span>
                        <span className="text-ink-3">para</span>
                        {to && (
                          <LanguageIcon
                            language={to.primaryLanguage}
                            version={to.languageVersion}
                            size={24}
                          />
                        )}
                        <span className="break-words">{to?.name}</span>
                      </span>
                      <span className="chip shrink-0">
                        {lnk.linkKind === "MAVEN_CANDIDATE" ? "Maven · candidata" : lnk.linkKind}: {lnk.detail}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
