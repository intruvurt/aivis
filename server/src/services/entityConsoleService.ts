/**
 * Entity Console: a read-only roll-up of a user's real citation tests.
 *
 * Everything here is computed from stored citation_tests rows (and drop alerts)
 * that belong to the requesting user and workspace. Nothing is simulated: if no
 * test has been run, the console is empty.
 */

export type ConsoleEngine = "chatgpt" | "perplexity" | "claude" | "google_ai";
export type ConsoleOutcome =
  "linked" | "mentioned" | "not_mentioned" | "not_checked";

export interface ConsoleTestRow {
  id: string;
  url: string;
  status: string;
  summary: unknown;
  results: unknown;
  created_at: string | Date;
  completed_at: string | Date | null;
}

export interface ConsoleAlertRow {
  id: string;
  url: string;
  previous_mention_rate: number | string;
  current_mention_rate: number | string;
  drop_magnitude: number | string;
  created_at: string | Date;
}

export interface ConsoleAnswer {
  testId: string;
  query: string;
  engine: ConsoleEngine | string;
  model: string | null;
  outcome: ConsoleOutcome;
  position: number | null;
  excerpt: string;
  competitors: string[];
  checkedAt: string;
}

export const ENTITY_CONSOLE_CALCULATION_VERSION = "entity-console-v1";

export interface EntityConsolePayload {
  calculationVersion: string;
  sites: Array<{ url: string; lastTestedAt: string; tests: number }>;
  selectedUrl: string | null;
  tests: Array<{
    id: string;
    url: string;
    status: string;
    createdAt: string;
    completedAt: string | null;
    mentionRate: number | null;
  }>;
  running: boolean;
  /** Totals across the completed tests included in the window. */
  totals: {
    testsIncluded: number;
    answersChecked: number;
    answersNotChecked: number;
    mentioned: number;
    linked: number;
    mentionRate: number | null;
    linkRate: number | null;
    avgPosition: number | null;
    shareOfVoice: number | null;
    lastCheckedAt: string | null;
  };
  engines: Array<{
    engine: string;
    checked: number;
    mentioned: number;
    linked: number;
    mentionRate: number | null;
    avgPosition: number | null;
  }>;
  competitors: Array<{ name: string; mentions: number }>;
  missedQueries: Array<{ query: string; enginesChecked: number }>;
  trend: Array<{ testId: string; at: string; mentionRate: number }>;
  answers: ConsoleAnswer[];
  alerts: Array<{
    id: string;
    previousRate: number;
    currentRate: number;
    drop: number;
    createdAt: string;
  }>;
}

const MAX_ANSWERS = 40;
const MAX_EXCERPT = 400;

function iso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseJson(value: unknown): any {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return String(url || "")
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0]
      .toLowerCase();
  }
}

/** Pull the per-answer rows out of either stored results shape. */
export function extractCitations(results: unknown): any[] {
  const parsed = parseJson(results);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.citations)) return parsed.citations;
  return [];
}

function linksToHost(citationUrls: unknown, host: string): boolean {
  if (!host || !Array.isArray(citationUrls)) return false;
  return citationUrls.some((u) => {
    const h = hostOf(String(u || ""));
    return h === host || h.endsWith(`.${host}`);
  });
}

export function classifyAnswer(row: any, host: string): ConsoleOutcome {
  const status = row?.measurement_status;
  if (status && status !== "measured") return "not_checked";
  if (linksToHost(row?.citation_urls, host)) return "linked";
  return row?.mentioned ? "mentioned" : "not_mentioned";
}

function pct(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : null;
}

function avg(values: number[]): number | null {
  if (values.length === 0) return null;
  return (
    Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
  );
}

function summaryMentionRate(summary: unknown): number | null {
  const s = parseJson(summary);
  if (!s || s.mention_rate_status === "not_measured") return null;
  const rate = Number(s.mention_rate);
  return Number.isFinite(rate) ? rate : null;
}

/**
 * Build the console from rows that are already scoped to one user + workspace.
 * `tests` must be ordered newest first.
 */
