export function EnumValues({ values, compact = false }: { values: string[]; compact?: boolean }) {
  const text = values.length ? values.join(" · ") : "Nenhum valor identificado";
  return (
    <div className="min-w-0 text-[10px] [overflow-wrap:anywhere]">
      <span className="font-semibold text-[var(--c-violet)]">Valores declarados no enum</span>
      <span className={compact ? "block line-clamp-2 text-ink-2" : "ml-1 text-ink-2"} title={compact ? text : undefined}>
        {text}
      </span>
    </div>
  );
}
