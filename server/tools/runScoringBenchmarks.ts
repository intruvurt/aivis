import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import type { SSFREvidenceItem } from '../../shared/types.js';
import { scoreEvidence } from '../src/services/scoringEngine.js';

type BenchmarkFixture = {
  id: string;
  expected_range: [number, number];
  known_issues: string[];
  evidence: SSFREvidenceItem[];
};

function loadFixtures(): BenchmarkFixture[] {
  const dir = path.join(process.cwd(), 'src', 'tests', 'benchmarks');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  return files.map((file) => {
    const fullPath = path.join(dir, file);
    return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as BenchmarkFixture;
  });
}

function run(): number {
  const fixtures = loadFixtures();
  let failures = 0;

  console.log('Scoring Benchmark Results');
  console.log('=========================');

  for (const fixture of fixtures) {
    const result = scoreEvidence(fixture.evidence);
    const [min, max] = fixture.expected_range;
    const inRange = result.overall_score >= min && result.overall_score <= max;

    if (!inRange) failures += 1;

    const status = inRange ? 'PASS' : 'FAIL';
    console.log(
      `${status} ${fixture.id} score=${result.overall_score} expected=[${min}, ${max}] issues=${fixture.known_issues.join('; ')}`,
    );
  }

  console.log('-------------------------');
  console.log(`Fixtures: ${fixtures.length}, Failures: ${failures}`);

  return failures === 0 ? 0 : 1;
}

process.exit(run());
