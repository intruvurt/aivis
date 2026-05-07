# URL Slug Remediation SOP

Owner: SEO Lead

Applies to: customer audits, remediation sprints, content updates, URL migrations

Effective date: 2026-05-06

## Objective

Create clear, stable, human-readable URL slugs that improve user trust and maintain SEO hygiene without keyword stuffing.

## Policy Position

- URL slugs are a lightweight ranking factor.
- URL slugs are a high-impact clarity and trust signal for users.
- Slug optimization supports discoverability, but does not replace content quality, authority, and structure.

## Non-Negotiable Rules

1. Use lowercase only.
2. Use hyphens between words.
3. Keep slugs concise and descriptive (typically 2-6 words).
4. Avoid unnecessary dates for evergreen pages.
5. Avoid random IDs unless platform-required.
6. Do not change published slugs without redirect planning.

## Publication Workflow (New Content)

1. Draft title and H1.
2. Draft slug aligned to page intent.
3. Validate slug against this SOP.
4. Confirm no existing URL collision.
5. Final check: title, meta description, and slug are aligned.
6. Publish.
7. Verify canonical and sitemap inclusion.

## Remediation Workflow (Existing URL)

1. Build one-to-one mapping of old URL to new URL.
2. Add 301 redirect from old URL to new URL.
3. Update internal links to the new URL.
4. Update sitemap to include the new URL.
5. Validate redirect (301), destination (200), canonical, and analytics path.
6. Monitor crawl errors and traffic/ranking stability for 2-4 weeks.

## QA Checklist (Must Pass)

- Slug is lowercase.
- Slug uses hyphens.
- Slug is concise and clear.
- Slug does not contain unnecessary dates.
- Slug is intent-aligned, not keyword-stuffed.
- No redirect chains or loops.
- Canonical points to the final URL.
- Sitemap includes final URL only.

## Examples

Good:

- /url-slug-guide
- /wordpress-permalink-best-practices
- /what-is-a-url-slug

Bad:

- /article-123
- /Best_URL_Slug
- /best-seo-url-slug-keyword-ranking-hack

## Escalation Rules

Require SEO + Editorial + Engineering sign-off when a slug change affects:

- high-traffic pages
- high-backlink pages
- legal/compliance pages
- core conversion pages

## Acceptance Criteria for Customer Remediation

1. All changed slugs have 301 redirects in place.
2. No net increase in 404 errors after rollout.
3. Internal links updated to final slugs.
4. Updated pages recrawled/reindexed.
5. Monitoring notes captured in remediation ticket.
