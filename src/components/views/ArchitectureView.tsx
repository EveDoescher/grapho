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
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  FolderPlus,
  GitFork,
  Layers,
  Maximize2,
  RotateCcw,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { LAYERS, layerOf } from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import {
  LanguageIcon,
  TechBadge,
  TechIconOnly,
  languageLabel,
} from "../icons/LanguageIcon";
import { EmptyCanvasArt } from "../icons/Illustrations";
import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import {
  corridorWidthForLabels,
  routeZoneEdges,
  type NodeBox,
} from "../../lib/edgeRouting";

/* ============================================================================
   CUSTOM SPATIAL NODES FOR THE ARCHITECTURE CANVAS
   ============================================================================ */

interface ZoneData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  accent: string;
  width: number;
  height: number;
}

const ArchZoneNode = memo(function ArchZoneNode({
  data,
}: NodeProps<Node<ZoneData, "archZone">>) {
  const c = `var(--c-${data.accent})`;
  return (
    <div
      className="pointer-events-none rounded-2xl p-4 select-none"
      style={{
        width: data.width,
        height: data.height,
        background: `color-mix(in srgb, ${c} 5%, transparent)`,
        border: `1.5px dashed color-mix(in srgb, ${c} 28%, var(--line-strong))`,
      }}
    >
      <div className="flex items-center justify-between">
        <span
          className="font-mono text-[11px] font-bold tracking-wider uppercase"
          style={{ color: c }}
        >
          {data.title}
        </span>
        <span className="font-mono text-[10.5px] text-ink-3">{data.subtitle}</span>
      </div>
    </div>
  );
});

interface EntryPortData extends Record<string, unknown> {
  protocol: "REST" | "SOAP";
  projectName: string;
  items: string[];
  targetSymbolId: string;
  dimmed: boolean;
  highlighted: boolean;
  onOpenFlow: (symbolId: string) => void;
}

const ArchEntryPortNode = memo(function ArchEntryPortNode({
  data,
}: NodeProps<Node<EntryPortData, "archEntryPort">>) {
  const color = data.protocol === "REST" ? "jade" : "sky";
  const c = `var(--c-${color})`;

  return (
    <div
      className="w-[290px] rounded-2xl transition-opacity duration-150"
      style={{
        opacity: data.dimmed ? 0.3 : 1,
        background: "var(--island-solid)",
        border: `1.5px solid ${
          data.highlighted
            ? c
            : `color-mix(in srgb, ${c} 42%, var(--line-strong))`
        }`,
        boxShadow: data.highlighted
          ? `0 0 0 3px color-mix(in srgb, ${c} 22%, transparent), var(--shadow-island)`
          : "var(--shadow-island)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 rounded-t-2xl px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} 14%, transparent)`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2">
          <TechIconOnly tech={data.protocol === "REST" ? "rest" : "soap"} size={18} />
          <div>
            <div className="text-[12.5px] font-semibold text-ink">
              Porta {data.protocol}
            </div>
            <div className="font-mono text-[10px] text-ink-3">
              {data.projectName}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn !h-6 !px-2 !text-[10.5px]"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenFlow(data.targetSymbolId);
          }}
        >
          <GitFork size={11} style={{ color: c }} />
          Fluxo
        </button>
      </div>

      <div className="space-y-1 px-3.5 py-2.5">
        {data.items.map((route, idx) => (
          <div
            key={idx}
            className="rounded-md bg-field px-2 py-1 font-mono text-[11px] text-ink break-all"
            style={{ border: "1px solid var(--line)" }}
          >
            {route}
          </div>
        ))}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-0"
        style={{ background: c }}
      />
    </div>
  );
});

interface ProjectNodeData extends Record<string, unknown> {
  projectId: number;
  name: string;
  coordinates: string;
  primaryLanguage: string;
  languageVersion: string | null;
  technologies: string[];
  layerCounts: { key: string; label: string; color: string; count: number }[];
  packages: string[];
  expanded: boolean;
  dimmed: boolean;
  highlighted: boolean;
  onToggleExpand: (projectId: number) => void;
  onOpenLayers: (projectId: number) => void;
}

