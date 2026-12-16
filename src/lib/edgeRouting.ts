import type { Edge } from "@xyflow/react";

export interface RoutePoint {
  x: number;
  y: number;
}

export interface NodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabelDimensions {
  width: number;
  height: number;
}

/* ============================================================================
   LABEL MEASUREMENT (real text metrics) AND CORRIDOR SIZING
   The label pill is rendered by RoutedEdge with: font 600 10.5px mono,
   px-2.5 (10px each side) + 1px border, max width 420px (wraps beyond).
   Widths are measured with the browser's own text engine so corridor size
   follows the actual rendered text instead of a character-count guess.
   ============================================================================ */

export const LABEL_FONT_SIZE = 10.5;
export const LABEL_FONT_WEIGHT = 600;
export const LABEL_PILL_PAD_X = 22; // 2 * (10px padding + 1px border)
export const LABEL_PILL_PAD_Y = 10; // 2 * (4px padding + 1px border)
export const LABEL_MAX_WIDTH = 420;
export const LABEL_LINE_HEIGHT = 16;

/**
 * Visible wire kept between a card and the label pill (or the next card when
 * no label lives in the corridor). Measured on ELK: the gap between two
 * columns equals  widestLabel + 2 * betweenLayers  when a label is hosted and
 * betweenLayers otherwise, so this single value is both the clearance on each
 * side of the label and the minimum distance between plain columns.
 */
export const LABEL_CLEARANCE = 48;
export const MIN_CARD_GAP = LABEL_CLEARANCE;

const textWidthCache = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null | undefined;

function resolveLabelFontFamily(): string {
  try {
    const v = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-mono")
      .trim();
    if (v) return v;
  } catch {
    /* non-DOM environment */
  }
  return '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';
}

function measureTextWidth(text: string): number {
  const cached = textWidthCache.get(text);
  if (cached !== undefined) return cached;

  if (measureCtx === undefined) {
    try {
      measureCtx = document.createElement("canvas").getContext("2d");
    } catch {
      measureCtx = null;
    }
  }

  let width: number;
  if (measureCtx) {
    measureCtx.font = `${LABEL_FONT_WEIGHT} ${LABEL_FONT_SIZE}px ${resolveLabelFontFamily()}`;
    width = measureCtx.measureText(text).width;
  } else {
    // Monospace advance is ~0.6em; used only where no canvas exists.
    width = text.length * LABEL_FONT_SIZE * 0.62;
  }
  width = Math.ceil(width);
  if (textWidthCache.size > 600) textWidthCache.clear();
  textWidthCache.set(text, width);
  return width;
}

/** Exact pill size for a label, including wrapping beyond LABEL_MAX_WIDTH. */
export function measureEdgeLabel(label: unknown): LabelDimensions {
  const text =
    typeof label === "string" ? label.trim() : label ? String(label).trim() : "";
  if (!text) return { width: 0, height: 0 };

  const textW = measureTextWidth(text);
  const fullWidth = textW + LABEL_PILL_PAD_X;
  if (fullWidth <= LABEL_MAX_WIDTH) {
    return {
      width: fullWidth,
      height: LABEL_LINE_HEIGHT + LABEL_PILL_PAD_Y,
    };
  }
  const lines = Math.ceil(textW / (LABEL_MAX_WIDTH - LABEL_PILL_PAD_X));
  return {
    width: LABEL_MAX_WIDTH,
    height: lines * LABEL_LINE_HEIGHT + LABEL_PILL_PAD_Y,
  };
}

/** True when the pill is wide enough to stay on a single line. */
export function labelFitsOneLine(label: unknown): boolean {
  const dim = measureEdgeLabel(label);
  return dim.height <= LABEL_LINE_HEIGHT + LABEL_PILL_PAD_Y;
}

/**
 * Width of the corridor between two columns of cards, derived from the widest
 * label that has to live inside it: label + clearance on both sides.
 */
export function corridorWidthForLabels(
  labels: unknown[],
  minGap = MIN_CARD_GAP
): number {
  let maxW = 0;
  for (const l of labels) {
    const w = measureEdgeLabel(l).width;
    if (w > maxW) maxW = w;
  }
  return maxW > 0 ? maxW + 2 * LABEL_CLEARANCE : minGap;
}

