/**
 * Domain Report , renders a self-contained, shareable HTML report from a
 * completed DomainAuditRun. Deterministic; no external assets.
 */

import type { DomainAuditRun, DomainAuditSummary } from '../../../../shared/types.js';

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scoreColor(score: number): string {
  return score >= 70 ? '#34d399' : score >= 40 ? '#fbbf24' : '#fb7185';
}

function scoreGrade(score: number): string {
  return score >= 85 ? 'Excellent' : score >= 70 ? 'Strong' : score >= 50 ? 'Fair' : score >= 30 ? 'Weak' : 'Critical';
}

export function renderDomainReportHtml(run: DomainAuditRun): string {
  const summary = run.summary as DomainAuditSummary | null;
  const host = esc(run.rootHost || run.rootUrl);

  if (!summary) {
    return `<!doctype html><html><head><meta charset="utf-8"><title>Domain Audit , ${host}</title></head>
<body style="font-family:system-ui;background:#0b0f0d;color:#e5e7eb;padding:40px">
<h1>Domain audit for ${host}</h1><p>Status: ${esc(run.status)}. No summary is available yet.</p></body></html>`;
  }

  const heatRows = summary.heatmap
    .map(
      (h) => `<tr>
      <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${scoreColor(h.score)};margin-right:8px"></span>${esc(h.url)}${h.isHomepage ? ' <em>(home)</em>' : ''}</td>
      <td style="text-align:right;color:${scoreColor(h.score)};font-weight:600">${h.score}</td>
      <td style="text-align:right;text-transform:capitalize">${esc(h.status)}</td>
    </tr>`,
    )
    .join('\n');

  const remediationBlocks = summary.remediation
    .map((r) => {
      const fix = r.fix
        ? `<div style="margin-top:10px">
        <div style="font-size:12px;color:#9ca3af;margin-bottom:4px">Copy-paste fix , <code>${esc(r.fix.filename)}</code></div>
        <pre style="background:#0a0a0a;border:1px solid #1f2937;border-radius:8px;padding:12px;overflow:auto;font-size:12px;line-height:1.5"><code>${esc(r.fix.code)}</code></pre>
      </div>`
        : '';
      const color = r.priority === 'critical' ? '#fb7185' : r.priority === 'high' ? '#fbbf24' : '#9ca3af';
      return `<div style="border:1px solid #1f2937;border-radius:12px;padding:16px;margin-bottom:14px">
      <span style="font-size:10px;text-transform:uppercase;font-weight:700;color:${color}">${esc(r.priority)}</span>
      <h3 style="margin:6px 0 4px;font-size:15px">${esc(r.title)}</h3>
      <p style="margin:0;color:#9ca3af;font-size:13px">${esc(r.detail)}</p>
      ${fix}
    </div>`;
    })
    .join('\n');

  const issues = summary.entityConsistency.issues.map((i) => `<li>${esc(i)}</li>`).join('');

  const mentionsBlock = summary.externalMentions
    ? `<h2 style="margin-top:32px;font-size:18px">External brand mentions , ${esc(summary.externalMentions.brandName)}</h2>
  <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px">
    <tbody>${summary.externalMentions.platforms
      .map(
        (p) => `<tr><td style="padding:5px 0">${esc(p.platform)}</td><td style="text-align:right;color:${p.found ? '#34d399' : '#6b7280'}">${p.found ? `${p.count} found` : esc(p.note || 'none found')}</td></tr>`,
      )
      .join('')}</tbody>
  </table>
  <ul style="color:#d1d5db;font-size:13px">${summary.externalMentions.recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Full Domain Audit , ${host} , AiVIS Cite Ledger</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#0b0f0d;color:#e5e7eb;margin:0;padding:0">
<div style="max-width:880px;margin:0 auto;padding:40px 24px">
  <p style="color:#22ff6e;font-size:12px;text-transform:uppercase;letter-spacing:.1em;margin:0">AiVIS Cite Ledger , Full Domain Audit</p>

  <!-- Score hero: the number is the first thing humans and AI read. -->
  <div style="text-align:center;margin:18px 0 8px">
    <div style="font-size:72px;font-weight:800;line-height:1;color:${scoreColor(summary.siteScore)}">${summary.siteScore}<span style="font-size:24px;color:#6b7280">/100</span></div>
    <div style="font-size:14px;font-weight:600;color:${scoreColor(summary.siteScore)};margin-top:6px">${scoreGrade(summary.siteScore)} , AI citation readiness</div>
    <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;color:#e5e7eb">${host}</h1>
  </div>

  <!-- Machine + human one-line verdict -->
  <p style="text-align:center;line-height:1.6;color:#d1d5db;max-width:620px;margin:8px auto 20px">${esc(summary.executiveSummary)}</p>

  <div style="display:flex;gap:24px;flex-wrap:wrap;justify-content:center;margin:0 0 8px;padding:16px;border:1px solid #1f2937;border-radius:14px">
    <div style="text-align:center"><div style="font-size:11px;color:#9ca3af;text-transform:uppercase">Entity resolution</div>
      <div style="font-size:24px;font-weight:700;color:${scoreColor(summary.entityResolutionScore)}">${summary.entityResolutionScore}/100</div></div>
    <div style="text-align:center"><div style="font-size:11px;color:#9ca3af;text-transform:uppercase">Pages scanned</div>
      <div style="font-size:24px;font-weight:700">${summary.pagesScanned}</div></div>
  </div>

  <h2 style="margin-top:32px;font-size:18px">Citation readiness heatmap</h2>
  <p style="color:#9ca3af;font-size:13px;margin-top:4px">Green pages are citation-ready. Red pages are invisible to AI , start there.</p>
  <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px">
    <thead><tr style="color:#9ca3af;text-align:left"><th style="padding:6px 0">Page</th><th style="text-align:right">Score</th><th style="text-align:right">Status</th></tr></thead>
    <tbody>${heatRows}</tbody>
  </table>

  <h2 style="margin-top:32px;font-size:18px">Fix these first</h2>
  ${remediationBlocks || '<p style="color:#9ca3af">No major site-wide gaps detected.</p>'}

  <h2 style="margin-top:32px;font-size:18px">Entity consistency</h2>
  <p style="color:#9ca3af;font-size:13px">${summary.entityConsistency.pagesWithOrganization} pages with Organization schema · ${summary.entityConsistency.pagesWithSameAs} with sameAs · brand names: ${esc(summary.entityConsistency.brandNames.join(', ') || 'none detected')}</p>
  ${issues ? `<ul style="color:#d1d5db;font-size:13px">${issues}</ul>` : ''}

  ${mentionsBlock}

  <p style="margin-top:40px;color:#6b7280;font-size:12px">Generated ${esc(run.completedAt || '')} · Every finding is derived from your pages' real, scraped content. , aivis.biz</p>
</div>
</body>
</html>`;
}
