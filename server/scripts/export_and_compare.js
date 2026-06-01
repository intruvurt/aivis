const fs = require('fs');
const https = require('https');
const http = require('http');
const { URL } = require('url');

function fetchCsv(url, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const opts = { headers: { Authorization: `Bearer ${token}` } };
    lib.get(u, opts, (res) => {
      if (res.statusCode >= 400) return reject(new Error('Failed to fetch CSV: ' + res.statusCode));
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => data += c);
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

function parseCsv(csv) {
  const lines = csv.split(/\r?\n/).filter(Boolean);
  const hdr = lines.shift().split(',').map(h=>h.trim());
  const rows = lines.map(l => {
    // crude CSV parse assuming quoted url,title and simple numeric score
    const m = l.match(/^"([^"]+)","([^"]+)",([0-9]*),?(.*)$/);
    if (m) return { url: m[1], title: m[2], score: Number(m[3]||0), created_at: m[4] };
    const cols = l.split(',');
    return { url: cols[0], title: cols[1] || '', score: Number(cols[2]||0), created_at: cols[3] };
  });
  return rows;
}

async function main() {
  // very small arg parser: --key value
  const raw = process.argv.slice(2);
  const argv = {};
  for (let i=0;i<raw.length;i++){
    const a = raw[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = raw[i+1] && !raw[i+1].startsWith('--') ? raw[i+1] : true;
      argv[k]=v;
      if (v !== true) i++;
    }
  }
  const apiBase = argv.apiBase || 'https://api.aivis.biz';
  const token = argv.token || process.env.API_TOKEN;
  const before = argv.before; // cohortId or direct export URL
  const after = argv.after;
  const outDir = argv.outDir || process.cwd();

  if (!token) {
    console.error('API token required via --token or API_TOKEN');
    process.exit(2);
  }
  if (!before || !after) {
    console.error('Require --before and --after (cohortId values or full export URLs)');
    process.exit(2);
  }

  const makeExportUrl = (v) => {
    if (v.startsWith('http')) return v;
    return `${apiBase.replace(/\/$/, '')}/api/benchmarks/export?cohortId=${encodeURIComponent(v)}`;
  };

  const beforeUrl = makeExportUrl(before);
  const afterUrl = makeExportUrl(after);

  console.log('Fetching before cohort CSV...');
  const beforeCsv = await fetchCsv(beforeUrl, token);
  console.log('Fetching after cohort CSV...');
  const afterCsv = await fetchCsv(afterUrl, token);

  const beforeRows = parseCsv(beforeCsv);
  const afterRows = parseCsv(afterCsv);

  const map = new Map();
  for (const r of beforeRows) map.set(r.url, r.score || 0);

  const diffs = [];
  let totalBefore = 0, totalAfter = 0;
  for (const r of afterRows) {
    totalAfter += r.score || 0;
    const b = map.get(r.url) || 0;
    totalBefore += b;
    diffs.push({ url: r.url, before: b, after: r.score || 0, delta: (r.score || 0) - b });
  }

  const avgBefore = beforeRows.length ? (totalBefore / beforeRows.length) : 0;
  const avgAfter = afterRows.length ? (totalAfter / afterRows.length) : 0;

  diffs.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));

  const report = {
    beforeCount: beforeRows.length,
    afterCount: afterRows.length,
    avgBefore: Math.round(avgBefore*100)/100,
    avgAfter: Math.round(avgAfter*100)/100,
    topMovers: diffs.slice(0,20),
    generatedAt: new Date().toISOString(),
  };

  const outReport = require('path').join(outDir, `benchmark-compare-${Date.now()}.json`);
  fs.writeFileSync(outReport, JSON.stringify(report, null, 2), 'utf8');
  console.log('Report written to', outReport);
  process.exit(0);
}

main().catch(err=>{ console.error(err); process.exit(1); });
