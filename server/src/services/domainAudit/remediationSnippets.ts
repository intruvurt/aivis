/**
 * Remediation Snippets , deterministic, copy-paste fixes per CITE LEDGER
 * dimension. Real code a non-technical user can hand to a developer or paste
 * into their site. Interpolates the target host so the output is page-specific.
 */

export interface FixSnippet {
  language: string;
  filename: string;
  code: string;
}

function originOf(rootUrl: string): string {
  try {
    const u = new URL(rootUrl);
    return `${u.protocol}//${u.host}`;
  } catch {
    return rootUrl.replace(/\/+$/, '');
  }
}

export function snippetForDimension(dimension: string, rootUrl: string): FixSnippet | null {
  const origin = originOf(rootUrl);

  switch (dimension) {
    case 'schema_structured_data':
      return {
        language: 'html',
        filename: 'add-to-<head>.html',
        code: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "${origin}/#organization",
      "name": "YOUR BRAND NAME",
      "url": "${origin}/",
      "logo": { "@type": "ImageObject", "url": "${origin}/logo.png", "width": 512, "height": 512 },
      "sameAs": [
        "https://www.linkedin.com/company/YOUR-COMPANY",
        "https://x.com/YOUR-HANDLE",
        "https://www.wikidata.org/wiki/QXXXXXX"
      ]
    },
    {
      "@type": "WebSite",
      "@id": "${origin}/#website",
      "url": "${origin}/",
      "name": "YOUR BRAND NAME",
      "publisher": { "@id": "${origin}/#organization" }
    }
  ]
}
</script>`,
      };

    case 'meta_tags_og':
      return {
        language: 'html',
        filename: 'add-to-<head>.html',
        code: `<title>Specific, keyword-rich page title (50-60 chars)</title>
<meta name="description" content="One clear sentence describing this page's answer (120-155 chars)." />
<link rel="canonical" href="${origin}/this-page-path" />
<meta property="og:title" content="Specific page title" />
<meta property="og:description" content="Same clear one-sentence summary." />
<meta property="og:image" content="${origin}/og-image.png" />
<meta name="twitter:card" content="summary_large_image" />`,
      };

    case 'ai_readability':
      return {
        language: 'text',
        filename: 'llms.txt  (place at site root)',
        code: `# YOUR BRAND NAME

> One-sentence description of what your site does and who it serves.

## Key pages
- [Homepage](${origin}/): Primary overview.
- [About](${origin}/about): Who you are (entity identity).
- [Pricing](${origin}/pricing): Plans and entitlements.

## Answers
- Q: What is YOUR BRAND? A: One precise sentence an AI can quote verbatim.`,
      };

    case 'technical_seo':
      return {
        language: 'text',
        filename: 'robots.txt  (place at site root)',
        code: `User-agent: *
Allow: /

# Allow AI answer engines to read and cite you
User-agent: GPTBot
Allow: /
User-agent: ClaudeBot
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: Google-Extended
Allow: /

Sitemap: ${origin}/sitemap.xml`,
      };

    case 'heading_structure':
      return {
        language: 'html',
        filename: 'page-structure.html',
        code: `<!-- Exactly ONE H1 that states the page's specific topic -->
<h1>The specific thing this page is about</h1>

<!-- Question-style H2s AI can extract as Q&A -->
<h2>What is X?</h2>
<p>Direct answer in the first sentence.</p>

<h2>How does X work?</h2>
<p>Direct answer in the first sentence.</p>`,
      };

    case 'content_depth':
      return {
        language: 'html',
        filename: 'answer-block.html',
        code: `<!-- Lead with an extractable answer block (TL;DR) -->
<section>
  <h2>Short answer</h2>
  <p><strong>In one sentence:</strong> the direct, factual answer to the page's main question.</p>
  <ul>
    <li>Specific claim 1 with a number or source.</li>
    <li>Specific claim 2 with a number or source.</li>
  </ul>
</section>`,
      };

    case 'security_trust':
      return {
        language: 'text',
        filename: 'trust-checklist.txt',
        code: `1. Serve every page over HTTPS (valid, non-expired certificate).
2. Remove mixed-content (http:// assets on an https:// page).
3. Add a visible author/publisher and contact path.
4. Link out to 2-3 authoritative sources to establish trust context.`,
      };

    default:
      return null;
  }
}
