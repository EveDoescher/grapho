import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

const JAVA_KEYWORDS = new Set([
  "package",
  "import",
  "public",
  "private",
  "protected",
  "class",
  "interface",
  "enum",
  "extends",
  "implements",
  "static",
  "final",
  "void",
  "return",
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "default",
  "break",
  "continue",
  "new",
  "throw",
  "throws",
  "try",
  "catch",
  "finally",
  "this",
  "super",
  "true",
  "false",
  "null",
  "boolean",
  "int",
  "long",
  "double",
  "float",
  "byte",
  "short",
  "char", "record", "sealed", "permits", "yield", "var", "instanceof", "synchronized", "volatile", "transient", "abstract", "native", "assert",
]);

function highlightJavaLine(line: string, state: { blockComment: boolean; textBlock: boolean }, parameters: Set<string>): ReactNode[] {
  const tokens: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < line.length) {
    if (state.blockComment) {
      const end = line.indexOf("*/", i);
      const next = end < 0 ? line.length : end + 2;
      tokens.push(<span key={key++} className="italic text-ink-3">{line.slice(i, next)}</span>);
      state.blockComment = end < 0; i = next; continue;
    }
    if (state.textBlock || line.startsWith('"""', i)) {
      const start = state.textBlock ? i : i + 3;
      const end = line.indexOf('"""', start);
      const next = end < 0 ? line.length : end + 3;
      tokens.push(<span key={key++} style={{color: "var(--c-jade)"}}>{line.slice(i, next)}</span>);
      state.textBlock = end < 0; i = next; continue;
    }
    // Line comment
    if (line[i] === "/" && line[i + 1] === "/") {
      tokens.push(
        <span key={key++} className="italic text-ink-3">
          {line.slice(i)}
        </span>
      );
      break;
    }
    // Block comment fragment
    if (line[i] === "/" && line[i + 1] === "*") {
      const end = line.indexOf("*/", i + 2);
      state.blockComment = end === -1;
      const slice = end === -1 ? line.slice(i) : line.slice(i, end + 2);
      tokens.push(
        <span key={key++} className="italic text-ink-3">
          {slice}
        </span>
      );
      i += slice.length;
      continue;
    }
    // String literal
    if (line[i] === '"' || line[i] === "'") {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\" && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      tokens.push(
        <span key={key++} style={{ color: "var(--c-jade)" }}>
          {line.slice(i, j)}
        </span>
      );
      i = j;
      continue;
    }
    // Annotation @Name
    if (line[i] === "@") {
      let j = i + 1;
      while (j < line.length && /[\w.]/.test(line[j])) j++;
      tokens.push(
        <span key={key++} style={{ color: "var(--c-amber)" }}>
          {line.slice(i, j)}
        </span>
      );
      i = j;
      continue;
    }
    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/\w/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9._LlFf]/.test(line[j])) j++;
      tokens.push(
        <span key={key++} style={{ color: "var(--c-teal)" }}>
          {line.slice(i, j)}
        </span>
      );
      i = j;
      continue;
    }
    // Identifiers / keywords / types / method calls
    if (/[A-Za-z_$]/.test(line[i])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const nextNonSpace = line.slice(j).match(/^\s*\(/);

      if (JAVA_KEYWORDS.has(word)) {
        tokens.push(
          <span key={key++} className="font-medium" style={{ color: "var(--c-orange)" }}>
            {word}
          </span>
        );
      } else if (/^[A-Z]/.test(word)) {
        tokens.push(
          <span key={key++} style={{ color: "var(--c-sky)" }}>
            {word}
          </span>
        );
      } else if (nextNonSpace) {
        tokens.push(
          <span key={key++} style={{ color: "var(--c-amber)" }}>
            {word}
          </span>
        );
      } else if (parameters.has(word)) {
        tokens.push(
          <span key={key++} style={{ color: "var(--c-orchid)" }}>
            {word}
          </span>
        );
      } else {
        tokens.push(
          <span key={key++} className="text-ink">
            {word}
          </span>
        );
      }
      i = j;
      continue;
    }

    // Punctuation & whitespace
    let j = i + 1;
    while (
      j < line.length &&
      !/[A-Za-z0-9_$"'@/]/.test(line[j])
    ) {
      j++;
    }
    tokens.push(
      <span key={key++} className="text-ink-2">
        {line.slice(i, j)}
      </span>
    );
    i = j;
  }

  return tokens.length > 0 ? tokens : [" "];
}

