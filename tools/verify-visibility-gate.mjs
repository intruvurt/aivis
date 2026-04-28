import { assertCheck, readUtf8, summarize } from './_script-utils.mjs';

const source = readUtf8('server/src/services/forensicPipeline.ts');
const results = [];

assertCheck(results, /INSERT INTO citation_ledger/.test(source), 'ledger writes occur in forensic pipeline');
assertCheck(results, /INSERT INTO visibility_registry/.test(source), 'registry derivation occurs from pipeline service');
assertCheck(results, /mentioned\s*=\s*TRUE\s+AND\s+cited\s*=\s*FALSE/s.test(source), 'citation gap logic marks mentioned-but-not-cited claims');

summarize(results, 'Visibility gate smoke');
