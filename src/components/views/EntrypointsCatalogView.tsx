import { memo, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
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
  ChevronDown,
  ChevronRight,
  Code2,
  FileJson2,
  GitFork,
  ListTree,
  Network,
  Orbit,
  Search,
  Waypoints,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  buildFieldTree,
  indexSymbols,
  listEntryPoints,
  resolveType,
  simpleType,
  type EntryPoint,
  type FieldNode,
  type SymbolIndex,
} from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { PayloadStudioPanel } from "../payload-studio/PayloadStudioPanel";
import type { ProjectRecord, SymbolField, SymbolRecord } from "../../types/grapho";

const elk = new ELK();

function verbColor(verb?: string | null): string {
  switch ((verb ?? "").toUpperCase()) {
    case "POST":
      return "jade";
    case "GET":
      return "sky";
    case "PUT":
    case "PATCH":
      return "amber";
    case "DELETE":
      return "rose";
    default:
      return "sky";
  }
}

/* ============================================================================
   1. INTERACTIVE CONTRACT & DATA-FLOW CANVAS NODES
   ============================================================================ */

interface ContractEndpointNodeData extends Record<string, unknown> {
  protocol: "REST" | "SOAP";
  httpMethod: string | null;
  title: string;
  handlerClass: string;
  handlerMethod: string;
  projectName: string;
  language: string;
  languageVersion: string | null;
  params: { source: string; name: string; type: string }[];
  exceptions: string[];
  onOpenFlow: () => void;
  onOpenCode: () => void;
}

