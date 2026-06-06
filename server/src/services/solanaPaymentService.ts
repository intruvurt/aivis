/**
 * Solana USDC Payment Service , agent-native micropayment settlement.
 *
 * Receive-only model: agents send USDC directly to our wallet; we VERIFY the
 * transaction on-chain (read-only RPC). No private keys are ever held here.
 *
 * Verification uses the transaction's pre/post token balances to compute the
 * exact USDC delta credited to our wallet for the USDC mint , robust across
 * `transfer` / `transferChecked` / new-ATA cases. Idempotent: each on-chain
 * signature can settle at most one payment (DB unique index).
 *
 * Env:
 *   SOLANA_RPC_URL          (default: public mainnet-beta , use Helius/QuickNode in prod)
 *   SOLANA_WALLET_ADDRESS   (default: configured wallet)
 *   SOLANA_USDC_MINT        (default: mainnet USDC)
 *   SOLANA_NETWORK          (label, default: solana-mainnet)
 */

import { Connection, PublicKey } from "@solana/web3.js";
import { randomUUID } from "crypto";
import { getPool, executeTransaction } from "./postgresql.js";

const DEFAULT_WALLET = "4XygsJdgpKRqvAuyyyXczDQRDxuSeumns7RA3Ak1RZpf";
const DEFAULT_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // mainnet USDC
const USDC_DECIMALS = 6;
const CREDIT_RATE_USD = 0.01; // $0.01 per agent credit (matches AGENT_CREDIT_RATE_USD)

