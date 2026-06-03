# AiVIS Cite Ledger System Architecture: End-to-End Evidence-Linked Visibility Engine

**Document Version**: 1.0  
**Last Updated**: May 8, 2026  
**Scope**: Complete AiVIS Cite Ledger system architecture from user input → database → AI outputs → public ledger  
**Purpose**: Single source of truth for how the platform operates, where evidence flows, and what makes AiVIS Cite Ledger unique

---

## Part 1: USP (Unique Selling Proposition)

### The Core Insight

Most AI visibility tools show **scores without proof**.

AiVIS Cite Ledger shows **scores backed by cryptographic evidence**.

### USP Statement

> AiVIS Cite Ledger is the only AI visibility engine where every score, every finding, every recommendation is traceable back to immutable citation evidence. The CITE LEDGER makes the algorithm transparent, auditable, and provable,so you know exactly why your entity is or isn't cited.

### USP Pillars

| Pillar             | Promise                                   | Implementation                                       |
| ------------------ | ----------------------------------------- | ---------------------------------------------------- |
| **Evidence-First** | Every insight cites its source            | CITE LEDGER + cryptographic hashing                  |
| **Deterministic**  | Same input → same evidence every time     | Immutable ledger entries + unit tests                |
| **Transparent**    | You can inspect the entire citation chain | Public API routes + ledger visualization             |
| **Auditable**      | External verification possible            | SHA-256 hashing, chain integrity checks, open export |
| **Actionable**     | Scores map directly to fixes              | FIX actions backed by cite evidence                  |

---

## Part 2: System Architecture (Full Stack)

### 2.1 User Request Layer

```
INPUT FLOWS:
┌─────────────────────────────────────────────────────────────┐
│ User enters URL + optional entity name                      │
│ Example: "mywebsite.com" (brand: "MyBrand")                │
└─────────────────────────────────────────────────────────────┘
                        ↓
        POST /api/analyze { url, entity_seed? }
```

**Validation Gates**:

- Input sanitization: `sanitizeInput()` removes dangerous chars
- URL validation: `isSafeExternalUrl()` blocks private IPs, non-HTTP schemes
- Schema validation: Zod enforces typed payload shape

---

### 2.2 Authentication & Usage Enforcement Layer

```
AUTHENTICATION:
┌─────────────────────────────────────────────────────────────┐
│ authRequired middleware                                     │
│ - Validates JWT token                                       │
│ - Resolves user identity from users table                   │
│ - Maps user → tier (observer, starter, alignment, signal)  │
└─────────────────────────────────────────────────────────────┘
                        ↓
USAGE ENFORCEMENT:
┌─────────────────────────────────────────────────────────────┐
│ usageGate middleware                                        │
│ - Checks TIER_LIMITS[tier].scansPerMonth                   │
│ - Compares against usage_daily table                       │
│ - Rejects if exceeded                                       │
└─────────────────────────────────────────────────────────────┘
                        ↓
USAGE LOGGING:
┌─────────────────────────────────────────────────────────────┐
│ incrementUsage action                                       │
│ - Writes to usage_daily before scan begins                 │
│ - Hard lock (prevents race conditions)                      │
│ - Records timestamp, user_id, domain                        │
└─────────────────────────────────────────────────────────────┘
```

**Tier System** (canonical in `shared/types.ts`):

```
observer     → 3 scans/mo  → free models only (OpenRouter)
starter      → 15 scans/mo → GPT-5 Nano + Claude Haiku
alignment    → 60 scans/mo → triple-check (GPT → Claude → Grok)
signal       → 200 scans/mo→ full inference + SERP integration
scorefix     → 1-time bulk → remediation engine
```

---

### 2.3 Evidence Collection Pipeline (Parallel)

