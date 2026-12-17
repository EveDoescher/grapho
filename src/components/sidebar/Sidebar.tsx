import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { findMethodByReference, indexSymbols, listEntryPoints, LAYERS, layerOf } from "../../lib/flowModel";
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
  const activeTab = useWorkspaceStore((s) => s.activeTab);
  const inspectSymbol = useWorkspaceStore((s) => s.inspectSymbol);
  const railSection = activeTab === "projects" ? "projects" : activeTab === "systems" ? "boundaries" : activeTab === "entrypoints" || activeTab === "flow" ? "entrypoints" : "classes";
  const searchQuery = useWorkspaceStore((s) => s.searchQuery);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const lastEntry = useWorkspaceStore((s) => s.lastEntry);
  const showSupportLayer = useWorkspaceStore((s) => s.showSupportLayer);

  const setSearchQuery = useWorkspaceStore((s) => s.setSearchQuery);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);

  const [closedGroups, setClosedGroups] = useState<Set<string>>(() => new Set((snapshot?.projects ?? []).map(project => `proj-${project.id}`)));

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
            m.routePaths?.some(route => route.toLowerCase().includes(q)) ||
            (m.soapOperation && m.soapOperation.toLowerCase().includes(q))
        ) ||
        s.fields.some((f) => f.name.toLowerCase().includes(q))
      );
    });
  }, [symbols, filterProjectId, q]);

  // 1. Projects -> Packages -> Symbols tree
  const projectPackagesTree = useMemo(() => {
    return projects.filter(proj => filterProjectId === null || proj.id === filterProjectId).map((proj) => {
      const pSyms = symbols.filter(
        (s) =>
          s.projectId === proj.id &&
          (!q ||
            proj.name.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q) ||
            s.packageName.toLowerCase().includes(q) ||
            s.methods.some(method => method.name.toLowerCase().includes(q)) ||
            s.fields.some(field => field.name.toLowerCase().includes(q)))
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
  }, [projects, symbols, q, filterProjectId]);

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
    const groups = [
      { key: "classes", label: "Classes", color: "sky", items: scopedSymbols.filter(symbol => symbol.kind !== "Interface") },
      { key: "interfaces", label: "Interfaces", color: "jade", items: scopedSymbols.filter(symbol => symbol.kind === "Interface") },
    ];
    if (activeTab === "layers") return LAYERS.filter(layer => showSupportLayer || layer.key !== "support").map(layer => ({ key: layer.key, label: layer.label, color: layer.color, items: scopedSymbols.filter(symbol => layerOf(symbol.stereotype) === layer.key) })).filter(group => group.items.length > 0);
    return groups.filter((g) => g.items.length > 0);
  }, [scopedSymbols, activeTab, showSupportLayer]);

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
    projects: "Projetos e código",
    entrypoints: activeTab === "flow" ? "Entradas e métodos" : "Contratos por protocolo",
    classes: activeTab === "layers" ? "Elementos por camada" : "Classes e interfaces",
    boundaries: "Projetos e integrações",
  } as const;

  const renderSymbolRow = (sym: SymbolRecord, indentClass = "ml-3") => {
    const selected = sym.id === selectedSymbolId;
    return (
      <div
        key={sym.id}
        data-selected={selected || undefined}
        className={`row group flex items-center justify-between gap-1.5 px-2 py-1.5 ${indentClass}`}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          aria-current={selected ? "true" : undefined}
          onClick={() => activeTab === "class-diagram" ? focusSymbolInTab(sym.id, "class-diagram", null, false) : inspectSymbol(sym.id, null)}
        >
          <SymbolIcon kind={sym.kind} size={16} />
          <span className="truncate text-[12px] font-medium text-ink">{sym.name}</span>
        </button>
        {selected && activeTab !== "class-diagram" && <button type="button" className="btn btn-ghost !h-6 !px-2 !text-[10px]" onClick={() => focusSymbolInTab(sym.id, "class-diagram", null)}>Abrir classe</button>}

      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="workspace-explorer island flex h-full shrink-0 flex-col overflow-hidden select-none"
    >
      {/* Header + Optional Project Scope Filter */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <span className="panel-title truncate">{titles[railSection]}</span>
        {projects.length > 1 && activeTab !== "systems" && (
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

      <p className="m-0 border-b border-line px-3 py-2 text-[11px] leading-relaxed text-ink-2">{activeTab === "projects" ? "Explore pacotes e selecione um elemento para ver os detalhes." : activeTab === "systems" ? "Escolha um projeto e expanda os grupos para ver referências." : activeTab === "entrypoints" ? "Selecione uma entrada para examinar seu contrato nesta visão." : activeTab === "flow" ? "Selecione uma entrada ou método para acompanhar seu fluxo." : activeTab === "layers" ? "Selecione um elemento para destacá-lo nas camadas." : "Selecione uma classe para abrir seu diagrama."}</p>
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
            aria-label="Filtrar itens do explorador"
            className="input !h-7"
            style={{ paddingLeft: 30 }}
            placeholder="Filtrar nesta lista..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Tree Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {q && <button type="button" className="btn btn-ghost mb-2 w-full justify-start" onClick={() => setSearchQuery("")}>Limpar filtro: {searchQuery}</button>}
        {/* 1. PROJECTS & PACKAGES TREE */}
        {railSection === "projects" && (
          <div className="space-y-1">
            {projectPackagesTree.length === 0 && <p className="m-0 px-3 py-2 text-[12px] text-ink-2">Nenhum projeto neste filtro. Use “Adicionar projeto” no topo ou limpe o filtro.</p>}
            {projectPackagesTree.map(({ proj, packages }) => {
              const projClosed = closedGroups.has(`proj-${proj.id}`) && !q;
              return (
                <div key={proj.id} className="rounded-lg border border-line bg-island-2/40 p-1">
                  <div className="flex items-center gap-1.5 px-1.5 py-1.5">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon !h-5 !w-5 shrink-0"
                      aria-label={`${projClosed ? "Expandir" : "Recolher"} projeto ${proj.name}`}
                      aria-expanded={!projClosed}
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
                      onClick={() => setFilterProjectId(filterProjectId === proj.id ? null : proj.id)}
                      aria-pressed={filterProjectId === proj.id}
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

                  {!projClosed && packages.length === 0 && <p className="m-0 px-3 py-2 text-[11px] text-ink-2">{q ? "Nenhum pacote ou classe corresponde à busca." : "Nenhuma estrutura indexada neste projeto."}</p>}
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
            {restEndpoints.length + soapEndpoints.length === 0 && <p className="m-0 px-3 py-2 text-[12px] text-ink-2">{q ? "Nenhuma entrada corresponde ao filtro." : "Nenhuma entrada HTTP ou SOAP foi identificada."}</p>}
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
                    const verb = ep.method.httpMethods?.length ? ep.method.httpMethods.join(" | ") : ep.method.httpMethod ?? "HTTP";
                    const vColor = HTTP_COLORS[verb] ?? "jade";
                    const selected =
                      (activeTab === "entrypoints" && lastEntry && snapshot && lastEntry.environmentId === snapshot.environment.id ? lastEntry.symbolId : selectedSymbolId) === ep.symbol.id &&
                      findMethodByReference(ep.symbol, activeTab === "entrypoints" && lastEntry && snapshot && lastEntry.environmentId === snapshot.environment.id ? lastEntry.methodName : selectedMethodName)?.id === ep.method.id;
                    return (
                      <button
                        key={ep.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          focusSymbolInTab(ep.symbol.id, activeTab === "entrypoints" ? "entrypoints" : "flow", ep.method.id, false)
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
                            {ep.method.routePaths?.length ? ep.method.routePaths.join(" | ") : ep.method.routePath ?? "/"}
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
                      (activeTab === "entrypoints" && lastEntry && snapshot && lastEntry.environmentId === snapshot.environment.id ? lastEntry.symbolId : selectedSymbolId) === ep.symbol.id &&
                      findMethodByReference(ep.symbol, activeTab === "entrypoints" && lastEntry && snapshot && lastEntry.environmentId === snapshot.environment.id ? lastEntry.methodName : selectedMethodName)?.id === ep.method.id;
                    return (
                      <button
                        key={ep.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          focusSymbolInTab(ep.symbol.id, activeTab === "entrypoints" ? "entrypoints" : "flow", ep.method.id, false)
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

        {activeTab === "flow" && <section className="mt-3 border-t border-line pt-3"><h3 className="panel-title px-2">Outros métodos</h3><p className="m-0 px-2 py-1 text-[11px] leading-relaxed text-ink-3">Expanda uma classe para escolher um método que não é uma entrada.</p>{scopedSymbols.map(sym => ({ sym, methods: sym.methods.filter(method => !method.httpMethod && !method.soapOperation && (!q || `${sym.name} ${method.name}`.toLowerCase().includes(q))) })).filter(group => group.methods.length > 0).map(({sym, methods}) => <details key={sym.id} open={q ? true : undefined} className="group mt-1"><summary className="row flex cursor-pointer items-center gap-2 px-2 py-1.5 text-[11px] font-semibold text-ink-2"><ChevronRight size={13} className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" /><span className="min-w-0 flex-1 truncate">{sym.name}</span><span className="chip">{methods.length}</span></summary>{methods.map(method => <button key={method.id} type="button" className="row block w-full truncate px-4 py-1.5 text-left font-mono text-[11px] text-ink" onClick={() => focusSymbolInTab(sym.id, "flow", method.id, false)}>{method.signature || `${method.name}()`}</button>)}</details>)}</section>}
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
            <div className="space-y-1 border-b border-line pb-3"><div className="panel-title px-2">Projetos ({projects.length})</div>{projects.map(project => <button key={project.id} type="button" className="row flex w-full items-center gap-2 px-2 py-1.5 text-left text-[12px] text-ink" aria-pressed={filterProjectId === project.id} onClick={() => setFilterProjectId(filterProjectId === project.id ? null : project.id)}><LanguageIcon language={project.primaryLanguage} size={22} /><span className="truncate">{project.name}</span></button>)}</div>
            {cicsTargets.length + sqlTables.length + daoClasses.length + externalApis.length === 0 && <p className="m-0 px-2 py-2 text-[12px] text-ink-2">Nenhuma integração ou recurso de dados corresponde ao filtro.</p>}
            {/* CICS / Mainframe */}
            {cicsTargets.length > 0 && (
              <details className="group" open={q ? true : undefined}>
                <summary className="row flex cursor-pointer items-center gap-2 px-2 py-2">
                  <ChevronRight size={13} className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
                  <span className="panel-title flex-1">Mainframe / CICS</span>
                  <span className="chip">{cicsTargets.length}</span>
                </summary>
                {cicsTargets.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => inspectSymbol(b.sourceSymbolId, null)}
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
              </details>
            )}

            {/* SQL Tables */}
            {sqlTables.length > 0 && (
              <details className="group" open={q ? true : undefined}>
                <summary className="row flex cursor-pointer items-center gap-2 px-2 py-2">
                  <ChevronRight size={13} className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
                  <span className="panel-title flex-1">Tabelas mencionadas</span>
                  <span className="chip">{sqlTables.length}</span>
                </summary>
                {sqlTables.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => inspectSymbol(b.sourceSymbolId, null)}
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
              </details>
            )}

            {/* DAOs / Repositories */}
            {daoClasses.length > 0 && (
              <details className="group" open={q ? true : undefined}>
                <summary className="row flex cursor-pointer items-center gap-2 px-2 py-2">
                  <ChevronRight size={13} className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
                  <span className="panel-title flex-1">Classes de acesso a dados</span>
                  <span className="chip">{daoClasses.length}</span>
                </summary>
                {daoClasses.map((sym) => renderSymbolRow(sym, "ml-1"))}
              </details>
            )}

            {/* SOAP / REST External */}
            {externalApis.length > 0 && (
              <details className="group" open={q ? true : undefined}>
                <summary className="row flex cursor-pointer items-center gap-2 px-2 py-2">
                  <ChevronRight size={13} className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" />
                  <span className="panel-title flex-1">Referências HTTP / SOAP</span>
                  <span className="chip">{externalApis.length}</span>
                </summary>
                {externalApis.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => inspectSymbol(b.sourceSymbolId, null)}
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
              </details>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
