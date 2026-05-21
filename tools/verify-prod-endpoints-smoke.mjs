const apiBase = process.env.AIVIS_BASE_URL || "http://localhost:3001";
const webBase =
  process.env.AIVIS_TEST_URL ||
  process.env.FRONTEND_URL ||
  "http://localhost:5173";
const endpoints = [
  { base: apiBase, path: "/api/health", expected: 200 },
  { base: apiBase, path: "/api/pricing", expected: 200 },
  { base: apiBase, path: "/openapi.json", expected: 200 },
  { base: webBase, path: "/sitemap.xml", expected: 200 },
];

console.log(`[prod-endpoints-smoke] apiBase=${apiBase} webBase=${webBase}`);

let failures = 0;
for (const endpoint of endpoints) {
  try {
    const res = await fetch(new URL(endpoint.path, endpoint.base));
    if (!res.ok || res.status !== endpoint.expected) {
      failures += 1;
      console.error(
        `FAIL: ${endpoint.path} -> HTTP ${res.status} (expected ${endpoint.expected})`,
      );
    } else {
      console.log(`PASS: ${endpoint.path} -> HTTP ${res.status}`);
    }
  } catch (error) {
    failures += 1;
    console.error(`FAIL: ${endpoint.path} -> ${error.message}`);
  }
}

if (failures > 0) process.exitCode = 1;