```
STAGE 4: ENTITY EXTRACTION
┌─────────────────────────────────────────────────────────────┐
│ scraper.ts (Puppeteer)                                     │
│ - Fetch target URL                                          │
│ - Parse HTML, extract structured entities                   │
│ - Build entity signal graph (brand, product, topic)        │
└─────────────────────────────────────────────────────────────┘
                        ↓
STAGE 5: PARALLEL SIGNAL LAYER (Fork , all run concurrently)
┌──────────────────────────────────────────────────────────────────┐
│ 1. citationTester.ts    → Core truth engine                     │
│    Query AI models for citation presence                        │
│    Record citation_tests table                                  │
│                                                                 │
│ 2. webSearch.ts         → Validation layer                      │
│    DDG + Bing HTML scrape                                       │
│    Cross-check AI findings                                      │
│                                                                 │
│ 3. aiProviders.ts       → Inference layer                       │
│    Multi-model reasoning (tier-dependent)                       │
│    Cache results in analysis_cache                              │
│                                                                 │
│ 4. mentionTracker.ts    → Social proof layer                    │
│    19 free external sources                                     │
│    (Reddit, HN, GitHub, etc.)                                   │
│                                                                 │
│ 5. serpService.ts       → SERP signals (Alignment+ only)        │
│    SerpAPI integration                                          │
│    Entity clarity + authority scores                            │
└──────────────────────────────────────────────────────────────────┘
                        ↓
STAGE 6: CITATION RESOLUTION GATE (Join , all results merge)
┌─────────────────────────────────────────────────────────────┐
│ Every claim must satisfy: Citation-backed OR Explicitly Gap │
│                                                             │
│ For each AI model response:                               │
│   - Extract claims (entities, assertions)                 │
│   - Match against web results or SERP signals            │
│   - If found: Record citation with source                │
│   - If not found: Mark as "uncited" + flag as gap        │
│                                                           │
│ Hard constraint: No fabricated visibility claims         │
└─────────────────────────────────────────────────────────────┘
```

**Tier-Based Model Routing**:

```
Observer (free):
  OpenRouter → free models → 6-model fallback chain

Starter/Alignment:
  GPT-5 Nano (primary) → Claude Haiku 4.5 (fallback)

Signal (advanced):
  GPT-5 Mini → Claude Sonnet 4.6 → Grok 4.1 Fast (triple-check)
  Peer validation stage + score adjustment
```

---

### 2.4 Ledger Persistence (Immutable)

```
STAGE 7: LEDGER COMMIT (Immutable)
┌──────────────────────────────────────────────────────────────────┐
│ citeLedgerService.ts → createAuditEvidenceEntry()               │
│                                                                  │
│ For EVERY citation signal:                                      │
│   1. Raw evidence → SHA-256 hash (raw_evidence_hash)           │
│   2. Previous ledger hash + raw hash → new ledger hash         │
│      ledger_hash = SHA-256(previous_hash + raw_evidence_hash) │
│   3. Write immutable row to audit_evidence_entries:           │
│      - id (UUID)                                               │
│      - url, audit_id                                           │
│      - source_type (html_crawl, json_ld, og_tags, etc.)      │
│      - raw_evidence (original extracted text)                 │
│      - raw_evidence_hash (SHA-256)                           │
│      - extracted_signal (interpretation)                      │
│      - confidence_score (0.0-1.0)                            │
│      - ledger_hash (cryptographic chain link)                │
│      - created_at (immutable timestamp)                       │
│                                                                 │
│ Hash-lock result: No post-write mutation permitted            │
│ Assigns scan_id (foreign key) for all downstream traces      │
└──────────────────────────────────────────────────────────────────┘
                        ↓
STAGE 8: REGISTRY DERIVATION (Read-Only)
┌──────────────────────────────────────────────────────────────────┐
│ Compute cite_registry_patterns & visibility_registry from      │
│ committed ledger entries ONLY                                  │
│                                                                 │
│ No external input may mutate registry values:                 │
│   - Visibility score = sum(confidence_scores of relevant cites)│
│   - Authority score = avg(confidence_scores from schema cites) │
│   - Entity clarity = count(unique_entities_mentioned)         │
│   - Citation readiness = machine-readable completeness score  │
│                                                                 │
│ If ledger is empty → all scores are 0 (hard guard)           │
└──────────────────────────────────────────────────────────────────┘
```

