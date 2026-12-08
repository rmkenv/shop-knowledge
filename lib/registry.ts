import type { Q } from "./db";
import { matchAsset, type Asset } from "./assetmatch";

export const loadRegistry = async (db: Q): Promise<Asset[]> =>
  (await db`select id, tag, name, aliases from assets order by tag`) as Asset[];

// Links facts that name an asset (and aren't linked yet) to the registry. Returns how many were linked.
export async function linkFacts(db: Q, registry: Asset[], factIds?: number[]) {
  if (!registry.length) return 0;
  const rows = factIds
    ? await db`select id, asset_tag from facts where id = any(${factIds}::bigint[]) and asset_id is null and btrim(coalesce(asset_tag, '')) <> ''`
    : await db`select id, asset_tag from facts where asset_id is null and btrim(coalesce(asset_tag, '')) <> ''`;
  let n = 0;
  const cache = new Map<string, string | null>();
  for (const r of rows) {
    const k = r.asset_tag.trim();
    if (!cache.has(k)) cache.set(k, matchAsset(k, registry)?.id ?? null);
    const id = cache.get(k);
    if (id) { await db`update facts set asset_id = ${id} where id = ${r.id}`; n++; }
  }
  return n;
}
