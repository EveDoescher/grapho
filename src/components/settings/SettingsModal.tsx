import { useEffect, useRef, useState } from "react";
import {
  Cpu,
  Code2,
  Database,
  Info,
  Keyboard,
  Moon,
  Monitor,
  Palette,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { apiGetStorageStats, apiVacuumDatabase } from "../../lib/tauriClient";
import type { StorageStats } from "../../types/grapho";
import { EditorSettings } from "./EditorSettings";

type SettingsSection = "appearance" | "editors" | "indexing" | "storage" | "about";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsModal() {
  const open = useWorkspaceStore((s) => s.settingsOpen);
  const setOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const initialSection = useWorkspaceStore(s => s.settingsInitialSection);
  const themePreference = useWorkspaceStore((s) => s.themePreference);
  const setThemePreference = useWorkspaceStore((s) => s.setThemePreference);
  const showSupportLayer = useWorkspaceStore((s) => s.showSupportLayer);
  const setShowSupportLayer = useWorkspaceStore((s) => s.setShowSupportLayer);
  const monitoringEnabled = useWorkspaceStore(s => s.monitoringEnabled);
  const setMonitoringEnabled = useWorkspaceStore(s => s.setMonitoringEnabled);

  const dialogRef = useRef<HTMLDivElement>(null);
  const excludedDirectories = useWorkspaceStore(s => s.excludedDirectories);
  const setExcludedDirectories = useWorkspaceStore(s => s.setExcludedDirectories);
  const codeFontSize = useWorkspaceStore(s => s.codeFontSize);
  const codeWrap = useWorkspaceStore(s => s.codeWrap);
  const setCodeFontSize = useWorkspaceStore(s => s.setCodeFontSize);
  const setCodeWrap = useWorkspaceStore(s => s.setCodeWrap);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState("");

  const [section, setSection] = useState<SettingsSection>("appearance");
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  useEffect(() => { if (open) setSection(initialSection); }, [open, initialSection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    setStorageError(null);
    apiGetStorageStats().then(value => { if (!cancelled) setStats(value); }).catch(err => { if (!cancelled) setStorageError(String(err)); });
    return () => { cancelled = true; previous?.focus(); };
  }, [open]);

  if (!open) return null;

  const nav: { id: SettingsSection; label: string; Icon: typeof Palette }[] = [
    { id: "appearance", label: "Aparencia", Icon: Palette },
    { id: "editors", label: "Editores externos", Icon: Code2 },
    { id: "indexing", label: "Analise e Filtros", Icon: Cpu },
    { id: "storage", label: "Armazenamento Local", Icon: Database },
    { id: "about", label: "Atalhos e Sobre", Icon: Info },
  ];

  const handleVacuum = async () => {
    setOptimizing(true);
    setStorageError(null);
    setStorageStatus("");
    try {
      const updated = await apiVacuumDatabase();
      setStats(updated);
      setStorageStatus("Banco local compactado.");
    } catch (err) {
      setStorageError(String(err));
    } finally {
      setOptimizing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0, 0, 0, 0.45)", backdropFilter: "blur(4px)" }}
      onClick={() => setOpen(false)}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])];
          const first = items[0]; const last = items[items.length - 1];
          if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last?.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        }}
        role="dialog"
        aria-label="Configuracoes do Grapho"
        className="island flex h-[500px] w-full max-w-[740px] overflow-hidden"
        style={{ background: "var(--island-solid)", boxShadow: "var(--shadow-pop)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Settings Nav */}
        <aside className="w-[210px] shrink-0 border-r border-line bg-island-2 p-3">
          <div className="px-2 pb-3 text-[13px] font-semibold text-ink">
            Configuracoes
          </div>
          <nav className="space-y-1">
            {nav.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-selected={section === id}
                onClick={() => setSection(id)}
                className="row flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] font-medium text-ink"
              >
                <Icon size={16} strokeWidth={1.7} className="text-ink-2" />
                {label}
              </button>
            ))}
          </nav>
        </aside>

        {/* Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[44px] shrink-0 items-center justify-between border-b border-line px-5">
            <span className="text-[13.5px] font-semibold text-ink">
              {nav.find((n) => n.id === section)?.label}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Fechar configuracoes"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {storageError && section === "storage" && <p role="alert" className="text-[12px] text-ink">Não foi possível acessar o armazenamento: {storageError}</p>}
            {storageStatus && section === "storage" && <p role="status" className="text-[12px] text-ink">{storageStatus}</p>}
            {section === "editors" && <EditorSettings />}
            {section === "appearance" && (
              <div className="space-y-5">
                <div>
                  <div className="text-[12.5px] font-semibold text-ink">
                    Tema da Interface
                  </div>
                  <p className="m-0 mt-0.5 text-[12px] text-ink-2">
                    Escolha um tema ou acompanhe a aparência do sistema operacional.
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setThemePreference("dark")}
                      aria-pressed={themePreference === "dark"}
                      className="flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors"
                      style={{
                        background:
                          themePreference === "dark"
                            ? "color-mix(in srgb, var(--accent) 12%, var(--field))"
                            : "var(--field)",
                        borderColor:
                          themePreference === "dark" ? "var(--accent)" : "var(--line-strong)",
                      }}
                    >
                      <Moon size={18} style={{ color: "var(--c-sky)" }} />
                      <div>
                        <div className="text-[12.5px] font-semibold text-ink">
                          Escuro Fosco
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-3">
                          Grafite aveludado
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setThemePreference("light")}
                      aria-pressed={themePreference === "light"}
                      className="flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors"
                      style={{
                        background:
                          themePreference === "light"
                            ? "color-mix(in srgb, var(--accent) 12%, var(--field))"
                            : "var(--field)",
                        borderColor:
                          themePreference === "light" ? "var(--accent)" : "var(--line-strong)",
                      }}
                    >
                      <Sun size={18} style={{ color: "var(--c-amber)" }} />
                      <div>
                        <div className="text-[12.5px] font-semibold text-ink">
                          Claro Fosco
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-3">
                          Papel fosco suave
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setThemePreference("system")}
                      aria-pressed={themePreference === "system"}
                      className="flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors"
                      style={{
                        background:
                          themePreference === "system"
                            ? "color-mix(in srgb, var(--accent) 12%, var(--field))"
                            : "var(--field)",
                        borderColor:
                          themePreference === "system" ? "var(--accent)" : "var(--line-strong)",
                      }}
                    >
                      <Monitor size={18} style={{ color: "var(--c-violet)" }} />
                      <div>
                        <div className="text-[12.5px] font-semibold text-ink">
                          Sistema
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-3">
                          Automático pelo SO
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-line bg-field p-3.5">
                  <div className="text-[12.5px] font-semibold text-ink">
                    Leitura de Código
                  </div>
                  <label className="flex items-center justify-between gap-3 text-[12px] text-ink-2">
                    <span>Tamanho da fonte do código</span>
                    <select
                      className="input !w-24"
                      value={codeFontSize}
                      onChange={(e) => setCodeFontSize(Number(e.target.value))}
                    >
                      {[10, 11, 12, 13, 14, 16, 18, 20].map((size) => (
                        <option key={size} value={size}>
                          {size} px
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-[12px] text-ink-2">
                    <span>Quebrar linhas longas automaticamente</span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-accent"
                      checked={codeWrap}
                      onChange={(e) => setCodeWrap(e.target.checked)}
                    />
                  </label>
                </div>
              </div>
            )}

            {section === "indexing" && (
              <div className="space-y-4">
                <label className="flex items-start justify-between gap-4 rounded-xl border border-line bg-field p-3.5"><span><span className="block text-[12.5px] font-semibold text-ink">Verificar alterações locais</span><span className="mt-1 block text-[11.5px] text-ink-2">Compara arquivos relevantes a cada 30 segundos enquanto o ambiente está aberto. A atualização da análise é manual.</span></span><input type="checkbox" className="mt-1 h-4 w-4" checked={monitoringEnabled} onChange={e => setMonitoringEnabled(e.target.checked)} /></label>
                <label className="block text-[12px] text-ink">Pastas adicionais a ignorar<textarea className="input mt-2 !h-20" value={excludedDirectories} onChange={e => setExcludedDirectories(e.target.value)} placeholder="Uma pasta por linha: generated ou modulo/src/generated" /></label>
                <p className="m-0 text-[11px] text-ink-2">Use nomes de pastas, sem caminhos. Aplicado ao adicionar ou reindexar projetos; não altera os arquivos originais. Os diretórios padrão abaixo continuam excluídos.</p>
                <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-field p-3.5">
                  <div>
                    <div className="text-[12.5px] font-semibold text-ink">
                      Exibir camada de apoio por padrao
                    </div>
                    <p className="m-0 mt-0.5 text-[11.5px] text-ink-2">
                      Inclui DTOs simples, classes de erro e utilitarios na visao de Camadas.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Exibir camada de apoio por padrão"
                    checked={showSupportLayer}
                    onChange={(e) => setShowSupportLayer(e.target.checked)}
                    className="mt-1 h-4 w-4 cursor-pointer accent-accent"
                  />
                </div>

                <div className="rounded-xl border border-line bg-field p-3.5">
                  <div className="text-[12.5px] font-semibold text-ink">
                    Diretorios ignorados na leitura
                  </div>
                  <p className="m-0 mt-0.5 text-[11.5px] text-ink-2">
                    Pastas de build e controle de versao ignoradas para manter a leitura instantanea:
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {[".git", ".svn", "target", "build", "node_modules", ".idea", ".vscode", "out", "bin", ".gradle"].map(
                      (dir) => (
                        <span key={dir} className="chip">
                          {dir}
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === "storage" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-field p-4 space-y-2.5">
                  <div className="text-[12.5px] font-semibold text-ink">
                    Banco SQLite Local
                  </div>
                  <div className="break-all font-mono text-[11px] text-ink-2">
                    {stats?.dbPath ?? "Carregando caminho..."}
                  </div>

                  {stats && (
                    <div className="grid grid-cols-4 gap-2 pt-2">
                      <div className="rounded-lg border border-line bg-island-2 p-2.5">
                        <div className="text-[10.5px] text-ink-3">Tamanho</div>
                        <div className="font-mono text-[13px] font-semibold text-ink">
                          {formatBytes(stats.dbSizeBytes)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-island-2 p-2.5">
                        <div className="text-[10.5px] text-ink-3">Ambientes</div>
                        <div className="font-mono text-[13px] font-semibold text-ink">
                          {stats.environmentsCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-island-2 p-2.5">
                        <div className="text-[10.5px] text-ink-3">Projetos</div>
                        <div className="font-mono text-[13px] font-semibold text-ink">
                          {stats.projectsCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-island-2 p-2.5">
                        <div className="text-[10.5px] text-ink-3">Estruturas</div>
                        <div className="font-mono text-[13px] font-semibold text-ink">
                          {stats.symbolsCount}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      className="btn"
                      onClick={handleVacuum}
                      disabled={optimizing}
                    >
                      {optimizing ? "Compactando..." : "Otimizar banco local (VACUUM)"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === "about" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-field p-4">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    <ShieldCheck size={17} style={{ color: "var(--c-jade)" }} />
                    Grapho Desktop · v0.1.0
                  </div>
                  <p className="m-0 mt-1.5 text-[12px] leading-relaxed text-ink-2">
                    Analisador estrutural 100% local e somente-leitura. Nenhum codigo-fonte e enviado pela rede e nenhum arquivo e criado ou alterado dentro dos repositorios indexados.
                  </p>
                </div>

                <div className="rounded-xl border border-line bg-field p-4">
                  <div className="mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                    <Keyboard size={15} className="text-ink-2" />
                    Atalhos de Teclado
                  </div>
                  <div className="space-y-2 text-[12px]">
                    {[
                      ["Ctrl + K", "Busca rapida global (projetos, endpoints, classes, tabelas)"],
                      ["Alt + Seta Esquerda", "Voltar no historico de navegacao"],
                      ["Alt + Seta Direita", "Avancar no historico de navegacao"],
                      ["Ctrl + ,", "Abrir configuracoes"],
                    ].map(([keys, desc]) => (
                      <div key={keys} className="flex items-center justify-between gap-3">
                        <span className="text-ink-2">{desc}</span>
                        <span className="chip">{keys}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
