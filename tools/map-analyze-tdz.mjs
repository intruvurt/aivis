import fs from 'node:fs';
import path from 'node:path';
import { SourceMapConsumer } from 'source-map';

const assetsDir = path.resolve('client/dist/assets');
const chunk = fs.readdirSync(assetsDir).find((f) => /^AnalyzePage-.*\.js$/.test(f));
if (!chunk) throw new Error('AnalyzePage chunk not found');

const mapPath = path.join(assetsDir, `${chunk}.map`);
const rawMap = JSON.parse(fs.readFileSync(mapPath, 'utf8'));

const line = Number(process.argv[2] || 2);
const column = Number(process.argv[3] || 9972);

const consumer = await new SourceMapConsumer(rawMap);
const pos = consumer.originalPositionFor({ line, column });

console.log({
  chunk,
  generated: { line, column },
  original: pos,
});

if (typeof consumer.destroy === 'function') consumer.destroy();
