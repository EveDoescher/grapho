type Point = { x: number; y: number };
type Rectangle = Point & { width: number; height: number };
type Side = "left" | "right" | "top" | "bottom";

export function placeFlowEnum(owner: Rectangle, neighbors: Rectangle[], preferred: Side, width: number, height: number, gap: number) {
  const ownerRight = owner.x + owner.width;
  const ownerBottom = owner.y + owner.height;
  const horizontal = (side: Side) => side === "left" || side === "right";
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const side = preferred;
  const alongX = horizontal(side);
  const fixed = side === "left" ? owner.x - gap - width : side === "right" ? ownerRight + gap
    : side === "top" ? owner.y - gap - height : ownerBottom + gap;
  const origin = alongX ? owner.y : owner.x;
  const panelLength = alongX ? height : width;
  const clearance = 12;

  // Each interval describes where the enum would collide while still on its original side.
  const blocked = neighbors.filter(node => alongX
    ? node.x < fixed + width + clearance && node.x + node.width > fixed - clearance
    : node.y < fixed + height + clearance && node.y + node.height > fixed - clearance
  ).map(node => {
    const start = alongX ? node.y : node.x;
    const length = alongX ? node.height : node.width;
    return { start: start - panelLength - clearance, end: start + length + clearance };
  }).sort((a, b) => a.start - b.start);

  const merged: typeof blocked = [];
  for (const interval of blocked) {
    const last = merged[merged.length - 1];
    if (last && interval.start < last.end) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  const collision = merged.find(interval => origin > interval.start && origin < interval.end);
  const movable = !collision ? origin
    : origin - collision.start <= collision.end - origin ? collision.start : collision.end;

  const left = alongX ? fixed : movable;
  const top = alongX ? movable : fixed;
  const from = alongX
    ? { x: side === "left" ? owner.x : ownerRight, y: owner.y + Math.min(owner.height / 2, 60) }
    : { x: owner.x + Math.min(owner.width, width) / 2, y: side === "top" ? owner.y : ownerBottom };
  const to = alongX
    ? { x: side === "left" ? left + width : left, y: clamp(from.y, top + 8, top + height - 8) }
    : { x: clamp(from.x, left + 8, left + width - 8), y: side === "top" ? top + height : top };
  return { left, top, from, to };
}
