import type { EnvironmentSnapshot } from "../types/grapho";
import type { StructuralSearchItem } from "./structuralSearch";
import { apiSearchEnvironmentStructure } from "./tauriClient";

export async function searchDesktopStructure(snapshot: EnvironmentSnapshot, query: string, offset: number, limit: number, entriesOnly = false, projectId: number | null = null) {
  if (snapshot.indexRevision === undefined) throw new Error("A revisão da análise não está disponível.");
  const page = await apiSearchEnvironmentStructure(snapshot.environment.id, snapshot.indexRevision, query, offset, limit, entriesOnly ? "Entrada" : null, projectId);
  if (page.cancelled) return null;
  if (!entriesOnly && !page.hasMore) {
    const terms = query.trim().toLowerCase().split(/\s+/);
    let skip = Math.max(0, offset - page.matchedCount);
    for (const b of snapshot.boundaries) {
      const item: StructuralSearchItem = { id: `bnd-${b.id}`, category: "Fronteira", title: b.name,
        subtitle: `${b.detail} · ${b.projectName}`, tab: "flow", symbolId: b.sourceSymbolId, boundaryKind: b.boundaryKind };
      const fields = [item.title, item.subtitle, item.category, b.boundaryKind].map(value => value.toLowerCase());
      if (!terms.every(term => fields.some(value => value.includes(term)))) continue;
      if (skip > 0) { skip--; continue; }
      if (page.items.length === limit) { page.hasMore = true; break; }
      page.items.push(item);
    }
  }
  return page;
}
