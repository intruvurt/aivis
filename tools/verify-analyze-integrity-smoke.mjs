import { assertCheck, readUtf8, summarize } from './_script-utils.mjs';

const results = [];
const serverSource = readUtf8('server/src/server.ts');

assertCheck(
  results,
  /app\.post\(\s*"\/api\/analyze",\s*authRequired,\s*usageGate,\s*incrementUsage,/s.test(serverSource),
  '/api/analyze uses authRequired -> usageGate -> incrementUsage middleware order',
);

assertCheck(
  results,
  /normalizePublicHttpUrl\(/.test(serverSource),
  'analyze pipeline uses URL normalization guard',
);

assertCheck(
  results,
  /isPrivateOrLocalHost\(/.test(serverSource),
  'analyze pipeline includes private/local host rejection guard',
);

assertCheck(
  results,
  /triple_check_enabled/.test(serverSource) && /model_count/.test(serverSource),
  'analyze response tracks triple_check_enabled and model_count',
);

summarize(results, 'Analyze integrity smoke');
