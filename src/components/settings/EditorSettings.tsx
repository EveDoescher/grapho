import { useState } from "react";
import { Code2, FolderOpen, Plus, Trash2 } from "lucide-react";
import vscodeIcon from "devicon/icons/vscode/vscode-original.svg";
import intellijIcon from "devicon/icons/intellij/intellij-original.svg";
import { apiCheckEditor, pickEditorExecutable } from "../../lib/tauriClient";
import { useEditorsStore, type EditorKind } from "../../stores/useEditorsStore";

export function EditorIcon({ kind }: { kind: EditorKind }) {
  return kind === "custom" || kind === "visualstudio" ? <Code2 size={20} className="text-ink-2" /> : <img alt="" width={20} height={20} src={kind === "vscode" ? vscodeIcon : intellijIcon} />;
}

export function EditorSettings() {
  const { editors, defaultId, addEditor, updateEditor, removeEditor, setDefault } = useEditorsStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [executable, setExecutable] = useState("");
  const [kind, setKind] = useState<EditorKind>("vscode");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const check = async (path: string) => {
    setBusy(true); setMessage("");
    try { await apiCheckEditor(path); setMessage("Executável encontrado neste computador."); return true; }
    catch (error) { setMessage(`Não foi possível verificar: ${String(error)}`); return false; }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!name.trim() || !executable.trim()) { setMessage("Informe o nome e selecione o executável."); return; }
    if (!await check(executable.trim())) return;
    const editor = { id: editingId ?? crypto.randomUUID(), name: name.trim(), executable: executable.trim(), kind };
    if (editingId) updateEditor(editor); else addEditor(editor);
    setName(""); setExecutable(""); setEditingId(null); setMessage(editingId ? "Editor atualizado neste computador." : "Editor adicionado. A configuração fica neste computador.");
  };
  return <div className="space-y-5">
    <p className="m-0 text-[12px] leading-relaxed text-ink-2">Configure aplicativos locais para abrir a implementação selecionada. VS Code, Visual Studio e IntelliJ recebem a linha; outros editores recebem o arquivo.</p>
    {message && <p role="status" className="m-0 rounded-lg border border-line bg-field px-3 py-2 text-[12px] leading-relaxed text-ink">{message}</p>}
    {editors.length === 0 ? <p className="text-[12px] text-ink-3">Nenhum editor configurado.</p> : <ul className="m-0 list-none divide-y divide-line rounded-lg border border-line p-0">
      {editors.map(editor => <li key={editor.id} className="flex flex-wrap items-start gap-3 p-3">
        <EditorIcon kind={editor.kind} /><div className="min-w-0 flex-1"><div className="text-[12px] font-semibold text-ink">{editor.name} {defaultId === editor.id && <span className="chip">Padrão</span>}</div><div className="mt-1 break-all font-mono text-[10.5px] text-ink-2">{editor.executable}</div></div>
        <button type="button" className="btn !h-7" onClick={() => { setEditingId(editor.id); setName(editor.name); setExecutable(editor.executable); setKind(editor.kind); setMessage(""); }}>Editar</button>
        <button type="button" className="btn !h-7" onClick={() => check(editor.executable)} disabled={busy}>Verificar</button>
        {defaultId !== editor.id && <button type="button" className="btn !h-7" onClick={() => setDefault(editor.id)}>Tornar padrão</button>}
        <button type="button" className="btn btn-ghost btn-icon !h-7 !w-7" aria-label={`Remover ${editor.name}`} onClick={() => { removeEditor(editor.id); if (editingId === editor.id) { setEditingId(null); setName(""); setExecutable(""); } }}><Trash2 size={14} /></button>
      </li>)}
    </ul>}
    <div className="space-y-3 border-t border-line pt-4">
      <h3 className="m-0 text-[12.5px] font-semibold text-ink">{editingId ? "Editar editor" : "Adicionar editor"}</h3>
      <label className="block text-[11px] text-ink-2">Nome<input className="input mt-1" value={name} onChange={e => setName(e.target.value)} placeholder="Nome do editor" /></label>
      <label className="block text-[11px] text-ink-2">Compatibilidade<select className="input mt-1" value={kind} onChange={e => setKind(e.target.value as EditorKind)}><option value="vscode">Visual Studio Code</option><option value="intellij">IntelliJ IDEA</option><option value="visualstudio">Visual Studio</option><option value="custom">Outro editor (apenas arquivo)</option></select></label>
      <label className="block text-[11px] text-ink-2">Executável<span className="mt-1 flex gap-2"><input className="input min-w-0 flex-1" value={executable} onChange={e => setExecutable(e.target.value)} placeholder="Caminho completo do executável" /><button type="button" className="btn" onClick={async () => { try { const path = await pickEditorExecutable(); if (path) setExecutable(path); } catch (error) { setMessage(String(error)); } }}><FolderOpen size={14} />Selecionar</button></span></label>
      <div className="flex gap-2"><button type="button" className="btn" disabled={busy || !executable.trim()} onClick={() => check(executable.trim())}>Verificar caminho</button><button type="button" className="btn btn-primary" disabled={busy} onClick={add}><Plus size={14} />{editingId ? "Salvar alterações" : "Adicionar"}</button>{editingId && <button type="button" className="btn btn-ghost" onClick={() => { setEditingId(null); setName(""); setExecutable(""); setMessage(""); }}>Cancelar edição</button>}</div>
    </div>
  </div>;
}