**Ledger Table Schema** (Postgres):

```sql
audit_evidence_entries
  ├─ id (UUID, primary key)
  ├─ url (target URL)
  ├─ audit_id (foreign key to audits)
  ├─ source_type (enum: html_crawl, json_ld, og_tags, ai_extraction, etc.)
  ├─ source_metadata (JSONB: timestamps, selectors, model names)
  ├─ raw_evidence (immutable text , SHA-256 hashed)
  ├─ raw_evidence_hash (VARCHAR 64)
  ├─ extracted_signal (interpretation of raw evidence)
  ├─ confidence_score (DECIMAL 0.0-1.0)
  ├─ interpretation (connection to findings)
  ├─ ledger_hash (SHA-256 chain link , UNIQUE)
  ├─ previous_hash (prior entry hash for chain)
  ├─ created_at (immutable timestamp)
  └─ entity_refs (JSONB array: linked entities)
```

---

### 2.5 Response Assembly & Client Delivery

```
STAGE 9: RESPONSE ASSEMBLY
┌──────────────────────────────────────────────────────────────────┐
│ Assemble structured JSON response:                              │
│                                                                  │
│ {                                                               │
│   "url": "...",                                                 │
│   "visibility_score": 75,  ← from registry                     │
│   "cites_count": 12,       ← ledger row count                 │
│   "cite_ledger": {         ← machine-readable evidence block   │
│     "page": "https://...",                                      │
│     "timestamp": "2026-05-08T...",                             │
│     "cites": [             ← cite entries from ledger          │
│       {                                                         │
│         "id": "ev_...",                                        │
│         "source": "json_ld",                                   │
│         "raw_evidence": "...",                                 │
│         "extracted_signal": "...",                            │
│         "confidence": 0.95                                     │
│       }                                                         │
│     ],                                                          │
│     "scores": {            ← derived from registry             │
│       "crawl": 85,                                             │
│       "semantic": 78,                                          │
│       "authority": 72,                                         │
│       "machine_readability": 88                               │
│     }                                                           │
│   },                                                            │
│   "findings": [            ← issues + recommendations          │
│     {                                                           │
│       "category": "schema",                                     │
│       "severity": "high",                                       │
│       "description": "Missing Organization JSON-LD",          │
│       "cite_ids": ["ev_...", "ev_..."],  ← backed by cites   │
│       "recommended_fixes": [...]                              │
│     }                                                           │
│   ],                                                            │
│   "scan_id": "...",        ← traceability root                │
│   "execution_metadata": {                                      │
│     "model_count": 3,                                          │
│     "triple_check_enabled": true,                            │
│     "duration_ms": 4200                                       │
│   }                                                             │
│ }                                                               │
│                                                                 │
│ Cache result in analysis_cache keyed by normalized URL        │
└──────────────────────────────────────────────────────────────────┘
```

---

## Part 3: Client-Side Meta Injection & CITE LEDGER Display

### 3.1 React SPA Meta Layer

Every route in the React SPA client uses the `usePageMeta` hook to inject metadata **after client-side rendering**:

```tsx
// Example: /what-is-entity-resolution page
import { usePageMeta } from "@hooks/usePageMeta";
import { useCiteLedgerStream } from "@hooks/useCiteLedgerStream";

export function WhatIsEntityResolutionPage() {
  const { data, citeLedger } = useFetchPageData("entity-resolution");

  // Inject per-route metadata
  usePageMeta({
    title: "What Is Entity Resolution | AiVIS Cite Ledger",
    description: "How AiVIS Cite Ledger identifies and links entities across queries...",
    path: "/what-is-entity-resolution",
    structuredData: {
      "@type": "WebPage",
      "@context": "https://schema.org",
      name: "What Is Entity Resolution",
      // ... more schema
    },
    ogImage: "https://aivis.biz/og-entity-resolution.png",
    ogTitle: "What Is Entity Resolution | AiVIS Cite Ledger",
  });

  // Stream cite ledger for this page
  useCiteLedgerStream("audit-id-here");

  return (
    <article>
      <h1>What Is Entity Resolution</h1>
      <p>Entity resolution is the process...</p>
    </article>
  );
}
```

