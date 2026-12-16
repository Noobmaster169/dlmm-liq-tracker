"use client";

import { useState } from "react";

const SIZE = { sm: "size-5 text-[9px]", md: "size-8 text-[11px]" } as const;

/** Token image with a symbol-initials fallback for a missing or broken logo. */
export function TokenIcon({
  symbol,
  src,
  size = "md",
  className = "",
}: {
  symbol: string;
  src: string | null;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const base = `${SIZE[size]} shrink-0 rounded-full ${className}`;
  if (src && failed !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- icons come from arbitrary hosts; next/image would need every one allow-listed
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(src)}
        className={`${base} bg-neutral-800 object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${base} inline-flex items-center justify-center bg-neutral-800 font-semibold uppercase text-neutral-400`}
    >
      {symbol.replace(/[^a-z0-9]/gi, "").slice(0, 2) || "?"}
    </span>
  );
}

/** Two overlapping token icons, X in front. */
export function PairIcon({
  x,
  y,
}: {
  x: { symbol: string; icon: string | null };
  y: { symbol: string; icon: string | null };
}) {
  return (
    <span className="relative inline-flex shrink-0 items-center">
      <TokenIcon symbol={x.symbol} src={x.icon} className="relative z-10 ring-2 ring-neutral-950" />
      <TokenIcon symbol={y.symbol} src={y.icon} className="-ml-2.5 ring-2 ring-neutral-950" />
    </span>
  );
}
