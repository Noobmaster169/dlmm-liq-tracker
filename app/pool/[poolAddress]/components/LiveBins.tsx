"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, RotateCw, TriangleAlert } from "lucide-react";
import type { PoolData } from "@/app/lib/types";
import type { LiveEvent, LiveSwap } from "@/app/lib/live-types";
import { formatPrice } from "@/app/lib/format";

// ── state ────────────────────────────────────────────────────────────

interface SwapRow extends LiveSwap {
  key: string;
  receivedAt: number;
}

interface Section {
  id: number;
  binId: number;
  /** bins moved from the previous section (+ up, − down), 0 for the first */
  jump: number;
  slot: number;
  enteredAt: number;
  leftAt: number | null;
  /** the first bin: we joined mid-stay, so its duration is a lower bound */
  partial: boolean;
  /** the connection dropped during this bin, so its duration and swaps may be incomplete */
  gap: boolean;
  swaps: SwapRow[];
}

type Status = "connecting" | "live" | "reconnecting" | "error";

interface State {
  status: Status;
  startedAt: number;
  sections: Section[]; // newest first
  seen: Set<string>;
  nextId: number;
}

type Action =
  | { type: "event"; ev: LiveEvent; now: number }
  | { type: "status"; status: Status }
  | { type: "reset"; now: number };

const MAX_SECTIONS = 200;
const MAX_SWAPS_PER_SECTION = 1000;

const initialState = (now: number): State => ({
  status: "connecting",
  startedAt: now,
  sections: [],
  seen: new Set(),
  nextId: 1,
});

/** Moves the price to binId at slot, opening a new section when the bin changed. */
function observe(state: State, binId: number, slot: number, now: number): State {
  const [cur, ...rest] = state.sections;
  if (!cur) {
    return {
      ...state,
      nextId: state.nextId + 1,
      sections: [{ id: state.nextId, binId, jump: 0, slot, enteredAt: now, leftAt: null, partial: true, gap: false, swaps: [] }],
    };
  }
  if (slot < cur.slot) return state; // stale
  if (binId === cur.binId) return slot === cur.slot ? state : { ...state, sections: [{ ...cur, slot }, ...rest] };
  const next: Section = {
    id: state.nextId,
    binId,
    jump: binId - cur.binId,
    slot,
    enteredAt: now,
    leftAt: null,
    partial: false,
    gap: false,
    swaps: [],
  };
  return {
    ...state,
    nextId: state.nextId + 1,
    sections: [next, { ...cur, leftAt: now }, ...rest].slice(0, MAX_SECTIONS),
  };
}

function addSwap(state: State, swap: LiveSwap, now: number): State {
  const key = `${swap.signature}:${swap.startBinId}:${swap.endBinId}:${swap.amountIn}`;
  if (state.seen.has(key)) return state;
  const seen = new Set(state.seen).add(key);
  let s: State = { ...state, seen };

  // An account update we never got: the swap starts in a bin newer than the current one.
  const cur = s.sections[0];
  if (!cur || (swap.slot > cur.slot && swap.startBinId !== cur.binId)) {
    s = observe(s, swap.startBinId, swap.slot, now);
  }

  // The swap belongs to the stay in its start bin that had begun by its slot.
  let idx = s.sections.findIndex((sec) => sec.binId === swap.startBinId && sec.slot <= swap.slot);
  if (idx < 0) idx = s.sections.findIndex((sec) => sec.binId === swap.startBinId);
  if (idx < 0) idx = 0;

  const row: SwapRow = { ...swap, key, receivedAt: now };
  const sections = s.sections.slice();
  const target = sections[idx];
  const swaps = [row, ...target.swaps].sort((a, b) => b.slot - a.slot).slice(0, MAX_SWAPS_PER_SECTION);
  sections[idx] = { ...target, swaps };
  s = { ...s, sections };

  // and it may have moved the price on (backup for a missed account update)
  if (swap.endBinId !== swap.startBinId && swap.slot > s.sections[0].slot) {
    s = observe(s, swap.endBinId, swap.slot, now);
  }
  return s;
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "reset":
      return initialState(action.now);
    case "status": {
      if (action.status === state.status) return state;
      const markGap = action.status === "reconnecting" && state.sections.length > 0;
      const sections = markGap ? [{ ...state.sections[0], gap: true }, ...state.sections.slice(1)] : state.sections;
      return { ...state, status: action.status, sections };
    }
    case "event": {
      const { ev, now } = action;
      if (ev.type === "status") return reducer(state, { type: "status", status: ev.state });
      const live = { ...state, status: "live" as const };
      if (ev.type === "hello" || ev.type === "bin") return observe(live, ev.activeId, ev.slot, now);
      return addSwap(live, ev.swap, now);
    }
  }
}

