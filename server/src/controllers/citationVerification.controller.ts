import type { Request, Response } from 'express';
import { verifyCitation, verifyCitationBatch, type CitationVerificationInput } from '../services/citationVerifier.js';
import { allowedCitationLevels } from '../services/policyKernel.js';

const MAX_CLAIM_LEN = 2000;
const MAX_URL_LEN   = 2000;
const MAX_EXCERPT_LEN = 3000;
const MAX_BATCH = 10;

function isValidUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** POST /api/citations/verify */
export async function verifyCitationHandler(req: Request, res: Response): Promise<void> {
  const { claim, cited_url, ai_excerpt, levels, ledger_id, audit_id } = req.body ?? {};

  if (typeof claim !== 'string' || claim.trim().length < 10) {
    res.status(400).json({ error: 'claim must be a non-empty string (min 10 chars)' });
    return;
  }
  if (typeof cited_url !== 'string' || !isValidUrl(cited_url)) {
    res.status(400).json({ error: 'cited_url must be a valid http/https URL' });
    return;
  }
  if (typeof ai_excerpt !== 'undefined' && typeof ai_excerpt !== 'string') {
    res.status(400).json({ error: 'ai_excerpt must be a string when provided' });
    return;
  }

  const userId: string | undefined = (req as any).user?.id;
  const tier: string = (req as any).user?.tier ?? 'observer';

  const requestedLevels: Array<1 | 2 | 3 | 4> = Array.isArray(levels)
    ? (levels as number[]).filter(l => [1, 2, 3, 4].includes(l)).map(l => l as 1 | 2 | 3 | 4)
    : [1, 2, 3, 4];
  const finalLevels = allowedCitationLevels(requestedLevels, { tier });

  if (finalLevels.length === 0) {
    res.status(403).json({
      error: 'None of the requested verification levels are available on your plan',
      code: 'FEATURE_LOCKED',
      requestedLevels,
      requiredTier: requestedLevels.some(l => l === 4) ? 'signal' : 'alignment',
      upgradeUrl: `${process.env.PRICING_URL ?? 'https://aivis.biz/pricing'}`,
    });
    return;
  }

  try {
    const result = await verifyCitation({
      claim: claim.trim().slice(0, MAX_CLAIM_LEN),
      cited_url: cited_url.trim().slice(0, MAX_URL_LEN),
      ai_excerpt: ai_excerpt ? ai_excerpt.slice(0, MAX_EXCERPT_LEN) : undefined,
      levels: finalLevels,
      ledger_id: typeof ledger_id === 'string' ? ledger_id : undefined,
      audit_id:  typeof audit_id  === 'string' ? audit_id  : undefined,
      user_id: userId,
      trace_id: res.locals.traceId ?? undefined,
    });

    res.json({ success: true, result });
  } catch (err) {
    console.error('[CitationVerification] verify error:', err);
    res.status(500).json({ error: 'Citation verification failed', details: (err as Error)?.message });
  }
}

/** POST /api/citations/verify-batch */
export async function verifyCitationBatchHandler(req: Request, res: Response): Promise<void> {
  const { citations, levels } = req.body ?? {};

  if (!Array.isArray(citations) || citations.length === 0) {
    res.status(400).json({ error: 'citations must be a non-empty array' });
    return;
  }
  if (citations.length > MAX_BATCH) {
    res.status(400).json({ error: `Maximum ${MAX_BATCH} citations per batch request` });
    return;
  }

  const userId: string | undefined = (req as any).user?.id;
  const tier: string = (req as any).user?.tier ?? 'observer';

  const requestedLevels: Array<1 | 2 | 3 | 4> = Array.isArray(levels)
    ? (levels as number[]).filter(l => [1, 2, 3, 4].includes(l)).map(l => l as 1 | 2 | 3 | 4)
    : [1, 2, 3, 4];
  const finalLevels = allowedCitationLevels(requestedLevels, { tier });

  if (finalLevels.length === 0) {
    res.status(403).json({
      error: 'None of the requested verification levels are available on your plan',
      code: 'FEATURE_LOCKED',
      requestedLevels,
      requiredTier: requestedLevels.some(l => l === 4) ? 'signal' : 'alignment',
      upgradeUrl: `${process.env.PRICING_URL ?? 'https://aivis.biz/pricing'}`,
    });
    return;
  }

  // Build and validate inputs
  const inputs: CitationVerificationInput[] = [];
  for (let i = 0; i < citations.length; i++) {
    const c = citations[i];
    if (typeof c?.claim !== 'string' || c.claim.trim().length < 10) {
      res.status(400).json({ error: `citations[${i}].claim must be a string (min 10 chars)` });
      return;
    }
    if (typeof c?.cited_url !== 'string' || !isValidUrl(c.cited_url)) {
      res.status(400).json({ error: `citations[${i}].cited_url must be a valid http/https URL` });
      return;
    }
    inputs.push({
      claim: c.claim.trim().slice(0, MAX_CLAIM_LEN),
      cited_url: c.cited_url.trim().slice(0, MAX_URL_LEN),
      ai_excerpt: typeof c.ai_excerpt === 'string' ? c.ai_excerpt.slice(0, MAX_EXCERPT_LEN) : undefined,
      levels: finalLevels,
      ledger_id: typeof c.ledger_id === 'string' ? c.ledger_id : undefined,
      audit_id:  typeof c.audit_id  === 'string' ? c.audit_id  : undefined,
      user_id: userId,
      trace_id: res.locals.traceId ?? undefined,
    });
  }

  try {
    const summary = await verifyCitationBatch(inputs, 3);
    res.json({ success: true, summary });
  } catch (err) {
    console.error('[CitationVerification] batch error:', err);
    res.status(500).json({ error: 'Batch verification failed', details: (err as Error)?.message });
  }
}
