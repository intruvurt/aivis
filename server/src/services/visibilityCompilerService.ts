import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { embedText } from './embeddingService.js';

export interface VisibilityCompilerFinding {
  brag_id: string;
  diagnostic: string;
  evidence_excerpt: string;
  impact_score: number;
  fix_path: {
    action: string;
    expected_gain: number;
    technical_code: string;
  };
}

export interface VisibilityCompilerReport {
  schema_version: 'visibility_compiler_v1';
  run_id: string;
  url: string;
  target_queries: string[];
  status: 'ready' | 'fail_structural';
  sonar_compliance_score: number;
  inference: {
    deterministic_fetch: {
      final_url: string;
      status_code: number;
      html_bytes: number;
      fetched_at: string;
    };
    technical_gate: {
      has_h1: boolean;
      json_ld_count: number;
      extraction_tokens_used: number;
      extraction_tokens_limit: number;
      noise_to_signal: {
        noise_percent: number;
        signal_percent: number;
      };
    };
    fan_out_simulation: {
      queries: Array<{
        query: string;
        best_similarity: number;
        mapped_passage: string;
        missing_passage_alert: boolean;
      }>;
    };
    semantic_chunks: {
      chunk_size: number;
      total_chunks: number;
    };
  };
  training: {
    entity_graph_status: {
      nodes: string[];
      edges: Array<{ from: string; to: string }>;
    };
    authority_signal_tracker: {
      training_weight_score: number;
      rationale: string[];
    };
  };
  findings: VisibilityCompilerFinding[];
}

interface FetchedPage {
  finalUrl: string;
  statusCode: number;
  html: string;
}

function sha12(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 12);
}

function toBragId(seed: string): string {
  return `ev_${sha12(seed)}`;
}

function normalizeWhitespace(text: string): string {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function splitIntoChunks(words: string[], chunkSize: number): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize).join(' '));
  }
  return chunks;
}

