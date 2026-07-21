/**
 * Query Route Canonical Validation Plugin (Production Hardened)
 */
import type { Plugin } from 'vite';
import fs from 'node:fs';
import { join } from 'node:path';

export interface ValidationViolation {
  type:
  | 'DUPLICATE_SLUG'
  | 'DUPLICATE_CANONICAL'
  | 'INVALID_CANONICAL_FORMAT'
  | 'PRIVATE_URL'
  | 'MISSING_CANONICAL'
  | 'MISSING_QUERIES_JSON'
  | 'INVALID_QUERY_SCHEMA';
  message: string;
  details?: Record<string, unknown>;
}

/* ─────────────────────────────────────────────── */
/* Types (tightened for safety) */
/* ─────────────────────────────────────────────── */

interface QueryPage {
  slug?: string;
  canonical?: string;
}

/* ─────────────────────────────────────────────── */

function loadQueriesJson(): QueryPage[] {
  try {
    const filePath = join(process.cwd(), 'src/generated/queries.json');

    if (!fs.existsSync(filePath)) {
      throw new Error('queries.json not found');
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    throw new Error(
      `Failed to load queries.json, ensure build generates it first: ${(err as Error).message}`
    );
  }
}

/* ─────────────────────────────────────────────── */

async function validateQueryPages(): Promise<ValidationViolation[]> {
  const violations: ValidationViolation[] = [];

  const queries = loadQueriesJson();

  if (!queries.length) {
    return [
      {
        type: 'MISSING_QUERIES_JSON',
        message: 'No queries found in queries.json',
      },
    ];
  }

  const slugs = new Set<string>();
  const canonicals: string[] = [];

  for (let i = 0; i < queries.length; i++) {
    const query = queries[i];

    if (!query || typeof query !== 'object') {
      violations.push({
        type: 'INVALID_QUERY_SCHEMA',
        message: `Invalid query object at index ${i}`,
      });
      continue;
    }

    if (!query.slug) {
      violations.push({
        type: 'MISSING_CANONICAL',
        message: `Query at index ${i} missing slug`,
      });
      continue;
    }

    if (!query.canonical) {
      violations.push({
        type: 'MISSING_CANONICAL',
        message: `Query "${query.slug}" missing canonical URL`,
      });
      continue;
    }

    slugs.add(query.slug);
    canonicals.push(query.canonical);
  }

  if (slugs.size !== queries.length) {
    const seen = new Set<string>();
    queries.forEach((q) => {
      if (q.slug) {
        if (seen.has(q.slug)) {
          violations.push({
            type: 'DUPLICATE_SLUG',
            message: `Duplicate slug detected: ${q.slug}`,
          });
        }
        seen.add(q.slug);
      }
    });
  }

  const canonicalSet = new Set<string>();
  for (const c of canonicals) {
    if (canonicalSet.has(c)) {
      violations.push({
        type: 'DUPLICATE_CANONICAL',
        message: `Duplicate canonical URL: ${c}`,
      });
    }
    canonicalSet.add(c);
  }

  return violations;
}

/* ─────────────────────────────────────────────── */

function formatViolations(violations: ValidationViolation[]): string {
  return violations
    .map((v) => `- [${v.type}] ${v.message}`)
    .join('\n');
}

/* ─────────────────────────────────────────────── */

export function queryRouteValidationPlugin(): Plugin {
  return {
    name: 'query-route-validation',

    async buildStart() {
      if (process.env.NODE_ENV === 'development') {
        console.log('[Query Route Validation] Skipped in dev mode');
        return;
      }

      try {
        const violations = await validateQueryPages();

        if (violations.length > 0) {
          throw new Error(
            `\n[Query Route Validation] ${violations.length} violation(s):\n` +
            formatViolations(violations) +
            `\n\nFix src/generated/queries.json before building.\n`
          );
        }

        console.log('[Query Route Validation] All query canonicals valid');
      } catch (err) {
        if (process.env.NODE_ENV === 'production') {
          throw err;
        }
        console.warn(`[Query Route Validation] ${(err as Error).message}`);
      }
    },
  };
}

export default queryRouteValidationPlugin;