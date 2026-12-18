/* IntelliJ-style code symbol glyphs: a colored disc with a single letter. */
import { diagramColor, diagramSymbolColor } from "../../lib/palette";

const SYMBOLS: Record<string, string> = {
  Class: "C", Object: "O", Interface: "I", Enum: "E", Record: "R", Annotation: "@",
  Program: "P", Copybook: "B", WebPage: "W", Method: "m", Field: "f",
};

export function SymbolIcon({
  kind,
  stereotype,
  size = 18,
}: {
  kind: string;
  stereotype?: string;
  size?: number;
}) {
  const resolvedKind = kind === "Class" && stereotype === "PAYLOAD" ? "Object" : kind;
  const c = diagramColor(diagramSymbolColor(kind, stereotype));
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      role="img"
      aria-label={resolvedKind}
      className="shrink-0"
    >
      <circle
        cx="10"
        cy="10"
        r="8.6"
        style={{
          fill: `color-mix(in srgb, ${c} var(--diagram-glyph-strength), var(--island-solid))`,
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
        {SYMBOLS[resolvedKind] ?? SYMBOLS.Class}
      </text>
    </svg>
  );
}
