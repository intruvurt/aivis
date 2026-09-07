/**
 * Scraper Evidence Types — Evidence Pipeline Contract
 *
 * These types define the evidence pipeline architecture for AiVIS scraping.
 * Each scraped signal is wrapped in an Evidence<T> object that preserves
 * raw values, normalized values, provenance, and confidence.
 *
 * Architecture:
 *   Fetch → Preserve raw evidence → Extract → Normalize → Validate
 *   → Resolve conflicts → Classify → Score confidence → Store → Display
 *
 * Key principle: Never let an LLM or heuristic overwrite raw scraped facts.
 * Store raw values, normalized values, confidence, extraction method, and
 * source location separately.
 */
export {};