const ArchProjectNode = memo(function ArchProjectNode({
  data,
}: NodeProps<Node<ProjectNodeData, "archProject">>) {
  return (
    <div
      className="w-[430px] rounded-2xl transition-opacity duration-150"
      style={{
        opacity: data.dimmed ? 0.3 : 1,
        background: "var(--island-solid)",
        border: `1.5px solid ${
          data.highlighted ? "var(--accent)" : "var(--line-strong)"
        }`,
        boxShadow: data.highlighted
          ? "0 0 0 4px var(--accent-soft), var(--shadow-pop)"
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !border-0"
        style={{ background: "var(--c-sky)" }}
      />

      {/* Top Header with Official Brand Language + Era SVG */}
      <div
        className="flex items-start justify-between gap-3 rounded-t-2xl px-4 py-3.5"
        style={{
          background:
            "linear-gradient(135deg, color-mix(in srgb, var(--c-sky) 13%, transparent), color-mix(in srgb, var(--c-violet) 8%, transparent))",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex min-w-0 items-start gap-3">
          <LanguageIcon
            language={data.primaryLanguage}
            version={data.languageVersion}
            size={40}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-words text-[15px] font-semibold text-ink">
                {data.name}
              </span>
              <span className="chip">
                {languageLabel(data.primaryLanguage, data.languageVersion)}
              </span>
            </div>
            {data.coordinates && (
              <div className="mt-0.5 break-all font-mono text-[11px] text-ink-3">
                {data.coordinates}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="btn shrink-0 !h-7 !px-2.5 !text-[11px]"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenLayers(data.projectId);
          }}
        >
          <Layers size={13} style={{ color: "var(--c-violet)" }} />
          Explorar
        </button>
      </div>

      <div className="space-y-3 p-4">
        {/* Official Technology Stack Badges */}
        {data.technologies.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {data.technologies.map((t) => (
              <TechBadge key={t} tech={t} />
            ))}
          </div>
        )}

        {/* Internal Architectural Layers Matrix */}
        {data.layerCounts.length > 0 && (
          <div className="grid grid-cols-4 gap-1.5">
            {data.layerCounts.map((lc) => (
              <button
                key={lc.key}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onOpenLayers(data.projectId);
                }}
                className="cursor-pointer rounded-lg px-2 py-1.5 text-left transition-transform hover:scale-[1.02]"
                style={{
                  background: `color-mix(in srgb, var(--c-${lc.color}) 12%, var(--field))`,
                  border: `1px solid color-mix(in srgb, var(--c-${lc.color}) 30%, transparent)`,
                }}
              >
                <div className="text-[10px] font-medium text-ink-2">{lc.label}</div>
                <div
                  className="font-mono text-[14px] font-bold tabular-nums"
                  style={{ color: `var(--c-${lc.color})` }}
                >
                  {lc.count}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Progressive Package Drill-Down directly inside the Canvas */}
        {data.packages.length > 0 && (
          <div className="border-t border-line pt-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleExpand(data.projectId);
              }}
              className="flex w-full cursor-pointer items-center justify-between text-[11.5px] font-medium text-ink-2 hover:text-ink"
            >
              <span className="inline-flex items-center gap-1.5">
                {data.expanded ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                Modulos e Pacotes Internos ({data.packages.length})
              </span>
              <span className="font-mono text-[10px] text-ink-3">
                {data.expanded ? "recolher" : "expandir"}
              </span>
            </button>

            {data.expanded && (
              <div className="mt-2 space-y-1">
                {data.packages.map((pkg) => (
                  <div
                    key={pkg}
                    className="rounded-md bg-field px-2.5 py-1 font-mono text-[11px] text-ink-2 break-all"
                    style={{ border: "1px solid var(--line)" }}
                  >
                    {pkg}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-3 !w-3 !border-0"
        style={{ background: "var(--c-violet)" }}
      />
    </div>
  );
});

interface ExternalSystemData extends Record<string, unknown> {
  kind: "DB" | "CICS" | "SOAP" | "REST";
  title: string;
  projectName: string;
  items: string[];
  targetSymbolId: string;
  dbTech?: string;
  dimmed: boolean;
  highlighted: boolean;
  onOpenFlow: (symbolId: string) => void;
}

const ArchExternalSystemNode = memo(function ArchExternalSystemNode({
  data,
}: NodeProps<Node<ExternalSystemData, "archExternal">>) {
  const isDb = data.kind === "DB";
  const isCics = data.kind === "CICS";
  const color = isDb ? "teal" : isCics ? "orange" : "sky";
  const c = `var(--c-${color})`;

  return (
    <div
      className="w-[300px] rounded-2xl transition-opacity duration-150"
      style={{
        opacity: data.dimmed ? 0.3 : 1,
        background: "var(--island-solid)",
        border: `1.5px solid ${
          data.highlighted
            ? c
            : `color-mix(in srgb, ${c} 44%, var(--line-strong))`
        }`,
        boxShadow: data.highlighted
          ? `0 0 0 3px color-mix(in srgb, ${c} 22%, transparent), var(--shadow-island)`
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-0"
        style={{ background: c }}
      />

      {/* Sculpted header */}
      <div
        className="flex items-center justify-between gap-2 rounded-t-2xl px-3.5 py-3"
        style={{
          background: `color-mix(in srgb, ${c} 15%, transparent)`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2.5">
          {isDb && data.dbTech ? (
            <TechIconOnly tech={data.dbTech} size={22} />
          ) : isDb ? (
            <Database size={20} style={{ color: c }} />
          ) : (
            <Cpu size={20} style={{ color: c }} />
          )}
          <div>
            <div className="text-[13px] font-semibold text-ink">{data.title}</div>
            <div className="font-mono text-[10px] text-ink-3">
              {data.projectName}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn !h-6 !px-2 !text-[10.5px]"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenFlow(data.targetSymbolId);
          }}
        >
          Rastrear
        </button>
      </div>

      <div className="space-y-1 px-3.5 py-2.5">
        {data.items.map((item, idx) => (
          <div
            key={idx}
            className="flex items-center gap-2 rounded-md bg-field px-2.5 py-1 font-mono text-[11px] text-ink break-all"
            style={{ border: "1px solid var(--line)" }}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: c }}
            />
            {item}
          </div>
        ))}
      </div>
    </div>
  );
});

const nodeTypes = {
  archZone: ArchZoneNode,
  archEntryPort: ArchEntryPortNode,
  archProject: ArchProjectNode,
  archExternal: ArchExternalSystemNode,
};

/* ============================================================================
   SPATIAL ARCHITECTURE CANVAS ENGINE
   ============================================================================ */

function InnerArchitectureCanvas() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const theme = useWorkspaceStore((s) => s.theme);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const setFilterProjectId = useWorkspaceStore((s) => s.setFilterProjectId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const promptAndAddProject = useWorkspaceStore((s) => s.promptAndAddProject);

  const { fitView } = useReactFlow();
  const [expandedProjects, setExpandedProjects] = useState<Set<number>>(new Set());
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);

  const toggleProjectPackages = (pid: number) => {
    setExpandedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const openLayersForProject = (pid: number) => {
    setFilterProjectId(pid);
    setActiveTab("layers");
  };

  const openFlowForSymbol = (symbolId: string) => {
    focusSymbolInTab(symbolId, "flow");
  };

  const { nodes, edges } = useMemo(() => {
    if (!snapshot || snapshot.projects.length === 0) {
      return { nodes: [] as Node[], edges: [] as Edge[] };
    }

    const visibleProjects = snapshot.projects.filter(
      (p) => filterProjectId === null || p.id === filterProjectId
    );
    const visibleProjIds = new Set(visibleProjects.map((p) => p.id));

    // Group Inbound Ports by (projectId, protocol)
    const inboundGroups: {
      id: string;
      projectId: number;
      projectName: string;
      protocol: "REST" | "SOAP";
      items: string[];
      firstSymbolId: string;
    }[] = [];

    // Group Outbound Systems by (projectId, kind)
    const outboundGroups: {
      id: string;
      projectId: number;
      projectName: string;
      kind: "CICS" | "DB";
      items: string[];
      firstSymbolId: string;
      dbTech?: string;
    }[] = [];

    for (const proj of visibleProjects) {
      const pBounds = snapshot.boundaries.filter((b) => b.projectId === proj.id);
      for (const proto of ["REST", "SOAP"] as const) {
        const matching = pBounds.filter((b) => b.boundaryKind === proto);
        if (matching.length > 0) {
          inboundGroups.push({
            id: `in::${proj.id}::${proto}`,
            projectId: proj.id,
            projectName: proj.name,
            protocol: proto,
            items: matching.slice(0, 5).map((m) => `${m.name} (${m.detail})`),
            firstSymbolId: matching[0].sourceSymbolId,
          });
        }
      }

      for (const kind of ["CICS", "DB"] as const) {
        const matching = pBounds.filter((b) => b.boundaryKind === kind);
        if (matching.length > 0) {
          const dbTech = proj.technologies.find((t) =>
            ["postgresql", "oracle", "db2"].includes(t)
          );
          outboundGroups.push({
            id: `out::${proj.id}::${kind}`,
            projectId: proj.id,
            projectName: proj.name,
            kind,
            items: matching.slice(0, 6).map((m) => m.name),
            firstSymbolId: matching[0].sourceSymbolId,
            dbTech,
          });
        }
      }
    }

    // Build Raw Edges first so we know focus connectivity
    const rawEdges: {
      id: string;
      source: string;
      target: string;
      label: string;
      colorKey: string;
    }[] = [];

    for (const ing of inboundGroups) {
      rawEdges.push({
        id: `e-${ing.id}`,
        source: ing.id,
        target: `proj::${ing.projectId}`,
        label: ing.protocol === "REST" ? "HTTP / JSON" : "SOAP / WSDL",
        colorKey: ing.protocol === "REST" ? "jade" : "sky",
      });
    }

    snapshot.projectLinks.forEach((lnk, idx) => {
      if (
        visibleProjIds.has(lnk.fromProjectId) &&
        visibleProjIds.has(lnk.toProjectId)
      ) {
        rawEdges.push({
          id: `e-plnk-${idx}`,
          source: `proj::${lnk.fromProjectId}`,
          target: `proj::${lnk.toProjectId}`,
          label: `${lnk.linkKind} · ${lnk.detail}`,
          colorKey: "violet",
        });
      }
    });

    for (const outg of outboundGroups) {
      rawEdges.push({
        id: `e-${outg.id}`,
        source: `proj::${outg.projectId}`,
        target: outg.id,
        label: outg.kind === "DB" ? "JDBC / SQL" : "Commarea CICS",
        colorKey: outg.kind === "DB" ? "teal" : "orange",
      });
    }

    // Connected set when a node is focused
    const connectedIds = new Set<string>();
    if (focusedNodeId) {
      connectedIds.add(focusedNodeId);
      for (const e of rawEdges) {
        if (e.source === focusedNodeId || e.target === focusedNodeId) {
          connectedIds.add(e.source);
          connectedIds.add(e.target);
        }
      }
    }

    // Corridor widths come from the widest label that really lives in each
    // corridor (measured text + clearance on both sides). Project-to-project
    // links stay inside the center column and do not widen any corridor.
    const inboundLabels = rawEdges
      .filter((re) => re.source.startsWith("in::"))
      .map((re) => re.label);
    const outboundLabels = rawEdges
      .filter((re) => re.target.startsWith("out::"))
      .map((re) => re.label);

    const leftGap = corridorWidthForLabels(inboundLabels);
    const rightGap = corridorWidthForLabels(outboundLabels);

    const X_LEFT = 48;
    const X_CENTER = X_LEFT + 290 + leftGap;
    const X_RIGHT = X_CENTER + 430 + rightGap;

    const builtNodes: Node[] = [];
    const nodeBoxes: NodeBox[] = [];

    // Position Center Projects vertically with exact dynamic heights
    let centerY = 84;
    for (const proj of visibleProjects) {
      const pSyms = snapshot.symbols.filter((s) => s.projectId === proj.id);
      const packages = Array.from(
        new Set(pSyms.map((s) => s.packageName).filter(Boolean))
      ).sort();
      const isExpanded = expandedProjects.has(proj.id);

      const layerCounts = LAYERS.filter((l) => l.key !== "support").map((l) => ({
        key: l.key,
        label: l.label,
        color: l.color,
        count: pSyms.filter((s) => layerOf(s.stereotype) === l.key).length,
      }));

      const nodeId = `proj::${proj.id}`;
      const coord = [proj.groupId, proj.artifactId].filter(Boolean).join(":");

      const estimatedHeight =
        245 + (isExpanded ? packages.length * 30 + 16 : 0);

      builtNodes.push({
        id: nodeId,
        type: "archProject",
        position: { x: X_CENTER, y: centerY },
        zIndex: 10,
        data: {
          projectId: proj.id,
          name: proj.name,
          coordinates: coord,
          primaryLanguage: proj.primaryLanguage,
          languageVersion: proj.languageVersion,
          technologies: proj.technologies,
          layerCounts,
          packages,
          expanded: isExpanded,
          dimmed: !!focusedNodeId && !connectedIds.has(nodeId),
          highlighted: focusedNodeId === nodeId,
          onToggleExpand: toggleProjectPackages,
          onOpenLayers: openLayersForProject,
        },
      });
      nodeBoxes.push({
        id: nodeId,
        x: X_CENTER,
        y: centerY,
        width: 430,
        height: estimatedHeight,
      });

      centerY += estimatedHeight + 76;
    }

    // Position Left Entry Ports
    let leftY = 92;
    for (const ing of inboundGroups) {
      const h = 86 + ing.items.length * 32;
      builtNodes.push({
        id: ing.id,
        type: "archEntryPort",
        position: { x: X_LEFT, y: leftY },
        zIndex: 10,
        data: {
          protocol: ing.protocol,
          projectName: ing.projectName,
          items: ing.items,
          targetSymbolId: ing.firstSymbolId,
          dimmed: !!focusedNodeId && !connectedIds.has(ing.id),
          highlighted: focusedNodeId === ing.id,
          onOpenFlow: openFlowForSymbol,
        },
      });
      nodeBoxes.push({
        id: ing.id,
        x: X_LEFT,
        y: leftY,
        width: 290,
        height: h,
      });
      leftY += h + 42;
    }

    // Position Right External Systems
    let rightY = 92;
    for (const outg of outboundGroups) {
      const title =
        outg.kind === "DB" ? "Persistencia & Tabelas SQL" : "Mainframe IBM CICS";
      const h = 88 + outg.items.length * 30;
      builtNodes.push({
        id: outg.id,
        type: "archExternal",
        position: { x: X_RIGHT, y: rightY },
        zIndex: 10,
        data: {
          kind: outg.kind,
          title,
          projectName: outg.projectName,
          items: outg.items,
          targetSymbolId: outg.firstSymbolId,
          dbTech: outg.dbTech,
          dimmed: !!focusedNodeId && !connectedIds.has(outg.id),
          highlighted: focusedNodeId === outg.id,
          onOpenFlow: openFlowForSymbol,
        },
      });
      nodeBoxes.push({
        id: outg.id,
        x: X_RIGHT,
        y: rightY,
        width: 300,
        height: h,
      });
      rightY += h + 44;
    }

    const totalHeight = Math.max(centerY, leftY, rightY, 440) + 28;

    // Add Translucent Zone Backdrops behind nodes (zIndex: 0)
    const zoneBackdrops: Node[] = [
      {
        id: "zone::inbound",
        type: "archZone",
        position: { x: X_LEFT - 24, y: 24 },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Camada de Entrada",
          subtitle: `${inboundGroups.length} porta(s)`,
          accent: "jade",
          width: 338,
          height: totalHeight,
        },
      },
      {
        id: "zone::core",
        type: "archZone",
        position: { x: X_CENTER - 28, y: 24 },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Nucleo de Projetos & Modulos",
          subtitle: `${visibleProjects.length} projeto(s)`,
          accent: "sky",
          width: 486,
          height: totalHeight,
        },
      },
      {
        id: "zone::outbound",
        type: "archZone",
        position: { x: X_RIGHT - 24, y: 24 },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Fronteiras Externas & Dados",
          subtitle: `${outboundGroups.length} destino(s)`,
          accent: "orange",
          width: 348,
          height: totalHeight,
        },
      },
    ];

    const mutedLine = readCssVar("line-strong");
    const builtEdges: Edge[] = rawEdges.map((re) => {
      const active =
        !focusedNodeId ||
        re.source === focusedNodeId ||
        re.target === focusedNodeId;
      const stroke = active ? readThemeColor(re.colorKey) : mutedLine;

      return {
        id: re.id,
        source: re.source,
        target: re.target,
        type: "smoothstep",
        animated: !!focusedNodeId && active,
        label: re.label,
        style: {
          stroke,
          strokeWidth: active ? 2 : 1.2,
          opacity: active ? 1 : 0.25,
        },
        labelStyle: {
          fill: "var(--ink)",
          fontSize: 10.5,
          fontFamily: "var(--font-mono)",
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: "var(--island-solid)",
          stroke: "var(--line-strong)",
          strokeWidth: 1,
        },
        labelBgPadding: [7, 4],
        labelBgBorderRadius: 6,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 16,
          height: 16,
        },
      };
    });

    const routedEdges = routeZoneEdges(nodeBoxes, builtEdges);

    return {
      nodes: [...zoneBackdrops, ...builtNodes],
      edges: routedEdges,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, filterProjectId, expandedProjects, focusedNodeId, theme]);

  useEffect(() => {
    if (nodes.length > 0) {
      requestAnimationFrame(() =>
        fitView({ padding: 0.12, maxZoom: 1.05, duration: 220 })
      );
    }
  }, [filterProjectId, snapshot?.environment.id, fitView, nodes.length]);

  if (!snapshot || snapshot.projects.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <EmptyCanvasArt />
        <div className="mt-4 text-[14px] font-semibold text-ink">
          Canvas de Arquitetura vazio
        </div>
        <p className="m-0 mt-1 max-w-[380px] text-[12px] leading-relaxed text-ink-2">
          Adicione os projetos locais para explorar o mapa interativo de zonas, tecnologias, camadas e fronteiras externas.
        </p>
        <button
          type="button"
          className="btn btn-primary mt-4"
          onClick={promptAndAddProject}
        >
          <FolderPlus size={15} strokeWidth={1.8} />
          Adicionar projeto
        </button>
      </div>
    );
  }

  const allExpanded =
    expandedProjects.size >= snapshot.projects.length &&
    snapshot.projects.length > 0;

  return (
    <div className="relative h-full w-full">
      {/* Floating Canvas Toolbar */}
      <div className="island absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2 px-3 py-1.5">
        <span className="text-[12px] font-semibold text-ink">
          Canvas de Arquitetura
        </span>
        <div className="h-4 w-px bg-line" />
        <button
          type="button"
          className="btn !h-6 !px-2 !text-[11px]"
          onClick={() => {
            if (allExpanded) {
              setExpandedProjects(new Set());
            } else {
              setExpandedProjects(new Set(snapshot.projects.map((p) => p.id)));
            }
          }}
        >
          <Maximize2 size={11} />
          {allExpanded ? "Recolher pacotes" : "Expandir pacotes"}
        </button>

        {focusedNodeId && (
          <button
            type="button"
            className="btn !h-6 !px-2 !text-[11px]"
            onClick={() => setFocusedNodeId(null)}
          >
            <RotateCcw size={11} />
            Limpar foco
          </button>
        )}

        {filterProjectId !== null && (
          <button
            type="button"
            className="btn !h-6 !px-2 !text-[11px]"
            onClick={() => setFilterProjectId(null)}
          >
            Todos os projetos ({snapshot.projects.length})
          </button>
        )}
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={ROUTED_EDGE_TYPES}
        onNodeClick={(_, node) => {
          if (node.type === "archZone") return;
          setFocusedNodeId((prev) => (prev === node.id ? null : node.id));
        }}
        onPaneClick={() => setFocusedNodeId(null)}
        fitView
        minZoom={0.18}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <MiniMap
          pannable
          zoomable
          style={{
            background: "var(--island-solid)",
            border: "1px solid var(--line-strong)",
            borderRadius: 10,
          }}
          maskColor="rgba(0, 0, 0, 0.25)"
          nodeColor={(n) =>
            n.type === "archZone"
              ? "transparent"
              : n.type === "archEntryPort"
              ? readThemeColor("jade")
              : n.type === "archExternal"
              ? readThemeColor("orange")
              : readThemeColor("sky")
          }
        />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export function ArchitectureView() {
  return (
    <ReactFlowProvider>
      <InnerArchitectureCanvas />
    </ReactFlowProvider>
  );
}
