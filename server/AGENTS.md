1. INPUT VALIDATION
   - sanitizeInput()
   - isSafeExternalUrl()
   - Zod validation

2. AUTHENTICATION
   - authRequired
   - resolve user identity + tier

3. USAGE ENFORCEMENT
   - usageGate
   - incrementUsage (pre-execution lock)

4. ENTITY EXTRACTION
   - scraper.ts
   - buildEntityProfile() — deterministic niche/topic; filters marketing taglines from headings;
     brand resolved via og:site_name → JSON-LD Organization → hostname stem
   - build entity graph

5. PARALLEL SIGNAL LAYER (FORK)
   MUST RUN CONCURRENTLY:
   - citationTester (CORE TRUTH ENGINE)
     Flow: fetchWebSearchResults(Bing scrape) → LLM scores real pages 0-100 rubric
     → parseScorePagesFromResponse → check brand/domain in top-scored pages
     NOT a simulation; all model paths receive real retrieved web pages
   - webSearch (DDG + Bing HTML)
   - duckDuckGoSearch (instant graph)
   - aiProviders (multi-model inference)
   - mentionTracker (external validation)
   - serpService (Alignment+ only)

6. CITATION RESOLUTION GATE
   - every AI claim must be:
     a) citation-backed OR
     b) labeled "uncited"
   - uncited claims are downgraded

7. LEDGER COMMIT (IMMUTABLE)
   - write citation records
   - assign scan_id
   - hash lock result

8. REGISTRY DERIVATION (READ-ONLY)
   - compute metrics ONLY from ledger
   - never accept external input mutation

9. RESPONSE ASSEMBLY
   - structured output
   - include traceability metadata
