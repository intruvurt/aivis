import express, { type Request, type Response } from 'express';

const router = express.Router();

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(value: string, max: number): string {
  return String(value || '').trim().slice(0, max);
}

function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .slice(0, 120);
}

function wrapLines(text: string, maxCharsPerLine = 34, maxLines = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCharsPerLine) {
      current = next;
      continue;
    }

    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) break;
      current = word;
      continue;
    }

    lines.push(word.slice(0, maxCharsPerLine));
    if (lines.length >= maxLines) break;
    current = '';
  }

  if (current && lines.length < maxLines) lines.push(current);

  if (lines.length === 0) return ['AiVIS Cite Ledger Blog'];
  const hasOverflow = words.join(' ').length > lines.join(' ').length;
  if (hasOverflow) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = `${last.slice(0, Math.max(0, maxCharsPerLine - 1))}…`;
  }
  return lines;
}

router.get('/blog/:slug.svg', (req: Request, res: Response) => {
  const slug = clamp(String(req.params.slug || ''), 120) || 'aivis-blog-post';
  const title = clamp(String(req.query.title || ''), 180) || titleFromSlug(slug);
  const hook = clamp(String(req.query.hook || ''), 180) || 'Evidence-backed AI visibility insights';
  const badge = clamp(String(req.query.badge || ''), 48) || 'AiVIS Cite Ledger Blog';
  const category = clamp(String(req.query.category || ''), 60) || 'AI Visibility';

  const titleLines = wrapLines(title, 34, 3);
  const hookLines = wrapLines(hook, 52, 2);

  const titleText = titleLines
    .map((line, index) => `<tspan x="72" dy="${index === 0 ? 0 : 56}">${esc(line)}</tspan>`)
    .join('');

  const hookText = hookLines
    .map((line, index) => `<tspan x="72" dy="${index === 0 ? 0 : 30}">${esc(line)}</tspan>`)
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${esc(title)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0c1016"/>
      <stop offset="55%" stop-color="#161b24"/>
      <stop offset="100%" stop-color="#1f232d"/>
    </linearGradient>
    <radialGradient id="orbA" cx="18%" cy="12%" r="46%">
      <stop offset="0%" stop-color="#5eead4" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orbB" cx="88%" cy="0%" r="42%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#orbA)"/>
  <rect width="1200" height="630" fill="url(#orbB)"/>

  <rect x="62" y="54" width="1076" height="522" rx="28" fill="rgba(10,14,20,0.62)" stroke="rgba(148,163,184,0.22)"/>

  <rect x="72" y="74" rx="999" width="170" height="36" fill="rgba(94,234,212,0.18)" stroke="rgba(94,234,212,0.52)"/>
  <text x="157" y="97" fill="#d1fae5" font-size="16" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="700">${esc(badge)}</text>

  <rect x="252" y="74" rx="999" width="210" height="36" fill="rgba(245,158,11,0.15)" stroke="rgba(245,158,11,0.45)"/>
  <text x="357" y="97" fill="#fde68a" font-size="14" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="600">${esc(category)}</text>

  <text x="72" y="192" fill="#f8fafc" font-size="58" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="800" letter-spacing="-0.8">
    ${titleText}
  </text>

  <text x="72" y="408" fill="#e2e8f0" font-size="28" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="500">
    ${hookText}
  </text>

  <text x="72" y="518" fill="#94a3b8" font-size="18" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="500">
    Canonical slug: /blogs/${esc(slug)}
  </text>

  <text x="72" y="552" fill="#cbd5e1" font-size="20" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="700">
    aivis.biz
  </text>

  <text x="1118" y="552" fill="#fbbf24" font-size="16" text-anchor="end" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="700">
    CITE LEDGER
  </text>
</svg>`;

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.setHeader('X-Robots-Tag', 'noindex');
  return res.status(200).send(svg);
});

export default router;

