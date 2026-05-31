#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const fixture = process.argv[2] || 'server/src/tests/fixtures/stripe-checkout-scorefix.json';
const resolved = path.resolve(fixture);
const event = JSON.parse(fs.readFileSync(resolved, 'utf8'));
console.log(JSON.stringify({
  note: 'Local-only Stripe fixture. Sign with Stripe CLI before posting to /api/payment/webhook.',
  command: `stripe trigger ${event.type}`,
  fixture: resolved,
  event,
}, null, 2));
