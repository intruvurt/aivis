/**
 * Drop-in Express security middleware for AiVIS.biz.
 *
 * Usage in server.ts:
 *   import { applySecurityMiddleware } from './middleware/securityMiddleware.js';
 *   applySecurityMiddleware(app);        // BEFORE any route registration
 */

import type { Express, Request, Response, NextFunction } from "express";
import helmet from "helmet";
import crypto from "crypto";
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import DOMPurify from "dompurify";
import { z } from "zod";

/* ────────────────────────────────────────────────────────────────────────────
 * Server-side DOMPurify instance (JSDOM-backed, lazy-loaded)
 * Lazy-load to avoid ES module conflicts at startup
 * ──────────────────────────────────────────────────────────────────────────── */
let purify: any = null;

async function initDOMPurify() {
  if (purify) return purify;

  try {
    const { parseHTML } = await import("linkedom");
    const { window } = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    purify = DOMPurify(window as any);
    return purify;
  } catch (err) {
    console.warn(
      "[DOMPurify] Failed to initialize linkedom, using in-memory fallback:",
      (err as any)?.message,
    );
    // Fallback: assign module-level purify so sanitizeHtmlServer doesn't crash on null
    purify = DOMPurify;
    return purify;
  }
}

// Pre-initialize asynchronously after a short delay to avoid blocking startup
let purifyReady = false;
setTimeout(() => {
  initDOMPurify()
    .then(() => {
      purifyReady = true;
    })
    .catch(() => {
      purifyReady = true; // Mark ready even if failed, fallback will be used
    });
}, 100);

/* ────────────────────────────────────────────────────────────────────────────
 * applySecurityMiddleware - call once before any route registration
 * ──────────────────────────────────────────────────────────────────────────── */
export function applySecurityMiddleware(app: Express): void {
  /* ── Body-size limits - handled by server.ts route-specific parsers ──── */

  /* ── Helmet (CSP disabled here - set manually below) ─────────────────── */
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      // Allow cross-origin reads for CORS-enabled API endpoints.
      // CORP: same-origin (Helmet default) would block cross-origin API responses
      // even when Access-Control-Allow-Origin grants access.
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  /* ── Per-request CSP nonce + Content-Security-Policy header ──────────── */
  /* Strict nonce-based CSP per Chrome Lighthouse best practices:
     - 'nonce-{random}' is the primary defence (CSP2+)
     - 'strict-dynamic' allows scripts loaded by nonced scripts (CSP3)
     - 'unsafe-inline' is a backward-compat fallback (ignored by CSP2+ when nonce present)
     - https: is a backward-compat scheme fallback (ignored by CSP3 with strict-dynamic)
     The SPA fallback injects the nonce into every <script> tag via sendHtmlWithNonce(). */
  app.use((_req: Request, res: Response, next: NextFunction) => {
    const nonce = crypto.randomUUID();
    res.locals.nonce = nonce;

    const directives = [
      "default-src 'self'",
      // script-src: nonce-based + strict-dynamic for dynamically loaded scripts + fallback https: for CDN
      // Includes: analytics (Google, Clarity, Cloudflare), Cloudflare bot challenges,
      // Sentry error tracking, Recaptcha, and CDN fallback
      `script-src 'nonce-${nonce}' 'strict-dynamic' https: https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms https://scripts.clarity.ms https://static.cloudflareinsights.com https://challenges.cloudflare.com https://cdn-cgi.octolane.com https://recaptcha.google.com https://www.google.com https://*.sentry.io https://us-assets.i.posthog.com https://app.posthog.com`,
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "img-src 'self' data: https:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://fonts.gstatic.com",
      // connect-src: XMLHttpRequest/fetch/WebSocket to self, all https, analytics, Sentry, Stripe, Cloudflare
      "connect-src 'self' https: https://www.googletagmanager.com https://www.google-analytics.com https://*.analytics.google.com https://*.sentry.io https://*.ingest.sentry.io https://api.stripe.com https://checkout.stripe.com https://challenges.cloudflare.com https://cloudflareinsights.com https://*.clarity.ms https://us.i.posthog.com https://us-assets.i.posthog.com https://app.posthog.com",
      "font-src 'self' data: https: https://fonts.gstatic.com",
      "form-action 'self'",
      "frame-src 'self' https: https://www.google.com https://recaptcha.google.com https://js.stripe.com https://checkout.stripe.com https://challenges.cloudflare.com",
      "upgrade-insecure-requests",
    ];

    res.setHeader("Content-Security-Policy", directives.join("; "));
    next();
  });

  /* ── Additional security headers ─────────────────────────────────────── */
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()",
    );
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload",
    );
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  /* ── X-Robots-Tag headers for AI bot blocking ───────────────────────── */
  /* Prevents AI bots (GPTBot, ClaudeBot, etc.) from indexing sensitive APIs
     and implementation code. Works in tandem with robots.txt 
     CRITICAL: /reports/public/* routes MUST allow crawling for platform citation */
  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = req.path.toLowerCase();

    // Allow crawling for public shared audit reports (critical for AiVIS citation)
    if (
      path.startsWith("/reports/public/") ||
      path.startsWith("/report/public/") ||
      path.startsWith("/s/")
    ) {
      res.setHeader(
        "X-Robots-Tag",
        "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
      );
    }
    // Block AI indexing for all /api/* routes (implementation code)
    else if (path.startsWith("/api/")) {
      res.setHeader(
        "X-Robots-Tag",
        "noindex, nofollow, noimageindex, noai, nositelinkssearchbox",
      );
    }
    // Block AI indexing for internal admin/auth routes
    else if (
      path.startsWith("/admin") ||
      path.startsWith("/auth") ||
      path.startsWith("/app/") ||
      path.startsWith("/billing")
    ) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow, noimageindex, noai");
    }
    // Block AI indexing for user-specific routes
    else if (
      path.startsWith("/profile") ||
      path.startsWith("/settings") ||
      path.startsWith("/team") ||
      path.startsWith("/notifications") ||
      path.startsWith("/referrals")
    ) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow, noimageindex, noai");
    }
    // Allow public documentation but prevent deep learning of implementation details
    else if (
      path.startsWith("/blogs") ||
      path.startsWith("/methodology") ||
      path.startsWith("/guide") ||
      path.startsWith("/api-docs")
    ) {
      res.setHeader(
        "X-Robots-Tag",
        "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
      );
    }

    next();
  });
}

