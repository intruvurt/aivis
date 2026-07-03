import { deriveHeadingStructureScore } from '../dist/server/src/services/headingStructureProjection.js';

const score = deriveHeadingStructureScore([
  { key: 'question_headings', status: 'present', value: true },
  { key: 'chunk_quality', status: 'present', value: true },
  { key: 'heading_hierarchy', status: 'partial', value: { score: 35 } },
  { key: 'h1_heading', status: 'present', value: ['Title'] },
]);

if (score !== 67.5) {
  console.error(`unexpected-heading-score:${score}`);
  process.exit(1);
}

console.log(`heading-score-ok:${score}`);
