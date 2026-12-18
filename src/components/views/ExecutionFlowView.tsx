import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import {
  applyElkLayoutToGraph,
  buildElkGraphWithSeparatedPorts,
  LABEL_CLEARANCE,
} from "../../lib/edgeRouting";
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  getViewportForBounds,
  useStore,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Cpu,
  Database,
  FileJson2,
  GitFork,
  Maximize2,
  RotateCcw,
  Search,
  Split,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  buildFlowTree,
  buildFieldTree,
  enumEntries,
  type EnumEntry,
  fieldsWithNestedEnums,
  enumValuesForType,
  indexSymbols,
  layerOf,
  listEntryPoints,
  parseParam,
  resolveType,
  simpleType,
  type EntryPoint,
  type FieldNode,
  type FlowTreeNode,
} from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { useMeasuredSizes, withMeasuredSizes } from "../../lib/useMeasuredSizes";
import { placeFlowEnum } from "../../lib/flowEnumPlacement";
import type { ProjectRecord, SymbolRecord } from "../../types/grapho";

const elk = new ELK();

type FlowDirection = "RIGHT" | "DOWN";

function verbAccent(verb?: string | null): string {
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

function layerAccent(stereotype: string): string {
  const l = layerOf(stereotype as never);
  switch (l) {
    case "entry":
      return "jade";
    case "service":
      return "violet";
    case "integration":
      return "orange";
    case "data":
      return "teal";
    default:
      return "sky";
  }
}

/* ============================================================================
   1. CUSTOM SPATIAL NODES FOR THE EXECUTION FLOWCHART CANVAS
   ============================================================================ */

type FlowDataField = Pick<FieldNode, "name" | "type" | "required" | "enumDeclaredValues">;

function previewFields(fields: FlowDataField[]) {
  return [...fields].sort((a, b) => Number(!!b.enumDeclaredValues) - Number(!!a.enumDeclaredValues)).slice(0, 6);
}

function dataFieldsHeight(fields: FlowDataField[]) {
  return previewFields(fields).length * 22
    + (fields.length > previewFields(fields).length ? 18 : 0);
}

function FlowDataFields({ fields }: { fields: FlowDataField[] }) {
  return <div className="space-y-1">
    {previewFields(fields).map((field, index) => <div key={`${field.name}:${index}`} className="min-w-0 font-mono text-[10.5px]">
      <div className="flex justify-between gap-2">
        <span className="min-w-0 truncate text-ink" title={field.name}>{field.name}{field.required && <span className="text-[var(--c-orange)]"> *</span>}</span>
        <span className="min-w-0 max-w-[50%] truncate text-ink-3" title={field.type}>{field.enumDeclaredValues && "Enum · "}{simpleType(field.type)}</span>
      </div>
    </div>)}
    {fields.length > previewFields(fields).length && <div className="text-[10px] text-ink-3">+{fields.length - previewFields(fields).length} campos</div>}
  </div>;
}

interface FlowEntryData extends Record<string, unknown> {
  enumCount?: number;
  protocol: "REST" | "SOAP" | "DIRECT";
  httpMethod: string | null;
  title: string;
  dtoName: string | null;
  dtoFields: FlowDataField[];
  dtoEnum?: string[];
  otherParams: FlowDataField[];
  direction: FlowDirection;
  active: boolean;
  hasDtoSymbol: boolean;
  onValidatePayload: () => void;
}

const OpenFlowEnums = createContext<{ open: ReadonlySet<string>; toggle: (id: string) => void } | null>(null);

function EnumToggle({ ownerId, direction, behind, count }: {
  ownerId: string; direction: FlowDirection; behind: boolean; count?: number;
}) {
  const enums = useContext(OpenFlowEnums);
  if (!count || !enums) return null;
  const open = enums.open.has(ownerId);
  const horizontal = direction === "RIGHT";
  const Arrow = horizontal ? (behind ? ChevronLeft : ChevronRight) : (behind ? ChevronUp : ChevronDown);
  const place = horizontal ? (behind ? "-left-4 top-1/2 -translate-y-1/2" : "-right-4 top-1/2 -translate-y-1/2")
    : (behind ? "-top-4 left-1/2 -translate-x-1/2" : "-bottom-4 left-1/2 -translate-x-1/2");
  return (
    <button type="button" className={`nodrag nopan absolute z-10 flex h-7 min-w-7 cursor-pointer items-center justify-center gap-0.5 rounded-full border px-1.5 text-[10px] font-bold ${place}`}
      style={{ background: "var(--island-solid)", borderColor: "var(--c-violet)", color: "var(--c-violet)", boxShadow: "var(--shadow-island)" }}
      aria-label={`${open ? "Recolher" : "Expandir"} ${count} ${count === 1 ? "enum" : "enums"}`} aria-expanded={open}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); enums.toggle(ownerId); }}>
      <Arrow size={13} className={open ? "rotate-180" : undefined} />{count}
    </button>
  );
}

