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
  ArrowDownUp,
  ArrowLeftRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  GitFork,
  Maximize2,
  RotateCcw,
  Search,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import {
  buildFlowTree,
  buildFieldTree,
  connectControlFlow,
  enumEntries,
  type EnumEntry,
  fieldsWithNestedEnums,
  flowCallText,
  flowMethodEvents,
  isDeclaredThrow,
  enumValuesForType,
  indexSymbols,
  listEntryPoints,
  visibleControlFlow,
  parseParam,
  resolveType,
  type EntryPoint,
  type FieldNode,
  type FlowTreeNode,
} from "../../lib/flowModel";
import { diagramColor, diagramSymbolColor, readCssVar, readDiagramColor } from "../../lib/palette";
import { LanguageIcon, TechIconOnly } from "../icons/LanguageIcon";
import { SymbolIcon } from "../icons/SymbolIcon";
import { DiagramIcon } from "../icons/DiagramIcon";
import { DiagramLegend } from "../shared/DiagramLegend";
import { useMeasuredSizes, withMeasuredSizes } from "../../lib/useMeasuredSizes";
import { placeFlowEnum } from "../../lib/flowEnumPlacement";
import type { MethodSummary, ProjectRecord, SymbolRecord } from "../../types/grapho";

const elk = new ELK();
const FLOW_ENTRY_ID = "flow-entry-port";
const FLOW_EXIT_ID = "flow-return-outcome";

type FlowDirection = "RIGHT" | "DOWN";

/* ============================================================================
   1. CUSTOM SPATIAL NODES FOR THE EXECUTION FLOWCHART CANVAS
   ============================================================================ */

type FlowDataField = Pick<FieldNode, "name" | "type" | "required" | "enumDeclaredValues" | "enumEvidence"> & {
  children?: FlowDataField[];
  source?: string;
};

function dataFieldsHeight(fields: FlowDataField[]) {
  return Math.min(fields.length, 4) * 22 + (fields.length > 4 ? 24 : 0);
}

function NodeDisclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="flow-node-disclosure nodrag nopan min-w-0" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary onClick={event => event.stopPropagation()}>
      <ChevronRight size={13} className="shrink-0" /> {label}
    </summary>
    {open && children}
  </details>;
}

function FlowDataFields({ fields, preview = 4 }: { fields: FlowDataField[]; preview?: number }) {
  const hiddenCount = fields.length - preview;
  return <div className="divide-y divide-line">
    {fields.slice(0, preview).map((field, index) => <div key={`${field.name}:${index}`} className="min-w-0 py-1 font-mono text-[11px] [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-ink">{field.name}{field.required && <span className="text-[var(--diagram-field)]" title="Obrigatório"> *</span>}
          {field.source && <small className="block font-sans text-[10px] text-ink-2">{field.source}</small>}
        </span>
        <span className="min-w-0 max-w-[70%] shrink-0 text-right text-ink-2">{field.type}
          {field.enumDeclaredValues && <small className="block font-sans text-[10px] text-[var(--diagram-enum)]">
            {field.enumEvidence === "name" ? "Possível enum" : "Enum vinculado"}
          </small>}
        </span>
      </div>
      {!!field.children?.length && <NodeDisclosure label={`${field.children.length} ${field.children.length === 1 ? "campo interno" : "campos internos"}`}>
        <div className="border-l border-line pl-2"><FlowDataFields fields={field.children} /></div>
      </NodeDisclosure>}
    </div>)}
    {hiddenCount > 0 && <NodeDisclosure label={`Mais ${hiddenCount} ${hiddenCount === 1 ? "campo" : "campos"}`}>
      <FlowDataFields fields={fields.slice(preview)} preview={hiddenCount} />
    </NodeDisclosure>}
  </div>;
}

