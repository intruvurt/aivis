import type { ReportResult } from '../types';

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function generateHTML(report: ReportResult): string {
    const title = escapeHtml(report.title || 'Report');
    const url = escapeHtml(report.url || '');
    const generatedAt = escapeHtml(report.generatedAt || new Date().toISOString());

    const metricsHtml = (report.metrics || [])
        .map((m) => `<tr><td>${escapeHtml(m.name)}</td><td>${escapeHtml(String(m.value))}</td></tr>`)
        .join('\n');

    const findingsHtml = (report.findings || [])
        .map(
            (f) => `
      <div style="margin-bottom:12px">
        <strong>[${escapeHtml(f.severity)}] ${escapeHtml(f.title)}</strong>
        <div style="margin-top:6px">${escapeHtml(f.description)}</div>
        <div style="margin-top:6px;color:#0ea5a4">${escapeHtml(f.recommendation || '')}</div>
      </div>`
        )
        .join('\n');

    return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${title}</title>
    <style>
      body{font-family:system-ui,Arial;line-height:1.4;color:#111;background:#fff;padding:20px}
      header{margin-bottom:18px}
      table{width:100%;border-collapse:collapse}
      td{border:1px solid #eee;padding:8px}
      h1{font-size:20px;margin:0 0 6px}
    </style>
  </head>
  <body>
    <header>
      <h1>${title}</h1>
      <div style="color:#6b7280;font-size:13px">${url} · Generated: ${generatedAt}</div>
    </header>
    <section>
      <h2>Summary</h2>
      <div>${escapeHtml(report.summary || '')}</div>
    </section>
    <section style="margin-top:18px">
      <h2>Metrics</h2>
      <table>
        <tbody>
          ${metricsHtml}
        </tbody>
      </table>
    </section>
    <section style="margin-top:18px">
      <h2>Findings</h2>
      ${findingsHtml}
    </section>
  </body>
</html>`;
}
