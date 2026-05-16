---
name: cite-ledger-schema-builder
description: >
  Generates complete, production-ready JSON-LD structured data for any page type
  using the AiVIS Cite Ledger CITE LEDGER schema framework. Covers Organization,
  SoftwareApplication, WebPage, FAQPage, HowTo, Article, BreadcrumbList,
  Speakable, and sameAs entity disambiguation. Use this skill whenever the user
  asks to add schema markup, structured data, JSON-LD, or wants to improve how
  AI engines identify their brand or page. Also trigger when the user says their
  schema is missing, incomplete, or failing validation — or when an AEO audit
  returns a low Schema & Structured Data score. Trigger on any mention of "schema",
  "JSON-LD", "structured data", "sameAs", "knowledge panel", "entity", or
  "Wikidata" in the context of a website or brand.
---

# CITE LEDGER Schema Builder

Generates complete JSON-LD structured data that passes AiVIS Cite Ledger schema validation
and maximizes entity clarity for AI answer engines.

## Schema selection guide

| Page type      | Primary schema      | Secondary schema       |
| -------------- | ------------------- | ---------------------- |
| SaaS homepage  | SoftwareApplication | Organization, WebPage  |
| Blog / article | Article             | BreadcrumbList, Person |
| FAQ page       | FAQPage             | WebPage                |
| How-to guide   | HowTo               | Article                |
| Pricing page   | Product             | Offer                  |
| About page     | Organization        | Person                 |
| Any page       | WebPage             | Speakable              |

Always include WebPage + Speakable on every page alongside the primary type.

## Required fields by schema type

### Organization (every brand homepage)

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": "https://yourdomain.com/#organization",
  "name": "[Legal or trade name — exact, consistent across all profiles]",
  "alternateName": "[Brand name + niche + differentiator string]",
  "description": "[One sentence canonical definition]",
  "url": "https://yourdomain.com/",
  "logo": {
    "@type": "ImageObject",
    "url": "https://yourdomain.com/logo.png",
    "width": 200,
    "height": 60
  },
  "sameAs": [
    "https://www.linkedin.com/company/[slug]",
    "https://twitter.com/[handle]",
    "https://www.crunchbase.com/organization/[slug]",
    "https://en.wikipedia.org/wiki/[Article]",
    "https://www.wikidata.org/wiki/Q[number]"
  ],
  "foundingDate": "YYYY-MM-DD"
}
```

### SoftwareApplication (SaaS products)

```json
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "@id": "https://yourdomain.com/#software",
  "name": "[Product name]",
  "alternateName": "[Product name + category]",
  "description": "[What it does, who it's for, primary differentiator]",
  "applicationCategory": "BusinessApplication",
  "operatingSystem": "Web",
  "url": "https://yourdomain.com/",
  "offers": {
    "@type": "Offer",
    "price": "0",
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock"
  },
  "publisher": { "@id": "https://yourdomain.com/#organization" }
}
```

### WebPage + Speakable (every page)

```json
{
  "@type": "WebPage",
  "@id": "https://yourdomain.com/[slug]/#webpage",
  "url": "https://yourdomain.com/[slug]/",
  "name": "[Page title]",
  "description": "[Page meta description]",
  "datePublished": "YYYY-MM-DD",
  "dateModified": "YYYY-MM-DD",
  "about": { "@id": "https://yourdomain.com/#software" },
  "speakable": {
    "@type": "SpeakableSpecification",
    "cssSelector": ["#canonical-definition", "h1", ".hero-description"]
  },
  "breadcrumb": {
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://yourdomain.com/"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "[Page name]",
        "item": "https://yourdomain.com/[slug]/"
      }
    ]
  }
}
```

### FAQPage

```json
{
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "[Exact question as it appears in the H3]",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "[Complete answer — self-contained, no pronouns without antecedents]"
      }
    }
  ]
}
```

## @graph pattern (recommended — combine all schemas)

Wrap all schemas in a single `@graph` array in one `<script>` tag.
This is the highest-signal pattern for entity relationship mapping:

```json
{
  "@context": "https://schema.org",
  "@graph": [
    { ... Organization ... },
    { ... SoftwareApplication ... },
    { ... WebPage + Speakable ... },
    { ... FAQPage ... }
  ]
}
```

## sameAs entity disambiguation

The sameAs array is the primary disambiguation tool. Rules:

- Every profile listed must have matching name, description, and URL
- Mismatches between profiles cause entity drift — verify each before including
- Priority order: Wikipedia > Wikidata > LinkedIn > Crunchbase > Twitter/X > others
- If Wikidata ID exists, always include it — it feeds directly into LLM training data

## Speakable targeting

Point speakable cssSelector at the canonical entity definition block —
the first substantive paragraph that defines what the brand/product is.
This is the primary extraction target for AI answer engines.

Good speakable targets:

- `#canonical-definition` (if using ID)
- `h1 + p` (heading immediately followed by paragraph)
- `.hero-description`
- `[data-speakable]`

## Validation checklist

Before outputting schema, verify:

- [ ] No duplicate @type declarations for same entity
- [ ] All @id values are unique absolute URLs
- [ ] sameAs URLs are all live and correctly matching
- [ ] dateModified is today's date or recent
- [ ] FAQPage answers are self-contained (no "as mentioned above")
- [ ] Speakable cssSelector matches actual DOM elements on the page
- [ ] @graph used when >1 schema type on the page

## Output format

Always output:

1. Complete `<script type="application/ld+json">` block, ready to paste
2. Validation notes — any fields that need the user to fill in
3. Placement instruction — where in the `<head>` to insert it
4. Three most impactful sameAs profiles to create/verify first