export function CodeViewer({
  snippet,
  focusLine,
  parameterNames = [],
  search,
  onSearchChange,
}: {
  snippet: string;
  focusLine?: number;
  parameterNames?: string[];
  search: string;
  onSearchChange: (value: string) => void;
}) {
  const codeFontSize = useWorkspaceStore(s => s.codeFontSize);
  const codeWrap = useWorkspaceStore(s => s.codeWrap);
  const highlightedLine = useRef<HTMLDivElement>(null);
  const searchLine = useRef<HTMLDivElement>(null);
  const codeScroll = useRef<HTMLDivElement>(null);
  const [matchIndex, setMatchIndex] = useState(0);
  const parameterKey = parameterNames.join("\u0000");
  const rows = useMemo(() => {
  const state = { blockComment: false, textBlock: false };
  const parameters = new Set(parameterKey ? parameterKey.split("\u0000") : []);
  return snippet.split("\n").map((raw, idx) => {
    const match = raw.match(/^\s*(\d+)\s*\|\s?(.*)$/);
    if (match) {
      return {
        lineNum: Number.parseInt(match[1], 10),
        text: match[2],
        code: highlightJavaLine(match[2], state, parameters),
      };
    }
    return {
      lineNum: idx + 1,
      text: raw,
      code: highlightJavaLine(raw, state, parameters),
    };
  });
  }, [snippet, parameterKey]);
  const matches = useMemo(() => {
    const query = search.toLocaleLowerCase();
    return query ? rows.filter(row => row.text.toLocaleLowerCase().includes(query)).map(row => row.lineNum) : [];
  }, [rows, search]);
  const currentMatch = matches.length ? ((matchIndex % matches.length) + matches.length) % matches.length : 0;
  useEffect(() => { setMatchIndex(0); }, [search, snippet]);

  useEffect(() => {
    const container = codeScroll.current;
    const target = search && matches.length ? searchLine.current : highlightedLine.current;
    if (!container || !target) return;
    const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTop += offset - container.clientHeight / 4;
  }, [snippet, focusLine, currentMatch, search, matches.length]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-island-2/40 px-5 py-2">
      <div className="relative min-w-36 max-w-sm flex-1"><Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-2" />
        <input type="search" className="input !pl-7" aria-label="Buscar no trecho exibido" placeholder="Buscar no trecho exibido" value={search}
          onChange={e => onSearchChange(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && matches.length) { e.preventDefault(); setMatchIndex(i => i + (e.shiftKey ? -1 : 1)); } }} /></div>
      {search && <div className="flex items-center gap-1">
        <span aria-live="polite" className="whitespace-nowrap text-xs tabular-nums text-ink-2">{matches.length ? `${currentMatch + 1} de ${matches.length}` : "Nenhum resultado"}</span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Resultado anterior" disabled={!matches.length} onClick={() => setMatchIndex(i => i - 1)}><ChevronUp size={14} /></button>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Próximo resultado" disabled={!matches.length} onClick={() => setMatchIndex(i => i + 1)}><ChevronDown size={14} /></button>
      </div>}
      {focusLine !== undefined && <span className="ml-auto text-xs tabular-nums text-ink-2">Linha {focusLine}</span>}
    </div>
    <div
      ref={codeScroll}
      tabIndex={0}
      aria-label="Conteúdo do código-fonte"
      className="min-h-0 flex-1 overflow-auto bg-field font-mono leading-[1.65] [tab-size:4]"
      style={{ fontSize: codeFontSize }}
    >
      <div className={codeWrap ? "py-2" : "min-w-max py-2"}>
        {rows.map((row) => {
          const isHighlighted = row.lineNum === focusLine;
          return (
            <div
              key={row.lineNum}
              ref={node => { if (isHighlighted) highlightedLine.current = node; if (matches[currentMatch] === row.lineNum) searchLine.current = node; }}
              className="flex"
              style={{
                background: search && matches[currentMatch] === row.lineNum ? "color-mix(in srgb, var(--c-amber) 20%, transparent)" : isHighlighted ? "var(--island-2)" : "transparent",
              }}
            >
              <span
                className={isHighlighted ? "sticky left-0 z-10 w-16 shrink-0 select-none border-r border-accent bg-island-2 pr-3 text-right tabular-nums text-ink" : "sticky left-0 z-10 w-16 shrink-0 select-none border-r border-line bg-field pr-3 text-right tabular-nums text-ink-2"}
              >
                {row.lineNum}
              </span>
              <span className={codeWrap ? "min-w-0 whitespace-pre-wrap px-4 [overflow-wrap:anywhere]" : "whitespace-pre px-4"}>{row.code}</span>
            </div>
          );
        })}
      </div>
    </div>
    </div>
  );
}
