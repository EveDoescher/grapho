import { memo, useEffect, useMemo, useState } from "react";
import { EnumValues } from "../shared/EnumValues";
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
  Code2,
  FileJson2,
  GitFork,
  ListTree,
  Network,
  Search,
  Orbit,
  Waypoints,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  buildFieldTree,
  enumLookupField,
  enumSymbolForField,
  enumValues,
  enumValuesForType,
  findMethodByReference,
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
import { useMeasuredSizes, withMeasuredSizes } from "../../lib/useMeasuredSizes";
import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import {
  applyElkLayoutToGraph,
  buildElkGraphWithSeparatedPorts,
  LABEL_CLEARANCE,
} from "../../lib/edgeRouting";
import { PayloadStudioPanel } from "../payload-studio/PayloadStudioPanel";
import { ContractSpecification, contractTestModel, type ContractSide } from "./ContractSpecification";
import type { ProjectRecord, SymbolRecord } from "../../types/grapho";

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
      className="w-[336px] rounded-[20px] [overflow-wrap:anywhere]"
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
            Operação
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
            Método responsável
          </div>
          <div className="mt-0.5 break-words font-mono text-[11.5px] font-semibold text-ink">
            {data.handlerClass}.{data.handlerMethod}()
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-ink-3">
            {data.projectName}
          </div>
        </div>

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
  fields: FieldNode[];
  enumPorts?: string[];
  emptyMessage: string;
  details?: string;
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
      ? "Entrada · requisição"
      : data.role === "response"
      ? "Saída · resposta"
      : "Tipo de campo · objeto aninhado";

  return (
    <div
      className="w-[318px] rounded-2xl [overflow-wrap:anywhere]"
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
        <div className="mt-1 flex min-w-0 items-center gap-2">
          <SymbolIcon kind={data.symbol?.kind ?? "Class"} size={17} />
          <span className="min-w-0 font-mono text-[12.5px] font-bold text-ink" title={data.typeName}>
            {data.typeName}
          </span>
        </div>
        {data.details && <div className="mt-1 text-[11px] text-ink-2">{data.details}</div>}
      </div>

      <div className="p-3">
        {data.fields.length === 0 ? (
          <div className="py-1 font-mono text-[11px] text-ink-3">
            {data.emptyMessage}
          </div>
        ) : (
          <div className="space-y-1">
            {data.fields.slice(0, 10).map((f) => (
              <div
                key={f.name}
                className="min-w-0 rounded-md bg-field px-2 py-1 font-mono text-[11px]"
              >
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 truncate text-ink" title={f.name}>{f.name}
                  {f.required && (
                    <span
                      className="ml-1 font-bold"
                      style={{ color: "var(--c-orange)" }}
                      title="Obrigatorio"
                    >
                      *
                    </span>
                  )}</span>
                  <span className="min-w-0 max-w-[48%] truncate text-[10.5px]" title={f.type} style={{ color: f.enumDeclaredValues ? "var(--c-violet)" : c }}>
                    {f.enumDeclaredValues && "Enum · "}{simpleType(f.type)}
                  {f.maxLength !== null && (
                    <span className="ml-1 text-[9.5px] text-ink-3">({f.maxLength})</span>
                  )}</span>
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
                Dados de teste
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
      {data.enumPorts?.map((id, index, ports) => (
        <Handle key={id} id={id} type="source" position={Position.Bottom} isConnectable={false}
          style={{ left: `${(index + 1) * 100 / (ports.length + 1)}%`, background: "var(--c-violet)" }} />
      ))}
    </div>
  );
});

interface ContractEnumData extends Record<string, unknown> {
  name: string;
  qualifiedName: string;
  side: "entrada" | "saída";
  uses: Set<string>;
  values: string[];
  onInspect: () => void;
}

const ENUM_CARD_WIDTH = 244;
const ENUM_CARD_GAP = 24;

const ContractEnumNode = memo(function ContractEnumNode({ data }: NodeProps<Node<ContractEnumData, "contractEnum">>) {
  return <div className="rounded-2xl border border-dashed bg-island-solid p-3 [overflow-wrap:anywhere]"
    style={{ width: ENUM_CARD_WIDTH, borderColor: "var(--c-violet)", boxShadow: "var(--shadow-island)" }}>
    <Handle type="target" position={Position.Top} isConnectable={false} style={{ background: "var(--c-violet)" }} />
    <div className="text-[10px] font-semibold uppercase text-[var(--c-violet)]">Enum · tipo da {data.side}</div>
    <div className="mt-1 flex items-center gap-2">
      <SymbolIcon kind="Enum" size={16} />
      <button type="button" className="nodrag nopan min-w-0 cursor-pointer text-left font-mono text-[12px] font-bold text-ink hover:underline"
        title={data.qualifiedName} onClick={data.onInspect}>{data.name}</button>
    </div>
    <div className="nowheel mt-2 max-h-32 space-y-2 overflow-y-auto overscroll-contain rounded-lg border border-line bg-field p-2">
      <div className="text-[11px] text-ink-2">Usado em <span className="font-mono text-ink">{[...data.uses].join(" · ")}</span></div>
      <EnumValues values={data.values} />
    </div>
  </div>;
});

const CONTRACT_NODE_TYPES = {
  contractEndpoint: ContractEndpointNode,
  contractSchema: ContractSchemaNode,
  contractEnum: ContractEnumNode,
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
    const enumReferences = new Map<string, Map<string, ContractEnumData>>();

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
      label: string,
      structural = false,
    ): Edge => ({
      id,
      source,
      target,
      type: "smoothstep",
      label,
      style: { stroke: color, strokeWidth: structural ? 1.5 : 2, strokeDasharray: structural ? "5 5" : undefined },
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
      markerEnd: structural ? undefined : {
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
        (uniqueThrows.length > 0 ? 30 : 0),
      data: {
        protocol: entry.protocol,
        httpMethod: entry.method.httpMethods?.length ? entry.method.httpMethods.join(" | ") : entry.method.httpMethod,
        title: entry.title,
        handlerClass: entry.symbol.name,
        handlerMethod: entry.method.name,
        projectName: entry.symbol.projectName,
        language: proj?.primaryLanguage ?? "java",
        languageVersion: proj?.languageVersion ?? null,
        exceptions: uniqueThrows,
        onOpenFlow: () =>
          focusSymbolInTab(entry.symbol.id, "flow", entry.method.id),
        onOpenCode: () => {
          selectSymbol(entry.symbol.id, entry.method.id);
          setInspectorTab("source");
          setRightPanelOpen(true);
        },
      },
    });

    const addSchema = (id: string, data: ContractSchemaNodeData) => {
      const { symbol } = data;
      gNodes.push({
        id, type: "contractSchema", position: { x: 0, y: 0 }, w: 318,
        h: 122 + Math.min(data.fields.length, 10) * 28 + (symbol ? 34 : 0),
        data: { ...data, onInspectClass: symbol ? () => focusSymbolInTab(symbol.id, "class-diagram") : undefined },
      });
    };

    const registerEnum = (source: string, side: ContractEnumData["side"], context: SymbolRecord, type: string, use: string) => {
      const symbol = resolveType(idx, type, context);
      registerEnumSymbol(source, side, symbol, enumValuesForType(type, context, symbol), use);
    };

    const registerEnumSymbol = (source: string, side: ContractEnumData["side"], symbol: SymbolRecord | null, values: string[] | undefined, use: string) => {
      if (!symbol || !values) return;
      const id = `enum::${source}::${symbol.id}`;
      let references = enumReferences.get(source);
      if (!references) {
        references = new Map();
        enumReferences.set(source, references);
      }
      const existing = references.get(id);
      if (existing) {
        existing.uses.add(use);
        return;
      }
      references.set(id, {
        name: symbol.name,
        qualifiedName: [symbol.packageName, symbol.name].filter(Boolean).join("."),
        side, uses: new Set([use]), values,
        onInspect: () => focusSymbolInTab(symbol.id, "class-diagram"),
      });
    };

    const schemaFields = (symbol: SymbolRecord | null) =>
      symbol && symbol.kind !== "Enum" ? buildFieldTree(idx, symbol, 1) : [];
    const requestId = "contract-req-root";
    const responseId = "contract-res-root";
    const parameters = entry.otherParams.map(parameter => ({
      name: `[${parameter.source}] ${parameter.name}`, type: parameter.type, required: false, maxLength: null, children: [],
      enumDeclaredValues: enumValuesForType(parameter.type, entry.symbol, resolveType(idx, parameter.type, entry.symbol)),
    }));
    addSchema(requestId, {
      role: "request", typeName: entry.bodyParam?.type ?? "Sem corpo declarado",
      symbol: entry.bodySymbol,
      details: entry.bodyParam ? "Tipo do corpo recebido" : undefined,
      fields: [...parameters, ...schemaFields(entry.bodySymbol)],
      emptyMessage: entry.bodyParam && enumValuesForType(entry.bodyParam.type, entry.symbol, entry.bodySymbol)
        ? "Corpo definido pelo enum vinculado."
        : entry.bodyParam ? "Nenhum campo mapeado para o corpo." : "Nenhum parâmetro de entrada mapeado.",
      onOpenPayloadStudio: entry.bodySymbol && entry.bodySymbol.kind !== "Enum" ? onSwitchToMass : undefined,
    });
    addSchema(responseId, {
      role: "response", typeName: entry.responseType, symbol: entry.responseSymbol,
      fields: schemaFields(entry.responseSymbol),
      emptyMessage: enumValuesForType(entry.responseType, entry.symbol, entry.responseSymbol) ? "Retorno definido pelo enum vinculado."
        : entry.responseType === "void" ? "O método não declara um valor de retorno." : "Nenhum campo mapeado para o retorno.",
    });
    gEdges.push(makeEdge("e::req->ep", requestId, epNodeId, amber, "recebe a requisição"));
    gEdges.push(makeEdge("e::ep->res", epNodeId, responseId, jade, "retorno declarado"));

    for (const parameter of entry.otherParams) {
      registerEnum(requestId, "entrada", entry.symbol, parameter.type, `[${parameter.source}] ${parameter.name}`);
    }
    if (entry.bodyParam) registerEnum(requestId, "entrada", entry.symbol, entry.bodyParam.type, "corpo da requisição");
    registerEnum(responseId, "saída", entry.symbol, entry.responseType, "tipo de retorno");

    const MAX_NESTING = 6;
    const linkNestedFields = (parentId: string, parent: SymbolRecord | null, side: "entrada" | "saída", path: Set<string> = new Set()) => {
      if (!parent || parent.kind === "Enum" || path.size >= MAX_NESTING) return;
      const lineage = new Set(path).add(parent.id);
      const nested = new Map<string, { symbol: SymbolRecord; names: string[] }>();
      for (const field of parent.fields) {
        const enumSymbol = enumSymbolForField(idx, parent, field);
        if (enumSymbol) registerEnumSymbol(parentId, side, enumSymbol, enumValues(enumSymbol, enumLookupField(idx, parent, field.name)), field.name);
        const child = resolveType(idx, field.fieldType, parent);
        if (!child || child.kind === "Enum" || lineage.has(child.id)) continue;
        const existing = nested.get(child.id);
        if (existing) existing.names.push(field.name);
        else nested.set(child.id, { symbol: child, names: [field.name] });
      }
      for (const { symbol, names } of nested.values()) {
        const id = `${parentId}::${symbol.id}`;
        addSchema(id, {
          role: "nested", symbol, typeName: symbol.name, fields: schemaFields(symbol),
          details: `Campos da ${side} · ${names.join(" · ")}`, emptyMessage: "Estrutura sem campos declarados.",
        });
        const [source, target] = side === "entrada" ? [id, parentId] : [parentId, id];
        gEdges.push(makeEdge(`e::${id}`, source, target, violet, "tipo declarado do campo", true));
        linkNestedFields(id, symbol, side, lineage);
      }
    };
    linkNestedFields(requestId, entry.bodySymbol, "entrada");
    linkNestedFields(responseId, entry.responseSymbol, "saída");

    return { gNodes, gEdges, enumReferences, enumColor: violet };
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

  const measured = useMeasuredSizes(rawGraph.gNodes.map((n) => n.id));
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const sizedNodes = withMeasuredSizes(rawGraph.gNodes, measured);
      const graph = buildElkGraphWithSeparatedPorts(
        "contract-dataflow",
        sizedNodes.map((n) => ({ id: n.id, width: n.w, height: n.h })),
        rawGraph.gEdges,
        "RIGHT",
        LABEL_CLEARANCE,
        72
      );
      const laidOut = await elk.layout(graph);
      if (cancelled) return;

      const { posMap, edges: routedEdges } = applyElkLayoutToGraph(
        laidOut,
        sizedNodes,
        rawGraph.gEdges
      );
      const schemaNodes = sizedNodes.map(node => ({
        ...node,
        position: posMap.get(node.id) ?? { x: 0, y: 0 },
        data: rawGraph.enumReferences.has(node.id)
          ? { ...node.data, enumPorts: [...rawGraph.enumReferences.get(node.id)!.keys()] }
          : node.data,
      }));
      const enumNodes: Node<ContractEnumData, "contractEnum">[] = [];
      const enumEdges: Edge[] = [];
      const enumTop = Math.max(...schemaNodes.map(node => node.position.y + node.h)) + 52;
      let nextLeft = 0;
      // Place type references below the contract, outside the request/response arrows.
      for (const source of [...schemaNodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)) {
        const references = rawGraph.enumReferences.get(source.id);
        if (!references) continue;
        const groupWidth = references.size * (ENUM_CARD_WIDTH + ENUM_CARD_GAP) - ENUM_CARD_GAP;
        let x = Math.max(nextLeft, source.position.x + (source.w - groupWidth) / 2);
        for (const [id, data] of references) {
          enumNodes.push({ id, type: "contractEnum", position: { x, y: enumTop }, data });
          enumEdges.push({
            id: `e::${id}`, source: source.id, sourceHandle: id, target: id, type: "smoothstep",
            style: { stroke: rawGraph.enumColor, strokeWidth: 1.5, strokeDasharray: "5 6" },
            ariaLabel: `${data.name}, tipo de ${[...data.uses].join(", ")} na ${data.side}`,
          });
          x += ENUM_CARD_WIDTH + ENUM_CARD_GAP;
        }
        nextLeft = x;
      }
      setNodes([...schemaNodes, ...enumNodes]);
      setEdges([...routedEdges, ...enumEdges]);
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [rawGraph, measured]);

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
      edgeTypes={ROUTED_EDGE_TYPES}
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

const CONTRACT_MODES = [
  { id: "spec", label: "Especificação", icon: ListTree },
  { id: "test", label: "Dados de teste", icon: FileJson2 },
  { id: "map", label: "Mapa do contrato", icon: Network },
] as const;

function ActiveContract({ entry, idx, projectsById }: { entry: EntryPoint; idx: SymbolIndex; projectsById: Map<number, ProjectRecord> }) {
  const [mode, setMode] = useState<(typeof CONTRACT_MODES)[number]["id"]>("spec");
  const [testsOpened, setTestsOpened] = useState(false);
  const [testSide, setTestSide] = useState<ContractSide>(() => contractTestModel(entry, "request") ? "request" : "response");
  const testTargets = (["request", "response"] as const).flatMap(side => {
    const symbol = contractTestModel(entry, side);
    if (!symbol) return [];
    const label = side === "request" ? "Modelo da requisição" : "Modelo da resposta";
    const declaredType = side === "request" ? entry.bodyParam?.type : entry.responseType;
    return [{ side, symbol, label, declaredType }];
  });
  const openTests = (side: ContractSide) => {
    setTestSide(side);
    setTestsOpened(true);
    setMode("test");
  };

  return <>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
      <div role="group" aria-label="Visões do contrato" className="flex flex-wrap gap-1 rounded-lg border border-line bg-field p-0.5">
        {CONTRACT_MODES.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={mode === id}
          onClick={() => id === "test" ? openTests(testSide) : setMode(id)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold text-ink-2 aria-pressed:bg-select aria-pressed:text-ink">
          <Icon size={13} />{label}
        </button>)}
      </div>
      {mode !== "spec" && <span className="min-w-0 font-mono text-[11px] text-ink-2">{entry.title}</span>}
    </div>
    {mode === "spec" && <ContractSpecification entry={entry} idx={idx} onTest={openTests} />}
    {mode === "map" && <div className="min-h-0 flex-1">
      <ReactFlowProvider>
        <ContractCanvasInner entry={entry} idx={idx} projectsById={projectsById} onSwitchToMass={() => openTests("request")} />
      </ReactFlowProvider>
    </div>}
    {testsOpened && <div className={mode === "test" ? "min-h-0 flex-1 overflow-y-auto" : "hidden"}>
      <div className="mx-auto w-full max-w-[1180px] p-4 sm:p-5">
        {testTargets.length ? <>
          <div role="group" aria-label="Dados que serão verificados" className="mb-3 flex flex-wrap gap-2">
            {testTargets.map(target => <button key={target.side} type="button" aria-pressed={testSide === target.side}
              className="btn aria-pressed:!bg-select" onClick={() => setTestSide(target.side)}>{target.label}</button>)}
          </div>
          {testTargets.map(target => <section key={target.side} className={target.side === testSide ? "rounded-xl border border-line bg-island-solid" : "hidden"}>
            <div className="border-b border-line px-3 py-2.5">
              <h2 className="m-0 text-[13px] font-semibold text-ink">{target.label} · {target.symbol.name}</h2>
              <p className="m-0 mt-1 text-[11px] text-ink-2">Tipo declarado na operação <code>{target.declaredType}</code>. A verificação usa os campos de <code>{target.symbol.name}</code>.</p>
            </div>
            <PayloadStudioPanel symbol={target.symbol} defaultFormat={entry.protocol === "SOAP" ? "xml" : "json"} />
          </section>)}
        </> : <div className="rounded-xl border border-line bg-island-solid p-4">
          <h2 className="m-0 text-[14px] font-semibold text-ink">Nenhum modelo estruturado disponível para teste</h2>
          <p className="mb-0 mt-1 text-[12px] text-ink-2">A geração e a verificação de JSON e XML usam os campos mapeados do corpo ou do modelo de retorno.</p>
        </div>}
      </div>
    </div>}
  </>;
}

export function EntrypointsCatalogView() {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);
  const selectedSymbolId = useWorkspaceStore((s) => s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.selectedMethodName);
  const lastEntry = useWorkspaceStore((s) => s.lastEntry);
  const openSearch = useWorkspaceStore((s) => s.setCommandPaletteOpen);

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

  const filtered = useMemo(() => entries.filter(ep => filterProjectId === null || ep.symbol.projectId === filterProjectId), [entries, filterProjectId]);
  const rememberedEntry = lastEntry && snapshot && lastEntry.environmentId === snapshot.environment.id ? filtered.find(entry => entry.symbol.id === lastEntry.symbolId && findMethodByReference(entry.symbol, lastEntry.methodName)?.id === entry.method.id) : null;
  const selectedEntry = filtered.find(entry => entry.symbol.id === selectedSymbolId && (selectedMethodName ? findMethodByReference(entry.symbol, selectedMethodName)?.id === entry.method.id : !rememberedEntry));
  const activeEntry = selectedEntry ?? rememberedEntry ?? null;
  useEffect(() => {
    if (!selectedEntry || !snapshot || (lastEntry?.environmentId === snapshot.environment.id && lastEntry.symbolId === selectedEntry.symbol.id && lastEntry.methodName === selectedEntry.method.id)) return;
    useWorkspaceStore.setState({ lastEntry: { environmentId: snapshot.environment.id, symbolId: selectedEntry.symbol.id, methodName: selectedEntry.method.id } });
  }, [selectedEntry, snapshot, lastEntry]);

  if (!snapshot || !idx) return null;

  return <div className="flex h-full min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere]">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-island-2/70 px-4 py-3">
      <h2 className="m-0 text-[14px] font-semibold text-ink">Contratos <span className="ml-1 font-mono text-[11px] font-medium text-ink-3">{filtered.length}</span></h2>
      <button type="button" className="btn" onClick={() => openSearch(true, true)}><Search size={13} /> Buscar operação</button>
    </div>
    {activeEntry ? <ActiveContract key={`${snapshot.environment.id}:${activeEntry.key}`} entry={activeEntry} idx={idx} projectsById={projectsById} />
      : <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6 text-center">
        <Waypoints size={28} className="mb-3 shrink-0 text-ink-3" />
        <h3 className="m-0 text-[14px] font-semibold text-ink">{filtered.length ? "Selecione uma operação" : "Nenhum contrato encontrado"}</h3>
        <p className="m-0 mt-2 max-w-[360px] text-[12px] text-ink-2">{filtered.length
          ? "Escolha uma rota HTTP ou operação SOAP para consultar seus parâmetros, retorno e dados de teste."
          : "Adicione um projeto com rotas HTTP ou operações SOAP, ou ajuste o filtro de projeto."}</p>
        {filtered.length > 0 && <button type="button" className="btn mt-4" onClick={() => openSearch(true, true)}>Buscar operação</button>}
      </div>}
  </div>;
}
