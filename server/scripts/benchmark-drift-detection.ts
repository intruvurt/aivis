import { ADWIN } from '../src/services/drift/ADWIN.js';
import { pool } from '../src/services/postgresql.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomInt } from 'node:crypto';

type DetectionResult = {
  driftDetected: boolean;
  score?: number;
};

type Detector = {
  update: (rate: number, t: number) => DetectionResult;
  reset: () => void;
};

type DriftMethod = {
  name: string;
  create: () => Detector;
};

type Scenario = {
  name: string;
  rates: number[];
  driftWindows: Array<{ start: number; end: number }>;
  metadata?: {
    source: 'synthetic' | 'db';
    userId?: string;
    tier?: string;
    vertical?: string;
    points?: number;
  };
};

type BenchmarkRow = {
  method: string;
  detections: number;
  truePositives: number;
  falsePositives: number;
  precision: number;
  recall: number;
  firstDelay: number | null;
  avgSignal: number;
  last20Mean: number;
};

type ScenarioEvaluation = {
  scenario: string;
  metadata: Scenario['metadata'];
  rows: BenchmarkRow[];
};

type ExportMode = 'none' | 'csv' | 'json' | 'both';

type RuntimeOptions = {
  mode: 'synthetic' | 'db' | 'both';
  users: string[];
  tiers: string[];
  vertical?: string;
  from?: string;
  to?: string;
  minPoints: number;
  maxPoints: number;
  maxUsers: number;
  driftRadius: number;
  exportMode: ExportMode;
  outDir: string;
};

type DbVisibilityRow = {
  user_id: string;
  tier: string;
  visibility_score: number;
  last_seen: string;
  drift_type: string | null;
  semantic_drift_index: number | null;
  vertical: string | null;
};

function clampRate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeRate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 1) return clampRate(value);
  if (value <= 100) return clampRate(value / 100);
  return 1;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stddev(values: number[]): number {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(Math.max(0, variance));
}

function isWithinAnyWindow(index: number, windows: Array<{ start: number; end: number }>): boolean {
  return windows.some((window) => index >= window.start && index <= window.end);
}

function firstDetectionDelay(
  detections: number[],
  windows: Array<{ start: number; end: number }>,
): number | null {
  if (windows.length === 0) return null;
  const firstDriftStart = windows[0].start;
  const firstDetection = detections.find((idx) => idx >= firstDriftStart);
  if (typeof firstDetection !== 'number') return null;
  return firstDetection - firstDriftStart;
}

function randomNoise(scale: number): number {
  return (randomInt(0, 2_000_001) / 1_000_000 - 1) * scale;
}

function generateStable(length: number, baseline: number, noise: number): number[] {
  return Array.from({ length }, () => clampRate(baseline + randomNoise(noise)));
}

function generateAbruptDrop(pre: number, post: number, baseline: number, dropped: number, noise = 0.02): number[] {
  return [
    ...Array.from({ length: pre }, () => clampRate(baseline + randomNoise(noise))),
    ...Array.from({ length: post }, () => clampRate(dropped + randomNoise(noise))),
  ];
}

function generateGradualErosion(length: number, start: number, end: number, noise = 0.015): number[] {
  const slope = (end - start) / Math.max(1, length - 1);
  return Array.from({ length }, (_, i) => clampRate(start + slope * i + randomNoise(noise)));
}

class JaccardFingerprintDrift implements Detector {
  private baseline = '';

  update(rate: number): DetectionResult {
    const clamped = clampRate(rate);
    const fp = this.makeFingerprint(clamped);

    if (!this.baseline) {
      this.baseline = fp;
      return { driftDetected: false, score: 0 };
    }

    const driftIndex = 1 - this.overlap(this.baseline, fp);
    const driftDetected = driftIndex > 0.25;
    this.baseline = `${this.baseline} ${fp}`.slice(-300);

    return { driftDetected, score: driftIndex };
  }

  reset(): void {
    this.baseline = '';
  }

  private makeFingerprint(rate: number): string {
    return `${'█'.repeat(Math.floor(rate * 50))}|${rate.toFixed(3)}`;
  }

  private overlap(a: string, b: string): number {
    if (!a || !b) return 0;
    const setA = new Set(a.split(''));
    let intersection = 0;
    for (const c of b) {
      if (setA.has(c)) intersection += 1;
    }
    return intersection / Math.max(a.length, b.length, 1);
  }
}

class AdwinDetector implements Detector {
  private adwin: ADWIN;

