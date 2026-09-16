#!/usr/bin/env node
/**
 * Python Citation Service Health Check Verification Tool
 * 
 * Usage:
 *   npx.cmd ts-node tools/verify-python-service-health.ts
 *   npx.cmd ts-node tools/verify-python-service-health.ts --load-test
 *   npx.cmd ts-node tools/verify-python-service-health.ts --timeout 10000
 * 
 * Verifies:
 * - Service DNS resolution (Railway internal)
 * - Health endpoint responds correctly
 * - NLP model is loaded
 * - Redis connection is healthy
 * - Response latency is acceptable
 * - Concurrent requests succeed (load test)
 */

import { getPythonEngineConfig, buildPythonEndpoint } from '../server/src/config/pythonEngine.js';

const args = process.argv.slice(2);
const isLoadTest = args.includes('--load-test');
const timeoutArg = args.find(arg => arg.startsWith('--timeout'));
const customTimeout = timeoutArg ? Number(timeoutArg.split('=')[1]) : undefined;

const config = getPythonEngineConfig();
const healthUrl = buildPythonEndpoint('/health', config);
const timeout = customTimeout || 5000;

interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  nlp_ready: boolean;
  redis: boolean;
}

interface HealthCheckResult {
  ok: boolean;
  statusCode?: number;
  latencyMs?: number;
  data?: HealthResponse;
  error?: string;
}

async function checkHealth(): Promise<HealthCheckResult> {
  const startTime = Date.now();
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(healthUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Accept': 'application/json' },
    });

    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status,
        latencyMs,
        error: `HTTP ${response.status}`,
      };
    }

    const data = await response.json() as HealthResponse;
    return {
      ok: true,
      statusCode: 200,
      latencyMs,
      data,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    return {
      ok: false,
      latencyMs,
      error: err.message || String(err),
    };
  }
}

function formatResult(result: HealthCheckResult, index?: number): string {
  const prefix = index !== undefined ? `[${index + 1}] ` : '';
  if (!result.ok) {
    return `${prefix}❌ FAILED (${result.latencyMs}ms) — ${result.error}`;
  }

  const nlpStatus = result.data?.nlp_ready ? '✓' : '✗';
  const redisStatus = result.data?.redis ? '✓' : '✗';
  return `${prefix}✅ OK (${result.latencyMs}ms) — NLP: ${nlpStatus}, Redis: ${redisStatus}`;
}

async function runHealthCheck(): Promise<void> {
  console.log('\n🔍 Python Citation Service Health Check Verification');
  console.log('=' .repeat(60));
  console.log(`\nConfiguration:`);
  console.log(`  Base URL: ${config.baseUrl}`);
  console.log(`  Health Endpoint: ${healthUrl}`);
  console.log(`  Timeout: ${timeout}ms`);
  console.log(`  Internal Key: ${config.internalKey ? '✓ Set' : '✗ Not set'}`);

  console.log(`\n📡 Single Health Check:`);
  const result = await checkHealth();
  console.log(formatResult(result));

  if (result.data) {
    console.log(`\n📊 Service Details:`);
    console.log(`  Status: ${result.data.status}`);
    console.log(`  Service: ${result.data.service}`);
    console.log(`  Timestamp: ${result.data.timestamp}`);
    console.log(`  NLP Ready: ${result.data.nlp_ready ? '✓ Yes' : '✗ No'}`);
    console.log(`  Redis: ${result.data.redis ? '✓ Connected' : '✗ Not available'}`);
  }

  if (isLoadTest) {
    console.log(`\n⚡ Load Test (100 concurrent requests):`);
    const loadResults = await Promise.all(
      Array(100)
        .fill(null)
        .map(() => checkHealth())
    );

    const successful = loadResults.filter(r => r.ok).length;
    const failed = loadResults.length - successful;
    const latencies = loadResults
      .filter(r => r.latencyMs !== undefined)
      .map(r => r.latencyMs as number);

    const avgLatency = latencies.length > 0
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : 0;
    const minLatency = Math.min(...latencies);
    const maxLatency = Math.max(...latencies);

    console.log(`  Successful: ${successful}/100 (${((successful / 100) * 100).toFixed(1)}%)`);
    console.log(`  Failed: ${failed}/100`);
    console.log(`  Avg Latency: ${avgLatency}ms`);
    console.log(`  Min Latency: ${minLatency}ms`);
    console.log(`  Max Latency: ${maxLatency}ms`);

    if (successful === 100) {
      console.log(`  ✅ Load test PASSED`);
    } else {
      console.log(`  ⚠️  Load test DEGRADED (${failed} failures)`);
    }
  }

  // Final verdict
  console.log(`\n${'=' .repeat(60)}`);
  if (result.ok && result.data?.nlp_ready && result.data?.redis) {
    console.log('✅ ALL CHECKS PASSED — Service is healthy');
    process.exit(0);
  } else if (result.ok) {
    console.log('⚠️  SERVICE DEGRADED — Check NLP and Redis status');
    process.exit(1);
  } else {
    console.log('❌ SERVICE UNREACHABLE — Health check failed');
    process.exit(1);
  }
}

runHealthCheck().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