const FlowEntryNode = memo(function FlowEntryNode({
  id, data,
}: NodeProps<Node<FlowEntryData, "flowEntry">>) {
  const accent =
    data.protocol === "REST"
      ? verbAccent(data.httpMethod)
      : data.protocol === "SOAP"
      ? "sky"
      : "amber";
  const c = `var(--c-${accent})`;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[310px] rounded-[20px] transition-shadow [overflow-wrap:anywhere]"
      style={{
        background: "var(--island-solid)",
        border: `2px solid ${data.active ? c : `color-mix(in srgb, ${c} 52%, var(--line-strong))`}`,
        boxShadow: data.active
          ? `0 0 0 4px color-mix(in srgb, ${c} 24%, transparent), var(--shadow-pop)`
          : "var(--shadow-island)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 rounded-t-[18px] px-3.5 py-2.5"
        style={{
          background: `linear-gradient(135deg, color-mix(in srgb, ${c} 20%, transparent), color-mix(in srgb, ${c} 7%, transparent))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2">
          {data.protocol === "REST" ? (
            <span
              className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-bold"
              style={{
                background: c,
                color: "#08121e",
              }}
            >
              {data.httpMethod ?? "HTTP"}
            </span>
          ) : data.protocol === "SOAP" ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-island-2 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-ink">
              <TechIconOnly tech="soap" size={13} />
              SOAP
            </span>
          ) : (
            <span className="chip">Invocação</span>
          )}
          <span className="font-mono text-[10.5px] font-semibold tracking-wide uppercase text-ink-2">
            {data.protocol === "DIRECT" ? "Entrada · argumentos" : "Entrada · requisição"}
          </span>
        </div>
      </div>

      <div className="space-y-2.5 p-3.5">
        <div className="break-words font-mono text-[13px] font-semibold leading-snug text-ink">
          {data.title}
        </div>

        {data.dtoName ? (
          <div className="space-y-2 rounded-xl border border-line bg-field p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-3">
                Corpo recebido
              </span>
              <span
                className="font-mono text-[11px] font-semibold"
                style={{ color: "var(--c-amber)" }}
              >
                {data.dtoName}
              </span>
            </div>
                        {data.dtoFields.length > 0 && <FlowDataFields fields={data.dtoFields} />}
            {data.hasDtoSymbol && (
              <button
                type="button"
                className="btn nodrag nopan w-full !h-6 !text-[10.5px]"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onValidatePayload();
                }}
              >
                <FileJson2 size={12} style={{ color: "var(--c-amber)" }} />
                Abrir dados de teste do contrato
              </button>
            )}
          </div>
        ) : null}
        {data.otherParams.length > 0 && <div className="space-y-1 rounded-xl border border-line bg-field p-2.5">
          <div className="text-[10.5px] font-semibold uppercase text-ink-3">Parâmetros recebidos</div>
          <FlowDataFields fields={data.otherParams} />
        </div>}
        {!data.dtoName && !data.otherParams.length && <div className="text-[11px] text-ink-3">Nenhum dado de entrada mapeado</div>}
      </div>

      <Handle
        type="source"
        position={outPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />
      <EnumToggle ownerId={id} direction={data.direction} behind count={data.enumCount} />
    </div>
  );
});

interface FlowOperationData extends Record<string, unknown> {
  stepNumber: number;
  symbolId: string;
  className: string;
  symbolKind: string;
  stereotype: string;
  packageName: string;
  projectName: string;
  language: string;
  languageVersion: string | null;
  methodName: string | null;
  signature: string;
  returnType: string | null;
  argHint?: string;
  confirmed: boolean;
  childCount: number;
  collapsed: boolean;
  direction: FlowDirection;
  active: boolean;
  onToggleCollapse: () => void;
  onOpenCode: () => void;
}

const FlowOperationNode = memo(function FlowOperationNode({
  data,
}: NodeProps<Node<FlowOperationData, "flowOperation">>) {
  const accent = layerAccent(data.stereotype);
  const c = `var(--c-${accent})`;
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[348px] rounded-2xl transition-shadow"
      style={{
        background: "var(--island-solid)",
        border: data.confirmed
          ? `1.5px solid ${data.active ? c : `color-mix(in srgb, ${c} 44%, var(--line-strong))`}`
          : `1.5px dashed ${data.active ? "var(--c-amber)" : "color-mix(in srgb, var(--c-amber) 55%, var(--line-strong))"}`,
        boxShadow: data.active
          ? `0 0 0 4px color-mix(in srgb, ${c} 24%, transparent), var(--shadow-pop)`
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />

      {/* Header */}
      <div
        className="flex items-start justify-between gap-2 rounded-t-2xl px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} 13%, transparent)`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex min-w-0 items-start gap-2">
          <span
            className="mt-0.5 inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded-md px-1.5 font-mono text-[10.5px] font-bold"
            style={{
              background: `color-mix(in srgb, ${c} 24%, var(--island-solid))`,
              color: c,
              border: `1px solid color-mix(in srgb, ${c} 45%, transparent)`,
            }}
          >
            #{data.stepNumber}
          </span>
          <SymbolIcon kind={data.symbolKind} size={18} />
          <div className="min-w-0">
            <div className="break-words text-[13px] font-semibold leading-snug text-ink">
              {data.className}
            </div>
            {data.packageName && (
              <div className="break-all font-mono text-[10px] text-ink-3">
                {data.packageName}
              </div>
            )}
          </div>
        </div>

        <span
          className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
          style={
            data.confirmed
              ? {
                  color: "var(--c-jade)",
                  background: "color-mix(in srgb, var(--c-jade) 15%, transparent)",
                }
              : {
                  color: "var(--c-amber)",
                  background: "color-mix(in srgb, var(--c-amber) 16%, transparent)",
                }
          }
          title={
            data.confirmed
              ? "Destino declarado resolvido estaticamente; execução não observada"
              : "Caminho possível: despacho por interface não confirmado em execução"
          }
        >
          {data.confirmed ? "Estático" : "Possível"}
        </span>
      </div>

      {/* Body */}
      <div className="space-y-2.5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <LanguageIcon
              language={data.language}
              version={data.languageVersion}
              size={19}
            />
            <span className="truncate font-mono text-[11px] text-ink-2">
              {data.projectName}
            </span>
          </div>
          {data.returnType && (
            <span className="chip !text-[10px]">
              retorna {simpleType(data.returnType)}
            </span>
          )}
        </div>

        <div className="rounded-xl border border-line bg-field px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
          <span className="break-words">{data.signature}</span>
        </div>

        {data.argHint && (
          <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
            <span className="text-ink-3">Literal:</span>
            <span
              className="break-all rounded px-1.5 py-0.5"
              style={{
                color: "var(--c-amber)",
                background: "color-mix(in srgb, var(--c-amber) 14%, transparent)",
              }}
            >
              &quot;{data.argHint}&quot;
            </span>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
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

          {data.childCount > 0 && (
            <button
              type="button"
              className="btn nodrag nopan !h-6 !px-2 !text-[11px]"
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleCollapse();
              }}
              style={{
                borderColor: `color-mix(in srgb, ${c} 45%, var(--line-strong))`,
              }}
            >
              {data.collapsed ? (
                <>
                  <ChevronRight size={12} style={{ color: c }} />
                  Expandir {data.childCount}{" "}
                  {data.childCount === 1 ? "chamada" : "chamadas"}
                </>
              ) : (
                <>
                  <ChevronDown size={12} style={{ color: c }} />
                  Recolher ({data.childCount})
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <Handle
        type="source"
        position={outPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

interface FlowExternalData extends Record<string, unknown> {
  stepNumber: number;
  className: string;
  projectName: string;
  methodSignature: string;
  programLiteral?: string;
  tech: "cics" | "soap";
  direction: FlowDirection;
  active: boolean;
  confirmed: boolean;
  onOpenCode: () => void;
}

const FlowExternalNode = memo(function FlowExternalNode({
  data,
}: NodeProps<Node<FlowExternalData, "flowExternal">>) {
  const c = data.tech === "cics" ? "var(--c-orange)" : "var(--c-sky)";
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[332px] rounded-2xl transition-shadow"
      style={{
        background: "var(--island-solid)",
        border: `2px solid ${data.active ? c : `color-mix(in srgb, ${c} 55%, var(--line-strong))`}`,
        boxShadow: data.active
          ? `0 0 0 4px color-mix(in srgb, ${c} 24%, transparent), var(--shadow-pop)`
          : "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />

      <div
        className="flex items-center justify-between gap-2 rounded-t-[14px] px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} 18%, transparent)`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-5 min-w-[24px] items-center justify-center rounded-md px-1.5 font-mono text-[10.5px] font-bold"
            style={{ background: "var(--island-solid)", color: c }}
          >
            #{data.stepNumber}
          </span>
          <TechIconOnly tech={data.tech} size={17} />
          <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider" style={{ color: c }}>
            {data.tech === "cics" ? "Fronteira Mainframe / CICS" : "Integracao SOAP Externa"}
          </span>
        </div>
        <Cpu size={15} style={{ color: c }} />
      </div>

      <div className="space-y-2 p-3.5">
        <div className="break-words text-[13px] font-semibold text-ink">
          {data.className}
        </div>
        {!data.confirmed && <div className="text-[11px] font-semibold" style={{color: "var(--c-amber)"}}>Caminho possível · despacho não confirmado</div>}
        <div className="rounded-xl border border-line bg-field px-3 py-2 font-mono text-[11.5px] text-ink">
          <span className="break-words">{data.methodSignature}</span>
        </div>
        {data.programLiteral && (
          <div
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
            style={{
              background: `color-mix(in srgb, ${c} 14%, transparent)`,
              color: c,
            }}
          >
            <span>Programa / Operacao</span>
            <span className="font-bold">&quot;{data.programLiteral}&quot;</span>
          </div>
        )}
        <div className="flex items-center justify-between pt-1">
          <span className="font-mono text-[10.5px] text-ink-3">{data.projectName}</span>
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
        </div>
      </div>

      <Handle
        type="source"
        position={outPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

interface FlowConditionData extends Record<string, unknown> {
  condition: string;
  exceptionType: string;
  ownerMethod: string;
  direction: FlowDirection;
}

const FlowConditionNode = memo(function FlowConditionNode({
  data,
}: NodeProps<Node<FlowConditionData, "flowCondition">>) {
  const c = "var(--c-amber)";
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[286px] rounded-2xl p-3"
      style={{
        background:
          "linear-gradient(145deg, color-mix(in srgb, var(--c-amber) 14%, var(--island-solid)), var(--island-solid))",
        border: "1.5px solid color-mix(in srgb, var(--c-amber) 50%, var(--line-strong))",
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
      <div className="flex items-center gap-2">
        <span
          className="inline-flex h-6 w-6 shrink-0 rotate-45 items-center justify-center rounded-[5px]"
          style={{
            background: "color-mix(in srgb, var(--c-amber) 24%, transparent)",
            border: "1px solid color-mix(in srgb, var(--c-amber) 60%, transparent)",
            color: c,
          }}
        >
          <Split size={12} className="-rotate-45" />
        </span>
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider" style={{ color: c }}>
            Regra / Desvio Condicional
          </div>
          <div className="truncate font-mono text-[10px] text-ink-3">{data.ownerMethod}()</div>
        </div>
      </div>

      <div className="mt-2 rounded-lg border border-line bg-field px-2.5 py-1.5 font-mono text-[11px] text-ink">
        <span style={{ color: c }}>se </span>
        <span className="break-words">({data.condition})</span>
      </div>

      <Handle
        type="source"
        position={outPos}
        style={{ width: 8, height: 8, background: "var(--c-rose)", border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

interface FlowDbData extends Record<string, unknown> {
  tableName: string;
  ownerClass: string;
  dbTech?: string;
  direction: FlowDirection;
}

const FlowDbNode = memo(function FlowDbNode({
  data,
}: NodeProps<Node<FlowDbData, "flowDb">>) {
  const c = "var(--c-teal)";
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;

  return (
    <div
      className="w-[248px] rounded-2xl px-3.5 py-3"
      style={{
        background:
          "linear-gradient(180deg, color-mix(in srgb, var(--c-teal) 14%, var(--island-solid)), var(--island-solid))",
        border: "1.5px solid color-mix(in srgb, var(--c-teal) 52%, var(--line-strong))",
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
      <div className="flex items-center gap-2.5">
        {data.dbTech ? (
          <TechIconOnly tech={data.dbTech} size={20} />
        ) : (
          <Database size={18} style={{ color: c }} />
        )}
        <div className="min-w-0">
          <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider" style={{ color: c }}>
            Tabela SQL Detectada
          </div>
          <div className="break-all font-mono text-[12.5px] font-bold text-ink">
            {data.tableName}
          </div>
        </div>
      </div>
      <div className="mt-1.5 font-mono text-[10px] text-ink-3">
        Referenciada em {data.ownerClass} · execução não verificada
      </div>
    </div>
  );
});

interface FlowOutcomeData extends Record<string, unknown> {
  enumCount?: number;
  variant: "return" | "exception";
  title: string;
  subtitle: string;
  fields: FlowDataField[];
  enumDeclaredValues?: string[];
  direction: FlowDirection;
}

const FlowOutcomeNode = memo(function FlowOutcomeNode({
  id, data,
}: NodeProps<Node<FlowOutcomeData, "flowOutcome">>) {
  const isReturn = data.variant === "return";
  const c = isReturn ? "var(--c-jade)" : "var(--c-rose)";
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;

  return (
    <div
      className="w-[286px] rounded-[20px] p-3.5 [overflow-wrap:anywhere]"
      style={{
        background: `linear-gradient(145deg, color-mix(in srgb, ${c} 13%, var(--island-solid)), var(--island-solid))`,
        border: `${isReturn ? "2px solid" : "1.5px dashed"} color-mix(in srgb, ${c} 55%, var(--line-strong))`,
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
      <div className="flex items-center gap-2">
        {isReturn ? (
          <CheckCircle2 size={17} style={{ color: c }} className="shrink-0" />
        ) : (
          <AlertTriangle size={17} style={{ color: c }} className="shrink-0" />
        )}
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider" style={{ color: c }}>
            {isReturn ? "Saída · retorno declarado" : "Exceção identificada"}
          </div>
          <div className="break-words font-mono text-[12.5px] font-semibold text-ink">
            {data.title}
          </div>
        </div>
      </div>
      <div className="mt-1 text-[11px] text-ink-2">{data.subtitle}</div>

      {isReturn && (data.enumDeclaredValues || data.fields.length > 0) && (
        <div className="mt-2.5 space-y-1 rounded-xl border border-line bg-field p-2">
                    <FlowDataFields fields={data.fields} />
        </div>
      )}
      <EnumToggle ownerId={id} direction={data.direction} behind={false} count={data.enumCount} />
    </div>
  );
});

interface FlowEnumData {
  name: string;
  qualifiedName: string;
  side: "entrada" | "saída";
  uses: string[];
  values: EnumEntry[];
  onInspect: () => void;
}

const FLOW_ENUM_WIDTH = 270;

function FlowEnumCard({ data }: { data: FlowEnumData }) {
  return (
    <div className="shrink-0 rounded-2xl border border-dashed bg-island-solid p-3 [overflow-wrap:anywhere]"
      style={{ width: FLOW_ENUM_WIDTH, borderColor: "var(--c-violet)", boxShadow: "var(--shadow-island)" }}>
      <div className="text-[10px] font-semibold uppercase text-[var(--c-violet)]">Enum · tipo da {data.side}</div>
      <div className="mt-1 flex items-center gap-2">
        <SymbolIcon kind="Enum" size={16} />
        <button type="button" className="nodrag nopan min-w-0 cursor-pointer text-left font-mono text-[12px] font-bold text-ink hover:underline"
          title={data.qualifiedName} onClick={data.onInspect}>{data.name}</button>
      </div>
      <div className="mt-1 truncate text-[10.5px] text-ink-3" title={data.uses.join(" · ")}>
        Usado em <span className="font-mono text-ink-2">{data.uses.join(" · ")}</span>
      </div>
      <ul className="nowheel mt-2 max-h-[292px] space-y-0.5 overflow-y-auto overscroll-contain rounded-lg border border-line bg-field p-1.5 text-[10.5px]">
        {data.values.length ? data.values.map(value => (
          <li key={value.name} className="flex min-h-6 items-baseline gap-2 px-1" title={value.description ?? undefined}>
            <span className="min-w-8 shrink-0 rounded px-1.5 text-center font-mono text-[12px] font-bold text-ink"
              style={{ background: "color-mix(in srgb, var(--c-violet) 22%, transparent)" }}>{value.code ?? "—"}</span>
            <span className="min-w-0 font-mono text-ink-2">{value.name}{value.description && <span className="text-ink-3"> · {value.description}</span>}
              {value.attributes.length > 0 && <span className="block text-[9.5px] text-ink-3">{value.attributes.map(a => `${a.name}: ${a.value}`).join(" · ")}</span>}</span>
          </li>
        )) : <li className="text-ink-3">Nenhum valor identificado</li>}
      </ul>
    </div>
  );
}

const FLOW_NODE_TYPES = {
  flowEntry: FlowEntryNode,
  flowOperation: FlowOperationNode,
  flowExternal: FlowExternalNode,
  flowCondition: FlowConditionNode,
  flowDb: FlowDbNode,
  flowOutcome: FlowOutcomeNode,
};

const flowViewports = new Map<string, Viewport>();
type FlowLayoutNode = Node & { w: number; h: number };
type FlowLayout = { direction: FlowDirection; nodes: FlowLayoutNode[]; edges: Edge[] };
type WalkableStep = { nodeId: string; symbolId: string; methodName: string | null; label: string };
const FLOW_MIN_ZOOM = 0.2;
const FLOW_ENUM_GAP = 64;

function FlowEnumExpansion({ owner, cards, direction, neighbors }: { owner: FlowLayoutNode; cards: FlowEnumData[]; direction: FlowDirection; neighbors: FlowLayoutNode[] }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const before = cards[0].side === "entrada";
  const horizontal = direction === "RIGHT";
  useLayoutEffect(() => {
    if (!contentRef.current) return;
    const content = contentRef.current;
    const measure = () => {
      const next = { width: content.offsetWidth, height: content.offsetHeight };
      setSize(previous => previous?.width === next.width && previous?.height === next.height ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [horizontal]);

  const placement = size && placeFlowEnum(
    { ...owner.position, width: owner.w, height: owner.h },
    neighbors.filter(node => node.id !== owner.id).map(node => ({ ...node.position, width: node.w, height: node.h })),
    horizontal ? before ? "left" : "right" : before ? "top" : "bottom",
    size.width,
    size.height,
    FLOW_ENUM_GAP
  );
  return (
    <>
      {placement && <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1}>
        <line x1={placement.from.x} y1={placement.from.y} x2={placement.to.x} y2={placement.to.y} stroke="var(--c-violet)" strokeWidth={1.85} strokeDasharray="6 4" />
      </svg>}
      <div ref={contentRef} role="group" aria-label={before ? "Enums da entrada" : "Enums do retorno"}
        className={`nodrag nopan nowheel pointer-events-auto absolute flex w-max gap-5 ${horizontal ? "flex-col" : "flex-row"}`}
        style={placement ? { left: placement.left, top: placement.top } : { visibility: "hidden" }}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}>
        {cards.map(card => <FlowEnumCard key={card.qualifiedName} data={card} />)}
      </div>
    </>
  );
}

function FlowchartCanvasInner({
  viewKey,
  rootTree,
  activeEntry,
  projectsById,
  dbTechHint,
  direction,
  collapsedIds,
  onToggleCollapse,
  activeStepId,
  cameraStepId,
  onChangeActiveStep,
  onWalkStepsReady,
}: {
  viewKey: string;
  rootTree: FlowTreeNode;
  activeEntry: EntryPoint | null;
  projectsById: Map<number, ProjectRecord>;
  dbTechHint?: string;
  direction: FlowDirection;
  collapsedIds: Set<string>;
  onToggleCollapse: (treeNodeId: string) => void;
  activeStepId: string | null;
  cameraStepId: string | null;
  onChangeActiveStep: (id: string | null) => void;
  onWalkStepsReady: (steps: WalkableStep[]) => void;
}) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const theme = useWorkspaceStore((s) => s.theme);
  const openCodeFor = useWorkspaceStore((s) => s.openSource);
  const openContractTests = useWorkspaceStore((s) => s.openContractTests);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const { getInternalNode, getViewport, setViewport, setCenter } = useReactFlow();
  const viewportReady = useStore(state => !!state.panZoom);
  const width = useStore(state => state.width);
  const height = useStore(state => state.height);
  const lastCamera = useRef<{
    direction: FlowDirection;
    width: number;
    height: number;
    focusId: string | null;
    focusPosition?: { x: number; y: number };
  } | null>(null);
  const [layout, setLayout] = useState<FlowLayout | null>(null);
  const [layoutError, setLayoutError] = useState(false);
  const [layoutAttempt, setLayoutAttempt] = useState(0);
  const [openEnums, setOpenEnums] = useState<Set<string>>(() => new Set());
  const toggleEnumOwner = useCallback((id: string) => {
    setOpenEnums(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const enumControls = useMemo(() => ({ open: openEnums, toggle: toggleEnumOwner }), [openEnums, toggleEnumOwner]);

  const idx = useMemo(() => (snapshot ? indexSymbols(snapshot) : null), [snapshot]);

  // Build unpositioned nodes + edges + dimensions from FlowTreeNode
  const rawGraph = useMemo(() => {
    const nodes: (Node & { w: number; h: number })[] = [];
    const edges: Edge[] = [];
    const enumsByOwner = new Map<string, FlowEnumData[]>();
    const walkSteps: WalkableStep[] = [];

    const sky = readThemeColor("sky", "#5aa7ff");
    const jade = readThemeColor("jade", "#43c59a");
    const amber = readThemeColor("amber", "#eab04a");
    const orange = readThemeColor("orange", "#f2905a");
    const teal = readThemeColor("teal", "#42c3cf");
    const rose = readThemeColor("rose", "#f0768a");
    const islandSolid = readCssVar("island-solid", "#1e2128");
    const ink = readCssVar("ink", "#e9ebf0");
    const lineStrong = readCssVar("line-strong", "rgba(255,255,255,0.16)");

    const makeEdge = (
      id: string,
      source: string,
      target: string,
      color: string,
      label?: string,
      dashed = false
    ): Edge => ({
      id,
      source,
      target,
      type: "smoothstep",
      label,
      style: {
        stroke: color,
        strokeWidth: 1.85,
        strokeDasharray: dashed ? "6 4" : undefined,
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
        color,
        width: 16,
        height: 16,
      },
    });

    // 1. Entry Port Node
    const rootMethod = rootTree.method;
    const protocol: "REST" | "SOAP" | "DIRECT" =
      activeEntry?.protocol ??
      (rootMethod?.httpMethod || rootMethod?.routePath
        ? "REST"
        : rootMethod?.soapOperation
        ? "SOAP"
        : "DIRECT");

    const entryTitle =
      activeEntry?.title ??
      (rootMethod?.httpMethod
        ? `${rootMethod.httpMethods?.length ? rootMethod.httpMethods.join(" | ") : rootMethod.httpMethod} ${rootMethod.routePath ?? "/"}`
        : rootMethod?.soapOperation
        ? rootMethod.soapOperation
        : `${rootTree.symbol.name}.${rootMethod?.name ?? "inicio"}()`);

    const dtoSymbol = activeEntry?.bodySymbol ?? null;
    const dtoName = activeEntry?.bodyParam?.type ?? null;
    const dtoEnum = dtoName ? enumValuesForType(dtoName, rootTree.symbol, dtoSymbol) : undefined;
    const dtoFields = idx && dtoSymbol && dtoSymbol.kind !== "Enum" ? fieldsWithNestedEnums(buildFieldTree(idx, dtoSymbol, 6)) : [];
    const otherParams = (activeEntry?.otherParams ?? rootMethod?.parameters.map((raw, index) => parseParam(raw, rootMethod.typedParameters?.[index])) ?? [])
      .map(parameter => ({
        name: activeEntry ? `[${parameter.source}] ${parameter.name}` : parameter.name,
        type: parameter.type,
        required: false,
        enumDeclaredValues: idx ? enumValuesForType(parameter.type, rootTree.symbol, resolveType(idx, parameter.type, rootTree.symbol)) : undefined,
      }));

    const addEnumCards = (ownerId: string, side: FlowEnumData["side"], found: { symbol: SymbolRecord; use: string; lookup?: string | null }[]) => {
      const byEnum = new Map<string, { symbol: SymbolRecord; uses: string[]; lookup?: string | null }>();
      for (const { symbol, use, lookup } of found) {
        const entry = byEnum.get(symbol.id) ?? { symbol, uses: [], lookup };
        if (!entry.uses.includes(use)) entry.uses.push(use);
        byEnum.set(symbol.id, entry);
      }
      if (byEnum.size) enumsByOwner.set(ownerId, [...byEnum.values()].map(({ symbol, uses, lookup }) => ({
        name: symbol.name,
        qualifiedName: [symbol.packageName, symbol.name].filter(Boolean).join("."),
        side,
        uses,
        values: enumEntries(symbol, lookup),
        onInspect: () => focusSymbolInTab(symbol.id, "class-diagram"),
      })));
    };

    const entryNodeId = "flow-entry-port";
    const entryH = 128 + (dtoName ? 68 + dataFieldsHeight(dtoFields) : 0)
      + (otherParams.length ? 44 + dataFieldsHeight(otherParams) : 0);
    nodes.push({
      id: entryNodeId,
      type: "flowEntry",
      position: { x: 0, y: 0 },
      w: 310,
      h: entryH,
      data: {
        protocol,
        httpMethod: rootMethod?.httpMethods?.length ? rootMethod.httpMethods.join(" | ") : rootMethod?.httpMethod ?? null,
        title: entryTitle,
        dtoName,
        dtoFields,
        dtoEnum,
        otherParams,
        direction,
        active: false,
        hasDtoSymbol: !!activeEntry && !!dtoSymbol && dtoSymbol.kind !== "Enum",
        onValidatePayload: () => {
          if (activeEntry) openContractTests(activeEntry.symbol.id, activeEntry.method.id);
        },
      },
    });
    addEnumCards(entryNodeId, "entrada", [
      ...(dtoSymbol?.kind === "Enum" && dtoEnum ? [{ symbol: dtoSymbol, use: "corpo da requisição" }] : []),
      ...dtoFields.flatMap(field => field.enumSymbol ? [{ symbol: field.enumSymbol, use: field.name, lookup: field.enumLookup }] : []),
      ...(idx ? (activeEntry?.otherParams ?? []).flatMap(parameter => {
        const symbol = resolveType(idx, parameter.type, rootTree.symbol);
        return symbol && enumValuesForType(parameter.type, rootTree.symbol, symbol) ? [{ symbol, use: `[${parameter.source}] ${parameter.name}` }] : [];
      }) : []),
    ]);

    let stepCounter = 0;

    const traverse = (
      tNode: FlowTreeNode,
      parentCanvasId: string,
      edgeLabelFromParent: string | undefined
    ) => {
      stepCounter += 1;
      const currentStepNumber = stepCounter;
      const canvasId = `step::${tNode.id}`;
      const sym = tNode.symbol;
      const m = tNode.method;
      const proj = projectsById.get(sym.projectId);
      walkSteps.push({
        nodeId: canvasId,
        symbolId: sym.id,
        methodName: m?.id ?? null,
        label: `${sym.name}.${m?.name ?? ""}()`,
      });

      if (tNode.condition) {
        const conditionId = `guard::${tNode.id}`;
        nodes.push({id: conditionId, type: "flowCondition", position: {x: 0, y: 0}, w: 286, h: 124 + Math.ceil(tNode.condition.length / 32) * 18, data: {condition: tNode.condition, ownerMethod: m?.name ?? sym.name, exceptionType: "", direction}});
        edges.push(makeEdge(`guard-edge::${tNode.id}`, parentCanvasId, conditionId, amber, "condição no código"));
        parentCanvasId = conditionId;
        edgeLabelFromParent = "quando verdadeira";
      }
      const isCollapsed = collapsedIds.has(tNode.id);

      const formattedParams = m
        ? m.parameters
            .map((raw, i) => {
              const p = parseParam(raw, m.typedParameters?.[i]);
              return p.name ? `${p.name}: ${simpleType(p.type)}` : simpleType(p.type);
            })
            .join(", ")
        : "";
      const signature = m
        ? `${m.name}(${formattedParams})`
        : `${sym.name}`;

      if (sym.stereotype === "CICS") {
        nodes.push({
          id: canvasId,
          type: "flowExternal",
          position: { x: 0, y: 0 },
          w: 332,
          h: tNode.argHint ? 215 : 180,
          data: {
            stepNumber: currentStepNumber,
            className: sym.name,
            projectName: sym.projectName,
            methodSignature: signature,
            programLiteral: tNode.argHint,
            tech: "cics",
            direction,
            active: false,
            confirmed: tNode.confirmed,
            onOpenCode: () => openCodeFor(sym.id, m?.id ?? null),
          },
        });
        edges.push(
          makeEdge(
            `e::${parentCanvasId}->${canvasId}`,
            parentCanvasId,
            canvasId,
            orange,
            tNode.argHint ? `COMMAREA "${tNode.argHint}"` : edgeLabelFromParent,
            !tNode.confirmed
          )
        );
      } else {
        const sigLines = Math.max(1, Math.ceil(signature.length / 36));
        const opH = 196 + sigLines * 18 + (tNode.argHint ? 26 : 0);

        nodes.push({
          id: canvasId,
          type: "flowOperation",
          position: { x: 0, y: 0 },
          w: 348,
          h: opH,
          data: {
            stepNumber: currentStepNumber,
            symbolId: sym.id,
            className: sym.name,
            symbolKind: sym.kind,
            stereotype: sym.stereotype,
            packageName: sym.packageName,
            projectName: sym.projectName,
            language: proj?.primaryLanguage ?? "java",
            languageVersion: proj?.languageVersion ?? null,
            methodName: m?.name ?? null,
            signature,
            returnType: m?.returnType ?? null,
            argHint: tNode.argHint,
            confirmed: tNode.confirmed,
            childCount: tNode.children.length,
            collapsed: isCollapsed,
            direction,
            active: false,
            onToggleCollapse: () => onToggleCollapse(tNode.id),
            onOpenCode: () => openCodeFor(sym.id, m?.id ?? null),
          },
        });

        const wireColor =
          parentCanvasId === entryNodeId
            ? jade
            : tNode.confirmed
            ? sky
            : amber;

        edges.push(
          makeEdge(
            `e::${parentCanvasId}->${canvasId}`,
            parentCanvasId,
            canvasId,
            wireColor,
            edgeLabelFromParent,
            !tNode.confirmed
          )
        );
      }

      // Attach SQL Table leaf nodes
      tNode.sqlTables.forEach((table, tIdx) => {
        const dbId = `db::${tNode.id}::${table}::${tIdx}`;
        nodes.push({
          id: dbId,
          type: "flowDb",
          position: { x: 0, y: 0 },
          w: 248,
          h: 102,
          data: {
            tableName: table,
            ownerClass: sym.name,
            dbTech: undefined,
            direction,
          },
        });
        edges.push(
          makeEdge(`e::${canvasId}->${dbId}`, canvasId, dbId, teal, "SQL")
        );
      });

      // Attach Guard Conditions & Exception branches
      tNode.throws.forEach((thr, thrIdx) => {
        const excId = `exc::${tNode.id}::${thrIdx}`;
        if (thr.condition) {
          const condId = `cond::${tNode.id}::${thrIdx}`;
          nodes.push({
            id: condId,
            type: "flowCondition",
            position: { x: 0, y: 0 },
            w: 286,
            h: 124,
            data: {
              condition: thr.condition,
              exceptionType: thr.exceptionType,
              ownerMethod: m?.name ?? sym.name,
              direction,
            },
          });
          edges.push(
            makeEdge(`e::${canvasId}->${condId}`, canvasId, condId, amber, "valida", true)
          );

          nodes.push({
            id: excId,
            type: "flowOutcome",
            position: { x: 0, y: 0 },
            w: 286,
            h: 108,
            data: {
              variant: "exception",
              title: thr.exceptionType,
              subtitle: `Lancada na linha ${thr.line} quando a condicao ocorre`,
              fields: [],
              direction,
            },
          });
          edges.push(
            makeEdge(`e::${condId}->${excId}`, condId, excId, rose, "falha", true)
          );
        } else {
          nodes.push({
            id: excId,
            type: "flowOutcome",
            position: { x: 0, y: 0 },
            w: 286,
            h: 108,
            data: {
              variant: "exception",
              title: thr.exceptionType,
              subtitle: `Excecao mapeada em ${sym.name} (linha ${thr.line})`,
              fields: [],
              direction,
            },
          });
          edges.push(
            makeEdge(`e::${canvasId}->${excId}`, canvasId, excId, rose, "throws", true)
          );
        }
      });

      // Recurse into children if not collapsed
      if (!isCollapsed) {
        for (const child of tNode.children) {
          const childCallLabel = child.method
            ? `${child.confirmed ? "" : "possível: "}${child.method.name}(${child.arguments?.join(", ") ?? ""})`
            : child.symbol.name;
          traverse(child, canvasId, childCallLabel);
        }
      }
    };

    traverse(
      rootTree,
      entryNodeId,
      dtoName ? `envia ${simpleType(dtoName)}` : "aciona handler"
    );

    // Terminal Return Outcome Capsule connected from the root handler
    const rootCanvasId = `step::${rootTree.id}`;
    const returnType = rootMethod?.returnType ?? "void";
    const responseSymbol =
      activeEntry?.responseSymbol ??
      (idx && returnType !== "void"
        ? resolveType(idx, returnType, rootTree.symbol)
        : null);
    const respFields = idx && responseSymbol && responseSymbol.kind !== "Enum" ? fieldsWithNestedEnums(buildFieldTree(idx, responseSymbol, 6)) : [];
    const responseEnum = enumValuesForType(returnType, rootTree.symbol, responseSymbol);
    const outId = "flow-return-outcome";
    nodes.push({
      id: outId,
      type: "flowOutcome",
      position: { x: 0, y: 0 },
      w: 286,
      h: 112 + dataFieldsHeight(respFields),
      data: {
        variant: "return",
        title: simpleType(returnType),
        subtitle: returnType === "void" ? "O método não declara um valor de retorno." : "Tipo de retorno declarado pelo método.",
        fields: respFields,
        enumDeclaredValues: responseEnum,
        direction,
      },
    });
    edges.push(
      makeEdge(
        `e::${rootCanvasId}->${outId}`,
        rootCanvasId,
        outId,
        jade,
        returnType !== "void" ? `retorno declarado: ${simpleType(returnType)}` : "retorno declarado: void"
      )
    );

    addEnumCards(outId, "saída", [
      ...(responseSymbol?.kind === "Enum" && responseEnum ? [{ symbol: responseSymbol, use: "tipo de retorno" }] : []),
      ...respFields.flatMap(field => field.enumSymbol ? [{ symbol: field.enumSymbol, use: field.name, lookup: field.enumLookup }] : []),
    ]);

    return { nodes, edges, enumsByOwner, walkSteps };
  }, [
    rootTree,
    activeEntry,
    idx,
    projectsById,
    dbTechHint,
    direction,
    collapsedIds,
    theme,
    onToggleCollapse,
    openCodeFor,
    openContractTests,
    focusSymbolInTab,
  ]);

  useEffect(() => {
    onWalkStepsReady(rawGraph.walkSteps);
  }, [rawGraph.walkSteps, onWalkStepsReady]);

  // Run ELK layered layout with generous spacing so nodes and labels never collide
  const measured = useMeasuredSizes(rawGraph.nodes.map((n) => n.id));
  useEffect(() => {
    let cancelled = false;

    const runLayout = async () => {
      const nodes = withMeasuredSizes(rawGraph.nodes, measured);
      const graph = buildElkGraphWithSeparatedPorts(
        "execution-flow-root",
        nodes.map((n) => ({ id: n.id, width: n.w, height: n.h })),
        rawGraph.edges,
        direction,
        LABEL_CLEARANCE,
        72
      );

      const laidOut = await elk.layout(graph);
      if (cancelled) return;

      const { posMap, edges: routedEdges } = applyElkLayoutToGraph(
        laidOut,
        nodes,
        rawGraph.edges
      );

      const positioned = nodes.map(node => {
        const position = posMap.get(node.id);
        if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
          throw new Error("O posicionamento do nó é inválido.");
        }
        const size = getInternalNode(node.id)?.measured;
        const known = measured.get(node.id);
        return {
          ...node,
          position,
          initialWidth: node.w,
          initialHeight: node.h,
          // React Flow invalidates measured geometry and handles when a replacement omits it.
          measured: size?.width && size.height ? size : known && { width: known.w, height: known.h },
        };
      });
      setLayout({ direction, nodes: positioned, edges: routedEdges });
      setLayoutError(false);
    };

    void runLayout().catch(() => { if (!cancelled) setLayoutError(true); });
    return () => {
      cancelled = true;
    };
  }, [rawGraph, direction, getInternalNode, measured, layoutAttempt]);

  // Use committed positions and the visible canvas dimensions for camera changes.
  useEffect(() => {
    if (!viewportReady || width < 1 || height < 1 || !layout?.nodes.length) return;
    const previous = lastCamera.current;
    const saved = previous ? undefined : flowViewports.get(viewKey);
    const viewport = saved ?? getViewport();
    const resized = !!previous && (previous.width !== width || previous.height !== height);
    const zoom = viewport.zoom;
    const x = viewport.x + (previous ? (width - previous.width) / 2 : 0);
    const y = viewport.y + (previous ? (height - previous.height) / 2 : 0);
    const onScreen = (node: FlowLayoutNode) =>
      (node.position.x + node.w) * zoom + x > 0 && node.position.x * zoom + x < width
      && (node.position.y + node.h) * zoom + y > 0 && node.position.y * zoom + y < height;
    const focusId = cameraStepId;
    const target = layout.nodes.find(node => node.id === focusId);
    const orientationChanged = !!previous && previous.direction !== layout.direction;
    lastCamera.current = { direction: layout.direction, width, height, focusId, focusPosition: target?.position };

    if (target && (previous?.focusId !== focusId || previous?.focusPosition?.x !== target.position.x
      || previous?.focusPosition?.y !== target.position.y || !onScreen(target))) {
      const focusZoom = Math.min(0.96, (width - 24) / target.w, (height - 24) / target.h);
      void setCenter(target.position.x + target.w / 2, target.position.y + target.h / 2, { zoom: Math.max(FLOW_MIN_ZOOM, focusZoom) });
    } else if (orientationChanged || (!previous && !saved) || !layout.nodes.some(onScreen)) {
      const left = Math.min(...layout.nodes.map(node => node.position.x));
      const top = Math.min(...layout.nodes.map(node => node.position.y));
      const right = Math.max(...layout.nodes.map(node => node.position.x + node.w));
      const bottom = Math.max(...layout.nodes.map(node => node.position.y + node.h));
      void setViewport(getViewportForBounds({ x: left, y: top, width: right - left, height: bottom - top }, width, height, FLOW_MIN_ZOOM, 1, 0.14));
    } else if (saved || resized) {
      void setViewport({ x, y, zoom });
    }
  }, [cameraStepId, getViewport, height, layout, setCenter, setViewport, viewKey, viewportReady, width]);

  const layoutNodes = layout?.nodes;
  const layoutEdges = layout?.edges;

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  const displayNodes = useMemo(() => {
    return (layoutNodes ?? []).map(node => {
      const active = activeStepId === node.id;
      const enums = rawGraph.enumsByOwner.get(node.id);
      if (enums) {
        return { ...node, data: { ...node.data, active, enumCount: enums.length } };
      }
      return active ? { ...node, data: { ...node.data, active } } : node;
    });
  }, [activeStepId, layoutNodes, rawGraph.enumsByOwner]);

  const displayEdges = useMemo(() => (layoutEdges ?? []).map(edge =>
    edge.target === activeStepId ? { ...edge, style: { ...edge.style, strokeWidth: 2.8 } } : edge
  ), [activeStepId, layoutEdges]);

  return (
    <OpenFlowEnums.Provider value={enumControls}>
    <div className="flex h-full min-w-0 overflow-hidden">
    <div className="flow-diagram relative min-w-0 flex-1 overflow-hidden">
    {!layout && !layoutError && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-sm text-ink-2" role="status">Organizando o fluxograma…</div>}
    {layoutError && <div className="absolute left-3 top-3 z-20 flex items-center gap-3 rounded-lg border border-line bg-island-solid p-3" role="alert">
      <span className="text-sm text-ink">Não foi possível atualizar o desenho do fluxo.</span>
      <button className="btn" type="button" onClick={() => setLayoutAttempt(attempt => attempt + 1)}>Tentar novamente</button>
    </div>}
    <ReactFlow
      edgeTypes={ROUTED_EDGE_TYPES}
      nodes={displayNodes}
      edges={displayEdges}
      nodeTypes={FLOW_NODE_TYPES}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      onNodeClick={(_, node) => {
        if (rawGraph.walkSteps.some(step => step.nodeId === node.id)) onChangeActiveStep(node.id);
      }}
      onPaneClick={() => onChangeActiveStep(null)}
      minZoom={FLOW_MIN_ZOOM}
      maxZoom={1.65}
      onMoveEnd={(event, viewport) => {
        if (!event) return;
        flowViewports.set(viewKey, viewport);
        if (flowViewports.size > 50) flowViewports.delete(flowViewports.keys().next().value!);
      }}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.35} color={dotColor} />
      <Controls showInteractive={false} position="bottom-right" />
      {layout && openEnums.size > 0 && <ViewportPortal>
        {layout.nodes.map(owner => {
          const values = openEnums.has(owner.id) ? rawGraph.enumsByOwner.get(owner.id) : undefined;
          return values ? <FlowEnumExpansion key={owner.id} owner={owner} cards={values} direction={layout.direction} neighbors={layout.nodes} /> : null;
        })}
      </ViewportPortal>}
    </ReactFlow>
    </div>
    </div>
    </OpenFlowEnums.Provider>
  );
}

/* ============================================================================
   4. MAIN EXECUTION FLOW VIEW
   ============================================================================ */

interface SavedFlowView {
  direction: FlowDirection;
  collapsedIds: string[];
  activeStepId: string | null;
}
const savedFlowViews = new Map<string, SavedFlowView>();

export function ExecutionFlowView() {
  const environmentId = useWorkspaceStore(s => s.activeSnapshot?.environment.id);
  const symbolId = useWorkspaceStore(s => s.flowRootSymbolId ?? s.selectedSymbolId);
  const methodName = useWorkspaceStore(s => s.flowRootMethodName);
  const viewKey = JSON.stringify([environmentId, symbolId, methodName]);
  return <ExecutionFlowViewInner key={viewKey} viewKey={viewKey} />;
}

function ExecutionFlowViewInner({ viewKey }: { viewKey: string }) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const selectedSymbolId = useWorkspaceStore((s) => s.flowRootSymbolId ?? s.selectedSymbolId);
  const selectedMethodName = useWorkspaceStore((s) => s.flowRootMethodName);
  const filterProjectId = useWorkspaceStore((s) => s.filterProjectId);

  const openSource = useWorkspaceStore((s) => s.openSource);
  const openSearch = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const isSourceOpen = useWorkspaceStore((s) => !!s.sourceTarget);

  const saved = savedFlowViews.get(viewKey);
  const [direction, setDirection] = useState<FlowDirection>(saved?.direction ?? "RIGHT");
  const [collapsedOverride, setCollapsedIds] = useState<Set<string> | null>(() => saved ? new Set(saved.collapsedIds) : null);
  const [activeStepId, setActiveStepId] = useState<string | null>(saved?.activeStepId ?? null);
  const [cameraStepId, setCameraStepId] = useState<string | null>(null);
  const [walkSteps, setWalkSteps] = useState<WalkableStep[]>([]);

  const { idx, entryPoints, projectsById, dbTechHint } = useMemo(() => {
    if (!snapshot) {
      return {
        idx: null,
        entryPoints: [] as EntryPoint[],
        projectsById: new Map<number, ProjectRecord>(),
        dbTechHint: undefined,
      };
    }
    const i = indexSymbols(snapshot);
    const eps = listEntryPoints(snapshot, i);
    const pMap = new Map<number, ProjectRecord>();
    let detectedDb: string | undefined;
    for (const p of snapshot.projects) {
      pMap.set(p.id, p);
      const db = p.technologies.find((t) =>
        ["postgresql", "oracle", "db2"].includes(t)
      );
      if (db && !detectedDb) detectedDb = db;
    }
    return { idx: i, entryPoints: eps, projectsById: pMap, dbTechHint: detectedDb };
  }, [snapshot]);

  const rootTree = useMemo(() => {
    const selected = selectedSymbolId ? idx?.byId.get(selectedSymbolId) : null;
    if (!snapshot || !idx || !selected || (filterProjectId !== null && selected.projectId !== filterProjectId)) return null;
    return buildFlowTree(snapshot, idx, selectedSymbolId, selectedMethodName);
  }, [snapshot, idx, selectedSymbolId, selectedMethodName, filterProjectId]);

  const activeEntry = useMemo(() => {
    if (!rootTree) return null;
    return (
      entryPoints.find(
        (ep) =>
          ep.symbol.id === rootTree.symbol.id &&
          ep.method.id === rootTree.method?.id
      ) ?? null
    );
  }, [entryPoints, rootTree]);

  const initiallyCollapsed = useMemo(() => new Set(rootTree?.children.filter(node => node.children.length > 0).map(node => node.id)), [rootTree]);
  const collapsedIds = collapsedOverride ?? initiallyCollapsed;

  useEffect(() => {
    if (!rootTree) return;
    savedFlowViews.set(viewKey, { direction, collapsedIds: [...collapsedIds], activeStepId });
    if (savedFlowViews.size > 50) savedFlowViews.delete(savedFlowViews.keys().next().value!);
  }, [viewKey, rootTree, direction, collapsedIds, activeStepId]);

  const toggleCollapse = useCallback((treeNodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev ?? initiallyCollapsed);
      if (next.has(treeNodeId)) next.delete(treeNodeId);
      else next.add(treeNodeId);
      return next;
    });
  }, [initiallyCollapsed]);

  const collapseDeeperNodes = useCallback(() => {
    setCollapsedIds(initiallyCollapsed);
  }, [initiallyCollapsed]);

  const visibleStepIdx = walkSteps.findIndex(step => step.nodeId === activeStepId);
  const currentStep = walkSteps[visibleStepIdx];
  const changeActiveStep = (nodeId: string | null, follow = false) => {
    setActiveStepId(nodeId);
    setCameraStepId(follow ? nodeId : null);
    const step = walkSteps.find(item => item.nodeId === nodeId);
    if (step && isSourceOpen) openSource(step.symbolId, step.methodName);
  };

  if (!snapshot || !rootTree?.method) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <GitFork size={30} strokeWidth={1.5} className="mb-3 text-ink-3" />
        <div className="text-[14px] font-semibold text-ink">
          Escolha onde o fluxo começa
        </div>
        <p className="m-0 mt-1 max-w-[380px] text-[12px] text-ink-2">
          Escolha uma entrada ou método no explorador para visualizar as chamadas identificadas no código.
        </p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => openSearch(true)}><Search size={14} /> Buscar ponto de partida</button>
      </div>
    );
  }

  const rootSymbol = rootTree.symbol;
  const rootMethod = rootTree.method;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere]">
      <div className="view-header">
        <div className="flex min-w-0 items-center gap-2">
          <SymbolIcon kind={rootSymbol.kind} size={18} />
          <div className="min-w-0">
            <h1 className="view-title" title={rootMethod.signature}>{activeEntry?.title ?? `${rootSymbol.name}.${rootMethod.name}()`}</h1>
            {activeEntry && <p className="view-description">{rootSymbol.name}.{rootMethod.name}()</p>}
          </div>
        </div>

        <button type="button" className="btn" onClick={() => openSource(currentStep?.symbolId ?? rootSymbol.id, currentStep ? currentStep.methodName : rootMethod.id)}>
          <Code2 size={15} /> {currentStep ? "Ver código da etapa" : activeEntry ? "Ver código da entrada" : "Ver código do método"}
        </button>
      </div>
      <div className="view-tools">
        <div role="group" aria-label="Navegar pelas etapas" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn btn-ghost !h-6 !px-2 !text-[11px]"
            disabled={visibleStepIdx <= 0}
            onClick={() => changeActiveStep(walkSteps[visibleStepIdx - 1]?.nodeId ?? null, true)}
            title="Destacar a etapa anterior"
          >
            <ChevronLeft size={13} />
            Anterior
          </button>
          <span aria-live="polite" className="px-2 text-xs tabular-nums text-ink-2">
            {currentStep
              ? `Etapa ${visibleStepIdx + 1} de ${walkSteps.length} · ${currentStep.label}`
              : walkSteps.length ? `${walkSteps.length} etapas no diagrama` : "Sem etapas"}
          </span>
          <button
            type="button"
            className="btn btn-ghost !h-6 !px-2 !text-[11px]"
            disabled={visibleStepIdx >= walkSteps.length - 1}
            onClick={() => changeActiveStep(walkSteps[visibleStepIdx + 1]?.nodeId ?? null, true)}
            title="Destacar a próxima etapa no diagrama"
          >
            {currentStep ? "Próxima" : "Iniciar passo a passo"}
            <ChevronRight size={13} />
          </button>
          {currentStep && (
            <button
              type="button"
              className="btn btn-ghost btn-icon !h-6 !w-6"
              title="Sair do foco passo a passo"
              aria-label="Encerrar passo a passo"
              onClick={() => changeActiveStep(null)}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="btn !h-7 !px-2 !text-[11px]"
                title="Alterar orientação do fluxograma"
                onClick={() =>
                  setDirection((d) => (d === "RIGHT" ? "DOWN" : "RIGHT"))
                }
              >
                {direction === "RIGHT" ? (
                  <>
                    <ArrowLeftRight size={13} />
                    Dispor na vertical
                  </>
                ) : (
                  <>
                    <ArrowDownUp size={13} />
                    Dispor na horizontal
                  </>
                )}
              </button>

              {collapsedIds.size > 0 ? (
                <button
                  type="button"
                  className="btn !h-7 !px-2 !text-[11px]"
                  onClick={() => setCollapsedIds(new Set())}
                >
                  <Maximize2 size={12} />
                  Expandir subchamadas
                </button>
              ) : (
                rootTree.children.some((c) => c.children.length > 0) && (
                  <button
                    type="button"
                    className="btn !h-7 !px-2 !text-[11px]"
                    onClick={collapseDeeperNodes}
                  >
                    Resumir subchamadas
                  </button>
                )
              )}

        </div>
      </div>

      <details className="shrink-0 border-b border-line bg-field px-4 py-2 text-[11px] text-ink-2">
        <summary className="cursor-pointer">Evidências e limites · chamadas estáticas, sem executar o projeto</summary>
        <div className="max-h-44 space-y-2 overflow-auto py-2">
          <p className="m-0">A sequência segue a ordem das chamadas no código. Condições, despacho por interface e retornos em tempo de execução podem alterar esse caminho.</p>
          {(() => { const items: FlowTreeNode[] = []; const visit = (n: FlowTreeNode) => {items.push(n); n.children.forEach(visit);}; visit(rootTree); return items.map(n => <div key={n.id}>
            {n.limited && <p className="m-0">{n.symbol.name}.{n.method?.name}: expansão interrompida por ciclo ou limite de profundidade ou quantidade de etapas.</p>}
            {n.unresolvedCalls.map((call, i) => <button key={i} type="button" className="row block w-full break-all px-2 py-1 text-left font-mono" onClick={() => openSource(n.symbol.id, n.method?.id, call.line)}>{n.symbol.name} · L{call.line} · {call.qualifier ? call.qualifier + "." : ""}{call.methodName}() — destino não confirmado</button>)}
          </div>); })()}
        </div>
      </details>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <ReactFlowProvider>
          <FlowchartCanvasInner
            viewKey={viewKey}
            rootTree={rootTree}
            activeEntry={activeEntry}
            projectsById={projectsById}
            dbTechHint={dbTechHint}
            direction={direction}
            collapsedIds={collapsedIds}
            onToggleCollapse={toggleCollapse}
            activeStepId={currentStep?.nodeId ?? null}
            cameraStepId={currentStep?.nodeId === cameraStepId ? cameraStepId : null}
            onChangeActiveStep={changeActiveStep}
            onWalkStepsReady={setWalkSteps}
          />
        </ReactFlowProvider>
      </div>
    </div>
  );
}
