FILE: server/src/services/citationControlPlane.ts
LINE: 227-243
SEVERITY: HIGH
PROBLEM: Fire-and-forget persistence and Redis publishes swallow all failures (`catch(() => {})`), so event loss is silent and unrecoverable under DB/Redis outages.
FIX:
```ts
await persistEventRecord(event);
await Promise.allSettled([
  redis?.xadd(`${TENANT_STREAM_PREFIX}:${tenantId}`, '*', 'event', serialized),
  redis?.xadd(GLOBAL_STREAM_KEY, '*', 'event', serialized),
  redis?.xadd(STREAM_KEY, '*', 'event', serialized),
]).then((results) => {
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      console.error('[CCPR] stream publish failed', { stream: i, eventId: event.id, err: r.reason });
    }
  });
});
```

FILE: server/src/services/citationControlPlane.ts
LINE: 185-197
SEVERITY: HIGH
PROBLEM: RLS/policy setup failures are swallowed as non-fatal with empty catch blocks. If policy creation fails, tenant isolation can silently degrade.
FIX:
```ts
await pool.query(`ALTER TABLE ccpr_domain_states ENABLE ROW LEVEL SECURITY`)
  .catch((err) => {
    console.error('[CCPR] Failed to enable RLS on ccpr_domain_states', err);
    throw err;
  });
```

FILE: server/src/routes/sonarBenchmarkRoutes.ts
LINE: 41-57, 63-78, 84-100, 106-123, 129-139
SEVERITY: MEDIUM
PROBLEM: Async route handlers catch errors locally but do not log root cause (`err` ignored). This hides outages and blocks postmortem debugging.
FIX:
```ts
} catch (err: any) {
  console.error('[SonarRoutes] /benchmark failed', { err, industry, limit });
  res.status(500).json({ ok: false, error: 'Failed to build benchmark report.' });
}
```

FILE: server/src/routes/sonarBenchmarkRoutes.ts
LINE: 41-139
SEVERITY: MEDIUM
PROBLEM: No route-level rate limiting on public /api/sonar endpoints; endpoints can be abused for high-frequency expensive reads.
FIX:
```ts
import rateLimit from 'express-rate-limit';
const sonarLimiter = rateLimit({ windowMs: 60_000, max: 60 });
router.use(sonarLimiter);
```

FILE: server/src/routes/sonarBenchmarkRoutes.ts
LINE: 107-110
SEVERITY: MEDIUM
PROBLEM: Domain param only checks length; no host/domain validation. Invalid/garbage identifiers can hit service and DB path repeatedly.
FIX:
```ts
import isFQDN from 'validator/lib/isFQDN.js';
if (!isFQDN(domain, { require_tld: true })) {
  return res.status(400).json({ ok: false, error: 'Invalid domain parameter.' });
}
```

FILE: server/src/routes/datasetRoutes.ts
LINE: 36-43
SEVERITY: CRITICAL
PROBLEM: Internal `/visibility/record` accepts requests without service key in non-production. Any unauthenticated caller in staging/dev can forge visibility observations.
FIX:
```ts
if (!serviceKey) {
  return res.status(503).json({ error: 'Dataset visibility service key is not configured' });
}
```

FILE: server/src/routes/datasetRoutes.ts
LINE: 45-47
SEVERITY: HIGH
PROBLEM: Service key comparison uses normal string equality; vulnerable to timing attacks on secret comparison.
FIX:
```ts
import { timingSafeEqual } from 'crypto';
const providedValue = Buffer.from(String(provided || ''));
const expectedValue = Buffer.from(serviceKey);
if (providedValue.length !== expectedValue.length || !timingSafeEqual(providedValue, expectedValue)) {
  return res.status(401).json({ error: 'Invalid service key' });
}
```

FILE: server/src/services/nicheDiscoveryService.ts
LINE: 127-130, 156-159
SEVERITY: HIGH
PROBLEM: Search provider failures are swallowed and replaced with empty arrays, masking upstream failures and producing misleading “no results” behavior.
FIX:
```ts
const [ddgResults, bingResults] = await Promise.all([
  scrapeDDGRaw(query, 20).catch((err) => {
    console.error('[NicheDiscovery] DDG failed', { query, err });
    throw err;
  }),
  scrapeBingRaw(query, 15).catch((err) => {
    console.error('[NicheDiscovery] Bing failed', { query, err });
    throw err;
  }),
]);
```

FILE: server/src/services/nicheDiscoveryService.ts
LINE: 198-209, 213-224
SEVERITY: MEDIUM
PROBLEM: Timeout timers are only cleared on success. On fetch throw/abort paths timer handles can leak until GC and create avoidable memory pressure under load.
FIX:
```ts
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 8_000);
try {
  const resp = await fetch(...);
  return ...;
} finally {
  clearTimeout(timer);
}
```

FILE: server/src/server.ts
LINE: 20010
SEVERITY: MEDIUM
PROBLEM: `readFileSync` is used in request path for sitemap endpoints, blocking event loop under concurrent traffic.
FIX:
```ts
const xml = await fs.promises.readFile(staticFile, 'utf8');
```

FILE: server/src/server.ts
LINE: 20024
SEVERITY: MEDIUM
PROBLEM: Global handler only logs to console and optionally Sentry. No structured log context (route, user, requestId), reducing incident diagnosability.
FIX:
```ts
console.error('[GlobalErrorHandler]', {
  path: _req?.originalUrl,
  method: _req?.method,
  userId: _req?.user?.id,
  requestId: _req?.id,
  err,
});
```

FILE: server/src/controllers/paymentController.ts
LINE: 377-383
SEVERITY: HIGH
PROBLEM: Stripe error logging omits Stripe metadata (`type`, `code`, `requestId`, `payment_intent`, etc.), making payment incidents hard to reconcile.
FIX:
```ts
console.error('Stripe checkout error', {
  message: error?.message,
  type: error?.type,
  code: error?.code,
  requestId: error?.requestId,
  paymentIntent: error?.payment_intent,
});
```

FILE: server/src/controllers/paymentController.ts
LINE: 246-247, 279-287
SEVERITY: LOW
PROBLEM: `billingPeriod` input is not validated by express-validator and silently coerced to monthly for invalid values, hiding client integration errors.
FIX:
```ts
body('billingPeriod').optional().isIn(['monthly', 'yearly']);
```

FILE: server/src/services/citationControlPlane.ts
LINE: 265-273
SEVERITY: MEDIUM
PROBLEM: Visibility state lookup filters by `domain_id,user_id` and ignores `tenant_id`, which risks cross-tenant ambiguity where shared service users exist.
FIX:
```ts
WHERE domain_id = $1 AND user_id = $2 AND tenant_id = $3
```

| Severity | Count |
| CRITICAL | 1 |
| HIGH | 5 |
| MEDIUM | 6 |
| LOW | 1 |

Top 3 issues to fix immediately before production traffic:
1. `server/src/routes/datasetRoutes.ts` non-prod service-key bypass on `/visibility/record`.
2. Silent event-loss patterns in `server/src/services/citationControlPlane.ts` publish/persist pipeline.
3. Swallowed external-search failures in `server/src/services/nicheDiscoveryService.ts` causing false-negative discovery.
