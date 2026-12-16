/** Ranked pool lists; the API route maps each to a Meteora sort plus a minimum-liquidity filter. */
export const POOL_VIEWS = ["trending", "topFeeTvl", "topFees", "tvl", "new"] as const;
export type PoolView = (typeof POOL_VIEWS)[number];

/** Look-back windows Meteora reports volume and fees for. */
export const POOL_WINDOWS = ["30m", "1h", "4h", "24h"] as const;
export type PoolWindow = (typeof POOL_WINDOWS)[number];

export const POOL_PAGE_SIZE = 20;

export interface PoolSearchToken {
  mint: string;
  symbol: string;
  verified: boolean;
  icon: string | null;
  priceUsd: number | null;
  /** Percent over the last 24 h, from Jupiter. */
  priceChange24h: number | null;
}

export interface PoolSearchResult {
  address: string;
  name: string;
  tokenX: PoolSearchToken;
  tokenY: PoolSearchToken;
  binStep: number;
  baseFeePct: number;
  tvl: number;
  volume: number;
  fees: number;
  /** Fees / TVL over the window, already in percent. */
  feeTvl: number;
  /** Unix seconds. */
  createdAt: number | null;
}

export interface PoolSearchPage {
  total: number;
  page: number;
  pages: number;
  pools: PoolSearchResult[];
}

export const isPoolView = (v: string | null): v is PoolView => !!v && (POOL_VIEWS as readonly string[]).includes(v);
export const isPoolWindow = (v: string | null): v is PoolWindow => !!v && (POOL_WINDOWS as readonly string[]).includes(v);

/** Base58, 32-44 chars: what a Solana address looks like. */
export const looksLikeAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
