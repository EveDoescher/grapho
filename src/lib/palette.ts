export type AccentKey =
  | "violet"
  | "sky"
  | "jade"
  | "amber"
  | "rose"
  | "teal"
  | "orange"
  | "orchid";

/** Colors a user can pick for an Environment. */
export const ENV_COLORS: { key: AccentKey; label: string }[] = [
  { key: "violet", label: "Violeta" },
  { key: "sky", label: "Azul" },
  { key: "jade", label: "Verde" },
  { key: "amber", label: "Ambar" },
  { key: "rose", label: "Rosa" },
  { key: "teal", label: "Turquesa" },
  { key: "orange", label: "Laranja" },
];

export const accentVar = (key: string): string => `var(--c-${key})`;

export const accentTint = (key: string, percent = 16): string =>
  `color-mix(in srgb, var(--c-${key}) ${percent}%, transparent)`;

/** Resolve a theme color to a concrete value (needed for SVG markers). */
export function readThemeColor(key: string, fallback = "#888888"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(`--c-${key}`)
    .trim();
  return v || fallback;
}

export function readCssVar(name: string, fallback = "#888888"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(`--${name}`)
    .trim();
  return v || fallback;
}
