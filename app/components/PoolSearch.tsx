"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, BadgeCheck, ChevronLeft, ChevronRight, RotateCw, Search, SearchX, X } from "lucide-react";
import { formatPrice, formatUsd } from "@/app/lib/format";
import {
  isPoolView,
  isPoolWindow,
  looksLikeAddress,
  POOL_PAGE_SIZE,
  type PoolSearchPage,
  type PoolSearchResult,
  type PoolSearchToken,
  type PoolView,
  type PoolWindow,
} from "@/app/lib/pool-search";
import { PairIcon } from "./TokenIcon";

const VIEWS: { id: PoolView; label: string; sortedBy: (w: string) => string }[] = [
  { id: "trending", label: "Trending", sortedBy: (w) => `${w} volume` },
  { id: "topFeeTvl", label: "Fee/TVL", sortedBy: (w) => `${w} fees relative to TVL` },
  { id: "topFees", label: "Fees", sortedBy: (w) => `${w} fees` },
  { id: "tvl", label: "TVL", sortedBy: () => "liquidity" },
  { id: "new", label: "New", sortedBy: () => "newest first" },
];
const WINDOWS: PoolWindow[] = ["30m", "1h", "4h", "24h"];

/** Desktop columns: rank, pool, TVL, volume, fees, fee/TVL, age, chevron. */
const GRID =
  "md:grid md:grid-cols-[2rem_minmax(17rem,2.4fr)_repeat(3,minmax(6rem,1fr))_minmax(7.5rem,1.1fr)_3.5rem_1rem] md:gap-x-4 md:items-center";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70";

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

function Change({ value }: { value: number | null }) {
  if (value == null || !Number.isFinite(value)) return null;
  const up = value >= 0;
  return (
    <span className={`tabular-nums ${up ? "text-emerald-400" : "text-rose-400"}`}>
      {up ? "+" : ""}
      {value.toFixed(Math.abs(value) < 10 ? 2 : 1)}%
    </span>
  );
}

function TokenPrice({ token }: { token: PoolSearchToken }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-neutral-400">{token.symbol}</span>
      <span className="tabular-nums text-neutral-200">{formatPrice(token.priceUsd)}</span>
      <Change value={token.priceChange24h} />
    </span>
  );
}

function PoolIdentity({ p }: { p: PoolSearchResult }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PairIcon x={p.tokenX} y={p.tokenY} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[15px] font-semibold text-neutral-50">
            {p.tokenX.symbol}
            <span className="text-neutral-500">/</span>
            {p.tokenY.symbol}
          </span>
          {p.tokenX.verified && p.tokenY.verified && (
            <BadgeCheck size={14} className="shrink-0 text-blue-400" aria-label="Both tokens verified" />
          )}
          <span className="shrink-0 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-px text-[11px] tabular-nums text-neutral-300">
            {p.binStep} bin
          </span>
          <span className="shrink-0 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-px text-[11px] tabular-nums text-neutral-300">
            {p.baseFeePct}%
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
          <TokenPrice token={p.tokenX} />
          <TokenPrice token={p.tokenY} />
        </div>
      </div>
    </div>
  );
}

function FeeTvl({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="text-sm font-medium tabular-nums text-emerald-400">{pct(value)}</span>
      <span className="h-1 w-16 overflow-hidden rounded-full bg-neutral-800" aria-hidden>
        <span className="block h-full rounded-full bg-emerald-500/70" style={{ width: `${w}%` }} />
      </span>
    </div>
  );
}

function PoolRow({ p, rank, win, maxFeeTvl }: { p: PoolSearchResult; rank: number; win: PoolWindow; maxFeeTvl: number }) {
  return (
    <Link
      href={`/pool/${p.address}`}
      className={`group block border-b border-neutral-800/70 px-4 py-3.5 transition-colors last:border-0 hover:bg-neutral-900/80 ${GRID} ${FOCUS} focus-visible:ring-inset`}
    >
      {/* Phone: identity on top, key stats below. */}
      <div className="md:hidden">
        <PoolIdentity p={p} />
        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div>
            <dt className="text-neutral-500">TVL</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-neutral-100">{usd(p.tvl)}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">{win} vol</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-neutral-100">{usd(p.volume)}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">{win} fee/TVL</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-emerald-400">{pct(p.feeTvl)}</dd>
          </div>
        </dl>
      </div>

      <span className="hidden text-xs tabular-nums text-neutral-500 md:block">{rank}</span>
      <div className="hidden min-w-0 md:block">
        <PoolIdentity p={p} />
      </div>
      <span className="hidden text-right text-sm tabular-nums text-neutral-100 md:block">{usd(p.tvl)}</span>
      <span className="hidden text-right text-sm tabular-nums text-neutral-200 md:block">{usd(p.volume)}</span>
      <span className="hidden text-right text-sm tabular-nums text-neutral-200 md:block">{usd(p.fees)}</span>
      <div className="hidden md:block">
        <FeeTvl value={p.feeTvl} max={maxFeeTvl} />
      </div>
      <span className="hidden text-right text-xs tabular-nums text-neutral-400 md:block">{age(p.createdAt)}</span>
      <ChevronRight
        size={16}
        aria-hidden
        className="hidden text-neutral-600 transition-colors group-hover:text-neutral-300 md:block"
      />
    </Link>
  );
}

