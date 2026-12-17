import type { EnvironmentSnapshot, WorkspaceTab } from "../types/grapho";

export interface StructuralSearchItem {
  id: string;
  category: "Entrada" | "Classe" | "Enum" | "Valor de enum" | "Campo" | "Metodo" | "Fronteira" | "Projeto";
  title: string;
  subtitle: string;
  tab: WorkspaceTab;
  symbolId?: string;
  methodName?: string | null;
  projectId?: number;
  kindIcon?: string;
  boundaryKind?: string;
  language?: string;
  version?: string | null;
  stereotype?: "REST" | "SOAP" | "SERVICE" | "CICS" | "DB" | "PAYLOAD" | "ERROR" | "CLASS";
}

const HTTP_REQUEST = /^([a-z][a-z0-9-]*)\s+(\/\S*)$/i;
const CURL = /^curl(?:\.exe)?(?:\s|$)/i;
const CURL_VALUE_OPTIONS = new Set([
  "-H", "--header", "-b", "--cookie", "-c", "--cookie-jar", "-u", "--user",
  "-A", "--user-agent", "-e", "--referer", "-o", "--output", "-w", "--write-out",
  "-x", "--proxy", "--proxy-user", "--proxy-header", "--connect-timeout", "--max-time",
  "--resolve", "--connect-to", "--cert", "--key", "--cacert", "--oauth2-bearer",
  "--url-query", "--retry", "--retry-delay", "--max-redirs",
]);
const CURL_POST_OPTIONS = new Set([
  "-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode",
  "--json", "-F", "--form", "--form-string",
]);

