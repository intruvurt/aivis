// Throwaway: measures a draft body with the EXACT audit functions so I can
// validate word count + lead length before wiring content into blogs.ts.
import fs from 'node:fs';

function countWords(text) {
  return String(text || '')
    .replace(/[`*_>#|()[\]{}]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean).length;
}
function firstReadableParagraph(content) {
  const blocks = String(content || '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    blocks.find((b) => {
      if (/^(#|:::|---|>)/.test(b)) return false;
      if (/^[-*]\s+/.test(b)) return false;
      if (/^\|/.test(b)) return false;
      return true;
    }) || ''
  );
}
const text = fs.readFileSync(process.argv[2], 'utf8');
const words = countWords(text);
const lead = countWords(firstReadableParagraph(text));
const ext = Array.from(text.matchAll(/https?:\/\/[^\s)\]>"']+/g))
  .map((m) => m[0])
  .filter((u) => !/aivis\.biz|medium\.com/.test(u)).length;
console.log(`words=${words} lead=${lead} extUrls=${ext}  ::  ${words >= 2200 && lead >= 60 && lead <= 80 ? 'PASS' : 'FAIL'}`);
