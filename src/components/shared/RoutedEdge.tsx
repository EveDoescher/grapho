import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react";
import type { CSSProperties } from "react";
import {
  buildRoundedOrthogonalPath,
  labelFitsOneLine,
  LABEL_MAX_WIDTH,
  type RoutePoint,
} from "../../lib/edgeRouting";

export function RoutedEdge(props: EdgeProps) {
  const route = props.data?.route as RoutePoint[] | undefined;
  const fallback = getSmoothStepPath({ ...props, borderRadius: 8 });
  const hasRoute = !!route && route.length >= 2;
  const path = hasRoute ? buildRoundedOrthogonalPath(route, 8) : fallback[0];
  const labelPoint = props.data?.labelPoint as RoutePoint | undefined;

  const startPt = hasRoute
    ? route[0]
    : { x: props.sourceX, y: props.sourceY };

  const strokeColor =
    (props.style?.stroke as string | undefined) ?? "var(--accent)";
  const edgeOpacity =
    typeof props.style?.opacity === "number" ? props.style.opacity : 1;

  const labelText =
    typeof props.label === "string"
      ? props.label
      : props.label
        ? String(props.label)
        : "";

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        style={props.style}
        markerEnd={props.markerEnd}
        markerStart={props.markerStart}
      />
      <circle
        cx={startPt.x}
        cy={startPt.y}
        r={3.8}
        style={{
          fill: strokeColor,
          stroke: "var(--island-solid)",
          strokeWidth: 1.7,
          opacity: edgeOpacity,
        }}
      />
      {labelText && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-md border border-line-strong bg-island-solid px-2.5 py-1 font-mono text-[11px] font-medium text-ink"
            style={{
              ...(props.labelStyle as CSSProperties),
              zIndex: 30,
              maxWidth: LABEL_MAX_WIDTH,
              whiteSpace: labelFitsOneLine(labelText) ? "nowrap" : "normal",
              overflowWrap: "anywhere",
              opacity: edgeOpacity < 0.5 ? 0.35 : 1,
              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.2)",
              transform: `translate(-50%, -50%) translate(${
                labelPoint?.x ?? fallback[1]
              }px, ${labelPoint?.y ?? fallback[2]}px)`,
            }}
          >
            {props.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const ROUTED_EDGE_TYPES = { routed: RoutedEdge };
