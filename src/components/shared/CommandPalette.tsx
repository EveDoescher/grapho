import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { indexSymbols, listEntryPoints } from "../../lib/flowModel";
import { BoundaryIcon, RoleBadge } from "../icons/EnvIcons";
import { LanguageIcon } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import type { WorkspaceTab } from "../../types/grapho";

interface PaletteItem {
  id: string;
  category: "Entrada" | "Classe" | "Metodo" | "Fronteira" | "Projeto";
  title: string;
  subtitle: string;
  tab: WorkspaceTab;
  symbolId?: string;
  methodName?: string | null;
  projectId?: number;
  kindIcon?: string;
  boundaryKind?: string;
  language?: string;
  version?: string | null;
  stereotype?: "REST" | "SOAP" | "SERVICE" | "CICS" | "DB" | "PAYLOAD" | "ERROR" | "CLASS";
}

export function CommandPalette() {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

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
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    if (!snapshot) return [];
    const idx = indexSymbols(snapshot);
    const items: PaletteItem[] = [];

    for (const p of snapshot.projects) {
      items.push({
        id: `proj-${p.id}`,
        category: "Projeto",
        title: p.name,
        subtitle: [p.groupId, p.artifactId].filter(Boolean).join(":") || p.rootPath,
        tab: "layers",
        projectId: p.id,
        language: p.primaryLanguage,
        version: p.languageVersion,
      });
    }

    for (const ep of listEntryPoints(snapshot, idx)) {
      items.push({
        id: `ep-${ep.key}`,
        category: "Entrada",
        title: ep.title,
        subtitle: `${ep.symbol.name}.${ep.method.name}() · ${ep.symbol.projectName}`,
        tab: "flow",
        symbolId: ep.symbol.id,
        methodName: ep.method.name,
        boundaryKind: ep.protocol,
      });
    }

    for (const sym of snapshot.symbols) {
      items.push({
        id: `sym-${sym.id}`,
        category: "Classe",
        title: sym.name,
        subtitle: `${sym.packageName || sym.projectName} · ${sym.projectName}`,
        tab: "class-diagram",
        symbolId: sym.id,
        kindIcon: sym.kind,
        stereotype: sym.stereotype,
      });

      for (const m of sym.methods) {
        items.push({
          id: `met-${m.id}`,
          category: "Metodo",
          title: `${sym.name}.${m.name}()`,
          subtitle: `Retorna ${m.returnType} · L${m.startLine}`,
          tab: "flow",
          symbolId: sym.id,
          methodName: m.name,
          kindIcon: "Method",
        });
      }
    }

    for (const b of snapshot.boundaries) {
      items.push({
        id: `bnd-${b.id}`,
        category: "Fronteira",
        title: b.name,
        subtitle: `${b.detail} · ${b.projectName}`,
        tab: "flow",
        symbolId: b.sourceSymbolId,
        boundaryKind: b.boundaryKind,
      });
    }

    return items;
  }, [snapshot]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 24);
    return allItems
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      )
      .slice(0, 28);
  }, [allItems, query]);

  if (!open || !snapshot) return null;

  const activate = (item: PaletteItem) => {
    if (item.projectId !== undefined) {
      setFilterProjectId(item.projectId);
      setActiveTab(item.tab);
    } else if (item.symbolId) {
      focusSymbolInTab(item.symbolId, item.tab, item.methodName);
    }
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh]"
      style={{ background: "rgba(0, 0, 0, 0.45)", backdropFilter: "blur(4px)" }}
      onClick={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-label="Busca rapida"
        className="island flex w-full max-w-[620px] flex-col overflow-hidden"
        style={{ background: "var(--island-solid)", boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
          <Search size={17} strokeWidth={1.8} className="shrink-0 text-ink-3" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(c + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(c - 1, 0));
              } else if (e.key === "Enter" && filtered[cursor]) {
                e.preventDefault();
                activate(filtered[cursor]);
              }
            }}
            placeholder="Buscar projeto, endpoint, classe, metodo, tabela ou integracao..."
            className="w-full bg-transparent text-[13px] text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-6 !w-6"
            aria-label="Fechar busca"
            onClick={() => setOpen(false)}
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-ink-3">
              Nenhum elemento encontrado para "{query}".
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
                  <SymbolIcon kind={item.kindIcon} size={17} />
                ) : null}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-[12px] font-medium text-ink">
                      {item.title}
                    </span>
                    {item.stereotype && <RoleBadge stereotype={item.stereotype} />}
                  </div>
                  <div className="truncate text-[11px] text-ink-3">{item.subtitle}</div>
                </div>

                <span className="chip shrink-0">{item.category}</span>
                {idx === cursor && (
                  <CornerDownLeft size={13} className="shrink-0 text-ink-3" />
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-3.5 py-1.5 font-mono text-[10.5px] text-ink-3">
          <span>Setas para navegar · Enter para abrir</span>
          <span>ESC para fechar</span>
        </div>
      </div>
    </div>
  );
}
