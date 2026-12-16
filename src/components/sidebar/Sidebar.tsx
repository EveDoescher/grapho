import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Folder,
  FolderOpen,
  FolderPlus,
  GitFork,
  Orbit,
  Search,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { indexSymbols, listEntryPoints } from "../../lib/flowModel";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { BoundaryIcon } from "../icons/EnvIcons";
import type { SymbolRecord } from "../../types/grapho";

const HTTP_COLORS: Record<string, string> = {
  GET: "sky",
  POST: "jade",
  PUT: "amber",
  DELETE: "rose",
  PATCH: "violet",
};

export function Sidebar({ width }: { width: number }) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const railSection = useWorkspaceStore((s) => s.railSection);
  const searchQuery = useWorkspaceStore((s) => s.searchQuery);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const isIndexing = useWorkspaceStore((s) => s.isIndexing);

  const setSearchQuery = useWorkspaceStore((s) => s.setSearchQuery);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const promptAndAddProject = useWorkspaceStore((s) => s.promptAndAddProject);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());

  const toggleGroup = (key: string) =>
    setClosedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const projects = snapshot?.projects ?? [];
  const symbols = snapshot?.symbols ?? [];
  const boundaries = snapshot?.boundaries ?? [];

  const q = searchQuery.trim().toLowerCase();

  const scopedSymbols = useMemo(() => {
    return symbols.filter((s) => {
      if (filterProjectId !== null && s.projectId !== filterProjectId) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.packageName.toLowerCase().includes(q) ||
        s.methods.some(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            (m.routePath && m.routePath.toLowerCase().includes(q)) ||
            (m.soapOperation && m.soapOperation.toLowerCase().includes(q))
        ) ||
        s.fields.some((f) => f.name.toLowerCase().includes(q))
      );
    });
  }, [symbols, filterProjectId, q]);

  // 1. Projects -> Packages -> Symbols tree
  const projectPackagesTree = useMemo(() => {
    return projects.map((proj) => {
      const pSyms = symbols.filter(
        (s) =>
          s.projectId === proj.id &&
          (!q ||
            s.name.toLowerCase().includes(q) ||
            s.packageName.toLowerCase().includes(q))
      );
      const pkgMap = new Map<string, SymbolRecord[]>();
      for (const s of pSyms) {
        const pkg = s.packageName || "(raiz)";
        const list = pkgMap.get(pkg) ?? [];
        list.push(s);
        pkgMap.set(pkg, list);
      }
      const packages = [...pkgMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      return { proj, packages };
    });
  }, [projects, symbols, q]);

  // 2. Entrypoints separated by protocol (REST vs SOAP)
  const { restEndpoints, soapEndpoints } = useMemo(() => {
    if (!snapshot) return { restEndpoints: [], soapEndpoints: [] };
    const idx = indexSymbols(snapshot);
    const all = listEntryPoints(snapshot, idx).filter((ep) => {
      if (filterProjectId !== null && ep.symbol.projectId !== filterProjectId) return false;
      if (!q) return true;
      return (
        ep.title.toLowerCase().includes(q) ||
        ep.symbol.name.toLowerCase().includes(q) ||
        ep.method.name.toLowerCase().includes(q)
      );
    });
    return {
      restEndpoints: all.filter((e) => e.protocol === "REST"),
      soapEndpoints: all.filter((e) => e.protocol === "SOAP"),
    };
  }, [snapshot, filterProjectId, q]);

  // 3. Symbols grouped strictly by architectural nature (never mixing unrelated items)
  const natureGroups = useMemo(() => {
    const groups: { key: string; label: string; color: string; items: SymbolRecord[] }[] = [
      {
        key: "services",
        label: "Services & Regras",
        color: "violet",
        items: scopedSymbols.filter(
          (s) => s.stereotype === "SERVICE" && s.kind !== "Interface"
        ),
      },
      {
        key: "interfaces",
        label: "Interfaces & Contratos",
        color: "jade",
        items: scopedSymbols.filter((s) => s.kind === "Interface"),
      },
      {
        key: "controllers",
        label: "Controllers & Endpoints",
        color: "sky",
        items: scopedSymbols.filter(
          (s) =>
            (s.stereotype === "REST" || s.stereotype === "SOAP") &&
            s.kind !== "Interface"
        ),
      },
      {
        key: "components",
        label: "Componentes & Classes",
        color: "sky",
        items: scopedSymbols.filter(
          (s) => s.stereotype === "CLASS" && s.kind !== "Interface"
        ),
      },
      {
        key: "models",
        label: "Modelos & Payloads (DTO)",
        color: "amber",
        items: scopedSymbols.filter(
          (s) => s.stereotype === "PAYLOAD" && s.kind !== "Interface"
        ),
      },
      {
        key: "errors",
        label: "Excecoes & Falhas",
        color: "rose",
        items: scopedSymbols.filter((s) => s.stereotype === "ERROR"),
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [scopedSymbols]);

  // 4. External boundaries & DB resources separated by nature
  const { cicsTargets, externalApis, sqlTables, daoClasses } = useMemo(() => {
    const bList = boundaries.filter((b) => {
      if (filterProjectId !== null && b.projectId !== filterProjectId) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.detail.toLowerCase().includes(q) ||
        b.boundaryKind.toLowerCase().includes(q)
      );
    });
    return {
      cicsTargets: bList.filter((b) => b.boundaryKind === "CICS"),
      externalApis: bList.filter(
        (b) => b.boundaryKind === "SOAP" || b.boundaryKind === "REST"
      ),
      sqlTables: bList.filter((b) => b.boundaryKind === "DB"),
      daoClasses: scopedSymbols.filter((s) => s.stereotype === "DB"),
    };
  }, [boundaries, scopedSymbols, filterProjectId, q]);

  const titles = {
    projects: "Explorador de Projetos",
    entrypoints: "Entradas & Fluxos",
    classes: "Componentes por Natureza",
    boundaries: "Integracoes & Dados",
  } as const;

  const renderSymbolRow = (sym: SymbolRecord, indentClass = "ml-3") => {
    const selected = sym.id === selectedSymbolId;
    return (
      <div
        key={sym.id}
        aria-selected={selected}
        className={`row group flex items-center justify-between gap-1.5 px-2 py-1.5 ${indentClass}`}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          onClick={() => focusSymbolInTab(sym.id, "class-diagram")}
        >
          <SymbolIcon kind={sym.kind} size={16} />
          <span className="truncate text-[12px] font-medium text-ink">{sym.name}</span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-5 !w-5"
            title="Fluxo de execucao"
            onClick={() => focusSymbolInTab(sym.id, "flow")}
          >
            <GitFork size={12} style={{ color: "var(--c-jade)" }} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-5 !w-5"
            title="Diagrama de classes"
            onClick={() => focusSymbolInTab(sym.id, "class-diagram")}
          >
            <Orbit size={12} style={{ color: "var(--c-violet)" }} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="island flex h-full shrink-0 flex-col overflow-hidden select-none"
    >
      {/* Header + Optional Project Scope Filter */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <span className="panel-title truncate">{titles[railSection]}</span>
        {projects.length > 1 && (
          <select
            aria-label="Filtrar projeto"
            value={filterProjectId ?? ""}
            onChange={(e) =>
              setFilterProjectId(e.target.value ? Number(e.target.value) : null)
            }
            className="input !h-6 !w-auto max-w-[130px] !px-1.5 !text-[11px]"
          >
            <option value="">Todos ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Filter Bar */}
      <div className="shrink-0 border-b border-line p-2">
        <div className="relative">
          <Search
            size={14}
            strokeWidth={1.8}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
          />
          <input
            type="search"
            aria-label="Filtrar catalogo"
            className="input !h-7"
            style={{ paddingLeft: 30 }}
            placeholder="Filtrar elementos..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Tree Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {/* 1. PROJECTS & PACKAGES TREE */}
        {railSection === "projects" && (
          <div className="space-y-1">
            <button
              type="button"
              className="btn mb-1.5 w-full"
              onClick={promptAndAddProject}
              disabled={isIndexing}
            >
              <FolderPlus size={14} strokeWidth={1.8} />
              {isIndexing ? "Indexando..." : "Adicionar projeto"}
            </button>

            {projectPackagesTree.map(({ proj, packages }) => {
              const projClosed = closedGroups.has(`proj-${proj.id}`);
              return (
                <div key={proj.id} className="rounded-lg border border-line bg-island-2/40 p-1">
                  <div className="flex items-center gap-1.5 px-1.5 py-1.5">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon !h-5 !w-5 shrink-0"
                      onClick={() => toggleGroup(`proj-${proj.id}`)}
                    >
                      {projClosed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                    <LanguageIcon
                      language={proj.primaryLanguage}
                      version={proj.languageVersion}
                      size={28}
                    />
                    <button
                      type="button"
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onClick={() => {
                        setFilterProjectId(
                          filterProjectId === proj.id ? null : proj.id
                        );
                        setActiveTab("systems");
                      }}
                    >
                      <div className="truncate text-[12.5px] font-semibold text-ink">
                        {proj.name}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-ink-3">
                        <span>{proj.classesCount} classes</span>
                        {proj.technologies.slice(0, 3).map((t) => (
                          <TechIconOnly key={t} tech={t} size={16} />
                        ))}
                      </div>
                    </button>
                  </div>

                  {!projClosed && (
                    <div className="mt-0.5 space-y-0.5 pl-2">
                      {packages.map(([pkgName, pkgSymbols]) => {
                        const pkgKey = `pkg-${proj.id}-${pkgName}`;
                        const pkgClosed = closedGroups.has(pkgKey) && !q;
                        return (
                          <div key={pkgKey}>
                            <button
                              type="button"
                              onClick={() => toggleGroup(pkgKey)}
                              className="row flex w-full items-center gap-1.5 px-2 py-1 text-left"
                            >
                              {pkgClosed ? (
                                <Folder size={13} style={{ color: "var(--c-sky)" }} className="shrink-0" />
                              ) : (
                                <FolderOpen size={13} style={{ color: "var(--c-sky)" }} className="shrink-0" />
                              )}
                              <span className="truncate font-mono text-[11px] text-ink-2">
                                {pkgName}
                              </span>
                              <span className="ml-auto font-mono text-[10px] text-ink-3">
                                {pkgSymbols.length}
                              </span>
                            </button>
                            {!pkgClosed &&
                              pkgSymbols.map((sym) => renderSymbolRow(sym, "ml-4"))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 2. ENTRYPOINTS & IDENTIFIED FLOWS */}
        {railSection === "entrypoints" && (
          <div className="space-y-2">
            {/* REST Group */}
            <div>
              <button
                type="button"
                onClick={() => toggleGroup("ep-rest")}
                className="row flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
              >
                {closedGroups.has("ep-rest") ? (
                  <ChevronRight size={13} className="text-ink-3" />
                ) : (
                  <ChevronDown size={13} className="text-ink-3" />
                )}
                <TechIconOnly tech="rest" size={15} />
                <span className="text-[11.5px] font-semibold text-ink">
                  Endpoints HTTP / REST
                </span>
                <span className="chip ml-auto">{restEndpoints.length}</span>
              </button>

              {!closedGroups.has("ep-rest") && (
                <div className="mt-0.5 space-y-0.5 pl-2">
                  {restEndpoints.map((ep) => {
                    const verb = ep.method.httpMethod ?? "HTTP";
                    const vColor = HTTP_COLORS[verb] ?? "jade";
                    const selected =
                      selectedSymbolId === ep.symbol.id &&
                      selectedMethodName === ep.method.name;
                    return (
                      <button
                        key={ep.key}
                        type="button"
                        aria-selected={selected}
                        onClick={() =>
                          focusSymbolInTab(ep.symbol.id, "flow", ep.method.name)
                        }
                        className="row w-full px-2 py-1.5 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.2 font-mono text-[9.5px] font-bold"
                            style={{
                              color: `var(--c-${vColor})`,
                              background: `color-mix(in srgb, var(--c-${vColor}) 16%, transparent)`,
                            }}
                          >
                            {verb}
                          </span>
                          <span className="truncate font-mono text-[11.5px] font-medium text-ink">
                            {ep.method.routePath ?? "/"}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate pl-1 font-mono text-[10px] text-ink-3">
                          {ep.symbol.name}.{ep.method.name}()
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SOAP Group */}
            <div>
              <button
                type="button"
                onClick={() => toggleGroup("ep-soap")}
                className="row flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
              >
                {closedGroups.has("ep-soap") ? (
                  <ChevronRight size={13} className="text-ink-3" />
                ) : (
                  <ChevronDown size={13} className="text-ink-3" />
                )}
                <TechIconOnly tech="soap" size={15} />
                <span className="text-[11.5px] font-semibold text-ink">
                  Operacoes SOAP / WSDL
                </span>
                <span className="chip ml-auto">{soapEndpoints.length}</span>
              </button>

              {!closedGroups.has("ep-soap") && (
                <div className="mt-0.5 space-y-0.5 pl-2">
                  {soapEndpoints.map((ep) => {
                    const selected =
                      selectedSymbolId === ep.symbol.id &&
                      selectedMethodName === ep.method.name;
                    return (
                      <button
                        key={ep.key}
                        type="button"
                        aria-selected={selected}
                        onClick={() =>
                          focusSymbolInTab(ep.symbol.id, "flow", ep.method.name)
                        }
                        className="row w-full px-2 py-1.5 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.2 font-mono text-[9.5px] font-bold"
                            style={{
                              color: "var(--c-sky)",
                              background: "color-mix(in srgb, var(--c-sky) 16%, transparent)",
                            }}
                          >
                            SOAP
                          </span>
                          <span className="truncate font-mono text-[11.5px] font-medium text-ink">
                            {ep.title}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate pl-1 font-mono text-[10px] text-ink-3">
                          {ep.symbol.name} · {ep.symbol.projectName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. CLASSES GROUPED BY NATURE */}
        {railSection === "classes" && (
          <div className="space-y-1.5">
            {natureGroups.length === 0 ? (
              <p className="m-0 p-4 text-[12px] text-ink-3">
                Nenhum componente encontrado.
              </p>
            ) : (
              natureGroups.map((grp) => {
                const isClosed = closedGroups.has(`nat-${grp.key}`) && !q;
                return (
                  <div key={grp.key}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(`nat-${grp.key}`)}
                      className="row flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
                    >
                      {isClosed ? (
                        <ChevronRight size={13} className="text-ink-3" />
                      ) : (
                        <ChevronDown size={13} className="text-ink-3" />
                      )}
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: `var(--c-${grp.color})` }}
                      />
                      <span className="text-[11.5px] font-semibold text-ink">
                        {grp.label}
                      </span>
                      <span className="chip ml-auto">{grp.items.length}</span>
                    </button>

                    {!isClosed && (
                      <div className="mt-0.5 space-y-0.5">
                        {grp.items.map((sym) => renderSymbolRow(sym, "ml-3"))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* 4. EXTERNAL INTEGRATIONS & DATABASE RESOURCES */}
        {railSection === "boundaries" && (
          <div className="space-y-2">
            {/* CICS / Mainframe */}
            {cicsTargets.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="panel-title">Mainframe / CICS</span>
                  <span className="chip">{cicsTargets.length}</span>
                </div>
                {cicsTargets.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => focusSymbolInTab(b.sourceSymbolId, "flow")}
                    className="row flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
                  >
                    <BoundaryIcon kind="CICS" size={15} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium text-ink">
                        {b.name}
                      </div>
                      <div className="truncate font-mono text-[10px] text-ink-3">
                        {b.projectName}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* SQL Tables */}
            {sqlTables.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="panel-title">Tabelas &amp; Queries SQL</span>
                  <span className="chip">{sqlTables.length}</span>
                </div>
                {sqlTables.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => focusSymbolInTab(b.sourceSymbolId, "flow")}
                    className="row flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
                  >
                    <Database size={14} style={{ color: "var(--c-teal)" }} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11.5px] font-medium text-ink">
                        {b.name}
                      </div>
                      <div className="truncate text-[10.5px] text-ink-3">
                        {b.detail}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* DAOs / Repositories */}
            {daoClasses.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="panel-title">DAOs &amp; Repositorios</span>
                  <span className="chip">{daoClasses.length}</span>
                </div>
                {daoClasses.map((sym) => renderSymbolRow(sym, "ml-1"))}
              </div>
            )}

            {/* SOAP / REST External */}
            {externalApis.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="panel-title">Contratos HTTP / SOAP</span>
                  <span className="chip">{externalApis.length}</span>
                </div>
                {externalApis.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => focusSymbolInTab(b.sourceSymbolId, "flow")}
                    className="row flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
                  >
                    <BoundaryIcon kind={b.boundaryKind} size={15} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium text-ink">
                        {b.name}
                      </div>
                      <div className="truncate font-mono text-[10px] text-ink-3">
                        {b.detail}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
