/** Events the live stream route sends to the browser, one JSON object per SSE message. */
export type LiveEvent =
  | { type: "hello"; activeId: number; slot: number }
  | { type: "bin"; activeId: number; slot: number }
  | { type: "swap"; swap: LiveSwap }
  | { type: "status"; state: "live" | "reconnecting" };

export interface LiveSwap {
  signature: string;
  slot: number;
  /** wallet that swapped */
  from: string;
  startBinId: number;
  endBinId: number;
  /** raw integer amounts as strings (token base units) */
  amountIn: string;
  amountOut: string;
  /** true: X in, Y out (a sell of X). false: Y in, X out (a buy of X). */
  swapForY: boolean;
  /** total fee, in the input token's base units */
  fee: string;
}