const ContractEndpointNode = memo(function ContractEndpointNode({
  data,
}: NodeProps<Node<ContractEndpointNodeData, "contractEndpoint">>) {
  const accent = data.protocol === "REST" ? verbColor(data.httpMethod) : "sky";
  const c = `var(--c-${accent})`;

  return (
    <div
      className="w-[336px] rounded-[20px]"
      style={{
        background: "var(--island-solid)",
        border: `2px solid ${c}`,
        boxShadow: `0 0 0 4px color-mix(in srgb, ${c} 18%, transparent), var(--shadow-pop)`,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ width: 9, height: 9, background: "var(--c-amber)", border: "2px solid var(--island-solid)" }}
      />

      <div
        className="flex items-center justify-between gap-2 rounded-t-[18px] px-3.5 py-2.5"
        style={{
          background: `linear-gradient(135deg, color-mix(in srgb, ${c} 22%, transparent), color-mix(in srgb, ${c} 6%, transparent))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2">
          {data.protocol === "REST" ? (
            <span
              className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-bold"
              style={{ background: c, color: "#07101c" }}
            >
              {data.httpMethod ?? "HTTP"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-island-2 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-ink">
              <TechIconOnly tech="soap" size={13} />
              SOAP
            </span>
          )}
          <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-ink-2">
            Porta &amp; Handler
          </span>
        </div>

        <LanguageIcon
          language={data.language}
          version={data.languageVersion}
          size={20}
        />
      </div>

      <div className="space-y-2.5 p-3.5">
        <div className="break-words font-mono text-[13px] font-bold leading-snug text-ink">
          {data.title}
        </div>

        <div className="rounded-xl border border-line bg-field px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">
            Metodo Responsavel
          </div>
          <div className="mt-0.5 break-words font-mono text-[11.5px] font-semibold text-ink">
            {data.handlerClass}.{data.handlerMethod}()
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-ink-3">
            {data.projectName}
          </div>
        </div>

        {data.params.length > 0 && (
          <div className="space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase text-ink-3">
              Parametros de Rota / Query / Header
            </div>
            <div className="flex flex-wrap gap-1">
              {data.params.map((p, i) => (
                <span key={i} className="chip">
                  [{p.source}] {p.name}: {simpleType(p.type)}
                </span>
              ))}
            </div>
          </div>
        )}

        {data.exceptions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {data.exceptions.map((ex) => (
              <span
                key={ex}
                className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                style={{
                  color: "var(--c-rose)",
                  background: "color-mix(in srgb, var(--c-rose) 14%, transparent)",
                }}
              >
                falha: {ex}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            className="btn nodrag nopan !h-6 !px-2 !text-[11px]"
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenCode();
            }}
          >
            <Code2 size={12} style={{ color: c }} />
            Codigo
          </button>
          <button
            type="button"
            className="btn nodrag nopan !h-6 !px-2.5 !text-[11px]"
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenFlow();
            }}
          >
            <GitFork size={12} style={{ color: "var(--c-jade)" }} />
            Explorar Fluxo
          </button>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{ width: 9, height: 9, background: "var(--c-jade)", border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

interface ContractSchemaNodeData extends Record<string, unknown> {
  role: "request" | "response" | "nested";
  typeName: string;
  symbol: SymbolRecord | null;
  fields: SymbolField[];
  onInspectClass?: () => void;
  onOpenPayloadStudio?: () => void;
}

const ContractSchemaNode = memo(function ContractSchemaNode({
  data,
}: NodeProps<Node<ContractSchemaNodeData, "contractSchema">>) {
  const accent =
    data.role === "request"
      ? "amber"
      : data.role === "response"
      ? "jade"
      : "violet";
  const c = `var(--c-${accent})`;
  const roleLabel =
    data.role === "request"
      ? "Payload de Entrada (Request)"
      : data.role === "response"
      ? "Payload de Saida (Response)"
      : data.symbol?.kind === "Enum"
      ? "Enum Vinculado"
      : "Objeto Aninhado (Sub-DTO)";

  return (
    <div
      className="w-[318px] rounded-2xl"
      style={{
        background: "var(--island-solid)",
        border: `1.5px solid color-mix(in srgb, ${c} 48%, var(--line-strong))`,
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />

      <div
        className="rounded-t-2xl px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} 14%, transparent)`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider" style={{ color: c }}>
          {roleLabel}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <SymbolIcon kind={data.symbol?.kind ?? "Class"} size={17} />
          <span className="break-words font-mono text-[12.5px] font-bold text-ink">
            {data.typeName}
          </span>
        </div>
      </div>

      <div className="p-3">
        {data.fields.length === 0 ? (
          <div className="py-1 font-mono text-[11px] text-ink-3">
            {data.symbol
              ? "Estrutura sem campos declarados."
              : "Tipo primitivo ou externo ao workspace."}
          </div>
        ) : (
          <div className="space-y-1">
            {data.fields.slice(0, 10).map((f) => (
              <div
                key={f.name}
                className="flex items-center justify-between gap-2 rounded-md bg-field px-2 py-1 font-mono text-[11px]"
              >
                <div className="min-w-0 break-all text-ink">
                  <span>{f.name}</span>
                  {f.required && (
                    <span
                      className="ml-1 font-bold"
                      style={{ color: "var(--c-orange)" }}
                      title="Obrigatorio"
                    >
                      *
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-[10.5px]">
                  <span style={{ color: c }}>{simpleType(f.fieldType)}</span>
                  {f.maxLength !== null && (
                    <span className="text-[9.5px] text-ink-3">
                      ({f.maxLength})
                    </span>
                  )}
                </div>
              </div>
            ))}
            {data.fields.length > 10 && (
              <div className="pt-1 text-center font-mono text-[10px] text-ink-3">
                +{data.fields.length - 10} campos adicionais na Arvore de Campos
              </div>
            )}
          </div>
        )}

        {(data.onInspectClass || data.onOpenPayloadStudio) && (
          <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-line pt-2">
            {data.onInspectClass ? (
              <button
                type="button"
                className="btn btn-ghost nodrag nopan !h-6 !px-2 !text-[10.5px]"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onInspectClass?.();
                }}
              >
                <Orbit size={11} style={{ color: "var(--c-orchid)" }} />
                Ver Classe
              </button>
            ) : (
              <span />
            )}
            {data.onOpenPayloadStudio && (
              <button
                type="button"
                className="btn nodrag nopan !h-6 !px-2 !text-[10.5px]"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onOpenPayloadStudio?.();
                }}
              >
                <FileJson2 size={11} style={{ color: "var(--c-amber)" }} />
                Gerar Massa
              </button>
            )}
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

const CONTRACT_NODE_TYPES = {
  contractEndpoint: ContractEndpointNode,
  contractSchema: ContractSchemaNode,
};

function ContractCanvasInner({
  entry,
  idx,
  projectsById,
  onSwitchToMass,
}: {
  entry: EntryPoint;
  idx: SymbolIndex;
  projectsById: Map<number, ProjectRecord>;
  onSwitchToMass: () => void;
}) {
  const theme = useWorkspaceStore((s) => s.theme);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const selectSymbol = useWorkspaceStore((s) => s.selectSymbol);
  const setRightPanelOpen = useWorkspaceStore((s) => s.setRightPanelOpen);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const { fitView } = useReactFlow();

  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);

  const rawGraph = useMemo(() => {
    const gNodes: (Node & { w: number; h: number })[] = [];
    const gEdges: Edge[] = [];

    const amber = readThemeColor("amber", "#eab04a");
    const jade = readThemeColor("jade", "#43c59a");
    const violet = readThemeColor("violet", "#a18bff");
    const islandSolid = readCssVar("island-solid", "#1e2128");
    const ink = readCssVar("ink", "#e9ebf0");
    const lineStrong = readCssVar("line-strong", "rgba(255,255,255,0.16)");

    const makeEdge = (
      id: string,
      source: string,
      target: string,
      color: string,
      label: string
    ): Edge => ({
      id,
      source,
      target,
      type: "smoothstep",
      animated: true,
      label,
      style: { stroke: color, strokeWidth: 2 },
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
        color,
        width: 16,
        height: 16,
      },
    });

    const proj = projectsById.get(entry.symbol.projectId);
    const epNodeId = "contract-ep";
    const uniqueThrows = Array.from(
      new Set(entry.method.throws.map((t) => t.exceptionType))
    );

    gNodes.push({
      id: epNodeId,
      type: "contractEndpoint",
      position: { x: 0, y: 0 },
      w: 336,
      h:
        215 +
        (entry.otherParams.length > 0 ? 48 : 0) +
        (uniqueThrows.length > 0 ? 30 : 0),
      data: {
        protocol: entry.protocol,
        httpMethod: entry.method.httpMethod,
        title: entry.title,
        handlerClass: entry.symbol.name,
        handlerMethod: entry.method.name,
        projectName: entry.symbol.projectName,
        language: proj?.primaryLanguage ?? "java",
        languageVersion: proj?.languageVersion ?? null,
        params: entry.otherParams,
        exceptions: uniqueThrows,
        onOpenFlow: () =>
          focusSymbolInTab(entry.symbol.id, "flow", entry.method.name),
        onOpenCode: () => {
          selectSymbol(entry.symbol.id, entry.method.name);
          setInspectorTab("source");
          setRightPanelOpen(true);
        },
      },
    });

    const schemaHeight = (fieldsCount: number, hasButtons: boolean) =>
      92 + Math.min(10, Math.max(1, fieldsCount)) * 28 + (hasButtons ? 38 : 0);

    // Request DTO + Nested child DTOs feeding left-to-right into Request DTO -> Endpoint
    if (entry.bodyParam) {
      const reqSym = entry.bodySymbol;
      const reqId = "contract-req-root";
      const reqFields = reqSym?.fields ?? [];
      gNodes.push({
        id: reqId,
        type: "contractSchema",
        position: { x: 0, y: 0 },
        w: 318,
        h: schemaHeight(reqFields.length, !!reqSym),
        data: {
          role: "request",
          typeName: simpleType(entry.bodyParam.type),
          symbol: reqSym,
          fields: reqFields,
          onInspectClass: reqSym
            ? () => focusSymbolInTab(reqSym.id, "class-diagram")
            : undefined,
          onOpenPayloadStudio: reqSym ? onSwitchToMass : undefined,
        },
      });
      gEdges.push(
        makeEdge(
          "e::req->ep",
          reqId,
          epNodeId,
          amber,
          `recebe ${entry.bodyParam.name || "body"}`
        )
      );

      if (reqSym) {
        const seenNested = new Set<string>([reqSym.id]);
        for (const f of reqSym.fields) {
          const childSym = resolveType(idx, f.fieldType, reqSym.projectId);
          if (!childSym || seenNested.has(childSym.id)) continue;
          seenNested.add(childSym.id);
          const childId = `contract-req-nested::${childSym.id}`;
          gNodes.push({
            id: childId,
            type: "contractSchema",
            position: { x: 0, y: 0 },
            w: 318,
            h: schemaHeight(childSym.fields.length, true),
            data: {
              role: "nested",
              typeName: childSym.name,
              symbol: childSym,
              fields: childSym.fields,
              onInspectClass: () =>
                focusSymbolInTab(childSym.id, "class-diagram"),
            },
          });
          gEdges.push(
            makeEdge(
              `e::${childId}->${reqId}`,
              childId,
              reqId,
              violet,
              `campo ${f.name}`
            )
          );
        }
      }
    }

    // Response DTO + Nested child DTOs flowing out of Endpoint -> Response DTO -> Nested
    if (entry.responseType && entry.responseType !== "void") {
      const resSym = entry.responseSymbol;
      const resId = "contract-res-root";
      const resFields = resSym?.fields ?? [];
      gNodes.push({
        id: resId,
        type: "contractSchema",
        position: { x: 0, y: 0 },
        w: 318,
        h: schemaHeight(resFields.length, !!resSym),
        data: {
          role: "response",
          typeName: simpleType(entry.responseType),
          symbol: resSym,
          fields: resFields,
          onInspectClass: resSym
            ? () => focusSymbolInTab(resSym.id, "class-diagram")
            : undefined,
        },
      });
      gEdges.push(
        makeEdge(
          "e::ep->res",
          epNodeId,
          resId,
          jade,
          `retorna ${simpleType(entry.responseType)}`
        )
      );

      if (resSym) {
        const seenResNested = new Set<string>([resSym.id]);
        for (const f of resSym.fields) {
          const childSym = resolveType(idx, f.fieldType, resSym.projectId);
          if (!childSym || seenResNested.has(childSym.id)) continue;
          seenResNested.add(childSym.id);
          const childId = `contract-res-nested::${childSym.id}`;
          gNodes.push({
            id: childId,
            type: "contractSchema",
            position: { x: 0, y: 0 },
            w: 318,
            h: schemaHeight(childSym.fields.length, true),
            data: {
              role: "nested",
              typeName: childSym.name,
              symbol: childSym,
              fields: childSym.fields,
              onInspectClass: () =>
                focusSymbolInTab(childSym.id, "class-diagram"),
            },
          });
          gEdges.push(
            makeEdge(
              `e::${resId}->${childId}`,
              resId,
              childId,
              violet,
              `campo ${f.name}`
            )
          );
        }
      }
    }

    return { gNodes, gEdges };
  }, [
    entry,
    idx,
    projectsById,
    theme,
    focusSymbolInTab,
    selectSymbol,
    setInspectorTab,
    setRightPanelOpen,
    onSwitchToMass,
  ]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const laidOut = await elk.layout({
        id: "contract-dataflow",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.layered.spacing.nodeNodeBetweenLayers": "145",
          "elk.spacing.nodeNode": "64",
          "elk.padding": "[top=40,left=40,bottom=40,right=40]",
        },
        children: rawGraph.gNodes.map((n) => ({
          id: n.id,
          width: n.w,
          height: n.h,
        })),
        edges: rawGraph.gEdges.map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
        })),
      });
      if (cancelled) return;
      const posMap = new Map<string, { x: number; y: number }>();
      for (const c of laidOut.children ?? []) {
        posMap.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
      }
      setNodes(
        rawGraph.gNodes.map((n) => ({
          ...n,
          position: posMap.get(n.id) ?? { x: 0, y: 0 },
        }))
      );
      setEdges(rawGraph.gEdges);
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [rawGraph]);

  useEffect(() => {
    if (nodes.length === 0) return;
    const t = setTimeout(() => fitView({ padding: 0.16, duration: 260 }), 50);
    return () => clearTimeout(t);
  }, [entry.key, nodes.length, fitView]);

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={CONTRACT_NODE_TYPES}
      minZoom={0.25}
      maxZoom={1.6}
      fitView
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.35} color={dotColor} />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  );
}

