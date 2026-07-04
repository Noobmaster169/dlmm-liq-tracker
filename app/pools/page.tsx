"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import Link from "next/link";
import { PoolData } from "@/app/lib/types";
import { truncateAddress } from "@/app/lib/format";
import { X, Plus, Loader2, ArrowLeft, ExternalLink } from "lucide-react";
import { CombinedLiquidityChart } from "./components/CombinedLiquidityChart";
import { PoolHeader } from "@/app/pool/[poolAddress]/components/PoolHeader";
import { PriceChart } from "@/app/pool/[poolAddress]/components/PriceChart";

const POOL_REFETCH_COOLDOWN = 30_000;

const POOL_COLORS = [
  "#3b82f6", // blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#ef4444", // red
  "#a855f7", // purple
  "#14b8a6", // teal
  "#fb923c", // orange
  "#ec4899", // pink
];

function PoolCard({
  pool,
  color,
  onRemove,
}: {
  pool: PoolData;
  color: string;
  onRemove: () => void;
}) {
  const activeBin = pool.bins.find((b) => b.isActiveBin);
  const activePrice = activeBin ? Number(activeBin.pricePerToken) : null;
  const liquidBins = pool.bins.filter(
    (b) => b.xAmountDecimal > 0 || b.yAmountDecimal > 0 || b.isActiveBin
  ).length;

  return (
    <div className="bg-white/5 border border-white/10 rounded-lg p-3 flex items-start gap-3">
      <div
        className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0"
        style={{ backgroundColor: color }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-xs font-semibold text-gray-200">
            {pool.tokenX.symbol}/{pool.tokenY.symbol}
          </span>
          <span className="text-[10px] text-gray-500 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded">
            {pool.binStep}bp
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono text-gray-500">
            {truncateAddress(pool.poolAddress)}
          </span>
          <a
            href={`https://app.meteora.ag/dlmm/${pool.poolAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-gray-700 hover:text-gray-400 transition-colors"
          >
            <ExternalLink size={10} />
          </a>
        </div>
        {activePrice !== null && (
          <div className="text-[10px] text-gray-600 mt-0.5">
            Active:{" "}
            <span className="text-gray-400">
              {activePrice < 0.01
                ? activePrice.toExponential(3)
                : activePrice.toPrecision(6)}
            </span>
          </div>
        )}
        <div className="text-[10px] text-gray-700 mt-0.5">{liquidBins} liquid bins</div>
      </div>
      <button
        onClick={onRemove}
        className="text-gray-600 hover:text-gray-400 transition-colors cursor-pointer flex-shrink-0 mt-0.5"
      >
        <X size={14} />
      </button>
    </div>
  );
}

export default function PoolsPage() {
  const [inputAddress, setInputAddress] = useState("");
  const [pools, setPools] = useState<PoolData[]>([]);
  const [loading, setLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Keep a ref to latest pools so refetch callback never goes stale
  const poolsRef = useRef<PoolData[]>([]);
  const lastRefetchRef = useRef(0);
  useEffect(() => {
    poolsRef.current = pools;
  }, [pools]);

  // Re-fetch all tracked pools (called on bin change, throttled)
  const refetchAllPools = useCallback(async () => {
    const current = poolsRef.current;
    if (current.length === 0) return;
    const results = await Promise.all(
      current.map(async (p) => {
        try {
          const res = await fetch(`/api/pool/${p.poolAddress}`);
          if (!res.ok) return p;
          return (await res.json()) as PoolData;
        } catch {
          return p; // keep stale on error
        }
      })
    );
    setPools(results);
    lastRefetchRef.current = Date.now();
  }, []);

  const handleBinChange = useCallback(() => {
    if (Date.now() - lastRefetchRef.current >= POOL_REFETCH_COOLDOWN) {
      refetchAllPools();
    }
  }, [refetchAllPools]);

  const addPool = useCallback(async () => {
    const addr = inputAddress.trim();
    if (!addr) return;

    if (pools.some((p) => p.poolAddress === addr)) {
      setAddError("Pool already added");
      return;
    }

    setLoading(true);
    setAddError(null);

    try {
      const res = await fetch(`/api/pool/${addr}`);
      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.error || "Failed to fetch pool");
      }
      const pool: PoolData = await res.json();

      if (pools.length > 0) {
        const ref = pools[0];
        if (
          pool.tokenX.mint !== ref.tokenX.mint ||
          pool.tokenY.mint !== ref.tokenY.mint
        ) {
          throw new Error(
            `Token pair mismatch: expected ${ref.tokenX.symbol}/${ref.tokenY.symbol}, got ${pool.tokenX.symbol}/${pool.tokenY.symbol}`
          );
        }
      }

      setPools((prev) => [...prev, pool]);
      setInputAddress("");
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [inputAddress, pools]);

  const removePool = useCallback((addr: string) => {
    setPools((prev) => prev.filter((p) => p.poolAddress !== addr));
  }, []);

  const hasPool = pools.length > 0;
  // Use smallest bin step across pools for most sensitive bin-change detection
  const minBinStep = hasPool ? Math.min(...pools.map((p) => p.binStep)) : 1;

  return (
    <div className="min-h-screen bg-[var(--background)] p-6 max-w-5xl mx-auto">
      {/* Back link — always visible */}
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300 transition-colors mb-4"
      >
        <ArrowLeft size={12} />
        Home
      </Link>

      {/* Empty state header — shown before any pool is added */}
      {!hasPool && (
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-gray-100 mb-1">
            Multi-Pool Liquidity Aggregator
          </h1>
          <p className="text-sm text-gray-500">
            Combine liquidity across multiple pools sharing the same token pair.
            Large-bin-step pools are proportionally split at range edges.
          </p>
        </div>
      )}

      {/* Token header + price chart — shown once pools are loaded */}
      {hasPool && (
        <>
          <PoolHeader pool={pools[0]} />
          <PriceChart
            mint={pools[0].tokenX.mint}
            symbol={pools[0].tokenX.symbol}
            binStep={minBinStep}
            activeUsdPrice={pools[0].tokenX.usdPrice}
            onBinChange={handleBinChange}
          />
        </>
      )}

      {/* Add pool input */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-4 mb-4">
        <div className="text-[10px] text-gray-500 mb-2">
          {!hasPool
            ? "Add your first pool"
            : `Add another ${pools[0].tokenX.symbol}/${pools[0].tokenY.symbol} pool`}
        </div>
        <div className="flex gap-2">
          <input
            value={inputAddress}
            onChange={(e) => {
              setInputAddress(e.target.value);
              setAddError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && !loading && addPool()}
            placeholder="Pool address (e.g. 5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6)"
            className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-white/20 font-mono"
          />
          <button
            onClick={addPool}
            disabled={loading || !inputAddress.trim()}
            className="px-4 py-2 bg-blue-500/20 border border-blue-500/40 text-blue-400 text-sm rounded hover:bg-blue-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Add Pool
          </button>
        </div>
        {addError && <div className="mt-2 text-xs text-red-400">{addError}</div>}
      </div>

      {/* Pool cards */}
      {hasPool && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
          {pools.map((pool, idx) => (
            <PoolCard
              key={pool.poolAddress}
              pool={pool}
              color={POOL_COLORS[idx % POOL_COLORS.length]}
              onRemove={() => removePool(pool.poolAddress)}
            />
          ))}
        </div>
      )}

      {/* Combined chart or empty state */}
      {hasPool ? (
        <CombinedLiquidityChart pools={pools} colors={POOL_COLORS} />
      ) : (
        <div className="py-20 text-center text-sm text-gray-600">
          Add at least one pool above to get started
        </div>
      )}
    </div>
  );
}
