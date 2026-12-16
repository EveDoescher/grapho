import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Code2,
  Crosshair,
  GitFork,
  Orbit,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  indexSymbols,
  structuralEdges,
  parseParam,
  simpleType,
} from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import { LanguageIcon } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import type {
  MethodSummary,
  ProjectRecord,
  Stereotype,
  SymbolField,
  SymbolRecord,
} from "../../types/grapho";

const elk = new ELK();

type DiagramDirection = "RIGHT" | "DOWN";
type EdgeKindFilter = "EXTENDS" | "CALLS" | "IMPLEMENTS" | "DEPENDS_ON" | "THROWS";

function stereotypeMeta(kind: string, stereotype: Stereotype): { tag: string; accent: string } {
  if (kind === "Interface") return { tag: "<<Interface>>", accent: "jade" };
  if (kind === "Enum") return { tag: "<<Enum>>", accent: "violet" };
  switch (stereotype) {
    case "REST":
      return { tag: "<<REST Controller>>", accent: "jade" };
    case "SOAP":
      return { tag: "<<SOAP Endpoint>>", accent: "sky" };
    case "SERVICE":
      return { tag: "<<Service>>", accent: "violet" };
    case "CICS":
      return { tag: "<<Mainframe CICS>>", accent: "orange" };
    case "DB":
      return { tag: "<<Repository / DAO>>", accent: "teal" };
    case "PAYLOAD":
      return { tag: "<<DTO / Contrato>>", accent: "amber" };
    case "ERROR":
      return { tag: "<<Exception>>", accent: "rose" };
    default:
      return { tag: "<<Class>>", accent: "sky" };
  }
}

/* ============================================================================
   CUSTOM JETBRAINS-STYLE MULTI-COMPARTMENT UML CLASS NODE
   ============================================================================ */

interface UmlClassNodeData extends Record<string, unknown> {
  symbol: SymbolRecord;
  language: string;
  languageVersion: string | null;
  role: "focal" | "caller" | "dependency" | "expanded";
  selectedMethodName: string | null;
  showFields: boolean;
  showMethods: boolean;
  showSignatures: boolean;
  showAllMembers: boolean;
  unexpandedCount: number;
  direction: DiagramDirection;
  onSelectMethod: (methodName: string) => void;
  onOpenFlow: (methodName: string | null) => void;
  onOpenCode: (methodName: string | null) => void;
  onRefocus: () => void;
  onExpandNeighbors: () => void;
  onToggleAllMembers: () => void;
}

