import { create } from "zustand";

export type EditorKind = "vscode" | "intellij" | "visualstudio" | "custom";
export interface EditorConfig { id: string; name: string; executable: string; kind: EditorKind }
interface EditorState {
  editors: EditorConfig[];
  defaultId: string | null;
  addEditor: (editor: EditorConfig) => void;
  updateEditor: (editor: EditorConfig) => void;
  removeEditor: (id: string) => void;
  setDefault: (id: string) => void;
}
function load(): { editors: EditorConfig[]; defaultId: string | null } {
  try {
    const data = JSON.parse(localStorage.getItem("grapho-editors") ?? "{}");
    const editors: EditorConfig[] = Array.isArray(data.editors) ? data.editors.filter((e: EditorConfig) =>
      e && typeof e.id === "string" && typeof e.name === "string" && typeof e.executable === "string" && ["vscode", "intellij", "visualstudio", "custom"].includes(e.kind)) : [];
    return { editors, defaultId: editors.some(e => e.id === data.defaultId) ? data.defaultId : editors[0]?.id ?? null };
  } catch { return { editors: [], defaultId: null }; }
}
function save(editors: EditorConfig[], defaultId: string | null) {
  try { localStorage.setItem("grapho-editors", JSON.stringify({ editors, defaultId })); } catch { /* unavailable */ }
}
export const useEditorsStore = create<EditorState>((set, get) => ({
  ...load(),
  addEditor: editor => {
    const editors = [...get().editors, editor];
    const defaultId = get().defaultId ?? editor.id;
    save(editors, defaultId); set({ editors, defaultId });
  },
  updateEditor: editor => {
    const editors = get().editors.map(existing => existing.id === editor.id ? editor : existing);
    save(editors, get().defaultId); set({ editors });
  },
  removeEditor: id => {
    const editors = get().editors.filter(e => e.id !== id);
    const defaultId = get().defaultId === id ? editors[0]?.id ?? null : get().defaultId;
    save(editors, defaultId); set({ editors, defaultId });
  },
  setDefault: id => {
    if (!get().editors.some(e => e.id === id)) return;
    save(get().editors, id); set({ defaultId: id });
  },
}));