function SkeletonRow() {
  return (
    <div className={`border-b border-neutral-800/70 px-4 py-3.5 last:border-0 ${GRID}`}>
      <span className="hidden md:block" />
      <div className="flex items-center gap-3">
        <span className="flex">
          <span className="size-8 rounded-full bg-neutral-800 motion-safe:animate-pulse" />
          <span className="-ml-2.5 size-8 rounded-full bg-neutral-800 motion-safe:animate-pulse" />
        </span>
        <div className="space-y-2">
          <div className="h-3.5 w-32 rounded bg-neutral-800 motion-safe:animate-pulse" />
          <div className="h-2.5 w-48 rounded bg-neutral-800/70 motion-safe:animate-pulse" />
        </div>
      </div>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="ml-auto hidden h-3.5 w-16 rounded bg-neutral-800 md:block motion-safe:animate-pulse" />
      ))}
      <div className="ml-auto hidden h-3 w-8 rounded bg-neutral-800 md:block motion-safe:animate-pulse" />
    </div>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-lg border border-neutral-800 bg-neutral-900/60 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`h-8 cursor-pointer rounded-md px-3 text-[13px] font-medium transition-colors ${FOCUS} ${
            value === o.id ? "bg-neutral-800 text-neutral-50 shadow-sm" : "text-neutral-400 hover:text-neutral-100"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SortHeader({
  id,
  active,
  onSort,
  children,
}: {
  id: PoolView;
  active: PoolView;
  onSort: (v: PoolView) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSort(id)}
      aria-pressed={active === id}
      className={`ml-auto inline-flex cursor-pointer items-center gap-1 rounded text-right transition-colors ${FOCUS} ${
        active === id ? "text-neutral-100" : "text-neutral-400 hover:text-neutral-200"
      }`}
    >
      {active === id && <ArrowDown size={12} aria-hidden />}
      {children}
    </button>
  );
}

export function PoolSearch() {
  const router = useRouter();
  const params = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);

  // Search state lives in the URL, so Back from a pool page lands on the same results.
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [view, setView] = useState<PoolView>(() => (isPoolView(params.get("view")) ? (params.get("view") as PoolView) : "trending"));
  const [win, setWin] = useState<PoolWindow>(() => (isPoolWindow(params.get("window")) ? (params.get("window") as PoolWindow) : "24h"));
  const q = useDebounced(query.trim(), 300);

  // A new search, sort or window starts from page 1: the stored page only counts for the list it was set on.
  const listKey = `${q}|${view}|${win}`;
  const [pageState, setPageState] = useState(() => ({ key: listKey, page: Math.max(1, Number(params.get("page")) || 1) }));
  const page = pageState.key === listKey ? pageState.page : 1;
  const goToPage = (n: number) => setPageState({ key: listKey, page: n });

  const [retries, setRetries] = useState(0);
  const reqKey = `${listKey}|${page}|${retries}`;
  const [result, setResult] = useState<{ key: string; data: PoolSearchPage | null; error: string | null } | null>(null);
  const loading = result?.key !== reqKey;
  const data = result?.data ?? null;
  const error = loading ? null : (result?.error ?? null);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (view !== "trending") sp.set("view", view);
    if (win !== "24h") sp.set("window", win);
    if (page > 1) sp.set("page", String(page));
    const s = sp.toString();
    window.history.replaceState(window.history.state, "", s ? `?${s}` : window.location.pathname);
  }, [q, view, win, page]);

  useEffect(() => {
    const ctrl = new AbortController();
    const key = `${q}|${view}|${win}|${page}|${retries}`;
    const sp = new URLSearchParams({ view, window: win, page: String(page) });
    if (q) sp.set("q", q);
    fetch(`/api/pools/search?${sp}`, { signal: ctrl.signal })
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
  }, [q, view, win, page, retries]);

  // "/" focuses search from anywhere; Escape clears it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = document.activeElement instanceof HTMLInputElement;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pools = data?.pools ?? [];
  const searching = q.length > 0;
  const maxFeeTvl = Math.max(0, ...pools.map((p) => p.feeTvl));
  const viewMeta = VIEWS.find((v) => v.id === view)!;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const s = query.trim();
    if (!s) return;
    // Enter on a pasted address, or on a search with a single hit, opens that pool.
    const exact = pools.find((p) => p.address === s);
    if (exact) return router.push(`/pool/${exact.address}`);
    if (q === s && pools.length === 1) return router.push(`/pool/${pools[0].address}`);
    if (looksLikeAddress(s)) router.push(`/pool/${s}`);
  };

  const clear = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  return (
    <div className="w-full">
      <form onSubmit={onSubmit} role="search" className="relative">
        <label htmlFor="pool-search" className="sr-only">
          Search Meteora DLMM pools
        </label>
        <Search size={18} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" />
        <input
          id="pool-search"
          ref={inputRef}
          type="search"
          inputMode="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && query && (e.preventDefault(), clear())}
          placeholder="Search by token, pair (SOL-USDC) or pool address"
          className="h-14 w-full rounded-xl border border-neutral-800 bg-neutral-900/70 pl-12 pr-14 text-[15px] text-neutral-50 placeholder:text-neutral-500 transition-colors hover:border-neutral-700 focus:border-blue-500/60 focus:outline-none focus:ring-4 focus:ring-blue-500/15 [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className={`absolute right-2 top-1/2 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 ${FOCUS}`}
          >
            <X size={16} />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 rounded border border-neutral-700 bg-neutral-800 px-1.5 font-mono text-xs text-neutral-400 sm:block">
            /
          </kbd>
        )}
      </form>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <Segmented label="Sort pools by" options={VIEWS} value={view} onChange={setView} />
        </div>
        <Segmented
          label="Stats window"
          options={WINDOWS.map((w) => ({ id: w, label: w.toUpperCase() }))}
          value={win}
          onChange={setWin}
        />
      </div>

      <div className="mt-5 mb-2 flex h-5 items-center justify-between px-1 text-xs text-neutral-400" aria-live="polite">
        <span>
          {data && !error ? (
            <>
              <span className="tabular-nums text-neutral-200">{data.total.toLocaleString()}</span> pools
              {searching && (
                <>
                  {" "}matching <span className="text-neutral-200">&ldquo;{q}&rdquo;</span>
                </>
              )}
              <span className="text-neutral-500"> · sorted by {viewMeta.sortedBy(win)}</span>
            </>
          ) : (
            " "
          )}
        </span>
        {loading && data && <RotateCw size={12} aria-label="Loading" className="text-neutral-500 motion-safe:animate-spin" />}
      </div>

      <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
        <div
          className={`hidden h-10 border-b border-neutral-800 bg-neutral-900/50 px-4 text-xs font-medium text-neutral-400 ${GRID}`}
          role="row"
        >
          <span>#</span>
          <span>Pool</span>
          <SortHeader id="tvl" active={view} onSort={setView}>TVL</SortHeader>
          <SortHeader id="trending" active={view} onSort={setView}>{win} Volume</SortHeader>
          <SortHeader id="topFees" active={view} onSort={setView}>{win} Fees</SortHeader>
          <SortHeader id="topFeeTvl" active={view} onSort={setView}>{win} Fee/TVL</SortHeader>
          <SortHeader id="new" active={view} onSort={setView}>Age</SortHeader>
          <span />
        </div>

        {error ? (
          <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
            <p className="text-sm text-neutral-200">{error}</p>
            <button
              type="button"
              onClick={() => setRetries((n) => n + 1)}
              className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-neutral-700 px-4 text-sm text-neutral-100 hover:bg-neutral-800 ${FOCUS}`}
            >
              <RotateCw size={14} aria-hidden /> Try again
            </button>
          </div>
        ) : loading && !data ? (
          Array.from({ length: 10 }, (_, i) => <SkeletonRow key={i} />)
        ) : pools.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
            <SearchX size={28} aria-hidden className="mb-1 text-neutral-600" />
            <p className="text-sm font-medium text-neutral-100">
              {searching ? <>No pools match &ldquo;{q}&rdquo;</> : "No pools to show"}
            </p>
            <p className="max-w-sm text-sm text-neutral-400">Try a token symbol like JUP, a pair like SOL-USDC, or paste a pool address.</p>
            {searching && (
              <button
                type="button"
                onClick={clear}
                className={`mt-2 inline-flex h-10 cursor-pointer items-center rounded-lg border border-neutral-700 px-4 text-sm text-neutral-100 hover:bg-neutral-800 ${FOCUS}`}
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className={`transition-opacity ${loading ? "opacity-50" : ""}`}>
            {pools.map((p, i) => (
              <PoolRow key={p.address} p={p} rank={(page - 1) * POOL_PAGE_SIZE + i + 1} win={win} maxFeeTvl={maxFeeTvl} />
            ))}
          </div>
        )}
      </div>

      {data && data.pages > 1 && !error && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-end gap-2 text-sm text-neutral-400">
          <span className="mr-2 tabular-nums">
            Page <span className="text-neutral-100">{page}</span> of {data.pages.toLocaleString()}
          </span>
          <button
            type="button"
            onClick={() => goToPage(Math.max(1, page - 1))}
            disabled={page <= 1 || loading}
            aria-label="Previous page"
            className={`flex size-10 cursor-pointer items-center justify-center rounded-lg border border-neutral-800 text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS}`}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => goToPage(Math.min(data.pages, page + 1))}
            disabled={page >= data.pages || loading}
            aria-label="Next page"
            className={`flex size-10 cursor-pointer items-center justify-center rounded-lg border border-neutral-800 text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS}`}
          >
            <ChevronRight size={16} />
          </button>
        </nav>
      )}
    </div>
  );
}
