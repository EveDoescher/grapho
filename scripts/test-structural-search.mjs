import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/structuralSearch.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { parseEndpointSearch, searchStructural } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const method = n => ({ id: `m${n}`, name: `method${n}`, signature: `method${n}()`, returnType: "void", startLine: n, httpMethod: null, routePath: null, soapOperation: null });
const symbols = Array.from({ length: 250 }, (_, i) => ({
  id: `s${i}`, name: `Class${i}`, kind: "Class", stereotype: "CLASS", projectName: "Grande", packageName: "corp",
  fields: [], methods: Array.from({ length: 80 }, (_, j) => method(i * 80 + j)),
}));
symbols[249].methods[79] = { ...method(19999), httpMethod: "GET", httpMethods: ["GET", "POST"], routePath: "/api/primeiro", routePaths: ["/api/primeiro", "/api/endereco-final"] };
symbols.push({ id: "enum", name: "FormaPagamento", kind: "Enum", stereotype: "CLASS", projectName: "Grande", packageName: "corp", methods: [], fields: [{ name: "PIX", fieldType: "enum_constant", line: 8 }] });
const snapshot = { projects: [], symbols, boundaries: [] };
let yielded = false;
setTimeout(() => { yielded = true; }, 0);
const route = await searchStructural(snapshot, "/api/endereco-final", 28, () => false);
assert.ok(yielded, "Large endpoint scans must yield to the event loop");
assert.equal(route.items[0].category, "Entrada");
assert.equal(route.items[0].methodName, "m19999");
assert.match((await searchStructural(snapshot, "POST", 28, () => false)).items[0].title, /GET \| POST/);
assert.equal((await searchStructural(snapshot, "GET /api/endereco-final", 28, () => false)).items[0].methodName, "m19999");
assert.equal((await searchStructural(snapshot, "DELETE /api/endereco-final", 28, () => false)).items.length, 0);
const curl = `curl 'https://localhost:8080/api/pedidos/42?expand=items' \\\n+  -H 'Authorization: Bearer exemplo' \\\n+  --data-raw '{"value":"a b"}'`;
assert.equal(parseEndpointSearch(curl).query, "POST /api/pedidos/42");
assert.equal(parseEndpointSearch(`curl.exe --request=PATCH --url="https://localhost/api/pedidos/42"`).query, "PATCH /api/pedidos/42");
assert.equal(parseEndpointSearch(`curl -G -d 'x=1' https://localhost/api/pedidos`).query, "GET /api/pedidos");
assert.equal(parseEndpointSearch(`curl -I https://localhost/api/pedidos`).query, "HEAD /api/pedidos");
assert.ok(parseEndpointSearch(`curl 'https://localhost/api/pedidos`).error);
assert.ok(parseEndpointSearch(`curl https://localhost/api/a https://localhost/api/b`).error);
const orders = { ...symbols[0], id: "orders", projectId: 1, name: "OrdersController", methods: [
  { ...method(20000), httpMethod: "POST", routePath: "/api/pedidos/{id}" },
  { ...method(20001), httpMethod: "POST", routePath: "/api/pedidos/{id}/itens" },
  { ...method(20002), httpMethod: "GET", routePath: "/api/pedidos/{id}" },
] };
const ordersSnapshot = { ...snapshot, symbols: [orders] };
const flow = await searchStructural(ordersSnapshot, curl, 28, () => false);
assert.deepEqual(flow.items.map(item => [item.title, item.tab, item.methodName]), [["POST /api/pedidos/{id}", "flow", "m20000"]]);
assert.equal((await searchStructural(ordersSnapshot, "OrdersController method20001", 28, () => false, true, 1)).items[0].methodName, "m20001");
assert.equal((await searchStructural(ordersSnapshot, curl, 28, () => false, true, 2)).items.length, 0);
assert.equal((await searchStructural(snapshot, "pix", 28, () => false)).items[0].category, "Valor de enum");
const capped = await searchStructural(snapshot, "method", 28, () => false);
assert.equal(capped.items.length, 28);
assert.equal(capped.hasMore, true);
let cancel = false;
setTimeout(() => { cancel = true; }, 0);
assert.equal(await searchStructural(snapshot, "not-present", 28, () => cancel), null);
console.log("Structural search: 20,000 methods, bounded results, event-loop yielding and cancellation passed.");
