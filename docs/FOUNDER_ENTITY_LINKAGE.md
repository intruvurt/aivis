# Founder Entity Linkage , AI Visibility & Brand Authority

## Problem

When AI systems parse AiVIS Cite Ledger, they extract the Organization schema but have no discoverable pathway to verify the human founder's identity or find validated social proof.

The Blogger profile (https://www.blogger.com/profile/08826677236640256910) and Indie Hackers profile (https://www.indiehackers.com/AiVIS Cite Ledger_biz) are canonical brand authority signals , they directly link back to AiVIS Cite Ledger, provide context on the founder's mission, and carry platform-native trust.

**Without schema linkage, AI systems cannot connect these verified profiles to the organization.**

---

## Solution

Updated schema to include explicit founder Person entity with `sameAs` links to verified profiles.

### Changes Made

**1. Expanded Founder Person Schema**

- Added `FOUNDER_ID` constant: `https://aivis.biz/#founder-ryan-mason`
- Created reusable `buildFounderPersonSchema()` function
- Added `jobTitle`, `@id`, and `sameAs` array with verified profile URLs

**2. Organization Schema Updates**

```javascript
founder: {
  '@type': 'Person',
  '@id': FOUNDER_ID,
  name: 'Ryan Mason',
  jobTitle: 'Founder & Technical Lead',
  sameAs: [
    'https://www.blogger.com/profile/08826677236640256910',
    'https://www.indiehackers.com/AiVIS Cite Ledger_biz',
    'https://x.com/aivis_biz',
    'https://www.linkedin.com/in/web4aidev',
    'https://github.com/dobleduche',
    'https://bsky.app/profile/intruvurt.bsky.social',
  ],
}
```

**3. Organization sameAs Enhanced**
Added both founder profile URLs to Organization-level `sameAs` for dual-path discoverability:

- Direct via `Organization.sameAs`
- Via `Organization.founder.sameAs`

**4. Schema Registry Normalized**
All micro-graphs now reference canonical entity constants, ensuring consistent entity anchoring across homepage + static routes.

---

## Impact on AI Visibility

### Before

- AI system parses Organization: `name: 'AiVIS Cite Ledger'`
- No linked founder identity
- No pathway to social validation
- Citation probability: lower authority score

### After

- AI system parses Organization → Founder Person entity
- Can crawl verified Blogger profile → links back to AiVIS Cite Ledger
- Can crawl Indie Hackers profile → product description + founder bio
- Entity resolution succeeds across multiple platforms
- Citation probability: higher authority and trust signals

---

## Test Coverage

**Unit Tests** (5 assertions in `src/lib/seoSchema.test.ts`):

1. ✓ Founder profiles in Organization sameAs
2. ✓ Founder Person schema with verified links
3. ✓ Blogger + Indie Hackers in founder sameAs
4. ✓ Proper founder ID anchoring
5. ✓ Canonical entity IDs consistent

**Status**: All 10 schema tests passing

```
✓ src/lib/seoSchema.test.ts (5 tests)
✓ src/homepage/homepage.schema.test.ts (3 tests)
✓ src/seo/schemaRegistry.test.ts (2 tests)
```

---

## How AI Systems Use This

1. **Entity Extraction**: Parser identifies `Organization` → `founder` → `Person` with `@id`
2. **Profile Resolution**: Crawls `sameAs` URLs to find verified profiles
3. **Trust Signals**: Blogger + Indie Hackers presence increases entity authenticity score
4. **Citation Assembly**: When citing AiVIS Cite Ledger, can now attribute to Ryan Mason with verified identity
5. **Knowledge Graph**: Links Person → Organization → SoftwareApplication for complete entity hierarchy

---

## Next Steps

1. **Verification**: Run live crawl to confirm AI systems can reach linked profiles
2. **Entity Resolution Test**: Create audit for "Ryan Mason" to verify multi-platform discoverability
3. **Extended Person Schema**: Add Person to homepage JSON-LD (currently embedded in Organization)
4. **Profile Sync**: Ensure Blogger + Indie Hackers profiles link back to aivis.biz in visible copy (already done ✓)

---

## Reference

**Files Modified**:

- `client/src/lib/seoSchema.ts` , Added `FOUNDER_ID` constant and person builders
- `client/src/lib/seoSchema.test.ts` , Added 5 founder linkage tests
- `client/vitest.schema.config.ts` , Added seoSchema tests to test runner

**Schema Constants**:

- `ORGANIZATION_ID`: `https://aivis.biz/#organization`
- `FOUNDER_ID`: `https://aivis.biz/#founder-ryan-mason`
- `SOFTWARE_APPLICATION_ID`: `https://aivis.biz/#software-application`
- `WEBSITE_ID`: `https://aivis.biz/#website`

