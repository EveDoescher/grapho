import { List } from "lucide-react";
import { DIAGRAM_LABELS, type DiagramColor } from "../../lib/palette";
import { DiagramIcon } from "../icons/DiagramIcon";

export function DiagramLegend({ colors }: { colors: readonly DiagramColor[] }) {
  return <details className="diagram-legend nodrag nopan nowheel">
    <summary className="btn"><List size={14} aria-hidden="true" /> Legenda</summary>
    <ul aria-label="Cores e ícones do diagrama">
      {colors.map(color => <li key={color}>
        <DiagramIcon role={color} />
        {DIAGRAM_LABELS[color]}
      </li>)}
    </ul>
  </details>;
}
