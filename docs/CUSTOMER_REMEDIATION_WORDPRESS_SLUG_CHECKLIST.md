# WordPress URL Slug Checklist (Customer Remediation)

Use this checklist in every WordPress remediation ticket before publish.

## Slug Rules

- Lowercase only.
- Hyphens only (no underscores).
- 2-6 words preferred.
- Descriptive and intent-matching.
- No unnecessary date for evergreen content.

## SEO Field Alignment

- Title tag finalized.
- Meta description finalized.
- H1 aligns with title and slug.
- No keyword stuffing in title, meta, or slug.

## WordPress Settings and Page Checks

- Permalink structure follows post name or approved taxonomy pattern.
- Final slug is set in post/page editor.
- Canonical URL is correct.
- Page indexing setting is correct.

## If Slug Changed on Existing Page

- 301 redirect old URL to new URL.
- Old internal links replaced with new URL.
- Sitemap updated with final URL.
- Redirect test passes (old URL returns 301).
- Destination URL test passes (new URL returns 200).
- Canonical test passes (self-referential on final URL).

## Launch Validation

- Search Console URL inspection submitted for updated page.
- No redirect chain detected.
- No loop detected.
- No new 404 introduced.

## Required Ticket Evidence

Attach the following to the remediation ticket:

1. Before URL and after URL list.
2. Redirect test evidence.
3. Canonical test evidence.
4. Sitemap update confirmation.
5. Internal links update confirmation.

## Copy/Paste Ticket Template

- Page title:
- Old URL:
- New URL:
- Reason for slug change:
- Redirect implemented: Yes/No
- Internal links updated: Yes/No
- Canonical verified: Yes/No
- Sitemap updated: Yes/No
- Search Console submitted: Yes/No
- QA reviewer:
- Date:
