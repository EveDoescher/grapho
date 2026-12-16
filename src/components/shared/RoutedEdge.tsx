import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import type { CSSProperties } from "react";

type Point = { x: number; y: number };
export function RoutedEdge(props: EdgeProps) {
  const route = props.data?.route as Point[] | undefined;
  const fallback = getSmoothStepPath(props);
  const path = route?.length ? route.map((p, i) => (i ? "L" : "M") + p.x + "," + p.y).join(" ") : fallback[0];
  const labelPoint = props.data?.labelPoint as Point | undefined;
  return <>
    <BaseEdge id={props.id} path={path} style={props.style} markerEnd={props.markerEnd} markerStart={props.markerStart} />
    {props.label && <EdgeLabelRenderer><div className="nodrag nopan pointer-events-none absolute rounded-md border border-line bg-island-solid px-2 py-1 font-mono text-[11px] text-ink" style={{...(props.labelStyle as CSSProperties), maxWidth: 240, whiteSpace: "normal", overflowWrap: "anywhere", transform: "translate(-50%, -50%) translate(" + (labelPoint?.x ?? fallback[1]) + "px," + (labelPoint?.y ?? fallback[2]) + "px)"}}>{props.label}</div></EdgeLabelRenderer>}
  </>;
}
export const ROUTED_EDGE_TYPES = { routed: RoutedEdge };
