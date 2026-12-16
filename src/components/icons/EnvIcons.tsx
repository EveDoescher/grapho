import {
  AlertTriangle,
  Boxes,
  Building2,
  Cloud,
  Cpu,
  Database,
  FileJson,
  Globe,
  Layers,
  Rocket,
  Server,
  ShieldCheck,
  Truck,
  Waypoints,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Stereotype } from "../../types/grapho";

/* -------------------- Environment identity (user-chosen) ------------------- */

export const ENV_ICONS: { key: string; label: string; Icon: LucideIcon }[] = [
  { key: "layers", label: "Camadas", Icon: Layers },
  { key: "server", label: "Servidor", Icon: Server },
  { key: "shield", label: "Seguranca", Icon: ShieldCheck },
  { key: "wallet", label: "Financeiro", Icon: Wallet },
  { key: "truck", label: "Logistica", Icon: Truck },
  { key: "cube", label: "Modulos", Icon: Boxes },
  { key: "building", label: "Corporativo", Icon: Building2 },
  { key: "rocket", label: "Produto", Icon: Rocket },
  { key: "cloud", label: "Integracao", Icon: Cloud },
];

export function EnvTile({
  color,
  icon,
  size = 40,
}: {
  color: string;
  icon: string;
  size?: number;
}) {
  const Icon = ENV_ICONS.find((i) => i.key === icon)?.Icon ?? Layers;
  const c = `var(--c-${color})`;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.27),
        background: `color-mix(in srgb, ${c} 17%, var(--island-2))`,
        color: c,
      }}
    >
      <Icon size={Math.round(size * 0.48)} strokeWidth={1.75} />
    </span>
  );
}

/* ----------------------- Code role (detected by parser) -------------------- */

export const STEREOTYPE_META: Record<
  Stereotype,
  { label: string; color: string; Icon: LucideIcon }
> = {
  REST: { label: "REST", color: "jade", Icon: Waypoints },
  SOAP: { label: "SOAP", color: "sky", Icon: Globe },
  SERVICE: { label: "Servico", color: "violet", Icon: Layers },
  CICS: { label: "CICS", color: "orange", Icon: Cpu },
  DB: { label: "Banco", color: "teal", Icon: Database },
  PAYLOAD: { label: "Payload", color: "amber", Icon: FileJson },
  ERROR: { label: "Erro", color: "rose", Icon: AlertTriangle },
  CLASS: { label: "Classe", color: "sky", Icon: Boxes },
};

export function RoleBadge({ stereotype }: { stereotype: Stereotype }) {
  const meta = STEREOTYPE_META[stereotype] ?? STEREOTYPE_META.CLASS;
  const c = `var(--c-${meta.color})`;
  const Icon = meta.Icon;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-medium"
      style={{
        color: c,
        background: `color-mix(in srgb, ${c} 16%, transparent)`,
      }}
    >
      <Icon size={14} strokeWidth={1.85} />
      {meta.label}
    </span>
  );
}

export function BoundaryIcon({
  kind,
  size = 19,
}: {
  kind: string;
  size?: number;
}) {
  const map: Record<string, { color: string; Icon: LucideIcon }> = {
    REST: { color: "jade", Icon: Waypoints },
    SOAP: { color: "sky", Icon: Globe },
    CICS: { color: "orange", Icon: Cpu },
    DB: { color: "teal", Icon: Database },
  };
  const meta = map[kind] ?? { color: "sky", Icon: Server };
  const Icon = meta.Icon;
  return (
    <Icon
      size={size}
      strokeWidth={1.7}
      style={{ color: `var(--c-${meta.color})` }}
      className="shrink-0"
    />
  );
}
