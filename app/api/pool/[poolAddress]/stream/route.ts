import { NextRequest } from "next/server";
import { Connection, PublicKey, type Logs, type Context, type AccountInfo } from "@solana/web3.js";
import { BorshEventCoder, utils } from "@coral-xyz/anchor";
import { IDL } from "@meteora-ag/dlmm";
import type { LiveEvent, LiveSwap } from "@/app/lib/live-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
/** byte offset of LbPair.active_id (i32): 8 discriminator + 32 parameters + 32 v_parameters + 1 + 2 + 1 */
const ACTIVE_ID_OFFSET = 76;
const MAX_IN_FLIGHT = 4;
const MAX_QUEUE = 300;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const eventCoder = new BorshEventCoder(IDL as any);

/** True when the DLMM program itself ran a swap instruction in this transaction. */
function hasDlmmSwap(logs: string[]): boolean {
  for (let i = 0; i < logs.length - 1; i++) {
    if (logs[i].startsWith(`Program ${DLMM_PROGRAM} invoke`) && logs[i + 1].startsWith("Program log: Instruction: Swap")) {
      return true;
    }
  }
  return false;
}

interface RawTx {
  slot: number;
  transaction: { message: { accountKeys: string[] } };
  meta: {
    err: unknown;
    loadedAddresses?: { writable: string[]; readonly: string[] };
    innerInstructions?: { instructions: { programIdIndex: number; data: string }[] }[];
  } | null;
}

/** Reads the Swap events for this pool out of a transaction's self-CPI event instructions. */
function decodeSwaps(tx: RawTx, signature: string, pool: string): LiveSwap[] {
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const swaps: LiveSwap[] = [];
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      if (keys[ix.programIdIndex] !== DLMM_PROGRAM) continue;
      let ev;
      try {
        const bytes = utils.bytes.bs58.decode(ix.data);
        if (bytes.length <= 16) continue;
        // first 8 bytes are the event-CPI tag, the rest is a normal Anchor event
        ev = eventCoder.decode(utils.bytes.base64.encode(Buffer.from(bytes.subarray(8))));
      } catch {
        continue;
      }
      if (!ev || ev.name !== "Swap") continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = ev.data as any;
      if (d.lb_pair.toBase58() !== pool) continue;
      swaps.push({
        signature,
        slot: tx.slot,
        from: d.from.toBase58(),
        startBinId: Number(d.start_bin_id),
        endBinId: Number(d.end_bin_id),
        amountIn: d.amount_in.toString(),
        amountOut: d.amount_out.toString(),
        swapForY: Boolean(d.swap_for_y),
        fee: d.fee.toString(),
      });
    }
  }
  return swaps;
}

/**
 * Server-sent events for one pool: active-bin changes (accountSubscribe on the pair) and every
 * successful swap (logsSubscribe, then one getTransaction per swap to read the Swap event).
 * Runs through the server so the RPC key never reaches the browser.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ poolAddress: string }> }) {
  const { poolAddress } = await params;
  const rpcUrl = process.env.RPC_URL;
  if (!rpcUrl) return Response.json({ error: "RPC_URL not configured in .env" }, { status: 500 });

  let pool: PublicKey;
  try {
    pool = new PublicKey(poolAddress);
  } catch {
    return Response.json({ error: "Invalid pool address" }, { status: 400 });
  }

  const connection = new Connection(rpcUrl, "confirmed");
  const encoder = new TextEncoder();
  let closed = false;
  const cleanups: (() => void)[] = [];
  const cleanup = () => {
    if (closed) return;
    closed = true;
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        /* already gone */
      }
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: LiveEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          cleanup();
        }
      };
      cleanups.push(() => {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });

      // ── getTransaction queue ───────────────────────────────────────
      const queue: string[] = [];
      let inFlight = 0;
      const fetchTx = async (signature: string): Promise<RawTx | null> => {
        // a just-confirmed transaction is sometimes not served yet, so retry briefly
        for (let attempt = 0; attempt < 5 && !closed; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
          const res = await fetch(rpcUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getTransaction",
              params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
            }),
          }).catch(() => null);
          if (!res?.ok) continue;
          const body = (await res.json().catch(() => null)) as { result?: RawTx | null } | null;
          if (body?.result) return body.result;
        }
        return null;
      };
      const pump = () => {
        while (!closed && inFlight < MAX_IN_FLIGHT && queue.length) {
          const signature = queue.shift()!;
          inFlight++;
          fetchTx(signature)
            .then((tx) => {
              if (tx && !tx.meta?.err) for (const swap of decodeSwaps(tx, signature, poolAddress)) send({ type: "swap", swap });
            })
            .catch(() => {})
            .finally(() => {
              inFlight--;
              pump();
            });
        }
      };

      // ── subscriptions ──────────────────────────────────────────────
      const seen = new Set<string>();
      const logsId = connection.onLogs(
        pool,
        (logs: Logs) => {
          if (logs.err || seen.has(logs.signature) || !hasDlmmSwap(logs.logs)) return;
          seen.add(logs.signature);
          if (seen.size > 5000) seen.clear();
          queue.push(logs.signature);
          if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
          pump();
        },
        "confirmed",
      );
      const accountId = connection.onAccountChange(
        pool,
        (info: AccountInfo<Buffer>, ctx: Context) => {
          if (info.data.length >= ACTIVE_ID_OFFSET + 4) {
            send({ type: "bin", activeId: info.data.readInt32LE(ACTIVE_ID_OFFSET), slot: ctx.slot });
          }
        },
        { commitment: "confirmed" },
      );
      cleanups.unshift(() => {
        connection.removeOnLogsListener(logsId).catch(() => {});
        connection.removeAccountChangeListener(accountId).catch(() => {});
      });

      // Surface socket drops so the page can mark a gap. web3.js reconnects on its own.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ws = (connection as any)._rpcWebSocket as 
        | { on?: (ev: string, fn: () => void) => void; off?: (ev: string, fn: () => void) => void } | undefined;
      if (ws?.on) {
        let wasOpen = false;
        const onOpen = () => {
          if (wasOpen) send({ type: "status", state: "live" });
          wasOpen = true;
        };
        const onClose = () => send({ type: "status", state: "reconnecting" });
        ws.on("open", onOpen);
        ws.on("close", onClose);
        cleanups.push(() => {
          ws.off?.("open", onOpen);
          ws.off?.("close", onClose);
        });
      }

      const keepAlive = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, 15_000);
      cleanups.push(() => clearInterval(keepAlive));

      // starting point, read straight from the pair account
      try {
        const info = await connection.getAccountInfoAndContext(pool, "confirmed");
        if (!info.value || info.value.owner.toBase58() !== DLMM_PROGRAM) {
          send({ type: "status", state: "reconnecting" });
          controller.error(new Error("Not a DLMM pool"));
          cleanup();
          return;
        }
        send({ type: "hello", activeId: info.value.data.readInt32LE(ACTIVE_ID_OFFSET), slot: info.context.slot });
      } catch {
        controller.error(new Error("RPC unavailable"));
        cleanup();
      }
    },
    cancel() {
      cleanup();
    },
  });

  req.signal.addEventListener("abort", cleanup);

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