### 3.2 usePageMeta Hook (DOM Injection)

```typescript
// client/src/hooks/usePageMeta.ts
export function usePageMeta({
  title,
  description,
  path,
  structuredData,
  ogImage,
  citeLedger,
}) {
  useEffect(() => {
    // 1. Set document title
    document.title = buildDocumentTitle(title);

    // 2. Set meta description
    setMeta("description", description);

    // 3. Set canonical URL
    const canonicalUrl = path
      ? `https://aivis.biz${path}`
      : "https://aivis.biz/";
    setCanonical(canonicalUrl);

    // 4. Set Open Graph tags
    setMeta("og:title", title, true);
    setMeta("og:description", description, true);
    setMeta("og:image", ogImage, true);
    setMeta("og:url", canonicalUrl, true);

    // 5. Set Twitter Card tags
    setMeta("twitter:title", title);
    setMeta("twitter:description", description);
    setMeta("twitter:image", ogImage);

    // 6. Inject JSON-LD structured data
    if (structuredData) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.textContent = JSON.stringify(structuredData);
      document.head.appendChild(script);
    }

    // 7. Inject cite-ledger block
    if (citeLedger) {
      const citeLedgerScript = document.createElement("script");
      citeLedgerScript.id = "cite-ledger";
      citeLedgerScript.type = "application/json";
      citeLedgerScript.textContent = JSON.stringify(citeLedger, null, 2);
      document.head.appendChild(citeLedgerScript);
    }
  }, [title, description, path, structuredData, ogImage, citeLedger]);
}
```

### 3.3 CITE LEDGER Stream (WebSocket)

Real-time citation evidence flows from backend → frontend via WebSocket:

```typescript
// client/src/hooks/useCiteLedgerStream.ts
export function useCiteLedgerStream(auditId: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const { addCite, setScores } = useCiteLedgerStore();

  useEffect(() => {
    const wsUrl = `wss://${location.host}/api/stream/audit/${auditId}`;
    wsRef.current = new WebSocket(wsUrl);

    wsRef.current.onmessage = (event) => {
      const message = JSON.parse(event.data);

      if (message.type === "cite:add") {
        // Validate and add cite entry to store
        addCite(message.payload); // CiteEntry object
      }

      if (message.type === "score:update") {
        // Update visibility scores with cite references
        setScores(message.payload);
      }
    };

    return () => wsRef.current?.close();
  }, [auditId, addCite, setScores]);
}
```

**Cite Entry Structure** (streamed in real-time):

```typescript
interface CiteEntry {
  id: string; // ev_...
  url: string; // Target URL
  source_type: string; // json_ld, html_crawl, og_tags, ai_extraction
  raw_evidence: string; // Original extracted text (immutable)
  raw_evidence_hash: string; // SHA-256 of raw evidence
  extracted_signal: string; // What the evidence means
  confidence_score: number; // 0.0-1.0
  interpretation: string; // How it connects to findings
  ledger_hash: string; // Cryptographic chain link
  created_at: number; // Immutable timestamp
}
```

### 3.4 CITE LEDGER Store (Zustand)

Client-side state model where every UI element derives from cites:

```typescript
// client/src/store/citeLedgerStore.ts
export const useCiteLedgerStore = create<UIState>((set) => ({
  // Primary source: all cite entries
  cites: {} as Record<string, CiteEntry>,

  // Scores with cite references
  scoreRefs: {
    crawl: [], // cite IDs backing crawl score
    semantic: [], // cite IDs backing semantic score
    authority: [], // cite IDs backing authority score
  },
  scoresComputed: {
    crawl: 0,
    semantic: 0,
    authority: 0,
    visibility: 0, // aggregate
  },

  // Issues backed by cites
  issues: [] as Array<{
    id: string;
    citeRefs: string[]; // Hard constraint: no cites → rejected
    severity: "critical" | "high" | "medium" | "low";
    category: string;
  }>,

  // Fixes backed by cites
  fixes: [] as Array<{
    id: string;
    citeRefs: string[]; // Hard constraint: no cites → rejected
    patch: string;
    targetPath: string;
  }>,

  // Actions
  addCite: (cite) => {
    // Central entry point for all evidence
  },
  addIssue: (issue) => {
    // Reject if issue.citeRefs is empty
  },
  addFix: (fix) => {
    // Reject if fix.citeRefs is empty
  },
}));
```

**Store Invariant**:

> No issue, score, or fix may exist without cite references. If it has no backing evidence, it is deleted.

---

## Part 4: Data Model (Postgres)

### Core Tables

| Table                    | Purpose                                | Owned By           |
| ------------------------ | -------------------------------------- | ------------------ |
| `users`                  | User identity, tier, verification      | AuthService        |
| `audits`                 | Scan metadata (URL, user, timestamp)   | AnalysisService    |
| `audit_evidence_entries` | **Immutable cite ledger**              | CiteLedgerService  |
| `citation_tests`         | AI model citation queries              | CitationTester     |
| `citation_results`       | Citations found by each model          | CitationTester     |
| `analysis_cache`         | Cached audit responses                 | CacheService       |
| `visibility_registry`    | Derived scores (read-only from ledger) | RegistryService    |
| `entity_registry`        | Linked entities + domains              | EntityService      |
| `mentions`               | Social mentions (Reddit, HN, etc.)     | MentionTracker     |
| `competitor_tracking`    | Competitor visibility snapshots        | CompetitorsService |
| `usage_daily`            | Rate limit tracking                    | UsageGate          |
| `job_queue_log`          | Async job audit trail                  | QueueService       |

---

## Part 5: API Routes (Public Ledger Access)

### Authenticated Routes (User-scoped)

```
GET  /api/cite-ledger/audit/:auditId
     Returns all cite entries for an audit run

