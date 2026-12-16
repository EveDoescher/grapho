/* Authored technical vector illustrations & procedural topology previews.
   100% token-driven so Dark Frosted and Light Frosted themes render with crisp contrast. */

export function GraphoBrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label="Grapho"
      className="shrink-0"
    >
      <rect
        x="0"
        y="0"
        width="40"
        height="40"
        rx="11"
        style={{
          fill: "color-mix(in srgb, var(--accent) 16%, var(--island-2))",
        }}
      />
      {/* Routed topology wires */}
      <path
        d="M11.5 20 C 15.5 20, 16 12.5, 20.5 12.5"
        fill="none"
        style={{ stroke: "var(--c-jade)" }}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M11.5 20 C 15.5 20, 16 27.5, 20.5 27.5"
        fill="none"
        style={{ stroke: "var(--c-sky)" }}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M20.5 12.5 C 25 12.5, 25.5 20, 29.5 20"
        fill="none"
        style={{ stroke: "var(--c-violet)" }}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M20.5 27.5 C 25 27.5, 25.5 20, 29.5 20"
        fill="none"
        style={{ stroke: "var(--c-teal)" }}
        strokeWidth="1.7"
        strokeLinecap="round"
      />

      {/* Entry node (Jade) */}
      <circle
        cx="10.5"
        cy="20"
        r="3.4"
        style={{ fill: "var(--island-solid)", stroke: "var(--c-jade)" }}
        strokeWidth="2"
      />
      {/* Top hub node (Violet) */}
      <rect
        x="17.3"
        y="9.3"
        width="6.4"
        height="6.4"
        rx="2"
        style={{ fill: "var(--island-solid)", stroke: "var(--c-violet)" }}
        strokeWidth="1.9"
      />
      {/* Bottom hub node (Sky) */}
      <rect
        x="17.3"
        y="24.3"
        width="6.4"
        height="6.4"
        rx="2"
        style={{ fill: "var(--island-solid)", stroke: "var(--c-sky)" }}
        strokeWidth="1.9"
      />
      {/* Target boundary node (Teal/Amber) */}
      <circle
        cx="29.5"
        cy="20"
        r="3.4"
        style={{ fill: "var(--c-amber)", stroke: "var(--island-solid)" }}
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function WelcomeBlueprintArt() {
  return (
    <svg
      width="100%"
      height="216"
      viewBox="0 0 520 216"
      role="img"
      aria-label="Esquema visual de arquitetura, fluxo e fronteiras externas"
      className="block select-none"
    >
      {/* Zone backdrops */}
      <rect
        x="10"
        y="12"
        width="132"
        height="192"
        rx="12"
        style={{
          fill: "color-mix(in srgb, var(--c-jade) 6%, transparent)",
          stroke: "color-mix(in srgb, var(--c-jade) 28%, var(--line-strong))",
        }}
        strokeWidth="1.2"
        strokeDasharray="4 4"
      />
      <text
        x="22"
        y="29"
        style={{ fill: "var(--c-jade)" }}
        fontSize="9.5"
        fontFamily="var(--font-mono)"
        fontWeight="700"
      >
        ENTRADAS
      </text>

      <rect
        x="156"
        y="12"
        width="206"
        height="192"
        rx="12"
        style={{
          fill: "color-mix(in srgb, var(--c-violet) 6%, transparent)",
          stroke: "color-mix(in srgb, var(--c-violet) 28%, var(--line-strong))",
        }}
        strokeWidth="1.2"
        strokeDasharray="4 4"
      />
      <text
        x="168"
        y="29"
        style={{ fill: "var(--c-violet)" }}
        fontSize="9.5"
        fontFamily="var(--font-mono)"
        fontWeight="700"
      >
        SERVIÇOS &amp; FLUXO
      </text>

      <rect
        x="376"
        y="12"
        width="134"
        height="192"
        rx="12"
        style={{
          fill: "color-mix(in srgb, var(--c-teal) 6%, transparent)",
          stroke: "color-mix(in srgb, var(--c-teal) 28%, var(--line-strong))",
        }}
        strokeWidth="1.2"
        strokeDasharray="4 4"
      />
      <text
        x="388"
        y="29"
        style={{ fill: "var(--c-teal)" }}
        fontSize="9.5"
        fontFamily="var(--font-mono)"
        fontWeight="700"
      >
        FRONTEIRAS
      </text>

      {/* Connector wires */}
      <g fill="none" strokeWidth="1.6" strokeLinecap="round">
        <path
          d="M128 72 C 150 72, 154 78, 174 78"
          style={{ stroke: "var(--c-jade)" }}
        />
        <path
          d="M128 146 C 152 146, 152 94, 174 94"
          style={{ stroke: "var(--c-sky)" }}
        />
        <path
          d="M300 84 C 318 84, 316 144, 274 144"
          style={{ stroke: "var(--c-amber)" }}
          strokeDasharray="3 3"
        />
        <path
          d="M300 76 C 344 76, 352 72, 390 72"
          style={{ stroke: "var(--c-orange)" }}
        />
        <path
          d="M312 152 C 350 152, 356 146, 390 146"
          style={{ stroke: "var(--c-teal)" }}
        />
      </g>

      {/* REST Port Card */}
      <g>
        <rect
          x="22"
          y="48"
          width="106"
          height="48"
          rx="10"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-jade) 52%, var(--line-strong))",
          }}
          strokeWidth="1.3"
        />
        <rect
          x="30"
          y="57"
          width="32"
          height="13"
          rx="4"
          style={{ fill: "color-mix(in srgb, var(--c-jade) 22%, transparent)" }}
        />
        <text
          x="35"
          y="66.5"
          style={{ fill: "var(--c-jade)" }}
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fontWeight="700"
        >
          POST
        </text>
        <rect
          x="30"
          y="76"
          width="74"
          height="5"
          rx="2.5"
          style={{ fill: "var(--ink-2)" }}
          opacity="0.65"
        />
        <circle cx="128" cy="72" r="3.5" style={{ fill: "var(--c-jade)" }} />
      </g>

      {/* SOAP Port Card */}
      <g>
        <rect
          x="22"
          y="122"
          width="106"
          height="48"
          rx="10"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-sky) 52%, var(--line-strong))",
          }}
          strokeWidth="1.3"
        />
        <rect
          x="30"
          y="131"
          width="34"
          height="13"
          rx="4"
          style={{ fill: "color-mix(in srgb, var(--c-sky) 22%, transparent)" }}
        />
        <text
          x="35"
          y="140.5"
          style={{ fill: "var(--c-sky)" }}
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fontWeight="700"
        >
          WSDL
        </text>
        <rect
          x="30"
          y="150"
          width="68"
          height="5"
          rx="2.5"
          style={{ fill: "var(--ink-2)" }}
          opacity="0.65"
        />
        <circle cx="128" cy="146" r="3.5" style={{ fill: "var(--c-sky)" }} />
      </g>

      {/* Core Service Multi-compartment Node */}
      <g>
        <rect
          x="174"
          y="48"
          width="126"
          height="66"
          rx="11"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-violet) 58%, var(--line-strong))",
          }}
          strokeWidth="1.4"
        />
        <rect
          x="175"
          y="49"
          width="124"
          height="21"
          rx="10"
          style={{ fill: "color-mix(in srgb, var(--c-violet) 18%, transparent)" }}
        />
        <circle cx="186" cy="59.5" r="5.5" style={{ fill: "var(--c-violet)" }} />
        <text
          x="183.7"
          y="62.5"
          style={{ fill: "var(--accent-ink)" }}
          fontSize="8"
          fontFamily="var(--font-mono)"
          fontWeight="700"
        >
          C
        </text>
        <rect
          x="197"
          y="57"
          width="74"
          height="5"
          rx="2.5"
          style={{ fill: "var(--ink)" }}
          opacity="0.85"
        />
        <rect
          x="184"
          y="80"
          width="88"
          height="4.5"
          rx="2.2"
          style={{ fill: "var(--ink-2)" }}
          opacity="0.55"
        />
        <rect
          x="184"
          y="92"
          width="66"
          height="4.5"
          rx="2.2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.55"
        />
        <circle cx="174" cy="78" r="3.5" style={{ fill: "var(--c-violet)" }} />
        <circle cx="300" cy="76" r="3.5" style={{ fill: "var(--c-violet)" }} />
      </g>

      {/* AST Condition Gate Pill */}
      <g>
        <rect
          x="206"
          y="132"
          width="106"
          height="40"
          rx="10"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-amber) 55%, var(--line-strong))",
          }}
          strokeWidth="1.3"
        />
        <polygon
          points="221,145 227,152 221,159 215,152"
          style={{ fill: "var(--c-amber)" }}
        />
        <rect
          x="234"
          y="146"
          width="64"
          height="4.5"
          rx="2.2"
          style={{ fill: "var(--c-amber)" }}
          opacity="0.85"
        />
        <rect
          x="234"
          y="156"
          width="46"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.55"
        />
        <circle cx="312" cy="152" r="3.5" style={{ fill: "var(--c-amber)" }} />
      </g>

      {/* External Host / CICS Node */}
      <g>
        <rect
          x="390"
          y="48"
          width="108"
          height="48"
          rx="10"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-orange) 52%, var(--line-strong))",
          }}
          strokeWidth="1.3"
        />
        <rect
          x="398"
          y="57"
          width="42"
          height="13"
          rx="4"
          style={{ fill: "color-mix(in srgb, var(--c-orange) 22%, transparent)" }}
        />
        <text
          x="403"
          y="66.5"
          style={{ fill: "var(--c-orange)" }}
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fontWeight="700"
        >
          HOST
        </text>
        <rect
          x="398"
          y="76"
          width="76"
          height="5"
          rx="2.5"
          style={{ fill: "var(--ink-2)" }}
          opacity="0.65"
        />
        <circle cx="390" cy="72" r="3.5" style={{ fill: "var(--c-orange)" }} />
      </g>

      {/* Database SQL Node */}
      <g>
        <rect
          x="390"
          y="122"
          width="108"
          height="48"
          rx="10"
          style={{
            fill: "var(--island-solid)",
            stroke: "color-mix(in srgb, var(--c-teal) 52%, var(--line-strong))",
          }}
          strokeWidth="1.3"
        />
        <rect
          x="398"
          y="131"
          width="32"
          height="13"
          rx="4"
          style={{ fill: "color-mix(in srgb, var(--c-teal) 22%, transparent)" }}
        />
        <text
          x="403"
          y="140.5"
          style={{ fill: "var(--c-teal)" }}
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          fontWeight="700"
        >
          SQL
        </text>
        <rect
          x="398"
          y="150"
          width="72"
          height="5"
          rx="2.5"
          style={{ fill: "var(--ink-2)" }}
          opacity="0.65"
        />
        <circle cx="390" cy="146" r="3.5" style={{ fill: "var(--c-teal)" }} />
      </g>
    </svg>
  );
}

