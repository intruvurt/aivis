/**
 * Express security middleware for AiVIS Cite Ledger.
 *
 * Usage in server.ts:
 *   import { applySecurityMiddleware } from './middleware/securityMiddleware.js';
 *   applySecurityMiddleware(app);
 */

import type { Express, Request, Response, NextFunction } from "express";
import helmet from "helmet";
import crypto from "crypto";
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import DOMPurify from "dompurify";
import { z } from "zod";
import { readFile } from "fs/promises";

/* ─────────────────────────────────────────────────────────────
 * DOMPurify (safe lazy init, deterministic fallback)
 * ───────────────────────────────────────────────────────────── */
let purify: any = null;

async function initDOMPurify() {
  if (purify) return purify;

  try {
    const { parseHTML } = await import("linkedom");
    const { window } = parseHTML(
      "<!doctype html><html><head></head><body></body></html>",
    );

    purify = DOMPurify(window as any);
  } catch {
    purify = DOMPurify;
  }

  return purify;
}

void initDOMPurify();

/* ─────────────────────────────────────────────────────────────
 * Core Middleware
 * ───────────────────────────────────────────────────────────── */
export function applySecurityMiddleware(app: Express): void {
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  /* ── CSP + nonce layer ───────────────────────────────────── */
  app.use((req: Request, res: Response, next: NextFunction) => {
    const nonce = crypto.randomUUID();
    res.locals.nonce = nonce;

    const csp = [
      "default-src 'self'",
      // 'unsafe-eval' removed: nonce + strict-dynamic is sufficient for the API surface.
      // Client SPA is served from Cloudflare Pages which has its own CSP in _headers.
      `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'nonce-${nonce}' https: https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms https://static.cloudflareinsights.com https://challenges.cloudflare.com https://recaptcha.google.com https://www.google.com https://*.sentry.io https://app.posthog.com`,
      `script-src-elem 'self' 'unsafe-inline' 'nonce-${nonce}' https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms https://static.cloudflareinsights.com https://challenges.cloudflare.com https://js.stripe.com https://*.sentry.io https://app.posthog.com`,
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "img-src 'self' data: https:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://fonts.gstatic.com",
      "connect-src 'self' https: wss: https://aivis.biz https://www.aivis.biz https://api.aivis.biz https://*.sentry.io https://api.stripe.com https://checkout.stripe.com https://www.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://tagmanager.google.com https://challenges.cloudflare.com https://cloudflareinsights.com https://static.cloudflareinsights.com https://*.cloudflare.com https://*.clarity.ms https://c.bing.com https://app.posthog.com https://us.i.posthog.com https://us-assets.i.posthog.com https://*.posthog.com",
      "worker-src 'self'",
      "font-src 'self' data: https: https://fonts.gstatic.com",
      "form-action 'self'",
      "frame-src 'self' https: https://www.google.com https://recaptcha.google.com https://js.stripe.com",
    ];

    const enforcedCspValue = [...csp, "upgrade-insecure-requests"].join("; ");
    const reportOnlyCspValue = csp.join("; ");
    res.setHeader("Content-Security-Policy", enforcedCspValue);
    // Browsers ignore upgrade-insecure-requests in report-only policies and log
    // a console warning, so keep the telemetry policy aligned minus that directive.
    res.setHeader("Content-Security-Policy-Report-Only", reportOnlyCspValue);
    next();
  });

  /* ── Security headers ─────────────────────────────────────── */
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()",
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader(
      "Strict-Transport-Security",
      // Aligned with Cloudflare Pages _headers: 2-year max-age (63072000s).
      "max-age=63072000; includeSubDomains; preload",
    );
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });

  /* ── X-Robots unified rule engine (single pass, no overwrite risk) ───── */
  app.use((req, res, next) => {
    const p = req.path.toLowerCase();

    let header = "noindex, nofollow, noimageindex, noai, nositelinkssearchbox";

    const isPublicReport =
      p.startsWith("/reports/public/") ||
      p.startsWith("/report/public/") ||
      p.startsWith("/s/");

    const isIndexableDocs =
      p.startsWith("/blogs") ||
      p.startsWith("/methodology") ||
      p.startsWith("/guide") ||
      p.startsWith("/api-docs");

    if (isPublicReport || isIndexableDocs) {
      header =
        "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";
    }

    res.setHeader("X-Robots-Tag", header);
    next();
  });
}