async function fetchStaticHtml(url: string): Promise<FetchedPage> {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
    headers: {
      'User-Agent': 'AiVIS Cite Ledger-VisibilityCompiler/1.0 (+https://aivis.biz)',
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  const html = await response.text();

  return {
    finalUrl: response.url,
    statusCode: response.status,
    html,
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function estimateNoiseToSignal(bodyText: string): { noisePercent: number; signalPercent: number } {
  const sentences = bodyText.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length > 12);
  if (sentences.length === 0) {
    return { noisePercent: 100, signalPercent: 0 };
  }

  const signalPattern = /\b(\d+%|\$\d|according to|evidence|dataset|benchmark|score|schema|citation|entity|verification|json-ld)\b/i;
  const signalCount = sentences.filter((s) => signalPattern.test(s)).length;
  const signalPercent = Math.round((signalCount / sentences.length) * 100);
  return {
    signalPercent,
    noisePercent: Math.max(0, 100 - signalPercent),
  };
}

function buildFindings(params: {
  hasH1: boolean;
  jsonLdCount: number;
  fanOut: Array<{ query: string; bestSimilarity: number; mappedPassage: string }>;
}): VisibilityCompilerFinding[] {
  const findings: VisibilityCompilerFinding[] = [];

  if (!params.hasH1) {
    findings.push({
      brag_id: toBragId('missing_h1'),
      diagnostic: 'MissingH1',
      evidence_excerpt: 'No H1 heading found in deterministic HTML fetch.',
      impact_score: 0.92,
      fix_path: {
        action: 'Add a single, entity-specific H1 heading to the page body.',
        expected_gain: 18,
        technical_code: '<h1>Your Primary Entity + Capability Statement</h1>',
      },
    });
  }

  if (params.jsonLdCount === 0) {
    findings.push({
      brag_id: toBragId('missing_jsonld'),
      diagnostic: 'MissingJsonLd',
      evidence_excerpt: 'No JSON-LD script blocks were detected.',
      impact_score: 0.95,
      fix_path: {
        action: 'Add Organization + WebPage/Article JSON-LD in the head.',
        expected_gain: 22,
        technical_code:
          '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Your Brand"}</script>',
      },
    });
  }

  for (const item of params.fanOut) {
    if (item.bestSimilarity < 0.32 || !item.mappedPassage) {
      findings.push({
        brag_id: toBragId(`fanout_${item.query}`),
        diagnostic: 'SemanticChunkMismatch',
        evidence_excerpt: item.mappedPassage || `No extractable passage mapped for query: ${item.query}`,
        impact_score: Number((1 - item.bestSimilarity).toFixed(2)),
        fix_path: {
          action: 'Add or move a direct answer block under an H2 aligned to this query.',
          expected_gain: 14,
          technical_code: `## ${item.query}\nDirect answer sentence in first 200 characters.`,
        },
      });
    }
  }

  return findings;
}

export async function runVisibilityCompilerAudit(input: {
  url: string;
  targetQueries: string[];
}): Promise<VisibilityCompilerReport> {
  const fetched = await fetchStaticHtml(input.url);
  const $ = cheerio.load(fetched.html);

  const bodyText = normalizeWhitespace($('body').text());
  const words = bodyText.split(/\s+/).filter(Boolean);
  const chunkSize = 512;
  const chunks = splitIntoChunks(words, chunkSize);

  const hasH1 = $('h1').length > 0;
  const jsonLdCount = $('script[type="application/ld+json"]').length;
  const extractionTokensLimit = 16000;
  const extractionTokensUsed = Math.min(extractionTokensLimit, Math.round(words.length * 1.2));
  const noise = estimateNoiseToSignal(bodyText);

  const normalizedQueries = Array.from(new Set((input.targetQueries || []).map((q) => normalizeWhitespace(q)).filter(Boolean))).slice(0, 12);

  const queryEmbeddings = await Promise.all(
    normalizedQueries.map(async (query) => {
      const embedded = await embedText(query);
      return { query, vector: embedded.embedding };
    })
  );

  const chunkEmbeddings = await Promise.all(
    chunks.slice(0, 24).map(async (chunk) => {
      const embedded = await embedText(chunk);
      return { chunk, vector: embedded.embedding };
    })
  );

  const fanOut = queryEmbeddings.map((queryEmbedding) => {
    let bestSimilarity = 0;
    let mappedPassage = '';

    for (const chunkEmbedding of chunkEmbeddings) {
      const similarity = cosineSimilarity(queryEmbedding.vector, chunkEmbedding.vector);
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
        mappedPassage = chunkEmbedding.chunk.slice(0, 320);
      }
    }

    return {
      query: queryEmbedding.query,
      bestSimilarity: Number(bestSimilarity.toFixed(3)),
      mappedPassage,
      missingPassageAlert: bestSimilarity < 0.32 || mappedPassage.length < 32,
    };
  });

  const domain = (() => {
    try {
      return new URL(fetched.finalUrl).hostname.replace(/^www\./, '');
    } catch {
      return 'unknown-domain';
    }
  })();

  const headings = $('h1, h2, h3')
    .toArray()
    .map((el) => normalizeWhitespace($(el).text()))
    .filter(Boolean)
    .slice(0, 6);
  const graphNodes = Array.from(new Set([domain, ...headings.slice(0, 3)]));
  const graphEdges = graphNodes.slice(1).map((node) => ({ from: graphNodes[0], to: node }));

  const avgSimilarity = fanOut.length
    ? fanOut.reduce((sum, item) => sum + item.bestSimilarity, 0) / fanOut.length
    : 0;
  const structuralScore = hasH1 && jsonLdCount > 0 ? 100 : hasH1 || jsonLdCount > 0 ? 55 : 20;
  const sonarComplianceScore = Math.max(
    0,
    Math.min(100, Math.round(structuralScore * 0.55 + avgSimilarity * 100 * 0.45))
  );

  const findings = buildFindings({
    hasH1,
    jsonLdCount,
    fanOut: fanOut.map((f) => ({
      query: f.query,
      bestSimilarity: f.bestSimilarity,
      mappedPassage: f.mappedPassage,
    })),
  });

  return {
    schema_version: 'visibility_compiler_v1',
    run_id: crypto.randomUUID(),
    url: input.url,
    target_queries: normalizedQueries,
    status: hasH1 && jsonLdCount > 0 ? 'ready' : 'fail_structural',
    sonar_compliance_score: sonarComplianceScore,
    inference: {
      deterministic_fetch: {
        final_url: fetched.finalUrl,
        status_code: fetched.statusCode,
        html_bytes: Buffer.byteLength(fetched.html, 'utf8'),
        fetched_at: new Date().toISOString(),
      },
      technical_gate: {
        has_h1: hasH1,
        json_ld_count: jsonLdCount,
        extraction_tokens_used: extractionTokensUsed,
        extraction_tokens_limit: extractionTokensLimit,
        noise_to_signal: {
          noise_percent: noise.noisePercent,
          signal_percent: noise.signalPercent,
        },
      },
      fan_out_simulation: {
        queries: fanOut.map((item) => ({
          query: item.query,
          best_similarity: item.bestSimilarity,
          mapped_passage: item.mappedPassage,
          missing_passage_alert: item.missingPassageAlert,
        })),
      },
      semantic_chunks: {
        chunk_size: chunkSize,
        total_chunks: chunks.length,
      },
    },
    training: {
      entity_graph_status: {
        nodes: graphNodes,
        edges: graphEdges,
      },
      authority_signal_tracker: {
        training_weight_score: Math.round(
          Math.max(0, Math.min(100, avgSimilarity * 100 * 0.6 + jsonLdCount * 8 + (hasH1 ? 12 : 0)))
        ),
        rationale: [
          `Average semantic alignment: ${(avgSimilarity * 100).toFixed(1)}%`,
          `JSON-LD blocks detected: ${jsonLdCount}`,
          `Entity heading presence (H1): ${hasH1 ? 'yes' : 'no'}`,
        ],
      },
    },
    findings,
  };
}

export async function compileFixpack(input: {
  auditId: string;
  issues: Array<{ brag_id?: string; diagnostic?: string; evidence_excerpt?: string; action?: string }>;
}): Promise<{
  audit_id: string;
  fixpack_version: 'fixpack_v1';
  executable_payloads: Array<{
    brag_id: string;
    json_ld_patch: Record<string, unknown>;
    html_markdown_refactor: { selector: string; operation: string; content: string };
  }>;
}> {
  const executablePayloads = (input.issues || []).map((issue, index) => {
    const bragId = issue.brag_id || `ev_fix_${index + 1}`;
    const diagnostic = issue.diagnostic || 'GenericGap';
    const action = issue.action || 'Add a direct answer block and align JSON-LD for the detected gap.';

    return {
      brag_id: bragId,
      json_ld_patch: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        additionalProperty: [
          {
            '@type': 'PropertyValue',
            name: 'brag_id',
            value: bragId,
          },
          {
            '@type': 'PropertyValue',
            name: 'diagnostic',
            value: diagnostic,
          },
        ],
      },
      html_markdown_refactor: {
        selector: 'main',
        operation: 'append',
        content: `## Remediation for ${diagnostic}\n${action}`,
      },
    };
  });

  return {
    audit_id: input.auditId,
    fixpack_version: 'fixpack_v1',
    executable_payloads: executablePayloads,
  };
}