  constructor() {
    this.adwin = new ADWIN({ delta: 0.002, minWindowSize: 10 });
  }

  update(rate: number): DetectionResult {
    const driftDetected = this.adwin.update(clampRate(rate));
    const stats = this.adwin.getStats();
    return {
      driftDetected,
      score: 1 - stats.mean,
    };
  }

  reset(): void {
    this.adwin.reset();
  }
}

class SimpleDDMDetector implements Detector {
  private minInstances = 30;
  private n = 0;
  private errorSum = 0;
  private pMin = Number.POSITIVE_INFINITY;
  private sMin = Number.POSITIVE_INFINITY;

  update(rate: number): DetectionResult {
    const error = 1 - clampRate(rate);
    this.n += 1;
    this.errorSum += error;

    if (this.n < this.minInstances) {
      return { driftDetected: false, score: 0 };
    }

    const p = this.errorSum / this.n;
    const s = Math.sqrt((p * (1 - p)) / this.n);

    if (p + s < this.pMin + this.sMin) {
      this.pMin = p;
      this.sMin = s;
    }

    const driftDetected = p + s > this.pMin + 3 * this.sMin;
    return { driftDetected, score: p + s };
  }

  reset(): void {
    this.n = 0;
    this.errorSum = 0;
    this.pMin = Number.POSITIVE_INFINITY;
    this.sMin = Number.POSITIVE_INFINITY;
  }
}

class PSIDetector implements Detector {
  private windowSize: number;
  private baselineWindow: number[] = [];
  private recentWindow: number[] = [];

  constructor(windowSize = 40) {
    this.windowSize = windowSize;
  }

  update(rate: number): DetectionResult {
    const value = clampRate(rate);

    if (this.baselineWindow.length < this.windowSize) {
      this.baselineWindow.push(value);
      return { driftDetected: false, score: 0 };
    }

    this.recentWindow.push(value);
    if (this.recentWindow.length > this.windowSize) {
      this.recentWindow.shift();
    }

    if (this.recentWindow.length < this.windowSize) {
      return { driftDetected: false, score: 0 };
    }

    const psi = this.computePSI(this.baselineWindow, this.recentWindow);
    const driftDetected = psi > 0.2;

    if (driftDetected) {
      this.baselineWindow = [...this.recentWindow];
    }

    return { driftDetected, score: psi };
  }

  reset(): void {
    this.baselineWindow = [];
    this.recentWindow = [];
  }

  private computePSI(baseline: number[], current: number[]): number {
    const bins = 10;
    const eps = 1e-6;

    const hist = (values: number[]) => {
      const counts = Array.from({ length: bins }, () => 0);
      for (const value of values) {
        const idx = Math.min(bins - 1, Math.floor(clampRate(value) * bins));
        counts[idx] += 1;
      }
      return counts.map((count) => count / values.length);
    };

    const baseDist = hist(baseline);
    const currDist = hist(current);

    let psi = 0;
    for (let i = 0; i < bins; i += 1) {
      const b = Math.max(baseDist[i], eps);
      const c = Math.max(currDist[i], eps);
      psi += (c - b) * Math.log(c / b);
    }

    return psi;
  }
}

class RollingMeanZScoreDetector implements Detector {
  private windowSize: number;
  private values: number[] = [];

  constructor(windowSize = 30) {
    this.windowSize = windowSize;
  }

  update(rate: number): DetectionResult {
    const value = clampRate(rate);
    this.values.push(value);

    if (this.values.length <= this.windowSize) {
      return { driftDetected: false, score: 0 };
    }

    const baseline = this.values.slice(-this.windowSize - 1, -1);
    const avg = mean(baseline);
    const sd = stddev(baseline);
    const z = sd > 1e-9 ? Math.abs((value - avg) / sd) : 0;
    const driftDetected = z > 2.5;

    if (this.values.length > this.windowSize * 2) {
      this.values.shift();
    }

    return { driftDetected, score: z };
  }

  reset(): void {
    this.values = [];
  }
}

