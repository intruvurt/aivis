# Product Schema & Ecommerce Structure Dimension

⚠️ **STATUS: BETA / EXPERIMENTAL**
- **Launch Date**: June 8, 2026
- **Target GA**: Q3 2026 (September 30, 2026)
- **Availability**: Starter tier and above (during beta)
- **Feature Flag**: `ECOMMERCE_SCHEMA_VALIDATION`
- **Feedback**: Report issues and suggestions via [feedback form]

---

## Overview

The **Product Schema & Ecommerce Structure** dimension (conditional, 8th dimension) audits how well ecommerce sites structure product data for AI shopping queries, recommendation engines, and comparison platforms.

**Why it matters for AI citation:**
- Shopping queries (ChatGPT, Google Shopping AI, Perplexity) require structured product data to retrieve, compare, and recommend products
- Schema.org/Product is the standard AI models expect to find product identity, pricing, availability, and credibility signals
- Missing or incomplete product schema causes AI to skip your products even if they rank #1 on Google

## Applicability

This dimension is **conditional** and only scored for ecommerce sites. Detection is based on:
- Domain keywords (shop, store, cart, checkout, product, buy)
- Page signals (Add to Cart, price symbols, stock status, product images)
- Presence of Schema.org/Product or similar structures

Non-ecommerce sites score 100% on this dimension (not applicable).

## Scoring Framework

Total Score: **0–100**

### Components (weighted):

1. **Product Schema Presence** (30%)
   - Detection of Schema.org/Product @type on product pages
   - Proper nesting and parent-child relationships
   - URL consistency with landing page

2. **Pricing & Availability Completeness** (25%)
   - Offer object structure with price and priceCurrency
   - Availability signals (InStock, OutOfStock, BackOrder, etc.)
   - Multi-currency support if applicable
   - Price validation (numeric, reasonable ranges)

3. **Review & Rating Signals** (20%)
   - aggregateRating presence with ratingValue and ratingCount
   - Individual review objects with author, datePublished, reviewRating
   - Review recency and reviewer verification signals
   - Rating count sufficient for credibility (min. 5+ reviews recommended)

4. **Product Identifier Consistency** (15%)
   - SKU (internal product ID) presence and uniqueness
   - GTIN/UPC (global trade identification) for cross-platform matching
   - Consistent identifiers across all platforms
   - Variant SKU tracking for multi-option products

5. **Catalog Structure & Coherence** (10%)
   - Breadcrumb schema for navigation hierarchy
   - Category linkage and parent product relationships
   - Product variant schema (size, color, material)
   - Internal linking consistency

## Grading Scale

| Score | Grade | Interpretation |
|-------|-------|-----------------|
| 80–100 | A | Comprehensive product schema; AI can reliably extract and cite products |
| 65–79 | B | Core product data present; missing secondary signals (reviews, variants) |
| 50–64 | C | Partial product schema; critical gaps in pricing or availability |
| 0–49 | D | Minimal or missing product schema; AI cannot identify or trust products |

## BRAG Evidence IDs (Examples)

### A-Grade Findings (Positive)

- **BRAG-EC-001**: Product schema detected with complete pricing, availability, and review data across all product pages
- **BRAG-EC-002**: Product SKU/GTIN identifiers present and consistent—enables cross-platform product matching
- **BRAG-EC-003**: Aggregate rating includes review count and dates—AI assesses recency and credibility

### D-Grade Findings (Critical)

- **EC-PROD-001**: No Product schema on ecommerce page
  - Evidence: No Schema.org/Product structured data found
  - Impact: AI cannot extract product identity, price, or availability
  - Fix: Add Schema.org/Product JSON-LD with @type, name, url, image, sku, offers, aggregateRating

- **EC-STRUCT-002**: Product missing offers/pricing
  - Evidence: No "offers" object in product schema
  - Impact: AI cannot determine price or availability for comparison
  - Fix: Add offers array with @type:Offer, price, priceCurrency, availability

- **EC-STRUCT-003**: Offer missing price value
  - Evidence: Offer object exists but "price" field is empty or null
  - Impact: Shopping AI cannot include your product in price comparisons
  - Fix: Ensure numeric price and priceCurrency in every offer

- **EC-STRUCT-004**: Offer missing availability information
  - Evidence: Offer lacks "availability" property
  - Impact: AI assumes uncertain stock status; lower recommendation priority
  - Fix: Use Schema.org ItemAvailability enum (InStock, OutOfStock, BackOrder, PreOrder)

### C-Grade Findings (Medium)

- **EC-STRUCT-005**: Product missing image URLs
  - Evidence: No image array in schema
  - Impact: AI cannot generate rich product previews
  - Fix: Add image array with absolute URLs to high-quality product photos

- **EC-SEM-001**: Product lacks SKU or GTIN
  - Evidence: No sku or gtin property
  - Impact: AI cannot track product across platforms or detect duplicates
  - Fix: Add internal sku (internal ID) or gtin (global UPC/EAN)

- **EC-SEM-002**: Missing aggregateRating
  - Evidence: No review or rating data
  - Impact: AI has no credibility signals; lower rank in recommendations
  - Fix: Add aggregateRating with ratingValue (1–5) and ratingCount