/* ============================================================================
   2. COLLAPSIBLE NESTED SCHEMA TREE ROWS (FOR 60+ LINE PAYLOADS)
   ============================================================================ */

function ContractTreeRows({
  nodes,
  depth = 0,
}: {
  nodes: FieldNode[];
  depth?: number;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <>
      {nodes.map((n, i) => {
        const key = `${depth}-${n.name}-${i}`;
        const hasChildren = n.children.length > 0;
        const isClosed = collapsed.has(key);
        return (
          <div key={key}>
            <div
              className="flex items-center justify-between gap-3 border-b border-line px-3 py-1.5 text-[12px] hover:bg-raised"
              style={{ paddingLeft: 12 + depth * 18 }}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {hasChildren ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon !h-5 !w-5"
                    onClick={() => toggle(key)}
                  >
                    {isClosed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>
                ) : (
                  <span className="inline-block w-5 shrink-0" />
                )}
                <span className="break-all font-mono font-medium text-ink">
                  {n.name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                <span style={{ color: "var(--c-violet)" }}>{n.type}</span>
                {n.required ? (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px]"
                    style={{
                      color: "var(--c-orange)",
                      background: "color-mix(in srgb, var(--c-orange) 14%, transparent)",
                    }}
                  >
                    obrig.
                  </span>
                ) : (
                  <span className="text-[10px] text-ink-3">opc.</span>
                )}
                {n.maxLength !== null && (
                  <span className="chip">max {n.maxLength}</span>
                )}
              </div>
            </div>
            {hasChildren && !isClosed && (
              <ContractTreeRows nodes={n.children} depth={depth + 1} />
            )}
          </div>
        );
      })}
    </>
  );
}

