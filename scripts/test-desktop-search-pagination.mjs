import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const databaseItems = ["one", "two", "three"].map(id => ({ id, title: id, subtitle: "", category: "Classe" }));
globalThis.__searchPage = async (_env, _revision, _query, offset, limit) => ({
  items: databaseItems.slice(offset, offset + limit),
  hasMore: offset + limit < databaseItems.length,
  matchedCount: Math.min(databaseItems.length, offset + limit + 1),
  cancelled: false,
});
let code = ts.transpileModule(await readFile(new URL("../src/lib/desktopStructuralSearch.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
code = code.replace(/import \{ apiSearchEnvironmentStructure \} from "\.\/tauriClient";/, "const apiSearchEnvironmentStructure = globalThis.__searchPage;");
const { searchDesktopStructure } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const snapshot = { environment: { id: 1 }, indexRevision: 1, boundaries: [
  { id: "four", name: "four", detail: "", projectName: "p", sourceSymbolId: "s", boundaryKind: "DB" },
  { id: "five", name: "five", detail: "", projectName: "p", sourceSymbolId: "s", boundaryKind: "DB" },
] };
const first = await searchDesktopStructure(snapshot, "", 0, 2);
const second = await searchDesktopStructure(snapshot, "", 2, 2);
const third = await searchDesktopStructure(snapshot, "", 4, 2);
assert.deepEqual([...first.items, ...second.items, ...third.items].map(item => item.id), ["one", "two", "three", "bnd-four", "bnd-five"]);
assert.equal(first.hasMore, true);
assert.equal(second.hasMore, true);
assert.equal(third.hasMore, false);
console.log("Structural search pages include all database and boundary results exactly once.");
