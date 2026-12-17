import { FolderOpen, FolderPlus, GitCompareArrows, Network, RefreshCw, Trash2 } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { LanguageIcon, TechBadge, languageLabel } from "../icons/LanguageIcon";
import { ProjectInventory } from "./ProjectInventory";

export function EnvironmentProjectsView() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const isIndexing = useWorkspaceStore((s) => s.isIndexing);
  const promptAndAddProject = useWorkspaceStore((s) => s.promptAndAddProject);
  const rescanProject = useWorkspaceStore((s) => s.rescanProject);
  const removeProject = useWorkspaceStore((s) => s.removeProject);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openProject = useWorkspaceStore((s) => s.openProject);
  const freshness = useWorkspaceStore(s => s.freshness);
  const freshnessChecking = useWorkspaceStore(s => s.freshnessChecking);
  const freshnessError = useWorkspaceStore(s => s.freshnessError);
  const checkFreshness = useWorkspaceStore(s => s.checkFreshness);

  if (!snapshot) return null;
  const { environment, projects, projectLinks } = snapshot;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-[1040px] space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
          <div>
            <h1 className="m-0 text-[17px] font-semibold text-ink">Projetos de {environment.name}</h1>
            <p className="m-0 mt-1 text-[12px] text-ink-2">
              Dependencias de build, interfaces e chamadas entre estes projetos sao cruzadas automaticamente.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {projects.length > 0 && <button type="button" className="btn" onClick={() => void checkFreshness()} disabled={freshnessChecking || isIndexing}><RefreshCw size={14} />{freshnessChecking ? "Verificando…" : "Verificar arquivos"}</button>}
            {projects.length > 0 && (
              <button type="button" className="btn" onClick={() => setActiveTab("systems")}>
                <Network size={15} strokeWidth={1.7} style={{ color: "var(--c-sky)" }} />
                Ver arquitetura
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={promptAndAddProject} disabled={isIndexing}>
              <FolderPlus size={15} strokeWidth={1.8} />
              {isIndexing ? "Indexando..." : "Adicionar projeto"}
            </button>
          </div>
        </div>

        {freshnessError && <p role="alert" className="text-[12px] text-ink">Não foi possível verificar os arquivos: {freshnessError}</p>}

        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong p-10 text-center">
            <FolderOpen size={30} strokeWidth={1.5} className="mx-auto mb-3" style={{ color: "var(--c-amber)" }} />
            <div className="text-[14px] font-semibold text-ink">Nenhum projeto neste ambiente</div>
            <p className="mx-auto mb-4 mt-1 max-w-[420px] text-[12px] leading-relaxed text-ink-2">
              Selecione a pasta raiz de um projeto no seu computador. Nada e alterado nem copiado.
            </p>
            <button type="button" className="btn btn-primary" onClick={promptAndAddProject}>
              <FolderPlus size={15} strokeWidth={1.8} />
              Selecionar pasta
            </button>
          </div>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {projects.map((p) => {
              const status = freshness.find(f => f.projectId === p.id);
              const statusText = status?.state === "current" ? "Arquivos verificados" : status?.state === "changed" ? "Alterações detectadas · reindexe para atualizar" : status?.state === "unavailable" ? "Pasta indisponível" : status?.state === "unknown" ? "Referência indisponível · reindexe" : "Ainda não verificado";
              return (
              <li key={p.id} className="row flex items-center gap-4 border border-line px-4 py-3">
                <LanguageIcon language={p.primaryLanguage} version={p.languageVersion} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words text-[13.5px] font-semibold text-ink">{p.name}</span>
                    <span className="chip">{languageLabel(p.primaryLanguage, p.languageVersion)}</span>
                    {p.buildSystem && <span className="chip">{p.buildSystem}</span>}
                  </div>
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
                  <div className="mt-1 text-[11px]" style={{color: status?.state === "current" ? "var(--c-jade)" : "var(--c-amber)"}} title={status?.detail ?? undefined}>{statusText}{status?.state === "unavailable" && status.detail ? ` · ${status.detail}` : ""}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="chip">{p.javaFilesCount} fontes</span>
                    <span className="chip">{p.xmlFilesCount + p.wsdlFilesCount} xml/wsdl</span>
                    <span className="chip">{p.classesCount} classes</span>
                    <span className="chip">{p.methodsCount} metodos</span>
                    <span className="chip">{p.entrypointsCount} entradas</span>
                    <span className="chip">{p.scanDurationMs} ms</span>
                  </div>
                  {p.coverage && <p className="m-0 mt-2 text-[11px] text-ink-2">{p.coverage.analyzedComplete} completos · {p.coverage.analyzedPartial} parciais · {p.coverage.failedFiles} falhas · {p.coverage.excludedFiles} exclusões</p>}
                  {p.coverage && p.dependencies.length > 0 && <p className="m-0 mt-1 text-[11px] text-ink-2">{p.coverage.dependenciesWithoutWorkspaceMatch ?? 0} dependências declaradas sem projeto correspondente aberto. Versões literais são comparadas quando disponíveis; intervalos, valores desconhecidos e disponibilidade das bibliotecas não são verificados.</p>}
                  <ProjectInventory envId={environment.id} projectId={p.id} indexedAt={p.lastIndexedMs} indexRevision={snapshot.indexRevision} />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      openProject(p.id);
                    }}
                  >
                    Inspecionar
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title="Reindexar"
                    aria-label={`Reindexar ${p.name}`}
                    disabled={isIndexing}
                    onClick={() => rescanProject(p.id)}
                  >
                    <RefreshCw size={15} strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title="Remover do ambiente"
                    aria-label={`Remover ${p.name}`}
                    disabled={isIndexing}
                    onClick={() => removeProject(p.id)}
                  >
                    <Trash2 size={15} strokeWidth={1.7} />
                  </button>
                </div>
              </li>
            ); })}
          </ul>
        )}

        {projects.length > 1 && !snapshot.partial && (
          <section className="rounded-xl border border-line p-4">
            <div className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-ink">
              <GitCompareArrows size={16} strokeWidth={1.7} style={{ color: "var(--c-sky)" }} />
              Conexoes entre projetos ({projectLinks.length})
            </div>
            {projectLinks.length === 0 ? (
              <p className="m-0 text-[12px] text-ink-3">
                Nenhuma referencia direta encontrada entre estes projetos ate agora.
              </p>
            ) : (
              <ul className="m-0 grid list-none gap-1.5 p-0">
                {projectLinks.map((lnk, idx) => {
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
