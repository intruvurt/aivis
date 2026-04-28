import { assertCheck, fileExists, summarize } from './_script-utils.mjs';

const results = [];

for (const routeFile of [
  'server/src/routes/pipelineRoutes.ts',
  'server/src/routes/mcpServer.ts',
  'server/src/routes/webMcp.ts',
  'server/src/routes/externalApiV1.ts',
  'server/src/routes/oauthRoutes.ts',
  'server/src/routes/citations.ts',
]) {
  assertCheck(results, fileExists(routeFile), `feature route exists: ${routeFile}`);
}

for (const middlewareFile of [
  'server/src/middleware/authRequired.ts',
  'server/src/middleware/usageGate.ts',
  'server/src/middleware/incrementUsage.ts',
]) {
  assertCheck(results, fileExists(middlewareFile), `core gate exists: ${middlewareFile}`);
}

summarize(results, 'Feature status smoke');
