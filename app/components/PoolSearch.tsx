"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import { formatUsd, truncateAddress } from "@/app/lib/format";
import {
  looksLikeAddress,
  type PoolSearchPage,
  type PoolView,
  type PoolWindow,
} from "@/app/lib/pool-search";

const VIEWS: { id: PoolView; label: string; title: string }[] = [
  { id: "trending", label: "Trending", title: "Most volume in the window" },
  { id: "topFeeTvl", label: "Top fee/TVL", title: "Most fees earned relative to TVL" },
  { id: "topFees", label: "Top fees", title: "Most fees earned in the window" },
  { id: "tvl", label: "TVL", title: "Most liquidity" },
  { id: "new", label: "New", title: "Newest pools with at least $5K TVL" },
];
const WINDOWS: PoolWindow[] = ["30m", "1h", "4h", "24h"];

const GRID =
  "grid grid-cols-[minmax(13rem,1.6fr)_repeat(4,minmax(5.5rem,1fr))_minmax(4rem,0.6fr)] gap-x-3 items-center";

function age(createdAt: number | null): string {
  if (!createdAt) return "—";
  const s = Date.now() / 1000 - createdAt;
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 365) return `${Math.floor(s / 86400)}d`;
  return `${(s / (86400 * 365)).toFixed(1)}y`;
}

