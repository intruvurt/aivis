/**
 * Smoke Tests , Scan Pipeline
 * Covers: initiate, poll, validate score/dimensions/findings/BRAG evidence
 * Tier: Observer (free) + Starter (paid)
 * All tests hit real Railway-backed endpoints.
 */

import { strict as assert } from 'assert'
import {
  CONFIG, req, getSessionToken, assertStatus, assertField,
  assertRange, assertNoLeak, pollUntil, log, runSuite, sleep,
} from '../lib/harness'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ScanInitResponse {
  scanId: string
  status: 'queued' | 'processing' | 'complete' | 'failed'
  url: string
  tier: string
  scansRemaining: number
}

interface ScanResult {
  scanId: string
  url: string
  status: 'complete' | 'failed'
  compositeScore: number
  grade: string
  dimensions: {
    schema_structured_data: { score: number; grade: string }
    content_depth:          { score: number; grade: string }
    technical_trust:        { score: number; grade: string }
    meta_og:                { score: number; grade: string }
    ai_readability:         { score: number; grade: string }
    heading_structure:      { score: number; grade: string }
    security_trust:         { score: number; grade: string }
  }
  findings: Finding[]
  citeLedger: CiteLedgerEntry[]
  elapsedMs: number
  tier: string
  scansRemaining: number
}

interface Finding {
  id: string
  category: string
  severity: 'critical' | 'high' | 'medium' | 'low' | 'pass'
  claim: string
  evidenceId?: string
  scoreImpact: number
  fixRecommendation?: string
}

