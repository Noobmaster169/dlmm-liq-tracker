// Server-side only: imported by API routes.
/** Icon, price and 24 h change for a mint, from Jupiter's asset search. */
export interface TokenMeta {
  icon: string | null;
  usdPrice: number | null;
  priceChange24h: number | null;
}

interface JupiterAsset {
  id: string;
  icon?: string | null;
  usdPrice?: number | null;
  stats24h?: { priceChange?: number | null } | null;
}

const TTL_MS = 60_000;
/** Mints per Jupiter call; a page of 20 pools has at most 40. */
const CHUNK = 40;
const cache = new Map<string, { at: number; meta: TokenMeta }>();

async function fetchChunk(mints: string[]): Promise<JupiterAsset[]> {
  try {
    const res = await fetch(`https://datapi.jup.ag/v1/assets/search?query=${encodeURIComponent(mints.join(","))}`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) {
      console.warn("[token-meta] Jupiter", res.status);
      return [];
    }
    return (await res.json()) as JupiterAsset[];
  } catch (e) {
    console.warn("[token-meta] Jupiter fetch failed:", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * Token metadata for many mints, cached 60 s per mint. A Jupiter outage only costs the icons and prices:
 * missing mints come back absent and the caller falls back to Meteora's data.
 */
export async function getTokenMeta(mints: string[]): Promise<Map<string, TokenMeta>> {
  const now = Date.now();
  const out = new Map<string, TokenMeta>();
  const stale: string[] = [];
  for (const m of new Set(mints)) {
    const hit = cache.get(m);
    if (hit && now - hit.at < TTL_MS) out.set(m, hit.meta);
    else stale.push(m);
  }
  const chunks: string[][] = [];
  for (let i = 0; i < stale.length; i += CHUNK) chunks.push(stale.slice(i, i + CHUNK));
  const results = await Promise.all(chunks.map(fetchChunk));
  for (const a of results.flat()) {
    const meta: TokenMeta = {
      icon: a.icon || null,
      usdPrice: typeof a.usdPrice === "number" ? a.usdPrice : null,
      priceChange24h: typeof a.stats24h?.priceChange === "number" ? a.stats24h.priceChange : null,
    };
    cache.set(a.id, { at: now, meta });
    out.set(a.id, meta);
  }
  return out;
}
