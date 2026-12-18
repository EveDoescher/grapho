import { memo, useEffect, useMemo, useState } from "react";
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
import {
  Eye,
  EyeOff,
  GitFork,
  Layers,
  Orbit,
  RotateCcw,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  LAYERS,
  getSymbolCallers,
  getSymbolDependencies,
  indexSymbols,
  layerOf,
} from "../../lib/flowModel";
import { diagramColor, readCssVar, readDiagramColor, type DiagramColor } from "../../lib/palette";
import { DiagramIcon } from "../icons/DiagramIcon";
import { DiagramLegend } from "../shared/DiagramLegend";
import { LanguageIcon } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import type { ProjectRecord, SymbolRecord } from "../../types/grapho";

/* ============================================================================
   CUSTOM NODES FOR THE ARCHITECTURAL SWIMLANE CANVAS
   ============================================================================ */

interface SwimlaneNodeData extends Record<string, unknown> {
  label: string;
  hint: string;
  accent: DiagramColor;
  count: number;
  displayedCount: number;
  width: number;
  height: number;
}

const LayerSwimlaneNode = memo(function LayerSwimlaneNode({
  data,
}: NodeProps<Node<SwimlaneNodeData, "layerSwimlane">>) {
  const c = diagramColor(data.accent);
  return (
    <div
      className="pointer-events-none rounded-2xl select-none"
      style={{
        width: data.width,
        height: data.height,
        background: `color-mix(in srgb, ${c} 3%, transparent)`,
        border: `1.5px dashed color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`,
      }}
    >
      <div
        className="flex items-center justify-between rounded-t-2xl px-4 py-3"
        style={{
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div>
          <div
            className="flex items-center gap-1.5 font-mono text-[12px] font-bold uppercase tracking-wider"
            style={{ color: c }}
          >
            <DiagramIcon role={data.accent} size={14} /> {data.label}
          </div>
          <div className="text-[10.5px] text-ink-2">{data.hint}</div>
        </div>
        <span className="chip">{data.displayedCount < data.count ? `${data.displayedCount}/${data.count}` : data.count}</span>
      </div>
    </div>
  );
});

interface LayerSymbolNodeData extends Record<string, unknown> {
  symbol: SymbolRecord;
  language: string;
  languageVersion: string | null;
  accent: DiagramColor;
  selected: boolean;
  callerCount?: number;
  depCount?: number;
  onOpenFlow: () => void;
  onOpenClass: () => void;
}

const LayerSymbolNode = memo(function LayerSymbolNode({
  data,
}: NodeProps<Node<LayerSymbolNodeData, "layerSymbol">>) {
  const { symbol } = data;
  const c = diagramColor(data.accent);

  const borderColor = data.selected
    ? "var(--accent)"
    : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`;

  return (
    <div
      className="group w-[276px] rounded-xl p-2.5 transition-opacity duration-150"
      style={{
        background: data.selected ? "var(--island-2)" : "var(--island-solid)",
        border: `${data.selected ? "2px" : "1.5px"} solid ${borderColor}`,
        boxShadow: data.selected
          ? "0 0 0 4px var(--accent-soft), var(--shadow-pop)"
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <SymbolIcon kind={symbol.kind} stereotype={symbol.stereotype} size={18} />
          <div className="min-w-0">
            <div className="break-words text-[12.5px] font-semibold leading-snug text-ink">
              {symbol.name}
            </div>
            {symbol.packageName && (
              <div className="break-all font-mono text-[9.5px] text-ink-3">
                {symbol.packageName}
              </div>
            )}
          </div>
        </div>

        {data.selected && <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="btn btn-ghost btn-icon nodrag nopan !h-6 !w-6"
            title="Abrir fluxo da estrutura"
            aria-label="Abrir fluxo da estrutura"
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenFlow();
            }}
          >
            <GitFork size={12} style={{ color: "var(--diagram-link)" }} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon nodrag nopan !h-6 !w-6"
            title="Abrir diagrama da classe"
            aria-label="Abrir diagrama da classe"
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenClass();
            }}
          >
            <Orbit size={12} style={{ color: "var(--ink-2)" }} />
          </button>
        </div>}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <LanguageIcon
            language={data.language}
            version={data.languageVersion}
            size={16}
          />
          <span className="truncate font-mono text-[10px] text-ink-2">
            {symbol.projectName}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-ink-3">
          {data.callerCount !== undefined && (
            <span
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                color: "var(--diagram-link)",
                background: "color-mix(in srgb, var(--diagram-link) 15%, transparent)",
              }}
            >
              chama ({data.callerCount})
            </span>
          )}
          {data.depCount !== undefined && (
            <span
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                color: "var(--diagram-link)",
                background: "color-mix(in srgb, var(--diagram-link) 15%, transparent)",
              }}
            >
              usado ({data.depCount})
            </span>
          )}
          {data.callerCount === undefined && data.depCount === undefined && (
            <span>{symbol.methods.length} met.</span>
          )}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import {
  corridorWidthForLabels,
  routeZoneEdges,
  type NodeBox,
} from "../../lib/edgeRouting";

const LAYER_NODE_TYPES = {
  layerSwimlane: LayerSwimlaneNode,
  layerSymbol: LayerSymbolNode,
};

/* ============================================================================
   SWIMLANE CANVAS INNER
   ============================================================================ */

const LAYER_PAGE_SIZE = 10;

function LayersCanvasInner({
  showAllWires,
}: {
  showAllWires: boolean;
}) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const theme = useWorkspaceStore((s) => s.theme);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const showSupportLayer = useWorkspaceStore((s) => s.showSupportLayer);
  const selectSymbol = useWorkspaceStore((s) => s.selectSymbol);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const { fitView } = useReactFlow();
  const [visiblePerLayer, setVisiblePerLayer] = useState(LAYER_PAGE_SIZE);

  const { nodes, edges, activeFocusedId, hasMore } = useMemo(() => {
    if (!snapshot) return { nodes: [] as Node[], edges: [] as Edge[], activeFocusedId: null, hasMore: false };

    const idx = indexSymbols(snapshot);
    const projectsById = new Map<number, ProjectRecord>();
    for (const p of snapshot.projects) projectsById.set(p.id, p);

    const availableLayers = LAYERS.filter(
      (l) => showSupportLayer || l.key !== "support"
    );

    const scopedSymbols = snapshot.symbols.filter(
      (s) =>
        (filterProjectId === null || s.projectId === filterProjectId) &&
        availableLayers.some((l) => l.key === layerOf(s.stereotype))
    );

    const visibleIdSet = new Set(scopedSymbols.map((s) => s.id));
    const activeFocusedId =
      selectedSymbolId && visibleIdSet.has(selectedSymbolId)
        ? selectedSymbolId
        : null;

    const callersMap = new Map<string, { count: number; confirmed: boolean }>();
    const depsMap = new Map<string, { count: number; confirmed: boolean }>();

    if (activeFocusedId) {
      for (const rel of getSymbolCallers(snapshot, idx, activeFocusedId)) {
        if (visibleIdSet.has(rel.symbol.id)) {
          callersMap.set(rel.symbol.id, {
            count: rel.count,
            confirmed: rel.confirmed,
          });
        }
      }
      for (const rel of getSymbolDependencies(snapshot, idx, activeFocusedId)) {
        if (visibleIdSet.has(rel.symbol.id)) {
          depsMap.set(rel.symbol.id, {
            count: rel.count,
            confirmed: rel.confirmed,
          });
        }
      }
    }
    const displayedSymbols = activeFocusedId
      ? scopedSymbols.filter(symbol => symbol.id === activeFocusedId || callersMap.has(symbol.id) || depsMap.has(symbol.id))
      : scopedSymbols;
    const occupiedLayers = new Set(displayedSymbols.map(symbol => layerOf(symbol.stereotype)));
    const visibleLayers = availableLayers.filter(layer => occupiedLayers.has(layer.key));

    const LANE_WIDTH = 324;
    // Lane gap follows the widest wire label that can appear between lanes
    // (measured text + clearance), instead of a fixed number.
    const wireLabels: string[] = [];
    for (const meta of callersMap.values()) wireLabels.push(`chama (${meta.count})`);
    for (const meta of depsMap.values()) wireLabels.push(`consome (${meta.count})`);
    const LANE_GAP = corridorWidthForLabels(wireLabels, 120);
    const HEADER_OFFSET = 86;
    const CARD_STEP_Y = 116;

    const symbolsByLayer = new Map<string, SymbolRecord[]>();
    const totalsByLayer = new Map<string, number>();
    let maxRows = 1;
    let hasMore = false;
    for (const l of visibleLayers) {
      const list = displayedSymbols
        .filter((s) => layerOf(s.stereotype) === l.key)
        .sort((a, b) => a.name.localeCompare(b.name));
      const visible = activeFocusedId ? list : list.slice(0, visiblePerLayer);
      totalsByLayer.set(l.key, list.length);
      symbolsByLayer.set(l.key, visible);
      maxRows = Math.max(maxRows, visible.length);
      hasMore ||= visible.length < list.length;
    }

    const laneHeight = Math.max(420, HEADER_OFFSET + maxRows * CARD_STEP_Y + 32);

    const outNodes: Node[] = [];
    const nodeBoxes: NodeBox[] = [];

    visibleLayers.forEach((layer, colIdx) => {
      const laneX = 36 + colIdx * (LANE_WIDTH + LANE_GAP);
      const list = symbolsByLayer.get(layer.key) ?? [];

      outNodes.push({
        id: `lane::${layer.key}`,
        type: "layerSwimlane",
        position: { x: laneX, y: 24 },
        selectable: false,
        draggable: false,
        zIndex: -1,
        data: {
          label: layer.label,
          hint: layer.hint,
          accent: layer.key,
          count: totalsByLayer.get(layer.key) ?? 0,
          displayedCount: list.length,
          width: LANE_WIDTH,
          height: laneHeight,
        },
      });

      list.forEach((sym, rowIdx) => {
        const proj = projectsById.get(sym.projectId);
        const isSelected = sym.id === activeFocusedId;
        const caller = callersMap.get(sym.id);
        const dep = depsMap.get(sym.id);

        const cardX = laneX + (LANE_WIDTH - 276) / 2;
        const cardY = 24 + HEADER_OFFSET + rowIdx * CARD_STEP_Y;

        outNodes.push({
          id: sym.id,
          type: "layerSymbol",
          position: {
            x: cardX,
            y: cardY,
          },
          data: {
            symbol: sym,
            language: proj?.primaryLanguage ?? "java",
            languageVersion: proj?.languageVersion ?? null,
            accent: layer.key,
            selected: isSelected,
            callerCount: caller?.count,
            depCount: dep?.count,
            onOpenFlow: () => focusSymbolInTab(sym.id, "flow"),
            onOpenClass: () => focusSymbolInTab(sym.id, "class-diagram"),
          },
        });
        nodeBoxes.push({
          id: sym.id,
          x: cardX,
          y: cardY,
          width: 276,
          height: 92,
        });
      });
    });

    const linkColor = readDiagramColor("link");
    const islandSolid = readCssVar("island-solid", "#1e2128");
    const ink = readCssVar("ink", "#e9ebf0");
    const lineStrong = readCssVar("line-strong", "rgba(255,255,255,0.18)");

    const outEdges: Edge[] = [];

    if (activeFocusedId) {
      for (const [callerId, meta] of callersMap.entries()) {
        outEdges.push({
          id: `layer-e::${callerId}->${activeFocusedId}`,
          source: callerId,
          target: activeFocusedId,
          type: "smoothstep",
          label: `chama (${meta.count})`,
          style: {
            stroke: linkColor,
            strokeWidth: 2.3,
            strokeDasharray: meta.confirmed ? undefined : "5 4",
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
            type: MarkerType.ArrowClosed,
            color: linkColor,
            width: 16,
            height: 16,
          },
        });
      }

      for (const [depId, meta] of depsMap.entries()) {
        outEdges.push({
          id: `layer-e::${activeFocusedId}->${depId}`,
          source: activeFocusedId,
          target: depId,
          type: "smoothstep",
          label: `consome (${meta.count})`,
          style: {
            stroke: linkColor,
            strokeWidth: 2.3,
            strokeDasharray: meta.confirmed ? undefined : "5 4",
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
            type: MarkerType.ArrowClosed,
            color: linkColor,
            width: 16,
            height: 16,
          },
        });
      }
    } else if (showAllWires) {
      const seenPairs = new Set<string>();
      const renderedIds = new Set(nodeBoxes.map(box => box.id));
      for (const e of snapshot.edges) {
        if (e.sourceId === e.targetId) continue;
        if (!renderedIds.has(e.sourceId) || !renderedIds.has(e.targetId)) continue;
        const pairKey = `${e.sourceId}->${e.targetId}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        outEdges.push({
          id: `layer-all::${pairKey}`,
          source: e.sourceId,
          target: e.targetId,
          type: "smoothstep",
          style: {
            stroke: linkColor,
            strokeWidth: 1.4,
            opacity: 0.45,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: linkColor,
            width: 13,
            height: 13,
          },
        });
      }
    }

    return { nodes: outNodes, edges: routeZoneEdges(nodeBoxes, outEdges), activeFocusedId, hasMore };
  }, [
    snapshot,
    filterProjectId,
    selectedSymbolId,
    showSupportLayer,
    showAllWires,
    visiblePerLayer,
    theme,
    focusSymbolInTab,
  ]);

  useEffect(() => {
    if (nodes.length === 0) return;
    const t = setTimeout(() => fitView({ padding: 0.12, maxZoom: 1 }), 50);
    return () => clearTimeout(t);
  }, [showSupportLayer, filterProjectId, activeFocusedId, fitView, nodes.length]);

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  return (
    <div className="relative h-full w-full">
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-1.5">
        {hasMore && <button type="button" className="btn pointer-events-auto" onClick={() => setVisiblePerLayer(count => count + LAYER_PAGE_SIZE)}>
          Mostrar mais estruturas por camada
        </button>}
        {activeFocusedId && (
          <button
            type="button"
            className="btn pointer-events-auto !h-7 bg-island-solid/95 !px-2.5 !text-[11px]"
            onClick={() => selectSymbol(null)}
          >
            <RotateCcw size={12} />
            Mostrar todas as estruturas
          </button>
        )}
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={LAYER_NODE_TYPES}
        edgeTypes={ROUTED_EDGE_TYPES}
        onNodeClick={(_, node) => {
          if (node.type === "layerSymbol") {
            focusSymbolInTab(node.id, "layers", null, false);
          }
        }}
        onPaneClick={() => selectSymbol(null)}
        minZoom={0.2}
        maxZoom={1.65}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.35} color={dotColor} />
        <Controls showInteractive={false} position="bottom-right" />
        <MiniMap
          pannable
          zoomable
          position="bottom-left"
          nodeColor={(n) => {
            if (n.type === "layerSwimlane") return "transparent";
            const d = n.data as LayerSymbolNodeData;
            return readDiagramColor(d.accent);
          }}
          maskColor="rgba(10, 13, 18, 0.55)"
          style={{
            background: "var(--island-solid)",
            border: "1px solid var(--line-strong)",
            borderRadius: 12,
          }}
        />
        <DiagramLegend colors={["entry", "service", "integration", "data", "support", "class", "interface", "object", "enum"]} />
      </ReactFlow>
    </div>
  );
}

