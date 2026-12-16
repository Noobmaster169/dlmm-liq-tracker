import { NextRequest, NextResponse } from "next/server";
import {
  POOL_PAGE_SIZE,
  isPoolView,
  isPoolWindow,
  type PoolSearchPage,
  type PoolSearchResult,
  type PoolView,
  type PoolWindow,
} from "@/app/lib/pool-search";
import { getTokenMeta, type TokenMeta } from "@/app/lib/token-meta";

const METEORA_HOST = process.env.METEORA_DLMM_API_HOST?.trim() || "https://dlmm.datapi.meteora.ag";

interface MeteoraToken {
  address: string;
  symbol: string;
  is_verified: boolean;
  price?: number | null;
}

interface MeteoraPool {
  address: string;
  name: string;
  token_x: MeteoraToken;
  token_y: MeteoraToken;
  pool_config: { bin_step: number; base_fee_pct: number };
  tvl: number;
  volume: Record<string, number>;
  fees: Record<string, number>;
  fee_tvl_ratio: Record<string, number>;
  /** Unix milliseconds. */
  created_at?: number | null;
  is_blacklisted: boolean;
}

/**
 * Meteora sort and filter per view. The TVL floors keep dust pools out of browse lists: sorting by fee/TVL
 * alone puts $0-TVL pools with absurd ratios on top. A typed search skips the floor so small pools still show.
 */
const VIEW_QUERY: Record<PoolView, (w: PoolWindow) => { sort: string; filter: string }> = {
  trending: (w) => ({ sort: `volume_${w}:desc`, filter: `tvl>10000 && volume_${w}>1000` }),
  topFeeTvl: (w) => ({ sort: `fee_tvl_ratio_${w}:desc`, filter: "tvl>10000 && volume_24h>50000" }),
  topFees: (w) => ({ sort: `fee_${w}:desc`, filter: "tvl>10000" }),
  tvl: () => ({ sort: "tvl:desc", filter: "tvl>0" }),
  new: () => ({ sort: "pool_created_at:desc", filter: "tvl>5000" }),
};

const token = (t: MeteoraToken, meta: TokenMeta | undefined) => ({
  mint: t.address,
  symbol: t.symbol,
  verified: t.is_verified,
  icon: meta?.icon ?? null,
  priceUsd: meta?.usdPrice ?? t.price ?? null,
  priceChange24h: meta?.priceChange24h ?? null,
});

const toResult = (p: MeteoraPool, w: PoolWindow, meta: Map<string, TokenMeta>): PoolSearchResult => ({
  address: p.address,
  name: p.name,
  tokenX: token(p.token_x, meta.get(p.token_x.address)),
  tokenY: token(p.token_y, meta.get(p.token_y.address)),
  binStep: p.pool_config.bin_step,
  baseFeePct: p.pool_config.base_fee_pct,
  tvl: p.tvl,
  volume: p.volume[w] ?? 0,
  fees: p.fees[w] ?? 0,
  feeTvl: p.fee_tvl_ratio[w] ?? 0,
  createdAt: typeof p.created_at === "number" ? Math.floor(p.created_at / 1000) : null,
});

/**
 * GET /api/pools/search?q=&view=&window=&page=
 * Searches Meteora DLMM pools by symbol, pair ("SOL-USDC") or address; a blank query browses ranked pools.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 100);
  const view: PoolView = isPoolView(sp.get("view")) ? (sp.get("view") as PoolView) : "trending";
  const win: PoolWindow = isPoolWindow(sp.get("window")) ? (sp.get("window") as PoolWindow) : "24h";
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.get("page") ?? "1", 10) || 1));

  const { sort, filter } = VIEW_QUERY[view](win);
  const params = new URLSearchParams({ page: String(page), page_size: String(POOL_PAGE_SIZE), sort_by: sort });
  // Meteora rejects an empty `query`, so a blank search omits it and browses every pool.
  if (q) params.set("query", q);
  else params.set("filter_by", filter);

  let res: Response;
  try {
    res = await fetch(`${METEORA_HOST}/pools?${params}`, { next: { revalidate: 60 } });
  } catch (e) {
    console.error("[pools/search] fetch failed:", e);
    return NextResponse.json({ error: "Pool search is unavailable right now. Try again in a moment." }, { status: 502 });
  }
  if (!res.ok) {
    return NextResponse.json({ error: `Pool search unavailable (${res.status})` }, { status: 502 });
  }

  const body = (await res.json()) as { total: number; pages: number; current_page: number; data: MeteoraPool[] };
  const pools = body.data.filter((p) => !p.is_blacklisted);
  const meta = await getTokenMeta(pools.flatMap((p) => [p.token_x.address, p.token_y.address]));
  const out: PoolSearchPage = {
    total: body.total,
    page: body.current_page,
    pages: body.pages,
    pools: pools.map((p) => toResult(p, win, meta)),
  };
  return NextResponse.json(out, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
}