- **EC-SEM-003**: Rating present but no individual reviews
  - Evidence: aggregateRating exists but review array is missing
  - Impact: AI cannot assess review date recency or trustworthiness
  - Fix: Populate review array with individual Review objects

## Remediation Priority

### Tier 1 (Critical) — Do First
- Add Schema.org/Product to all product pages
- Implement offers with price, priceCurrency, availability

**Estimated impact:** +25–35 points
**Timeline:** 2–4 weeks (depends on catalog size and CMS)

### Tier 2 (High) — Do Next
- Add/fix availability signals
- Implement aggregateRating and review data
- Add product images to schema

**Estimated impact:** +15–20 points
**Timeline:** 2–3 weeks

### Tier 3 (Medium) — Do After Core
- Add SKU/GTIN identifiers
- Expand product descriptions
- Implement breadcrumb schema

**Estimated impact:** +10–15 points
**Timeline:** 1–2 weeks

## Implementation Examples

### Minimal Product Schema (Grade D → C)

```json
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Wireless Headphones XL",
  "url": "https://example.com/products/xl-headphones",
  "image": "https://example.com/images/xl-headphones.jpg",
  "offers": {
    "@type": "Offer",
    "price": "99.99",
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock"
  }
}
```

### Complete Product Schema (Grade A)

```json
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Wireless Headphones XL",
  "url": "https://example.com/products/xl-headphones",
  "image": [
    "https://example.com/images/xl-headphones.jpg",
    "https://example.com/images/xl-headphones-side.jpg"
  ],
  "description": "Premium wireless headphones with active noise cancellation, 30-hour battery life, and premium sound quality.",
  "sku": "WH-XL-001",
  "gtin": "0012345678905",
  "offers": {
    "@type": "Offer",
    "price": "99.99",
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock",
    "url": "https://example.com/products/xl-headphones?add=true"
  },
  "aggregateRating": {
    "@type": "AggregateRating",
    "ratingValue": "4.6",
    "ratingCount": "247",
    "reviewCount": "247"
  },
  "review": [
    {
      "@type": "Review",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": "5"
      },
      "author": {
        "@type": "Person",
        "name": "Sarah M."
      },
      "datePublished": "2026-05-15",
      "reviewBody": "Excellent sound quality and comfort. Worth the investment."
    }
  ],
  "hasVariant": [
    {
      "@type": "ProductModel",
      "name": "XL-Black",
      "sku": "WH-XL-BLK"
    },
    {
      "@type": "ProductModel",
      "name": "XL-Silver",
      "sku": "WH-XL-SLV"
    }
  ]
}
```

## Testing & Validation

### Google Rich Results Test
- Paste product URL into [Google Rich Results Test](https://search.google.com/test/rich-results)
- Verify Schema.org/Product is detected and validated
- Check for warnings about missing recommended fields

### AiVIS Product Schema Validator
- Run `/audit?url=yourproductpage.com&source=ecommerce`
- Review BRAG findings for each product
- Check "Product Schema & Ecommerce Structure" dimension score

### Schema.org Validation
- Use [schema.org validator](https://validator.schema.org/)
- Verify all required properties are present
- Check type constraints and property ranges

## Impact on AI Visibility

### Shopping Queries
- ChatGPT product recommendations
- Google Shopping AI
- Perplexity product comparison
- Amazon/Retailer marketplace discovery

### Visibility Improvement Timeline
- **Week 1–2**: No visible change (indexing delay)
- **Week 3–4**: Shopping AI begins retrieving product data
- **Month 2**: Increased appearance in product recommendations
- **Month 3+**: Measurable lift in shopping query traffic

### Expected Results (with complete fixes)
- +20–40% increase in AI shopping query traffic
- Higher rank in product recommendations (vs. competitors)
- More frequent inclusion in price comparisons and reviews
- Better product variant visibility

## Common Mistakes

1. **Price without currency**: `"price": "99.99"` (missing priceCurrency)
   - **Fix**: Add `"priceCurrency": "USD"`

2. **Availability as string**: `"availability": "In Stock"`
   - **Fix**: Use Schema.org URL: `"availability": "https://schema.org/InStock"`

3. **Rating without count**: `"ratingValue": "4.5"` (no ratingCount)
   - **Fix**: Add `"ratingCount": "247"`

4. **Offer array with single item**: Array of 1 offer element
   - **Fix**: Use single Offer object unless truly multiple offers (variants, sellers)

5. **Stale review data**: Reviews with dates >2 years old
   - **Fix**: Update review datePublished regularly; remove very old reviews

## FAQ

**Q: Do I need GTIN if I have SKU?**
A: SKU is sufficient for internal tracking. GTIN enables cross-retailer product matching (recommended for marketplaces).

**Q: What review count is "enough"?**
A: AI considers ratings more trustworthy with 10+ reviews. 5+ is baseline; fewer may reduce recommendation rank.

**Q: Can I auto-generate product schema?**
A: Yes. CMS plugins (Wix, Shopify, WooCommerce) offer schema auto-generation. Review for accuracy before publishing.

**Q: How often should I update prices/availability?**
A: Daily is ideal for real-time accuracy. AI caches schema; stale prices hurt trust. Update on each price change.

**Q: Does variant schema impact SEO?**
A: Not directly, but it helps AI systems (shopping, recommendation engines) properly surface variants.