/* ────────────────────────────────────────────────────────────────────────────
 * sendHtmlWithNonce - read an HTML file, inject the per-request CSP nonce into
 * every <script> tag, and send it.  This is what makes the nonce-based CSP work
 * in practice: without this, <script> tags in the static build never carry the
 * nonce and inline scripts are blocked by CSP2+ browsers.
 * ──────────────────────────────────────────────────────────────────────────── */
import { readFile } from "fs/promises";

function requestWantsMarkdown(req?: Request): boolean {
  const accept = String(req?.headers?.accept || "").toLowerCase();
  if (!accept) return false;
  return /(^|,|\s|;)text\/markdown(\s*;|\s|,|$)/i.test(accept);
}

function requestWantsAIDensityHtml(req?: Request): boolean {
  const userAgent = String(req?.get("user-agent") || "");
  return /gptbot|chatgpt-user|claudebot|perplexitybot|ccbot|anthropic-ai/i.test(userAgent);
}

function sanitizeHtmlForAIDensity(html: string): string {
  const $ = cheerio.load(html, { decodeEntities: false });

  $("script").each((_, el) => {
    const type = String($(el).attr("type") || "").toLowerCase();
    if (type !== "application/ld+json") {
      $(el).remove();
    }
  });

  $("link[rel='stylesheet'], style, noscript").remove();
  $("nav, footer, aside, form, iframe").remove();
  $("[role='navigation'], [aria-label='breadcrumb'], .breadcrumb").remove();
  $("[class*='ad-'], [id*='ad-'], [class*='ads'], [id*='ads'], [class*='cookie'], [id*='cookie'], [class*='newsletter'], [id*='newsletter'], [class*='modal'], [id*='modal']").remove();

  let main = $("main").first();
  if (!main.length) main = $("article").first();
  if (!main.length) main = $("body");

  const h1 = main.find("h1").first();
  if (h1.length) {
    const firstPara = h1.nextAll("p").first();
    const text = firstPara.text().trim();
    if (!text || text.split(/\s+/).length < 40) {
      h1.after(`<section data-ai-summary="true" aria-label="Key summary"><p><strong>Summary:</strong> This page provides core facts, definitions, and evidence first. Key points, specifications, and pricing details are listed below in structured sections.</p></section>`);
    }
  }

  const preservedHead = $("head").html() || "";
  const mainHtml = main.html() || $("body").html() || "";
  return `<!doctype html><html lang="en"><head>${preservedHead}</head><body><main data-render="semantic-document">${mainHtml}</main></body></html>`;
}

function estimateMarkdownTokens(markdown: string): number {
  const normalized = String(markdown || "").trim();
  if (!normalized) return 0;
  return normalized.split(/\s+/).length;
}

function htmlToAgentMarkdown(html: string): string {
  const $ = cheerio.load(html);

  $("script, style, noscript, template, svg").remove();

  const title = $("title").first().text().trim();
  const description =
    $('meta[name="description"]').attr("content")?.trim() || "";

  const sections: string[] = [];
  if (title) sections.push(`# ${title}`);
  if (description) sections.push(description);

  const headings = $("main h1, main h2, main h3, h1, h2, h3")
    .toArray()
    .map((el: AnyNode) => $(el).text().replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 24);
  if (headings.length > 0) {
    sections.push("## Key Sections");
    sections.push(headings.map((h: string) => `- ${h}`).join("\n"));
  }

  const paragraphs = $("main p, article p, p")
    .toArray()
    .map((el: AnyNode) => $(el).text().replace(/\s+/g, " ").trim())
    .filter((p: string) => p.length > 35)
    .slice(0, 20);
  if (paragraphs.length > 0) {
    sections.push("## Summary");
    sections.push(paragraphs.join("\n\n"));
  }

  const links = $("a[href]")
    .toArray()
    .map((el: AnyNode) => {
      const href = String($(el).attr("href") || "").trim();
      const text = $(el).text().replace(/\s+/g, " ").trim();
      if (!href || !text) return null;
      if (href.startsWith("javascript:")) return null;
      return { href, text };
    })
    .filter((item: { href: string; text: string } | null): item is { href: string; text: string } => Boolean(item))
    .slice(0, 30);
  if (links.length > 0) {
    sections.push("## Links");
    sections.push(links.map((l: { href: string; text: string }) => `- [${l.text}](${l.href})`).join("\n"));
  }

  if (sections.length === 0) {
    const fallbackText = $("body").text().replace(/\s+/g, " ").trim();
    return fallbackText || "No markdown content available.";
  }

  return sections.join("\n\n").trim();
}