function requestPath(value: string): string | null {
  if (/\s/.test(value)) return null;
  if (value.startsWith("/")) return value.split(/[?#]/, 1)[0];
  if (!/^https?:\/\//i.test(value)) return null;
  try { return new URL(value).pathname; } catch { return null; }
}

/** Extract only the request metadata. Header and body values stay out of the search. */
export function parseEndpointSearch(input: string): { query: string; request: string | null; error: string | null } {
  const value = input.trim();
  const isCurl = CURL.test(value);
  let method: string | undefined;
  let path: string | null = null;
  const invalid = (error: string) => ({ query: "", request: null, error });

  if (isCurl) {
    const command = value.replace(/(?:\\|\^|`)\r?\n/g, " ");
    const tokens: string[] = [];
    let end = 0;
    for (const match of command.matchAll(/(?:\$?'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s'"\\])+/gs)) {
      if (command.slice(end, match.index).trim()) return invalid("Revise as aspas no comando cURL.");
      end = match.index + match[0].length;
      tokens.push(match[0].replace(/\$?'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)/gs, (_, single, double, escaped) =>
        single ?? double?.replace(/\\(["\\])/g, "$1") ?? escaped));
    }
    if (command.slice(end).trim()) return invalid("Revise as aspas no comando cURL.");
    let head = false;
    let get = false;
    let post = false;
    let upload = false;
    for (let i = 1; i < tokens.length; i++) {
      const token = tokens[i];
      const [option, attached] = token.startsWith("--") && token.includes("=")
        ? [token.slice(0, token.indexOf("=")), token.slice(token.indexOf("=") + 1)]
        : /^-[XHdbcuAexowFT].+/.test(token) ? [token.slice(0, 2), token.slice(2)] : [token, undefined];
      if (option === "-X" || option === "--request") {
        method = attached ?? tokens[++i];
        if (!method || !/^[a-z][a-z0-9-]*$/i.test(method)) return invalid("Informe um método HTTP válido em -X ou --request.");
      } else if (option === "-I" || option === "--head") {
        head = true;
      } else if (option === "-G" || option === "--get") {
        get = true;
      } else if (option === "--next" || option === "-:") {
        return invalid("Cole um comando cURL com uma única requisição.");
      } else if (option === "--url" || !option.startsWith("-")) {
        const url = option === "--url" ? attached ?? tokens[++i] : token;
        const candidate = url && requestPath(url);
        if (!candidate) continue;
        if (path) return invalid("Cole um comando cURL com uma única URL.");
        path = candidate;
      } else if (CURL_POST_OPTIONS.has(option) || option === "-T" || option === "--upload-file" || CURL_VALUE_OPTIONS.has(option)) {
        if (CURL_POST_OPTIONS.has(option)) post = true;
        if (option === "-T" || option === "--upload-file") upload = true;
        if (attached === undefined) i++;
      }
    }
    if (!path) return invalid("Informe a URL HTTP ou HTTPS no comando cURL.");
    method ??= head ? "HEAD" : get ? "GET" : upload ? "PUT" : post ? "POST" : "GET";
  } else {
    const request = value.match(/^([a-z][a-z0-9-]*)\s+(\S+)$/i);
    path = requestPath(request?.[2] ?? value);
    if (path) method = request?.[1];
  }

  if (!path) return { query: value, request: null, error: null };
  const query = method ? `${method.toUpperCase()} ${path}` : path;
  return { query, request: query, error: null };
}

function matchesRoute(route: string, path: string, allowPartial: boolean) {
  const pattern = route.toLowerCase().replace(/\/$/, "");
  const requested = path.replace(/\/$/, "");
  if (pattern === requested || (allowPartial && requested && pattern.includes(requested))) return true;
  const segments = pattern.replace(/^\//, "").split("/");
  const actual = requested.replace(/^\//, "").split("/");
  // prefixos extras (host, contexto, /service) na URL buscada são tolerados
  return actual.length >= segments.length && segments[0] !== "" &&
    segments.slice().reverse().every((segment, index) => {
      const part = actual[actual.length - 1 - index];
      return segment === part || (part !== "" && /^\{[^{}:/]+\}$/.test(segment));
    });
}

type HttpFilter = { method?: string; path: string };

function* candidates(snapshot: EnvironmentSnapshot, httpQuery: HttpFilter | null, entriesOnly: boolean, projectId: number | null): Generator<StructuralSearchItem | null> {
  if (!entriesOnly) for (const p of snapshot.projects) yield {
    id: `proj-${p.id}`, category: "Projeto", title: p.name,
    subtitle: [p.groupId, p.artifactId].filter(Boolean).join(":") || p.rootPath,
    tab: "layers", projectId: p.id, language: p.primaryLanguage, version: p.languageVersion,
  };
  for (const sym of snapshot.symbols) for (const m of sym.methods) {
    if (projectId !== null && sym.projectId !== projectId) { yield null; continue; }
    const isRest = !!(m.httpMethod || m.routePath);
    if (!isRest && !m.soapOperation) { yield null; continue; }
    const methods = m.httpMethods?.length ? m.httpMethods : [m.httpMethod ?? "HTTP"];
    const routes = m.routePaths?.length ? m.routePaths : [m.routePath ?? "/"];
    const matchingRoutes = httpQuery ? routes.filter(route => matchesRoute(route, httpQuery.path, !httpQuery.method)) : routes;
    if (httpQuery && (!isRest || !matchingRoutes.length ||
        (httpQuery.method && !methods.some(method => method.toLowerCase() === httpQuery.method)))) { yield null; continue; }
    yield {
      id: `ep-${m.id}`, category: "Entrada",
      title: isRest ? `${httpQuery?.method?.toUpperCase() ?? methods.join(" | ")} ${matchingRoutes.join(" | ")}` : m.soapOperation!,
      subtitle: `${sym.name}.${m.signature || `${m.name}()`} · ${sym.projectName}`,
      tab: "flow", symbolId: sym.id, methodName: m.id, boundaryKind: isRest ? "REST" : "SOAP",
    };
  }
  if (entriesOnly) return;
  for (const sym of snapshot.symbols) {
    yield {
      id: `sym-${sym.id}`, category: sym.kind === "Enum" ? "Enum" : "Classe", title: sym.name,
      subtitle: `${sym.packageName || sym.projectName} · ${sym.projectName}`,
      tab: "class-diagram", symbolId: sym.id, kindIcon: sym.kind, stereotype: sym.stereotype,
    };
    for (const field of sym.fields) {
      const isEnumValue = sym.kind === "Enum" && field.fieldType === "enum_constant";
      yield {
        id: `field-${sym.id}-${field.name}-${field.line ?? 0}`, category: isEnumValue ? "Valor de enum" : "Campo",
        title: `${sym.name}.${field.name}`,
        subtitle: `${isEnumValue ? "Constante declarada" : field.fieldType} · ${sym.packageName || sym.projectName} · ${sym.projectName}${field.line ? ` · L${field.line}` : ""}`,
        tab: "class-diagram", symbolId: sym.id, kindIcon: isEnumValue ? "Enum" : "Field",
      };
    }
    for (const m of sym.methods) yield {
      id: `met-${m.id}`, category: "Metodo", title: `${sym.name}.${m.signature || `${m.name}()`}`,
      subtitle: `${sym.projectName} · ${sym.packageName || "pacote padrão"} · Retorna ${m.returnType} · L${m.startLine}`,
      tab: "flow", symbolId: sym.id, methodName: m.id, kindIcon: "Method",
    };
  }
  for (const b of snapshot.boundaries) yield {
    id: `bnd-${b.id}`, category: "Fronteira", title: b.name,
    subtitle: `${b.detail} · ${b.projectName}`, tab: "flow", symbolId: b.sourceSymbolId, boundaryKind: b.boundaryKind,
  };
}

/** Keeps only displayed results and yields to the UI while scanning large workspaces. */
export async function searchStructural(
  snapshot: EnvironmentSnapshot, query: string, limit: number, cancelled: () => boolean,
  entriesOnly = false, projectId: number | null = null,
): Promise<{ items: StructuralSearchItem[]; hasMore: boolean } | null> {
  const parsed = parseEndpointSearch(query);
  if (parsed.error) return { items: [], hasMore: false };
  const needle = parsed.query.toLowerCase();
  const terms = needle.split(/\s+/);
  const request = needle.match(HTTP_REQUEST);
  const httpQuery = request ? { method: request[1], path: request[2] } : needle.startsWith("/") ? { path: needle } : null;
  const items: StructuralSearchItem[] = [];
  let processed = 0;
  for (const item of candidates(snapshot, httpQuery, entriesOnly || !!httpQuery, projectId)) {
    if (cancelled()) return null;
    if (item) {
      const fields = [item.title, item.subtitle, item.category, item.boundaryKind ?? ""].map(field => field.toLowerCase());
      if (httpQuery || terms.every(term => fields.some(field => field.includes(term)))) {
        if (items.length === limit) return { items, hasMore: true };
        items.push(item);
      }
    }
    if (++processed % 1024 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  return cancelled() ? null : { items, hasMore: false };
}