function parseSearchResults(html: string): Array<{ title: string; url: string; snippet: string }> {
  const $ = cheerio.load(html);
  const rows: Array<{ title: string; url: string; snippet: string }> = [];

  $('.result').each((_i, el) => {
    const title = normalizeWhitespace($(el).find('.result__title').text());
    const url = normalizeWhitespace($(el).find('.result__url').text());
    const snippet = normalizeWhitespace($(el).find('.result__snippet').text());
    if (title || url || snippet) {
      rows.push({ title, url, snippet });
    }
  });

  if (rows.length === 0) {
    $('article[data-testid="result"]').each((_i, el) => {
      const title = normalizeWhitespace($(el).find('h2').text());
      const url = normalizeWhitespace($(el).find('a').attr('href') || '');
      const snippet = normalizeWhitespace($(el).find('span[class*="snippet"]').text());
      if (title || url || snippet) {
        rows.push({ title, url, snippet });
      }
    });
  }

  return rows.slice(0, 10);
}

export async function trackCitationVelocity(input: {
  domain: string;
  querySet: string[];
}): Promise<{
  domain: string;
  total_queries: number;
  cited_queries: number;
  citation_rate: number;
  trend_points: Array<{ query: string; cited: boolean; rank: number | null; excerpt: string }>;
}> {
  const domain = input.domain.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').trim();
  const queries = Array.from(new Set((input.querySet || []).map((q) => normalizeWhitespace(q)).filter(Boolean))).slice(0, 40);

  const trendPoints = await Promise.all(
    queries.map(async (query) => {
      try {
        const response = await fetch(`https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
          signal: AbortSignal.timeout(12000),
          headers: {
            'User-Agent': 'AiVIS Cite Ledger-VisibilityCompiler/1.0 (+https://aivis.biz)',
            Accept: 'text/html',
          },
        });

        if (!response.ok) {
          return { query, cited: false, rank: null, excerpt: '' };
        }

        const html = await response.text();
        const results = parseSearchResults(html);
        const hitIndex = results.findIndex((row) =>
          `${row.title} ${row.url} ${row.snippet}`.toLowerCase().includes(domain)
        );

        if (hitIndex === -1) {
          return { query, cited: false, rank: null, excerpt: '' };
        }

        return {
          query,
          cited: true,
          rank: hitIndex + 1,
          excerpt: results[hitIndex].snippet.slice(0, 180),
        };
      } catch {
        return { query, cited: false, rank: null, excerpt: '' };
      }
    })
  );

  const citedQueries = trendPoints.filter((point) => point.cited).length;
  const citationRate = queries.length > 0 ? Number(((citedQueries / queries.length) * 100).toFixed(2)) : 0;

  return {
    domain,
    total_queries: queries.length,
    cited_queries: citedQueries,
    citation_rate: citationRate,
    trend_points: trendPoints,
  };
}

