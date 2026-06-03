---
name: "Generate AiVIS Cite Ledger JSON-LD"
description: "Generate production-ready homepage JSON-LD schema blocks (SoftwareApplication, Organization, FAQPage, WebSite SearchAction) from a URL, optimized for AI citation readiness."
argument-hint: "Provide homepage URL. Optionally include: legal name, support URL, logo URL, social profiles, founding date, publish/modified dates."
agent: "AiVIS Cite Ledger Visibility Auditor"
tools: [web, read, search]
---

## Purpose

Emit four production-ready JSON-LD schema blocks that improve AI visibility and citation readiness for a homepage. Each block must be independently valid and schema.org-compliant.

## Inputs (Required vs Optional)

**Required:**

- Homepage URL (canonical)

**Optional (use to fill placeholders):**

- Legal/registered business name
- Support or contact URL
- Logo URL (must be HTTPS and >1200x628px recommended)
- Social profile URLs (Twitter, LinkedIn, GitHub, etc.)
- Founding date (ISO 8601 format: YYYY-MM-DD)
- Content publish/modify dates

## Workflow

1. **Fetch and audit the homepage** , Retrieve live HTML, inspect for brand signals, schema.org markup, and AI visibility signals (structured data, metadata, heading hierarchy).

2. **Extract evidence** , Document what you observe: title, description, branding, support contacts, social links. Mark anything not verifiable as **[PLACEHOLDER: ...]**.

3. **Build four blocks in order:**
   - **SoftwareApplication** , Describe the product/tool being promoted (if applicable). Include application category, description, offers, and ratings if available.
   - **Organization** , Represent the company/entity. Include legal name, URL, logo, contact, social profiles, founding date.
   - **FAQPage** , Provide 6–8 Q&A pairs focused on AI visibility, citation readiness, and answer engine optimization (AEO). Use questions real users ask about the topic, not marketing.
   - **WebSite with SearchAction** , Enable sitelink search box in SERP. Specify target query endpoint if searchable.

4. **Use stable `@id` values** , Base all `@id` anchors on the canonical homepage URL (e.g., `https://example.com/#organization`).

5. **Placeholder protocol** , If a required property has no verifiable value, use:
   ```json
   "property": "[PLACEHOLDER: Provide your <description here>]"
   ```
   Do NOT invent or guess values.

## Output Format

- Return each block in its own `<script type="application/ld+json">` tag.
- Ensure each block is valid JSON and passes schema.org validation.
- Use AiVIS Cite Ledger terminology (citation readiness, visibility score, CITE LEDGER) only if the homepage itself uses that language; otherwise use standard schema.org terms.
- End with a short **Validation Checklist** listing:
  - ✓ All four blocks present
  - ✓ No syntax errors (valid JSON)
  - ✓ Placeholder values clearly marked
  - ✓ Steps to test in Google Rich Results Test
  - ✓ Recommended re-audit interval (e.g., after changes to homepage text, logo, or social links)

## Example: FAQPage Intent

Your FAQ pairs should answer real questions about the topic, not promote the business. Examples:

- "What is citation readiness in AI answer systems?"
- "How do I know if my content is cited in AI-generated answers?"
- "Why does structured data matter for AI visibility?"
