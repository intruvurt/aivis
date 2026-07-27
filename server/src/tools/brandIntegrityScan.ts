#!/usr/bin/env ts-node
import axios from 'axios';
import * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';

type Occurrence = { url: string; index: number };

function normalizeText(s: string) {
    return s
        .replace(/\s+/g, ' ')
        .replace(/[\u200B-\u200F]/g, '')
        .trim()
        .toLowerCase();
}

async function fetchHtml(url: string) {
    const res = await axios.get(url, { timeout: 15000, headers: { 'User-Agent': 'AiVIS-Integrity-Scanner/1.0' } });
    return String(res.data || '');
}

async function scan(urls: string[]) {
    const paraMap = new Map<string, Occurrence[]>();

    for (const url of urls) {
        try {
            process.stdout.write(`Fetching ${url}... `);
            const html = await fetchHtml(url);
            const $ = cheerio.load(html);
            // remove script/style
            $('script,style,noscript').remove();
            const paras: string[] = [];
            $('p').each((i, el) => {
                const txt = $(el).text() || '';
                const n = normalizeText(txt);
                if (n.length > 20) paras.push(n);
            });
            // also consider headings as short paragraphs
            $('h1,h2,h3').each((i, el) => {
                const txt = $(el).text() || '';
                const n = normalizeText(txt);
                if (n.length > 20) paras.push(n);
            });

            paras.forEach((p, idx) => {
                const arr = paraMap.get(p) || [];
                arr.push({ url, index: idx });
                paraMap.set(p, arr);
            });
            process.stdout.write(`found ${paras.length} paras\n`);
        } catch (e: any) {
            process.stdout.write(`error: ${String(e?.message || e)}\n`);
        }
    }

    const duplicates: Array<{ text: string; occurrences: Occurrence[] }> = [];
    for (const [text, occ] of paraMap.entries()) {
        if (occ.length > 1) duplicates.push({ text, occurrences: occ });
    }

    const out = { scanned: urls.length, duplicates, generatedAt: new Date().toISOString() };
    const outPath = path.resolve(process.cwd(), 'tools', 'brand-integrity-report.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
    console.log(`Scan complete. ${duplicates.length} duplicate paragraph(s) found. Report: ${outPath}`);
    return out;
}

function readUrlsFile(): string[] {
    const candidate = path.resolve(process.cwd(), 'tools', 'brand-pages.txt');
    if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        return raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
    // fallback demo list (empty) — require user to provide list
    return [];
}

async function main() {
    const argv = process.argv.slice(2);
    let urls: string[] = [];
    if (argv.length > 0) urls = argv;
    if (urls.length === 0) urls = readUrlsFile();
    if (urls.length === 0) {
        console.error('No URLs provided. Pass URLs as args or create tools/brand-pages.txt with one URL per line.');
        process.exit(2);
    }
    await scan(urls);
}

if (require.main === module) {
    main().catch((e) => {
        console.error('Scan failed', e);
        process.exit(1);
    });
}