function evaluateScenario(method: DriftMethod, scenario: Scenario) {
  const detector = method.create();
  const detections: number[] = [];
  const scores: number[] = [];

  for (let i = 0; i < scenario.rates.length; i += 1) {
    const result = detector.update(scenario.rates[i], i);
    if (result.driftDetected) detections.push(i);
    if (typeof result.score === 'number') scores.push(result.score);
  }

  detector.reset();

  const truePositives = detections.filter((idx) => isWithinAnyWindow(idx, scenario.driftWindows)).length;
  const falsePositives = detections.length - truePositives;
  const precision = detections.length > 0 ? truePositives / detections.length : 0;
  const recall = scenario.driftWindows.length > 0
    ? scenario.driftWindows.filter((w) => detections.some((idx) => idx >= w.start && idx <= w.end)).length / scenario.driftWindows.length
    : detections.length === 0 ? 1 : 0;

  return {
    method: method.name,
    detections: detections.length,
    truePositives,
    falsePositives,
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    firstDelay: firstDetectionDelay(detections, scenario.driftWindows),
    avgSignal: Number(mean(scores).toFixed(3)),
    last20Mean: Number(mean(scenario.rates.slice(-20)).toFixed(3)),
  } satisfies BenchmarkRow;
}

function csvEscape(value: unknown): string {
  if (value === null || typeof value === 'undefined') return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function flattenForCsv(evaluations: ScenarioEvaluation[]): string {
  const header = [
    'scenario',
    'source',
    'user_id',
    'tier',
    'vertical',
    'points',
    'method',
    'detections',
    'true_positives',
    'false_positives',
    'precision',
    'recall',
    'first_delay',
    'avg_signal',
    'last20_mean',
  ];

  const lines: string[] = [header.join(',')];

  for (const evaluation of evaluations) {
    for (const row of evaluation.rows) {
      lines.push([
        csvEscape(evaluation.scenario),
        csvEscape(evaluation.metadata?.source || 'synthetic'),
        csvEscape(evaluation.metadata?.userId || ''),
        csvEscape(evaluation.metadata?.tier || ''),
        csvEscape(evaluation.metadata?.vertical || ''),
        csvEscape(evaluation.metadata?.points || ''),
        csvEscape(row.method),
        csvEscape(row.detections),
        csvEscape(row.truePositives),
        csvEscape(row.falsePositives),
        csvEscape(row.precision),
        csvEscape(row.recall),
        csvEscape(row.firstDelay),
        csvEscape(row.avgSignal),
        csvEscape(row.last20Mean),
      ].join(','));
    }
  }

  return `${lines.join('\n')}\n`;
}

function parseListArg(argv: string[], flag: string): string[] {
  const values: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === flag && argv[i + 1]) {
      values.push(argv[i + 1]);
      i += 1;
    } else if (token.startsWith(`${flag}=`)) {
      values.push(token.slice(flag.length + 1));
    }
  }

  return values
    .flatMap((raw) => raw.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
}

function parseSingleArg(argv: string[], flag: string): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === flag && argv[i + 1]) {
      return argv[i + 1];
    }
    if (token.startsWith(`${flag}=`)) {
      return token.slice(flag.length + 1);
    }
  }
  return undefined;
}

function parseNumberArg(argv: string[], flag: string, fallback: number): number {
  const raw = parseSingleArg(argv, flag);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseExportMode(raw: string | undefined): ExportMode {
  const normalized = String(raw || 'both').toLowerCase().trim();
  if (normalized === 'none' || normalized === 'csv' || normalized === 'json' || normalized === 'both') {
    return normalized;
  }
  return 'both';
}

function parseRuntimeOptions(argv: string[]): RuntimeOptions {
  const modeRaw = String(parseSingleArg(argv, '--mode') || 'both').toLowerCase();
  const mode = modeRaw === 'synthetic' || modeRaw === 'db' || modeRaw === 'both' ? modeRaw : 'both';

  return {
    mode,
    users: parseListArg(argv, '--user'),
    tiers: parseListArg(argv, '--tier').map((tier) => tier.toLowerCase()),
    vertical: parseSingleArg(argv, '--vertical'),
    from: parseSingleArg(argv, '--from'),
    to: parseSingleArg(argv, '--to'),
    minPoints: Math.max(20, parseNumberArg(argv, '--min-points', 60)),
    maxPoints: Math.max(40, parseNumberArg(argv, '--max-points', 400)),
    maxUsers: Math.max(1, parseNumberArg(argv, '--max-users', 20)),
    driftRadius: Math.max(1, parseNumberArg(argv, '--drift-radius', 6)),
    exportMode: parseExportMode(parseSingleArg(argv, '--export')),
    outDir: parseSingleArg(argv, '--out-dir') || path.resolve(process.cwd(), 'server', 'reports', 'drift-benchmark'),
  };
}

function mergeOverlappingWindows(windows: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  if (windows.length <= 1) return windows;
  const sorted = [...windows].sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end + 1) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

function inferDriftWindows(rows: DbVisibilityRow[], radius: number): Array<{ start: number; end: number }> {
  const windows = rows
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => {
      const driftType = String(row.drift_type || 'none').toLowerCase();
      const semantic = Number(row.semantic_drift_index || 0);
      return driftType === 'abrupt' || driftType === 'gradual' || semantic >= 0.35;
    })
    .map(({ idx }) => ({ start: Math.max(0, idx - radius), end: Math.min(rows.length - 1, idx + radius) }));

  return mergeOverlappingWindows(windows);
}