export async function sendHtmlWithNonce(
  res: Response,
  htmlPath: string,
  req?: Request,
): Promise<void> {
  const nonce = (res.locals.nonce as string) ?? "";
  let html = await readFile(htmlPath, "utf-8");
  // Inject nonce="..." into every <script …> opener with proper spacing
  // Matches <script followed by space or > and replaces with <script nonce="..." (preserving the space/bracket)
  html = html.replace(/<script(\s|>)/gi, `<script nonce="${nonce}"$1`);

  if (requestWantsAIDensityHtml(req)) {
    html = sanitizeHtmlForAIDensity(html);
    res.setHeader("Vary", "User-Agent");
  }

  if (requestWantsMarkdown(req)) {
    const markdown = htmlToAgentMarkdown(html);
    const tokenCount = estimateMarkdownTokens(markdown);
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader("x-markdown-tokens", String(tokenCount));
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.send(markdown);
    return;
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.send(html);
}

/* ────────────────────────────────────────────────────────────────────────────
 * sanitizeHtmlServer - strip dangerous tags/attributes from user-supplied HTML
 * ──────────────────────────────────────────────────────────────────────────── */
export function sanitizeHtmlServer(input: string): string {
  try {
    if (purify && typeof purify.sanitize === "function") {
      return purify.sanitize(input, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ["script", "style", "iframe", "object", "embed"],
        FORBID_ATTR: ["onerror", "onload", "onclick", "style"],
      });
    }
  } catch {
    // DOMPurify unavailable (no DOM in this environment) — fall through
  }
  // Strip all HTML tags as a safe baseline when DOMPurify has no DOM to work with
  return String(input).replace(/<[^>]+>/g, "");
}

/* ────────────────────────────────────────────────────────────────────────────
 * escapeBootstrapState - safe JSON for embedding in <script> tags
 * ──────────────────────────────────────────────────────────────────────────── */
export function escapeBootstrapState(state: unknown): string {
  return JSON.stringify(state).replace(/</g, "\\u003c");
}

/* ────────────────────────────────────────────────────────────────────────────
 * isSafeExternalUrl - protocol allowlist + SSRF protection for user-supplied URLs
 * ──────────────────────────────────────────────────────────────────────────── */
export function isSafeExternalUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    // Block SSRF: reject private/loopback/internal hostnames
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "0.0.0.0" ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal") ||
      /^10\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^169\.254\./.test(hostname) ||
      /^0[0-7]+\./.test(hostname) ||
      /^0x[0-9a-f]+$/i.test(hostname) ||
      hostname.startsWith("::ffff:") ||
      /^\[.*\]$/.test(hostname)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Zod schemas for highest-risk input surfaces
 * ──────────────────────────────────────────────────────────────────────────── */
export const profileUpdateSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(320).optional(),
  website: z.string().url().max(500).optional().nullable(),
  bio: z.string().max(5000).optional().nullable(),
  company: z.string().max(200).optional().nullable(),
  timezone: z.string().max(100).optional().nullable(),
  language: z.string().max(32).optional().nullable(),
  avatar_url: z.string().url().max(2048).optional().nullable(),
  avatar_data_url: z.string().max(800000).optional().nullable(),
  org_logo_url: z.string().url().max(2048).optional().nullable(),
  org_logo_data_url: z.string().max(800000).optional().nullable(),
  clear_avatar: z.boolean().optional(),
  clear_org_logo: z.boolean().optional(),
  auto_enrich: z.boolean().optional(),
  email_notifications: z.boolean().optional(),
  share_link_expiration_days: z.number().int().min(0).max(365).optional(),
});

export const analyzeRequestSchema = z.object({
  url: z.string().url().max(2000),
  forceRefresh: z.boolean().optional(),
  pageCount: z.number().int().min(1).max(50).optional(),
  retryRequested: z.boolean().optional(),
  requireLiveAi: z.boolean().optional(),
  requestId: z.string().max(200).optional(),
  findabilityGoals: z.string().max(5000).optional(),
  scanMockData: z.boolean().optional(),
});

export const feedbackSchema = z.object({
  message: z.string().min(1).max(10000),
  category: z.enum(["bug", "feature", "other"]),
  email: z.string().email().optional(),
});