export function buildEntityConsole(
  tests: ConsoleTestRow[],
  alerts: ConsoleAlertRow[],
  requestedUrl: string | null,
  window = 5,
): EntityConsolePayload {
  const siteMap = new Map<
    string,
    { url: string; lastTestedAt: string; tests: number }
  >();
  for (const t of tests) {
    const at = iso(t.created_at) || "";
    const existing = siteMap.get(t.url);
    if (existing) existing.tests += 1;
    else siteMap.set(t.url, { url: t.url, lastTestedAt: at, tests: 1 });
  }
  const sites = Array.from(siteMap.values());

  const selectedUrl =
    requestedUrl && siteMap.has(requestedUrl)
      ? requestedUrl
      : (sites[0]?.url ?? null);
  const host = selectedUrl ? hostOf(selectedUrl) : "";

  const siteTests = tests.filter((t) => t.url === selectedUrl);
  const completed = siteTests
    .filter((t) => t.status === "completed")
    .slice(0, Math.max(1, window));

  let checked = 0;
  let notChecked = 0;
  let mentioned = 0;
  let linked = 0;
  let competitorMentionTotal = 0;
  let lastCheckedAt: string | null = null;
  const positions: number[] = [];
  const engines = new Map<
    string,
    { checked: number; mentioned: number; linked: number; positions: number[] }
  >();
  const competitorCounts = new Map<
    string,
    { name: string; mentions: number }
  >();
  const queryHits = new Map<string, { checked: number; hits: number }>();
  const answers: ConsoleAnswer[] = [];

  for (const test of completed) {
    const testAt = iso(test.completed_at) || iso(test.created_at) || "";
    if (!lastCheckedAt || testAt > lastCheckedAt) lastCheckedAt = testAt;

    for (const row of extractCitations(test.results)) {
      const outcome = classifyAnswer(row, host);
      const engine = String(row?.platform || "unknown");
      const query = String(row?.query || "").trim();
      const competitors: string[] = Array.isArray(row?.competitors_mentioned)
        ? row.competitors_mentioned
            .map((c: unknown) => String(c || "").trim())
            .filter(Boolean)
        : [];
      const position = Number(row?.position) > 0 ? Number(row.position) : null;

      if (answers.length < MAX_ANSWERS) {
        answers.push({
          testId: test.id,
          query,
          engine,
          model: row?.model_short || row?.model_used || null,
          outcome,
          position:
            outcome === "mentioned" || outcome === "linked" ? position : null,
          excerpt: String(row?.excerpt || "").slice(0, MAX_EXCERPT),
          competitors: competitors.slice(0, 8),
          checkedAt: iso(row?.created_at) || testAt,
        });
      }

      if (outcome === "not_checked") {
        notChecked += 1;
        continue;
      }

      checked += 1;
      const e = engines.get(engine) || {
        checked: 0,
        mentioned: 0,
        linked: 0,
        positions: [],
      };
      e.checked += 1;
      const hit = outcome === "mentioned" || outcome === "linked";
      if (hit) {
        mentioned += 1;
        e.mentioned += 1;
        if (position) {
          positions.push(position);
          e.positions.push(position);
        }
      }
      if (outcome === "linked") {
        linked += 1;
        e.linked += 1;
      }
      engines.set(engine, e);

      if (query) {
        const key = query.toLowerCase();
        const q = queryHits.get(key) || ({ checked: 0, hits: 0, query } as any);
        q.checked += 1;
        if (hit) q.hits += 1;
        queryHits.set(key, q);
      }

      for (const name of competitors) {
        if (hostOf(name) === host) continue;
        competitorMentionTotal += 1;
        const key = name.toLowerCase();
        const c = competitorCounts.get(key) || { name, mentions: 0 };
        c.mentions += 1;
        competitorCounts.set(key, c);
      }
    }
  }

  const missedQueries = Array.from(queryHits.values())
    .filter((q: any) => q.hits === 0)
    .map((q: any) => ({
      query: q.query as string,
      enginesChecked: q.checked as number,
    }))
    .sort((a, b) => b.enginesChecked - a.enginesChecked)
    .slice(0, 15);

  const trend = siteTests
    .filter((t) => t.status === "completed")
    .slice(0, 20)
    .map((t) => ({
      testId: t.id,
      at: iso(t.completed_at) || iso(t.created_at) || "",
      mentionRate: summaryMentionRate(t.summary),
    }))
    .filter(
      (p): p is { testId: string; at: string; mentionRate: number } =>
        p.mentionRate !== null,
    )
    .reverse();

  return {
    calculationVersion: ENTITY_CONSOLE_CALCULATION_VERSION,
    sites,
    selectedUrl,
    tests: siteTests.slice(0, 10).map((t) => ({
      id: t.id,
      url: t.url,
      status: t.status,
      createdAt: iso(t.created_at) || "",
      completedAt: iso(t.completed_at),
      mentionRate:
        t.status === "completed" ? summaryMentionRate(t.summary) : null,
    })),
    running: siteTests.some(
      (t) => t.status === "pending" || t.status === "running",
    ),
    totals: {
      testsIncluded: completed.length,
      answersChecked: checked,
      answersNotChecked: notChecked,
      mentioned,
      linked,
      mentionRate: pct(mentioned, checked),
      linkRate: pct(linked, checked),
      avgPosition: avg(positions),
      shareOfVoice: pct(mentioned, mentioned + competitorMentionTotal),
      lastCheckedAt,
    },
    engines: Array.from(engines.entries())
      .map(([engine, e]) => ({
        engine,
        checked: e.checked,
        mentioned: e.mentioned,
        linked: e.linked,
        mentionRate: pct(e.mentioned, e.checked),
        avgPosition: avg(e.positions),
      }))
      .sort((a, b) => b.checked - a.checked),
    competitors: Array.from(competitorCounts.values())
      .sort((a, b) => b.mentions - a.mentions)
      .slice(0, 8),
    missedQueries,
    trend,
    answers,
    alerts: alerts
      .filter((a) => a.url === selectedUrl)
      .slice(0, 5)
      .map((a) => ({
        id: a.id,
        previousRate: Number(a.previous_mention_rate),
        currentRate: Number(a.current_mention_rate),
        drop: Number(a.drop_magnitude),
        createdAt: iso(a.created_at) || "",
      })),
  };
}