const usd = (n: number) => (n > 0 ? formatUsd(n) : "$0");
// Meteora's fee_tvl_ratio is already a percentage (fees / TVL × 100).
const pct = (r: number) => (r <= 0 ? "0%" : r < 0.01 ? "<0.01%" : `${r.toFixed(r < 10 ? 2 : 1)}%`);

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function PoolSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<PoolView>("trending");
  const [win, setWin] = useState<PoolWindow>("24h");
  const inputRef = useRef<HTMLInputElement>(null);

  const q = useDebounced(query.trim(), 300);

  // A new search, view or window starts from page 1: the stored page only counts for the list it was set on.
  const listKey = `${q}|${view}|${win}`;
  const [pageState, setPageState] = useState({ key: listKey, page: 1 });
  const page = pageState.key === listKey ? pageState.page : 1;
  const setPage = (fn: (n: number) => number) => setPageState({ key: listKey, page: fn(page) });

  // The last response (kept on screen, dimmed, while the next one loads) and the request it answered.
  const reqKey = `${listKey}|${page}`;
  const [result, setResult] = useState<{ key: string; data: PoolSearchPage | null; error: string | null } | null>(null);
  const loading = result?.key !== reqKey;
  const data = result?.data ?? null;
  const error = loading ? null : (result?.error ?? null);

  useEffect(() => {
    const ctrl = new AbortController();
    const key = `${q}|${view}|${win}|${page}`;
    const params = new URLSearchParams({ view, window: win, page: String(page) });
    if (q) params.set("q", q);
    fetch(`/api/pools/search?${params}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Search failed");
        setResult({ key, data: body as PoolSearchPage, error: null });
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setResult((prev) => ({ key, data: prev?.data ?? null, error: e instanceof Error ? e.message : "Search failed" }));
      });
    return () => ctrl.abort();
  }, [q, view, win, page]);

  // "/" focuses the search box from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const s = query.trim();
    if (!s) return;
    // Enter on a pasted address, or a search with a single hit, goes straight to that pool.
    const pools = data?.pools ?? [];
    const exact = pools.find((p) => p.address === s);
    if (exact) return router.push(`/pool/${exact.address}`);
    if (q === s && pools.length === 1) return router.push(`/pool/${pools[0].address}`);
    if (looksLikeAddress(s)) router.push(`/pool/${s}`);
  };

  const pools = data?.pools ?? [];
  const searching = q.length > 0;

  return (
    <div className="w-full">
      <form onSubmit={onSubmit} className="relative mb-4">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search pools by token, pair (SOL-USDC) or address…"
          aria-label="Search Meteora DLMM pools"
          autoFocus
          spellCheck={false}
          className="w-full h-12 pl-11 pr-11 rounded-lg bg-white/5 border border-white/10 text-sm placeholder:text-gray-600 focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/25 transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-gray-500 hover:text-gray-300 cursor-pointer"
          >
            <X size={16} />
          </button>
        )}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Sort pools">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={view === v.id}
              title={v.title}
              onClick={() => setView(v.id)}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                view === v.id ? "bg-white/10 text-gray-100" : "text-gray-500 hover:text-gray-300 hover:bg-white/5"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex gap-0.5 p-0.5 rounded-md bg-white/5 border border-white/10" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button
              key={w}
              onClick={() => setWin(w)}
              aria-pressed={win === w}
              className={`h-7 px-2.5 rounded text-[11px] font-medium uppercase transition-colors cursor-pointer ${
                win === w ? "bg-white/10 text-gray-100" : "text-gray-500 hover:text-gray-300"
              }`}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] overflow-x-auto">
        <div className="min-w-[48rem]">
          <div className={`${GRID} px-4 h-9 text-[11px] uppercase tracking-wide text-gray-500 border-b border-white/[0.06]`}>
            <span>Pool</span>
            <span className="text-right">TVL</span>
            <span className="text-right">{win} Volume</span>
            <span className="text-right">{win} Fees</span>
            <span className="text-right">{win} Fee/TVL</span>
            <span className="text-right">Age</span>
          </div>

          {error ? (
            <div className="px-4 py-12 text-center text-sm text-red-400">{error}</div>
          ) : loading && !data ? (
            Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-14 px-4 flex items-center border-b border-white/[0.04] last:border-0">
                <div className="h-3 w-full rounded bg-white/[0.04] animate-pulse" />
              </div>
            ))
          ) : pools.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-gray-500">
              {searching ? <>No pools match &ldquo;{q}&rdquo;.</> : "No pools found."}
            </div>
          ) : (
            <div className={loading ? "opacity-50 transition-opacity" : "transition-opacity"}>
              {pools.map((p) => (
                <Link
                  key={p.address}
                  href={`/pool/${p.address}`}
                  className={`${GRID} px-4 h-14 border-b border-white/[0.04] last:border-0 hover:bg-white/[0.04] focus-visible:bg-white/[0.06] focus-visible:outline-none transition-colors`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-gray-100 truncate">
                        {p.tokenX.symbol}-{p.tokenY.symbol}
                      </span>
                      {p.tokenX.verified && p.tokenY.verified && (
                        <BadgeCheck size={13} className="text-blue-400 shrink-0" aria-label="Both tokens verified" />
                      )}
                      <span className="text-[10px] text-gray-400 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                        {p.binStep}bp
                      </span>
                      <span className="text-[10px] text-gray-500 shrink-0 tabular-nums">{p.baseFeePct}%</span>
                    </div>
                    <div className="text-[11px] font-mono text-gray-600">{truncateAddress(p.address)}</div>
                  </div>
                  <span className="text-right text-sm tabular-nums text-gray-200">{usd(p.tvl)}</span>
                  <span className="text-right text-sm tabular-nums text-gray-300">{usd(p.volume)}</span>
                  <span className="text-right text-sm tabular-nums text-gray-300">{usd(p.fees)}</span>
                  <span className="text-right text-sm tabular-nums text-emerald-400">{pct(p.feeTvl)}</span>
                  <span className="text-right text-xs tabular-nums text-gray-500">{age(p.createdAt)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {data && data.pages > 1 && !error && (
        <div className="flex items-center justify-between mt-3 text-xs text-gray-500">
          <span className="tabular-nums">
            {data.total.toLocaleString()} pools{loading && <Loader2 size={12} className="inline ml-2 animate-spin" />}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((n) => Math.max(1, n - 1))}
              disabled={page <= 1 || loading}
              aria-label="Previous page"
              className="h-8 w-8 flex items-center justify-center rounded-md border border-white/10 hover:bg-white/5 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="tabular-nums">
              {page} / {data.pages}
            </span>
            <button
              onClick={() => setPage((n) => Math.min(data.pages, n + 1))}
              disabled={page >= data.pages || loading}
              aria-label="Next page"
              className="h-8 w-8 flex items-center justify-center rounded-md border border-white/10 hover:bg-white/5 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