const UmlClassNode = memo(function UmlClassNode({
  data,
}: NodeProps<Node<UmlClassNodeData, "umlClass">>) {
  const { symbol } = data;
  const meta = stereotypeMeta(symbol.kind, symbol.stereotype);
  const c = `var(--c-${meta.accent})`;
  const isFocal = data.role === "focal";

  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  const maxPreview = data.showAllMembers ? 999 : 6;
  const visibleFields: SymbolField[] = data.showFields
    ? symbol.fields.slice(0, maxPreview)
    : [];
  const hiddenFields = data.showFields
    ? Math.max(0, symbol.fields.length - visibleFields.length)
    : 0;

  const visibleMethods: MethodSummary[] = data.showMethods
    ? symbol.methods.slice(0, maxPreview)
    : [];
  const hiddenMethods = data.showMethods
    ? Math.max(0, symbol.methods.length - visibleMethods.length)
    : 0;

  const roleBadge =
    data.role === "focal"
      ? { label: "Em foco", color: meta.accent }
      : data.role === "caller"
      ? { label: "Chamador", color: "jade" }
      : data.role === "dependency"
      ? { label: "Dependencia", color: "sky" }
      : { label: "Expandida", color: "orchid" };

  return (
    <div
      className="w-[364px] rounded-2xl transition-shadow"
      style={{
        background: "var(--island-solid)",
        border: isFocal
          ? `2px solid ${c}`
          : `1.5px solid color-mix(in srgb, ${c} 42%, var(--line-strong))`,
        boxShadow: isFocal
          ? `0 0 0 4px color-mix(in srgb, ${c} 22%, transparent), var(--shadow-pop)`
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />

      {/* Compartment 0: UML Header */}
      <div
        className="rounded-t-[14px] px-3.5 py-2.5"
        style={{
          background: `linear-gradient(135deg, color-mix(in srgb, ${c} 18%, transparent), color-mix(in srgb, ${c} 6%, transparent))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className="font-mono text-[10px] font-semibold"
            style={{ color: c }}
          >
            {meta.tag}
          </span>
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold"
            style={{
              color: `var(--c-${roleBadge.color})`,
              background: `color-mix(in srgb, var(--c-${roleBadge.color}) 16%, transparent)`,
            }}
          >
            {roleBadge.label}
          </span>
        </div>

        <div className="mt-1.5 flex items-start gap-2">
          <SymbolIcon kind={symbol.kind} size={20} />
          <div className="min-w-0 flex-1">
            <div className="break-words text-[13.5px] font-bold leading-snug text-ink">
              {symbol.name}
            </div>
            {symbol.packageName && (
              <div className="mt-0.5 break-all font-mono text-[10px] text-ink-3">
                {symbol.packageName}
              </div>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <LanguageIcon
              language={data.language}
              version={data.languageVersion}
              size={18}
            />
            <span className="truncate font-mono text-[10.5px] text-ink-2">
              {symbol.projectName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!isFocal && (
              <button
                type="button"
                className="btn btn-ghost nodrag nopan !h-6 !px-1.5 !text-[10.5px]"
                title="Tornar esta classe o centro do diagrama"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onRefocus();
                }}
              >
                <Crosshair size={11} style={{ color: c }} />
                Focar
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost nodrag nopan !h-6 !px-1.5 !text-[10.5px]"
              title="Inspecionar codigo-fonte"
              onClick={(e) => {
                e.stopPropagation();
                data.onOpenCode(null);
              }}
            >
              <Code2 size={11} style={{ color: c }} />
              Codigo
            </button>
          </div>
        </div>

        {(symbol.superclass || symbol.implements.length > 0) && (
          <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-1.5 font-mono text-[10px]">
            {symbol.superclass && (
              <span className="rounded bg-field px-1.5 py-0.5 text-ink-2">
                extends <strong className="text-ink">{simpleType(symbol.superclass)}</strong>
              </span>
            )}
            {symbol.implements.map((iface) => (
              <span
                key={iface}
                className="rounded px-1.5 py-0.5"
                style={{
                  color: "var(--c-jade)",
                  background: "color-mix(in srgb, var(--c-jade) 13%, transparent)",
                }}
              >
                implements {simpleType(iface)}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Compartment 1: Attributes / Fields */}
      {data.showFields && symbol.fields.length > 0 && (
        <div className="border-b border-line px-3 py-2">
          <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] font-semibold uppercase tracking-wider text-ink-3">
            <span>Atributos ({symbol.fields.length})</span>
          </div>
          <div className="space-y-1">
            {visibleFields.map((f) => (
              <div
                key={f.name}
                className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 font-mono text-[11px]"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <SymbolIcon kind="Field" size={13} />
                  <span className="break-all text-ink">{f.name}</span>
                  {f.required && (
                    <span
                      className="text-[10px] font-bold"
                      style={{ color: "var(--c-orange)" }}
                      title="Campo obrigatorio (@NotNull)"
                    >
                      *
                    </span>
                  )}
                </div>
                <span className="shrink-0 text-[10.5px]" style={{ color: "var(--c-orchid)" }}>
                  {simpleType(f.fieldType)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Compartment 2: Operations / Methods */}
      {data.showMethods && symbol.methods.length > 0 && (
        <div className="px-3 py-2">
          <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] font-semibold uppercase tracking-wider text-ink-3">
            <span>Metodos ({symbol.methods.length})</span>
          </div>
          <div className="space-y-1">
            {visibleMethods.map((m) => {
              const isSelectedMethod = isFocal && data.selectedMethodName === m.name;
              const paramsText = data.showSignatures
                ? m.parameters
                    .map((raw) => {
                      const p = parseParam(raw);
                      return p.name ? `${p.name}: ${simpleType(p.type)}` : simpleType(p.type);
                    })
                    .join(", ")
                : m.parameters.length > 0
                ? `${m.parameters.length} param`
                : "";

              return (
                <div
                  key={m.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onSelectMethod(m.name);
                  }}
                  className="group nodrag nopan flex cursor-pointer items-center justify-between gap-1.5 rounded-lg px-1.5 py-1 font-mono text-[11px] transition-colors hover:bg-raised"
                  style={{
                    background: isSelectedMethod ? "var(--select)" : undefined,
                  }}
                >
                  <div className="flex min-w-0 items-start gap-1.5">
                    <SymbolIcon kind="Method" size={14} />
                    <div className="min-w-0 break-words leading-snug text-ink">
                      <span className="font-semibold">{m.name}</span>
                      <span className="text-ink-3">({paramsText})</span>
                      {m.returnType && m.returnType !== "void" && (
                        <span style={{ color: "var(--c-sky)" }}>
                          : {simpleType(m.returnType)}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-ghost btn-icon !h-5 !w-5 shrink-0 opacity-60 group-hover:opacity-100"
                    title={`Abrir fluxo de ${m.name}()`}
                    onClick={(e) => {
                      e.stopPropagation();
                      data.onOpenFlow(m.name);
                    }}
                  >
                    <GitFork size={11} style={{ color: "var(--c-jade)" }} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compartment Expansion & Progressive Neighbor Unfolding Footer */}
      {(hiddenFields > 0 || hiddenMethods > 0 || data.unexpandedCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-line bg-island-2/60 px-3 py-2 rounded-b-2xl">
          {(hiddenFields > 0 || hiddenMethods > 0) ? (
            <button
              type="button"
              className="btn btn-ghost nodrag nopan !h-6 !px-2 !text-[10.5px]"
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleAllMembers();
              }}
            >
              Ver todos (+{hiddenFields + hiddenMethods} membros)
            </button>
          ) : (
            <span />
          )}

          {data.unexpandedCount > 0 && (
            <button
              type="button"
              className="btn nodrag nopan !h-6 !px-2 !text-[10.5px]"
              style={{
                borderColor: `color-mix(in srgb, ${c} 50%, var(--line-strong))`,
              }}
              onClick={(e) => {
                e.stopPropagation();
                data.onExpandNeighbors();
              }}
            >
              <Plus size={11} style={{ color: c }} />
              Expandir +{data.unexpandedCount}{" "}
              {data.unexpandedCount === 1 ? "conexao" : "conexoes"}
            </button>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={outPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

const CLASS_NODE_TYPES = {
  umlClass: UmlClassNode,
};

/* ============================================================================
   INNER DIAGRAM CANVAS WITH ELK LAYERED UML ROUTING
   ============================================================================ */

function estimateClassNodeHeight(
  sym: SymbolRecord,
  showFields: boolean,
  showMethods: boolean,
  showSignatures: boolean,
  showAllMembers: boolean,
  hasFooter: boolean
): number {
  const maxItems = showAllMembers ? 999 : 6;
  const fCount = showFields ? Math.min(maxItems, sym.fields.length) : 0;
  const mCount = showMethods ? Math.min(maxItems, sym.methods.length) : 0;
  const inheritanceExtra = sym.superclass || sym.implements.length > 0 ? 32 : 0;
  const methodRowPx = showSignatures ? 34 : 26;
  return (
    120 +
    inheritanceExtra +
    (fCount > 0 ? 28 + fCount * 23 : 0) +
    (mCount > 0 ? 28 + mCount * methodRowPx : 0) +
    (hasFooter ? 42 : 12)
  );
}

function ClassDiagramCanvasInner({
  focalSymbol,
  projectsById,
  direction,
  showFields,
  showMethods,
  showSignatures,
  activeEdgeKinds,
  expandedNodeIds,
  onExpandNode,
  expandedMemberIds,
  onToggleAllMembers,
}: {
  focalSymbol: SymbolRecord;
  projectsById: Map<number, ProjectRecord>;
  direction: DiagramDirection;
  showFields: boolean;
  showMethods: boolean;
  showSignatures: boolean;
  activeEdgeKinds: Set<EdgeKindFilter>;
  expandedNodeIds: Set<string>;
  onExpandNode: (id: string) => void;
  expandedMemberIds: Set<string>;
  onToggleAllMembers: (id: string) => void;
}) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const theme = useWorkspaceStore((s) => s.theme);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const selectSymbol = useWorkspaceStore((s) => s.selectSymbol);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const setRightPanelOpen = useWorkspaceStore((s) => s.setRightPanelOpen);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const { fitView } = useReactFlow();

  const [layoutNodes, setLayoutNodes] = useState<Node[]>([]);
  const [layoutEdges, setLayoutEdges] = useState<Edge[]>([]);

  const openCode = useCallback(
    (symbolId: string, methodName: string | null) => {
      selectSymbol(symbolId, methodName);
      setInspectorTab("source");
      setRightPanelOpen(true);
    },
    [selectSymbol, setInspectorTab, setRightPanelOpen]
  );

  const rawDiagram = useMemo(() => {
    if (!snapshot) return { nodes: [] as (Node & { w: number; h: number })[], edges: [] as Edge[] };
    const idx = indexSymbols(snapshot);

    const allowedEdges = structuralEdges(snapshot, idx).map(e => e.edgeKind === "IMPLEMENTS" ? {...e, sourceId: e.targetId, targetId: e.sourceId} : e).filter(
      (e) =>
        e.sourceId !== e.targetId &&
        activeEdgeKinds.has(e.edgeKind as EdgeKindFilter) &&
        idx.byId.has(e.sourceId) &&
        idx.byId.has(e.targetId)
    );

    // Seed set = focalSymbol + any user-expanded neighbor IDs
    const expandedSeeds = new Set<string>([focalSymbol.id, ...expandedNodeIds]);
    const visibleIds = new Set<string>([focalSymbol.id]);
    const roleById = new Map<string, "focal" | "caller" | "dependency" | "expanded">([
      [focalSymbol.id, "focal"],
    ]);

    // 1st-degree around focalSymbol first
    for (const e of allowedEdges) {
      if (e.targetId === focalSymbol.id) {
        visibleIds.add(e.sourceId);
        if (!roleById.has(e.sourceId)) roleById.set(e.sourceId, "caller");
      } else if (e.sourceId === focalSymbol.id) {
        visibleIds.add(e.targetId);
        if (!roleById.has(e.targetId)) roleById.set(e.targetId, "dependency");
      }
    }

    // Additional user-expanded seeds
    for (const seedId of expandedNodeIds) {
      if (!visibleIds.has(seedId)) continue;
      for (const e of allowedEdges) {
        if (e.sourceId === seedId && !visibleIds.has(e.targetId)) {
          visibleIds.add(e.targetId);
          roleById.set(e.targetId, "expanded");
        } else if (e.targetId === seedId && !visibleIds.has(e.sourceId)) {
          visibleIds.add(e.sourceId);
          roleById.set(e.sourceId, "expanded");
        }
      }
    }

    // Count how many unexpanded neighbors each visible node still has
    const unexpandedCountMap = new Map<string, number>();
    for (const vid of visibleIds) {
      if (expandedSeeds.has(vid)) {
        unexpandedCountMap.set(vid, 0);
        continue;
      }
      const hiddenNeighbors = new Set<string>();
      for (const e of allowedEdges) {
        if (e.sourceId === vid && !visibleIds.has(e.targetId)) hiddenNeighbors.add(e.targetId);
        if (e.targetId === vid && !visibleIds.has(e.sourceId)) hiddenNeighbors.add(e.sourceId);
      }
      unexpandedCountMap.set(vid, hiddenNeighbors.size);
    }

    // Group edges between visible pairs by (sourceId, targetId, edgeKind) so parallel edges never clutter
    const pairMap = new Map<
      string,
      { sourceId: string; targetId: string; edgeKind: string; count: number; labels: string[] }
    >();
    for (const e of allowedEdges) {
      if (!visibleIds.has(e.sourceId) || !visibleIds.has(e.targetId)) continue;
      const key = `${e.sourceId}->${e.targetId}::${e.edgeKind}`;
      const lbl =
        e.edgeKind === "CALLS" && e.targetMethod
          ? `${e.targetMethod}()`
          : e.label ?? e.edgeKind;
      const cur = pairMap.get(key);
      if (cur) {
        cur.count += 1;
        if (lbl && !cur.labels.includes(lbl)) cur.labels.push(lbl);
      } else {
        pairMap.set(key, {
          sourceId: e.sourceId,
          targetId: e.targetId,
          edgeKind: e.edgeKind,
          count: 1,
          labels: lbl ? [lbl] : [],
        });
      }
    }

    const sky = readThemeColor("sky", "#5aa7ff");
    const jade = readThemeColor("jade", "#43c59a");
    const orchid = readThemeColor("orchid", "#d27be0");
    const rose = readThemeColor("rose", "#f0768a");
    const islandSolid = readCssVar("island-solid", "#1e2128");
    const ink = readCssVar("ink", "#e9ebf0");
    const lineStrong = readCssVar("line-strong", "rgba(255,255,255,0.16)");

    const edges: Edge[] = [...pairMap.values()].map((g) => {
      const isImplements = g.edgeKind === "IMPLEMENTS";
      const isExtends = g.edgeKind === "EXTENDS";
      const isCalls = g.edgeKind === "CALLS";
      const isThrows = g.edgeKind === "THROWS";

      const color = isImplements || isExtends
        ? jade
        : isCalls
        ? sky
        : isThrows
        ? rose
        : orchid;

      const badgeText = isExtends ? "extends (declarado)" : isImplements
        ? "implements (estático)"
        : isCalls
        ? g.count > 1
          ? `${g.labels[0] ?? "chama"} +${g.count - 1} (estático)`
          : `${g.labels[0] ?? "chama"} (estático)`
        : isThrows
        ? "throws (estático)"
        : g.labels[0]
        ? `referência ${g.labels[0]}`
        : "depende (Tipo)";

      return {
        id: `uml-e::${g.sourceId}->${g.targetId}::${g.edgeKind}`,
        source: g.sourceId,
        target: g.targetId,
        type: "smoothstep",
        animated: isCalls && (g.sourceId === focalSymbol.id || g.targetId === focalSymbol.id),
        label: badgeText,
        style: {
          stroke: color,
          strokeWidth:
            g.sourceId === focalSymbol.id || g.targetId === focalSymbol.id ? 2.2 : 1.5,
          strokeDasharray: isImplements
            ? "8 4"
            : isThrows
            ? "5 4"
            : g.edgeKind === "DEPENDS_ON"
            ? "3 3"
            : undefined,
        },
        labelStyle: {
          fill: ink,
          fontSize: 10.5,
          fontFamily: "var(--font-mono)",
          fontWeight: 600,
        },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 6,
        labelBgStyle: {
          fill: islandSolid,
          stroke: lineStrong,
          strokeWidth: 1,
        },
        markerEnd: {
          type: isImplements || isExtends ? MarkerType.Arrow : MarkerType.ArrowClosed,
          color,
          width: 17,
          height: 17,
        },
      };
    });

    const nodes: (Node & { w: number; h: number })[] = [...visibleIds].map((id) => {
      const sym = idx.byId.get(id)!;
      const proj = projectsById.get(sym.projectId);
      const showAll = expandedMemberIds.has(id);
      const unexpanded = unexpandedCountMap.get(id) ?? 0;
      const hasHiddenMembers =
        !showAll &&
        ((showFields && sym.fields.length > 6) ||
          (showMethods && sym.methods.length > 6));

      const h = estimateClassNodeHeight(
        sym,
        showFields,
        showMethods,
        showSignatures,
        showAll,
        hasHiddenMembers || unexpanded > 0
      );

      return {
        id: sym.id,
        type: "umlClass",
        position: { x: 0, y: 0 },
        w: 364,
        h,
        data: {
          symbol: sym,
          language: proj?.primaryLanguage ?? "java",
          languageVersion: proj?.languageVersion ?? null,
          role: roleById.get(sym.id) ?? "expanded",
          selectedMethodName,
          showFields,
          showMethods,
          showSignatures,
          showAllMembers: showAll,
          unexpandedCount: unexpanded,
          direction,
          onSelectMethod: (mName: string) => openCode(sym.id, mName),
          onOpenFlow: (mName: string | null) =>
            focusSymbolInTab(sym.id, "flow", mName),
          onOpenCode: (mName: string | null) => openCode(sym.id, mName),
          onRefocus: () => selectSymbol(sym.id),
          onExpandNeighbors: () => onExpandNode(sym.id),
          onToggleAllMembers: () => onToggleAllMembers(sym.id),
        },
      };
    });

    return { nodes, edges };
  }, [
    snapshot,
    focalSymbol,
    projectsById,
    direction,
    showFields,
    showMethods,
    showSignatures,
    activeEdgeKinds,
    expandedNodeIds,
    expandedMemberIds,
    selectedMethodName,
    theme,
    openCode,
    focusSymbolInTab,
    selectSymbol,
    onExpandNode,
    onToggleAllMembers,
  ]);

  useEffect(() => {
    let cancelled = false;

    const runLayout = async () => {
      const graph = {
        id: "uml-class-diagram",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.direction": direction,
          "elk.layered.spacing.nodeNodeBetweenLayers": direction === "RIGHT" ? "195" : "155",
          "elk.spacing.nodeNode": "86",
          "elk.layered.spacing.edgeNodeBetweenLayers": "54",
          "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
          "elk.padding": "[top=48,left=48,bottom=48,right=48]",
        },
        children: rawDiagram.nodes.map((n) => ({
          id: n.id,
          width: n.w,
          height: n.h,
        })),
        edges: rawDiagram.edges.map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
          labels: e.label ? [{ id: e.id + "-label", text: String(e.label), width: Math.min(240, String(e.label).length * 7 + 20), height: 36 }] : [],
        })),
      };

      const laidOut = await elk.layout(graph);
      if (cancelled) return;

      const posMap = new Map<string, { x: number; y: number }>();
      for (const c of laidOut.children ?? []) {
        posMap.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
      }

      setLayoutNodes(
        rawDiagram.nodes.map((n) => ({
          ...n,
          position: posMap.get(n.id) ?? { x: 0, y: 0 },
        }))
      );
      const routed = new Map((laidOut.edges ?? []).map(edge => [edge.id, edge]));
      setLayoutEdges(rawDiagram.edges.map(edge => {
        const layout = routed.get(edge.id); const section = layout?.sections?.[0]; const label = layout?.labels?.[0];
        return {...edge, type: "routed", data: { ...edge.data,
          route: section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : undefined,
          labelPoint: label && label.x !== undefined && label.y !== undefined ? {x: label.x + (label.width ?? 0) / 2, y: label.y + (label.height ?? 0) / 2} : undefined }};
      }));
    };

    runLayout();
    return () => {
      cancelled = true;
    };
  }, [rawDiagram, direction]);

  useEffect(() => {
    if (layoutNodes.length === 0) return;
    const t = setTimeout(() => {
      fitView({ padding: 0.15, minZoom: 0.75, maxZoom: 1, duration: 280 });
    }, 50);
    return () => clearTimeout(t);
  }, [layoutNodes, fitView]);

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  return (
    <ReactFlow
      edgeTypes={ROUTED_EDGE_TYPES}
      nodes={layoutNodes}
      edges={layoutEdges}
      nodeTypes={CLASS_NODE_TYPES}
      onNodeDoubleClick={(_, node) => selectSymbol(node.id)}
      minZoom={0.18}
      maxZoom={1.65}
      fitView
      fitViewOptions={{ minZoom: 0.75, maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.35} color={dotColor} />
      <Controls showInteractive={false} position="bottom-right" />
      <MiniMap
        pannable
        zoomable
        position="bottom-left"
        nodeColor={(n) => {
          const d = n.data as UmlClassNodeData;
          if (d.role === "focal") return readThemeColor("violet", "#a18bff");
          if (d.role === "caller") return readThemeColor("jade", "#43c59a");
          if (d.role === "dependency") return readThemeColor("sky", "#5aa7ff");
          return readThemeColor("orchid", "#d27be0");
        }}
        maskColor="rgba(10, 13, 18, 0.55)"
        style={{
          background: "var(--island-solid)",
          border: "1px solid var(--line-strong)",
          borderRadius: 12,
        }}
      />
    </ReactFlow>
  );
}

/* ============================================================================
   MAIN CLASS DIAGRAM VIEW
   ============================================================================ */

const EDGE_LEGEND: { kind: EdgeKindFilter; label: string; color: string }[] = [
  { kind: "EXTENDS", label: "Herança", color: "jade" },
  { kind: "CALLS", label: "Chamadas possíveis", color: "sky" },
  { kind: "IMPLEMENTS", label: "Implementa", color: "jade" },
  { kind: "DEPENDS_ON", label: "Injecao / Tipo", color: "orchid" },
  { kind: "THROWS", label: "Excecoes", color: "rose" },
];

interface SavedClassView {
  direction: DiagramDirection;
  showFields: boolean;
  showMethods: boolean;
  showSignatures: boolean;
  activeEdgeKinds: EdgeKindFilter[];
  expandedNodeIds: string[];
  expandedMemberIds: string[];
}
const savedClassViews = new Map<string, SavedClassView>();

export function ClassAnatomyView() {
  const environmentId = useWorkspaceStore(s => s.activeSnapshot?.environment.id);
  const symbolId = useWorkspaceStore(s => s.selectedSymbolId);
  const viewKey = JSON.stringify([environmentId, symbolId]);
  return <ClassAnatomyViewInner key={viewKey} viewKey={viewKey} />;
}

function ClassAnatomyViewInner({ viewKey }: { viewKey: string }) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectSymbol = useWorkspaceStore((s) => s.selectSymbol);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);

  const saved = savedClassViews.get(viewKey);
  const [direction, setDirection] = useState<DiagramDirection>(saved?.direction ?? "RIGHT");
  const [showFields, setShowFields] = useState(saved?.showFields ?? true);
  const [showMethods, setShowMethods] = useState(saved?.showMethods ?? true);
  const [showSignatures, setShowSignatures] = useState(saved?.showSignatures ?? true);
  const [activeEdgeKinds, setActiveEdgeKinds] = useState<Set<EdgeKindFilter>>(
    () => new Set<EdgeKindFilter>(saved?.activeEdgeKinds ?? ["EXTENDS", "CALLS", "IMPLEMENTS", "DEPENDS_ON", "THROWS"])
  );
  const [expandedNodeIds, setExpandedNodeIds] = useState<Set<string>>(() => new Set(saved?.expandedNodeIds));
  const [expandedMemberIds, setExpandedMemberIds] = useState<Set<string>>(() => new Set(saved?.expandedMemberIds));

  const { focalSymbol, projectsById } = useMemo(() => {
    if (!snapshot) {
      return { focalSymbol: null, projectsById: new Map<number, ProjectRecord>() };
    }
    const pMap = new Map<number, ProjectRecord>();
    for (const p of snapshot.projects) pMap.set(p.id, p);
    const sym =
      snapshot.symbols.find((s) => s.id === selectedSymbolId) ??
      snapshot.symbols[0] ??
      null;
    return { focalSymbol: sym, projectsById: pMap };
  }, [snapshot, selectedSymbolId]);

  useEffect(() => {
    savedClassViews.set(viewKey, { direction, showFields, showMethods, showSignatures,
      activeEdgeKinds: [...activeEdgeKinds], expandedNodeIds: [...expandedNodeIds], expandedMemberIds: [...expandedMemberIds] });
    if (savedClassViews.size > 50) savedClassViews.delete(savedClassViews.keys().next().value!);
  }, [viewKey, direction, showFields, showMethods, showSignatures, activeEdgeKinds, expandedNodeIds, expandedMemberIds]);

  const toggleEdgeKind = (kind: EdgeKindFilter) => {
    setActiveEdgeKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind) && next.size > 1) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const handleExpandNode = useCallback((id: string) => {
    setExpandedNodeIds((prev) => new Set(prev).add(id));
  }, []);

  const handleToggleAllMembers = useCallback((id: string) => {
    setExpandedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  if (!snapshot || !focalSymbol) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <Orbit size={30} strokeWidth={1.5} className="mb-3 text-ink-3" />
        <div className="text-[14px] font-semibold text-ink">
          Nenhuma estrutura disponivel para o diagrama de classes
        </div>
        <p className="m-0 mt-1 max-w-[380px] text-[12px] text-ink-2">
          Selecione uma classe, interface ou servico na barra lateral para inspecionar seus compartimentos e relacoes estruturais.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top IDE Class Diagram Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-island-2/70 px-4 py-2 select-none">
        <div className="flex min-w-0 items-center gap-2">
          <SymbolIcon kind={focalSymbol.kind} size={19} />
          <select
            aria-label="Selecionar estrutura em foco"
            className="input !h-7 !w-auto max-w-[260px] !py-0 font-semibold !text-[12px]"
            value={focalSymbol.id}
            onChange={(e) => selectSymbol(e.target.value)}
          >
            {snapshot.symbols.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.projectName})
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn !h-7 !px-2.5 !text-[11px]"
            onClick={() => focusSymbolInTab(focalSymbol.id, "flow")}
          >
            <GitFork size={12} style={{ color: "var(--c-jade)" }} />
            Fluxo desta classe
          </button>

          {expandedNodeIds.size > 0 && (
            <button
              type="button"
              className="btn !h-7 !px-2 !text-[11px]"
              onClick={() => setExpandedNodeIds(new Set())}
              title="Voltar apenas para as relacoes diretas (1 grau)"
            >
              <RotateCcw size={12} />
              Resetar foco ({expandedNodeIds.size})
            </button>
          )}
        </div>

        {/* Compartment Toggles & Relation Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Compartments */}
          <div className="flex items-center rounded-lg border border-line bg-field p-0.5">
            <button
              type="button"
              onClick={() => setShowFields(!showFields)}
              className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
              style={{
                background: showFields ? "var(--select)" : "transparent",
                color: showFields ? "var(--ink)" : "var(--ink-3)",
              }}
            >
              Atributos
            </button>
            <button
              type="button"
              onClick={() => setShowMethods(!showMethods)}
              className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
              style={{
                background: showMethods ? "var(--select)" : "transparent",
                color: showMethods ? "var(--ink)" : "var(--ink-3)",
              }}
            >
              Metodos
            </button>
            {showMethods && (
              <button
                type="button"
                onClick={() => setShowSignatures(!showSignatures)}
                className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors"
                style={{
                  background: showSignatures ? "var(--select)" : "transparent",
                  color: showSignatures ? "var(--ink)" : "var(--ink-3)",
                }}
              >
                Parametros
              </button>
            )}
          </div>

          {/* Edge kind filter pills */}
          <div className="hidden items-center gap-1 xl:flex">
            {EDGE_LEGEND.map((item) => {
              const active = activeEdgeKinds.has(item.kind);
              const c = `var(--c-${item.color})`;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => toggleEdgeKind(item.kind)}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 font-mono text-[10.5px] transition-opacity"
                  style={{
                    opacity: active ? 1 : 0.4,
                    borderColor: active
                      ? `color-mix(in srgb, ${c} 45%, var(--line-strong))`
                      : "var(--line)",
                    background: active
                      ? `color-mix(in srgb, ${c} 12%, var(--field))`
                      : "var(--field)",
                    color: "var(--ink)",
                  }}
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ background: c }}
                  />
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="btn !h-7 !px-2 !text-[11px]"
            onClick={() =>
              setDirection((d) => (d === "RIGHT" ? "DOWN" : "RIGHT"))
            }
          >
            {direction === "RIGHT" ? (
              <>
                <ArrowLeftRight size={13} />
                LR
              </>
            ) : (
              <>
                <ArrowDownUp size={13} />
                TB
              </>
            )}
          </button>
        </div>
      </div>

      <p className="m-0 shrink-0 border-b border-line px-4 py-2 text-[11px] text-ink-2">Herança e interfaces mostram declarações do código. Chamadas e dependências representam destinos possíveis da análise estática; não comprovam execução.</p>
      {/* Interactive Spatial Class Diagram Canvas */}
      <div className="relative min-h-0 flex-1">
        <ReactFlowProvider>
          <ClassDiagramCanvasInner
            focalSymbol={focalSymbol}
            projectsById={projectsById}
            direction={direction}
            showFields={showFields}
            showMethods={showMethods}
            showSignatures={showSignatures}
            activeEdgeKinds={activeEdgeKinds}
            expandedNodeIds={expandedNodeIds}
            onExpandNode={handleExpandNode}
            expandedMemberIds={expandedMemberIds}
            onToggleAllMembers={handleToggleAllMembers}
          />
        </ReactFlowProvider>
      </div>
    </div>
  );
}
