import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const srcRoot = path.join(clientRoot, 'src');
const redirectsPath = path.join(clientRoot, 'public', '_redirects');

const FORBIDDEN_ROUTES = ['/drift-agent', '/app/drift-agent'];

const NAV_FILES = [
  path.join(srcRoot, 'components', 'AppSidebar.tsx'),
  path.join(srcRoot, 'components', 'AppShell.tsx'),
  path.join(srcRoot, 'config', 'routeIntelligence.ts'),
  path.join(srcRoot, 'navigation', 'routeRegistry.ts'),
];

const ROUTE_WIRING_FILES = [
  path.join(srcRoot, 'App.tsx'),
  path.join(srcRoot, 'config', 'routeIntelligence.ts'),
];

const FORBIDDEN_WIRING_PATTERNS = [
  {
    name: 'forbidden page import',
    regex: /import\s+DriftAgentPage\b/,
  },
  {
    name: 'forbidden lazy import',
    regex: /lazy\s*\(\s*\(\)\s*=>\s*import\([^)]*DriftAgent[^)]*\)\s*\)/i,
  },
  {
    name: 'forbidden explicit route',
    regex: /<Route\s+path=['\"][^'\"]*\/drift-agent[^'\"]*['\"]/i,
  },
];

const REQUIRED_REDIRECT_RULE_SNIPPETS = [
  '/drift-agent / 301',
  '/drift-agent/ / 301',
  '/drift-agent* / 301',
  '/app/drift-agent /app/home 302',
  '/app/drift-agent/ /app/home 302',
  '/app/drift-agent* /app/home 302',
];

function readIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8');
}

function toRelative(filePath) {
  return path.relative(clientRoot, filePath).split(path.sep).join('/');
}

function main() {
  const violations = [];

  for (const filePath of NAV_FILES) {
    const source = readIfExists(filePath);
    if (!source) continue;
    for (const route of FORBIDDEN_ROUTES) {
      if (source.includes(route)) {
        violations.push(
          `[route-exposure] Forbidden internal route exposed in nav file ${toRelative(filePath)}: ${route}`
        );
      }
    }
  }

  for (const filePath of ROUTE_WIRING_FILES) {
    const source = readIfExists(filePath);
    if (!source) continue;
    for (const pattern of FORBIDDEN_WIRING_PATTERNS) {
      if (pattern.regex.test(source)) {
        violations.push(`[route-exposure] ${pattern.name} detected in ${toRelative(filePath)}`);
      }
    }
  }

  const redirectsSource = readIfExists(redirectsPath);
  if (!redirectsSource) {
    violations.push('[route-exposure] Missing client/public/_redirects file');
  } else {
    for (const requiredRule of REQUIRED_REDIRECT_RULE_SNIPPETS) {
      if (!redirectsSource.includes(requiredRule)) {
        violations.push(
          `[route-exposure] Missing required redirect guard in public/_redirects: ${requiredRule}`
        );
      }
    }
  }

  if (violations.length > 0) {
    console.error('[route-exposure] FAIL');
    for (const violation of violations) {
      console.error(`  - ${violation}`);
    }
    process.exit(1);
  }

  console.log(
    '[route-exposure] PASS: no forbidden drift-agent route exposure in nav or route wiring'
  );
}

main();
