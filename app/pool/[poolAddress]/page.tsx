"use client";

import { useEffect, useState, useCallback, useRef, use } from "react";
import { PoolData } from "@/app/lib/types";
import { PoolHeader } from "./components/PoolHeader";
import { LiquidityChart } from "./components/LiquidityChart";
import { PriceChart } from "./components/PriceChart";
import { LiveBins } from "./components/LiveBins";

const TABS = [
  { id: "live", label: "Live Bin" },
  { id: "distribution", label: "Liq Distribution" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const POOL_REFETCH_COOLDOWN = 30_000; // 30 seconds

export default function PoolPage({
  params,
}: {
  params: Promise<{ poolAddress: string }>;
}) {
  const { poolAddress } = use(params);
  const [pool, setPool] = useState<PoolData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const lastPoolFetchRef = useRef(0);
  const [tab, setTab] = useState<TabId>("live");

  const fetchPool = useCallback(async () => {
    try {
      const res = await fetch(`/api/pool/${poolAddress}`);
      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.error || "Failed to fetch pool");
      }
      const data = await res.json();
      setPool(data);
      lastPoolFetchRef.current = Date.now();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [poolAddress]);

  useEffect(() => {
    fetchPool();
  }, [fetchPool]);

  // Re-fetch pool data only if ≥2 min have passed since last fetch
  const handleBinChange = useCallback(() => {
    const now = Date.now();
    if (now - lastPoolFetchRef.current >= POOL_REFETCH_COOLDOWN) {
      fetchPool();
    }
  }, [fetchPool]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-gray-400">Loading pool data...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-red-400">Error: {error}</span>
      </div>
    );
  }

  if (!pool) return null;

  return (
    <div className="min-h-screen bg-[var(--background)] p-6 max-w-5xl mx-auto">
      <PoolHeader pool={pool} />
      <PriceChart
        mint={pool.tokenX.mint}
        symbol={pool.tokenX.symbol}
        binStep={pool.binStep}
        activeUsdPrice={pool.tokenX.usdPrice}
        onBinChange={handleBinChange}
      />

      <div role="tablist" aria-label="Pool views" className="mt-6 mb-4 flex gap-1 border-b border-white/10"
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          const i = TABS.findIndex((t) => t.id === tab);
          const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
          setTab(next.id);
          document.getElementById(`tab-${next.id}`)?.focus();
        }}
      >
        {TABS.map((t) => {
          const selected = t.id === tab;
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={`relative -mb-px inline-flex h-11 items-center gap-2 px-4 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 ${
                selected ? "text-gray-100 border-b-2 border-blue-400" : "text-gray-400 hover:text-gray-200 border-b-2 border-transparent"
              }`}
            >
              {t.id === "live" && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />}
              {t.label}
            </button>
          );
        })}
      </div>

      {/* both stay mounted so the live stream keeps recording while you look at the distribution */}
      <div id="panel-live" role="tabpanel" aria-labelledby="tab-live" hidden={tab !== "live"}>
        <LiveBins pool={pool} />
      </div>
      <div id="panel-distribution" role="tabpanel" aria-labelledby="tab-distribution" hidden={tab !== "distribution"}>
        <LiquidityChart pool={pool} />
      </div>
    </div>
  );
}
