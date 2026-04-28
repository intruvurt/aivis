const base = process.env.AIVIS_BASE_URL || 'http://localhost:3001';
const endpoints = ['/api/health', '/api/openapi.json'];

console.log(`[prod-endpoints-smoke] base=${base}`);

let failures = 0;
for (const endpoint of endpoints) {
  try {
    const res = await fetch(new URL(endpoint, base));
    if (!res.ok) {
      failures += 1;
      console.error(`FAIL: ${endpoint} -> HTTP ${res.status}`);
    } else {
      console.log(`PASS: ${endpoint} -> HTTP ${res.status}`);
    }
  } catch (error) {
    failures += 1;
    console.error(`FAIL: ${endpoint} -> ${error.message}`);
  }
}

if (failures > 0) process.exitCode = 1;
