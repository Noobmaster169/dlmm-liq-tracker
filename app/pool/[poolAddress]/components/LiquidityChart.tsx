"use client";

import { useMemo, useState } from "react";
import { BinData, PoolData } from "@/app/lib/types";
import {
  formatFullAmount,
  formatPriceMovement,
  formatUsd,
} from "@/app/lib/format";
import { X } from "lucide-react";

type ChartRow =
  | { type: "bin"; bin: BinData }
  | { type: "gap"; fromBinId: number; toBinId: number; count: number };

function useChartData(
  pool: PoolData,
  priceLow: number,
  priceHigh: number
) {
  return useMemo(() => {
    const allBins = pool.bins ?? [];
    const activeBin = allBins.find((b) => b.isActiveBin);
    const activePrice = activeBin ? Number(activeBin.pricePerToken) : 0;

    const xUsdPrice = pool.tokenX.usdPrice ?? 0;
    const yUsdPrice = pool.tokenY.usdPrice ?? 0;

    const empty = {
      rows: [] as ChartRow[],
      maxUsdTotal: 1,
      rangeTvl: 0,
      activePrice,
      visibleBins: 0,
      gapBins: 0,
    };

    if (allBins.length === 0) return empty;
    if (!Number.isFinite(priceLow) || !Number.isFinite(priceHigh)) return empty;
    if (priceLow > priceHigh) return empty;

    const liquidBins = allBins
      .filter((b) => {
        const hasLiquidity =
          b.xAmountDecimal > 0 || b.yAmountDecimal > 0 || b.isActiveBin;
        if (!hasLiquidity) return false;

        const binPrice = Number(b.pricePerToken);
        if (!Number.isFinite(binPrice) || binPrice <= 0) return false;

        return binPrice >= priceLow && binPrice <= priceHigh;
      })
      .sort((a, b) => a.binId - b.binId);

    if (liquidBins.length === 0) return empty;

    // Scale bars by USD value so different-priced tokens are comparable
    const binUsdValues = liquidBins.map(
      (b) => b.xAmountDecimal * xUsdPrice + b.yAmountDecimal * yUsdPrice
    );
    const maxUsdTotal = Math.max(...binUsdValues, 0.01);
    const rangeTvl = binUsdValues.reduce((sum, v) => sum + v, 0);

    const rows: ChartRow[] = [];
    let gapBins = 0;
    for (let i = 0; i < liquidBins.length; i++) {
      if (i > 0) {
        const gap = liquidBins[i].binId - liquidBins[i - 1].binId - 1;
        if (gap > 0) {
          gapBins += gap;
          rows.push({
            type: "gap",
            fromBinId: liquidBins[i - 1].binId + 1,
            toBinId: liquidBins[i].binId - 1,
            count: gap,
          });
        }
      }
      rows.push({ type: "bin", bin: liquidBins[i] });
    }

    return {
      rows,
      maxUsdTotal,
      rangeTvl,
      activePrice,
      visibleBins: liquidBins.length,
      gapBins,
    };
  }, [pool, priceLow, priceHigh]);
}

/** Compute the full % range (and absolute price range) of all liquid bins */
function useFullRange(pool: PoolData) {
  return useMemo(() => {
    const bins = pool.bins ?? [];
    const activeBin = bins.find((b) => b.isActiveBin);
    const activePrice = activeBin ? Number(activeBin.pricePerToken) : 0;

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (const b of bins) {
      if (b.xAmountDecimal <= 0 && b.yAmountDecimal <= 0 && !b.isActiveBin)
        continue;
      const binPrice = Number(b.pricePerToken);
      if (!Number.isFinite(binPrice) || binPrice <= 0) continue;
      if (binPrice < minPrice) minPrice = binPrice;
      if (binPrice > maxPrice) maxPrice = binPrice;
    }

    const fullMinPrice = Number.isFinite(minPrice) ? minPrice : 0;
    const fullMaxPrice = Number.isFinite(maxPrice) ? maxPrice : 0;

    if (activePrice <= 0 || bins.length === 0)
      return { fullLow: -99, fullHigh: 1000, fullMinPrice, fullMaxPrice };

    let min = 0;
    let max = 0;
    if (fullMinPrice > 0) min = ((fullMinPrice - activePrice) / activePrice) * 100;
    if (fullMaxPrice > 0) max = ((fullMaxPrice - activePrice) / activePrice) * 100;
    if (min > 0) min = 0;
    if (max < 0) max = 0;

    return {
      fullLow: Math.floor(min),
      fullHigh: Math.ceil(max),
      fullMinPrice,
      fullMaxPrice,
    };
  }, [pool]);
}

