# AiVIS Citation Hit Detection System (Deterministic Spec)

## Objective

Detect whether a tracked entity, domain, URL, or brand appears inside AI-generated answers across ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews.

The detection path is deterministic and evidence-backed:

1. Generate deterministic query packs.
2. Execute controlled probes.
3. Parse answer responses.
4. Detect citation presence.
5. Detect entity mention without citation.
6. Compute deterministic confidence.
7. Persist immutable evidence.
8. Feed growth analytics and trend monitoring.
9. Trigger velocity scoring.
10. Project results to customer-facing views.

## Canonical Topology

```text
Tracked Entity
  -> Query Pack Generator
  -> Probe Scheduler
  -> Execution Workers
  -> Provider Response
  -> Citation Detection Engine
  -> Evidence Normalizer
  -> Citation Ledger (append-only)
  -> Analytics + Drift
  -> Dashboard Projection
```

## Data Contracts (Supabase)

Required tables:

- `citation_probe_jobs`
- `citation_probe_results`
- `citation_hits`
- `citation_velocity_daily`

Each layer must preserve reproducibility by storing raw input/output, parser version, timestamps, and deterministic hashes.

## Deterministic Detection Rules

Detection is rule-based (no model-judged classification).

- **Citation hit:** entity mention AND matched cited URL/domain.
- **Mention-only:** entity alias found but no source attribution.
- **Competitor dominance:** competitors found while tracked entity is absent.

## Query Classes

- Direct brand queries.
- Intent queries.
- Comparative queries.
- Long-tail AI behavior queries.

## Confidence Formula

```python
confidence = (
    alias_match_score * 0.40 +
    domain_match_score * 0.40 +
    position_score * 0.20
)
```

## TypeScript Detection Service (reference implementation)

```ts
export function detectCitationHit(input: {
  rawResponse: string;
  aliases: string[];
  domains: string[];
  competitors: string[];
}) {
  const normalized = normalize(input.rawResponse);

  const urls = extractUrls(normalized);
  const extractedDomains = extractDomains(urls);

  const aliasMatches = input.aliases.filter((alias) =>
    normalized.includes(alias.toLowerCase())
  );

  const domainMatches = input.domains.filter((domain) =>
    extractedDomains.includes(domain)
  );

  const mentioned = aliasMatches.length > 0;
  const cited = mentioned && domainMatches.length > 0;

  const confidence = computeConfidence({ aliasMatches, domainMatches });

  return {
    mentioned,
    cited,
    confidence,
    aliasMatches,
    domainMatches,
  };
}
```

## Provider Notes

- **Perplexity:** preferred early-provider due to structured citations.
- **Gemini:** extract answer text + citation/source cards where available.
- **Claude:** mention-first posture due to citation inconsistency.
- **ChatGPT:** browser automation path required; no public citation probe API.

## Security Rules

Never expose provider sessions, cookies, or automation credentials.

Isolate queue/session/execution context per workspace.

Apply rate limits, randomized delays, concurrency caps, retry backoff, and session rotation.

## Delivery Phases

1. **MVP:** Perplexity + Gemini + deterministic parser + velocity + immutable ledger.
2. **Expansion:** ChatGPT automation + displacement + drift forecasting + alerts.
3. **Autonomy:** remediation orchestration + closed-loop citation growth.

## Alignment With Platform Truth

This specification is subordinate to the repository constitution in `AGENTS.md` and must remain consistent with:

- ledger as source of truth
- registry as derived-only
- scan lifecycle traceability (`scan_id`)
- deterministic, auditable evidence outputs