// ── formatting ───────────────────────────────────────────────────────

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function fmtAmount(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e4) return (n / 1e3).toFixed(1) + "K";
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n === 0) return "0";
  return n.toPrecision(3);
}

function fmtUsd(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n === 0) return "$0";
  if (n < 0.01) return "<$0.01";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (n >= 1e4) return "$" + (n / 1e3).toFixed(1) + "K";
  if (n >= 1000) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return "$" + n.toFixed(2);
}

function fmtQuote(n: number): string {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toPrecision(6).replace(/\.?0+$/, "");
  return formatPrice(n).slice(1); // reuse the subscript-zero style without the $
}

const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);

// ── pricing ──────────────────────────────────────────────────────────

interface Pricer {
  /** Y per X at a bin */
  binPrice: (binId: number) => number;
  /** USD per X at a bin (null when no USD price is known) */
  binUsd: (binId: number) => number | null;
  swap: (s: LiveSwap) => {
    buy: boolean;
    inAmt: number;
    outAmt: number;
    inSym: string;
    outSym: string;
    usd: number | null;
    feeUsd: number | null;
    feePct: number;
  };
}

function makePricer(pool: PoolData): Pricer {
  const { binStep, tokenX: X, tokenY: Y } = pool;
  const base = 1 + binStep / 10_000;
  const decAdj = 10 ** (X.decimals - Y.decimals);
  const binPrice = (binId: number) => base ** binId * decAdj;
  const binUsd = (binId: number) =>
    Y.usdPrice != null ? binPrice(binId) * Y.usdPrice : X.usdPrice;
  return {
    binPrice,
    binUsd,
    swap(s) {
      const xIn = s.swapForY;
      const inDec = xIn ? X.decimals : Y.decimals;
      const outDec = xIn ? Y.decimals : X.decimals;
      const inAmt = Number(s.amountIn) / 10 ** inDec;
      const outAmt = Number(s.amountOut) / 10 ** outDec;
      const fee = Number(s.fee) / 10 ** inDec;
      const xAmt = xIn ? inAmt : outAmt;
      const yAmt = xIn ? outAmt : inAmt;
      const xUsd = binUsd(s.startBinId);
      const usd = Y.usdPrice != null ? yAmt * Y.usdPrice : xUsd != null ? xAmt * xUsd : null;
      const inUsd = xIn ? xUsd : Y.usdPrice;
      return {
        buy: !xIn,
        inAmt,
        outAmt,
        inSym: xIn ? X.symbol : Y.symbol,
        outSym: xIn ? Y.symbol : X.symbol,
        usd,
        feeUsd: inUsd != null ? fee * inUsd : null,
        feePct: inAmt > 0 ? (fee / inAmt) * 100 : 0,
      };
    },
  };
}

// ── component ────────────────────────────────────────────────────────

const SECTIONS_STEP = 40;
const SWAPS_STEP = 25;
const SOLSCAN = "https://solscan.io";

