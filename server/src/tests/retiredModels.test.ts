/**
 * OpenRouter model retirement guard (catalog checked 15 Dec 2026).
 */
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETIRED_MODEL_REPLACEMENTS, resolveLiveModelId, isRetiredModelId } from '../config/retiredModels.js';
import { configuredChatModelIds, findMissingModelIds, checkConfiguredModelsAgainstCatalog } from '../services/modelCatalogCheck.js';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === 'tests' || name === 'node_modules') continue;
      walk(full, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('retired OpenRouter models', () => {
  it('no replacement is itself retired', () => {
    for (const [from, to] of Object.entries(RETIRED_MODEL_REPLACEMENTS)) {
      expect(isRetiredModelId(to), `${from} -> ${to}`).toBe(false);
    }
  });

  it('free models are replaced with free models, so cost never changes silently', () => {
    for (const [from, to] of Object.entries(RETIRED_MODEL_REPLACEMENTS)) {
      if (from.endsWith(':free')) expect(to.endsWith(':free'), `${from} -> ${to}`).toBe(true);
    }
  });

  it('resolveLiveModelId swaps retired IDs and leaves live ones alone', () => {
    expect(resolveLiveModelId('x-ai/grok-4')).toBe('x-ai/grok-4.3');
    expect(resolveLiveModelId('openai/gpt-oss-120b:free')).toBe('google/gemma-4-31b-it:free');
    expect(resolveLiveModelId('anthropic/claude-sonnet-4.5')).toBe('anthropic/claude-sonnet-4.5');
  });

  it('runtime source no longer names a retired model (label maps excepted)', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      if (/retiredModels\.ts$|citationRankingEngine\.ts$/.test(file)) continue;
      const text = readFileSync(file, 'utf8');
      for (const id of Object.keys(RETIRED_MODEL_REPLACEMENTS)) {
        if (text.includes(`'${id}'`) || text.includes(`"${id}"`)) offenders.push(`${file.slice(SRC.length)}: ${id}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('configured chat models include no retired ID', () => {
    const ids = configuredChatModelIds();
    expect(ids.length).toBeGreaterThan(5);
    expect(ids.filter(isRetiredModelId)).toEqual([]);
  });

  it('catalog check reports configured IDs missing from the catalog, and survives a failed fetch', async () => {
    expect(findMissingModelIds(['a/x', 'b/y'], ['a/x'])).toEqual(['b/y']);
    const listed = configuredChatModelIds().filter((id) => id !== 'perplexity/sonar');
    const ok = vi.fn(async () => new Response(JSON.stringify({ data: listed.map((id) => ({ id })) }), { status: 200 }));
    const res = await checkConfiguredModelsAgainstCatalog(ok as any);
    expect(res?.missing).toEqual(['perplexity/sonar']);
    const down = vi.fn(async () => { throw new Error('network down'); });
    expect(await checkConfiguredModelsAgainstCatalog(down as any)).toBeNull();
  });
});
