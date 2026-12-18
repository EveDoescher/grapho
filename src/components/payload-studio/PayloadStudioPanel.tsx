import { useId, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, Wand2 } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { indexSymbols, resolveType, type SymbolIndex } from "../../lib/flowModel";
import type { SymbolField, SymbolRecord } from "../../types/grapho";

export type PayloadFormat = "json" | "xml";

interface Diagnostic {
  line: number;
  severity: "error" | "warning";
  message: string;
}

function isNumericType(rawType: string): boolean {
  const t = rawType.toLowerCase();
  return (
    t.includes("int") ||
    t.includes("long") ||
    t.includes("short") ||
    t.includes("decimal") ||
    t.includes("double") ||
    t.includes("float") ||
    t.includes("number") ||
    t.includes("pic 9")
  );
}

function isBooleanType(rawType: string): boolean {
  return rawType.toLowerCase().includes("bool");
}

function isCollectionType(rawType: string): boolean {
  const t = rawType.trim().toLowerCase();
  return t.startsWith("list<") || t.startsWith("set<") || t.endsWith("[]");
}

function samplePrimitive(field: SymbolField): string | number | boolean {
  const t = field.fieldType.toLowerCase();
  if (t.includes("int") || t.includes("long") || t.includes("short")) return 101;
  if (
    t.includes("decimal") ||
    t.includes("double") ||
    t.includes("float") ||
    t.includes("pic 9")
  ) {
    return 1450.75;
  }
  if (isBooleanType(t)) return true;
  const base = `VALOR_${field.name.toUpperCase()}`;
  return field.maxLength ? base.slice(0, field.maxLength) : base;
}

function buildJsonObject(
  sym: SymbolRecord,
  idx: SymbolIndex | null,
  minimalOnly: boolean,
  depth = 0,
  seen: Set<string> = new Set()
): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  if (depth > 3 || seen.has(sym.id)) return obj;
  const nextSeen = new Set(seen).add(sym.id);

  const targetFields = minimalOnly
    ? sym.fields.filter((f) => f.required)
    : sym.fields;

  for (const f of targetFields) {
    const childSym = idx ? resolveType(idx, f.fieldType, sym) : null;
    if (childSym && childSym.kind === "Enum") {
      obj[f.name] = childSym.fields[0]?.name ?? "OPCAO_PADRAO";
    } else if (childSym && childSym.fields.length > 0) {
      const nested = buildJsonObject(
        childSym,
        idx,
        minimalOnly,
        depth + 1,
        nextSeen
      );
      obj[f.name] = isCollectionType(f.fieldType) ? [nested] : nested;
    } else if (isCollectionType(f.fieldType)) {
      obj[f.name] = [samplePrimitive(f)];
    } else {
      obj[f.name] = samplePrimitive(f);
    }
  }
  return obj;
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildXmlInner(
  sym: SymbolRecord,
  idx: SymbolIndex | null,
  minimalOnly: boolean,
  indent: string,
  depth = 0,
  seen: Set<string> = new Set()
): string[] {
  if (depth > 3 || seen.has(sym.id)) return [];
  const nextSeen = new Set(seen).add(sym.id);

  const targetFields = minimalOnly
    ? sym.fields.filter((f) => f.required)
    : sym.fields;
  const lines: string[] = [];

  for (const f of targetFields) {
    const childSym = idx ? resolveType(idx, f.fieldType, sym) : null;
    if (childSym && childSym.kind === "Enum") {
      const enumVal = childSym.fields[0]?.name ?? "OPCAO_PADRAO";
      lines.push(`${indent}<${f.name}>${escapeXml(enumVal)}</${f.name}>`);
    } else if (childSym && childSym.fields.length > 0) {
      lines.push(`${indent}<${f.name}>`);
      lines.push(
        ...buildXmlInner(
          childSym,
          idx,
          minimalOnly,
          `${indent}  `,
          depth + 1,
          nextSeen
        )
      );
      lines.push(`${indent}</${f.name}>`);
    } else {
      const val = String(samplePrimitive(f));
      lines.push(`${indent}<${f.name}>${escapeXml(val)}</${f.name}>`);
    }
  }
  return lines;
}