interface CiteLedgerEntry {
  bragId: string
  type: string
  value: string
  verified: boolean
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function initiateScan(url: string, token: string): Promise<ScanInitResponse> {
  const res = await req<ScanInitResponse>('/api/scan', {
    method: 'POST',
    body: { url },
    token,
    timeoutMs: CONFIG.timeouts.api,
  })
  assertStatus(res, 202, 'Scan initiation')
  assertField(res.body, 'scanId', 'Scan init')
  return res.body
}

async function pollScanResult(scanId: string, token: string): Promise<ScanResult> {
  return pollUntil(
    async () => {
      const res = await req<ScanResult>(`/api/scan/${scanId}`, {
        token,
        timeoutMs: CONFIG.timeouts.api,
      })
      assertStatus(res, 200, `Poll scan ${scanId}`)
      return res.body
    },
    (result) => result.status === 'complete' || result.status === 'failed',
    { timeoutMs: CONFIG.timeouts.scan, label: `scan:${scanId}` }
  )
}

// ─── Test Cases ───────────────────────────────────────────────────────────────

export async function runScanSmoke(): Promise<void> {
  const token = await getSessionToken()

  await runSuite('Scan Pipeline', {

    // ── Basic scan initiation
    'scan:initiate returns 202 with scanId': async () => {
      const res = await req<ScanInitResponse>('/api/scan', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        token,
      })
      assertStatus(res, 202, 'Scan initiation')
      assertField(res.body, 'scanId', 'Response body')
      assertField(res.body, 'scansRemaining', 'Response body')
      assert.ok(res.body.scanId.length > 0, 'scanId is empty string')
      log('SCAN', `Initiated scan ${res.body.scanId} , scansRemaining: ${res.body.scansRemaining}`)
    },

    // ── Full scan completes and returns valid score
    'scan:complete returns score 0–100 within 90s': async () => {
      const init = await initiateScan(CONFIG.testUrl, token)
      const result = await pollScanResult(init.scanId, token)

      assert.equal(result.status, 'complete', `Scan failed: ${JSON.stringify(result)}`)
      assertRange(result.compositeScore, 0, 100, 'compositeScore')
      assert.ok(result.grade, 'Missing grade')
      log('SCAN', `Score: ${result.compositeScore} (${result.grade}) in ${result.elapsedMs}ms`)
    },

    // ── All 7 dimensions present with scores
    'scan:dimensions all 7 present with 0–100 scores': async () => {
      const init = await initiateScan(CONFIG.testUrl, token)
      const result = await pollScanResult(init.scanId, token)

      const requiredDimensions = [
        'schema_structured_data',
        'content_depth',
        'technical_trust',
        'meta_og',
        'ai_readability',
        'heading_structure',
        'security_trust',
      ] as const

      for (const dim of requiredDimensions) {
        assert.ok(result.dimensions[dim], `Missing dimension: ${dim}`)
        assertRange(result.dimensions[dim].score, 0, 100, dim)
        assert.ok(result.dimensions[dim].grade, `Missing grade for ${dim}`)
      }
    },

    // ── Findings have BRAG evidence IDs
    'scan:findings have evidenceId (BRAG) on non-pass items': async () => {
      const init = await initiateScan(CONFIG.testUrl, token)
      const result = await pollScanResult(init.scanId, token)

      const nonPassFindings = result.findings.filter(f => f.severity !== 'pass')
      assert.ok(nonPassFindings.length > 0, 'No non-pass findings , expected at least some')

      const withEvidence = nonPassFindings.filter(f => f.evidenceId)
      const ratio = withEvidence.length / nonPassFindings.length

      // BRAG requirement: ≥ 80% of non-pass findings must have evidence
      assert.ok(ratio >= 0.8,
        `Only ${Math.round(ratio * 100)}% of findings have evidenceId , BRAG requires ≥80%`
      )
      log('SCAN', `Evidence coverage: ${withEvidence.length}/${nonPassFindings.length} findings`)
    },

    // ── CITE LEDGER block present in results
    'scan:cite-ledger block present in result': async () => {
      const init = await initiateScan(CONFIG.testUrl, token)
      const result = await pollScanResult(init.scanId, token)

      assert.ok(Array.isArray(result.citeLedger), 'citeLedger missing or not an array')
      assert.ok(result.citeLedger.length > 0, 'citeLedger is empty , expected entries')

      for (const entry of result.citeLedger.slice(0, 3)) {
        assert.ok(entry.bragId, `citeLedger entry missing bragId: ${JSON.stringify(entry)}`)
        assert.ok(entry.type, `citeLedger entry missing type`)
      }
    },

    // ── Rate limit enforcement: observer can't exceed 3 scans/month
    'scan:rate-limit returns 429 when quota exhausted': async () => {
      // This test requires a fresh observer-tier test account with 0 scans remaining
      // If running against a seeded test account , confirm scansRemaining = 0 first
      const statusRes = await req<{ scansRemaining: number }>('/api/user/quota', { token })
      assertStatus(statusRes, 200, 'Quota check')

      if (statusRes.body.scansRemaining > 0) {
        log('SCAN', `Skipping rate limit test , ${statusRes.body.scansRemaining} scans remaining`)
        return
      }

      const res = await req('/api/scan', {
        method: 'POST',
        body: { url: CONFIG.testUrl },
        token,
      })
      assertStatus(res, 429, 'Rate limit enforcement')
      assert.ok(
        (res.body as any).upgradeUrl,
        '429 response missing upgradeUrl , users need to know next step'
      )
    },

    // ── Scan result doesn't leak secrets or internal IDs
    'scan:response contains no leaked secrets': async () => {
      const init = await initiateScan(CONFIG.testUrl, token)
      const result = await pollScanResult(init.scanId, token)

      assertNoLeak(result, [
        process.env.AIVIS_TEST_PASSWORD ?? '',
        process.env.STRIPE_TEST_SECRET ?? '',
        'sk_test_',
        'sk_live_',
        'DATABASE_URL',
        'REDIS_URL',
      ].filter(Boolean))
    },

    // ── Low-signal URL scores lower than high-signal URL
    'scan:scoring is directionally correct across URLs': async () => {
      // Scan aivis.biz (high signal) vs example.com (low signal)
      const highInit = await initiateScan(CONFIG.testUrl, token)
      const highResult = await pollScanResult(highInit.scanId, token)

      await sleep(2000) // space out requests

      const lowInit = await initiateScan(CONFIG.lowScoreUrl, token)
      const lowResult = await pollScanResult(lowInit.scanId, token)

      assert.ok(
        highResult.compositeScore > lowResult.compositeScore,
        `Expected ${CONFIG.testUrl} (${highResult.compositeScore}) > ${CONFIG.lowScoreUrl} (${lowResult.compositeScore})`
      )
      log('SCAN', `Directionality: ${CONFIG.testUrl}=${highResult.compositeScore} vs ${CONFIG.lowScoreUrl}=${lowResult.compositeScore}`)
    },

    // ── Rescan of same URL is idempotent in structure
    'scan:rescan of same URL returns consistent dimension set': async () => {
      const scan1Init = await initiateScan(CONFIG.testUrl, token)
      const scan1 = await pollScanResult(scan1Init.scanId, token)

      await sleep(3000)

      const scan2Init = await initiateScan(CONFIG.testUrl, token)
      const scan2 = await pollScanResult(scan2Init.scanId, token)

      const dims1 = Object.keys(scan1.dimensions).sort()
      const dims2 = Object.keys(scan2.dimensions).sort()
      assert.deepEqual(dims1, dims2, 'Dimension keys changed between scans')

      // Score delta should be within 10 points (page didn't change between scans)
      const delta = Math.abs(scan1.compositeScore - scan2.compositeScore)
      assert.ok(delta <= 10, `Score drifted ${delta} points between identical scans , check LLM variance`)
      log('SCAN', `Score consistency: scan1=${scan1.compositeScore} scan2=${scan2.compositeScore} delta=${delta}`)
    },
  })
}
