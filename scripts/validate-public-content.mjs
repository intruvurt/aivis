import { readFileSync, existsSync } from 'node:fs';

const PUBLIC_FORBIDDEN_TERMS = [
  'dev notes',
  'operator notes',
  'internal machinery',
  'runtime routing',
  'hidden scoring',
  'debug trace',
  'pipeline trace',
  'operator control',
  'internal policy',
  'scoring internals',
  'orchestration internals',
];

const APP_FILE = 'client/src/App.tsx';
const appCode = readFileSync(APP_FILE, 'utf8').toLowerCase();
const errors = [];

for (const term of PUBLIC_FORBIDDEN_TERMS) {
  if (appCode.includes(term)) errors.push(`Forbidden public term "${term}" found in ${APP_FILE}.`);
}

if (!existsSync('client/src/components/public/PublicHero.tsx')) errors.push('PublicHero component is required.');
if (!existsSync('client/src/components/public/WhyThisMatters.tsx')) errors.push('WhyThisMatters component is required.');
if (!existsSync('client/src/content/surfaces.ts')) errors.push('Route surface registry is required.');

if (errors.length) {
  console.error('Public content validation failed:\n' + errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}
console.log('Public content validation passed.');
