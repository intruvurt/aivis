import { assertCheck, fileExists, summarize } from './_script-utils.mjs';

const results = [];
for (const file of [
  'routes.json',
  'server/src/routes/openApiSpec.ts',
  'server/src/routes/healthRoutes.ts',
]) {
  assertCheck(results, fileExists(file), `crawl surface artifact exists: ${file}`);
}

summarize(results, 'Prod crawl surface smoke');
