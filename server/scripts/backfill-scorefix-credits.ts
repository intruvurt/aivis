/**
 * One-off backfill: give the 250 ScoreFix repair credits to people who bought
 * ScoreFix before the purchase started granting them.
 *
 * Safe to run more than once: each purchase is granted at most once (keyed on
 * its Stripe checkout session id, the same key the webhook now uses).
 *
 *   cd server
 *   DATABASE_URL=... npx tsx scripts/backfill-scorefix-credits.ts           # dry run, lists buyers
 *   DATABASE_URL=... npx tsx scripts/backfill-scorefix-credits.ts --apply   # grants credits
 */
import { getPool } from '../src/services/postgresql.js';
import { grantScoreFixRepairCredits, SCOREFIX_REPAIR_CREDITS } from '../src/services/scanPackCredits.js';

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const pool = getPool();

  const { rows } = await pool.query<{ user_id: string; stripe_session_id: string; purchased_at: string; already: boolean }>(
    `SELECT p.user_id, p.stripe_session_id, p.purchased_at,
            EXISTS (
              SELECT 1 FROM credit_ledger cl
               WHERE cl.user_id = p.user_id
                 AND cl.request_id = 'scorefix:grant:' || p.stripe_session_id
            ) AS already
       FROM one_time_purchases p
      WHERE p.plan_key = 'scorefix'
        AND p.status = 'active'
        AND p.expires_at > NOW()
        AND p.user_id IS NOT NULL
        AND p.stripe_session_id IS NOT NULL
      ORDER BY p.purchased_at`,
  );

  const pending = rows.filter((r) => !r.already);
  console.log(`Active ScoreFix purchases: ${rows.length}; missing the ${SCOREFIX_REPAIR_CREDITS}-credit grant: ${pending.length}`);
  for (const r of pending) console.log(`  user=${r.user_id} session=${r.stripe_session_id} purchased=${r.purchased_at}`);

  if (!apply) {
    console.log('Dry run. Re-run with --apply to grant.');
    return;
  }

  let granted = 0;
  for (const r of pending) {
    const result = await grantScoreFixRepairCredits({ userId: r.user_id, purchaseRef: r.stripe_session_id, provider: 'stripe' });
    if (result.granted) granted += 1;
    console.log(`  user=${r.user_id} granted=${result.granted} balance=${result.totalRemaining}`);
  }
  console.log(`Done. Granted ${granted} purchase(s).`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
