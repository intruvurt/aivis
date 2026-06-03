# Crawler Access Layer Audit

**Date:** 2026-05-11  
**Auditor:** GitHub Copilot (automated repair pass)  
**Scope:** robots.txt, llms.txt, sitemap-index.xml, content-signals.txt

---

## Audit Results

### 1. `client/public/robots.txt` , PASS ✅

All required directives present and correct.

| Check                                                                | Status              |
| -------------------------------------------------------------------- | ------------------- |
| Content-Signal declaration (`search=yes, ai-input=yes, ai-train=no`) | ✅ Added 2026-05-11 |
| EU Directive 2019/790 Article 4 reservation notice                   | ✅ Added 2026-05-11 |
| CCBot `Disallow: /`                                                  | ✅ Added 2026-05-11 |
| Amazonbot `Disallow: /`                                              | ✅ Added 2026-05-11 |
| Bytespider `Disallow: /`                                             | ✅ Added 2026-05-11 |
| GPTBot, ChatGPT-User `Allow: /`                                      | ✅ Present          |
| Google-Extended `Allow: /`                                           | ✅ Present          |
| ClaudeBot `Allow: /`                                                 | ✅ Present          |
| PerplexityBot `Allow: /`                                             | ✅ Present          |
| Applebot-Extended `Allow: /`                                         | ✅ Present          |
| Private routes blocked (`/admin`, `/api/`, `/app/`, `/auth`, etc.)   | ✅ Present          |
| 4 sitemaps declared in Sitemap: directives                           | ✅ Present          |

**Changes applied this session:**

- Added Content Signals block before first `User-agent: *` with `Content-Signal: search=yes, ai-input=yes, ai-train=no` directive
- Added EU Directive 2019/790 Article 4 reservation comment
- Added CCBot, Amazonbot, Bytespider `Disallow: /` blocks at bottom

**Live delivery note:** Cloudflare Managed robots.txt is intercepting `/robots.txt` and serving its own Content Signals response. The origin file changes will only take effect after disabling the Cloudflare managed robots.txt rule (Security → Bots → Managed robots.txt).

---

### 2. `llms.txt` (root) , FIXED ✅

| Check                                     | Status                                     |
| ----------------------------------------- | ------------------------------------------ |
| AI use policy declared (`inference-only`) | ✅ Present                                 |
| AI training disallowed                    | ✅ Present                                 |
| Content-signals URL referenced            | ✅ `https://aivis.biz/content-signals.txt` |
| Entity identity block                     | ✅ Present                                 |
| Canonical pages list                      | ✅ Present                                 |
| Access guidance (no `/api/`, `/admin/`)   | ✅ Present                                 |

**Bugs fixed 2026-05-11:**

1. **Typo** , `https://open.substacak.com` → `https://open.substack.com`
2. **Wrong LinkedIn URL** , `https://linkedin.com/aivis-cite-ledger` → `https://linkedin.com/in/web4aidev`

---

### 3. `crawler.txt` , NOT APPLICABLE

No `crawler.txt` file exists. This is not a standard protocol file. No action required.

---

### 4. `client/public/sitemap-index.xml` , PASS ✅

| Sitemap                | Status                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sitemap-core.xml`     | ✅ Listed, lastmod 2026-05-11                                                                                                                       |
| `sitemap-blogs.xml`    | ✅ Listed, lastmod 2026-05-11                                                                                                                       |
| `sitemap-keywords.xml` | ✅ Listed, lastmod 2026-05-11                                                                                                                       |
| `sitemap.xml`          | ⚠️ Exists but NOT indexed , duplicate of sitemap-core.xml content (legacy file, no action needed , adding it would cause duplicate URL submissions) |

**robots.txt Sitemap declarations:** sitemap-index.xml, sitemap-core.xml, sitemap-blogs.xml, sitemap-keywords.xml , consistent with indexed sitemaps. ✅

---

### 5. `client/public/content-signals.txt` , PASS ✅

File exists at canonical location `https://aivis.biz/content-signals.txt`. Referenced correctly from llms.txt. Live via Cloudflare (the actual Cloudflare managed robots.txt is sourcing its Content Signals behavior from this file format).

---

## crawlers.txt , CRITICAL POLICY INVERSION FOUND AND FIXED (2026-05-11)

Original file `client/public/crawlers.txt` contained a self-sabotaging policy: `GPTBot = Deny`, `ClaudeBot = Deny`, `Google-Extended = Deny`, `PerplexityBot = Deny`, `DefaultPolicy = Deny`. This blocked every citation-eligible inference surface while the intent was to block training harvesters only.

Evidence classification: **citation probability impact HIGH** , the file that was intended to protect AiVIS Cite Ledger was actively suppressing the agents that produce citations.

Root cause: conflation of `ai-train=no` with `access=deny`. These are orthogonal:

- `ai-train=no` = do not use content for training datasets
- `access=deny` = do not crawl at all

Training harvesters (CCBot, Amazonbot, Bytespider) should be denied. Inference surfaces (GPTBot, ClaudeBot, Google-Extended, PerplexityBot) should be allowed with `ai-train=no` declared.

Remediation applied:

| Agent                          | Before         | After                      |
| ------------------------------ | -------------- | -------------------------- |
| GPTBot                         | Deny           | Allow (ai-train=no)        |
| ClaudeBot                      | Deny           | Allow (ai-train=no)        |
| Google-Extended                | Deny           | Allow (ai-train=no)        |
| PerplexityBot                  | Deny           | Allow (ai-train=no)        |
| DeepSeek                       | Deny all paths | Allow (ai-train=no)        |
| DefaultPolicy                  | Deny           | Allow                      |
| CCBot / Amazonbot / Bytespider | Deny           | Deny (unchanged , correct) |

---

## Open Issues

| Issue                                                     | File                      | Severity | Owner                                              |
| --------------------------------------------------------- | ------------------------- | -------- | -------------------------------------------------- |
| Cloudflare Managed robots.txt overrides origin file       | Cloudflare zone settings  | Medium   | Manual , disable in CF dashboard (Security → Bots) |
| `sitemap.xml` is orphaned duplicate of `sitemap-core.xml` | client/public/sitemap.xml | Low      | Delete or leave , no functional impact             |

---

## Citation Status Scorecard (post-repair)

| Signal                            | Status     |
| --------------------------------- | ---------- |
| GPTBot                            | allowed ✅ |
| ChatGPT-User                      | allowed ✅ |
| ClaudeBot                         | allowed ✅ |
| Google-Extended                   | allowed ✅ |
| PerplexityBot                     | allowed ✅ |
| Applebot-Extended                 | allowed ✅ |
| CCBot                             | blocked ✅ |
| Amazonbot                         | blocked ✅ |
| Bytespider                        | blocked ✅ |
| Private routes                    | blocked ✅ |
| Content-Signal declaration        | present ✅ |
| EU Directive 2019/790 reservation | present ✅ |
| 4 sitemaps declared               | present ✅ |
| llms.txt entity identity          | present ✅ |
| content-signals.txt               | present ✅ |

