import { useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronRight, Code2, Copy, FileJson2 } from "lucide-react";
import { buildFieldTree, enumValuesForType, resolveType, type EntryPoint, type FieldNode, type ParsedParam, type SymbolIndex } from "../../lib/flowModel";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { EnumValues } from "../shared/EnumValues";

const PARAMETER_LOCATION: Record<ParsedParam["source"], string> = {
  path: "Caminho", query: "Consulta", header: "Cabeçalho", cookie: "Cookie", body: "Corpo",
};

export type ContractSide = "request" | "response";

export function contractTestModel(entry: EntryPoint, side: ContractSide) {
  const symbol = side === "request" ? entry.bodySymbol : entry.responseSymbol;
  return symbol?.kind !== "Enum" && symbol?.fields.length ? symbol : null;
}

function ContractFields({ nodes, depth = 0 }: { nodes: FieldNode[]; depth?: number }) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  return <ul className="m-0 list-none p-0">
    {nodes.map((field, index) => {
      const open = expanded.has(index);
      const canExpand = field.children.length > 0;
      return <li key={`${field.name}:${index}`}>
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-t border-line px-3 py-2" style={{ paddingInlineStart: 12 + depth * 12 }}>
          <div className="flex min-w-0 items-center gap-1.5">
            {canExpand && <button type="button" aria-label={`Campos de ${field.name}`} aria-expanded={open} className="btn btn-ghost btn-icon !size-5 shrink-0"
              onClick={() => setExpanded(previous => {
                const next = new Set(previous);
                if (open) next.delete(index);
                else next.add(index);
                return next;
              })}>
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>}
            <strong className="min-w-0 font-mono text-[12px] font-medium text-ink">{field.name}</strong>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
            <code className="text-[var(--c-violet)]">{field.type}</code>
            {field.required && <span className="text-[var(--c-orange)]">Obrigatório</span>}
            {field.maxLength !== null && <span className="text-ink-3">Máx. {field.maxLength}</span>}
          </div>
          {field.enumDeclaredValues && <div className="w-full"><EnumValues values={field.enumDeclaredValues} /></div>}
        </div>
        {open && <ContractFields nodes={field.children} depth={depth + 1} />}
      </li>;
    })}
  </ul>;
}

function fieldLines(fields: FieldNode[], depth = 0): string[] {
  return fields.flatMap(field => {
    const details = [field.required ? "obrigatório" : null, field.maxLength !== null ? `máx. ${field.maxLength}` : null,
      field.enumDeclaredValues?.length ? `enum: ${field.enumDeclaredValues.join(", ")}` : null].filter(Boolean);
    return [`${"  ".repeat(depth)}- \`${field.name}\` · \`${field.type}\`${details.length ? ` · ${details.join(" · ")}` : ""}`, ...fieldLines(field.children, depth + 1)];
  });
}