/**
 * Builds an SVG path string from orthogonal points with smooth rounded corners.
 */
export function buildRoundedOrthogonalPath(
  points: RoutePoint[],
  cornerRadius = 8
): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x},${points[0].y}`;

  // Deduplicate near-identical consecutive points
  const pts: RoutePoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1];
    const cur = points[i];
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0.5) {
      pts.push(cur);
    }
  }
  if (pts.length === 1) return `M ${pts[0].x},${pts[0].y}`;
  if (pts.length === 2) {
    return `M ${pts[0].x},${pts[0].y} L ${pts[1].x},${pts[1].y}`;
  }

  let d = `M ${pts[0].x},${pts[0].y}`;

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    // Collinear segments need no corner curve
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    if (len1 < 1 || len2 < 1 || cross < 0.5) {
      d += ` L ${curr.x},${curr.y}`;
      continue;
    }

    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    const startCornerX = curr.x - (v1x / len1) * r;
    const startCornerY = curr.y - (v1y / len1) * r;
    const endCornerX = curr.x + (v2x / len2) * r;
    const endCornerY = curr.y + (v2y / len2) * r;

    d += ` L ${startCornerX.toFixed(1)},${startCornerY.toFixed(1)} Q ${curr.x.toFixed(1)},${curr.y.toFixed(1)} ${endCornerX.toFixed(1)},${endCornerY.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  d += ` L ${last.x},${last.y}`;
  return d;
}

/* ============================================================================
   1. ELK GRAPH BUILDER WITH DEDICATED SEPARATED PORTS & POST-DECOLLIDER
   Prevents ELK from merging multiple edges leaving/entering a card into a
   single overlapping hyperedge trunk, and guarantees label clearance.
   ============================================================================ */

export interface ElkNodeInput {
  id: string;
  width: number;
  height: number;
}

export function buildElkGraphWithSeparatedPorts(
  graphId: string,
  nodes: ElkNodeInput[],
  edges: Edge[],
  direction: "RIGHT" | "DOWN",
  baseBetweenLayers = MIN_CARD_GAP,
  baseNodeNode = 72
) {
  // ELK reserves a dedicated dummy layer between two columns whose width is
  // the widest *measured* label placed there. Measured behaviour:
  //   gap(labeled columns) = widestLabel + 2 * betweenLayers
  //   gap(plain columns)   = betweenLayers
  // so with betweenLayers = LABEL_CLEARANCE the corridor always equals
  // widestLabel + clearance on both sides, and plain columns stay tight.
  const betweenLayers = baseBetweenLayers;
  const nodeNodeSpacing = baseNodeNode;

  const outSide = direction === "RIGHT" ? "EAST" : "SOUTH";
  const inSide = direction === "RIGHT" ? "WEST" : "NORTH";

  const portsByNode = new Map<
    string,
    { id: string; width: number; height: number; properties: Record<string, string> }[]
  >();
  for (const n of nodes) {
    portsByNode.set(n.id, []);
  }

  const elkEdges = edges.map((e, idx) => {
    const srcPortId = `${e.source}__out_${idx}`;
    const tgtPortId = `${e.target}__in_${idx}`;

    portsByNode.get(e.source)?.push({
      id: srcPortId,
      width: direction === "RIGHT" ? 2 : 14,
      height: direction === "RIGHT" ? 14 : 2,
      properties: { "elk.port.side": outSide },
    });

    portsByNode.get(e.target)?.push({
      id: tgtPortId,
      width: direction === "RIGHT" ? 2 : 14,
      height: direction === "RIGHT" ? 14 : 2,
      properties: { "elk.port.side": inSide },
    });

    const dim = measureEdgeLabel(e.label);
    return {
      id: e.id,
      sources: [portsByNode.has(e.source) ? srcPortId : e.source],
      targets: [portsByNode.has(e.target) ? tgtPortId : e.target],
      labels:
        dim.width > 0
          ? [
              {
                id: `${e.id}-label`,
                text: String(e.label),
                width: dim.width,
                height: dim.height,
              },
            ]
          : [],
    };
  });

  return {
    id: graphId,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.direction": direction,
      "elk.layered.spacing.nodeNodeBetweenLayers": String(betweenLayers),
      "elk.spacing.nodeNode": String(nodeNodeSpacing),
      "elk.spacing.edgeEdge": "26",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "28",
      "elk.layered.spacing.edgeNodeBetweenLayers": "24",
      "elk.spacing.labelNode": "0",
      "elk.spacing.labelLabel": "8",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.padding": "[top=48,left=48,bottom=48,right=48]",
    },
    children: nodes.map((n) => ({
      id: n.id,
      width: n.width,
      height: n.height,
      layoutOptions: {
        "elk.portConstraints": "FIXED_SIDE",
        "elk.portAlignment.default": "CENTER",
        "elk.spacing.portPort": "20",
      },
      ports: portsByNode.get(n.id) ?? [],
    })),
    edges: elkEdges,
  };
}

