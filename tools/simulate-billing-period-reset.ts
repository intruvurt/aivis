#!/usr/bin/env node
import { deriveUsagePeriod } from '../server/src/services/entitlements.ts';

const interval = process.argv[2] || 'yearly';
const now = process.argv[3] ? new Date(process.argv[3]) : new Date();
const period = deriveUsagePeriod({
  planKey: 'signal',
  interval,
  currentPeriodStart: '2026-01-15T00:00:00.000Z',
  currentPeriodEnd: '2027-01-15T00:00:00.000Z',
  now,
});
console.log(JSON.stringify({ interval, now: now.toISOString(), period }, null, 2));