GET  /api/cite-ledger/entity/:entityId/summary
     Returns cite ledger summary across all runs for an entity

GET  /api/cite-ledger/entity/:entityId/jobs
     Returns recent job history for an entity
```

### Streaming Routes (Real-time)

```
WebSocket /api/stream/audit/:auditId
     Streams cite:add, score:update, issue:add, fix:add events in real-time
     Used by useCiteLedgerStream hook
```

### Public Routes (No Auth)

```
GET  /api/health
     System status (ledger size, entry count, avg confidence)

GET  /api/pricing
     Tier definitions with scan limits
```

---

## Part 6: How the USP Works in Practice

### Example: User audits "example.com"

```
1. USER ACTION
   POST /api/analyze { url: "example.com" }

2. AUTHENTICATION
   JWT decoded → user_id resolved
   Tier = "alignment" (60 scans/month)

3. USAGE CHECK
   Scans used this month: 15/60 ✓ (within limit)
   incrementUsage → writes usage_daily entry

4. EVIDENCE COLLECTION (PARALLEL)
   - citationTester queries 3 AI models:
     "Is example.com cited for queries about their domain?"
     Model 1 (GPT-5 Nano): "Yes, found in 5 results"
     Model 2 (Claude Haiku): "Yes, found in 3 results"
     → Agreement: HIGH confidence

   - webSearch validates:
     DDG + Bing search for brand mentions
     → Found in 12 SERP results

   - mentionTracker checks:
     Reddit discussions: 8 mentions
     HN comments: 2 mentions
     → Social proof: MODERATE

