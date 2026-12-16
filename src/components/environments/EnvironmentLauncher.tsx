import { FormEvent, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  FolderKanban,
  Layers,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { isTauriRuntime } from "../../lib/tauriClient";
import { ENV_COLORS } from "../../lib/palette";
import { ENV_ICONS, EnvTile } from "../icons/EnvIcons";
import { LanguageIcon } from "../icons/LanguageIcon";
import { EmptyEnvironmentsArt, NewEnvironmentArt } from "../icons/Illustrations";
import { ThemeToggle } from "../shared/ThemeToggle";
import { SettingsModal } from "../settings/SettingsModal";

export function EnvironmentLauncher() {
  const recentEnvironments = useWorkspaceStore(s => s.recentEnvironments);
  const recentProjects = useWorkspaceStore(s => s.recentProjects);
  const openRecentProject = useWorkspaceStore(s => s.openRecentProject);
  const [onlyRecent, setOnlyRecent] = useState(false);
  const environments = useWorkspaceStore((s) => s.environments);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const errorMessage = useWorkspaceStore((s) => s.errorMessage);
  const createNewEnvironment = useWorkspaceStore((s) => s.createNewEnvironment);
  const openEnvironment = useWorkspaceStore((s) => s.openEnvironment);
  const removeEnvironment = useWorkspaceStore((s) => s.removeEnvironment);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("violet");
  const [icon, setIcon] = useState("layers");
  const [filter, setFilter] = useState("");

  const desktopActive = isTauriRuntime();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createNewEnvironment(name.trim(), description.trim(), color, icon);
    setName("");
    setDescription("");
  };

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const ordered = [...environments].filter(env => !onlyRecent || recentEnvironments[env.id]).sort((a, b) => (recentEnvironments[b.id] ?? 0) - (recentEnvironments[a.id] ?? 0));
    if (!q) return ordered;
    return ordered.filter(
      (env) =>
        env.name.toLowerCase().includes(q) ||
        env.description.toLowerCase().includes(q)
    );
  }, [environments, filter, onlyRecent, recentEnvironments]);

  return (
    <div className="flex h-screen w-screen gap-1.5 p-1.5 select-none">
      {/* Brand rail */}
      <aside className="island flex w-[216px] shrink-0 flex-col justify-between p-4">
        <div>
          <div className="flex items-center gap-2.5 pb-4">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px]"
              style={{
                background: "color-mix(in srgb, var(--accent) 22%, transparent)",
                border: "1px solid color-mix(in srgb, var(--accent) 45%, transparent)",
                color: "var(--accent)",
              }}
            >
              <Layers size={19} strokeWidth={1.8} />
            </span>
            <div>
              <div className="text-[15px] font-semibold leading-none text-ink">
                Grapho
              </div>
              <div className="mt-1 font-mono text-[10.5px] text-ink-3">
                v0.1.0
              </div>
            </div>
          </div>

          <nav>
            <button className="row mb-1 w-full px-2.5 py-2 text-left text-[12.5px] text-ink" aria-pressed={onlyRecent} onClick={() => setOnlyRecent(!onlyRecent)}>{onlyRecent ? "Mostrar todos os ambientes" : "Abertos recentemente"}</button>
            <div
              className="row flex items-center gap-2.5 px-2.5 py-2 text-[12.5px] font-medium text-ink"
              aria-selected="true"
            >
              <FolderKanban size={18} strokeWidth={1.7} style={{ color: "var(--c-violet)" }} />
              Ambientes
            </div>
          </nav>
        </div>

        <div className="space-y-3">
          <div className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-3">
            <ShieldCheck size={15} strokeWidth={1.7} className="mt-0.5 shrink-0" style={{ color: "var(--c-jade)" }} />
            <span>
              Leitura somente local. Seus repositorios nunca sao alterados nem enviados.
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <span className="text-[11px] text-ink-3">Preferencias</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Configuracoes (Ctrl+,)"
                aria-label="Configuracoes"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={16} strokeWidth={1.7} />
              </button>
              <ThemeToggle />
            </div>
          </div>
        </div>
      </aside>

      {/* Gallery */}
      <main className="island flex min-w-0 flex-1 flex-col">
        {!desktopActive && (
          <div
            className="flex items-center gap-2 border-b px-5 py-2 text-[12px]"
            style={{
              color: "var(--c-rose)",
              background: "color-mix(in srgb, var(--c-rose) 12%, transparent)",
              borderColor: "color-mix(in srgb, var(--c-rose) 30%, transparent)",
            }}
          >
            <AlertCircle size={15} strokeWidth={1.8} className="shrink-0" />
            <span>
              Voce esta no navegador. Use a janela Desktop (grapho.exe) para acessar pastas e o banco local.
            </span>
          </div>
        )}

        {errorMessage && (
          <div
            className="border-b px-5 py-2 text-[12px]"
            style={{
              color: "var(--c-rose)",
              background: "color-mix(in srgb, var(--c-rose) 12%, transparent)",
              borderColor: "color-mix(in srgb, var(--c-rose) 30%, transparent)",
            }}
          >
            {errorMessage}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h1 className="m-0 text-[18px] font-semibold text-ink">Ambientes</h1>
            <p className="m-0 mt-0.5 text-[12px] text-ink-2">
              Agrupe projetos que se conectam e explore a arquitetura como um todo.
            </p>
          </div>
          <div className="relative w-[240px]">
            <Search
              size={15}
              strokeWidth={1.8}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <input
              type="search"
              aria-label="Buscar ambiente"
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Buscar ambiente"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!onlyRecent && !filter.trim() && recentProjects.some(p => environments.some(e => e.id === p.environmentId)) && (
            <section className="mb-6" aria-labelledby="recent-projects-title">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 id="recent-projects-title" className="m-0 text-[13px] font-semibold text-ink">Projetos recentes</h2>
                <span className="text-[11px] text-ink-3">Abre o ambiente e foca o projeto</span>
              </div>
              <ul className="m-0 list-none divide-y divide-line rounded-lg border border-line p-0">
                {recentProjects.filter(p => environments.some(e => e.id === p.environmentId)).slice(0, 8).map(project => (
                  <li key={`${project.environmentId}:${project.projectId}`}>
                    <button type="button" disabled={isLoading} onClick={() => openRecentProject(project.environmentId, project.projectId)}
                      className="row flex w-full items-center gap-3 px-3 py-2 text-left">
                      <LanguageIcon language={project.language} size={22} />
                      <span className="min-w-0 flex-1"><span className="block break-words text-[12px] font-semibold text-ink">{project.name}</span>
                        <span className="block break-all font-mono text-[10.5px] text-ink-3">{project.environmentName} · {project.rootPath}</span></span>
                      <ArrowRight size={14} className="shrink-0 text-ink-2" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {filtered.length === 0 ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center">
              <EmptyEnvironmentsArt />
              <div className="mt-4 text-[14px] font-semibold text-ink">
                {environments.length === 0
                  ? "Nenhum ambiente por aqui ainda"
                  : "Nada corresponde a essa busca"}
              </div>
              <p className="m-0 mt-1 max-w-[360px] text-[12px] leading-relaxed text-ink-2">
                {environments.length === 0
                  ? "Crie o primeiro no painel ao lado, escolhendo uma cor e um icone, e depois adicione os projetos que fazem parte dele."
                  : "Tente outro termo ou limpe o campo de busca."}
              </p>
            </div>
          ) : (
            <ul className="m-0 grid list-none gap-2.5 p-0">
              {filtered.map((env) => (
                <li key={env.id}>
                  <div className="row group flex items-center gap-4 border border-line px-4 py-3.5 hover:border-line-strong">
                    <EnvTile color={env.color} icon={env.icon} size={46} />

                    <button
                      type="button"
                      onClick={() => openEnvironment(env.id)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-ink">
                          {env.name}
                        </span>
                        <span className="chip">
                          {env.projectsCount}{" "}
                          {env.projectsCount === 1 ? "projeto" : "projetos"}
                        </span>
                        <span className="chip">{env.totalClasses} estruturas</span>
                      </div>
                      {env.description && (
                        <div className="mt-1 text-[12px] text-ink-2">
                          {env.description}
                        </div>
                      )}
                      {env.languages.length > 0 && (
                        <div className="mt-2 flex items-center gap-1.5">
                          {env.languages.map((lang) => (
                            <LanguageIcon key={lang} language={lang} size={20} />
                          ))}
                        </div>
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => openEnvironment(env.id)}
                      >
                        Abrir
                        <ArrowRight size={14} strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title="Excluir ambiente"
                        aria-label={`Excluir ambiente ${env.name}`}
                        onClick={() => removeEnvironment(env.id)}
                      >
                        <Trash2 size={15} strokeWidth={1.7} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      {/* New environment studio */}
      <section className="island flex w-[340px] shrink-0 flex-col overflow-hidden">
        <div className="relative">
          <NewEnvironmentArt color={color} />
          <div className="absolute -bottom-6 left-5">
            <EnvTile color={color} icon={icon} size={52} />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5 pt-9">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-ink">Novo ambiente</h2>
            <p className="m-0 mt-0.5 text-[12px] leading-relaxed text-ink-2">
              Um espaco para um conjunto de projetos relacionados.
            </p>
          </div>

          <div>
            <label htmlFor="env-name" className="mb-1.5 block text-[11.5px] font-medium text-ink-2">
              Nome
            </label>
            <input
              id="env-name"
              className="input"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do ambiente"
            />
          </div>

          <div>
            <label htmlFor="env-desc" className="mb-1.5 block text-[11.5px] font-medium text-ink-2">
              Descricao (opcional)
            </label>
            <textarea
              id="env-desc"
              rows={2}
              className="input"
              style={{ height: "auto", padding: "7px 10px", resize: "none" }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Para que serve este conjunto"
            />
          </div>

          <div>
            <div className="mb-1.5 text-[11.5px] font-medium text-ink-2">Cor</div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor do ambiente">
              {ENV_COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={color === c.key}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => setColor(c.key)}
                  className="h-7 w-7 cursor-pointer rounded-full transition-transform hover:scale-110"
                  style={{
                    background: `var(--c-${c.key})`,
                    boxShadow:
                      color === c.key
                        ? "0 0 0 2px var(--island-solid), 0 0 0 4px var(--ink)"
                        : "none",
                  }}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11.5px] font-medium text-ink-2">Icone</div>
            <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Icone do ambiente">
              {ENV_ICONS.map(({ key, label, Icon }) => {
                const active = icon === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={label}
                    title={label}
                    onClick={() => setIcon(key)}
                    className="flex h-9 cursor-pointer items-center justify-center rounded-lg border transition-colors"
                    style={{
                      color: active ? `var(--c-${color})` : "var(--ink-2)",
                      background: active
                        ? `color-mix(in srgb, var(--c-${color}) 18%, transparent)`
                        : "var(--field)",
                      borderColor: active
                        ? `color-mix(in srgb, var(--c-${color}) 55%, transparent)`
                        : "var(--line-strong)",
                    }}
                  >
                    <Icon size={18} strokeWidth={1.7} />
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary mt-auto"
            style={{ height: 34 }}
            disabled={isLoading || !name.trim()}
          >
            <Plus size={16} strokeWidth={2} />
            Criar e adicionar projetos
          </button>
        </form>
      </section>
      <SettingsModal />
    </div>
  );
}