export function LiveBins({ pool }: { pool: PoolData }) {
  const [state, dispatch] = useReducer(reducer, 0, () => initialState(Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const [sectionLimit, setSectionLimit] = useState(SECTIONS_STEP);
  const pricer = useMemo(() => makePricer(pool), [pool]);
  const address = pool.poolAddress;

  useEffect(() => {
    const es = new EventSource(`/api/pool/${address}/stream`);
    es.onmessage = (e) => {
      try {
        dispatch({ type: "event", ev: JSON.parse(e.data) as LiveEvent, now: Date.now() });
      } catch {
        /* ignore malformed frames */
      }
    };
    es.onerror = () => {
      // EventSource retries on its own unless the server refused the stream outright
      dispatch({ type: "status", status: es.readyState === EventSource.CLOSED ? "error" : "reconnecting" });
    };
    return () => es.close();
  }, [address, attempt]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const { sections, status } = state;
  const current = sections[0];

  const stats = useMemo(() => {
    let swaps = 0, buyUsd = 0, sellUsd = 0, maxUsd = 0;
    for (const sec of sections) {
      for (const s of sec.swaps) {
        swaps++;
        const v = pricer.swap(s);
        if (v.usd == null) continue;
        if (v.buy) buyUsd += v.usd;
        else sellUsd += v.usd;
        if (v.usd > maxUsd) maxUsd = v.usd;
      }
    }
    // only whole stays count towards the average
    const closed = sections.filter((s) => s.leftAt != null && !s.partial && !s.gap);
    const avg = closed.length
      ? closed.reduce((t, s) => t + (s.leftAt! - s.enteredAt), 0) / closed.length
      : null;
    return { swaps, buyUsd, sellUsd, maxUsd, avg, changes: Math.max(0, sections.length - 1) };
  }, [sections, pricer]);

  const Y = pool.tokenY.symbol;

  return (
    <section aria-label="Live bin activity" className="space-y-3">
      {/* session bar */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-4 py-2.5">
          <StatusPill status={status} />
          <span className="text-xs text-gray-400 tabular-nums">
            Watching {fmtDuration(now - state.startedAt)}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-white/5 sm:grid-cols-3 lg:grid-cols-6 [&>div]:bg-[var(--background)] [&>div]:px-4 [&>div]:py-3">
          <Stat label="Current bin">
            {current ? (
              <>
                <span className="font-mono">{current.binId}</span>
                <span className="ml-1.5 text-xs text-gray-400">{formatPrice(pricer.binUsd(current.binId))}</span>
              </>
            ) : (
              "—"
            )}
          </Stat>
          <Stat label="Duration">
            {current ? (
              <span className="text-emerald-300">
                {fmtDuration(now - current.enteredAt)}
                {current.partial && "+"}
              </span>
            ) : (
              "—"
            )}
          </Stat>
          <Stat label="Avg duration">{stats.avg != null ? fmtDuration(stats.avg) : "—"}</Stat>
          <Stat label="Bin changes">{stats.changes}</Stat>
          <Stat label="Swaps">{stats.swaps.toLocaleString()}</Stat>
          <Stat label="Volume">
            {fmtUsd(stats.buyUsd + stats.sellUsd)}
            <SplitBar buy={stats.buyUsd} sell={stats.sellUsd} className="mt-1.5" />
          </Stat>
        </dl>
      </div>

      {status === "error" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <span>The live stream stopped. Check the RPC_URL and try again.</span>
          <button
            type="button"
            onClick={() => {
              dispatch({ type: "reset", now: Date.now() });
              setAttempt((a) => a + 1);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-500/20 px-3 font-medium hover:bg-red-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 cursor-pointer"
          >
            <RotateCw size={14} aria-hidden /> Reconnect
          </button>
        </div>
      )}

      {/* timeline */}
      <div className="overflow-hidden rounded-xl border border-white/10">
        <div className="hidden md:grid grid-cols-[3rem_3.5rem_minmax(0,1fr)_8.5rem_4.5rem_5rem_7rem] gap-3 border-b border-white/10 bg-white/[0.02] px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">
          <span>Age</span>
          <span>Side</span>
          <span>Amount</span>
          <span className="text-right">Size</span>
          <span className="text-right">Fee</span>
          <span className="text-right">Bins</span>
          <span className="text-right">Trader</span>
        </div>

        <div className="max-h-[75vh] overflow-y-auto overscroll-contain" aria-live="polite" aria-relevant="additions">
          {sections.length === 0 ? (
            <LoadingRows />
          ) : (
            sections.slice(0, sectionLimit).map((sec, i) => (
              <BinSection
                key={sec.id}
                sec={sec}
                isCurrent={i === 0}
                now={now}
                pricer={pricer}
                maxUsd={stats.maxUsd}
                quote={Y}
              />
            ))
          )}
          {sections.length > sectionLimit && (
            <div className="border-t border-white/5 p-3 text-center">
              <button
                type="button"
                onClick={() => setSectionLimit((n) => n + SECTIONS_STEP)}
                className="h-10 rounded-lg px-4 text-sm text-gray-300 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 cursor-pointer"
              >
                Show {Math.min(SECTIONS_STEP, sections.length - sectionLimit)} older bins
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StatusPill({ status }: { status: Status }) {
  const map = {
    connecting: { dot: "bg-gray-400", text: "Connecting", cls: "text-gray-300" },
    live: { dot: "bg-emerald-400 motion-safe:animate-pulse", text: "Live", cls: "text-emerald-300" },
    reconnecting: { dot: "bg-amber-400 motion-safe:animate-pulse", text: "Reconnecting — durations may be off", cls: "text-amber-300" },
    error: { dot: "bg-red-400", text: "Disconnected", cls: "text-red-300" },
  }[status];
  return (
    <span className={`inline-flex items-center gap-2 text-xs font-medium ${map.cls}`} role="status">
      <span className={`h-2 w-2 rounded-full ${map.dot}`} aria-hidden />
      {map.text}
    </span>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-1 truncate text-base font-semibold tabular-nums text-gray-100">{children}</dd>
    </div>
  );
}

function SplitBar({ buy, sell, className = "" }: { buy: number; sell: number; className?: string }) {
  const total = buy + sell;
  const b = total > 0 ? (buy / total) * 100 : 50;
  return (
    <span
      className={`flex h-1 w-full max-w-28 overflow-hidden rounded-full bg-white/10 ${className}`}
      title={total > 0 ? `Buys ${fmtUsd(buy)} · Sells ${fmtUsd(sell)}` : undefined}
      aria-hidden
    >
      {total > 0 && (
        <>
          <span className="bg-emerald-400/80" style={{ width: `${b}%` }} />
          <span className="bg-rose-400/80" style={{ width: `${100 - b}%` }} />
        </>
      )}
    </span>
  );
}

function BinSection({
  sec,
  isCurrent,
  now,
  pricer,
  maxUsd,
  quote,
}: {
  sec: Section;
  isCurrent: boolean;
  now: number;
  pricer: Pricer;
  maxUsd: number;
  quote: string;
}) {
  const [limit, setLimit] = useState(SWAPS_STEP);
  const duration = (sec.leftAt ?? now) - sec.enteredAt;

  let buys = 0, sells = 0, buyUsd = 0, sellUsd = 0, feeUsd = 0;
  const rows = sec.swaps.map((s) => {
    const v = pricer.swap(s);
    if (v.buy) { buys++; buyUsd += v.usd ?? 0; } else { sells++; sellUsd += v.usd ?? 0; }
    feeUsd += v.feeUsd ?? 0;
    return { s, v };
  });

  const up = sec.jump > 0;
  const Arrow = up ? ArrowUp : ArrowDown;

  return (
    <div className="border-b border-white/5 last:border-b-0">
      {/* bin row */}
      <div
        className={`sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-white/10 bg-[#1b1e25] px-4 py-2.5 ${
          isCurrent ? "shadow-[inset_3px_0_0_0_var(--color-emerald-400)]" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {sec.jump !== 0 ? (
            <span
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md ${up ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`}
              aria-label={up ? "Price moved up" : "Price moved down"}
            >
              <Arrow size={14} strokeWidth={2.5} />
            </span>
          ) : (
            <span className="h-6 w-6 rounded-md bg-white/5" aria-hidden />
          )}
          <span className="font-mono text-sm font-semibold text-gray-100">Bin {sec.binId}</span>
          {Math.abs(sec.jump) > 1 && (
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-gray-300" title="Bins skipped in one move">
              {up ? "+" : ""}{sec.jump} bins
            </span>
          )}
          <span className="text-sm tabular-nums text-gray-300">{formatPrice(pricer.binUsd(sec.binId))}</span>
          <span className="hidden text-xs tabular-nums text-gray-500 sm:inline">
            {fmtQuote(pricer.binPrice(sec.binId))} {quote}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-4 text-xs tabular-nums text-gray-400">
          <span>
            <span className="text-gray-200">{sec.swaps.length}</span> {sec.swaps.length === 1 ? "swap" : "swaps"}
            {sec.swaps.length > 0 && (
              <span className="hidden sm:inline">
                {" "}· <span className="text-emerald-300">{buys}</span>/<span className="text-rose-300">{sells}</span>
              </span>
            )}
          </span>
          <span className="hidden items-center gap-2 sm:inline-flex">
            <span className="text-gray-200">{fmtUsd(buyUsd + sellUsd)}</span>
            <SplitBar buy={buyUsd} sell={sellUsd} className="w-14" />
          </span>
          <span className="hidden lg:inline">fees <span className="text-gray-200">{fmtUsd(feeUsd)}</span></span>
          <span className={`inline-flex min-w-[6.5rem] items-center justify-end gap-1.5 text-sm font-semibold ${isCurrent ? "text-emerald-300" : "text-gray-100"}`}>
            {sec.gap && (
              <span title="The connection dropped during this bin, so this may be off">
                <TriangleAlert size={13} className="text-amber-400" aria-label="Connection dropped during this bin" />
              </span>
            )}
            <span className="text-[11px] font-normal uppercase tracking-wide text-gray-500">Duration</span>
            <span title={sec.partial ? "Already in this bin when you opened the page" : undefined}>
              {fmtDuration(duration)}
              {sec.partial && "+"}
            </span>
          </span>
        </div>
      </div>

      {/* swaps */}
      {rows.length === 0 && isCurrent && (
        <p className="px-4 py-3 text-xs text-gray-500">No swaps in this bin yet. New ones appear here as they land.</p>
      )}
      {rows.slice(0, limit).map(({ s, v }) => (
        <SwapLine key={s.key} s={s} v={v} now={now} maxUsd={maxUsd} />
      ))}
      {rows.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + SWAPS_STEP * 4)}
          className="h-10 w-full text-xs text-gray-400 hover:bg-white/[0.03] hover:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 cursor-pointer"
        >
          Show {Math.min(SWAPS_STEP * 4, rows.length - limit)} more swaps
        </button>
      )}
    </div>
  );
}

function SwapLine({ s, v, now, maxUsd }: { s: SwapRow; v: ReturnType<Pricer["swap"]>; now: number; maxUsd: number }) {
  // log scale, so a $50 swap is still visible next to a $50k one
  const w = v.usd && maxUsd > 0 ? Math.max(4, (Math.log10(1 + v.usd) / Math.log10(1 + maxUsd)) * 100) : 0;
  const big = (v.usd ?? 0) >= 10_000;
  const mid = (v.usd ?? 0) >= 1_000;
  const moved = s.endBinId - s.startBinId;
  const fresh = now - s.receivedAt < 1500;

  return (
    <div
      className={`grid grid-cols-[2.5rem_3.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-white/[0.04] px-4 py-2 text-sm md:grid-cols-[3rem_3.5rem_minmax(0,1fr)_8.5rem_4.5rem_5rem_7rem] ${
        fresh ? "motion-safe:animate-[live-in_600ms_ease-out] bg-white/[0.03]" : ""
      } hover:bg-white/[0.02]`}
    >
      <span className="tabular-nums text-xs text-gray-500" title="Time since the swap arrived">{fmtElapsed(now - s.receivedAt)}</span>
      <span
        className={`w-fit rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${
          v.buy ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300"
        }`}
      >
        {v.buy ? "BUY" : "SELL"}
      </span>
      <span className="min-w-0 truncate tabular-nums text-gray-300 max-md:col-start-3 max-md:row-start-2 max-md:col-span-2 max-md:text-xs max-md:text-gray-500">
        {fmtAmount(v.inAmt)} <span className="text-gray-500">{v.inSym}</span>
        <span className="mx-1.5 text-gray-600">→</span>
        {fmtAmount(v.outAmt)} <span className="text-gray-500">{v.outSym}</span>
      </span>
      <span className="flex flex-col items-end gap-1 max-md:col-start-4 max-md:row-start-1">
        <span className={`tabular-nums font-semibold ${big ? "text-amber-300" : mid ? "text-gray-100" : "text-gray-300"}`}>
          {fmtUsd(v.usd)}
        </span>
        <span className="h-1 w-20 overflow-hidden rounded-full bg-white/5 md:w-full" aria-hidden>
          <span
            className={`block h-full rounded-full ${v.buy ? "bg-emerald-400/70" : "bg-rose-400/70"}`}
            style={{ width: `${w}%`, marginLeft: "auto" }}
          />
        </span>
      </span>
      <span className="hidden text-right text-xs tabular-nums text-gray-400 md:block" title={v.feeUsd != null ? `Fee ${fmtUsd(v.feeUsd)}` : undefined}>
        {v.feePct < 0.01 ? "<0.01" : v.feePct.toFixed(2)}%
      </span>
      <span className="hidden text-right font-mono text-xs md:block">
        {moved !== 0 ? (
          <span className={moved > 0 ? "text-emerald-300" : "text-rose-300"} title={`Bin ${s.startBinId} → ${s.endBinId}`}>
            {moved > 0 ? "+" : ""}
            {moved}
          </span>
        ) : (
          <span className="text-gray-600">—</span>
        )}
      </span>
      <span className="hidden items-center justify-end gap-1 md:flex">
        <a
          href={`${SOLSCAN}/account/${s.from}`}
          target="_blank"
          rel="noreferrer"
          className="rounded px-1 py-0.5 font-mono text-xs text-gray-400 hover:text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {short(s.from)}
        </a>
        <a
          href={`${SOLSCAN}/tx/${s.signature}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Open transaction on Solscan"
          className="inline-flex h-7 w-7 items-center justify-center rounded text-gray-500 hover:bg-white/5 hover:text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <ExternalLink size={13} />
        </a>
      </span>
    </div>
  );
}

function LoadingRows() {
  return (
    <div aria-label="Connecting to the pool" className="divide-y divide-white/5">
      <div className="flex items-center gap-3 bg-[#1b1e25] px-4 py-3">
        <span className="h-6 w-6 rounded-md bg-white/10 motion-safe:animate-pulse" />
        <span className="h-4 w-32 rounded bg-white/10 motion-safe:animate-pulse" />
        <span className="ml-auto h-4 w-24 rounded bg-white/10 motion-safe:animate-pulse" />
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="h-3 w-6 rounded bg-white/5 motion-safe:animate-pulse" />
          <span className="h-4 w-10 rounded bg-white/5 motion-safe:animate-pulse" />
          <span className="h-3 w-48 rounded bg-white/5 motion-safe:animate-pulse" />
          <span className="ml-auto h-3 w-16 rounded bg-white/5 motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  );
}
