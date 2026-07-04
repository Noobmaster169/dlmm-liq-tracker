"use client";

import { useMemo, useState } from "react";
import { PoolData } from "@/app/lib/types";
import {
  formatUsd,
  formatPriceMovement,
  truncateAddress,
} from "@/app/lib/format";
import { X } from "lucide-react";

const NUM_BUCKETS = 200;

const MIN_OPTIONS = [
  { label: "-1%", value: -1 },
  { label: "-2.5%", value: -2.5 },
  { label: "-5%", value: -5 },
  { label: "-7.5%", value: -7.5 },
  { label: "-10%", value: -10 },
  { label: "-25%", value: -25 },
  { label: "-50%", value: -50 },
  { label: "-75%", value: -75 },
  { label: "-99%", value: -99 },
];

const MAX_OPTIONS = [
  { label: "+1%", value: 1 },
  { label: "+2.5%", value: 2.5 },
  { label: "+5%", value: 5 },
  { label: "+7.5%", value: 7.5 },
  { label: "+10%", value: 10 },
  { label: "+25%", value: 25 },
  { label: "+50%", value: 50 },
  { label: "+100%", value: 100 },
  { label: "+250%", value: 250 },
  { label: "+500%", value: 500 },
  { label: "+1000%", value: 1000 },
];

function RangeButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
        active
          ? "bg-blue-500/20 text-blue-400 border border-blue-500/40"
          : "bg-white/5 text-gray-400 border border-white/10 hover:border-white/20"
      }`}
    >
      {label}
    </button>
  );
}

function computeReferencePrice(pools: PoolData[]): number {
  const prices = pools
    .flatMap((p) =>
      p.bins.filter((b) => b.isActiveBin).map((b) => Number(b.pricePerToken))
    )
    .filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length === 0) return 0;
  prices.sort((a, b) => a - b);
  return prices[Math.floor(prices.length / 2)];
}

function computeFullRange(
  pools: PoolData[],
  referencePrice: number
): { fullLow: number; fullHigh: number } {
  if (referencePrice <= 0) return { fullLow: -99, fullHigh: 1000 };
  let min = 0;
  let max = 0;
  for (const pool of pools) {
    for (const bin of pool.bins) {
      if (
        bin.xAmountDecimal <= 0 &&
        bin.yAmountDecimal <= 0 &&
        !bin.isActiveBin
      )
        continue;
      const p = Number(bin.pricePerToken);
      if (!Number.isFinite(p) || p <= 0) continue;
      const pct = ((p - referencePrice) / referencePrice) * 100;
      if (pct < min) min = pct;
      if (pct > max) max = pct;
    }
  }
  return { fullLow: Math.floor(min), fullHigh: Math.ceil(max) };
}

interface BucketData {
  byPool: number[];
  total: number;
}

interface BucketResult {
  buckets: BucketData[];
  poolTvls: number[];
  totalTvl: number;
  poolBinCounts: number[];
  priceMin: number;
  priceMax: number;
  bucketWidth: number;
}

/**
 * Distributes each bin's TVL proportionally into price buckets.
 * Bins spanning multiple buckets (large bin step pools) are split by
 * intersect / bin-width fraction. Range-edge bins are partially counted.
 */
function computeBuckets(
  pools: PoolData[],
  referencePrice: number,
  rangeLow: number,
  rangeHigh: number,
  numBuckets: number
): BucketResult {
  const priceMin = referencePrice * (1 + rangeLow / 100);
  const priceMax = referencePrice * (1 + rangeHigh / 100);
  const rangeWidth = priceMax - priceMin;
  const bucketWidth = rangeWidth > 0 ? rangeWidth / numBuckets : 0;

  const empty: BucketResult = {
    buckets: Array.from({ length: numBuckets }, () => ({
      byPool: Array(pools.length).fill(0),
      total: 0,
    })),
    poolTvls: Array(pools.length).fill(0),
    totalTvl: 0,
    poolBinCounts: Array(pools.length).fill(0),
    priceMin,
    priceMax,
    bucketWidth,
  };

  if (rangeWidth <= 0 || !Number.isFinite(priceMin) || !Number.isFinite(priceMax))
    return empty;

  const buckets: BucketData[] = Array.from({ length: numBuckets }, () => ({
    byPool: Array(pools.length).fill(0),
    total: 0,
  }));
  const poolTvls = Array(pools.length).fill(0);
  const poolBinCounts = Array(pools.length).fill(0);

  pools.forEach((pool, poolIdx) => {
    const xUsd = pool.tokenX.usdPrice ?? 0;
    const yUsd = pool.tokenY.usdPrice ?? 0;
    const binStepFactor = 1 + pool.binStep / 10000;

    for (const bin of pool.bins) {
      const hasLiquidity =
        bin.xAmountDecimal > 0 || bin.yAmountDecimal > 0 || bin.isActiveBin;
      if (!hasLiquidity) continue;

      const binLow = Number(bin.pricePerToken);
      if (!Number.isFinite(binLow) || binLow <= 0) continue;

      const binHigh = binLow * binStepFactor;
      const binWidth = binHigh - binLow;

      if (binHigh <= priceMin || binLow >= priceMax) continue;

      const binTvl = bin.xAmountDecimal * xUsd + bin.yAmountDecimal * yUsd;
      if (binTvl <= 0) continue;

      poolBinCounts[poolIdx]++;

      const overlapLow = Math.max(binLow, priceMin);
      const overlapHigh = Math.min(binHigh, priceMax);
      const startBucket = Math.max(
        0,
        Math.floor((overlapLow - priceMin) / bucketWidth)
      );
      const endBucket = Math.min(
        numBuckets - 1,
        Math.ceil((overlapHigh - priceMin) / bucketWidth) - 1
      );

      for (let b = startBucket; b <= endBucket; b++) {
        const bucketLow = priceMin + b * bucketWidth;
        const bucketHigh = bucketLow + bucketWidth;
        const intersectLow = Math.max(binLow, bucketLow);
        const intersectHigh = Math.min(binHigh, bucketHigh);
        if (intersectHigh <= intersectLow) continue;

        const fraction = binWidth > 0 ? (intersectHigh - intersectLow) / binWidth : 0;
        const contribution = binTvl * fraction;

        buckets[b].byPool[poolIdx] += contribution;
        buckets[b].total += contribution;
        poolTvls[poolIdx] += contribution;
      }
    }
  });

  return {
    buckets,
    poolTvls,
    totalTvl: poolTvls.reduce((a, b) => a + b, 0),
    poolBinCounts,
    priceMin,
    priceMax,
    bucketWidth,
  };
}

/** Detail panel shown after tapping a bucket on mobile */
function BucketDetailPanel({
  bucketIdx,
  bucket,
  priceMin,
  bucketWidth,
  referencePrice,
  pools,
  colors,
  onClose,
}: {
  bucketIdx: number;
  bucket: BucketData;
  priceMin: number;
  bucketWidth: number;
  referencePrice: number;
  pools: PoolData[];
  colors: string[];
  onClose: () => void;
}) {
  const bucketPriceLow = priceMin + bucketIdx * bucketWidth;
  const bucketPriceHigh = bucketPriceLow + bucketWidth;
  const moveLow =
    referencePrice > 0
      ? ((bucketPriceLow - referencePrice) / referencePrice) * 100
      : 0;
  const moveHigh =
    referencePrice > 0
      ? ((bucketPriceHigh - referencePrice) / referencePrice) * 100
      : 0;

  return (
    <div className="bg-gray-900/95 border border-white/10 rounded-lg p-3 mb-2 text-xs font-mono">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-gray-400 text-[10px]">Price bucket</span>
          <span className="text-gray-200 font-semibold">
            {formatPriceMovement(moveLow)} → {formatPriceMovement(moveHigh)}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-gray-500 hover:text-gray-300 transition-colors cursor-pointer p-0.5"
        >
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        <div>
          <span className="text-gray-500">Price low </span>
          <span className="text-gray-200">{bucketPriceLow.toPrecision(6)}</span>
        </div>
        <div>
          <span className="text-gray-500">Price high </span>
          <span className="text-gray-200">{bucketPriceHigh.toPrecision(6)}</span>
        </div>
        <div className="col-span-2 border-t border-white/5 pt-1.5 mt-0.5">
          <span className="text-gray-500">Total TVL </span>
          <span className="text-gray-200 font-semibold">
            {formatUsd(bucket.total)}
          </span>
        </div>
      </div>

      {/* Per-pool breakdown */}
      {bucket.total > 0 && (
        <div className="mt-2 border-t border-white/5 pt-1.5 space-y-1">
          {pools.map((pool, idx) => {
            const val = bucket.byPool[idx];
            if (val <= 0) return null;
            const pct = (val / bucket.total) * 100;
            return (
              <div key={pool.poolAddress} className="flex items-center gap-1.5">
                <div
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: colors[idx % colors.length] }}
                />
                <span className="text-gray-500 flex-1 truncate">
                  {truncateAddress(pool.poolAddress)}
                </span>
                <span className="text-gray-200">{formatUsd(val)}</span>
                <span className="text-gray-600 w-10 text-right">
                  {pct.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CombinedLiquidityChart({
  pools,
  colors,
}: {
  pools: PoolData[];
  colors: string[];
}) {
  const referencePrice = useMemo(() => computeReferencePrice(pools), [pools]);
  const { fullLow, fullHigh } = useMemo(
    () => computeFullRange(pools, referencePrice),
    [pools, referencePrice]
  );

  const [rangeLow, setRangeLow] = useState(fullLow);
  const [rangeHigh, setRangeHigh] = useState(fullHigh);
  const [customLowStr, setCustomLowStr] = useState(String(fullLow));
  const [customHighStr, setCustomHighStr] = useState(String(fullHigh));
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<number | null>(null);

  const isFullRange = rangeLow <= fullLow && rangeHigh >= fullHigh;
  const isMinFull = rangeLow <= fullLow;
  const isMaxFull = rangeHigh >= fullHigh;
  const isCustomLow = !isMinFull && !MIN_OPTIONS.some((o) => o.value === rangeLow);
  const isCustomHigh = !isMaxFull && !MAX_OPTIONS.some((o) => o.value === rangeHigh);

  function applyCustomLow(str: string) {
    const val = parseFloat(str);
    if (Number.isFinite(val) && val < 0) {
      setRangeLow(val);
      setCustomLowStr(String(val));
    } else {
      setCustomLowStr(String(rangeLow));
    }
  }

  function applyCustomHigh(str: string) {
    const val = parseFloat(str);
    if (Number.isFinite(val) && val > 0) {
      setRangeHigh(val);
      setCustomHighStr(String(val));
    } else {
      setCustomHighStr(String(rangeHigh));
    }
  }

  const { buckets, poolTvls, totalTvl, poolBinCounts, priceMin, priceMax, bucketWidth } =
    useMemo(
      () => computeBuckets(pools, referencePrice, rangeLow, rangeHigh, NUM_BUCKETS),
      [pools, referencePrice, rangeLow, rangeHigh]
    );

  const maxBucketTotal = Math.max(...buckets.map((b) => b.total), 0.01);
  const totalBins = poolBinCounts.reduce((a, b) => a + b, 0);

  const activePricePct =
    priceMax > priceMin
      ? ((referencePrice - priceMin) / (priceMax - priceMin)) * 100
      : 50;

  const xLabels = [0, 0.25, 0.5, 0.75, 1.0].map(
    (t) => rangeLow + (rangeHigh - rangeLow) * t
  );

  // Compute bucket index from pointer position within the chart container
  function bucketFromEvent(e: React.MouseEvent<HTMLDivElement>): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    return Math.max(0, Math.min(NUM_BUCKETS - 1, Math.floor((x / rect.width) * NUM_BUCKETS)));
  }

  const hoverBucket = hoveredBucket !== null ? buckets[hoveredBucket] : null;

  return (
    <>
      {/* Range selector */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-3 sm:p-4 mb-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs text-gray-400">Price Range from Active Bin</div>
          <button
            onClick={() => {
              setRangeLow(fullLow);
              setRangeHigh(fullHigh);
              setCustomLowStr(String(fullLow));
              setCustomHighStr(String(fullHigh));
            }}
            className={`text-xs px-2 py-0.5 rounded transition-colors cursor-pointer ${
              isFullRange
                ? "text-blue-400 bg-blue-500/20 border border-blue-500/40"
                : "text-gray-500 hover:text-gray-300"
            }`}
          >
            Full Range
          </button>
        </div>

        <div className="mb-2.5">
          <div className="text-[10px] text-gray-500 mb-1.5">Min (price drop)</div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <RangeButton
              label="All"
              active={isMinFull}
              onClick={() => { setRangeLow(fullLow); setCustomLowStr(String(fullLow)); }}
            />
            {MIN_OPTIONS.map((o) => (
              <RangeButton
                key={o.value}
                label={o.label}
                active={!isMinFull && rangeLow === o.value}
                onClick={() => { setRangeLow(o.value); setCustomLowStr(String(o.value)); }}
              />
            ))}
            <div className="flex items-center gap-1">
              <input
                type="number"
                step="any"
                value={customLowStr}
                onChange={(e) => setCustomLowStr(e.target.value)}
                onBlur={(e) => applyCustomLow(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyCustomLow(customLowStr)}
                placeholder="-2.5"
                className={`w-16 px-2 py-1 rounded text-xs font-mono bg-white/5 border focus:outline-none transition-colors ${
                  isCustomLow
                    ? "border-blue-500/40 text-blue-400"
                    : "border-white/10 text-gray-400 focus:border-white/20"
                }`}
              />
              <span className="text-[10px] text-gray-500">%</span>
            </div>
          </div>
        </div>

        <div>
          <div className="text-[10px] text-gray-500 mb-1.5">Max (price increase)</div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <RangeButton
              label="All"
              active={isMaxFull}
              onClick={() => { setRangeHigh(fullHigh); setCustomHighStr(String(fullHigh)); }}
            />
            {MAX_OPTIONS.map((o) => (
              <RangeButton
                key={o.value}
                label={o.label}
                active={!isMaxFull && rangeHigh === o.value}
                onClick={() => { setRangeHigh(o.value); setCustomHighStr(String(o.value)); }}
              />
            ))}
            <div className="flex items-center gap-1">
              <input
                type="number"
                step="any"
                value={customHighStr}
                onChange={(e) => setCustomHighStr(e.target.value)}
                onBlur={(e) => applyCustomHigh(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyCustomHigh(customHighStr)}
                placeholder="7.5"
                className={`w-16 px-2 py-1 rounded text-xs font-mono bg-white/5 border focus:outline-none transition-colors ${
                  isCustomHigh
                    ? "border-blue-500/40 text-blue-400"
                    : "border-white/10 text-gray-400 focus:border-white/20"
                }`}
              />
              <span className="text-[10px] text-gray-500">%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Stats row */}
      <div className="flex items-center gap-4 mb-4 text-xs flex-wrap">
        <span className="text-gray-500">
          {pools.length} pool{pools.length !== 1 ? "s" : ""}
        </span>
        <span className="text-gray-500">{totalBins} bins in range</span>
        {totalTvl > 0 && (
          <span className="text-gray-400">
            Range TVL:{" "}
            <span className="text-gray-200 font-semibold">{formatUsd(totalTvl)}</span>
          </span>
        )}
        {referencePrice > 0 && (
          <span className="text-gray-600">
            ref price: {referencePrice.toPrecision(6)}
          </span>
        )}
      </div>

      {/* Per-pool breakdown table */}
      {pools.length > 1 && (
        <div className="bg-white/5 border border-white/10 rounded-lg p-3 mb-4">
          <div className="text-[10px] text-gray-500 mb-2 font-medium">
            Pool Breakdown
          </div>
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 text-[10px] text-gray-600 mb-1.5 font-medium">
            <div>Pool</div>
            <div className="text-right">Bin Step</div>
            <div className="text-right">Bins</div>
            <div className="text-right">TVL in Range</div>
          </div>
          {pools.map((pool, idx) => (
            <div
              key={pool.poolAddress}
              className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 text-[10px] font-mono items-center py-0.5"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <div
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ backgroundColor: colors[idx % colors.length] }}
                />
                <span className="text-gray-400 truncate">
                  {truncateAddress(pool.poolAddress)}
                </span>
              </div>
              <div className="text-right text-gray-500">{pool.binStep}bp</div>
              <div className="text-right text-gray-500">{poolBinCounts[idx]}</div>
              <div className="text-right text-gray-200">
                {poolTvls[idx] > 0 ? formatUsd(poolTvls[idx]) : "—"}
              </div>
            </div>
          ))}
          {totalTvl > 0 && (
            <div className="mt-2.5 flex h-1.5 rounded-full overflow-hidden gap-px">
              {pools.map((pool, idx) => {
                const pct = (poolTvls[idx] / totalTvl) * 100;
                if (pct < 0.5) return null;
                return (
                  <div
                    key={pool.poolAddress}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: colors[idx % colors.length],
                    }}
                    className="opacity-70"
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Chart */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-2 sm:p-3">
        {/* Selected bucket detail panel (tap on mobile) */}
        {selectedBucket !== null && buckets[selectedBucket] && (
          <BucketDetailPanel
            bucketIdx={selectedBucket}
            bucket={buckets[selectedBucket]}
            priceMin={priceMin}
            bucketWidth={bucketWidth}
            referencePrice={referencePrice}
            pools={pools}
            colors={colors}
            onClose={() => setSelectedBucket(null)}
          />
        )}

        {/* Column headers */}
        <div className="flex items-center justify-between mb-1 text-[10px] text-gray-500 px-1">
          <span>Combined Liquidity Distribution</span>
          <span className="hidden sm:inline text-gray-700">
            hover for details · tap to pin
          </span>
          <span className="sm:hidden text-gray-700">tap for details</span>
        </div>

        {totalTvl === 0 ? (
          <div className="py-10 text-center text-sm text-gray-600">
            No liquidity found in this range
          </div>
        ) : (
          <div className="relative">
            {/* Bar chart — single container handles all mouse events */}
            <div
              className="relative h-44 cursor-crosshair"
              onMouseMove={(e) => setHoveredBucket(bucketFromEvent(e))}
              onMouseLeave={() => setHoveredBucket(null)}
              onClick={(e) => {
                const idx = bucketFromEvent(e);
                setSelectedBucket(idx === selectedBucket ? null : idx);
              }}
            >
              {/* Active price vertical line */}
              {activePricePct >= 0 && activePricePct <= 100 && (
                <div
                  className="absolute inset-y-0 w-px bg-yellow-400/50 z-10 pointer-events-none"
                  style={{ left: `${activePricePct}%` }}
                >
                  <div className="absolute -top-4 -translate-x-1/2 text-[9px] text-yellow-400/70 whitespace-nowrap select-none">
                    active
                  </div>
                </div>
              )}

              {/* Hover tooltip — top-right overlay, desktop only */}
              {hoverBucket !== null && hoveredBucket !== null && hoverBucket.total > 0 && (
                <div className="pointer-events-none absolute top-1 right-1 z-20 bg-gray-900 border border-gray-700 rounded px-2.5 py-2 text-[10px] font-mono shadow-lg max-sm:!hidden">
                  {(() => {
                    const bLow = priceMin + hoveredBucket * bucketWidth;
                    const bHigh = bLow + bucketWidth;
                    const mLow = referencePrice > 0 ? ((bLow - referencePrice) / referencePrice) * 100 : 0;
                    const mHigh = referencePrice > 0 ? ((bHigh - referencePrice) / referencePrice) * 100 : 0;
                    return (
                      <>
                        <div className="text-gray-400 mb-1">
                          {formatPriceMovement(mLow)} → {formatPriceMovement(mHigh)}
                        </div>
                        <div className="text-gray-200 font-semibold mb-1">
                          {formatUsd(hoverBucket.total)}
                        </div>
                        <div className="border-t border-gray-700 pt-1 space-y-0.5">
                          {pools.map((pool, idx) => {
                            const val = hoverBucket.byPool[idx];
                            if (val <= 0) return null;
                            return (
                              <div key={pool.poolAddress} className="flex items-center gap-1.5">
                                <div
                                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                                  style={{ backgroundColor: colors[idx % colors.length] }}
                                />
                                <span className="text-gray-500">
                                  {truncateAddress(pool.poolAddress)}
                                </span>
                                <span className="text-gray-300 ml-auto pl-2">
                                  {formatUsd(val)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* Bars — absolutely positioned columns, full chart height */}
              <div className="absolute inset-0 flex" style={{ gap: "1px" }}>
                {buckets.map((bucket, i) => {
                  const heightPct = (bucket.total / maxBucketTotal) * 100;
                  const isHovered = hoveredBucket === i;
                  const isSelected = selectedBucket === i;
                  return (
                    <div
                      key={i}
                      className={`relative flex-1 transition-colors ${
                        isHovered || isSelected ? "bg-white/[0.04]" : ""
                      }`}
                    >
                      {/* Selected indicator */}
                      {isSelected && (
                        <div className="absolute inset-0 ring-1 ring-inset ring-blue-400/30 pointer-events-none" />
                      )}
                      {/* Bar content — bottom-aligned */}
                      {heightPct > 0.05 && (
                        <div
                          className="absolute bottom-0 left-0 right-0 flex flex-col-reverse overflow-hidden"
                          style={{ height: `${heightPct}%` }}
                        >
                          {bucket.byPool.map((val, poolIdx) => {
                            if (val <= 0 || bucket.total === 0) return null;
                            const pct = (val / bucket.total) * 100;
                            return (
                              <div
                                key={poolIdx}
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: colors[poolIdx % colors.length],
                                  opacity: isHovered || isSelected ? 1 : 0.75,
                                  minHeight: 1,
                                }}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* X-axis labels */}
            <div className="flex justify-between mt-1.5 text-[9px] text-gray-600 font-mono select-none px-0.5">
              {xLabels.map((v, i) => (
                <span key={i}>{formatPriceMovement(v)}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 mt-3 text-[10px]">
        {pools.map((pool, idx) => (
          <div key={pool.poolAddress} className="flex items-center gap-1.5">
            <div
              className="w-3 h-3 rounded-sm opacity-75"
              style={{ backgroundColor: colors[idx % colors.length] }}
            />
            <span className="text-gray-500 font-mono">
              {truncateAddress(pool.poolAddress)}
            </span>
            <span className="text-gray-600">({pool.binStep}bp)</span>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <div className="w-px h-3 bg-yellow-400/50" />
          <span className="text-gray-500">Active price</span>
        </div>
      </div>
    </>
  );
}