function buildSamplePayload(
  sym: SymbolRecord,
  idx: SymbolIndex | null,
  format: PayloadFormat,
  minimalOnly: boolean
): string {
  if (format === "xml") {
    const rootTag = sym.name;
    const inner = buildXmlInner(sym, idx, minimalOnly, "  ");
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<${rootTag}>`,
      ...inner,
      `</${rootTag}>`,
    ].join("\n");
  }
  return JSON.stringify(buildJsonObject(sym, idx, minimalOnly), null, 2);
}

function lineOfNeedle(raw: string, needle: string): number {
  const rows = raw.split("\n");
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].includes(needle)) return i + 1;
  }
  return 1;
}

function validateJson(raw: string, fields: SymbolField[]): Diagnostic[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "JSON malformado";
    return [{ line: 1, severity: "error", message: `Sintaxe JSON inválida: ${msg}` }];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return [
      {
        line: 1,
        severity: "error",
        message: "A raiz do payload deve ser um objeto JSON.",
      },
    ];
  }

  const rec = parsed as Record<string, unknown>;
  const out: Diagnostic[] = [];
  const known = new Set(fields.map((f) => f.name));

  for (const f of fields) {
    const v = rec[f.name];
    if (f.required && (v === undefined || v === null || v === "")) {
      out.push({
        line: 1,
        severity: "error",
        message: `Campo obrigatório ausente: "${f.name}" (${f.fieldType}).`,
      });
      continue;
    }
    if (v === undefined || v === null) continue;
    const line = lineOfNeedle(raw, `"${f.name}"`);
    if (isNumericType(f.fieldType) && typeof v !== "number") {
      out.push({
        line,
        severity: "error",
        message: `Tipo divergente em "${f.name}": esperado numérico (${f.fieldType}), recebido ${typeof v}.`,
      });
    }
    if (isBooleanType(f.fieldType) && typeof v !== "boolean") {
      out.push({
        line,
        severity: "error",
        message: `Tipo divergente em "${f.name}": esperado booleano, recebido ${typeof v}.`,
      });
    }
    if (typeof v === "string" && f.maxLength && v.length > f.maxLength) {
      out.push({
        line,
        severity: "warning",
        message: `Limite excedido em "${f.name}": ${v.length} caracteres (máximo ${f.maxLength}).`,
      });
    }
  }

  if (fields.length > 0) {
    for (const key of Object.keys(rec)) {
      if (!known.has(key)) {
        out.push({
          line: lineOfNeedle(raw, `"${key}"`),
          severity: "warning",
          message: `Propriedade "${key}" não existe no contrato ${fields.length > 0 ? "mapeado" : ""}.`,
        });
      }
    }
  }
  return out;
}

function validateXml(
  raw: string,
  sym: SymbolRecord
): Diagnostic[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, "application/xml");
  const parseErr = doc.querySelector("parsererror");
  if (parseErr) {
    const cleanMsg = (parseErr.textContent ?? "XML malformado")
      .replace(/\s+/g, " ")
      .trim();
    return [
      {
        line: 1,
        severity: "error",
        message: `Sintaxe XML inválida: ${cleanMsg}`,
      },
    ];
  }

  const root = doc.documentElement;
  if (!root) {
    return [{ line: 1, severity: "error", message: "Documento XML sem elemento raiz." }];
  }

  // Allow SOAP Envelope wrapping (<soap:Envelope><soap:Body><DtoRoot>...) or direct <DtoRoot>
  let contractRoot: Element = root;
  if (root.localName.toLowerCase() === "envelope") {
    const body = Array.from(root.children).find(
      (c) => c.localName.toLowerCase() === "body"
    );
    if (body && body.firstElementChild) {
      contractRoot = body.firstElementChild;
    }
  }

  const out: Diagnostic[] = [];
  const childElements = Array.from(contractRoot.children);
  const byTag = new Map<string, Element[]>();
  for (const el of childElements) {
    const name = el.localName;
    const list = byTag.get(name) ?? [];
    list.push(el);
    byTag.set(name, list);
  }

  const known = new Set(sym.fields.map((f) => f.name));

  for (const f of sym.fields) {
    const matches = byTag.get(f.name);
    const first = matches?.[0];
    const textVal = first?.textContent?.trim() ?? "";
    const hasNestedChildren = (first?.children.length ?? 0) > 0;

    if (f.required && (!first || (!textVal && !hasNestedChildren))) {
      out.push({
        line: first ? lineOfNeedle(raw, `<${f.name}`) : 1,
        severity: "error",
        message: `Tag obrigatória ausente ou vazia: <${f.name}> (${f.fieldType}).`,
      });
      continue;
    }
    if (!first || hasNestedChildren || !textVal) continue;

    const line = lineOfNeedle(raw, `<${f.name}`);
    if (isNumericType(f.fieldType) && Number.isNaN(Number(textVal))) {
      out.push({
        line,
        severity: "error",
        message: `Valor não numérico em <${f.name}>: esperado ${f.fieldType}, recebido "${textVal}".`,
      });
    }
    if (
      isBooleanType(f.fieldType) &&
      textVal !== "true" &&
      textVal !== "false" &&
      textVal !== "1" &&
      textVal !== "0"
    ) {
      out.push({
        line,
        severity: "error",
        message: `Valor booleano inválido em <${f.name}>: esperado true/false, recebido "${textVal}".`,
      });
    }
    if (f.maxLength && textVal.length > f.maxLength) {
      out.push({
        line,
        severity: "warning",
        message: `Limite excedido em <${f.name}>: ${textVal.length} caracteres (máximo ${f.maxLength}).`,
      });
    }
  }

  if (sym.fields.length > 0) {
    for (const tagName of byTag.keys()) {
      if (!known.has(tagName)) {
        out.push({
          line: lineOfNeedle(raw, `<${tagName}`),
          severity: "warning",
          message: `Elemento <${tagName}> não consta nos campos diretos de ${sym.name}.`,
        });
      }
    }
  }

  return out;
}

function validatePayload(
  raw: string,
  sym: SymbolRecord,
  format: PayloadFormat
): Diagnostic[] {
  const text = raw.trim();
  if (!text) {
    return [
      {
        line: 1,
        severity: "error",
        message: `Cole um payload ${format.toUpperCase()} para validar offline.`,
      },
    ];
  }
  const effectiveFormat: PayloadFormat = text.startsWith("<") ? "xml" : format;
  return effectiveFormat === "xml"
    ? validateXml(text, sym)
    : validateJson(text, sym.fields);
}

export function PayloadStudioPanel({
  symbol,
  defaultFormat,
}: {
  symbol: SymbolRecord;
  defaultFormat?: PayloadFormat;
}) {
  const editorId = useId();
  const snapshot = useWorkspaceStore((s) => s.activeSnapshot);
  const idx = useMemo(
    () => (snapshot ? indexSymbols(snapshot) : null),
    [snapshot]
  );

  const initialFormat: PayloadFormat =
    defaultFormat ?? (symbol.stereotype === "SOAP" ? "xml" : "json");

  const [format, setFormat] = useState<PayloadFormat>(initialFormat);
  const [drafts, setDrafts] = useState<Record<PayloadFormat, string>>(() => ({
    json: buildSamplePayload(symbol, idx, "json", false),
    xml: buildSamplePayload(symbol, idx, "xml", false),
  }));
  const [edited, setEdited] = useState<Record<PayloadFormat, boolean>>({ json: false, xml: false });
  const [pendingExample, setPendingExample] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const text = drafts[format];
  const diagnostics = useMemo(() => validatePayload(text, symbol, format), [text, symbol, format]);

  const switchFormat = (next: PayloadFormat) => {
    setFormat(next);
    setPendingExample(null);
  };
  const generateExample = (minimal: boolean) => {
    if (edited[format]) { setPendingExample(minimal); return; }
    replaceExample(minimal);
  };
  const replaceExample = (minimal: boolean) => {
    setDrafts(previous => ({ ...previous, [format]: buildSamplePayload(symbol, idx, format, minimal) }));
    setEdited(previous => ({ ...previous, [format]: false }));
    setPendingExample(null);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-3 py-3"><h3 className="m-0 text-[13px] font-semibold text-ink">Dados de teste</h3><p className="m-0 mt-1 text-[11px] leading-relaxed text-ink-2">Gere um exemplo, edite os dados e confira sua estrutura usando os campos identificados em {symbol.name}. Tudo acontece localmente.</p></div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <div
            className="flex rounded-lg border border-line bg-field p-0.5"
            role="group"
            aria-label="Formato dos dados de teste"
          >
            <button
              type="button"
              aria-pressed={format === "json"}
              onClick={() => switchFormat("json")}
              className="cursor-pointer rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors"
              style={{
                background: format === "json" ? "var(--select)" : "transparent",
                color: format === "json" ? "var(--ink)" : "var(--ink-3)",
              }}
            >
              JSON
            </button>
            <button
              type="button"
              aria-pressed={format === "xml"}
              onClick={() => switchFormat("xml")}
              className="cursor-pointer rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors"
              style={{
                background: format === "xml" ? "var(--select)" : "transparent",
                color: format === "xml" ? "var(--ink)" : "var(--ink-3)",
              }}
            >
              XML
            </button>
          </div>

          <button
            type="button"
            className="btn !h-7 !text-[11px]"
            onClick={() => generateExample(true)}
          >
            <Wand2 size={13} strokeWidth={1.7} style={{ color: "var(--c-violet)" }} />
            Gerar exemplo mínimo
          </button>
          <button
            type="button"
            className="btn !h-7 !text-[11px]"
            onClick={() => generateExample(false)}
          >
            Gerar exemplo completo
          </button>
        </div>

        <button type="button" className="btn btn-ghost !h-7 !text-[11px]" onClick={copy}>
          <Copy size={13} strokeWidth={1.7} />
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
        {pendingExample !== null && <div role="alert" className="rounded-lg border border-line-strong bg-island-2 p-3 text-[12px] text-ink"><p className="m-0">Gerar outro exemplo substituirá suas alterações em {format.toUpperCase()}.</p><div className="mt-2 flex gap-2"><button type="button" className="btn" onClick={() => replaceExample(pendingExample)}>Substituir dados</button><button type="button" className="btn btn-ghost" onClick={() => setPendingExample(null)}>Manter edição</button></div></div>}
        <label htmlFor={editorId} className="text-[12px] font-semibold text-ink">Editar dados · {format.toUpperCase()}</label>
        <textarea
          id={editorId}
          aria-label={`Payload ${format.toUpperCase()}`}
          value={text}
          onChange={(e) => {
            const val = e.target.value;
            setDrafts(previous => ({ ...previous, [format]: val }));
            setEdited(previous => ({ ...previous, [format]: true }));
          }}
          spellCheck={false}
          className="input min-h-[200px] flex-1 font-mono !text-[11.5px] leading-relaxed"
          style={{ height: "auto", padding: 10, resize: "none" }}
          placeholder={`Cole aqui o payload ${format.toUpperCase()} para validar offline contra ${symbol.name}`}
        />

        <div className="text-[12px] font-semibold text-ink">Verificação da estrutura</div>
        <p className="m-0 text-[11px] leading-relaxed text-ink-2">A verificação é automática e cobre sintaxe e campos diretos identificados. Não executa o sistema nem valida todas as regras de negócio ou estruturas aninhadas.</p>
        <div
          className="max-h-[180px] shrink-0 overflow-y-auto rounded-lg p-2.5"
          style={{ background: "var(--field)", border: "1px solid var(--line)" }}
          aria-live="polite"
        >
          {diagnostics.length === 0 ? (
            <div
              className="flex items-center gap-2 text-[12px]"
              style={{ color: "var(--c-jade)" }}
            >
              <CheckCircle2 size={15} strokeWidth={1.8} className="shrink-0" />
              Nenhum problema encontrado nas verificações disponíveis para {symbol.name} ({symbol.fields.length} campos diretos identificados).
            </div>
          ) : (
            <div className="space-y-1.5">
              {diagnostics.map((d, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-[12px] leading-snug"
                  style={{
                    color:
                      d.severity === "error" ? "var(--c-rose)" : "var(--c-amber)",
                  }}
                >
                  <AlertCircle size={15} strokeWidth={1.8} className="mt-px shrink-0" />
                  <div>
                    <span className="chip mr-1.5 tabular-nums">L{d.line}</span>
                    {d.message}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