/* ─────────────────────────────────────────────────────────────
 * HTML rendering + AI density mode
 * ───────────────────────────────────────────────────────────── */
function requestWantsMarkdown(req?: Request) {
  return /text\/markdown/.test(req?.headers?.accept || "");
}

function requestWantsAIDensity(req?: Request) {
  return /gptbot|claudebot|perplexitybot|anthropic-ai/i.test(
    req?.get("user-agent") || "",
  );
}

function sanitizeAI(html: string) {
  const $ = cheerio.load(html);

  $("script, style, noscript, iframe, form, nav, footer, aside").remove();
  $("[class*='ad-'], [id*='ad-']").remove();

  let main = $("main").first();
  if (!main.length) main = $("article").first();
  if (!main.length) main = $("body");

  const h1 = main.find("h1").first();

  if (h1.length) {
    const p = h1.nextAll("p").first();
    const words = p.text().trim().split(/\s+/).length;

    if (!p.text() || words < 40) {
      h1.after(`
        <section data-ai-summary="true">
          <p>
            This page contains structured information including definitions, specifications, and pricing where applicable.
          </p>
        </section>
      `);
    }
  }

  const head = $("head").html() || "";
  const body = main.html() || $("body").html() || "";

  return `<!doctype html><html><head>${head}</head><body><main>${body}</main></body></html>`;
}

function injectNonce(html: string, nonce: string) {
  return html.replace(/<script(\s|>)/gi, `<script nonce="${nonce}"$1`);
}

// ── Server-side JSON-LD for marketing pages ───────────────────
// React injects JSON-LD via react-helmet-async (client-side only).
// AI crawlers and bots receive the bare SPA shell and therefore see
// no structured data. This map supplies canonical JSON-LD for the
// pages most likely to be crawled for citation and knowledge graph
// extraction. Keyed by normalised pathname (leading slash stripped).

const BASE_URL = "https://aivis.biz";
const ORG_ID = `${BASE_URL}/#organization`;
const SOFT_ID = `${BASE_URL}/#software-application`;

const _orgBlock = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": ORG_ID,
  "name": "AiVIS Cite Ledger",
  "url": BASE_URL,
  "logo": `${BASE_URL}/logo.png`,
  "description": "AI citation readiness auditing platform that measures how answer engines interpret, trust, and cite a website, returning a 0-100 CITE LEDGER score with BRAG evidence-linked findings.",
  "sameAs": [
    BASE_URL,
    "https://twitter.com/aivis_biz",
    "https://linkedin.com/company/aivis-cite-ledger",
    "https://github.com/dobleduche",
    "https://www.tiktok.com/@aivis_citeledger",
    "https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit",
    "https://dev.to/aivisbiz",
    "https://www.indiehackers.com/AiVIS_biz",
  ],
};

const _softBlock = {
  "@context": "https://schema.org",
  "@type": ["SoftwareApplication", "WebApplication"],
  "@id": SOFT_ID,
  "name": "AiVIS Cite Ledger",
  "url": BASE_URL,
  "applicationCategory": "BusinessApplication",
  "operatingSystem": "Web",
  "description": "Evidence-backed AI citation readiness audit. Scores citation readiness across ten scoring families (avs-v3): Schema & Structured Data, Entity & Heading Signals, Authority & E-E-A-T, Meta Tags & Open Graph, Content Depth, Crawlability & Bot Access, Renderability & Page Speed, Citation Signal Quality, Indexability & Link Graph, Security & Trust Signals.",
  "publisher": { "@id": ORG_ID },
  "offers": {
    "@type": "AggregateOffer",
    "lowPrice": "0",
    "highPrice": "999",
    "priceCurrency": "USD",
    "offerCount": "5",
  },
};

const MARKETING_PAGE_SCHEMA: Record<string, object[]> = {
  "": [_orgBlock, _softBlock],
  "methodology": [
    _orgBlock,
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      "name": "AiVIS Cite Ledger Scoring Methodology",
      "url": `${BASE_URL}/methodology`,
      "description": "Ten-family (avs-v3) scoring framework used by AiVIS Cite Ledger to measure AI citation readiness. Families: Schema & Structured Data (18%), Entity & Heading Signals (14%), Authority & E-E-A-T (12%), Meta Tags & Open Graph (10%), Content Depth (10%), Crawlability & Bot Access (8%), Renderability & Page Speed (8%), Citation Signal Quality (8%), Indexability & Link Graph (6%), Security & Trust Signals (6%).",
      "publisher": { "@id": ORG_ID },
      "about": { "@id": SOFT_ID },
    },
  ],
  "about-aivis": [_orgBlock, _softBlock],
  "pricing": [_orgBlock, _softBlock],
  "scan": [_orgBlock],
};

