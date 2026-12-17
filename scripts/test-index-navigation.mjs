import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

// Exercise the real store while controlling when the desktop operation completes.
let complete;
const api = {
  apiRescanProject: () => new Promise(resolve => { complete = resolve; }),
  apiRemoveProject: () => new Promise(resolve => { complete = resolve; }),
  apiListEnvironments: async () => [],
  pickProjectFolder: async () => "C:/example",
  apiAddProjectToEnvironment: () => new Promise(resolve => { complete = resolve; }),
  apiLoadEnvironmentOverview: async id => ({ environment: { id, name: `Env ${id}` }, projects: [], indexRevision: 1 }),
  apiLoadEnvironmentSnapshot: () => new Promise(resolve => { complete = resolve; }),
};
globalThis.__storeTestApi = api;
let code = ts.transpileModule(await readFile(new URL("../src/stores/useWorkspaceStore.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
code = code.replace(/import \{ create \} from "zustand";/, `
  const create = init => {
    let state;
    const get = () => state;
    const set = update => { state = { ...state, ...(typeof update === 'function' ? update(state) : update) }; };
    const store = () => state;
    store.getState = get; store.setState = set;
    state = init(set, get); return store;
  };`);
code = code.replace(/import \{ findMethodByReference \} from "\.\.\/lib\/flowModel";/, "const findMethodByReference = () => null;");
code = code.replace(/import \{[\s\S]*?\} from "\.\.\/lib\/tauriClient";/, match => match.replace(/import \{([\s\S]*?)\} from [^;]+;/, "const {$1} = globalThis.__storeTestApi;"));
const { useWorkspaceStore: store } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const snapshot = (id, symbols = []) => ({ environment: { id, name: `Env ${id}` }, projects: [], projectLinks: [], symbols });

store.setState({ activeSnapshot: snapshot(1) });
const scan = store.getState().rescanProject(11);
store.setState({ activeSnapshot: snapshot(2) });
complete(snapshot(1));
await scan;
assert.equal(store.getState().activeSnapshot.environment.id, 2, "A completed scan must not redirect to another environment");

store.setState({ activeSnapshot: snapshot(1), activeTab: "entrypoints", selectedSymbolId: "kept", selectedMethodName: "method" });
const partialScan = store.getState().rescanProject(11);
complete({ ...snapshot(1), partial: true, indexRevision: 2 });
await partialScan;
assert.equal(store.getState().activeSnapshot.partial, true, "Rescans can publish project metadata without a full graph");
assert.equal(store.getState().activeTab, "entrypoints");
assert.equal(store.getState().selectedSymbolId, "kept");

const selected = { id: "retained", methods: [] };
store.setState({ activeSnapshot: snapshot(1, [selected]), selectedSymbolId: selected.id, selectedMethodName: "chosen" });
const removal = store.getState().removeProject(11);
complete(snapshot(1, [selected]));
await removal;
assert.equal(store.getState().selectedSymbolId, "retained");
assert.equal(store.getState().selectedMethodName, "chosen");

store.setState({ activeSnapshot: snapshot(1) });
const removalAfterNavigation = store.getState().removeProject(11);
store.setState({ activeSnapshot: snapshot(2) });
complete(snapshot(1));
await removalAfterNavigation;
assert.equal(store.getState().activeSnapshot.environment.id, 2, "Removing a project must not redirect after navigation");

store.setState({ activeSnapshot: null });
complete = undefined;
const addFromLauncher = store.getState().addFolderToEnvironment(1);
await Promise.resolve();
assert.equal(typeof complete, "function");
store.setState({ activeSnapshot: snapshot(2) });
complete(snapshot(1));
await addFromLauncher;
assert.equal(store.getState().activeSnapshot.environment.id, 2, "A launcher operation must not interrupt an environment opened meanwhile");

complete = undefined;
await store.getState().openEnvironment(3);
assert.equal(store.getState().activeSnapshot.partial, true, "Project metadata must appear before the complete graph");
assert.equal(complete, undefined, "Opening projects must not request the graph until a view needs it");
store.getState().focusSymbolInTab("chosen", "flow", "call");
const projection = store.getState().loadProjection();
complete(snapshot(3, [{ id: "chosen", methods: [] }]));
await projection;
assert.equal(store.getState().activeSnapshot.partial, undefined);
assert.equal(store.getState().activeTab, "flow");
assert.equal(store.getState().selectedSymbolId, "chosen");
assert.equal(store.getState().selectedMethodName, "call");

await store.getState().openEnvironment(3);
const oldProjection = store.getState().loadProjection();
const oldCompletion = complete;
await store.getState().openEnvironment(4);
oldCompletion(snapshot(3));
await oldProjection;
assert.equal(store.getState().activeSnapshot.environment.id, 4, "A stale graph cannot replace a newly opened environment");
const newProjection = store.getState().loadProjection();
complete(snapshot(4));
await newProjection;
console.log("Index completion preserves the active environment and retained selection.");
