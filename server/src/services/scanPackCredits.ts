import { executeTransaction, getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';
import { appendCreditLedgerEvent, getCreditLedgerBalance, withCreditDecisionLock } from './creditLedger.js';
import crypto from 'crypto';

function roundCredits(value: number): number {
  return Math.round(Math.max(0, Number(value || 0)) * 100) / 100;
}

function toReadableReason(input: string): string {
  const cleaned = String(input || 'usage')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'usage';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export type ScanPackKey = 'scan_pack_75' | 'scan_pack_200';
export type EvidenceCreditPackKey = 'evidence_credit_pack_100' | 'evidence_credit_pack_500' | 'evidence_credit_pack_2500';

export const SCAN_PACKS: Record<ScanPackKey, { key: ScanPackKey; scans: number; amountCents: number; priceId?: string; allowedTiers: readonly string[] }> = {
  scan_pack_75: {
    key: 'scan_pack_75',
    scans: 75,
    amountCents: 2900,
    priceId: process.env.STRIPE_SCAN_PACK_75_PRICE_ID || process.env.STRIPE_SCAN_PACK_70_PRICE_ID || process.env.STRIPE_SCAN_PACK_25_PRICE_ID || 'price_1T8RiVRYzQALwOPq3NPWHQrQ',
    allowedTiers: ['alignment', 'signal', 'agency', 'scorefix'],
  },
  scan_pack_200: {
    key: 'scan_pack_200',
    scans: 200,
    amountCents: 8900,
    priceId: process.env.STRIPE_SCAN_PACK_200_PRICE_ID || process.env.STRIPE_SCAN_PACK_175_PRICE_ID || process.env.STRIPE_SCAN_PACK_100_PRICE_ID || 'price_1T8RotRYzQALwOPqzBrektqy',
    allowedTiers: ['signal', 'agency', 'scorefix'],
  },
};

export const EVIDENCE_CREDIT_PACKS: Record<EvidenceCreditPackKey, { key: EvidenceCreditPackKey; credits: number; amountCents: number; priceId?: string; allowedTiers: readonly string[] }> = {
  evidence_credit_pack_100: {
    key: 'evidence_credit_pack_100',
    credits: 100,
    amountCents: 1900,
    priceId: process.env.STRIPE_EVIDENCE_CREDIT_PACK_100_PRICE_ID || 'price_evidence_100',
    allowedTiers: ['starter', 'alignment', 'signal', 'agency', 'scorefix'],
  },
  evidence_credit_pack_500: {
    key: 'evidence_credit_pack_500',
    credits: 500,
    amountCents: 4900,
    priceId: process.env.STRIPE_EVIDENCE_CREDIT_PACK_500_PRICE_ID || 'price_evidence_500',
    allowedTiers: ['starter', 'alignment', 'signal', 'agency', 'scorefix'],
  },
  evidence_credit_pack_2500: {
    key: 'evidence_credit_pack_2500',
    credits: 2500,
    amountCents: 19900,
    priceId: process.env.STRIPE_EVIDENCE_CREDIT_PACK_2500_PRICE_ID || 'price_evidence_2500',
    allowedTiers: ['signal', 'agency', 'scorefix'],
  },
};

const PACK_BONUS_PERCENT_BY_TIER: Record<string, number> = {
  signal: 10,
  agency: 10,
  alignment: 15,
  scorefix: 10,
};

export function getPackBonusPercentForTier(tier: string | null | undefined): number {
  const normalized = String(tier || '').trim().toLowerCase();
  return Math.max(0, Number(PACK_BONUS_PERCENT_BY_TIER[normalized] || 0));
}

export function getEffectivePackScans(baseScans: number, bonusPercent: number): number {
  const safeBase = Math.max(0, Number(baseScans || 0));
  const safeBonus = Math.max(0, Number(bonusPercent || 0));
  if (safeBase <= 0) return 0;
  if (safeBonus <= 0) return safeBase;
  return Math.max(safeBase, Math.round(safeBase * (1 + safeBonus / 100)));
}

export function getScanPackByKey(key: string): (typeof SCAN_PACKS)[ScanPackKey] | null {
  const raw = String(key || '').trim().toLowerCase();
  const normalized = (raw === 'scan_pack_25' ? 'scan_pack_75' : raw) as ScanPackKey;
  return SCAN_PACKS[normalized] || null;
}

export function getScanPacksForTier(tier: string): (typeof SCAN_PACKS)[ScanPackKey][] {
  const normalized = String(tier || '').trim().toLowerCase();
  return Object.values(SCAN_PACKS).filter(pack => pack.allowedTiers.includes(normalized));
}

export function isTierEligibleForPack(tier: string, packKey: string): boolean {
  const pack = getScanPackByKey(packKey);
  if (!pack) return false;
  const normalized = String(tier || '').trim().toLowerCase();
  return pack.allowedTiers.includes(normalized);
}

export function getScanPackByPriceId(priceId?: string | null): (typeof SCAN_PACKS)[ScanPackKey] | null {
  if (!priceId) return null;
  return Object.values(SCAN_PACKS).find((pack) => pack.priceId === priceId) || null;
}

export function getEvidenceCreditPackByKey(key: string): (typeof EVIDENCE_CREDIT_PACKS)[EvidenceCreditPackKey] | null {
  const normalized = String(key || '').trim().toLowerCase() as EvidenceCreditPackKey;
  return EVIDENCE_CREDIT_PACKS[normalized] || null;
}

export function getEvidenceCreditPacksForTier(tier: string): (typeof EVIDENCE_CREDIT_PACKS)[EvidenceCreditPackKey][] {
  const normalized = String(tier || '').trim().toLowerCase();
  return Object.values(EVIDENCE_CREDIT_PACKS).filter((pack) => pack.allowedTiers.includes(normalized));
}

export function isTierEligibleForEvidenceCreditPack(tier: string, packKey: string): boolean {
  const pack = getEvidenceCreditPackByKey(packKey);
  if (!pack) return false;
  const normalized = String(tier || '').trim().toLowerCase();
  return pack.allowedTiers.includes(normalized);
}

export function getEvidenceCreditPackByPriceId(priceId?: string | null): (typeof EVIDENCE_CREDIT_PACKS)[EvidenceCreditPackKey] | null {
  if (!priceId) return null;
  return Object.values(EVIDENCE_CREDIT_PACKS).find((pack) => pack.priceId === priceId) || null;
}

export async function getAvailablePackCredits(userId: string): Promise<number> {
  return getCreditLedgerBalance(userId);
}

export async function getAvailablePurchasedEvidenceCredits(userId: string): Promise<number> {
  return getAvailablePackCredits(userId);
}

export async function consumeOnePackCredit(userId: string): Promise<{ consumed: boolean; remaining: number }> {
  return consumePackCredits(userId, 1, 'single_credit_consumption');
}

export async function consumePackCredits(
  userId: string,
  amount: number,
  reason: string,
  metadata?: Record<string, unknown>
): Promise<{ consumed: boolean; remaining: number }> {
  const roundedAmount = roundCredits(amount);
  if (roundedAmount <= 0) {
    return { consumed: false, remaining: await getAvailablePackCredits(userId) };
  }

  const requestId = String((metadata as any)?.requestId || (metadata as any)?.idempotencyKey || crypto.randomUUID());

  return withCreditDecisionLock(userId, requestId, async () =>
    executeTransaction(async (client: any) => {
      const normalizedReason = String(reason || 'usage');
      const existing = await client.query(
        `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
        [userId, requestId],
      );
      if (existing.rows.length > 0) {
        const remaining = await getCreditLedgerBalance(userId, client);
        return { consumed: true, remaining };
      }

      const balanceBefore = await getCreditLedgerBalance(userId, client);
      if (balanceBefore < roundedAmount) {
        return { consumed: false, remaining: balanceBefore };
      }

      await client.query(
        `INSERT INTO scan_pack_credits (user_id, credits_remaining)
         VALUES ($1, 0)
         ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );

      const { rows } = await client.query(
        `UPDATE scan_pack_credits
         SET credits_remaining = ROUND((GREATEST(credits_remaining - $2, 0))::numeric, 2),
             updated_at = NOW()
         WHERE user_id = $1
         RETURNING credits_remaining`,
        [userId, roundedAmount]
      );

      const projectionRemaining = roundCredits(Number(rows[0]?.credits_remaining || 0));
      await appendCreditLedgerEvent({
        userId,
        type: 'usage',
        delta: -roundedAmount,
        source: String((metadata as any)?.source || 'api') as any,
        requestId,
        metadata: {
          ...(metadata || {}),
          reason: normalizedReason,
          purpose: normalizedReason,
          amount: roundedAmount,
          trackedAt: new Date().toISOString(),
        },
        client,
      });

      const remaining = await getCreditLedgerBalance(userId, client);
      await client.query(
        `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          userId,
          -roundedAmount,
          remaining,
          normalizedReason,
          JSON.stringify({
            ...(metadata || {}),
            purpose: normalizedReason,
            amount: roundedAmount,
            trackedAt: new Date().toISOString(),
            projectionRemaining,
          }),
        ]
      );

      await createUserNotification({
        userId,
        eventType: 'credit_spent',
        title: 'Credits used',
        message: `${roundedAmount.toFixed(2)} credits used for ${toReadableReason(normalizedReason)}.`,
        metadata: {
          amount: roundedAmount,
          remaining,
          reason: normalizedReason,
          ...(metadata || {}),
        },
      }).catch((err: unknown) => {
        console.warn('[scanPackCredits] credit_spent notification failed (non-fatal):', (err as any)?.message || err);
      });

      return { consumed: true, remaining };
    })
  );
}

export async function grantPackCreditsFromCheckoutSession(args: {
  userId: string;
  packKey: string;
  stripeSessionId: string;
  stripePaymentIntentId?: string | null;
  amountCents?: number | null;
  currency?: string | null;
  bonusPercent?: number;
  bonusSource?: string | null;
}, client?: any): Promise<{ granted: boolean; creditsAdded: number; totalRemaining: number }> {
  const pack = getScanPackByKey(args.packKey);
  if (!pack) {
    throw new Error(`Unknown scan pack key: ${args.packKey}`);
  }

  const bonusPercent = Math.max(0, Number(args.bonusPercent || 0));
  const creditsToAdd = roundCredits(getEffectivePackScans(pack.scans, bonusPercent));

  const run = async (client: any) => {
    const ledgerRequestId = `stripe:checkout:${args.stripeSessionId}`;
    const existing = await client.query(
      `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, ledgerRequestId],
    );
    if (existing.rows.length > 0) {
      const balance = await getCreditLedgerBalance(args.userId, client);
      return { granted: false, creditsAdded: 0, totalRemaining: balance };
    }

    const txInsert = await client.query(
      `INSERT INTO scan_pack_transactions
         (user_id, pack_key, credits_added, amount_cents, currency, stripe_session_id, stripe_payment_intent_id, status, bonus_percent, bonus_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', $8, $9)
       ON CONFLICT (stripe_session_id) DO NOTHING
       RETURNING id`,
      [
        args.userId,
        pack.key,
        creditsToAdd,
        args.amountCents ?? pack.amountCents,
        String(args.currency || 'usd'),
        args.stripeSessionId,
        args.stripePaymentIntentId ?? null,
        bonusPercent,
        args.bonusSource ? String(args.bonusSource) : null,
      ]
    );

    if (!txInsert.rows.length) {
      const snapshot = await client.query(
        'SELECT credits_remaining FROM scan_pack_credits WHERE user_id = $1',
        [args.userId]
      );
      return { granted: false, creditsAdded: 0, totalRemaining: roundCredits(Number(snapshot.rows[0]?.credits_remaining || 0)) };
    }

    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining)
       VALUES ($1, $2)
       ON CONFLICT (user_id)
       DO UPDATE SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + EXCLUDED.credits_remaining)::numeric, 2),
                     updated_at = NOW()`,
      [args.userId, creditsToAdd]
    );

    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'topup',
      delta: creditsToAdd,
      source: 'stripe',
      requestId: ledgerRequestId,
      metadata: {
        packKey: pack.key,
        stripeSessionId: args.stripeSessionId,
        stripePaymentIntentId: args.stripePaymentIntentId || null,
        bonusPercent,
      },
      client,
    });

    const totalRemaining = await getCreditLedgerBalance(args.userId, client);
    await client.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        args.userId,
        creditsToAdd,
        totalRemaining,
        'pack_credit_purchase',
        JSON.stringify({
          packKey: pack.key,
          stripeSessionId: args.stripeSessionId,
          bonusPercent,
          purpose: 'pack_credit_purchase',
          amount: creditsToAdd,
          trackedAt: new Date().toISOString(),
        }),
      ]
    );

    await createUserNotification({
      userId: args.userId,
      eventType: 'credit_added',
      title: 'Credits added',
      message: `${creditsToAdd.toFixed(2)} credits added from ${toReadableReason(pack.key)} purchase.`,
      metadata: {
        creditsAdded: creditsToAdd,
        totalRemaining,
        packKey: pack.key,
        stripeSessionId: args.stripeSessionId,
        bonusPercent,
      },
    }).catch((err: unknown) => {
      console.warn('[scanPackCredits] credits_granted notification failed (non-fatal):', (err as any)?.message || err);
    });

    return {
      granted: true,
      creditsAdded: creditsToAdd,
      totalRemaining,
    };
  };

  if (client) return run(client);
  return executeTransaction(run);
}

export async function grantEvidenceCreditPackFromCheckoutSession(args: {
  userId: string;
  packKey: string;
  stripeSessionId: string;
  stripePaymentIntentId?: string | null;
  amountCents?: number | null;
  currency?: string | null;
}, client?: any): Promise<{ granted: boolean; creditsAdded: number; totalRemaining: number }> {
  const pack = getEvidenceCreditPackByKey(args.packKey);
  if (!pack) {
    throw new Error(`Unknown evidence credit pack key: ${args.packKey}`);
  }

  const creditsToAdd = roundCredits(pack.credits);

  const run = async (client: any) => {
    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'purchase',
      delta: 0,
      source: 'stripe',
      requestId: `evidence-pack:purchase:${args.stripeSessionId}`,
      metadata: {
        event: 'PURCHASE',
        packKey: pack.key,
        stripeSessionId: args.stripeSessionId,
        stripePaymentIntentId: args.stripePaymentIntentId || null,
        amountCents: args.amountCents ?? pack.amountCents,
      },
      client,
    });

    const ledgerRequestId = `evidence-pack:grant:${args.stripeSessionId}`;
    const existing = await client.query(
      `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, ledgerRequestId],
    );
    if (existing.rows.length > 0) {
      const balance = await getCreditLedgerBalance(args.userId, client);
      return { granted: false, creditsAdded: 0, totalRemaining: balance };
    }

    const txInsert = await client.query(
      `INSERT INTO scan_pack_transactions
         (user_id, pack_key, credits_added, amount_cents, currency, stripe_session_id, stripe_payment_intent_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed')
       ON CONFLICT (stripe_session_id) DO NOTHING
       RETURNING id`,
      [
        args.userId,
        pack.key,
        creditsToAdd,
        args.amountCents ?? pack.amountCents,
        String(args.currency || 'usd'),
        args.stripeSessionId,
        args.stripePaymentIntentId ?? null,
      ],
    );

    if (!txInsert.rows.length) {
      const balance = await getCreditLedgerBalance(args.userId, client);
      return { granted: false, creditsAdded: 0, totalRemaining: balance };
    }

    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining)
       VALUES ($1, $2)
       ON CONFLICT (user_id)
       DO UPDATE SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + EXCLUDED.credits_remaining)::numeric, 2),
                     updated_at = NOW()`,
      [args.userId, creditsToAdd],
    );

    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'grant',
      delta: creditsToAdd,
      source: 'stripe',
      requestId: ledgerRequestId,
      metadata: {
        event: 'GRANT',
        product: 'evidence_credit_pack',
        packKey: pack.key,
        stripeSessionId: args.stripeSessionId,
        stripePaymentIntentId: args.stripePaymentIntentId || null,
      },
      client,
    });

    const totalRemaining = await getCreditLedgerBalance(args.userId, client);
    return { granted: true, creditsAdded: creditsToAdd, totalRemaining };
  };

  if (client) return run(client);
  return executeTransaction(run);
}


// ── ScoreFix repair credits ──────────────────────────────────────────────────
// A ScoreFix purchase ($299 one-time) comes with 250 repair credits. Each
// Auto Score Fix job costs AUTO_SCORE_FIX_CREDIT_COST (10). Before this grant
// existed the purchase only unlocked the feature, so every new buyer hit
// INSUFFICIENT_CREDITS on their first job.

export const SCOREFIX_REPAIR_CREDITS = 250;

function grantRequestIdForScoreFix(purchaseRef: string): string {
  return `scorefix:grant:${purchaseRef}`;
}

/**
 * Grant the ScoreFix repair credits for one purchase. Idempotent per
 * purchaseRef (Stripe checkout session id, or `paypal:<orderId>`), so webhook
 * replays and the capture route + webhook racing never double-grant.
 */
export async function grantScoreFixRepairCredits(args: {
  userId: string;
  purchaseRef: string;
  provider: 'stripe' | 'paypal';
  credits?: number;
}, client?: any): Promise<{ granted: boolean; creditsAdded: number; totalRemaining: number }> {
  const purchaseRef = String(args.purchaseRef || '').trim();
  if (!args.userId || !purchaseRef) {
    throw new Error('grantScoreFixRepairCredits requires userId and purchaseRef');
  }
  const creditsToAdd = roundCredits(args.credits ?? SCOREFIX_REPAIR_CREDITS);
  const requestId = grantRequestIdForScoreFix(purchaseRef);

  const run = async (db: any) => {
    const existing = await db.query(
      `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, requestId],
    );
    if (existing.rows.length > 0) {
      return { granted: false, creditsAdded: 0, totalRemaining: await getCreditLedgerBalance(args.userId, db) };
    }

    // Balance is max(ledger, scan_pack_credits) and consumption debits both,
    // so a grant has to credit both or it can be hidden by the other side.
    await db.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining)
       VALUES ($1, $2)
       ON CONFLICT (user_id)
       DO UPDATE SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + EXCLUDED.credits_remaining)::numeric, 2),
                     updated_at = NOW()`,
      [args.userId, creditsToAdd],
    );
    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'grant',
      delta: creditsToAdd,
      source: args.provider === 'stripe' ? 'stripe' : 'system',
      requestId,
      metadata: {
        purchase_type: 'scorefix',
        provider: args.provider,
        purchase_ref: purchaseRef,
        credits: creditsToAdd,
      },
      client: db,
    });

    const totalRemaining = await getCreditLedgerBalance(args.userId, db);
    await db.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        args.userId,
        creditsToAdd,
        totalRemaining,
        'scorefix_purchase',
        JSON.stringify({ purpose: 'scorefix_purchase', provider: args.provider, purchaseRef, amount: creditsToAdd }),
      ],
    );

    createUserNotification({
      userId: args.userId,
      eventType: 'credit_added',
      title: 'ScoreFix credits added',
      message: `${creditsToAdd} repair credits added from your ScoreFix purchase.`,
      metadata: { creditsAdded: creditsToAdd, totalRemaining, purchaseRef },
    }).catch((err: unknown) => {
      console.warn('[scanPackCredits] scorefix credit notification failed (non-fatal):', (err as any)?.message || err);
    });

    return { granted: true, creditsAdded: creditsToAdd, totalRemaining };
  };

  if (client) return run(client);
  return executeTransaction(async (tx: any) => run(tx));
}

/**
 * Take back what is left of a ScoreFix grant after a full refund. Credits
 * already spent on jobs are not clawed back below zero. Idempotent per
 * purchaseRef.
 */
export async function revokeScoreFixRepairCredits(args: {
  userId: string;
  purchaseRef: string;
}, client?: any): Promise<{ revoked: number }> {
  const purchaseRef = String(args.purchaseRef || '').trim();
  if (!args.userId || !purchaseRef) return { revoked: 0 };

  const run = async (db: any) => {
    const grant = await db.query(
      `SELECT delta FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, grantRequestIdForScoreFix(purchaseRef)],
    );
    if (!grant.rows.length) return { revoked: 0 };
    const refundRequestId = `scorefix:refund:${purchaseRef}`;
    const already = await db.query(
      `SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
      [args.userId, refundRequestId],
    );
    if (already.rows.length) return { revoked: 0 };

    const granted = roundCredits(Number(grant.rows[0].delta || 0));
    const balance = await getCreditLedgerBalance(args.userId, db);
    const removable = roundCredits(Math.min(balance, granted));
    if (removable <= 0) return { revoked: 0 };

    await db.query(
      `UPDATE scan_pack_credits
          SET credits_remaining = ROUND((GREATEST(credits_remaining - $2, 0))::numeric, 2),
              updated_at = NOW()
        WHERE user_id = $1`,
      [args.userId, removable],
    );
    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'refund',
      delta: -removable,
      source: 'stripe',
      requestId: refundRequestId,
      metadata: { purchase_type: 'scorefix', purchase_ref: purchaseRef, granted, revoked: removable },
      client: db,
    });
    return { revoked: removable };
  };

  if (client) return run(client);
  return executeTransaction(async (tx: any) => run(tx));
}