interface ElkLaidOutShape {
  children?: { id: string; x?: number; y?: number; width?: number; height?: number }[];
  edges?: {
    id: string;
    sections?: {
      startPoint: RoutePoint;
      endPoint: RoutePoint;
      bendPoints?: RoutePoint[];
    }[];
    labels?: { x?: number; y?: number; width?: number; height?: number }[];
  }[];
}

/**
 * Extracts node positions and de-collided orthogonal edge routes + safe label
 * coordinates from an ELK layout result.
 */
export function applyElkLayoutToGraph<TNode extends { id: string; w: number; h: number }>(
  laidOut: ElkLaidOutShape,
  rawNodes: TNode[],
  rawEdges: Edge[]
): {
  posMap: Map<string, RoutePoint>;
  edges: Edge[];
} {
  const posMap = new Map<string, RoutePoint>();
  const boxMap = new Map<string, NodeBox>();

  for (const c of laidOut.children ?? []) {
    const pos = { x: c.x ?? 0, y: c.y ?? 0 };
    posMap.set(c.id, pos);
  }
  for (const n of rawNodes) {
    const pos = posMap.get(n.id) ?? { x: 0, y: 0 };
    boxMap.set(n.id, {
      id: n.id,
      x: pos.x,
      y: pos.y,
      width: n.w,
      height: n.h,
    });
  }

  const routedById = new Map((laidOut.edges ?? []).map((e) => [e.id, e]));

  const working: {
    edge: Edge;
    route: RoutePoint[];
    labelPoint?: RoutePoint;
    labelDim: LabelDimensions;
  }[] = rawEdges.map((edge) => {
    const layout = routedById.get(edge.id);
    const section = layout?.sections?.[0];
    const route: RoutePoint[] = section
      ? [
          { ...section.startPoint },
          ...(section.bendPoints ?? []).map((p) => ({ ...p })),
          { ...section.endPoint },
        ]
      : [];

    const lbl = layout?.labels?.[0];
    const labelDim = measureEdgeLabel(edge.label);
    let labelPoint: RoutePoint | undefined =
      lbl && lbl.x !== undefined && lbl.y !== undefined
        ? {
            x: lbl.x + (lbl.width ?? labelDim.width) / 2,
            y: lbl.y + (lbl.height ?? labelDim.height) / 2,
          }
        : route.length >= 2
          ? pickBestSegmentMidpoint(route)
          : undefined;

    if (labelPoint && labelDim.width > 0) {
      labelPoint = clampLabelBetweenBoxes(
        labelPoint,
        labelDim,
        boxMap.get(edge.source),
        boxMap.get(edge.target)
      );
    }

    return { edge, route, labelPoint, labelDim };
  });

  decollideInteriorSegments(working);
  decollideLabelBoxes(working, [...boxMap.values()]);

  const finalEdges: Edge[] = working.map(({ edge, route, labelPoint }) => ({
    ...edge,
    type: "routed",
    data: {
      ...edge.data,
      route: route.length >= 2 ? route : undefined,
      labelPoint,
    },
  }));

  return { posMap, edges: finalEdges };
}

/* ============================================================================
   2. DEDICATED MULTI-LANE ORTHOGONAL ROUTER FOR ZONE / SWIMLANE CANVASES
   Used by ArchitectureView and LayersView where node columns are fixed.
   Fans out ports along card borders and staggers vertical corridor channels
   so parallel wires NEVER overlap or share a line.
   ============================================================================ */