/* ============================================================================
   3. MAIN ENTRYPOINTS & CONTRACTS VIEW
   ============================================================================ */

export function EntrypointsCatalogView() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);

  const [query, setQuery] = useState("");
  const [protocolFilter, setProtocolFilter] = useState<"ALL" | "REST" | "SOAP">("ALL");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detailMode, setDetailMode] = useState<"canvas" | "tree" | "mass">("canvas");

  const { entries, idx, projectsById } = useMemo(() => {
    if (!snapshot) {
      return {
        entries: [] as EntryPoint[],
        idx: null,
        projectsById: new Map<number, ProjectRecord>(),
      };
    }
    const i = indexSymbols(snapshot);
    const pMap = new Map<number, ProjectRecord>();
    for (const p of snapshot.projects) pMap.set(p.id, p);
    return { entries: listEntryPoints(snapshot, i), idx: i, projectsById: pMap };
  }, [snapshot]);

  // Sync when navigated from Sidebar or Flow
  useEffect(() => {
    if (!selectedSymbolId) return;
    const match = entries.find(
      (e) =>
        e.symbol.id === selectedSymbolId &&
        (!selectedMethodName || e.method.name === selectedMethodName)
    );
    if (match) setSelectedKey(match.key);
  }, [selectedSymbolId, selectedMethodName, entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((ep) => {
      if (filterProjectId !== null && ep.symbol.projectId !== filterProjectId) return false;
      if (protocolFilter !== "ALL" && ep.protocol !== protocolFilter) return false;
      if (!q) return true;
      return (
        ep.title.toLowerCase().includes(q) ||
        ep.symbol.name.toLowerCase().includes(q) ||
        ep.method.name.toLowerCase().includes(q) ||
        (ep.bodyParam?.type.toLowerCase().includes(q) ?? false)
      );
    });
  }, [entries, filterProjectId, protocolFilter, query]);

  const activeEntry =
    filtered.find((e) => e.key === selectedKey) ?? filtered[0] ?? null;

  const requestTree = useMemo(() => {
    if (!activeEntry || !activeEntry.bodySymbol || !idx) return [];
    return buildFieldTree(idx, activeEntry.bodySymbol, 4);
  }, [activeEntry, idx]);

  const responseTree = useMemo(() => {
    if (!activeEntry || !activeEntry.responseSymbol || !idx) return [];
    return buildFieldTree(idx, activeEntry.responseSymbol, 4);
  }, [activeEntry, idx]);

  if (!snapshot || !idx) return null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-island-2/70 px-4 py-2.5 select-none">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="m-0 text-[14px] font-semibold text-ink">
              Entradas, Contratos e Massas ({filtered.length})
            </h2>
          </div>

          <div className="flex rounded-lg border border-line bg-field p-0.5">
            {(["ALL", "REST", "SOAP"] as const).map((proto) => (
              <button
                key={proto}
                type="button"
                onClick={() => setProtocolFilter(proto)}
                className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  background: protocolFilter === proto ? "var(--select)" : "transparent",
                  color: protocolFilter === proto ? "var(--ink)" : "var(--ink-2)",
                }}
              >
                {proto === "ALL" ? "Todos" : proto}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-[220px]">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <input
              type="search"
              className="input !h-7 !text-[11.5px]"
              style={{ paddingLeft: 30 }}
              placeholder="Buscar rota, operacao ou DTO..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="flex rounded-lg border border-line bg-field p-0.5">
            <button
              type="button"
              onClick={() => setDetailMode("canvas")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium"
              style={{
                background: detailMode === "canvas" ? "var(--select)" : "transparent",
                color: detailMode === "canvas" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              <Network size={12} />
              Mapa do Contrato
            </button>
            <button
              type="button"
              onClick={() => setDetailMode("tree")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium"
              style={{
                background: detailMode === "tree" ? "var(--select)" : "transparent",
                color: detailMode === "tree" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              <ListTree size={12} />
              Arvore de Campos
            </button>
            <button
              type="button"
              onClick={() => setDetailMode("mass")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium"
              style={{
                background: detailMode === "mass" ? "var(--select)" : "transparent",
                color: detailMode === "mass" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              <FileJson2 size={12} />
              Gerar &amp; Validar Massa
            </button>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <Waypoints size={28} strokeWidth={1.5} className="mb-3 text-ink-3" />
          <div className="text-[13.5px] font-semibold text-ink">
            Nenhuma porta de entrada encontrada
          </div>
          <p className="m-0 mt-1 max-w-[380px] text-[12px] text-ink-2">
            Adicione um projeto com endpoints REST ou operacoes SOAP, ou ajuste os filtros acima.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Selector Rail */}
          <aside className="flex w-[310px] shrink-0 flex-col border-r border-line bg-island-solid/70 overflow-y-auto p-2 space-y-1.5">
            {filtered.map((ep) => {
              const selected = activeEntry?.key === ep.key;
              const proj = projectsById.get(ep.symbol.projectId);
              const accent =
                ep.protocol === "REST"
                  ? `var(--c-${verbColor(ep.method.httpMethod)})`
                  : "var(--c-sky)";

              return (
                <div
                  key={ep.key}
                  onClick={() => setSelectedKey(ep.key)}
                  className="cursor-pointer rounded-xl border p-2.5 transition-colors"
                  style={{
                    background: selected ? "var(--select)" : "var(--field)",
                    borderColor: selected ? accent : "var(--line)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {ep.protocol === "REST" ? (
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold"
                          style={{
                            color: accent,
                            background: `color-mix(in srgb, ${accent} 16%, transparent)`,
                          }}
                        >
                          {ep.method.httpMethod ?? "HTTP"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-ink">
                          <TechIconOnly tech="soap" size={11} />
                          SOAP
                        </span>
                      )}
                      {proj && (
                        <LanguageIcon
                          language={proj.primaryLanguage}
                          version={proj.languageVersion}
                          size={16}
                        />
                      )}
                      <span className="truncate font-mono text-[10px] text-ink-3">
                        {ep.symbol.projectName}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="btn btn-ghost !h-5 !px-1.5 !text-[10px]"
                      onClick={(e) => {
                        e.stopPropagation();
                        focusSymbolInTab(ep.symbol.id, "flow", ep.method.name);
                      }}
                    >
                      <GitFork size={11} style={{ color: "var(--c-jade)" }} />
                      Fluxo
                    </button>
                  </div>

                  <div className="mt-1.5 break-words font-mono text-[12px] font-semibold text-ink">
                    {ep.protocol === "REST"
                      ? ep.method.routePath ?? ep.title
                      : ep.title}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10.5px] text-ink-3">
                    <span className="break-all">
                      {ep.symbol.name}.{ep.method.name}()
                    </span>
                    {ep.bodyParam && (
                      <span style={{ color: "var(--c-amber)" }}>
                        {simpleType(ep.bodyParam.type)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Right Main Stage */}
          {activeEntry && (
            <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
              {detailMode === "canvas" ? (
                <div className="min-h-0 flex-1">
                  <ReactFlowProvider>
                    <ContractCanvasInner
                      entry={activeEntry}
                      idx={idx}
                      projectsById={projectsById}
                      onSwitchToMass={() => setDetailMode("mass")}
                    />
                  </ReactFlowProvider>
                </div>
              ) : detailMode === "tree" ? (
                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                  <section>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="panel-title uppercase">
                        Estrutura de Entrada (Request)
                      </span>
                      {activeEntry.bodyParam && (
                        <span className="chip">{activeEntry.bodyParam.type}</span>
                      )}
                    </div>

                    {activeEntry.otherParams.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {activeEntry.otherParams.map((p, pIdx) => (
                          <span key={pIdx} className="chip">
                            [{p.source}] {p.name}: {p.type}
                          </span>
                        ))}
                      </div>
                    )}

                    {requestTree.length > 0 ? (
                      <div className="overflow-hidden rounded-xl border border-line bg-island-solid">
                        <ContractTreeRows nodes={requestTree} />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-line bg-island-solid p-3.5 text-[12px] text-ink-3">
                        {activeEntry.bodyParam
                          ? `Tipo ${activeEntry.bodyParam.type} nao possui campos mapeados no workspace.`
                          : "Esta operacao nao recebe um corpo estruturado (DTO)."}
                      </div>
                    )}
                  </section>

                  <section>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="panel-title uppercase">
                        Estrutura de Saida (Response)
                      </span>
                      <span className="chip">{activeEntry.responseType}</span>
                    </div>

                    {responseTree.length > 0 ? (
                      <div className="overflow-hidden rounded-xl border border-line bg-island-solid">
                        <ContractTreeRows nodes={responseTree} />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-line bg-island-solid p-3.5 text-[12px] text-ink-3">
                        Retorno direto:{" "}
                        <span className="font-mono">{activeEntry.responseType}</span>
                      </div>
                    )}
                  </section>
                </div>
              ) : activeEntry.bodySymbol ? (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <PayloadStudioPanel
                    key={activeEntry.bodySymbol.id}
                    symbol={activeEntry.bodySymbol}
                  />
                </div>
              ) : activeEntry.responseSymbol ? (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <PayloadStudioPanel
                    key={activeEntry.responseSymbol.id}
                    symbol={activeEntry.responseSymbol}
                  />
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                  <FileJson2 size={26} className="mb-2 text-ink-3" />
                  <div className="text-[13px] font-semibold text-ink">
                    Nenhum DTO estruturado associado a esta operacao
                  </div>
                  <p className="m-0 mt-1 max-w-[360px] text-[12px] text-ink-2">
                    Selecione um endpoint que receba ou retorne um objeto mapeado para gerar ou validar massas JSON e XML offline.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
