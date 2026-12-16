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
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  Database,
  FileJson2,
  GitFork,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Split,
  Waypoints,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  buildFlowTree,
  buildSequence,
  indexSymbols,
  layerOf,
  listEntryPoints,
  parseParam,
  resolveType,
  simpleType,
  type EntryPoint,
  type FlowTreeNode,
  type Sequence,
} from "../../lib/flowModel";
import { readCssVar, readThemeColor } from "../../lib/palette";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import type { ProjectRecord, SymbolField } from "../../types/grapho";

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

interface FlowEntryData extends Record<string, unknown> {
  protocol: "REST" | "SOAP" | "DIRECT";
  httpMethod: string | null;
  title: string;
  dtoName: string | null;
  dtoFields: SymbolField[];
  otherParams: string[];
  direction: FlowDirection;
  active: boolean;
  hasDtoSymbol: boolean;
  onValidatePayload: () => void;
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
      className="w-[310px] rounded-[20px] transition-shadow"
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
            <span className="chip">Invocacao</span>
          )}
          <span className="font-mono text-[10.5px] font-semibold tracking-wide uppercase text-ink-2">
            Porta de Entrada
          </span>
        </div>
      </div>

      <div className="space-y-2.5 p-3.5">
        <div className="break-words font-mono text-[13px] font-semibold leading-snug text-ink">
          {data.title}
        </div>

        {data.dtoName ? (
          <div className="rounded-xl border border-line bg-field p-2.5">
            <div className="flex items-center justify-between gap-2">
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
            {data.dtoFields.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-line pt-1.5">
                {data.dtoFields.slice(0, 4).map((f) => (
                  <div
                    key={f.name}
                    className="flex items-center justify-between gap-2 font-mono text-[10.5px]"
                  >
                    <span className="break-all text-ink">
                      {f.name}
                      {f.required && (
                        <span style={{ color: "var(--c-orange)" }}> *</span>
                      )}
                    </span>
                    <span className="shrink-0 text-ink-3">{simpleType(f.fieldType)}</span>
                  </div>
                ))}
                {data.dtoFields.length > 4 && (
                  <div className="font-mono text-[10px] text-ink-3">
                    +{data.dtoFields.length - 4} campos no contrato
                  </div>
                )}
              </div>
            )}
            {data.hasDtoSymbol && (
              <button
                type="button"
                className="btn nodrag nopan mt-2 w-full !h-6 !text-[10.5px]"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onValidatePayload();
                }}
              >
                <FileJson2 size={12} style={{ color: "var(--c-amber)" }} />
                Gerar / Validar Massa
              </button>
            )}
          </div>
        ) : data.otherParams.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {data.otherParams.map((p, idx) => (
              <span key={idx} className="chip">
                {p}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-ink-3">Sem payload estruturado de entrada</div>
        )}
      </div>

      <Handle
        type="source"
        position={outPos}
        style={{ width: 9, height: 9, background: c, border: "2px solid var(--island-solid)" }}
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
  variant: "return" | "exception";
  title: string;
  subtitle: string;
  fields: SymbolField[];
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
      className="w-[286px] rounded-[20px] p-3.5"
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
            {isReturn ? "Retorno declarado" : "Exceção identificada"}
          </div>
          <div className="break-words font-mono text-[12.5px] font-semibold text-ink">
            {data.title}
          </div>
        </div>
      </div>
      <div className="mt-1 text-[11px] text-ink-2">{data.subtitle}</div>

      {isReturn && data.fields.length > 0 && (
        <div className="mt-2.5 space-y-1 rounded-xl border border-line bg-field p-2">
          {data.fields.slice(0, 4).map((f) => (
            <div
              key={f.name}
              className="flex items-center justify-between gap-2 font-mono text-[10.5px]"
            >
              <span className="break-all text-ink">{f.name}</span>
              <span className="shrink-0 text-ink-3">{simpleType(f.fieldType)}</span>
            </div>
          ))}
          {data.fields.length > 4 && (
            <div className="font-mono text-[10px] text-ink-3">
              +{data.fields.length - 4} campos no retorno
            </div>
          )}
        </div>
      )}
    </div>
  );
});

