import { useMemo } from "react";
import { useStore } from "@xyflow/react";

export type MeasuredSizes = Map<string, { w: number; h: number }>;

/** Tamanhos reais (DOM) dos nós já renderizados; o layout os usa no lugar das estimativas. */
export function useMeasuredSizes(ids: string[]): MeasuredSizes {
  const key = useStore((state) => ids.flatMap((id) => {
    const size = state.nodeLookup.get(id)?.measured;
    return size?.width && size?.height ? [`${id}\t${Math.round(size.width)}\t${Math.round(size.height)}`] : [];
  }).join("\n"));
  return useMemo(() => new Map(key ? key.split("\n").map((line) => {
    const [id, w, h] = line.split("\t");
    return [id, { w: Number(w), h: Number(h) }] as const;
  }) : []), [key]);
}

export function withMeasuredSizes<T extends { id: string; w: number; h: number }>(nodes: T[], measured: MeasuredSizes): T[] {
  return nodes.map((node) => {
    const size = measured.get(node.id);
    return size ? { ...node, w: size.w, h: size.h } : node;
  });
}