5. LEDGER COMMIT (immutable evidence)
   For each citation signal:
     raw_evidence_hash = SHA-256("found in DDG result #1")
     ledger_hash = SHA-256(prev_hash + raw_evidence_hash)
     Write audit_evidence_entry:
       id: "ev_a1b2c3d4e5f6g7h8"
       source_type: "serp_result"
       raw_evidence: "Found in DDG search result for 'example.com seo'"
       confidence_score: 0.95
       created_at: 1715168000000

   Total entries written: 12 cites (3 from models + 5 from web + 4 from mentions)

6. REGISTRY DERIVATION (computed from ledger only)
   visibility_score = (avg confidence across all 12 cites) * 100
                    = (0.95 + 0.88 + 0.92 + 0.85 + ...) / 12
                    = 89 / 100

7. RESPONSE SENT TO CLIENT
   {
     "visibility_score": 89,
     "cites_count": 12,
     "cite_ledger": {
       "page": "https://example.com",
       "cites": [
         {
           "id": "ev_a1b2c3d4e5f6g7h8",
           "source": "serp_result",
           "raw_evidence": "Found in DDG search result...",
           "confidence": 0.95
         },
         ... (11 more)
       ],
       "scores": {
         "crawl": 85,
         "semantic": 88,
         "authority": 92
       }
     }
   }

8. CLIENT RENDERS RESULT
   usePageMeta injects Organization schema
   useCiteLedgerStream populates cite store
   UI displays:
     "AiVIS Cite Ledger found 12 citations of example.com"
     "Confidence: 89/100"
     "Evidence:" [expandable ledger entries]
     "Gaps:" [what's missing]
     "Fixes:" [backed by cites, not guesses]

9. USER TRUSTS THE SCORE
   Because they can:
   - Inspect every cite (raw evidence + confidence)
   - Verify the chain (ledger hashes)
   - Reproduce the analysis (deterministic inputs)
   - Take action knowing the "why"
```

---

## Part 7: Security & Integrity

### Immutability Guarantees

1. **Ledger entries**: Write-once, never mutable
   - Append-only table
   - No DELETE or UPDATE on ledger rows
   - Hash chains prevent insertion attacks

2. **Server authority**: Client cannot override ledger
   - All cites written server-side only
   - Client receives read-only copies
   - Zustand store is UI projection, not truth

3. **Cryptographic proof**: Every entry is hashable
   - raw_evidence_hash = SHA-256(raw_evidence)
   - ledger_hash = SHA-256(previous_hash + raw_evidence_hash)
   - Chain integrity checkable by auditor

### Rate Limiting

- `usageGate` enforces tier limits at request time
- `usage_daily` table prevents race conditions
- Observer tier: 3 scans/month (free, lowest cost)
- Signal tier: 200 scans/month (premium)

### Data Privacy

- User IDs isolated per workspace
- Shared audits encrypted in transit (HTTPS + CSP)
- Public shares require explicit opt-in + shareId token

---

## Part 8: How AiVIS Cite Ledger Wins

| Competitor      | Their Model                 | AiVIS Cite Ledger Model                    | Advantage    |
| --------------- | --------------------------- | ------------------------------ | ------------ |
| Semrush         | "Trust our black-box score" | Every cite is provable         | Transparency |
| Ahrefs          | "Domain rating is..."       | CITE LEDGER shows why          | Auditability |
| Otterly         | "AI mentioned you here"     | Evidence + confidence + chain  | Proof        |
| Manual tracking | Spreadsheet updates         | Real-time streaming + ledger   | Scale        |
| ChatGPT         | "I don't know"              | Query-specific + deterministic | Evidence     |

---

## Conclusion

AiVIS Cite Ledger is not a dashboard. It is a **deterministic evidence engine** that turns AI visibility into something provable, auditable, and actionable.

Every part of the system flows toward one goal: **Make the invisible visible, and make the visible verifiable.**

The CITE LEDGER is the beating heart. Everything else,schema injection, meta tags, scoring algorithms, API routes,exists to serve the ledger's mission.