export function routeZoneEdges(
  boxes: NodeBox[],
  rawEdges: Edge[]
): Edge[] {
  const boxMap = new Map<string, NodeBox>();
  for (const b of boxes) boxMap.set(b.id, b);

  type EdgeMeta = {
    edge: Edge;
    src: NodeBox;
    tgt: NodeBox;
    kind: "lr" | "rl" | "vertical";
    corridorKey: string;
  };

  const metas: EdgeMeta[] = [];
  for (const edge of rawEdges) {
    const src = boxMap.get(edge.source);
    const tgt = boxMap.get(edge.target);
    if (!src || !tgt) continue;

    const srcRight = src.x + src.width;
    const tgtRight = tgt.x + tgt.width;

    if (tgt.x >= srcRight + 24) {
      const cLeft = Math.round(srcRight / 20) * 20;
      const cRight = Math.round(tgt.x / 20) * 20;
      metas.push({
        edge,
        src,
        tgt,
        kind: "lr",
        corridorKey: `lr:${cLeft}->${cRight}`,
      });
    } else if (src.x >= tgtRight + 24) {
      const cLeft = Math.round(tgtRight / 20) * 20;
      const cRight = Math.round(src.x / 20) * 20;
      metas.push({
        edge,
        src,
        tgt,
        kind: "rl",
        corridorKey: `rl:${cRight}->${cLeft}`,
      });
    } else {
      const colKey = Math.round(src.x / 20) * 20;
      metas.push({
        edge,
        src,
        tgt,
        kind: "vertical",
        corridorKey: `v:${colKey}`,
      });
    }
  }

  // Group outgoing/incoming ports per node side to distribute connection pins cleanly
  const outRightByNode = new Map<string, EdgeMeta[]>();
  const inLeftByNode = new Map<string, EdgeMeta[]>();
  const outLeftByNode = new Map<string, EdgeMeta[]>();
  const inRightByNode = new Map<string, EdgeMeta[]>();

  for (const m of metas) {
    if (m.kind === "lr") {
      const o = outRightByNode.get(m.src.id) ?? [];
      o.push(m);
      outRightByNode.set(m.src.id, o);

      const i = inLeftByNode.get(m.tgt.id) ?? [];
      i.push(m);
      inLeftByNode.set(m.tgt.id, i);
    } else if (m.kind === "rl") {
      const o = outLeftByNode.get(m.src.id) ?? [];
      o.push(m);
      outLeftByNode.set(m.src.id, o);

      const i = inRightByNode.get(m.tgt.id) ?? [];
      i.push(m);
      inRightByNode.set(m.tgt.id, i);
    }
  }

  const sortByOtherCenterY = (list: EdgeMeta[], useTarget: boolean) =>
    list.sort((a, b) => {
      const ay = useTarget
        ? a.tgt.y + a.tgt.height / 2
        : a.src.y + a.src.height / 2;
      const by = useTarget
        ? b.tgt.y + b.tgt.height / 2
        : b.src.y + b.src.height / 2;
      return ay - by;
    });

  const portY = new Map<string, number>();

  for (const [nodeId, list] of outRightByNode) {
    sortByOtherCenterY(list, true);
    const box = boxMap.get(nodeId)!;
    assignDistributedPortY(list, box, "src", portY);
  }
  for (const [nodeId, list] of inLeftByNode) {
    sortByOtherCenterY(list, false);
    const box = boxMap.get(nodeId)!;
    assignDistributedPortY(list, box, "tgt", portY);
  }
  for (const [nodeId, list] of outLeftByNode) {
    sortByOtherCenterY(list, true);
    const box = boxMap.get(nodeId)!;
    assignDistributedPortY(list, box, "src", portY);
  }
  for (const [nodeId, list] of inRightByNode) {
    sortByOtherCenterY(list, false);
    const box = boxMap.get(nodeId)!;
    assignDistributedPortY(list, box, "tgt", portY);
  }

  // Group edges sharing a corridor to stagger their vertical channel X
  const byCorridor = new Map<string, EdgeMeta[]>();
  for (const m of metas) {
    const list = byCorridor.get(m.corridorKey) ?? [];
    list.push(m);
    byCorridor.set(m.corridorKey, list);
  }

  const routeByEdgeId = new Map<
    string,
    { route: RoutePoint[]; labelPoint?: RoutePoint; labelDim: LabelDimensions }
  >();

  for (const [, group] of byCorridor) {
    group.sort((a, b) => {
      const ay =
        (a.src.y + a.src.height / 2 + (a.tgt.y + a.tgt.height / 2)) / 2;
      const by =
        (b.src.y + b.src.height / 2 + (b.tgt.y + b.tgt.height / 2)) / 2;
      return ay - by;
    });

    const count = group.length;
    group.forEach((m, idx) => {
      const labelDim = measureEdgeLabel(m.edge.label);

      if (m.kind === "lr" || m.kind === "rl") {
        const isLr = m.kind === "lr";
        const startX = isLr ? m.src.x + m.src.width : m.src.x;
        const endX = isLr ? m.tgt.x : m.tgt.x + m.tgt.width;
        const startY =
          portY.get(`${m.edge.id}:src`) ?? m.src.y + m.src.height / 2;
        const endY =
          portY.get(`${m.edge.id}:tgt`) ?? m.tgt.y + m.tgt.height / 2;

        const minX = Math.min(startX, endX);
        const maxX = Math.max(startX, endX);
        const span = maxX - minX;

        // Stagger vertical bend lanes across the middle 50% of the corridor
        const laneStep = Math.min(28, Math.max(16, (span * 0.48) / Math.max(1, count)));
        const laneOffset = (idx - (count - 1) / 2) * laneStep;
        const midX = (startX + endX) / 2;
        const bendX = Math.max(
          minX + 26,
          Math.min(maxX - 26, midX + laneOffset)
        );

        const route: RoutePoint[] =
          Math.abs(startY - endY) < 2
            ? [
                { x: startX, y: startY },
                { x: endX, y: endY },
              ]
            : [
                { x: startX, y: startY },
                { x: bendX, y: startY },
                { x: bendX, y: endY },
                { x: endX, y: endY },
              ];

        // Place label in the open corridor at the target's Y approach (or midpoint if nearly straight)
        // so fanned-out branches (like CICS up vs SQL down) place their labels at completely distinct Ys!
        let labelPoint: RoutePoint | undefined;
        if (labelDim.width > 0) {
          const labelY =
            Math.abs(endY - startY) > 44
              ? startY + (endY - startY) * 0.72
              : (startY + endY) / 2;
          labelPoint = {
            x: midX,
            y: labelY,
          };
          labelPoint = clampLabelBetweenBoxes(
            labelPoint,
            labelDim,
            isLr ? m.src : m.tgt,
            isLr ? m.tgt : m.src
          );
        }

        routeByEdgeId.set(m.edge.id, { route, labelPoint, labelDim });
      } else {
        // Same-column connection: direct vertical if adjacent without intermediate obstacle, else right-side C-channel
        const goingDown = m.tgt.y >= m.src.y;
        const upper = goingDown ? m.src : m.tgt;
        const lower = goingDown ? m.tgt : m.src;

        const hasObstacleBetween = boxes.some(
          (b) =>
            b.id !== m.src.id &&
            b.id !== m.tgt.id &&
            b.x < Math.max(m.src.x + m.src.width, m.tgt.x + m.tgt.width) &&
            b.x + b.width > Math.min(m.src.x, m.tgt.x) &&
            b.y + b.height > upper.y + upper.height &&
            b.y < lower.y
        );

        if (!hasObstacleBetween && lower.y > upper.y + upper.height + 16) {
          const laneOffset = (idx - (count - 1) / 2) * 24;
          const x = upper.x + upper.width / 2 + laneOffset;
          const startY = goingDown ? m.src.y + m.src.height : m.src.y;
          const endY = goingDown ? m.tgt.y : m.tgt.y + m.tgt.height;
          const route: RoutePoint[] = [
            { x, y: startY },
            { x, y: endY },
          ];
          const labelPoint =
            labelDim.width > 0
              ? { x, y: (startY + endY) / 2 }
              : undefined;
          routeByEdgeId.set(m.edge.id, { route, labelPoint, labelDim });
        } else {
          // Outer bypass channel to the right of the column
          const outerX =
            Math.max(m.src.x + m.src.width, m.tgt.x + m.tgt.width) +
            38 +
            idx * 26;
          const startX = m.src.x + m.src.width;
          const endX = m.tgt.x + m.tgt.width;
          const startY = m.src.y + m.src.height * 0.62;
          const endY = m.tgt.y + m.tgt.height * 0.38;
          const route: RoutePoint[] = [
            { x: startX, y: startY },
            { x: outerX, y: startY },
            { x: outerX, y: endY },
            { x: endX, y: endY },
          ];
          const labelPoint =
            labelDim.width > 0
              ? { x: outerX + 8, y: (startY + endY) / 2 }
              : undefined;
          routeByEdgeId.set(m.edge.id, { route, labelPoint, labelDim });
        }
      }
    });
  }

  const working = rawEdges.map((edge) => {
    const found = routeByEdgeId.get(edge.id);
    return {
      edge,
      route: found?.route ?? [],
      labelPoint: found?.labelPoint,
      labelDim: found?.labelDim ?? { width: 0, height: 0 },
    };
  });

  decollideInteriorSegments(working);
  decollideLabelBoxes(working, boxes);

  return working.map(({ edge, route, labelPoint }) => ({
    ...edge,
    type: "routed",
    data: {
      ...edge.data,
      route: route.length >= 2 ? route : undefined,
      labelPoint,
    },
  }));
}

