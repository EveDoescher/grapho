/* IntelliJ-style code symbol glyphs: a colored disc with a single letter. */

const SYMBOLS: Record<string, { letter: string; color: string }> = {
  Class: { letter: "C", color: "sky" },
  Interface: { letter: "I", color: "jade" },
  Enum: { letter: "E", color: "violet" },
  Record: { letter: "R", color: "teal" },
  Annotation: { letter: "@", color: "amber" },
  Program: { letter: "P", color: "orange" },
  Copybook: { letter: "B", color: "amber" },
  WebPage: { letter: "W", color: "jade" },
  Method: { letter: "m", color: "amber" },
  Field: { letter: "f", color: "orchid" },
};

export function SymbolIcon({
  kind,
  size = 18,
}: {
  kind: string;
  size?: number;
}) {
  const meta = SYMBOLS[kind] ?? SYMBOLS.Class;
  const c = `var(--c-${meta.color})`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      role="img"
      aria-label={kind}
      className="shrink-0"
    >
      <circle
        cx="10"
        cy="10"
        r="8.6"
        style={{
          fill: `color-mix(in srgb, ${c} 20%, transparent)`,
          stroke: c,
        }}
        strokeWidth="1.3"
      />
      <text
        x="10"
        y="13.6"
        textAnchor="middle"
        fontSize="10.5"
        fontWeight="700"
        fontFamily="var(--font-mono)"
        style={{ fill: c }}
      >
        {meta.letter}
      </text>
    </svg>
  );
}