export function ContractSpecification({ entry, idx, onTest }: { entry: EntryPoint; idx: SymbolIndex; onTest: (side: ContractSide) => void }) {
  const [copyStatus, setCopyStatus] = useState("");
  const parameters = useMemo(() => entry.otherParams.map(parameter => ({
    ...parameter, values: enumValuesForType(parameter.type, entry.symbol, resolveType(idx, parameter.type, entry.symbol)),
  })), [entry, idx]);
  const requestFields = useMemo(() => entry.bodySymbol && entry.bodySymbol.kind !== "Enum" ? buildFieldTree(idx, entry.bodySymbol, 4) : [], [entry, idx]);
  const responseFields = useMemo(() => entry.responseSymbol && entry.responseSymbol.kind !== "Enum" ? buildFieldTree(idx, entry.responseSymbol, 4) : [], [entry, idx]);
  const requestValues = entry.bodyParam ? enumValuesForType(entry.bodyParam.type, entry.symbol, entry.bodySymbol) : undefined;
  const responseValues = enumValuesForType(entry.responseType, entry.symbol, entry.responseSymbol);
  const verbs = entry.method.httpMethods?.length ? entry.method.httpMethods : [entry.method.httpMethod ?? "HTTP"];
  const routes = entry.method.routePaths?.length ? entry.method.routePaths : [entry.method.routePath ?? "/"];
  const signature = `${entry.symbol.name}.${entry.method.signature || `${entry.method.name}()`}`;
  const bodyType = entry.bodyParam?.type;
  const noReturn = entry.responseType === "void";
  const replySummary = noReturn ? "O método não declara um valor de retorno." : "Nenhum campo do retorno foi mapeado.";

  const copy = async () => {
    const contract = [
      `# ${entry.title}`, `Projeto: ${entry.symbol.projectName}`, `Método: \`${signature}\``,
      "", "## Requisição", ...parameters.map(parameter =>
        `- ${PARAMETER_LOCATION[parameter.source]} · \`${parameter.name}\` · \`${parameter.type}\`${parameter.values?.length ? ` · enum: ${parameter.values.join(", ")}` : ""}`),
      `Corpo: ${bodyType ? `\`${bodyType}\`` : "sem corpo identificado"}`,
      ...(requestValues?.length ? [`Valores do enum: ${requestValues.join(", ")}`] : fieldLines(requestFields)),
      "", "## Resposta declarada", `Tipo: \`${entry.responseType}\``,
      ...(responseValues?.length ? [`Valores do enum: ${responseValues.join(", ")}`] : fieldLines(responseFields)),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(contract);
      setCopyStatus("Contrato copiado em Markdown.");
    } catch {
      setCopyStatus("A área de transferência está indisponível.");
    }
  };

  const openSource = () => {
    const state = useWorkspaceStore.getState();
    state.inspectSymbol(entry.symbol.id, entry.method.id);
    state.setInspectorTab("source");
  };

  return <div className="min-h-0 flex-1 overflow-y-auto [overflow-wrap:anywhere]">
    <div className="mx-auto w-full max-w-[1180px] space-y-4 p-4 sm:p-5">
      <header className="rounded-xl border border-line bg-island-2 p-4">
        {entry.protocol === "REST" ? <div className="flex flex-wrap items-start gap-2">
          <div className="flex flex-wrap gap-1">{verbs.map(verb => <span key={verb} className="rounded-md bg-field px-2 py-1 font-mono text-[11px] font-semibold text-[var(--c-jade)]">{verb}</span>)}</div>
          <h2 className="m-0 min-w-0 font-mono text-[16px] font-semibold leading-relaxed text-ink">{routes.map(route => <span key={route} className="block">{route}</span>)}</h2>
        </div> : <h2 className="m-0 font-mono text-[16px] font-semibold text-ink"><span className="mr-2 text-[var(--c-sky)]">SOAP</span>{entry.title}</h2>}
        <p className="mb-0 mt-2 text-[12px] text-ink-2">{entry.symbol.projectName} · <code>{signature}</code></p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn" type="button" onClick={copy}><Copy size={13} /> Copiar contrato</button>
          <button className="btn btn-ghost" type="button" onClick={openSource}><Code2 size={14} /> Ver código da operação</button>
          <span className="text-[11px] text-ink-2" role="status">{copyStatus}</span>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4">
        <section className="min-w-0 rounded-xl border border-line bg-island-solid">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink"><ArrowDownToLine size={15} className="text-[var(--c-amber)]" /> Requisição</h3>
            {contractTestModel(entry, "request") && <button type="button" className="btn" onClick={() => onTest("request")}><FileJson2 size={13} /> Testar corpo</button>}
          </header>
          {parameters.length > 0 && <div className="px-4 py-3">
            <h4 className="m-0 mb-2 text-[12px] font-semibold text-ink">Parâmetros</h4>
            <ul className="m-0 list-none divide-y divide-line rounded-lg border border-line bg-field p-0">
              {parameters.map((parameter, index) => <li key={`${parameter.source}:${parameter.name}:${index}`} className="px-2.5 py-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[11px]">
                  <span className="text-ink-3">{PARAMETER_LOCATION[parameter.source]}</span>
                  <strong className="font-mono text-[12px] font-medium text-ink">{parameter.name}</strong>
                  <code className="text-[var(--c-violet)]">{parameter.type}</code>
                </div>
                {parameter.values && <EnumValues values={parameter.values} />}
              </li>)}
            </ul>
          </div>}
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
            <h4 className="m-0 text-[12px] font-semibold text-ink">Corpo</h4>
            <code className="text-[11px] text-ink-2">{bodyType ?? "Sem corpo identificado"}</code>
          </div>
          {requestValues && <div className="border-t border-line px-4 py-2"><EnumValues values={requestValues} /></div>}
          {requestFields.length > 0 && <ContractFields nodes={requestFields} />}
          {bodyType && !requestValues && !requestFields.length && <p className="m-0 border-t border-line px-4 py-3 text-[12px] text-ink-2">Nenhum campo do corpo foi mapeado.</p>}
        </section>

        <section className="min-w-0 rounded-xl border border-line bg-island-solid">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink"><ArrowUpFromLine size={15} className="text-[var(--c-jade)]" /> Resposta declarada</h3>
            {contractTestModel(entry, "response") && <button type="button" className="btn" onClick={() => onTest("response")}><FileJson2 size={13} /> Testar modelo</button>}
          </header>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
            <h4 className="m-0 text-[12px] font-semibold text-ink">Tipo de retorno</h4>
            <code className="text-[11px] text-ink-2">{entry.responseType}</code>
          </div>
          {responseValues && <div className="border-t border-line px-4 py-2"><EnumValues values={responseValues} /></div>}
          {responseFields.length > 0 && <ContractFields nodes={responseFields} />}
          {!responseValues && !responseFields.length && <p className="m-0 border-t border-line px-4 py-3 text-[12px] text-ink-2">{replySummary}</p>}
        </section>
      </div>
    </div>
  </div>;
}
