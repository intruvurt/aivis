import { existsSync } from 'node:fs';
import { join } from 'node:path';

const required = [
  'public/llms.txt',
  'public/ai.txt',
  'public/robots.txt',
  'public/sitemap.xml',
];
for (const relative of required) {
  if (!existsSync(join(process.cwd(), relative))) {
    console.error(`Missing required agent/crawler file: ${relative}`);
    process.exit(1);
  }
}
console.log('Agent discovery file validation passed.');