function isBotRequest(req?: Request): boolean {
  if (!req) return false;
  return /bot|crawler|spider|gptbot|chatgpt-user|claudebot|ccbot|perplexity|googlebot|bingbot/i.test(
    String(req.get("user-agent") || ""),
  );
}

function injectMarketingJsonLd(html: string, reqPath: string): string {
  const key = reqPath.replace(/^\/+/, "").replace(/\/+$/, "").split("?")[0];
  const schemas = MARKETING_PAGE_SCHEMA[key];
  if (!schemas?.length) return html;
  const blocks = schemas
    .map((s) => `<script type="application/ld+json">${JSON.stringify(s)}</script>`)
    .join("\n  ");
  return html.replace("</head>", `  ${blocks}\n</head>`);
}

export async function sendHtmlWithNonce(
  res: Response,
  htmlPath: string,
  req?: Request,
): Promise<void> {
  const nonce = res.locals.nonce || "";
  let html = await readFile(htmlPath, "utf-8");

  html = injectNonce(html, nonce);

  // Inject canonical JSON-LD for bots on marketing pages so structured
  // data is visible without JavaScript execution.
  if (isBotRequest(req)) {
    html = injectMarketingJsonLd(html, req?.path ?? "");
  }

  if (requestWantsAIDensity(req)) {
    html = sanitizeAI(html);
  }

  if (requestWantsMarkdown(req)) {
    const $ = cheerio.load(html);

    const text = $("body").text().replace(/\s+/g, " ").trim();

    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.send(`# Page\n\n${text}`);
    return;
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
}

/* ─────────────────────────────────────────────────────────────
 * Sanitizer
 * ───────────────────────────────────────────────────────────── */
export function sanitizeHtmlServer(input: string): string {
  if (purify?.sanitize) {
    return purify.sanitize(input, {
      FORBID_TAGS: ["script", "iframe", "object", "embed"],
      FORBID_ATTR: ["onerror", "onload", "onclick"],
    });
  }

  return String(input).replace(/<[^>]+>/g, "");
}

/* ─────────────────────────────────────────────────────────────
 * SSRF protection
 * ───────────────────────────────────────────────────────────── */
export function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) return false;

    const h = url.hostname
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "");
    const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h);
    const isIpv6 = h.includes(":");

    if (h.length === 0) return false;
    if (
      h.endsWith(".internal") ||
      h.endsWith(".localhost") ||
      h.endsWith(".localdomain")
    )
      return false;
    if (
      h === "metadata.google.internal" ||
      h.endsWith(".metadata.google.internal")
    )
      return false;

    return !(
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h.endsWith(".local") ||
      /^0\./.test(h) ||
      /^10\./.test(h) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
      /^127\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^198\.(1[89])\./.test(h) ||
      /^224\./.test(h) ||
      /^25[0-5]\./.test(h) ||
      (isIpv6 &&
        (h === "::" ||
          h.startsWith("fc") ||
          h.startsWith("fd") ||
          h.startsWith("fe80:") ||
          h.startsWith("::ffff:127.") ||
          h.startsWith("::ffff:10.") ||
          h.startsWith("::ffff:192.168.") ||
          /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(h))) ||
      (isIpv4 && h.split(".").some((octet) => Number(octet) > 255))
    );
  } catch {
    return false;
  }
}

/* ─────────────────────────────────────────────────────────────
 * Zod schemas
 * ───────────────────────────────────────────────────────────── */
export const profileUpdateSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().optional(),
  website: z.string().url().optional().nullable(),
  bio: z.string().max(5000).optional().nullable(),
});

export const analyzeRequestSchema = z.object({
  url: z.string().url().max(2000),
  pageCount: z.number().int().min(1).max(50).optional(),
});

export const feedbackSchema = z.object({
  message: z.string().min(1).max(10000),
  category: z.enum(["bug", "feature", "other"]),
  email: z.string().email().optional(),
});