export function EnvironmentTopologyPreview({
  color,
  projectNames,
  linksCount = 0,
}: {
  color: string;
  projectNames: string[];
  linksCount?: number;
}) {
  const c = `var(--c-${color})`;
  const count = projectNames.length;

  return (
    <svg
      width="100%"
      height="86"
      viewBox="0 0 380 86"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="block select-none"
    >
      <rect
        width="380"
        height="86"
        style={{ fill: `color-mix(in srgb, ${c} 10%, var(--island-2))` }}
      />

      {/* Subtle architectural grid lines */}
      <g
        style={{ stroke: `color-mix(in srgb, ${c} 16%, var(--line))` }}
        strokeWidth="1"
      >
        <line x1="0" y1="28" x2="380" y2="28" />
        <line x1="0" y1="58" x2="380" y2="58" />
        <line x1="95" y1="0" x2="95" y2="86" />
        <line x1="190" y1="0" x2="190" y2="86" />
        <line x1="285" y1="0" x2="285" y2="86" />
      </g>

      {count === 0 ? (
        <g>
          <rect
            x="126"
            y="24"
            width="128"
            height="38"
            rx="10"
            strokeDasharray="4 4"
            style={{
              fill: "var(--island-solid)",
              stroke: `color-mix(in srgb, ${c} 50%, var(--line-strong))`,
            }}
            strokeWidth="1.3"
          />
          <circle cx="150" cy="43" r="4" style={{ fill: c }} opacity="0.7" />
          <rect
            x="162"
            y="39"
            width="72"
            height="4.5"
            rx="2.2"
            style={{ fill: "var(--ink-3)" }}
            opacity="0.5"
          />
          <rect
            x="162"
            y="47"
            width="46"
            height="3.5"
            rx="1.7"
            style={{ fill: "var(--ink-3)" }}
            opacity="0.35"
          />
        </g>
      ) : count === 1 ? (
        <g>
          <path
            d="M84 43 L134 43 M246 43 L296 43"
            fill="none"
            style={{ stroke: `color-mix(in srgb, ${c} 60%, var(--line-strong))` }}
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          <rect
            x="28"
            y="29"
            width="56"
            height="28"
            rx="7"
            style={{
              fill: "var(--island-solid)",
              stroke: "color-mix(in srgb, var(--c-jade) 48%, var(--line-strong))",
            }}
            strokeWidth="1.2"
          />
          <rect
            x="38"
            y="41"
            width="36"
            height="4"
            rx="2"
            style={{ fill: "var(--c-jade)" }}
          />

          <rect
            x="134"
            y="21"
            width="112"
            height="44"
            rx="10"
            style={{
              fill: "var(--island-solid)",
              stroke: `color-mix(in srgb, ${c} 65%, var(--line-strong))`,
            }}
            strokeWidth="1.4"
          />
          <circle cx="150" cy="37" r="4" style={{ fill: c }} />
          <rect
            x="160"
            y="34.5"
            width="68"
            height="5"
            rx="2.5"
            style={{ fill: "var(--ink)" }}
            opacity="0.82"
          />
          <rect
            x="146"
            y="49"
            width="56"
            height="4"
            rx="2"
            style={{ fill: "var(--ink-3)" }}
            opacity="0.5"
          />

          <rect
            x="296"
            y="29"
            width="56"
            height="28"
            rx="7"
            style={{
              fill: "var(--island-solid)",
              stroke: "color-mix(in srgb, var(--c-teal) 48%, var(--line-strong))",
            }}
            strokeWidth="1.2"
          />
          <rect
            x="306"
            y="41"
            width="36"
            height="4"
            rx="2"
            style={{ fill: "var(--c-teal)" }}
          />
        </g>
      ) : (
        <g>
          {/* Multi-project mesh wires */}
          <path
            d="M114 34 C 138 34, 140 52, 156 52"
            fill="none"
            style={{ stroke: c }}
            strokeWidth="1.5"
          />
          <path
            d="M228 52 C 248 52, 250 32, 268 32"
            fill="none"
            style={{
              stroke:
                linksCount > 0
                  ? "var(--c-sky)"
                  : `color-mix(in srgb, ${c} 55%, var(--line-strong))`,
            }}
            strokeWidth="1.5"
            strokeDasharray={linksCount > 0 ? undefined : "3 3"}
          />
          {count >= 3 && (
            <path
              d="M114 30 C 175 10, 215 10, 268 28"
              fill="none"
              style={{ stroke: `color-mix(in srgb, ${c} 45%, transparent)` }}
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
          )}

          {/* Node 1 */}
          <rect
            x="34"
            y="18"
            width="80"
            height="34"
            rx="8"
            style={{
              fill: "var(--island-solid)",
              stroke: `color-mix(in srgb, ${c} 60%, var(--line-strong))`,
            }}
            strokeWidth="1.3"
          />
          <circle cx="46" cy="30" r="3.2" style={{ fill: c }} />
          <rect
            x="54"
            y="27.5"
            width="48"
            height="4.5"
            rx="2.2"
            style={{ fill: "var(--ink)" }}
            opacity="0.8"
          />
          <rect
            x="44"
            y="39"
            width="40"
            height="3.5"
            rx="1.7"
            style={{ fill: "var(--ink-3)" }}
            opacity="0.5"
          />

          {/* Node 2 */}
          <rect
            x="154"
            y="34"
            width="76"
            height="34"
            rx="8"
            style={{
              fill: "var(--island-solid)",
              stroke: "color-mix(in srgb, var(--c-sky) 58%, var(--line-strong))",
            }}
            strokeWidth="1.3"
          />
          <circle cx="166" cy="46" r="3.2" style={{ fill: "var(--c-sky)" }} />
          <rect
            x="174"
            y="43.5"
            width="44"
            height="4.5"
            rx="2.2"
            style={{ fill: "var(--ink)" }}
            opacity="0.8"
          />
          <rect
            x="164"
            y="55"
            width="38"
            height="3.5"
            rx="1.7"
            style={{ fill: "var(--ink-3)" }}
            opacity="0.5"
          />

          {/* Node 3 */}
          {count >= 3 ? (
            <g>
              <rect
                x="268"
                y="16"
                width="80"
                height="34"
                rx="8"
                style={{
                  fill: "var(--island-solid)",
                  stroke: "color-mix(in srgb, var(--c-jade) 58%, var(--line-strong))",
                }}
                strokeWidth="1.3"
              />
              <circle cx="280" cy="28" r="3.2" style={{ fill: "var(--c-jade)" }} />
              <rect
                x="288"
                y="25.5"
                width="46"
                height="4.5"
                rx="2.2"
                style={{ fill: "var(--ink)" }}
                opacity="0.8"
              />
              <rect
                x="278"
                y="37"
                width="36"
                height="3.5"
                rx="1.7"
                style={{ fill: "var(--ink-3)" }}
                opacity="0.5"
              />
            </g>
          ) : (
            <g>
              <rect
                x="268"
                y="18"
                width="76"
                height="30"
                rx="8"
                strokeDasharray="3 3"
                style={{
                  fill: "var(--island-solid)",
                  stroke: "var(--line-strong)",
                }}
                strokeWidth="1.1"
              />
              <rect
                x="282"
                y="31"
                width="48"
                height="4"
                rx="2"
                style={{ fill: "var(--ink-3)" }}
                opacity="0.4"
              />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}

export function EmptyEnvironmentsArt({ size = 220 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * 0.68}
      viewBox="0 0 220 150"
      role="img"
      aria-label="Ilustracao de ambientes conectados"
    >
      <g
        style={{ stroke: "var(--line-strong)" }}
        strokeWidth="1.4"
        fill="none"
        strokeDasharray="4 4"
      >
        <path d="M70 62 L112 84" />
        <path d="M150 52 L116 80" />
        <path d="M112 90 L112 112" />
      </g>

      <g>
        <rect
          x="26"
          y="34"
          width="62"
          height="46"
          rx="12"
          style={{
            fill: "color-mix(in srgb, var(--c-violet) 18%, transparent)",
            stroke: "color-mix(in srgb, var(--c-violet) 50%, transparent)",
          }}
          strokeWidth="1.4"
        />
        <rect
          x="36"
          y="46"
          width="26"
          height="5"
          rx="2.5"
          style={{ fill: "var(--c-violet)" }}
          opacity="0.85"
        />
        <rect
          x="36"
          y="57"
          width="40"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.5"
        />
        <rect
          x="36"
          y="66"
          width="30"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.35"
        />
      </g>

      <g>
        <rect
          x="132"
          y="22"
          width="62"
          height="46"
          rx="12"
          style={{
            fill: "color-mix(in srgb, var(--c-sky) 18%, transparent)",
            stroke: "color-mix(in srgb, var(--c-sky) 50%, transparent)",
          }}
          strokeWidth="1.4"
        />
        <rect
          x="142"
          y="34"
          width="22"
          height="5"
          rx="2.5"
          style={{ fill: "var(--c-sky)" }}
          opacity="0.85"
        />
        <rect
          x="142"
          y="45"
          width="40"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.5"
        />
        <rect
          x="142"
          y="54"
          width="26"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.35"
        />
      </g>

      <g>
        <rect
          x="80"
          y="104"
          width="64"
          height="38"
          rx="12"
          style={{
            fill: "color-mix(in srgb, var(--c-jade) 18%, transparent)",
            stroke: "color-mix(in srgb, var(--c-jade) 50%, transparent)",
          }}
          strokeWidth="1.4"
        />
        <rect
          x="90"
          y="115"
          width="24"
          height="5"
          rx="2.5"
          style={{ fill: "var(--c-jade)" }}
          opacity="0.85"
        />
        <rect
          x="90"
          y="126"
          width="42"
          height="4"
          rx="2"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.45"
        />
      </g>

      <circle
        cx="112"
        cy="84"
        r="7"
        style={{ fill: "var(--island-solid)", stroke: "var(--accent)" }}
        strokeWidth="1.6"
      />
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
      <rect
        width="320"
        height="92"
        style={{ fill: `color-mix(in srgb, ${c} 14%, transparent)` }}
      />
      <g
        style={{ stroke: `color-mix(in srgb, ${c} 45%, transparent)` }}
        strokeWidth="1.3"
        fill="none"
        strokeDasharray="3 4"
      >
        <path d="M58 56 C 100 20, 140 20, 176 46" />
        <path d="M176 46 C 214 70, 246 70, 276 34" />
      </g>
      <g>
        <rect
          x="34"
          y="42"
          width="48"
          height="32"
          rx="9"
          style={{
            fill: "var(--island-solid)",
            stroke: `color-mix(in srgb, ${c} 55%, transparent)`,
          }}
          strokeWidth="1.3"
        />
        <rect x="42" y="52" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect
          x="42"
          y="61"
          width="30"
          height="3.5"
          rx="1.75"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.5"
        />

        <rect
          x="152"
          y="30"
          width="48"
          height="32"
          rx="9"
          style={{
            fill: "var(--island-solid)",
            stroke: `color-mix(in srgb, ${c} 55%, transparent)`,
          }}
          strokeWidth="1.3"
        />
        <rect x="160" y="40" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect
          x="160"
          y="49"
          width="30"
          height="3.5"
          rx="1.75"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.5"
        />

        <rect
          x="252"
          y="16"
          width="48"
          height="32"
          rx="9"
          style={{
            fill: "var(--island-solid)",
            stroke: `color-mix(in srgb, ${c} 55%, transparent)`,
          }}
          strokeWidth="1.3"
        />
        <rect x="260" y="26" width="18" height="4" rx="2" style={{ fill: c }} />
        <rect
          x="260"
          y="35"
          width="30"
          height="3.5"
          rx="1.75"
          style={{ fill: "var(--ink-3)" }}
          opacity="0.5"
        />
      </g>
    </svg>
  );
}

export function EmptyCanvasArt() {
  return (
    <svg width="168" height="112" viewBox="0 0 168 112" aria-hidden="true">
      <g
        style={{ stroke: "var(--line-strong)" }}
        strokeWidth="1.3"
        fill="none"
        strokeDasharray="3 4"
      >
        <path d="M44 40 L84 62 L124 36" />
      </g>
      <rect
        x="18"
        y="24"
        width="44"
        height="30"
        rx="9"
        style={{
          fill: "color-mix(in srgb, var(--c-sky) 18%, transparent)",
          stroke: "color-mix(in srgb, var(--c-sky) 50%, transparent)",
        }}
        strokeWidth="1.3"
      />
      <rect
        x="102"
        y="18"
        width="44"
        height="30"
        rx="9"
        style={{
          fill: "color-mix(in srgb, var(--c-jade) 18%, transparent)",
          stroke: "color-mix(in srgb, var(--c-jade) 50%, transparent)",
        }}
        strokeWidth="1.3"
      />
      <rect
        x="62"
        y="62"
        width="44"
        height="30"
        rx="9"
        style={{
          fill: "color-mix(in srgb, var(--c-amber) 18%, transparent)",
          stroke: "color-mix(in srgb, var(--c-amber) 50%, transparent)",
        }}
        strokeWidth="1.3"
      />
    </svg>
  );
}
