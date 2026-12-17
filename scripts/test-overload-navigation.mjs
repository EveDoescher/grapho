import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import ts from "typescript";

// Exercise the actual workspace store without launching a browser or changing user data.
const transpile = async (path, module) => ts.transpileModule(await readFile(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module, target: ts.ScriptTarget.ES2022 } }).outputText;
const flowCode = await transpile("../src/lib/flowModel.ts", ts.ModuleKind.ESNext);
const flowModel = await import(`data:text/javascript;base64,${Buffer.from(flowCode).toString("base64")}`);
const storeCode = await transpile("../src/stores/useWorkspaceStore.ts", ts.ModuleKind.CommonJS);
const nativeRequire = createRequire(import.meta.url);
const module = { exports: {} };
const testRequire = name => name === "../lib/flowModel" ? flowModel
  : name === "../lib/tauriClient" ? { isTauriRuntime: () => false }
  : nativeRequire(name);
new Function("require", "module", "exports", storeCode)(testRequire, module, module.exports);
const { useWorkspaceStore: store } = module.exports;
const overloads = [
  { id: "p1::Controller#save(String)", name: "save", httpMethod: "POST", routePath: "/string" },
  { id: "p1::Controller#save(Request)", name: "save", httpMethod: "POST", routePath: "/request" },
];
const controller = { id: "p1::Controller", projectId: 1, name: "Controller", methods: overloads };
const snapshot = { environment: { id: 7 }, symbols: [controller], projects: [] };
store.setState({ activeSnapshot: snapshot, activeTab: "entrypoints", selectedSymbolId: null,
  selectedMethodName: null, flowRootSymbolId: null, flowRootMethodName: null,
  filterProjectId: null, history: [], historyIndex: -1, lastEntry: null });

store.getState().focusSymbolInTab(controller.id, "entrypoints", overloads[0].id, false);
store.getState().focusSymbolInTab(controller.id, "entrypoints", overloads[1].id, false);
assert.equal(store.getState().lastEntry.methodName, overloads[1].id);
store.getState().goBack();
assert.equal(store.getState().selectedMethodName, overloads[0].id);
store.getState().goForward();
assert.equal(store.getState().selectedMethodName, overloads[1].id);
store.getState().focusSymbolInTab(controller.id, "flow", overloads[1].id, false);
assert.equal(store.getState().flowRootMethodName, overloads[1].id);
store.getState().setActiveTab("entrypoints");
assert.equal(store.getState().selectedMethodName, overloads[1].id);
console.log("Workspace overload navigation and history passed.");
