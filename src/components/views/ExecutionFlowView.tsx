import { ROUTED_EDGE_TYPES } from "../shared/RoutedEdge";
import {
  applyElkLayoutToGraph,
  buildElkGraphWithSeparatedPorts,
  LABEL_CLEARANCE,
} from "../../lib/edgeRouting";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  useStore,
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
  buildSequence,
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
  type Sequence,
} from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { useMeasuredSizes, withMeasuredSizes } from "../../lib/useMeasuredSizes";
import type { ProjectRecord, SymbolRecord } from "../../types/grapho";

const elk = new ELK();

type FlowDirection = "RIGHT" | "DOWN";
type FlowPerspective = "flowchart" | "sequence";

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
  enumOpen?: boolean;
  onToggleEnums?: () => void;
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

function EnumToggle({ direction, behind, count, open, onToggle }: {
  direction: FlowDirection; behind: boolean; count?: number; open?: boolean; onToggle?: () => void;
}) {
  if (!count || !onToggle) return null;
  const horizontal = direction === "RIGHT";
  const Arrow = horizontal ? (behind === !open ? ChevronLeft : ChevronRight) : (behind === !open ? ChevronUp : ChevronDown);
  const place = horizontal ? (behind ? "-left-4 top-1/2 -translate-y-1/2" : "-right-4 top-1/2 -translate-y-1/2")
    : (behind ? "-top-4 left-1/2 -translate-x-1/2" : "-bottom-4 left-1/2 -translate-x-1/2");
  return (
    <button type="button" className={`nodrag nopan absolute z-10 flex h-7 min-w-7 cursor-pointer items-center justify-center gap-0.5 rounded-full border px-1.5 text-[10px] font-bold ${place}`}
      style={{ background: "var(--island-solid)", borderColor: "var(--c-violet)", color: "var(--c-violet)", boxShadow: "var(--shadow-island)" }}
      title={open ? `Ocultar ${count} enum(s)` : `Mostrar ${count} enum(s)`} aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}>
      <Arrow size={13} />{count}
    </button>
  );
}