function BinRow({
  bin,
  maxUsdTotal,
  activePrice,
  tokenXSymbol,
  tokenYSymbol,
  xUsdPrice,
  yUsdPrice,
  isSelected,
  onSelect,
}: {
  bin: BinData;
  maxUsdTotal: number;
  activePrice: number;
  tokenXSymbol: string;
  tokenYSymbol: string;
  xUsdPrice: number;
  yUsdPrice: number;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const xUsd = bin.xAmountDecimal * xUsdPrice;
  const yUsd = bin.yAmountDecimal * yUsdPrice;
  const totalUsd = xUsd + yUsd;

  const totalPct = (totalUsd / maxUsdTotal) * 100;
  const xPct = totalUsd > 0 ? (xUsd / totalUsd) * 100 : 0;

  const binPrice = Number(bin.pricePerToken);
  const movePct =
    activePrice > 0 ? ((binPrice - activePrice) / activePrice) * 100 : 0;

  return (
    <div
      onClick={onSelect}
      className={`group grid grid-cols-[40px_1fr_48px] sm:grid-cols-[56px_1fr_72px_64px] items-center h-[18px] gap-x-1.5 sm:gap-x-2 cursor-pointer transition-colors ${
        isSelected
          ? "bg-blue-400/15"
          : bin.isActiveBin
            ? "bg-yellow-400/10"
            : "hover:bg-white/[0.03]"
      }`}
    >
      <div
        className={`text-[10px] font-mono tabular-nums truncate ${
          bin.isActiveBin ? "text-yellow-400 font-bold" : "text-gray-600"
        }`}
      >
        {bin.binId}
      </div>

      <div className="relative h-3.5">
        <div
          className="absolute inset-y-0 left-0 flex rounded-sm overflow-hidden"
          style={{ width: `${totalPct}%`, minWidth: totalPct > 0 ? 2 : 0 }}
        >
          <div
            className={bin.isActiveBin ? "bg-blue-400" : "bg-blue-500/80"}
            style={{ width: `${xPct}%` }}
          />
          <div
            className={
              bin.isActiveBin ? "bg-emerald-400" : "bg-emerald-500/80"
            }
            style={{ width: `${100 - xPct}%` }}
          />
        </div>

        {/* Desktop hover tooltip (hidden on touch devices) */}
        <div className="pointer-events-none absolute left-0 -top-10 z-10 hidden group-hover:block bg-gray-900 border border-gray-700 rounded px-2.5 py-1.5 text-[10px] text-gray-200 font-mono whitespace-nowrap shadow-lg max-sm:!hidden">
          <div>
            {tokenXSymbol}: {formatFullAmount(bin.xAmountDecimal)}
            {xUsdPrice > 0 && (
              <span className="text-gray-400"> ({formatUsd(xUsd)})</span>
            )}
          </div>
          <div>
            {tokenYSymbol}: {formatFullAmount(bin.yAmountDecimal)}
            {yUsdPrice > 0 && (
              <span className="text-gray-400"> ({formatUsd(yUsd)})</span>
            )}
          </div>
          {totalUsd > 0 && (
            <div className="text-gray-400 border-t border-gray-700 mt-0.5 pt-0.5">
              Bin TVL: {formatUsd(totalUsd)}
            </div>
          )}
        </div>
      </div>

      {/* Price — hidden on mobile */}
      <div
        className={`hidden sm:block text-right text-[10px] font-mono tabular-nums truncate ${
          bin.isActiveBin ? "text-yellow-400 font-semibold" : "text-gray-500"
        }`}
      >
        {binPrice.toFixed(6)}
      </div>

      <div
        className={`text-right text-[10px] font-mono tabular-nums ${
          bin.isActiveBin
            ? "text-yellow-400"
            : movePct > 0
              ? "text-emerald-400"
              : movePct < 0
                ? "text-red-400"
                : "text-gray-600"
        }`}
      >
        {bin.isActiveBin ? "active" : formatPriceMovement(movePct)}
      </div>
    </div>
  );
}

/** Detail panel shown when a bin is tapped/selected */
function BinDetailPanel({
  bin,
  activePrice,
  tokenXSymbol,
  tokenYSymbol,
  xUsdPrice,
  yUsdPrice,
  onClose,
}: {
  bin: BinData;
  activePrice: number;
  tokenXSymbol: string;
  tokenYSymbol: string;
  xUsdPrice: number;
  yUsdPrice: number;
  onClose: () => void;
}) {
  const xUsd = bin.xAmountDecimal * xUsdPrice;
  const yUsd = bin.yAmountDecimal * yUsdPrice;
  const totalUsd = xUsd + yUsd;
  const binPrice = Number(bin.pricePerToken);
  const movePct =
    activePrice > 0 ? ((binPrice - activePrice) / activePrice) * 100 : 0;

  return (
    <div className="bg-gray-900/95 border border-white/10 rounded-lg p-3 mb-2 text-xs font-mono">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-gray-400 text-[10px]">Bin</span>
          <span
            className={`font-semibold ${bin.isActiveBin ? "text-yellow-400" : "text-gray-200"}`}
          >
            #{bin.binId}
          </span>
          {bin.isActiveBin && (
            <span className="text-[10px] text-yellow-400/70 bg-yellow-400/10 px-1.5 py-0.5 rounded">
              Active
            </span>
          )}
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
          <span className="text-gray-500">{tokenXSymbol} </span>
          <span className="text-gray-200">
            {formatFullAmount(bin.xAmountDecimal)}
          </span>
          {xUsdPrice > 0 && (
            <span className="text-gray-500"> ({formatUsd(xUsd)})</span>
          )}
        </div>
        <div>
          <span className="text-gray-500">{tokenYSymbol} </span>
          <span className="text-gray-200">
            {formatFullAmount(bin.yAmountDecimal)}
          </span>
          {yUsdPrice > 0 && (
            <span className="text-gray-500"> ({formatUsd(yUsd)})</span>
          )}
        </div>
        <div>
          <span className="text-gray-500">Price </span>
          <span className="text-gray-200">{binPrice.toFixed(6)}</span>
        </div>
        <div>
          <span className="text-gray-500">Move </span>
          <span
            className={
              bin.isActiveBin
                ? "text-yellow-400"
                : movePct > 0
                  ? "text-emerald-400"
                  : movePct < 0
                    ? "text-red-400"
                    : "text-gray-400"
            }
          >
            {bin.isActiveBin ? "active" : formatPriceMovement(movePct)}
          </span>
        </div>
        {totalUsd > 0 && (
          <div className="col-span-2 border-t border-white/5 pt-1.5 mt-0.5">
            <span className="text-gray-500">Bin TVL </span>
            <span className="text-gray-200 font-semibold">
              {formatUsd(totalUsd)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function GapRow({
  fromBinId,
  toBinId,
  count,
}: {
  fromBinId: number;
  toBinId: number;
  count: number;
}) {
  return (
    <div className="flex items-center h-6 my-0.5 bg-red-500/5 border border-red-500/20 border-dashed rounded">
      <div className="w-full text-center text-[10px] text-red-400 font-mono">
        {count} empty bin{count > 1 ? "s" : ""} ({fromBinId} &rarr; {toBinId})
      </div>
    </div>
  );
}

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

export function LiquidityChart({ pool }: { pool: PoolData }) {
  const { fullLow, fullHigh, fullMinPrice, fullMaxPrice } = useFullRange(pool);

  const [mode, setMode] = useState<"percent" | "price">("percent");

  const [rangeLow, setRangeLow] = useState(fullLow);
  const [rangeHigh, setRangeHigh] = useState(fullHigh);
  const [selectedBinId, setSelectedBinId] = useState<number | null>(null);
  const [customLowStr, setCustomLowStr] = useState(String(fullLow));
  const [customHighStr, setCustomHighStr] = useState(String(fullHigh));

  const [priceLowStr, setPriceLowStr] = useState(String(fullMinPrice));
  const [priceHighStr, setPriceHighStr] = useState(String(fullMaxPrice));

  const isPercentFullRange = rangeLow <= fullLow && rangeHigh >= fullHigh;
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

  function resetFullRange() {
    setRangeLow(fullLow);
    setRangeHigh(fullHigh);
    setCustomLowStr(String(fullLow));
    setCustomHighStr(String(fullHigh));
    setPriceLowStr(String(fullMinPrice));
    setPriceHighStr(String(fullMaxPrice));
  }

  const xUsdPrice = pool.tokenX.usdPrice ?? 0;
  const yUsdPrice = pool.tokenY.usdPrice ?? 0;

  const activeBinForPrice = (pool.bins ?? []).find((b) => b.isActiveBin);
  const activePriceTop = activeBinForPrice
    ? Number(activeBinForPrice.pricePerToken)
    : 0;

  const parsedPriceLow = parseFloat(priceLowStr);
  const parsedPriceHigh = parseFloat(priceHighStr);

  const effectivePriceLow =
    mode === "price"
      ? Number.isFinite(parsedPriceLow)
        ? parsedPriceLow
        : fullMinPrice
      : activePriceTop > 0
        ? activePriceTop * (1 + rangeLow / 100)
        : -Infinity;

  const effectivePriceHigh =
    mode === "price"
      ? Number.isFinite(parsedPriceHigh)
        ? parsedPriceHigh
        : fullMaxPrice
      : activePriceTop > 0
        ? activePriceTop * (1 + rangeHigh / 100)
        : Infinity;

  const isFullRange =
    mode === "price"
      ? effectivePriceLow <= fullMinPrice && effectivePriceHigh >= fullMaxPrice
      : isPercentFullRange;

  const { rows, maxUsdTotal, rangeTvl, activePrice, visibleBins, gapBins } =
    useChartData(pool, effectivePriceLow, effectivePriceHigh);

  // Find the selected bin data
  const selectedBin = selectedBinId != null
    ? (pool.bins ?? []).find((b) => b.binId === selectedBinId) ?? null
    : null;

  return (
    <>
      {/* Range filter */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-3 sm:p-4 mb-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs text-gray-400">
            {mode === "percent" ? "Price Range from Active Bin" : "Price Range"}
          </div>
          <button
            onClick={resetFullRange}
            className={`text-xs px-2 py-0.5 rounded transition-colors cursor-pointer ${
              isFullRange
                ? "text-blue-400 bg-blue-500/20 border border-blue-500/40"
                : "text-gray-500 hover:text-gray-300"
            }`}
          >
            Full Range
          </button>
        </div>

        {/* Mode toggle */}
        <div className="flex gap-1.5 mb-3">
          <RangeButton
            label="% Range"
            active={mode === "percent"}
            onClick={() => setMode("percent")}
          />
          <RangeButton
            label="Price Range"
            active={mode === "price"}
            onClick={() => setMode("price")}
          />
        </div>

        {mode === "price" ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] text-gray-500 mb-1.5">
                Min Price{" "}
                <span className="text-gray-600">
                  (in {pool.tokenY.symbol})
                </span>
              </div>
              <input
                type="number"
                step="any"
                value={priceLowStr}
                onChange={(e) => setPriceLowStr(e.target.value)}
                className="w-full px-2 py-1 rounded text-xs font-mono bg-white/5 border border-white/10 text-gray-200 focus:outline-none focus:border-white/20 transition-colors"
              />
            </div>
            <div>
              <div className="text-[10px] text-gray-500 mb-1.5">
                Max Price{" "}
                <span className="text-gray-600">
                  (in {pool.tokenY.symbol})
                </span>
              </div>
              <input
                type="number"
                step="any"
                value={priceHighStr}
                onChange={(e) => setPriceHighStr(e.target.value)}
                className="w-full px-2 py-1 rounded text-xs font-mono bg-white/5 border border-white/10 text-gray-200 focus:outline-none focus:border-white/20 transition-colors"
              />
            </div>
          </div>
        ) : (
          <>
        {/* Min range */}
        <div className="mb-2.5">
          <div className="text-[10px] text-gray-500 mb-1.5">
            Min (price drop)
          </div>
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

        {/* Max range */}
        <div>
          <div className="text-[10px] text-gray-500 mb-1.5">
            Max (price increase)
          </div>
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
          </>
        )}
      </div>

      {/* Range Analysis */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-3 sm:p-4 mb-4">
        <div className="text-xs text-gray-400 mb-3">Range Analysis</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <div className="text-[10px] text-gray-500">Bins in Range</div>
            <div className="font-mono font-medium mt-0.5">{visibleBins}</div>
          </div>
          <div>
            <div className="text-[10px] text-gray-500">Lower Bound</div>
            <div className="font-mono font-medium mt-0.5 truncate">
              {Number.isFinite(effectivePriceLow)
                ? effectivePriceLow.toFixed(6)
                : "—"}{" "}
              <span className="text-gray-500 text-xs">
                {pool.tokenY.symbol}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[10px] text-gray-500">Upper Bound</div>
            <div className="font-mono font-medium mt-0.5 truncate">
              {Number.isFinite(effectivePriceHigh)
                ? effectivePriceHigh.toFixed(6)
                : "—"}{" "}
              <span className="text-gray-500 text-xs">
                {pool.tokenY.symbol}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[10px] text-gray-500">Total Liquidity</div>
            <div className="font-mono font-medium mt-0.5">
              {formatUsd(rangeTvl)}
            </div>
          </div>
        </div>
        {gapBins > 0 && (
          <div className="mt-2 text-[10px] text-red-400">
            {gapBins} empty gaps within range
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 sm:gap-4 mb-3 text-xs">
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-sm bg-blue-500" />
          <span>{pool.tokenX.symbol}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-sm bg-emerald-500" />
          <span>{pool.tokenY.symbol}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-2.5 rounded-sm border-2 border-yellow-400" />
          <span>Active</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-sm bg-red-500/30 border border-red-500/50 border-dashed" />
          <span className="text-red-400">Gap</span>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-white/5 border border-white/10 rounded-lg p-2 sm:p-3">
        {/* Selected bin detail panel */}
        {selectedBin && (
          <BinDetailPanel
            bin={selectedBin}
            activePrice={activePrice}
            tokenXSymbol={pool.tokenX.symbol}
            tokenYSymbol={pool.tokenY.symbol}
            xUsdPrice={xUsdPrice}
            yUsdPrice={yUsdPrice}
            onClose={() => setSelectedBinId(null)}
          />
        )}

        {/* Column headers */}
        <div className="grid grid-cols-[40px_1fr_48px] sm:grid-cols-[56px_1fr_72px_64px] items-center text-[10px] text-gray-500 mb-1 gap-x-1.5 sm:gap-x-2">
          <div>Bin</div>
          <div>Liquidity (USD value)</div>
          <div className="hidden sm:block text-right">Price</div>
          <div className="text-right">Move %</div>
        </div>

        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-gray-600">
            No bins with liquidity in this range
          </div>
        ) : (
          rows.map((row) =>
            row.type === "gap" ? (
              <GapRow key={`g-${row.fromBinId}`} {...row} />
            ) : (
              <BinRow
                key={row.bin.binId}
                bin={row.bin}
                maxUsdTotal={maxUsdTotal}
                activePrice={activePrice}
                tokenXSymbol={pool.tokenX.symbol}
                tokenYSymbol={pool.tokenY.symbol}
                xUsdPrice={xUsdPrice}
                yUsdPrice={yUsdPrice}
                isSelected={selectedBinId === row.bin.binId}
                onSelect={() =>
                  setSelectedBinId(
                    selectedBinId === row.bin.binId ? null : row.bin.binId
                  )
                }
              />
            )
          )
        )}
      </div>

      <div className="mt-3 text-[10px] text-gray-600">
        {pool.bins.length} total bins fetched
        <span className="hidden sm:inline"> &middot; hover for details</span>
        <span className="sm:hidden"> &middot; tap a bin for details</span>
      </div>
    </>
  );
}