async function loadDbScenarios(options: RuntimeOptions): Promise<Scenario[]> {
  const whereClauses = ['dv.visibility_score IS NOT NULL'];
  const params: unknown[] = [];

  if (options.users.length > 0) {
    params.push(options.users);
    whereClauses.push(`dv.user_id = ANY($${params.length}::uuid[])`);
  }

  if (options.tiers.length > 0) {
    params.push(options.tiers);
    whereClauses.push(`LOWER(u.tier) = ANY($${params.length}::text[])`);
  }

  if (options.vertical) {
    params.push(options.vertical);
    whereClauses.push(`de.vertical = $${params.length}`);
  }

  if (options.from) {
    params.push(options.from);
    whereClauses.push(`dv.last_seen >= $${params.length}::timestamptz`);
  }

  if (options.to) {
    params.push(options.to);
    whereClauses.push(`dv.last_seen <= $${params.length}::timestamptz`);
  }

  params.push(options.maxPoints);
  params.push(options.maxUsers);

  const sql = `
    WITH ranked AS (
      SELECT
        dv.user_id,
        COALESCE(u.tier, 'unknown') AS tier,
        dv.visibility_score,
        dv.last_seen,
        COALESCE(dv.drift_type, 'none') AS drift_type,
        dv.semantic_drift_index,
        de.vertical,
        ROW_NUMBER() OVER (PARTITION BY dv.user_id ORDER BY dv.last_seen DESC) AS rn
      FROM dataset_visibility dv
      JOIN users u ON u.id = dv.user_id
      LEFT JOIN dataset_entries de ON de.id = dv.dataset_entry_id
      WHERE ${whereClauses.join(' AND ')}
    ), limited AS (
      SELECT *
      FROM ranked
      WHERE rn <= $${params.length - 1}
    ), top_users AS (
      SELECT user_id
      FROM limited
      GROUP BY user_id
      ORDER BY MAX(last_seen) DESC
      LIMIT $${params.length}
    )
    SELECT
      l.user_id,
      l.tier,
      l.visibility_score,
      l.last_seen,
      l.drift_type,
      l.semantic_drift_index,
      l.vertical
    FROM limited l
    JOIN top_users tu ON tu.user_id = l.user_id
    ORDER BY l.user_id ASC, l.last_seen ASC
  `;

  const result = await pool.query(sql, params);
  const rows = result.rows as DbVisibilityRow[];

  const grouped = new Map<string, DbVisibilityRow[]>();
  for (const row of rows) {
    const key = `${row.user_id}|${row.tier}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.push(row);
    } else {
      grouped.set(key, [row]);
    }
  }

  const scenarios: Scenario[] = [];
  for (const [key, streamRows] of grouped.entries()) {
    const [userId, tier] = key.split('|');
    if (streamRows.length < options.minPoints) continue;

    const trimmed = streamRows.slice(-options.maxPoints);
    const rates = trimmed.map((row) => normalizeRate(Number(row.visibility_score || 0)));
    const driftWindows = inferDriftWindows(trimmed, options.driftRadius);

    const verticalSet = new Set(trimmed.map((row) => String(row.vertical || '')).filter(Boolean));
    const vertical = verticalSet.size === 1 ? Array.from(verticalSet)[0] : undefined;

    scenarios.push({
      name: `DB:${tier}:${userId.slice(0, 8)}`,
      rates,
      driftWindows,
      metadata: {
        source: 'db',
        userId,
        tier,
        vertical,
        points: rates.length,
      },
    });
  }

  return scenarios;
}

function createSyntheticScenarios(): Scenario[] {
  return [
    {
      name: 'Stable',
      rates: generateStable(220, 0.85, 0.015),
      driftWindows: [],
      metadata: { source: 'synthetic', points: 220 },
    },
    {
      name: 'Abrupt Drop',
      rates: generateAbruptDrop(80, 140, 0.82, 0.35),
      driftWindows: [{ start: 80, end: 110 }],
      metadata: { source: 'synthetic', points: 220 },
    },
    {
      name: 'Gradual Erosion',
      rates: generateGradualErosion(220, 0.88, 0.34),
      driftWindows: [{ start: 95, end: 160 }],
      metadata: { source: 'synthetic', points: 220 },
    },
    {
      name: 'Recurrent Regimes',
      rates: [
        ...generateStable(50, 0.8, 0.02),
        ...generateStable(30, 0.42, 0.02),
        ...generateStable(60, 0.81, 0.02),
        ...generateStable(40, 0.37, 0.02),
      ],
      driftWindows: [
        { start: 50, end: 78 },
        { start: 140, end: 170 },
      ],
      metadata: { source: 'synthetic', points: 180 },
    },
  ];
}

async function exportResults(options: RuntimeOptions, evaluations: ScenarioEvaluation[]): Promise<void> {
  if (options.exportMode === 'none') return;

  await fs.mkdir(options.outDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = path.join(options.outDir, `drift-benchmark-${timestamp}`);

  if (options.exportMode === 'json' || options.exportMode === 'both') {
    const jsonPath = `${base}.json`;
    const payload = {
      generatedAt: new Date().toISOString(),
      options,
      evaluations,
    };
    await fs.writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.warn(`JSON export: ${jsonPath}`);
  }

  if (options.exportMode === 'csv' || options.exportMode === 'both') {
    const csvPath = `${base}.csv`;
    const csv = flattenForCsv(evaluations);
    await fs.writeFile(csvPath, csv, 'utf8');
    console.warn(`CSV export: ${csvPath}`);
  }
}

async function runBenchmark(): Promise<void> {
  const options = parseRuntimeOptions(process.argv.slice(2));

  console.warn('');
  console.warn('AiVIS Cite Ledger Drift Detection Benchmark');
  console.warn('================================');
  console.warn(`Mode: ${options.mode}`);

  const methods: DriftMethod[] = [
    { name: 'Jaccard (Existing)', create: () => new JaccardFingerprintDrift() },
    { name: 'ADWIN', create: () => new AdwinDetector() },
    { name: 'Simple DDM', create: () => new SimpleDDMDetector() },
    { name: 'PSI', create: () => new PSIDetector() },
    { name: 'Rolling Mean Z', create: () => new RollingMeanZScoreDetector() },
  ];

  const scenarios: Scenario[] = [];
  if (options.mode === 'synthetic' || options.mode === 'both') {
    scenarios.push(...createSyntheticScenarios());
  }

  if (options.mode === 'db' || options.mode === 'both') {
    try {
      const dbScenarios = await loadDbScenarios(options);
      scenarios.push(...dbScenarios);
      console.warn(`Loaded ${dbScenarios.length} DB-backed stream scenario(s).`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const missingDbUrl = /DATABASE_URL not configured/i.test(message);

      if (options.mode === 'both') {
        console.warn(
          missingDbUrl
            ? 'DB mode skipped: DATABASE_URL is not configured in this shell session.'
            : `DB mode skipped: ${message}`,
        );
      } else {
        throw new Error(
          missingDbUrl
            ? 'DATABASE_URL not configured. Set DATABASE_URL (or PG_URI) and rerun --mode db.'
            : message,
        );
      }
    }
  }

  if (scenarios.length === 0) {
    console.warn('No scenarios to evaluate. Adjust --mode or DB filters.');
    return;
  }

  const evaluations: ScenarioEvaluation[] = [];

  for (const scenario of scenarios) {
    console.warn('');
    console.warn(`Scenario: ${scenario.name}`);
    if (scenario.metadata?.source === 'db') {
      console.warn(
        `Source: db | user=${scenario.metadata.userId} | tier=${scenario.metadata.tier} | points=${scenario.metadata.points}`,
      );
    }
    console.warn('-'.repeat(40));

    const rows = methods.map((method) => evaluateScenario(method, scenario));
    console.warn(rows);
    evaluations.push({ scenario: scenario.name, rows, metadata: scenario.metadata });
  }

  await exportResults(options, evaluations);

  console.warn('');
  console.warn('Benchmark complete.');
  console.warn('Interpretation hints:');
  console.warn('- Stable: lower false positives is better.');
  console.warn('- Drift scenarios: lower firstDelay with solid precision/recall is better.');
  console.warn('DB mode flags: --user <uuid> --tier <tier> --vertical <vertical> --from <iso> --to <iso>');
  console.warn('Export flags: --export none|csv|json|both --out-dir <path>');

}

void runBenchmark().catch((error) => {
  console.error('Benchmark failed:', error);
  process.exitCode = 1;
});