/* ============================================================================
   MAIN LAYERS VIEW
   ============================================================================ */

export function LayersView() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const showSupportLayer = useWorkspaceStore((s) => s.showSupportLayer);
  const setShowSupportLayer = useWorkspaceStore((s) => s.setShowSupportLayer);

  const [showAllWires, setShowAllWires] = useState(false);

  if (!snapshot) return null;

  const scopedSymbols = snapshot.symbols.filter(
    (s) => filterProjectId === null || s.projectId === filterProjectId
  );

  const supportCount = scopedSymbols.filter(
    (s) => layerOf(s.stereotype) === "support"
  ).length;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="view-header">
        <div className="flex items-center gap-2.5">
          <Layers size={16} style={{ color: "var(--ink-2)" }} />
          <div>
            <h1 className="view-title">Estruturas por camada</h1>
            <p className="view-description">
              Selecione uma estrutura para ver quem a chama e de que ela depende.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn aria-pressed:!bg-select"
            aria-pressed={showAllWires}
            onClick={() => setShowAllWires(!showAllWires)}
          >
            Conexões entre estruturas visíveis
          </button>

          <button
            type="button"
            className="btn aria-pressed:!bg-select"
            aria-pressed={showSupportLayer}
            onClick={() => setShowSupportLayer(!showSupportLayer)}
          >
            {showSupportLayer ? <EyeOff size={13} /> : <Eye size={13} />}
            {showSupportLayer
              ? "Ocultar estruturas de apoio"
              : `Mostrar estruturas de apoio (${supportCount})`}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <ReactFlowProvider>
          <LayersCanvasInner key={filterProjectId} showAllWires={showAllWires} />
        </ReactFlowProvider>
      </div>
    </div>
  );
}