function cfg() {
  return {
    rpcUrl: String(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com").trim(),
    wallet: String(process.env.SOLANA_WALLET_ADDRESS || DEFAULT_WALLET).trim(),
    usdcMint: String(process.env.SOLANA_USDC_MINT || DEFAULT_USDC_MINT).trim(),
    network: String(process.env.SOLANA_NETWORK || "solana-mainnet").trim(),
  };
}

let conn: Connection | null = null;
function connection(): Connection {
  if (!conn) conn = new Connection(cfg().rpcUrl, "confirmed");
  return conn;
}

function usdToAtomic(usd: number): bigint {
  return BigInt(Math.round(usd * 10 ** USDC_DECIMALS));
}

export interface CreatedPayment {
  paymentId: string;
  recipient: string;
  amountUsd: number;
  amountUsdc: number;
  usdcMint: string;
  network: string;
  memo: string;
  solanaPayUrl: string;
  expiresAt: string;
}

/** Create a pending payment request and return the payment instructions. */
export async function createSolanaPayment(args: {
  userId?: string | null;
  service: string;
  amountUsd: number;
}): Promise<CreatedPayment> {
  const c = cfg();
  const amountUsd = Math.max(0.01, Number(args.amountUsd) || 0);
  const amountAtomic = usdToAtomic(amountUsd);
  const paymentId = randomUUID();
  const memo = `AiVIS-${paymentId}`;

  await getPool().query(
    `INSERT INTO solana_payments (id, user_id, service, amount_atomic, amount_usd, memo, recipient, usdc_mint, network, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')`,
    [paymentId, args.userId ?? null, String(args.service || "").slice(0, 64), amountAtomic.toString(), amountUsd, memo, c.wallet, c.usdcMint, c.network],
  );

  const solanaPayUrl =
    `solana:${c.wallet}?amount=${amountUsd}` +
    `&spl-token=${c.usdcMint}` +
    `&label=${encodeURIComponent("AiVIS Cite Ledger")}` +
    `&message=${encodeURIComponent(memo)}` +
    `&memo=${encodeURIComponent(memo)}`;

  return {
    paymentId,
    recipient: c.wallet,
    amountUsd,
    amountUsdc: Number(amountAtomic) / 10 ** USDC_DECIMALS,
    usdcMint: c.usdcMint,
    network: c.network,
    memo,
    solanaPayUrl,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  };
}

export interface VerifyResult {
  success: boolean;
  paymentId: string;
  status: string;
  signature?: string;
  creditsGranted?: number;
  error?: string;
}

/**
 * Verify a submitted transaction signature settles the pending payment.
 * Idempotent and safe to retry; never grants twice for the same signature.
 */
export async function verifySolanaPayment(args: {
  paymentId: string;
  signature: string;
}): Promise<VerifyResult> {
  const c = cfg();
  const signature = String(args.signature || "").trim();
  const paymentId = String(args.paymentId || "").trim();
  if (!signature || !paymentId) {
    return { success: false, paymentId, status: "failed", error: "paymentId and signature are required" };
  }

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM solana_payments WHERE id = $1 LIMIT 1`,
    [paymentId],
  );
  const payment = rows[0];
  if (!payment) return { success: false, paymentId, status: "failed", error: "Payment not found" };
  if (payment.status === "confirmed") {
    return { success: true, paymentId, status: "confirmed", signature: payment.signature, creditsGranted: payment.credits_granted };
  }
  if (new Date(payment.expires_at).getTime() < Date.now()) {
    await pool.query(`UPDATE solana_payments SET status = 'expired' WHERE id = $1 AND status = 'pending'`, [paymentId]);
    return { success: false, paymentId, status: "expired", error: "Payment expired" };
  }

  // Reject reuse of a signature already bound to another payment.
  const { rows: dup } = await pool.query(`SELECT id FROM solana_payments WHERE signature = $1 LIMIT 1`, [signature]);
  if (dup[0] && dup[0].id !== paymentId) {
    return { success: false, paymentId, status: "failed", error: "Signature already used" };
  }

  // ── On-chain verification (read-only) ──
  let deltaAtomic = 0n;
  try {
    const tx = await connection().getParsedTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) return { success: false, paymentId, status: "pending", error: "Transaction not found yet , retry shortly" };
    if (tx.meta?.err) return { success: false, paymentId, status: "failed", error: "Transaction failed on-chain" };

    // ── Bind the transaction to THIS payment via its memo ──
    // Prevents claiming an unrelated inbound USDC transfer: the payer must include
    // the payment's memo (the Solana Pay URL we issue does). Without this binding,
    // any tx that sent >= amount to our wallet could be replayed against a payment.
    const memoMatches = (() => {
      const target = String(payment.memo || "");
      if (!target) return false;
      const outer = (tx.transaction?.message?.instructions ?? []) as any[];
      const inner = ((tx.meta?.innerInstructions ?? []) as any[]).flatMap((i) => (i?.instructions ?? []) as any[]);
      const ix: Array<{ program?: string; programId?: { toBase58?: () => string } | string; parsed?: unknown }> =
        [...outer, ...inner];
      const memoProgramIds = new Set([
        "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
        "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
      ]);
      for (const i of ix) {
        const pid = typeof i.programId === "string" ? i.programId : i.programId?.toBase58?.() ?? "";
        const isMemo = i.program === "spl-memo" || memoProgramIds.has(pid);
        if (!isMemo) continue;
        const memoStr = typeof i.parsed === "string" ? i.parsed : JSON.stringify(i.parsed ?? "");
        if (memoStr.includes(target)) return true;
      }
      return false;
    })();
    if (!memoMatches) {
      return {
        success: false,
        paymentId,
        status: "pending",
        error: `Transaction is not bound to this payment (missing memo "${payment.memo}"). Include the memo from the payment request.`,
      };
    }

    const ownerKey = new PublicKey(c.wallet).toBase58();
    const balOf = (arr: ReadonlyArray<{ owner?: string; mint: string; uiTokenAmount: { amount: string } }> | null | undefined) =>
      (arr || []).find((b) => b.owner === ownerKey && b.mint === c.usdcMint);
    const pre = BigInt(balOf(tx.meta?.preTokenBalances as never)?.uiTokenAmount?.amount || "0");
    const post = BigInt(balOf(tx.meta?.postTokenBalances as never)?.uiTokenAmount?.amount || "0");
    deltaAtomic = post - pre;
  } catch (err) {
    return { success: false, paymentId, status: "pending", error: `RPC error: ${(err as Error)?.message || "unknown"}` };
  }

  const expected = BigInt(payment.amount_atomic);
  if (deltaAtomic < expected) {
    return {
      success: false,
      paymentId,
      status: "pending",
      error: `Insufficient USDC received (got ${Number(deltaAtomic) / 10 ** USDC_DECIMALS}, need ${Number(expected) / 10 ** USDC_DECIMALS})`,
    };
  }

  // ── Atomically confirm + grant credits (idempotent via WHERE status='pending') ──
  const creditsToGrant = Math.floor(Number(payment.amount_usd) / CREDIT_RATE_USD);
  try {
    const granted = await executeTransaction(async (client: any) => {
      const { rows: upd } = await client.query(
        `UPDATE solana_payments
           SET status = 'confirmed', signature = $2, credits_granted = $3, verified_at = NOW()
         WHERE id = $1 AND status = 'pending'
         RETURNING id`,
        [paymentId, signature, creditsToGrant],
      );
      if (!upd.length) return false; // someone else confirmed it , idempotent no-op
      if (payment.user_id && creditsToGrant > 0) {
        await client.query(
          `INSERT INTO agent_usage (user_id, date, credits_remaining)
             VALUES ($1, CURRENT_DATE, $2)
           ON CONFLICT (user_id, date)
             DO UPDATE SET credits_remaining = agent_usage.credits_remaining + $2`,
          [payment.user_id, creditsToGrant],
        );
      }
      return true;
    });
    if (!granted) {
      const { rows: re } = await pool.query(`SELECT status, signature, credits_granted FROM solana_payments WHERE id = $1`, [paymentId]);
      return { success: re[0]?.status === "confirmed", paymentId, status: re[0]?.status || "pending", signature: re[0]?.signature, creditsGranted: re[0]?.credits_granted };
    }
  } catch (err) {
    // Unique-violation on signature → already settled elsewhere; treat as success-by-idempotency.
    return { success: false, paymentId, status: "failed", error: `Settlement write failed: ${(err as Error)?.message || "unknown"}` };
  }

  return { success: true, paymentId, status: "confirmed", signature, creditsGranted: payment.user_id ? creditsToGrant : 0 };
}

export async function getSolanaPayment(paymentId: string): Promise<Record<string, unknown> | null> {
  const { rows } = await getPool().query(
    `SELECT id, user_id, service, amount_usd, amount_atomic, memo, recipient, usdc_mint, network, status, signature, credits_granted, verified_at, created_at, expires_at
       FROM solana_payments WHERE id = $1 LIMIT 1`,
    [paymentId],
  );
  return rows[0] || null;
}
