import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const publicDir = join(process.cwd(), 'public');
const required = ['sitemap.xml', 'sitemap-index.xml', 'robots.txt'];
for (const file of required) {
  const full = join(publicDir, file);
  if (!existsSync(full)) {
    console.error(`Missing required file: ${file}`);
    process.exit(1);
  }
  const content = readFileSync(full, 'utf8');
  if (!content.includes('aivis.biz')) {
    console.error(`File ${file} does not include canonical domain aivis.biz`);
    process.exit(1);
  }
}
console.log('Sitemap validation passed.');
