/* Sober geometric illustrations for empty and creation states.
   Built from theme tokens, so they follow dark/light and the chosen accent. */

export function EmptyEnvironmentsArt({ size = 220 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * 0.68}
      viewBox="0 0 220 150"
      role="img"
      aria-label="Ilustracao de ambientes conectados"
    >
      <g style={{ stroke: "var(--line-strong)" }} strokeWidth="1.4" fill="none" strokeDasharray="4 4">
        <path d="M70 62 L112 84" />
        <path d="M150 52 L116 80" />
        <path d="M112 90 L112 112" />
      </g>

      <g>
        <rect x="26" y="34" width="62" height="46" rx="12" style={{ fill: "color-mix(in srgb, var(--c-violet) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-violet) 50%, transparent)" }} strokeWidth="1.4" />
        <rect x="36" y="46" width="26" height="5" rx="2.5" style={{ fill: "var(--c-violet)" }} opacity="0.85" />
        <rect x="36" y="57" width="40" height="4" rx="2" style={{ fill: "var(--ink-3)" }} opacity="0.5" />
        <rect x="36" y="66" width="30" height="4" rx="2" style={{ fill: "var(--ink-3)" }} opacity="0.35" />
      </g>

      <g>
        <rect x="132" y="22" width="62" height="46" rx="12" style={{ fill: "color-mix(in srgb, var(--c-sky) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-sky) 50%, transparent)" }} strokeWidth="1.4" />
        <rect x="142" y="34" width="22" height="5" rx="2.5" style={{ fill: "var(--c-sky)" }} opacity="0.85" />
        <rect x="142" y="45" width="40" height="4" rx="2" style={{ fill: "var(--ink-3)" }} opacity="0.5" />
        <rect x="142" y="54" width="26" height="4" rx="2" style={{ fill: "var(--ink-3)" }} opacity="0.35" />
      </g>

      <g>
        <rect x="80" y="104" width="64" height="38" rx="12" style={{ fill: "color-mix(in srgb, var(--c-jade) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-jade) 50%, transparent)" }} strokeWidth="1.4" />
        <rect x="90" y="115" width="24" height="5" rx="2.5" style={{ fill: "var(--c-jade)" }} opacity="0.85" />
        <rect x="90" y="126" width="42" height="4" rx="2" style={{ fill: "var(--ink-3)" }} opacity="0.45" />
      </g>

      <circle cx="112" cy="84" r="7" style={{ fill: "var(--island-solid)", stroke: "var(--accent)" }} strokeWidth="1.6" />
      <circle cx="112" cy="84" r="2.6" style={{ fill: "var(--accent)" }} />
    </svg>
  );
}

export function NewEnvironmentArt({ color }: { color: string }) {
  const c = `var(--c-${color})`;
  return (
    <svg
      width="100%"
      height="92"
      viewBox="0 0 320 92"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="320" height="92" style={{ fill: `color-mix(in srgb, ${c} 14%, transparent)` }} />
      <g style={{ stroke: `color-mix(in srgb, ${c} 45%, transparent)` }} strokeWidth="1.3" fill="none" strokeDasharray="3 4">
        <path d="M58 56 C 100 20, 140 20, 176 46" />
        <path d="M176 46 C 214 70, 246 70, 276 34" />
      </g>
      <g>
        <rect x="34" y="42" width="48" height="32" rx="9" style={{ fill: "var(--island-solid)", stroke: `color-mix(in srgb, ${c} 55%, transparent)` }} strokeWidth="1.3" />
        <rect x="42" y="52" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect x="42" y="61" width="30" height="3.5" rx="1.75" style={{ fill: "var(--ink-3)" }} opacity="0.5" />

        <rect x="152" y="30" width="48" height="32" rx="9" style={{ fill: "var(--island-solid)", stroke: `color-mix(in srgb, ${c} 55%, transparent)` }} strokeWidth="1.3" />
        <rect x="160" y="40" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect x="160" y="49" width="30" height="3.5" rx="1.75" style={{ fill: "var(--ink-3)" }} opacity="0.5" />

        <rect x="252" y="16" width="48" height="32" rx="9" style={{ fill: "var(--island-solid)", stroke: `color-mix(in srgb, ${c} 55%, transparent)` }} strokeWidth="1.3" />
        <rect x="260" y="26" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect x="260" y="35" width="30" height="3.5" rx="1.75" style={{ fill: "var(--ink-3)" }} opacity="0.5" />
      </g>
    </svg>
  );
}

export function EmptyCanvasArt() {
  return (
    <svg width="168" height="112" viewBox="0 0 168 112" aria-hidden="true">
      <g style={{ stroke: "var(--line-strong)" }} strokeWidth="1.3" fill="none" strokeDasharray="3 4">
        <path d="M44 40 L84 62 L124 36" />
      </g>
      <rect x="18" y="24" width="44" height="30" rx="9" style={{ fill: "color-mix(in srgb, var(--c-sky) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-sky) 50%, transparent)" }} strokeWidth="1.3" />
      <rect x="102" y="18" width="44" height="30" rx="9" style={{ fill: "color-mix(in srgb, var(--c-jade) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-jade) 50%, transparent)" }} strokeWidth="1.3" />
      <rect x="62" y="62" width="44" height="30" rx="9" style={{ fill: "color-mix(in srgb, var(--c-amber) 18%, transparent)", stroke: "color-mix(in srgb, var(--c-amber) 50%, transparent)" }} strokeWidth="1.3" />
    </svg>
  );
}