const FlowEntryNode = memo(function FlowEntryNode({
  data,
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
                Gerar e verificar dados de teste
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
      <EnumToggle direction={data.direction} behind count={data.enumCount} open={data.enumOpen} onToggle={data.onToggleEnums} />
      <Handle
        id="enum"
        type="source"
        position={data.direction === "RIGHT" ? Position.Left : Position.Top}
        isConnectable={false}
        style={{ width: 8, height: 8, background: "var(--c-violet)", border: "2px solid var(--island-solid)" }}
      />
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
  enumOpen?: boolean;
  onToggleEnums?: () => void;
  variant: "return" | "exception";
  title: string;
  subtitle: string;
  fields: FlowDataField[];
  enumDeclaredValues?: string[];
  direction: FlowDirection;
}

const FlowOutcomeNode = memo(function FlowOutcomeNode({
  data,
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
      <EnumToggle direction={data.direction} behind={false} count={data.enumCount} open={data.enumOpen} onToggle={data.onToggleEnums} />
      <Handle
        id="enum"
        type="source"
        position={data.direction === "RIGHT" ? Position.Right : Position.Bottom}
        isConnectable={false}
        style={{ width: 8, height: 8, background: "var(--c-violet)", border: "2px solid var(--island-solid)" }}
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
    </div>
  );
});

interface FlowEnumData extends Record<string, unknown> {
  name: string;
  qualifiedName: string;
  side: "entrada" | "saída";
  uses: string[];
  values: EnumEntry[];
  direction: FlowDirection;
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

interface FlowEnumStackData extends Record<string, unknown> {
  cards: FlowEnumData[];
  side: FlowEnumData["side"];
  direction: FlowDirection;
}

// Uma pilha por nó dono: o CSS espaça os cards (gap fixo), então a altura real do conteúdo nunca causa sobreposição.
const FlowEnumStackNode = memo(function FlowEnumStackNode({ data }: NodeProps<Node<FlowEnumStackData, "flowEnumStack">>) {
  const inPos = data.side === "entrada"
    ? (data.direction === "RIGHT" ? Position.Right : Position.Bottom)
    : (data.direction === "RIGHT" ? Position.Left : Position.Top);
  return (
    <div className={`flex gap-5 ${data.direction === "RIGHT" ? "flex-col" : "flex-row"}`}>
      <Handle type="target" position={inPos} isConnectable={false}
        style={{ width: 8, height: 8, background: "var(--c-violet)", border: "2px solid var(--island-solid)" }} />
      {data.cards.map(card => <FlowEnumCard key={card.qualifiedName} data={card} />)}
    </div>
  );
});

const FLOW_NODE_TYPES = {
  flowEnumStack: FlowEnumStackNode,
  flowEntry: FlowEntryNode,
  flowOperation: FlowOperationNode,
  flowExternal: FlowExternalNode,
  flowCondition: FlowConditionNode,
  flowDb: FlowDbNode,
  flowOutcome: FlowOutcomeNode,
};

/* ============================================================================
   2. VECTOR SVG SEQUENCE DIAGRAM PERSPECTIVE
   ============================================================================ */

function splitSvgLines(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const mid = Math.ceil(text.length / 2);
  return [text.slice(0, maxChars), text.slice(maxChars, maxChars * 2 + mid)];
}

function VectorSequenceDiagram({
  sequence,
  activeStepIndex,
  onPickStep,
}: {
  sequence: Sequence;
  activeStepIndex: number | null;
  onPickStep: (idx: number, symbolId?: string, methodName?: string) => void;
}) {
  const maxLabelLen = Math.max(
    22,
    ...sequence.participants.map((p) => p.label.length)
  );
  const colW = Math.max(236, Math.min(320, maxLabelLen * 8 + 44));
  const padX = 48;
  const headerY = 24;
  const headerH = 72;
  const startY = headerY + headerH + 38;
  const rowHeights = sequence.steps.map(step => Math.max(104,
    48 + [step.label, step.condition, step.detail].filter(Boolean)
      .reduce((height, text) => height + Math.max(1, Math.ceil(text!.length / 32)) * 16, 0)));
  const rowOffsets: number[] = [];
  let offset = startY;
  for (const height of rowHeights) { rowOffsets.push(offset); offset += height; }

  const width = Math.max(780, padX * 2 + sequence.participants.length * colW);
  const height = offset + 56;

  const colIndex = new Map<string, number>();
  sequence.participants.forEach((p, idx) => colIndex.set(p.id, idx));
  const centerX = (id: string) => padX + (colIndex.get(id) ?? 0) * colW + colW / 2;

  return (
    <div className="h-full w-full overflow-auto bg-bed/40 p-5">
      {sequence.truncated && <p role="status" className="m-0 mb-3 rounded-lg border border-line bg-field p-3 text-[12px] text-ink-2">A sequência foi limitada por profundidade, ciclo ou quantidade de etapas. Abra uma chamada específica para investigar o restante.</p>}
      <svg
        width={width}
        height={height}
        className="mx-auto block select-none"
        role="group"
        aria-label="Diagrama de sequencia estatico do fluxo"
      >
        <defs>
          <marker
            id="seq-arrow-call"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--c-sky)" />
          </marker>
          <marker
            id="seq-arrow-ret"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--c-jade)" />
          </marker>
          <marker
            id="seq-arrow-err"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--c-rose)" />
          </marker>
          <marker
            id="seq-arrow-sql"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--c-teal)" />
          </marker>
        </defs>

        {/* Lifelines & Participant Headers */}
        {sequence.participants.map((p, idx) => {
          const cx = padX + idx * colW + colW / 2;
          const boxX = cx - (colW - 24) / 2;
          const boxW = colW - 24;
          const c = `var(--c-${p.accent})`;

          const labelLines = splitSvgLines(p.label, 30);

          return (
            <g key={p.id}>
              <line
                x1={cx}
                y1={headerY + headerH}
                x2={cx}
                y2={height - 24}
                stroke="var(--line-strong)"
                strokeWidth="1.4"
                strokeDasharray="5 5"
              />
              <rect
                x={boxX}
                y={headerY}
                width={boxW}
                height={headerH}
                rx={12}
                fill="var(--island-solid)"
                stroke={c}
                strokeWidth="1.5"
              />
              <text
                x={cx}
                y={labelLines.length > 1 ? headerY + 21 : headerY + 28}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="700"
                fill="var(--ink)"
                fontFamily="var(--font-sans)"
              >
                {labelLines.map((ln, li) => (
                  <tspan key={li} x={cx} dy={li === 0 ? 0 : 14}>
                    {ln}
                  </tspan>
                ))}
              </text>
              <text
                x={cx}
                y={headerY + 55}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ink-3)"
                fontFamily="var(--font-mono)"
              >
                {p.sub}
              </text>
            </g>
          );
        })}

        {/* Steps */}
        {sequence.steps.map((step, i) => {
          const y = rowOffsets[i];
          const x1 = centerX(step.from);
          const x2 = centerX(step.to);
          const isSelf = x1 === x2;
          const isActive = activeStepIndex === i;

          const stroke =
            step.kind === "error"
              ? "var(--c-rose)"
              : step.kind === "return"
              ? "var(--c-jade)"
              : step.kind === "sql"
              ? "var(--c-teal)"
              : "var(--c-sky)";

          const marker =
            step.kind === "error"
              ? "url(#seq-arrow-err)"
              : step.kind === "return"
              ? "url(#seq-arrow-ret)"
              : step.kind === "sql"
              ? "url(#seq-arrow-sql)"
              : "url(#seq-arrow-call)";

          const midX = isSelf ? x1 + 54 : (x1 + x2) / 2;

          return (
            <g
              key={step.n}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`Etapa ${step.n}: ${step.label}${step.detail ? `. ${step.detail}` : ""}${step.condition ? `. Condição: ${step.condition}` : ""}`}
              onClick={() => onPickStep(i, step.symbolId, step.methodName)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPickStep(i, step.symbolId, step.methodName); } }}
            >
              {isActive && (
                <rect
                  x={16}
                  y={y - 24}
                  width={width - 32}
                  height={46}
                  rx={10}
                  fill="var(--select)"
                />
              )}

              {isSelf ? (
                <path
                  d={`M ${x1} ${y - 6} L ${x1 + 42} ${y - 6} L ${x1 + 42} ${y + 12} L ${x1 + 4} ${y + 12}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isActive ? 2.4 : 1.7}
                  markerEnd={marker}
                />
              ) : (
                <line
                  x1={x1}
                  y1={y + 4}
                  x2={x2}
                  y2={y + 4}
                  stroke={stroke}
                  strokeWidth={isActive ? 2.4 : 1.75}
                  strokeDasharray={
                    step.kind === "return" || step.kind === "error" ? "6 4" : undefined
                  }
                  markerEnd={marker}
                />
              )}

              <foreignObject x={Math.max(8, Math.min(width - 288, midX - 140))} y={y + 16} width={280} height={rowHeights[i] - 18}>
                <div className="rounded-md border border-line bg-island-solid px-2 py-1 font-mono text-[10.5px] leading-snug text-ink">
                  <div className="break-all font-semibold">#{step.n} {step.label}</div>
                  {step.condition && <div className="break-all" style={{color: "var(--c-amber)"}}>se {step.condition}</div>}
                  {step.detail && <div className="break-all text-ink-2">{step.detail}</div>}
                </div>
              </foreignObject>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
   3. INTERACTIVE FLOWCHART CANVAS INNER (WITH ELK LAYOUT & CAMERA PLAYER)
   ============================================================================ */

interface WalkableStep {
  nodeId: string;
  symbolId: string;
  methodName: string | null;
  label: string;
}

const flowViewports = new Map<string, Viewport>();

function FlowchartCanvasInner({
  viewKey,
  rootTree,
  activeEntry,
  projectsById,
  dbTechHint,
  direction,
  collapsedIds,
  onToggleCollapse,
  activeStepIdx,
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
  activeStepIdx: number | null;
  onChangeActiveStep: (idx: number | null) => void;
  onWalkStepsReady: (steps: WalkableStep[]) => void;
}) {
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const theme = useWorkspaceStore((s) => s.theme);
  const selectSymbol = useWorkspaceStore((s) => s.inspectSymbol);
  const setRightPanelOpen = useWorkspaceStore((s) => s.setRightPanelOpen);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const focusSymbolInTab = useWorkspaceStore((s) => s.focusSymbolInTab);
  const { fitView, setCenter } = useReactFlow();

  const initialViewport = useRef(flowViewports.get(viewKey));
  const viewportInitialized = useRef(Boolean(initialViewport.current));
  const restorePlayerViewport = useRef(Boolean(initialViewport.current));
  const [layoutNodes, setLayoutNodes] = useState<Node[]>([]);
  const [layoutEdges, setLayoutEdges] = useState<Edge[]>([]);

  const idx = useMemo(() => (snapshot ? indexSymbols(snapshot) : null), [snapshot]);

  const openCodeFor = useCallback(
    (symbolId: string, methodName: string | null) => {
      selectSymbol(symbolId, methodName);
      setInspectorTab("source");
      setRightPanelOpen(true);
    },
    [selectSymbol, setInspectorTab, setRightPanelOpen]
  );

  // Build unpositioned nodes + edges + dimensions from FlowTreeNode
  const rawGraph = useMemo(() => {
    const nodes: (Node & { w: number; h: number })[] = [];
    const edges: Edge[] = [];
    const enumNodes: (Node & { w: number; h: number })[] = [];
    const enumEdges: Edge[] = [];
    const walkSteps: WalkableStep[] = [];

    const sky = readThemeColor("sky", "#5aa7ff");
    const jade = readThemeColor("jade", "#43c59a");
    const amber = readThemeColor("amber", "#eab04a");
    const violet = readThemeColor("violet", "#a78bfa");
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
      dashed = false,
      animated = false
    ): Edge => ({
      id,
      source,
      target,
      type: "smoothstep",
      animated,
      label,
      style: {
        stroke: color,
        strokeWidth: animated ? 2.4 : 1.85,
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
      for (const { symbol, uses, lookup } of byEnum.values()) {
        const id = `enum::${ownerId}::${symbol.id}`;
        const values = enumEntries(symbol, lookup);
        enumNodes.push({
          id, type: "flowEnum", position: { x: 0, y: 0 }, w: FLOW_ENUM_WIDTH, h: 0,
          data: {
            name: symbol.name, qualifiedName: [symbol.packageName, symbol.name].filter(Boolean).join("."),
            side, uses, values, direction, onInspect: () => focusSymbolInTab(symbol.id, "class-diagram"),
          },
        });
        enumEdges.push({ ...makeEdge(`e::${id}`, ownerId, id, violet, undefined, true), sourceHandle: "enum" });
      }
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
        hasDtoSymbol: !!dtoSymbol && dtoSymbol.kind !== "Enum",
        onValidatePayload: () => {
          if (dtoSymbol) {
            selectSymbol(dtoSymbol.id);
            setInspectorTab("payload-studio");
            setRightPanelOpen(true);
          } else {
            focusSymbolInTab(rootTree.symbol.id, "entrypoints", rootMethod?.id ?? null);
          }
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
      const stepIdx = walkSteps.length;

      walkSteps.push({
        nodeId: canvasId,
        symbolId: sym.id,
        methodName: m?.name ?? null,
        label: `${sym.name}.${m?.name ?? ""}()`,
      });

      const isActiveStep = activeStepIdx === stepIdx;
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
            active: isActiveStep,
            confirmed: tNode.confirmed,
            onOpenCode: () => openCodeFor(sym.id, m?.name ?? null),
          },
        });
        edges.push(
          makeEdge(
            `e::${parentCanvasId}->${canvasId}`,
            parentCanvasId,
            canvasId,
            orange,
            tNode.argHint ? `COMMAREA "${tNode.argHint}"` : edgeLabelFromParent,
            !tNode.confirmed,
            isActiveStep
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
            active: isActiveStep,
            onToggleCollapse: () => onToggleCollapse(tNode.id),
            onOpenCode: () => openCodeFor(sym.id, m?.name ?? null),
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
            !tNode.confirmed,
            isActiveStep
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

    return { nodes, edges, enumNodes, enumEdges, walkSteps };
  }, [
    rootTree,
    activeEntry,
    idx,
    projectsById,
    dbTechHint,
    direction,
    collapsedIds,
    activeStepIdx,
    theme,
    onToggleCollapse,
    openCodeFor,
    selectSymbol,
    setInspectorTab,
    setRightPanelOpen,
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

      setLayoutNodes(
        nodes.map((n) => ({
          ...n,
          position: posMap.get(n.id) ?? { x: 0, y: 0 },
        }))
      );
      setLayoutEdges(routedEdges);
    };

    runLayout();
    return () => {
      cancelled = true;
    };
  }, [rawGraph, direction, measured]);

  // Fit view when root flow changes
  useEffect(() => {
    if (layoutNodes.length === 0 || viewportInitialized.current) return;
    if (activeStepIdx !== null) return;
    const t = setTimeout(() => {
      viewportInitialized.current = true;
      fitView({ padding: 0.14, maxZoom: 1, duration: 280 });
    }, 50);
    return () => clearTimeout(t);
  }, [layoutNodes, activeStepIdx, fitView]);

  // Smoothly pan camera to active step during Step-by-Step player navigation
  useEffect(() => {
    if (activeStepIdx === null) {
      restorePlayerViewport.current = false;
      return;
    }
    const step = rawGraph.walkSteps[activeStepIdx];
    if (!step) return;
    const targetNode = layoutNodes.find((n) => n.id === step.nodeId) as
      | (Node & { w?: number; h?: number })
      | undefined;
    if (!targetNode) return;
    if (restorePlayerViewport.current) {
      restorePlayerViewport.current = false;
      return;
    }
    const cx = targetNode.position.x + (targetNode.w ?? 340) / 2;
    const cy = targetNode.position.y + (targetNode.h ?? 210) / 2;
    setCenter(cx, cy, { zoom: 0.96, duration: 320 });
  }, [activeStepIdx, layoutNodes, rawGraph.walkSteps, setCenter]);

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  const [openEnumOwners, setOpenEnumOwners] = useState<Set<string>>(() => new Set());
  const toggleEnumOwner = useCallback((id: string) => setOpenEnumOwners(prev => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const ownerOf = (cardId: string) => cardId.split("::")[1];

  const enumOwners = useMemo(() => [...new Set(rawGraph.enumNodes.map(card => ownerOf(card.id)))], [rawGraph.enumNodes]);
  const measuredStackHeights = useStore((state) =>
    enumOwners.map(id => Math.round(state.nodeLookup.get(`enumstack::${id}`)?.measured?.height ?? 0)).join("|"));

  // Pilha de cards junto do nó dono, no lado oposto ao fluxo: atrás da entrada e depois do retorno.
  const enumLane = useMemo(() => {
    if (!layoutNodes.length) return { nodes: [] as Node[], edges: [] as Edge[] };
    const GAP = 64;
    const heights = measuredStackHeights.split("|");
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    enumOwners.forEach((ownerId, i) => {
      if (!openEnumOwners.has(ownerId)) return;
      const owner = layoutNodes.find(n => n.id === ownerId) as (Node & { w: number; h: number }) | undefined;
      if (!owner) return;
      const cards = rawGraph.enumNodes.filter(card => ownerOf(card.id) === ownerId).map(card => card.data as FlowEnumData);
      const side = cards[0].side;
      const behind = side === "entrada";
      const { x, y } = owner.position;
      const height = Number(heights[i]) || 300;
      const id = `enumstack::${ownerId}`;
      nodes.push({
        id, type: "flowEnumStack", data: { cards, side, direction },
        position: direction === "RIGHT"
          ? { x: behind ? x - GAP - FLOW_ENUM_WIDTH : x + owner.w + GAP, y }
          : { x, y: behind ? y - GAP - height : y + owner.h + GAP },
      });
      const template = rawGraph.enumEdges.find(edge => ownerOf(edge.target) === ownerId);
      if (template) edges.push({ ...template, id: `e::${id}`, target: id });
    });
    return { nodes, edges };
  }, [openEnumOwners, enumOwners, measuredStackHeights, rawGraph.enumNodes, rawGraph.enumEdges, layoutNodes, direction]);

  const displayNodes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of rawGraph.enumNodes) counts.set(ownerOf(card.id), (counts.get(ownerOf(card.id)) ?? 0) + 1);
    const withToggle = layoutNodes.map(n => counts.has(n.id)
      ? { ...n, data: { ...n.data, enumCount: counts.get(n.id), enumOpen: openEnumOwners.has(n.id), onToggleEnums: () => toggleEnumOwner(n.id) } }
      : n);
    return enumLane.nodes.length ? [...withToggle, ...enumLane.nodes] : withToggle;
  }, [layoutNodes, rawGraph.enumNodes, openEnumOwners, enumLane.nodes, toggleEnumOwner]);

  return (
    <ReactFlow
      edgeTypes={ROUTED_EDGE_TYPES}
      nodes={displayNodes}
      edges={enumLane.edges.length ? [...layoutEdges, ...enumLane.edges] : layoutEdges}
      nodeTypes={FLOW_NODE_TYPES}
      onNodeClick={(_, node) => {
        const stepIdx = rawGraph.walkSteps.findIndex((s) => s.nodeId === node.id);
        if (stepIdx >= 0) {
          onChangeActiveStep(stepIdx);
          const st = rawGraph.walkSteps[stepIdx];
          selectSymbol(st.symbolId, st.methodName);
        }
      }}
      onPaneClick={() => onChangeActiveStep(null)}
      minZoom={0.2}
      maxZoom={1.65}
      defaultViewport={initialViewport.current}
      onMoveEnd={(_, viewport) => flowViewports.set(viewKey, viewport)}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.35} color={dotColor} />
      <Controls showInteractive={false} position="bottom-right" />
      <MiniMap
        pannable
        zoomable
        position="bottom-left"
        nodeColor={(n) => {
          if (n.type === "flowEntry") return readThemeColor("jade", "#43c59a");
          if (n.type === "flowExternal") return readThemeColor("orange", "#f2905a");
          if (n.type === "flowCondition") return readThemeColor("amber", "#eab04a");
          if (n.type === "flowDb") return readThemeColor("teal", "#42c3cf");
          if (n.type === "flowOutcome") {
            return (n.data as FlowOutcomeData).variant === "exception"
              ? readThemeColor("rose", "#f0768a")
              : readThemeColor("jade", "#43c59a");
          }
          return readThemeColor("violet", "#a18bff");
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
   4. MAIN EXECUTION FLOW VIEW
   ============================================================================ */

interface SavedFlowView {
  perspective: FlowPerspective;
  direction: FlowDirection;
  collapsedIds: string[];
  activeStepIdx: number | null;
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

  const inspectSymbol = useWorkspaceStore((s) => s.inspectSymbol);

  const openSearch = useWorkspaceStore((s) => s.setCommandPaletteOpen);

  const saved = savedFlowViews.get(viewKey);
  const [perspective, setPerspective] = useState<FlowPerspective>(saved?.perspective ?? "flowchart");
  const [direction, setDirection] = useState<FlowDirection>(saved?.direction ?? "RIGHT");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set(saved?.collapsedIds));
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(saved?.activeStepIdx ?? null);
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
    if (!snapshot || !idx) return null;
    return buildFlowTree(snapshot, idx, selectedSymbolId, selectedMethodName);
  }, [snapshot, idx, selectedSymbolId, selectedMethodName]);

  const sequence = useMemo(() => {
    if (!snapshot || !idx) return null;
    return buildSequence(snapshot, idx, selectedSymbolId, selectedMethodName);
  }, [snapshot, idx, selectedSymbolId, selectedMethodName]);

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

  useEffect(() => {
    if (!saved && rootTree) setCollapsedIds(new Set(rootTree.children.filter(n => n.children.length > 0).map(n => n.id)));
  }, [viewKey]);

  useEffect(() => {
    savedFlowViews.set(viewKey, { perspective, direction, collapsedIds: [...collapsedIds], activeStepIdx });
    if (savedFlowViews.size > 50) savedFlowViews.delete(savedFlowViews.keys().next().value!);
  }, [viewKey, perspective, direction, collapsedIds, activeStepIdx]);

  const toggleCollapse = useCallback((treeNodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(treeNodeId)) next.delete(treeNodeId);
      else next.add(treeNodeId);
      return next;
    });
  }, []);

  const collapseDeeperNodes = useCallback(() => {
    if (!rootTree) return;
    const ids = new Set<string>();
    for (const child of rootTree.children) {
      if (child.children.length > 0) ids.add(child.id);
    }
    setCollapsedIds(ids);
  }, [rootTree]);

  const playbackSteps = perspective === "sequence" ? sequence?.steps ?? [] : walkSteps;
  const stepTo = (nextIdx: number) => {
    if (playbackSteps.length === 0) return;
    const clamped = Math.max(0, Math.min(playbackSteps.length - 1, nextIdx));
    setActiveStepIdx(clamped);
    const st = playbackSteps[clamped];
    if (st.symbolId) inspectSymbol(st.symbolId, st.methodName);
  };

  if (!snapshot || !rootTree || !sequence) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <GitFork size={30} strokeWidth={1.5} className="mb-3 text-ink-3" />
        <div className="text-[14px] font-semibold text-ink">
          Nenhum fluxo carregado neste ambiente
        </div>
        <p className="m-0 mt-1 max-w-[380px] text-[12px] text-ink-2">
          Escolha uma entrada ou método no explorador para visualizar as chamadas identificadas no código.
        </p>
        <button type="button" className="btn mt-3" onClick={() => openSearch(true, true)}><Search size={13} /> Buscar por endpoint ou cURL</button>
      </div>
    );
  }

  const rootSymbol = rootTree.symbol;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere]">
      {/* Top Canvas Command Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-island-2/70 px-3.5 py-2 select-none">
        <div className="flex min-w-0 items-center gap-2">
          <SymbolIcon kind={rootSymbol.kind} size={18} />
          <span className="min-w-0 truncate text-[13px] font-semibold text-ink" title={rootSymbol.name}>
            {rootSymbol.name}
          </span>

          {rootTree.method && <span className="min-w-0 truncate text-[12px] text-ink-2" title={rootTree.method.signature}>· {rootTree.method.name}()</span>}
        </div>

        {/* Center: Step-by-Step Camera Player */}
        <div className="flex min-w-0 flex-wrap items-center gap-1 rounded-xl border border-line bg-field px-1.5 py-0.5">
          <button
            type="button"
            className="btn btn-ghost !h-6 !px-2 !text-[11px]"
            disabled={playbackSteps.length === 0}
            onClick={() =>
              stepTo(activeStepIdx === null ? 0 : activeStepIdx - 1)
            }
            title="Passo anterior no canvas"
          >
            <ChevronLeft size={13} />
            Anterior
          </button>
          <span className="px-2 font-mono text-[11px] text-ink-2">
            {activeStepIdx !== null
              ? `Passo ${activeStepIdx + 1} / ${playbackSteps.length}`
              : `${playbackSteps.length} etapas`}
          </span>
          <button
            type="button"
            className="btn btn-ghost !h-6 !px-2 !text-[11px]"
            disabled={playbackSteps.length === 0}
            onClick={() =>
              stepTo(activeStepIdx === null ? 0 : activeStepIdx + 1)
            }
            title="Proximo passo guiado pela camera"
          >
            Proximo
            <ChevronRight size={13} />
          </button>
          {activeStepIdx !== null && (
            <button
              type="button"
              className="btn btn-ghost btn-icon !h-6 !w-6"
              title="Sair do foco passo a passo"
              onClick={() => setActiveStepIdx(null)}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>

        {/* Right: Perspective & Orientation Controls */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <button type="button" className="btn !h-7 !px-2 !text-[11px]" onClick={() => openSearch(true, true)}><Search size={13} /> Buscar por endpoint ou cURL</button>
          {perspective === "flowchart" && (
            <>
              <button
                type="button"
                className="btn !h-7 !px-2 !text-[11px]"
                title="Alternar orientacao do fluxograma"
                onClick={() =>
                  setDirection((d) => (d === "RIGHT" ? "DOWN" : "RIGHT"))
                }
              >
                {direction === "RIGHT" ? (
                  <>
                    <ArrowLeftRight size={13} />
                    Horizontal
                  </>
                ) : (
                  <>
                    <ArrowDownUp size={13} />
                    Vertical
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
                  Expandir tudo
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
            </>
          )}

          <div className="flex min-w-0 flex-wrap rounded-lg border border-line bg-field p-0.5">
            <button
              type="button"
              onClick={() => { setPerspective("flowchart"); setActiveStepIdx(null); }}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                background: perspective === "flowchart" ? "var(--select)" : "transparent",
                color: perspective === "flowchart" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              Fluxograma Espacial
            </button>
            <button
              type="button"
              onClick={() => { setPerspective("sequence"); setActiveStepIdx(null); }}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                background: perspective === "sequence" ? "var(--select)" : "transparent",
                color: perspective === "sequence" ? "var(--ink)" : "var(--ink-2)",
              }}
            >
              Sequencia UML
            </button>
          </div>
        </div>
      </div>

      <details className="shrink-0 border-b border-line bg-field px-4 py-2 text-[11px] text-ink-2">
        <summary className="cursor-pointer">Evidências e limites · chamadas estáticas, sem executar o projeto</summary>
        <div className="max-h-44 space-y-2 overflow-auto py-2">
          <p className="m-0">A sequência segue a ordem das chamadas no código. Condições, despacho por interface e retornos em tempo de execução podem alterar esse caminho.</p>
          {(() => { const items: FlowTreeNode[] = []; const visit = (n: FlowTreeNode) => {items.push(n); n.children.forEach(visit);}; visit(rootTree); return items.map(n => <div key={n.id}>
            {n.limited && <p className="m-0">{n.symbol.name}.{n.method?.name}: expansão interrompida por ciclo ou limite de profundidade ou quantidade de etapas.</p>}
            {n.unresolvedCalls.map((call, i) => <button key={i} className="row block w-full break-all px-2 py-1 text-left font-mono" onClick={() => inspectSymbol(n.symbol.id, n.method?.id)}>{n.symbol.name} · L{call.line} · {call.qualifier ? call.qualifier + "." : ""}{call.methodName}() — destino não confirmado</button>)}
          </div>); })()}
        </div>
      </details>
      {/* Main Split: Collapsible Entrypoint Rail + Spatial Canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1">
          {perspective === "flowchart" ? (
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
                activeStepIdx={activeStepIdx}
                onChangeActiveStep={setActiveStepIdx}
                onWalkStepsReady={setWalkSteps}
              />
            </ReactFlowProvider>
          ) : (
            <VectorSequenceDiagram
              sequence={sequence}
              activeStepIndex={activeStepIdx}
              onPickStep={(i, symId, mName) => {
                setActiveStepIdx(i);
                if (symId) inspectSymbol(symId, mName ?? null);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