interface FlowEntryData extends Record<string, unknown> {
  enumCount?: number;
  protocol: "REST" | "SOAP" | "DIRECT";
  httpMethod: string | null;
  title: string;
  dtoParam: string | null;
  dtoName: string | null;
  dtoFields: FlowDataField[];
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
      style={{ background: "var(--island-solid)", borderColor: "var(--diagram-enum)", color: "var(--diagram-enum)", boxShadow: "var(--shadow-island)" }}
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
  const c = diagramColor("entry");
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[310px] rounded-[20px] transition-shadow [overflow-wrap:anywhere]"
      style={{
        background: "var(--island-solid)",
        border: `2px solid ${data.active ? c : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`}`,
        boxShadow: data.active
          ? "var(--shadow-pop)"
          : "var(--shadow-island)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 rounded-t-[18px] px-3.5 py-2.5"
        style={{
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex items-center gap-2">
          {data.protocol === "REST" ? (
            <span
              className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-bold"
              style={{
                background: `color-mix(in srgb, ${c} var(--diagram-glyph-strength), var(--island-solid))`,
                color: c,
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
          <span className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tracking-wide uppercase text-ink-2">
            <DiagramIcon role="entry" size={13} /> Início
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
                className="flex items-center gap-1 font-mono text-[11px] font-semibold"
                style={{ color: data.hasDtoSymbol ? diagramColor("object") : "var(--ink)" }}
              >
                {data.hasDtoSymbol && <DiagramIcon role="object" size={13} />}
                {data.dtoParam ? `${data.dtoParam}: ${data.dtoName}` : data.dtoName}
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
                <DiagramIcon role="object" size={13} />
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
  callExpression?: string;
  missingResult?: string;
  argumentsPassed: { expression: string; parameter?: string; type?: string }[];
  returnType: string | null;
  tree: FlowTreeNode;
  hasFlow: boolean;
  collapsed: boolean;
  direction: FlowDirection;
  active: boolean;
  onToggleCollapse: () => void;
  onOpenCode: () => void;
  onOpenLine: (line: number) => void;
}

function SourceLine({ line, onOpen }: { line: number; onOpen: (line: number) => void }) {
  return <button type="button" className="btn btn-ghost nodrag nopan shrink-0 !h-6 !px-1.5 !text-[10px]"
    onClick={event => { event.stopPropagation(); onOpen(line); }}>
    <Code2 size={12} /> Linha {line}
  </button>;
}

function OperationEvents({ node, onOpenLine }: { node: FlowTreeNode; onOpenLine: (line: number) => void }) {
  const events = useMemo(() => flowMethodEvents(node), [node]);
  const [visible, setVisible] = useState(25);
  const declarations = node.throws.filter(isDeclaredThrow);
  if (!events.length && !declarations.length) return null;
  return <NodeDisclosure label={events.length ? `Eventos no código (${events.length})` : "Exceções declaradas"}>
    <div className="nowheel max-h-[290px] overflow-auto rounded-lg border border-line bg-field p-2">
      {events.length > 0 && <p className="m-0 pb-1 text-[10.5px] text-ink-2">Ordem no código · análise estática</p>}
      <ol className="m-0 list-none divide-y divide-line p-0">
        {events.slice(0, visible).map((event, i) => {
          const label = event.kind === "condition" ? (event.condition.kind === "if_statement" ? "Se" : "Condição")
            : event.kind === "call" ? (event.call.callKind === "method_ref" ? "Referência" : "Chamada")
            : event.kind === "sql" ? "SQL" : event.kind === "throw" ? "Lança" : "Retorna";
          const value = event.kind === "condition" ? event.condition.text
            : event.kind === "call" ? flowCallText(event.call)
            : event.kind === "sql" ? event.text : event.kind === "throw" ? event.exception.exceptionType : event.outcome.expression ?? "Sem valor";
          const guard = event.kind === "call" ? event.call.condition : event.kind === "throw" ? event.exception.condition
            : event.kind === "return" ? event.outcome.condition : null;
          return <li key={`${event.kind}:${event.line}:${i}`} className="flex items-start justify-between gap-1.5 py-1.5">
            <div className="min-w-0 space-y-0.5 text-[10.5px] text-ink-2 [overflow-wrap:anywhere]">
              <strong className="font-semibold">{label}</strong> <code className="text-ink">{value}</code>
              {guard && <div>Quando <code>{guard}</code></div>}
              {event.kind === "call" && event.unresolved && <div>{event.targets.length ? "Despacho com destino possível" : "Destino não identificado"}</div>}
            </div>
            <SourceLine line={event.line} onOpen={onOpenLine} />
          </li>;
        })}
      </ol>
      {visible < events.length && <button type="button" className="btn nodrag nopan !h-6 !text-[10.5px]" onClick={event => {
        event.stopPropagation();
        setVisible(count => count + 25);
      }}>Mostrar mais eventos</button>}
      {declarations.length > 0 && <p className="m-0 pt-1 text-[10.5px] text-ink-2">Declaradas na assinatura <code>{declarations.map(site => site.exceptionType).join(", ")}</code></p>}
    </div>
  </NodeDisclosure>;
}

const FlowOperationNode = memo(function FlowOperationNode({
  data,
}: NodeProps<Node<FlowOperationData, "flowOperation">>) {
  const c = diagramColor(data.methodName ? "method" : diagramSymbolColor(data.symbolKind, data.stereotype));
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[348px] rounded-2xl transition-shadow [overflow-wrap:anywhere]"
      style={{
        background: "var(--island-solid)",
        border: `1.5px solid ${data.active ? c : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`}`,
        boxShadow: data.active
          ? "var(--shadow-pop)"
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
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="flex min-w-0 items-start gap-2">
          <span
            className="mt-0.5 inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded-md px-1.5 font-mono text-[10.5px] font-bold"
            style={{
              background: `color-mix(in srgb, ${c} var(--diagram-glyph-strength), var(--island-solid))`,
              color: c,
              border: `1px solid color-mix(in srgb, ${c} 45%, transparent)`,
            }}
          >
            #{data.stepNumber}
          </span>
          <SymbolIcon kind={data.symbolKind} stereotype={data.stereotype} size={18} />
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
            <span className="max-w-[60%] text-right font-mono text-[10.5px] text-ink-2">
              {data.returnType}
            </span>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-line bg-field px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
          {data.methodName && <DiagramIcon role="method" size={14} />}
          <span className="break-words">{data.signature}</span>
        </div>

        {data.missingResult && <div className="text-[10.5px] text-ink-2">
          Sem resultado <code className="text-[var(--diagram-failure)]">{data.missingResult}</code>
        </div>}
        {data.argumentsPassed.length > 0 && <NodeDisclosure label={`Argumentos passados (${data.argumentsPassed.length})`}>
          <dl className="m-0 divide-y divide-line rounded-lg border border-line bg-field px-2">
            {data.argumentsPassed.map((argument, i) => <div key={i} className="grid grid-cols-2 gap-2 py-1.5 font-mono text-[10.5px]">
              <dt className="min-w-0 text-ink"><code>{argument.expression}</code></dt>
              {argument.parameter && <dd className="m-0 min-w-0 text-ink-2">{argument.parameter}: {argument.type}</dd>}
            </div>)}
          </dl>
        </NodeDisclosure>}
        <OperationEvents node={data.tree} onOpenLine={data.onOpenLine} />

        {data.callExpression && <div className="text-[10.5px] text-ink-2">
          No chamador <code className="text-ink">{data.callExpression}</code>
        </div>}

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

          {data.hasFlow && (
            <button
              type="button"
              className="btn nodrag nopan !h-6 !px-2 !text-[11px]"
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleCollapse();
              }}
              style={{
                borderColor: `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`,
              }}
            >
              {data.collapsed ? (
                <>
                  <ChevronRight size={12} style={{ color: c }} />
                  Abrir etapas
                </>
              ) : (
                <>
                  <ChevronDown size={12} style={{ color: c }} />
                  Recolher etapas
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
  onOpenCode: () => void;
}

const FlowExternalNode = memo(function FlowExternalNode({
  data,
}: NodeProps<Node<FlowExternalData, "flowExternal">>) {
  const c = diagramColor("integration");
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[332px] rounded-2xl transition-shadow"
      style={{
        background: "var(--island-solid)",
        border: `2px solid ${data.active ? c : `color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`}`,
        boxShadow: data.active
          ? "var(--shadow-pop)"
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
          background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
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
        <DiagramIcon role="integration" size={15} />
      </div>

      <div className="space-y-2 p-3.5">
        <div className="break-words text-[13px] font-semibold text-ink">
          {data.className}
        </div>
        <div className="rounded-xl border border-line bg-field px-3 py-2 font-mono text-[11.5px] text-ink">
          <span className="break-words">{data.methodSignature}</span>
        </div>
        {data.programLiteral && (
          <div
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
            style={{
              background: `color-mix(in srgb, ${c} var(--diagram-surface-strength), var(--island-solid))`,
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
  line: number;
  active?: boolean;
  onOpenLine: (line: number) => void;
  direction: FlowDirection;
}

const FlowConditionNode = memo(function FlowConditionNode({
  data,
}: NodeProps<Node<FlowConditionData, "flowCondition">>) {
  const c = "var(--diagram-decision)";
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;

  return (
    <div
      className="w-[286px] rounded-xl border bg-island-solid p-3"
      style={{
        borderColor: data.active ? c : "color-mix(in srgb, var(--diagram-decision) var(--diagram-border-strength), var(--line-strong))",
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
        <span
          className="inline-flex h-6 w-6 shrink-0 rotate-45 items-center justify-center rounded-[5px]"
          style={{
            background: "color-mix(in srgb, var(--diagram-decision) var(--diagram-glyph-strength), var(--island-solid))",
            border: "1px solid color-mix(in srgb, var(--diagram-decision) var(--diagram-border-strength), var(--line-strong))",
            color: c,
          }}
        >
          <span className="-rotate-45"><DiagramIcon role="decision" size={14} /></span>
        </span>
          <span className="text-[12px] font-semibold text-ink">Decisão</span>
        </div>
        <SourceLine line={data.line} onOpen={data.onOpenLine} />
      </div>

      <div className="mt-2 rounded-lg border border-line bg-field px-2.5 py-1.5 font-mono text-[11px] text-ink [overflow-wrap:anywhere]">
        {data.condition}
      </div>
      <Handle
        type="source"
        position={outPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
    </div>
  );
});

interface FlowActionData extends Record<string, unknown> {
  variant: "call" | "return" | "throw";
  label: string;
  text?: string;
  missingResult?: string;
  line?: number;
  active?: boolean;
  connect?: boolean;
  direction: FlowDirection;
  onOpenLine?: (line: number) => void;
}

const FlowActionNode = memo(function FlowActionNode({
  data,
}: NodeProps<Node<FlowActionData, "flowAction">>) {
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;
  const outPos = data.direction === "RIGHT" ? Position.Right : Position.Bottom;
  const role = data.variant === "throw" ? "failure" : data.variant === "return" ? "exit" : "method";
  const accent = diagramColor(role);
  const handleStyle = { width: 8, height: 8, background: accent, border: "2px solid var(--island-solid)" };
  return <div className="w-[258px] rounded-xl border bg-island-solid px-3 py-2 [overflow-wrap:anywhere]"
    style={{ borderColor: data.active ? accent : "var(--line-strong)", boxShadow: "var(--shadow-island)" }}>
    <Handle type="target" position={inPos} style={handleStyle} />
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: accent }}>
        <DiagramIcon role={role} size={14} /> {data.label}
      </span>
      {data.line && data.onOpenLine && <SourceLine line={data.line} onOpen={data.onOpenLine} />}
    </div>
    {data.text && <code className="block text-[11px] leading-relaxed text-ink">{data.text}</code>}
    {data.missingResult && <div className="mt-1 text-[10.5px] text-ink-2">Sem resultado <code className="text-[var(--diagram-failure)]">{data.missingResult}</code></div>}
    {data.connect !== false && <Handle type="source" position={outPos} style={handleStyle} />}
  </div>;
});

interface FlowOutcomeData extends Record<string, unknown> {
  enumCount?: number;
  variant: "return" | "exception";
  title: string;
  subtitle: string;
  fields: FlowDataField[];
  modelName?: string;
  returnSites?: MethodSummary["returnSites"];
  onOpenLine?: (line: number) => void;
  direction: FlowDirection;
}

const FlowOutcomeNode = memo(function FlowOutcomeNode({
  id, data,
}: NodeProps<Node<FlowOutcomeData, "flowOutcome">>) {
  const isReturn = data.variant === "return";
  const c = diagramColor(isReturn ? "exit" : "failure");
  const inPos = data.direction === "RIGHT" ? Position.Left : Position.Top;

  return (
    <div
      className="w-[286px] rounded-[20px] p-3.5 [overflow-wrap:anywhere]"
      style={{
        background: "var(--island-solid)",
        border: `${isReturn ? "2px solid" : "1.5px dashed"} color-mix(in srgb, ${c} var(--diagram-border-strength), var(--line-strong))`,
        boxShadow: "var(--shadow-island)",
      }}
    >
      <Handle
        type="target"
        position={inPos}
        style={{ width: 8, height: 8, background: c, border: "2px solid var(--island-solid)" }}
      />
      <div className="flex items-center gap-2">
        <DiagramIcon role={isReturn ? "exit" : "failure"} size={17} />
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider" style={{ color: c }}>
            {isReturn ? "Saída" : "Exceção lançada"}
          </div>
          <div className="break-words font-mono text-[12.5px] font-semibold text-ink">
            {data.title}
          </div>
        </div>
      </div>
      <div className="mt-1 text-[11px] text-ink-2">{data.subtitle}</div>

      {isReturn && data.fields.length > 0 && (
        <div className="mt-2.5 space-y-1 rounded-xl border border-line bg-field p-2">
          <div className="flex items-center gap-1 text-[10.5px] font-semibold text-ink-2">
            {data.modelName && <DiagramIcon role="object" size={13} />}
            <span>
            {data.modelName && data.modelName !== data.title
              ? <>Campos de <code className="text-ink">{data.modelName}</code></>
              : "Campos do retorno"}
            </span>
          </div>
          <FlowDataFields fields={data.fields} />
        </div>
      )}
      {!!data.returnSites?.length && <div className="mt-2">
        <NodeDisclosure label={`Retornos no código (${data.returnSites.length})`}>
          <ol className="nowheel m-0 max-h-[260px] list-none divide-y divide-line overflow-auto rounded-lg border border-line bg-field px-2">
            {data.returnSites.map((site, i) => <li key={i} className="flex items-start justify-between gap-1.5 py-1.5 text-[10.5px] text-ink-2">
              <div className="min-w-0">
                <code className="text-ink">{site.expression ?? "Sem valor"}</code>
                {site.condition && <div>Quando <code>{site.condition}</code></div>}
              </div>
              {data.onOpenLine && <SourceLine line={site.line} onOpen={data.onOpenLine} />}
            </li>)}
          </ol>
        </NodeDisclosure>
      </div>}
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
      style={{ width: FLOW_ENUM_WIDTH, borderColor: "var(--diagram-enum)", boxShadow: "var(--shadow-island)" }}>
      <div className="text-[10px] font-semibold uppercase text-[var(--diagram-enum)]">Enum · tipo da {data.side}</div>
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
              style={{ background: "color-mix(in srgb, var(--diagram-enum) var(--diagram-glyph-strength), var(--island-solid))" }}>{value.code ?? "—"}</span>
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
  flowAction: FlowActionNode,
  flowOutcome: FlowOutcomeNode,
};

const flowViewports = new Map<string, Viewport>();
type FlowLayoutNode = Node & { w: number; h: number };
type FlowLayout = { direction: FlowDirection; nodes: FlowLayoutNode[]; edges: Edge[] };
type WalkableStep = { nodeId: string; symbolId: string; methodName: string | null; label: string; line?: number };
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
        <line x1={placement.from.x} y1={placement.from.y} x2={placement.to.x} y2={placement.to.y} stroke="var(--diagram-enum)" strokeWidth={1.85} strokeDasharray="6 4" />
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

    const linkColor = readDiagramColor("link");
    const entryColor = readDiagramColor("entry");
    const exitColor = readDiagramColor("exit");
    const failureColor = readDiagramColor("failure");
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
    const shape = (symbol: SymbolRecord | null) => idx && symbol && symbol.kind !== "Enum" ? buildFieldTree(idx, symbol, 6) : [];
    const dtoFields = shape(dtoSymbol);
    const sourceLabels = { path: "Caminho", query: "Consulta", header: "Cabeçalho", cookie: "Cookie", body: "Argumento" };
    const otherParams = (activeEntry?.otherParams ?? rootMethod?.parameters.map((raw, index) => parseParam(raw, rootMethod.typedParameters?.[index])) ?? []);
    const paramModels = otherParams.map(parameter => ({
      parameter,
      symbol: idx ? resolveType(idx, parameter.type, rootTree.symbol) : null,
    }));
    const paramFields = paramModels.map(({ parameter, symbol }) => ({
      name: parameter.name,
      source: activeEntry ? sourceLabels[parameter.source] : undefined,
      type: parameter.type,
      required: false,
      enumDeclaredValues: enumValuesForType(parameter.type, rootTree.symbol, symbol),
      children: shape(symbol),
    }));
    const enumUses = (fields: FieldNode[], prefix = "") => fieldsWithNestedEnums(fields).flatMap(field =>
      field.enumSymbol ? [{ symbol: field.enumSymbol, use: `${prefix}${field.name}`, lookup: field.enumLookup }] : []
    );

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

    const entryNodeId = FLOW_ENTRY_ID;
    const entryH = 128 + (dtoName ? 68 + dataFieldsHeight(dtoFields) : 0)
      + (paramFields.length ? 44 + dataFieldsHeight(paramFields) : 0);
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
        dtoParam: activeEntry?.bodyParam?.name ?? null,
        dtoName,
        dtoFields,
        otherParams: paramFields,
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
      ...enumUses(dtoFields),
      ...paramModels.flatMap(({ parameter, symbol }, index) => [
        ...(symbol && paramFields[index].enumDeclaredValues ? [{ symbol, use: parameter.name }] : []),
        ...enumUses(paramFields[index].children, `${parameter.name}.`),
      ]),
    ]);

    let stepCounter = 0;
    const failureNodes = new Set<string>();
    const branchLabels = { yes: "Sim", no: "Não" };
    const traverse = (tNode: FlowTreeNode, options: { inlineEntry?: string; missingResult?: string } = {}) => {
      if (!options.inlineEntry) stepCounter += 1;
      const currentStepNumber = stepCounter;
      const canvasId = options.inlineEntry ?? `step::${tNode.id}`;
      const sym = tNode.symbol;
      const m = tNode.method;
      const proj = projectsById.get(sym.projectId);
      if (!options.inlineEntry) walkSteps.push({
        nodeId: canvasId,
        symbolId: sym.id,
        methodName: m?.id ?? null,
        label: `${sym.name}.${m?.name ?? ""}()`,
      });

      const isRoot = tNode === rootTree || !!options.inlineEntry;
      const instructions = visibleControlFlow(tNode, idx);
      const isCollapsed = !isRoot && collapsedIds.has(tNode.id);
      const hasFlow = instructions.some(instruction => instruction.kind !== "inspect" && instruction.kind !== "return");

      const parameters = m?.parameters.map((raw, i) => parseParam(raw, m.typedParameters?.[i])) ?? [];
      const formattedParams = parameters.map(p => p.name ? `${p.name}: ${p.type}` : p.type).join(", ");
      const argumentsPassed = (tNode.callSite?.arguments ?? []).map((expression, i) => {
        const last = parameters.at(-1);
        const parameter = parameters[i] ?? (last?.type.includes("...") || m?.parameters.at(-1)?.includes("...") ? last : undefined);
        return { expression, parameter: parameter?.name, type: parameter?.type };
      });
      const signature = m
        ? `${m.name}(${formattedParams})`
        : `${sym.name}`;

      if (!options.inlineEntry && sym.stereotype === "CICS") {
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
            onOpenCode: () => openCodeFor(sym.id, m?.id ?? null),
          },
        });
      } else if (!options.inlineEntry) {
        const sigLines = Math.max(1, Math.ceil(signature.length / 36));
        const opH = 196 + sigLines * 18 + (tNode.callSite ? 40 : 0);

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
            callExpression: tNode.callSite ? flowCallText(tNode.callSite) : undefined,
            missingResult: options.missingResult,
            argumentsPassed,
            returnType: m?.returnType ?? null,
            tree: tNode,
            hasFlow: !isRoot && hasFlow,
            collapsed: isCollapsed,
            direction,
            active: false,
            onToggleCollapse: () => onToggleCollapse(tNode.id),
            onOpenCode: () => openCodeFor(sym.id, m?.id ?? null),
            onOpenLine: (line: number) => openCodeFor(sym.id, m?.id ?? null, line),
          },
        });

      }

      if (isCollapsed || !m) return canvasId;
      const graph = connectControlFlow(canvasId, instructions, !m.controlFlow);
      const canvasIds = new Map<string, string>();
      const candidateTargets = new Set<string>();
      const unresolvedCalls = new Set(tNode.unresolvedCalls);
      const onOpenLine = (line: number) => openCodeFor(sym.id, m.id, line);
      const targetsByCall = new Map<MethodSummary["calls"][number], FlowTreeNode[]>();
      for (const child of tNode.children) {
        if (!child.callSite) continue;
        const targets = targetsByCall.get(child.callSite) ?? [];
        targets.push(child);
        targetsByCall.set(child.callSite, targets);
      }

      const addAction = (id: string, data: Omit<FlowActionData, "direction">) => {
        nodes.push({
          id, type: "flowAction", position: { x: 0, y: 0 }, w: 258,
          h: 54 + Math.ceil(String(data.text ?? "").length / 32) * 14,
          data: { ...data, direction, onOpenLine },
        });
        if (data.variant === "call" && typeof data.line === "number") {
          walkSteps.push({ nodeId: id, symbolId: sym.id, methodName: m.id, label: String(data.label), line: data.line });
        }
      };

      for (const { id, instruction } of graph.nodes) {
        switch (instruction.kind) {
          case "decision":
            nodes.push({
              id, type: "flowCondition", position: { x: 0, y: 0 }, w: 286,
              h: 65 + Math.ceil(instruction.condition.length / 34) * 16,
              data: { condition: instruction.condition, line: instruction.line, onOpenLine, direction },
            });
            walkSteps.push({ nodeId: id, symbolId: sym.id, methodName: m.id, label: "Decisão", line: instruction.line });
            break;
          case "call": {
            const call = m.calls[instruction.index];
            if (!call) break;
            const candidates = targetsByCall.get(call) ?? [];
            const chainedFailure = m.calls.find(site => site.methodName === "orElseThrow"
              && site.chainedFrom === flowCallText(call) && site.line >= call.line);
            const missingResult = chainedFailure
              ? chainedFailure.arguments?.[0]?.replace(/^\s*\(\)\s*->\s*/, "") || "Lança exceção" : undefined;
            if (candidates.length === 1) {
              canvasIds.set(id, traverse(candidates[0], { missingResult }));
              if (unresolvedCalls.has(call)) candidateTargets.add(id);
            } else {
              addAction(id, {
                variant: "call", label: call.callKind === "method_ref" ? "Referência a método" : "Chamada",
                text: flowCallText(call), line: call.line, missingResult,
              });
              for (const candidate of candidates) {
                const target = traverse(candidate);
                edges.push(makeEdge(`candidate::${id}->${target}`, id, target, linkColor, "Destino candidato", true));
              }
            }
            break;
          }
          case "throw": {
            const site = m.throws[instruction.index];
            if (!site) break;
            failureNodes.add(id);
            addAction(id, { variant: "throw", label: "Lança exceção", text: site.exceptionType, line: site.line, connect: false });
            break;
          }
        }
      }

      for (const wire of graph.edges) {
        const source = canvasIds.get(wire.source) ?? wire.source;
        const target = canvasIds.get(wire.target) ?? wire.target;
        const candidate = candidateTargets.has(wire.target);
        const branchLabel = wire.label ? branchLabels[wire.label] : undefined;
        const label = candidate ? [branchLabel, "Destino candidato"].filter(Boolean).join(" · ")
          : branchLabel ?? (wire.source === canvasId && !isRoot ? "Subfluxo" : undefined);
        const color = failureNodes.has(target) ? failureColor : source === entryNodeId ? entryColor : linkColor;
        const edge = makeEdge(`control::${wire.source}->${wire.target}::${wire.label ?? ""}`,
          source, target, color, label, candidate || (wire.uncertain && !wire.label));
        if (wire.label) {
          edge.style = { ...edge.style, strokeWidth: 2.5 };
          edge.labelBgStyle = { ...edge.labelBgStyle, stroke: color };
        }
        edges.push(edge);
      }

      if (isRoot) {
        const returns = graph.returns.flatMap(site => site.from.map(tail => ({ tail, explicit: true })));
        const endings = [...returns, ...graph.continues.map(tail => ({ tail, explicit: false }))];
        for (const { tail, explicit } of endings) {
          const source = canvasIds.get(tail.id) ?? tail.id;
          const label = tail.label ? branchLabels[tail.label] : explicit ? undefined : "Saída declarada";
          const edge = makeEdge(`exit::${tail.id}::${tail.label ?? ""}`, source, FLOW_EXIT_ID,
            exitColor, label, !!tail.uncertain || !explicit && !m.controlFlow);
          if (!edges.some(existing => existing.id === edge.id)) edges.push(edge);
        }
      } else {
        graph.returns.forEach(({ index, from }) => {
          if (!from.some(tail => tail.branch)) return;
          const site = m.returnSites?.[index];
          if (!site) return;
          const id = `${canvasId}::return::${index}`;
          addAction(id, { variant: "return", label: "Retorna ao chamador", text: site.expression ?? "Sem valor", line: site.line, connect: false });
          from.forEach(tail => {
            const source = canvasIds.get(tail.id) ?? tail.id;
            edges.push(makeEdge(`return::${source}->${id}::${tail.label ?? ""}`, source, id,
              exitColor, tail.label ? branchLabels[tail.label] : undefined));
          });
        });
      }
      return canvasId;
    };

    const rootInstructions = visibleControlFlow(rootTree, idx);
    const rootActions = rootInstructions.filter(step => step.kind !== "return");
    const soleCall = rootActions.length === 1 && rootActions[0].kind === "call" ? rootMethod?.calls[rootActions[0].index] : null;
    const delegate = activeEntry && soleCall && rootTree.children.length === 1 && rootTree.children[0].confirmed
      && rootTree.children[0].callSite === soleCall && rootTree.children[0].method?.returnType === rootMethod?.returnType ? rootTree.children[0] : null;
    if (delegate) {
      traverse(delegate, { inlineEntry: entryNodeId });
    } else {
      const rootCanvasId = traverse(rootTree);
      edges.push(makeEdge(`start::${rootCanvasId}`, entryNodeId, rootCanvasId, entryColor, "Inicia o método"));
    }

    const returnType = rootMethod?.returnType ?? "void";
    const returnsValue = !/^void$/i.test(returnType);
    const responseSymbol = activeEntry?.responseSymbol ?? (idx && returnsValue
      ? resolveType(idx, returnType, rootTree.symbol) : null);
    const respFields = shape(responseSymbol);
    const responseEnum = enumValuesForType(returnType, rootTree.symbol, responseSymbol);
    const returnSites = rootMethod?.returnSites ?? [];
    const outId = FLOW_EXIT_ID;
    nodes.push({
      id: outId,
      type: "flowOutcome",
      position: { x: 0, y: 0 },
      w: 286,
      h: 112 + dataFieldsHeight(respFields) + (returnSites.length ? 24 : 0),
      data: {
        variant: "return",
        title: returnType,
        subtitle: returnsValue ? "Tipo de retorno declarado" : "O método não retorna um valor.",
        fields: respFields,
        modelName: responseSymbol?.name,
        returnSites,
        onOpenLine: (line: number) => openCodeFor(rootTree.symbol.id, rootMethod?.id, line),
        direction,
      },
    });
    addEnumCards(outId, "saída", [
      ...(responseSymbol?.kind === "Enum" && responseEnum ? [{ symbol: responseSymbol, use: "tipo de retorno" }] : []),
      ...enumUses(respFields),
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

  const centerNode = (id: string) => {
    const node = layoutNodes?.find(item => item.id === id);
    if (!node || width < 1 || height < 1) return;
    const zoom = Math.max(FLOW_MIN_ZOOM, Math.min(1, (width - 32) / node.w, (height - 32) / node.h));
    void setCenter(node.position.x + node.w / 2, node.position.y + node.h / 2, { zoom });
  };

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
    {layout && <DiagramLegend colors={["entry", "method", "class", "object", "decision", "failure", "exit", "enum", "integration"]} />}
    {layout && <div role="group" aria-label="Localizar no diagrama" className="absolute bottom-3 left-3 z-10 flex gap-1">
      <button type="button" className="btn bg-island-solid !h-7 !text-[11px]" onClick={() => centerNode(FLOW_ENTRY_ID)}>Localizar início</button>
      <button type="button" className="btn bg-island-solid !h-7 !text-[11px]" onClick={() => centerNode(FLOW_EXIT_ID)}>Localizar saída</button>
    </div>}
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

  const initiallyCollapsed = useMemo(() => {
    const closed = new Set<string>();
    const firstCall = rootTree?.children.length === 1 && rootTree.children[0].confirmed ? rootTree.children[0] : null;
    const collect = (node: FlowTreeNode) => {
      if (node !== firstCall && (visibleControlFlow(node, idx).some(instruction => instruction.kind !== "inspect" && instruction.kind !== "return"))) closed.add(node.id);
      node.children.forEach(collect);
    };
    rootTree?.children.forEach(collect);
    return closed;
  }, [rootTree, idx]);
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
    if (step && isSourceOpen) openSource(step.symbolId, step.methodName, step.line);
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
          <SymbolIcon kind={rootSymbol.kind} stereotype={rootSymbol.stereotype} size={18} />
          <div className="min-w-0">
            <h1 className="view-title" title={rootMethod.signature}>{activeEntry?.title ?? `${rootSymbol.name}.${rootMethod.name}()`}</h1>
            {activeEntry && <p className="view-description">{rootSymbol.name}.{rootMethod.name}()</p>}
          </div>
        </div>

        <button type="button" className="btn" onClick={() => openSource(currentStep?.symbolId ?? rootSymbol.id, currentStep ? currentStep.methodName : rootMethod.id, currentStep?.line)}>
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
                  Abrir subfluxos
                </button>
              ) : (
                initiallyCollapsed.size > 0 && (
                  <button
                    type="button"
                    className="btn !h-7 !px-2 !text-[11px]"
                    onClick={collapseDeeperNodes}
                  >
                    Resumir subfluxos
                  </button>
                )
              )}

        </div>
      </div>

      <details className="shrink-0 border-b border-line bg-field px-4 py-2 text-[11px] text-ink-2">
        <summary className="cursor-pointer">Evidências e limites · chamadas estáticas, sem executar o projeto</summary>
        <div className="max-h-44 space-y-2 overflow-auto py-2">
          <p className="m-0">Os ramos indicam quando cada etapa é alcançada. “Destino candidato” indica uma implementação que pode atender à chamada.</p>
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