/* ============================================================================
   INTERNAL HELPERS: PORT DISTRIBUTION & SEGMENT / LABEL DE-COLLISION
   ============================================================================ */

function assignDistributedPortY<TMeta extends { edge: Edge }>(
  list: TMeta[],
  box: NodeBox,
  role: "src" | "tgt",
  outMap: Map<string, number>
) {
  const n = list.length;
  const centerY = box.y + box.height / 2;
  const usableHalf = Math.max(12, box.height / 2 - 26);
  const step = n <= 1 ? 0 : Math.min(26, (usableHalf * 2) / Math.max(1, n - 1));

  list.forEach((item, i) => {
    const y = centerY + (i - (n - 1) / 2) * step;
    outMap.set(`${item.edge.id}:${role}`, y);
  });
}

function pickBestSegmentMidpoint(route: RoutePoint[]): RoutePoint {
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const isHorizontal = Math.abs(b.y - a.y) < 1;
    // Prefer horizontal segments slightly for horizontal text readability
    const score = isHorizontal ? len * 1.25 : len;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  const p1 = route[bestIdx];
  const p2 = route[bestIdx + 1] ?? p1;
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

function clampLabelBetweenBoxes(
  pt: RoutePoint,
  dim: LabelDimensions,
  leftOrSrc?: NodeBox,
  rightOrTgt?: NodeBox
): RoutePoint {
  if (!leftOrSrc || !rightOrTgt) return pt;

  const leftEdge = Math.min(
    leftOrSrc.x + leftOrSrc.width,
    rightOrTgt.x + rightOrTgt.width
  );
  const rightEdge = Math.max(leftOrSrc.x, rightOrTgt.x);

  // Horizontal corridor between left card's right border and right card's left border
  if (rightEdge > leftEdge + 24) {
    const minCenter = leftEdge + dim.width / 2 + 12;
    const maxCenter = rightEdge - dim.width / 2 - 12;
    if (maxCenter >= minCenter) {
      return {
        x: Math.max(minCenter, Math.min(maxCenter, pt.x)),
        y: pt.y,
      };
    }
    return {
      x: (leftEdge + rightEdge) / 2,
      y: pt.y,
    };
  }
  return pt;
}

/**
 * Finds any interior vertical or horizontal segments from different edges that
 * lie within 14px of each other with overlapping ranges, and spreads them into
 * distinct parallel lanes so two lines NEVER draw on top of each other.
 */
function decollideInteriorSegments(
  items: { route: RoutePoint[] }[]
) {
  type SegRef = {
    route: RoutePoint[];
    idx: number; // segment from route[idx] to route[idx + 1]
    coord: number; // x for vertical, y for horizontal
    minSpan: number;
    maxSpan: number;
  };

  const verticals: SegRef[] = [];
  const horizontals: SegRef[] = [];

  for (const item of items) {
    const r = item.route;
    // Interior segments are indices 1 .. r.length - 3 (their coord can shift freely without detaching endpoints)
    for (let i = 1; i <= r.length - 3; i++) {
      const a = r[i];
      const b = r[i + 1];
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      if (dx < 1 && dy > 6) {
        verticals.push({
          route: r,
          idx: i,
          coord: a.x,
          minSpan: Math.min(a.y, b.y),
          maxSpan: Math.max(a.y, b.y),
        });
      } else if (dy < 1 && dx > 6) {
        horizontals.push({
          route: r,
          idx: i,
          coord: a.y,
          minSpan: Math.min(a.x, b.x),
          maxSpan: Math.max(a.x, b.x),
        });
      }
    }
  }

  const spreadGroup = (segs: SegRef[], isVertical: boolean) => {
    segs.sort((a, b) => a.coord - b.coord);
    const used = new Set<number>();

    for (let i = 0; i < segs.length; i++) {
      if (used.has(i)) continue;
      const cluster: SegRef[] = [segs[i]];
      used.add(i);

      for (let j = i + 1; j < segs.length; j++) {
        if (used.has(j)) continue;
        const cand = segs[j];
        const closeToAny = cluster.some(
          (c) =>
            c.route !== cand.route &&
            Math.abs(cand.coord - c.coord) < 14 &&
            Math.min(cand.maxSpan, c.maxSpan) >
              Math.max(cand.minSpan, c.minSpan) - 4
        );
        if (closeToAny) {
          cluster.push(cand);
          used.add(j);
        }
      }

      if (cluster.length > 1) {
        const mean =
          cluster.reduce((acc, s) => acc + s.coord, 0) / cluster.length;
        // Sort by midpoint of span for clean parallel lane order
        cluster.sort(
          (a, b) => (a.minSpan + a.maxSpan) / 2 - (b.minSpan + b.maxSpan) / 2
        );
        const step = 18;
        cluster.forEach((seg, k) => {
          const nextCoord = mean + (k - (cluster.length - 1) / 2) * step;
          if (isVertical) {
            seg.route[seg.idx].x = nextCoord;
            seg.route[seg.idx + 1].x = nextCoord;
          } else {
            seg.route[seg.idx].y = nextCoord;
            seg.route[seg.idx + 1].y = nextCoord;
          }
        });
      }
    }
  };

  spreadGroup(verticals, true);
  spreadGroup(horizontals, false);
}

/**
 * Ensures edge label pills never overlap node cards or other edge label pills.
 */
function decollideLabelBoxes(
  items: { labelPoint?: RoutePoint; labelDim: LabelDimensions }[],
  nodeBoxes: NodeBox[]
) {
  const active = items.filter(
    (it): it is { labelPoint: RoutePoint; labelDim: LabelDimensions } =>
      !!it.labelPoint && it.labelDim.width > 0
  );

  // 1. Push any label overlapping a node box out vertically or horizontally
  for (const it of active) {
    const hw = it.labelDim.width / 2 + 6;
    const hh = it.labelDim.height / 2 + 6;
    for (const box of nodeBoxes) {
      const bxCenter = box.x + box.width / 2;
      const byCenter = box.y + box.height / 2;
      const overlapX =
        box.width / 2 + hw - Math.abs(it.labelPoint.x - bxCenter);
      const overlapY =
        box.height / 2 + hh - Math.abs(it.labelPoint.y - byCenter);

      if (overlapX > 0 && overlapY > 0) {
        if (overlapX < overlapY) {
          it.labelPoint.x +=
            it.labelPoint.x >= bxCenter ? overlapX : -overlapX;
        } else {
          it.labelPoint.y +=
            it.labelPoint.y >= byCenter ? overlapY : -overlapY;
        }
      }
    }
  }

  // 2. Push overlapping sibling labels apart vertically
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        const minDx = (a.labelDim.width + b.labelDim.width) / 2 + 8;
        const minDy = (a.labelDim.height + b.labelDim.height) / 2 + 6;
        const dx = Math.abs(a.labelPoint.x - b.labelPoint.x);
        const dy = Math.abs(a.labelPoint.y - b.labelPoint.y);

        if (dx < minDx && dy < minDy) {
          const push = (minDy - dy) / 2 + 1;
          if (a.labelPoint.y <= b.labelPoint.y) {
            a.labelPoint.y -= push;
            b.labelPoint.y += push;
          } else {
            a.labelPoint.y += push;
            b.labelPoint.y -= push;
          }
        }
      }
    }
  }
}