const FLOW_NODE_TYPES = {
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

function FlowchartCanvasInner({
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
        ? `${rootMethod.httpMethod} ${rootMethod.routePath ?? "/"}`
        : rootMethod?.soapOperation
        ? rootMethod.soapOperation
        : `${rootTree.symbol.name}.${rootMethod?.name ?? "inicio"}()`);

    const dtoSymbol =
      activeEntry?.bodySymbol ??
      (idx && rootMethod?.parameters[0]
        ? resolveType(idx, parseParam(rootMethod.parameters[0]).type, rootTree.symbol.projectId)
        : null);

    const dtoName =
      activeEntry?.bodyParam?.type ??
      (dtoSymbol ? dtoSymbol.name : null);

    const dtoFields = dtoSymbol?.fields ?? [];
    const otherParams =
      activeEntry?.otherParams.map((p) => `${p.name}: ${simpleType(p.type)}`) ?? [];

    const entryNodeId = "flow-entry-port";
    const entryH = 128 + (dtoName ? 68 + Math.min(4, dtoFields.length) * 20 : 24);
    nodes.push({
      id: entryNodeId,
      type: "flowEntry",
      position: { x: 0, y: 0 },
      w: 310,
      h: entryH,
      data: {
        protocol,
        httpMethod: rootMethod?.httpMethod ?? null,
        title: entryTitle,
        dtoName,
        dtoFields,
        otherParams,
        direction,
        active: false,
        hasDtoSymbol: !!dtoSymbol,
        onValidatePayload: () => {
          if (dtoSymbol) {
            selectSymbol(dtoSymbol.id);
            setInspectorTab("payload-studio");
            setRightPanelOpen(true);
          } else {
            focusSymbolInTab(rootTree.symbol.id, "entrypoints", rootMethod?.name ?? null);
          }
        },
      },
    });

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
            .map((raw) => {
              const p = parseParam(raw);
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
        ? resolveType(idx, returnType, rootTree.symbol.projectId)
        : null);
    const respFields = responseSymbol?.fields ?? [];
    const outId = "flow-return-outcome";
    nodes.push({
      id: outId,
      type: "flowOutcome",
      position: { x: 0, y: 0 },
      w: 286,
      h: 112 + (respFields.length > 0 ? 28 + Math.min(4, respFields.length) * 20 : 0),
      data: {
        variant: "return",
        title: returnType === "void" ? "Retorno declarado: void" : simpleType(returnType),
        subtitle: responseSymbol
          ? `Tipo de retorno associado a ${respFields.length} campo(s); execução não verificada`
          : "Tipo declarado; resultado em execução não verificado",
        fields: respFields,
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

    return { nodes, edges, walkSteps };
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
  useEffect(() => {
    let cancelled = false;

    const runLayout = async () => {
      const graph = {
        id: "execution-flow-root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.direction": direction,
          "elk.layered.spacing.nodeNodeBetweenLayers": direction === "RIGHT" ? "175" : "135",
          "elk.spacing.nodeNode": "78",
          "elk.layered.spacing.edgeNodeBetweenLayers": "48",
          "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
          "elk.padding": "[top=48,left=48,bottom=48,right=48]",
        },
        children: rawGraph.nodes.map((n) => ({
          id: n.id,
          width: n.w,
          height: n.h,
        })),
        edges: rawGraph.edges.map((e) => ({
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
        rawGraph.nodes.map((n) => ({
          ...n,
          position: posMap.get(n.id) ?? { x: 0, y: 0 },
        }))
      );
      const routed = new Map((laidOut.edges ?? []).map(edge => [edge.id, edge]));
      setLayoutEdges(rawGraph.edges.map(edge => {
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
  }, [rawGraph, direction]);

  // Fit view when root flow changes
  useEffect(() => {
    if (layoutNodes.length === 0) return;
    if (activeStepIdx !== null) return;
    const t = setTimeout(() => {
      fitView({ padding: 0.14, minZoom: 0.75, maxZoom: 1, duration: 280 });
    }, 50);
    return () => clearTimeout(t);
  }, [layoutNodes, activeStepIdx, fitView]);

  // Smoothly pan camera to active step during Step-by-Step player navigation
  useEffect(() => {
    if (activeStepIdx === null) return;
    const step = rawGraph.walkSteps[activeStepIdx];
    if (!step) return;
    const targetNode = layoutNodes.find((n) => n.id === step.nodeId) as
      | (Node & { w?: number; h?: number })
      | undefined;
    if (!targetNode) return;
    const cx = targetNode.position.x + (targetNode.w ?? 340) / 2;
    const cy = targetNode.position.y + (targetNode.h ?? 210) / 2;
    setCenter(cx, cy, { zoom: 0.96, duration: 320 });
  }, [activeStepIdx, layoutNodes, rawGraph.walkSteps, setCenter]);

  const dotColor = readCssVar("canvas-dot", "rgba(255,255,255,0.08)");

  return (
    <ReactFlow
      edgeTypes={ROUTED_EDGE_TYPES}
      nodes={layoutNodes}
      edges={layoutEdges}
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
  pickerOpen: boolean;
  epFilter: string;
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
  const selectSymbol = useWorkspaceStore((s) => s.selectSymbol);

  const inspectSymbol = useWorkspaceStore((s) => s.inspectSymbol);

  const saved = savedFlowViews.get(viewKey);
  const [pickerOpen, setPickerOpen] = useState(saved?.pickerOpen ?? true);
  const [epFilter, setEpFilter] = useState(saved?.epFilter ?? "");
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
          ep.method.name === rootTree.method?.name
      ) ?? null
    );
  }, [entryPoints, rootTree]);

  useEffect(() => {
    if (!saved && rootTree) setCollapsedIds(new Set(rootTree.children.filter(n => n.children.length > 0).map(n => n.id)));
  }, [viewKey]);

  useEffect(() => {
    savedFlowViews.set(viewKey, { pickerOpen, epFilter, perspective, direction, collapsedIds: [...collapsedIds], activeStepIdx });
    if (savedFlowViews.size > 50) savedFlowViews.delete(savedFlowViews.keys().next().value!);
  }, [viewKey, pickerOpen, epFilter, perspective, direction, collapsedIds, activeStepIdx]);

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

  const filteredEntries = useMemo(() => {
    const q = epFilter.trim().toLowerCase();
    if (!q) return entryPoints;
    return entryPoints.filter(
      (ep) =>
        ep.title.toLowerCase().includes(q) ||
        ep.symbol.name.toLowerCase().includes(q) ||
        ep.method.name.toLowerCase().includes(q)
    );
  }, [entryPoints, epFilter]);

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
          Adicione ao menos um projeto ao ambiente para explorar fluxos de execucao ponta a ponta.
        </p>
      </div>
    );
  }

  const rootSymbol = rootTree.symbol;
  const selectableMethods = rootSymbol.methods;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Canvas Command Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-island-2/70 px-3.5 py-2 select-none">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            className="btn btn-ghost btn-icon !h-7 !w-7"
            title={pickerOpen ? "Recolher seletor de fluxos" : "Abrir seletor de fluxos"}
            onClick={() => setPickerOpen(!pickerOpen)}
          >
            {pickerOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </button>

          <SymbolIcon kind={rootSymbol.kind} size={18} />
          <span className="truncate text-[13px] font-semibold text-ink">
            {rootSymbol.name}
          </span>

          {selectableMethods.length > 0 && (
            <select
              aria-label="Selecionar metodo do fluxo"
              className="input !h-7 !w-auto max-w-[230px] !py-0 font-mono !text-[11.5px]"
              value={rootTree.method?.name ?? ""}
              onChange={(e) => selectSymbol(rootSymbol.id, e.target.value)}
            >
              {selectableMethods.map((m) => (
                <option key={m.id} value={m.name}>
                  {m.httpMethod
                    ? `[${m.httpMethod}] ${m.name}()`
                    : m.soapOperation
                    ? `[SOAP] ${m.name}()`
                    : `${m.name}()`}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Center: Step-by-Step Camera Player */}
        <div className="flex items-center gap-1 rounded-xl border border-line bg-field px-1.5 py-0.5">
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
        <div className="flex items-center gap-1.5">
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

          <div className="flex rounded-lg border border-line bg-field p-0.5">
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
            {n.unresolvedCalls.map((call, i) => <button key={i} className="row block w-full break-all px-2 py-1 text-left font-mono" onClick={() => inspectSymbol(n.symbol.id, n.method?.name)}>{n.symbol.name} · L{call.line} · {call.qualifier ? call.qualifier + "." : ""}{call.methodName}() — destino não confirmado</button>)}
          </div>); })()}
        </div>
      </details>
      {/* Main Split: Collapsible Entrypoint Rail + Spatial Canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {pickerOpen && (
          <aside className="flex w-[256px] shrink-0 flex-col border-r border-line bg-island-solid/75">
            <div className="border-b border-line p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="panel-title flex items-center gap-1.5">
                  <Waypoints size={13} style={{ color: "var(--c-jade)" }} />
                  Portas de Entrada ({entryPoints.length})
                </span>
              </div>
              <div className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
                />
                <input
                  type="search"
                  className="input !h-7 !text-[11.5px]"
                  style={{ paddingLeft: 28 }}
                  placeholder="Filtrar endpoint..."
                  value={epFilter}
                  onChange={(e) => setEpFilter(e.target.value)}
                />
              </div>
            </div>

            <div className="flex-1 space-y-1 overflow-y-auto p-2">
              {filteredEntries.length === 0 ? (
                <div className="p-3 text-[11.5px] text-ink-3">
                  Nenhum endpoint encontrado. Voce tambem pode selecionar qualquer classe na barra lateral.
                </div>
              ) : (
                filteredEntries.map((ep) => {
                  const selected =
                    ep.symbol.id === rootSymbol.id &&
                    ep.method.name === rootTree.method?.name;
                  const vColor =
                    ep.protocol === "REST"
                      ? `var(--c-${verbAccent(ep.method.httpMethod)})`
                      : "var(--c-sky)";

                  return (
                    <button
                      key={ep.key}
                      type="button"
                      onClick={() => selectSymbol(ep.symbol.id, ep.method.name)}
                      className="w-full cursor-pointer rounded-xl border p-2 text-left transition-colors"
                      style={{
                        background: selected ? "var(--select)" : "var(--field)",
                        borderColor: selected ? vColor : "var(--line)",
                      }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold"
                          style={{
                            color: vColor,
                            background: `color-mix(in srgb, ${vColor} 16%, transparent)`,
                          }}
                        >
                          {ep.protocol === "REST"
                            ? ep.method.httpMethod ?? "HTTP"
                            : "SOAP"}
                        </span>
                        <span className="truncate font-mono text-[10.5px] text-ink-3">
                          {ep.symbol.projectName}
                        </span>
                      </div>
                      <div className="mt-1 break-words font-mono text-[11.5px] font-semibold text-ink">
                        {ep.protocol === "REST"
                          ? ep.method.routePath ?? ep.title
                          : ep.title}
                      </div>
                      <div className="mt-0.5 truncate text-[10.5px] text-ink-3">
                        {ep.symbol.name}.{ep.method.name}()
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        <div className="relative min-w-0 flex-1">
          {perspective === "flowchart" ? (
            <ReactFlowProvider>
              <FlowchartCanvasInner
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
