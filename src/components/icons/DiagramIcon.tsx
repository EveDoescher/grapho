import {
  ArrowRight, CheckCircle2, CircleAlert, Database, Layers, LogIn, Network, Settings2, Split, type LucideIcon,
} from "lucide-react";
import { diagramColor, type DiagramColor } from "../../lib/palette";
import { SymbolIcon } from "./SymbolIcon";

const symbolKinds = {
  class: "Class", method: "Method", object: "Object", interface: "Interface", enum: "Enum",
  field: "Field", annotation: "Annotation", program: "Program", copybook: "Copybook", page: "WebPage",
} as const satisfies Partial<Record<DiagramColor, string>>;

const roleIcons: Record<Exclude<DiagramColor, keyof typeof symbolKinds>, LucideIcon> = {
  entry: LogIn, decision: Split, failure: CircleAlert, exit: CheckCircle2,
  service: Settings2, integration: Network, data: Database, support: Layers, link: ArrowRight,
};

export function DiagramIcon({ role, size = 16 }: { role: DiagramColor; size?: number }) {
  if (role in symbolKinds) {
    return <span aria-hidden="true" className="inline-flex shrink-0"><SymbolIcon kind={symbolKinds[role as keyof typeof symbolKinds]} size={size} /></span>;
  }
  const Icon = roleIcons[role as keyof typeof roleIcons];
  return <Icon aria-hidden="true" size={size} className="shrink-0" style={{ color: diagramColor(role) }} />;
}
