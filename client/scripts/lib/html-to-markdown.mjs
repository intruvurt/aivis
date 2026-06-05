// Self-contained HTML → Markdown converter for the prerender pipeline.
//
// The prerendered route HTML uses a small, controlled tag vocabulary
// (see renderRouteBody / renderSection / renderBlogBody in
// prerender-routes.mjs): headings h1–h6, p, ul/ol/li, a, strong/em, code/pre,
// blockquote, hr, br, plus layout wrappers (main/section/header/div). A focused
// converter handles that vocabulary cleanly without pulling in a DOM parser or
// a third-party markdown library — keeping the build dependency-free.
//
// Output is the "Markdown for Agents" body served by functions/_middleware.js
// when a client sends `Accept: text/markdown`.

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function safeFromCodePoint(cp) {
  if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return '';
  try {
    return String.fromCodePoint(cp);
  } catch {
    return '';
  }
}

function decodeEntities(input) {
  return String(input)
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => safeFromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z][a-z0-9]*);/gi, (m, name) => {
      const key = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : m;
    });
}

function stripTags(input) {
  return String(input).replace(/<[^>]+>/g, '');
}

// Collapse inline whitespace but preserve intended text. Used on the text
// content of inline elements (links, bold, etc.).
function inlineText(input) {
  return decodeEntities(stripTags(input)).replace(/\s+/g, ' ').trim();
}

/**
 * Convert a prerendered HTML document (or fragment) to Markdown.
 * @param {string} html
 * @param {{ title?: string, description?: string }} [meta]
 * @returns {string} markdown ending in a single trailing newline
 */
export function htmlToMarkdown(html, meta = {}) {
  let src = String(html || '');

  // 1. Isolate the meaningful content region.
  const mainMatch = src.match(/<main\b[\s\S]*?<\/main>/i);
  if (mainMatch) {
    src = mainMatch[0];
  } else {
    const bodyMatch = src.match(/<body\b[\s\S]*?<\/body>/i);
    if (bodyMatch) src = bodyMatch[0];
  }

  // 2. Drop non-content / boilerplate blocks.
  src = src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '');

  // 3. Preserve preformatted blocks before any whitespace collapsing. The
  // token uses guillemets (unlikely in page text) so it survives whitespace
  // normalization intact and is restored verbatim afterwards.
  const preBlocks = [];
  src = src.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, code) => {
    const token = `\n\nGUILLEMET_PRE_${preBlocks.length}_END\n\n`;
    const body = decodeEntities(stripTags(code)).replace(/\n+$/g, '');
    preBlocks.push(`\`\`\`\n${body}\n\`\`\``);
    return token;
  });

  // 4. Inline-level elements → Markdown tokens (innermost first).
  src = src.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, c) => {
    const t = inlineText(c);
    return t ? '`' + t + '`' : '';
  });
  src = src.replace(/<a\b[^>]*?\bhref\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, text) => {
    const t = inlineText(text);
    if (!t) return '';
    const h = String(href).trim();
    return h && !/^javascript:/i.test(h) ? `[${t}](${h})` : t;
  });
  src = src.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, c) => {
    const t = inlineText(c);
    return t ? `**${t}**` : '';
  });
  src = src.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, c) => {
    const t = inlineText(c);
    return t ? `*${t}*` : '';
  });

  // 5. Block-level elements → Markdown lines.
  for (let level = 1; level <= 6; level++) {
    const re = new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, 'gi');
    src = src.replace(re, (_m, c) => {
      const t = inlineText(c);
      return t ? `\n\n${'#'.repeat(level)} ${t}\n\n` : '';
    });
  }
  src = src.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, c) => {
    const t = inlineText(c);
    return t ? `\n\n> ${t}\n\n` : '';
  });
  src = src.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, c) => `\n- ${inlineText(c)}`);
  src = src.replace(/<\/(ul|ol)>/gi, '\n\n');
  src = src.replace(/<hr\b[^>]*>/gi, '\n\n---\n\n');
  src = src.replace(/<br\s*\/?>/gi, '\n');
  // Remaining block wrappers force paragraph breaks.
  src = src.replace(/<\/(p|div|section|header|article)>/gi, '\n\n');

  // 6. Strip any leftover tags, decode entities.
  src = decodeEntities(stripTags(src));

  // 7. Normalize whitespace. Pre/code blocks are still tokenized, so the
  // per-line trim below cannot corrupt their indentation (restored in step 9).
  src = src
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const title = meta.title ? inlineText(meta.title) : '';
  const description = meta.description ? inlineText(meta.description) : '';

  // 8. Thin content (e.g. a client-rendered shell): fall back to the route's
  // title + description so agents still get the page's core intent.
  if (src.replace(/[#>*\-\s]/g, '').length < 40 && (title || description)) {
    const parts = [];
    if (title) parts.push(`# ${title}`);
    if (description) parts.push(description);
    if (src) parts.push(src);
    src = parts.join('\n\n');
  } else if (title && !/^#\s/.test(src)) {
    src = `# ${title}\n\n${src}`;
  }

  // 9. Restore preformatted blocks now that normalization is complete.
  src = src.replace(/GUILLEMET_PRE_(\d+)_END/g, (_m, i) => preBlocks[Number(i)] || '');

  return `${src.trim()}\n`;
}

// Rough token estimate for the `X-Markdown-Tokens` header (~4 chars/token).
export function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text).length / 4));
}
