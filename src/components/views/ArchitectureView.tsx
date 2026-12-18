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
  type OnNodesChange,
  type NodeProps,
} from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  GitFork,
  Layers,
  Maximize2,
  RotateCcw,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { LAYERS, layerOf } from "../../lib/flowModel";
import { diagramColor, readCssVar, readDiagramColor, type DiagramColor } from "../../lib/palette";
import { DiagramLegend } from "../shared/DiagramLegend";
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
  accent: DiagramColor;
  width: number;
  height: number;
}

const ArchZoneNode = memo(function ArchZoneNode({
  data,
}: NodeProps<Node<ZoneData, "archZone">>) {
  const c = diagramColor(data.accent);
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
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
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
  controllers: EntryController[];
  dimmed: boolean;
  highlighted: boolean;
  onOpenFlow: (symbolId: string, methodId: string) => void;
}

interface EntryController {
  id: string;
  name: string;
  packageName: string;
  operations: { id: string; verbs?: string[]; paths: string[] }[];
}

const ArchEntryPortNode = memo(function ArchEntryPortNode({
  data,
}: NodeProps<Node<EntryPortData, "archEntryPort">>) {
  const c = diagramColor("entry");

  return (
    <div
      className="w-[290px] rounded-2xl transition-opacity duration-150"
      style={{
        opacity: data.dimmed ? 0.3 : 1,
        background: "var(--island-solid)",
        border: `1.5px solid ${
          data.highlighted
            ? c
            : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`
        }`,
        boxShadow: data.highlighted
          ? "var(--shadow-island)"
          : "var(--shadow-island)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 rounded-t-2xl px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <TechIconOnly tech={data.protocol === "REST" ? "rest" : "soap"} size={18} />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="text-[12.5px] font-semibold text-ink">
              Entradas {data.protocol}
            </div>
            <div className="font-mono text-[10px] text-ink-3">
              {data.projectName}
            </div>
          </div>
        </div>

        <span className="chip shrink-0">{data.controllers.reduce((sum, controller) => sum + controller.operations.length, 0)} operações</span>
      </div>

      <div className="nowheel max-h-[320px] space-y-1.5 overflow-y-auto overscroll-contain px-3.5 py-2.5">
        {data.controllers.map(controller => (
          <details key={controller.id} className="nodrag nopan rounded-md border border-line bg-field" onClick={event => event.stopPropagation()}>
            <summary className="cursor-pointer px-2 py-1.5 text-[11px] text-ink [overflow-wrap:anywhere]" title={controller.packageName}>
              {controller.name} <span className="text-ink-3">({controller.operations.length})</span>
            </summary>
            <ul className="m-0 list-none space-y-1 border-t border-line p-1.5">
              {controller.operations.map(operation => <li key={operation.id}>
                <button type="button" className="row flex w-full items-start gap-2 px-1.5 py-1.5 text-left"
                  onClick={() => data.onOpenFlow(controller.id, operation.id)}>
                  <span className="min-w-0 flex-1 font-mono text-[11px] [overflow-wrap:anywhere]">
                    {operation.verbs && <span className="mb-0.5 block font-semibold" style={{ color: c }}>{operation.verbs.join(" · ")}</span>}
                    {operation.paths.map(path => <span key={path} className="block">{path}</span>)}
                  </span>
                  <GitFork size={12} className="mt-0.5 shrink-0 text-ink-3" aria-label="Abrir fluxo" />
                </button>
              </li>)}
            </ul>
          </details>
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
  layerCounts: { key: string; label: string; color: DiagramColor; count: number }[];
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
        style={{ background: "var(--diagram-link)" }}
      />

      {/* Top Header with Official Brand Language + Era SVG */}
      <div
        className="flex items-start justify-between gap-3 rounded-t-2xl px-4 py-3.5"
        style={{
          background:
            "linear-gradient(135deg, color-mix(in srgb, var(--diagram-link) 13%, transparent), color-mix(in srgb, var(--diagram-link) 8%, transparent))",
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
              <span className="[overflow-wrap:anywhere] text-[15px] font-semibold text-ink">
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
          <Layers size={13} style={{ color: "var(--diagram-link)" }} />
          Ver camadas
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
              <div
                key={lc.key}
                className="rounded-lg px-2 py-1.5 text-left"
                style={{
                  background: `color-mix(in srgb, ${diagramColor(lc.color)} var(--diagram-surface-strength), var(--field))`,
                  border: `1px solid color-mix(in srgb, ${diagramColor(lc.color)} var(--diagram-border-strength), var(--line-strong))`,
                }}
              >
                <div className="text-[10px] font-medium text-ink-2">{lc.label}</div>
                <div
                  className="font-mono text-[14px] font-bold tabular-nums"
                  style={{ color: diagramColor(lc.color) }}
                >
                  {lc.count}
                </div>
              </div>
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
        style={{ background: "var(--diagram-link)" }}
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
  const c = diagramColor(isDb ? "data" : "integration");

  return (
    <div
      className="w-[300px] rounded-2xl transition-opacity duration-150"
      style={{
        opacity: data.dimmed ? 0.3 : 1,
        background: "var(--island-solid)",
        border: `1.5px solid ${
          data.highlighted
            ? c
            : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`
        }`,
        boxShadow: data.highlighted
          ? "var(--shadow-island)"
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
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {isDb && data.dbTech ? (
            <TechIconOnly tech={data.dbTech} size={22} />
          ) : isDb ? (
            <Database size={20} style={{ color: c }} />
          ) : (
            <Cpu size={20} style={{ color: c }} />
          )}
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="text-[13px] font-semibold text-ink">{data.title}</div>
            <div className="font-mono text-[10px] text-ink-3">
              {data.projectName}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn shrink-0 !h-6 !px-2 !text-[10.5px]"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenFlow(data.targetSymbolId);
          }}
        >
          Ver fluxo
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
            <span className="min-w-0 [overflow-wrap:anywhere]">{item}</span>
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

function byProject<T extends { projectId: number }>(records: T[]) {
  const groups = new Map<number, T[]>();
  for (const record of records) {
    const group = groups.get(record.projectId);
    if (group) group.push(record);
    else groups.set(record.projectId, [record]);
  }
  return groups;
}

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

  const { fitView } = useReactFlow();
  const [expandedProjects, setExpandedProjects] = useState<Set<number>>(new Set());
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});
  const symbolsByProject = useMemo(() => byProject(snapshot?.symbols ?? []), [snapshot]);
  const boundariesByProject = useMemo(() => byProject(snapshot?.boundaries ?? []), [snapshot]);

  const onNodesChange = useCallback<OnNodesChange>((changes) => {
    if (!changes.some(change => change.type === "dimensions" && !change.id.startsWith("zone::"))) return;
    setCardHeights(previous => {
      let next = previous;
      for (const change of changes) {
        if (change.type !== "dimensions" || change.id.startsWith("zone::")) continue;
        const height = change.dimensions?.height;
        if (!height || next[change.id] === height) continue;
        if (next === previous) next = { ...previous };
        next[change.id] = height;
      }
      return next;
    });
  }, []);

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

  const openFlowForSymbol = (symbolId: string, methodId?: string) => {
    focusSymbolInTab(symbolId, "flow", methodId, false);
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
      controllers: EntryController[];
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
      const pBounds = boundariesByProject.get(proj.id) ?? [];
      for (const proto of ["REST", "SOAP"] as const) {
        const controllers: EntryController[] = [];
        for (const symbol of symbolsByProject.get(proj.id) ?? []) {
          const operations: EntryController["operations"] = [];
          for (const method of symbol.methods) {
            if (proto === "REST" && (method.httpMethod || method.routePath)) {
              operations.push({ id: method.id, verbs: method.httpMethods?.length ? method.httpMethods : [method.httpMethod ?? "HTTP"],
                paths: method.routePaths?.length ? method.routePaths : [method.routePath ?? "/"] });
            } else if (proto === "SOAP" && method.soapOperation) {
              operations.push({ id: method.id, paths: [method.soapOperation] });
            }
          }
          if (operations.length) controllers.push({ id: symbol.id, name: symbol.name, packageName: symbol.packageName, operations });
        }
        if (controllers.length > 0) {
          inboundGroups.push({
            id: `in::${proj.id}::${proto}`,
            projectId: proj.id,
            projectName: proj.name,
            protocol: proto,
            controllers: controllers.sort((a, b) => a.name.localeCompare(b.name) || a.packageName.localeCompare(b.packageName)),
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
      colorKey: DiagramColor;
    }[] = [];

    for (const ing of inboundGroups) {
      rawEdges.push({
        id: `e-${ing.id}`,
        source: ing.id,
        target: `proj::${ing.projectId}`,
        label: ing.protocol === "REST" ? "HTTP / JSON" : "SOAP / WSDL",
        colorKey: "entry",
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
          label: `${lnk.linkKind === "MAVEN_CANDIDATE" ? "Maven · candidata" : lnk.linkKind} · ${lnk.detail}`,
          colorKey: "link",
        });
      }
    });

    for (const outg of outboundGroups) {
      rawEdges.push({
        id: `e-${outg.id}`,
        source: `proj::${outg.projectId}`,
        target: outg.id,
        label: outg.kind === "DB" ? "JDBC / SQL" : "Commarea CICS",
        colorKey: outg.kind === "DB" ? "data" : "integration",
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

    const zonePadding = 24;
    const minimumGap = 2 * zonePadding + 44;
    const leftGap = Math.max(minimumGap, corridorWidthForLabels(inboundLabels) + 2 * zonePadding);
    const rightGap = Math.max(minimumGap, corridorWidthForLabels(outboundLabels) + 2 * zonePadding);

    const X_LEFT = 48;
    const X_CENTER = X_LEFT + 290 + leftGap;
    const X_RIGHT = X_CENTER + 430 + rightGap;

    const builtNodes: Node[] = [];
    const nodeBoxes: NodeBox[] = [];

    // Position Center Projects vertically with exact dynamic heights
    const top = 88;
    const cardGap = 32;
    let centerY = top;
    for (const proj of visibleProjects) {
      const pSyms = symbolsByProject.get(proj.id) ?? [];
      const packages = Array.from(
        new Set(pSyms.map((s) => s.packageName).filter(Boolean))
      ).sort();
      const isExpanded = expandedProjects.has(proj.id);

      const layerCounts = LAYERS.filter((l) => l.key !== "support").map((l) => ({
        key: l.key,
        label: l.label,
        color: l.key,
        count: pSyms.filter((s) => layerOf(s.stereotype) === l.key).length,
      }));

      const nodeId = `proj::${proj.id}`;
      const coord = [proj.groupId, proj.artifactId].filter(Boolean).join(":");

      const height = cardHeights[nodeId] ?? 245;

      builtNodes.push({
        id: nodeId,
        type: "archProject",
        position: { x: X_CENTER, y: centerY },
        measured: cardHeights[nodeId] ? { width: 430, height } : undefined,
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
        height,
      });

      centerY += height + cardGap;
    }

    // Position Left Entry Ports
    let leftY = top;
    for (const ing of inboundGroups) {
      const h = cardHeights[ing.id] ?? 78 + Math.min(ing.controllers.length * 30, 320);
      builtNodes.push({
        id: ing.id,
        type: "archEntryPort",
        position: { x: X_LEFT, y: leftY },
        measured: cardHeights[ing.id] ? { width: 290, height: h } : undefined,
        zIndex: 10,
        data: {
          protocol: ing.protocol,
          projectName: ing.projectName,
          controllers: ing.controllers,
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
      leftY += h + cardGap;
    }

    // Position Right External Systems
    let rightY = top;
    for (const outg of outboundGroups) {
      const title =
        outg.kind === "DB" ? "Persistencia & Tabelas SQL" : "Mainframe IBM CICS";
      const h = cardHeights[outg.id] ?? 88 + outg.items.length * 30;
      builtNodes.push({
        id: outg.id,
        type: "archExternal",
        position: { x: X_RIGHT, y: rightY },
        measured: cardHeights[outg.id] ? { width: 300, height: h } : undefined,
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
      rightY += h + cardGap;
    }

    const zoneTop = 24;
    const totalHeight = Math.max(centerY, leftY, rightY, top + 180) - cardGap + zonePadding - zoneTop;

    // Add Translucent Zone Backdrops behind nodes (zIndex: 0)
    const zoneBackdrops: Node[] = [
      {
        id: "zone::inbound",
        type: "archZone",
        position: { x: X_LEFT - zonePadding, y: zoneTop },
        measured: { width: 290 + 2 * zonePadding, height: totalHeight },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Camada de Entrada",
          subtitle: `${inboundGroups.length} porta(s)`,
          accent: "entry",
          width: 290 + 2 * zonePadding,
          height: totalHeight,
        },
      },
      {
        id: "zone::core",
        type: "archZone",
        position: { x: X_CENTER - zonePadding, y: zoneTop },
        measured: { width: 430 + 2 * zonePadding, height: totalHeight },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Projetos e módulos",
          subtitle: `${visibleProjects.length} projeto(s)`,
          accent: "support",
          width: 430 + 2 * zonePadding,
          height: totalHeight,
        },
      },
      {
        id: "zone::outbound",
        type: "archZone",
        position: { x: X_RIGHT - zonePadding, y: zoneTop },
        measured: { width: 300 + 2 * zonePadding, height: totalHeight },
        selectable: false,
        draggable: false,
        zIndex: 0,
        data: {
          title: "Fronteiras Externas & Dados",
          subtitle: outboundGroups.length ? `${outboundGroups.length} destino(s)` : "Nenhum destino mapeado",
          accent: "integration",
          width: 300 + 2 * zonePadding,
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
      const stroke = active ? readDiagramColor(re.colorKey) : mutedLine;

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
  }, [snapshot, filterProjectId, expandedProjects, focusedNodeId, theme, cardHeights, symbolsByProject, boundariesByProject]);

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
          onClick={() => setActiveTab("projects")}
        >
          Ir para projetos
        </button>
      </div>
    );
  }

  const visibleProjects = snapshot.projects.filter(project => filterProjectId === null || project.id === filterProjectId);
  const allExpanded = visibleProjects.every(project => expandedProjects.has(project.id));

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden">
      <div className="view-header">
        <div>
          <h1 className="view-title">Mapa de arquitetura</h1>
          <p className="view-description">Projetos, entradas e integrações identificados no código.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn !h-6 !px-2 !text-[11px]"
          onClick={() => {
            if (allExpanded) {
              setExpandedProjects(previous => new Set([...previous].filter(id => !visibleProjects.some(project => project.id === id))));
            } else {
              setExpandedProjects(previous => new Set([...previous, ...visibleProjects.map(project => project.id)]));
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
            Mostrar todas as conexões do mapa
          </button>
        )}

        </div>
      </div>

      <div className="min-h-0 flex-1">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodesDraggable={false}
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
              ? readDiagramColor("entry")
              : n.type === "archExternal"
              ? readDiagramColor((n.data as ExternalSystemData).kind === "DB" ? "data" : "integration")
              : readDiagramColor("support")
          }
        />
        <Controls showInteractive={false} />
        <DiagramLegend colors={["entry", "service", "integration", "data", "support"]} />
      </ReactFlow>
      </div>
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
