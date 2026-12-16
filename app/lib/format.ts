export function truncateAddress(addr: string) {
  return addr.slice(0, 4) + "..." + addr.slice(-4);
}

export function formatAmount(n: number): string {
  if (n === 0) return "";
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + "B";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(2) + "K";
  if (n >= 1) return n.toFixed(2);
  return n.toPrecision(3);
}

export function formatFullAmount(n: number): string {
  if (n === 0) return "0";
  return n.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

export function formatPriceMovement(pct: number): string {
  const sign = pct >= 0 ? "+" : "";
  return sign + pct.toFixed(2) + "%";
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";

/**
 * A USD token price at a glance: $55.26, $0.1812, and tiny prices with the zero run as a subscript
 * ($0.0₄123 = $0.0000123), so memecoins stay readable in a narrow column.
 */
export function formatPrice(n: number | null): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1000) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 1) return "$" + n.toFixed(2);
  if (n >= 0.01) return "$" + n.toPrecision(4);
  let zeros = -Math.floor(Math.log10(n)) - 1; // zeros between "0." and the first digit
  let sig = Math.round(n * 10 ** (zeros + 3));
  if (sig >= 1000) {
    // Rounding carried into the next digit (0.0099999 -> 0.0100).
    zeros -= 1;
    sig = Math.round(sig / 10);
  }
  if (zeros < 1) return "$" + n.toPrecision(4);
  const digits = String(sig).replace(/0+$/, "");
  if (zeros < 4) return "$0." + "0".repeat(zeros) + digits;
  return "$0.0" + String(zeros).split("").map((d) => SUB[Number(d)]).join("") + digits;
}

export function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return "$" + (n / 1_000_000_000).toFixed(2) + "B";
  if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return "$" + (n / 1_000).toFixed(2) + "K";
  if (n >= 1) return "$" + n.toFixed(2);
  return "$" + n.toPrecision(3);
}
