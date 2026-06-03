/**
 * AiVIS Email Triage — server-side side effects.
 *
 * Consumes a TriageDecision and runs the actions that belong on the AiVIS
 * server: Slack ops alert, support-ticket creation, acknowledgement email.
 * Mailbox/forwarding actions (route, forward, reject, drop, label, retention)
 * are NOT handled here — those belong to the transport layer (a Cloudflare Email
 * Worker or Gmail filters) and are intentionally deferred.
 *
 * Wiring notes (two real impedance points, both env-configured):
 *  - Slack: the in-app webhookService is workspace-scoped, which does not fit an
 *    ops alert. This posts to OPS_SLACK_WEBHOOK_URL directly, validating the host
 *    the same way the rest of the codebase does (hooks.slack.com/services/...).
 *  - Tickets: support_tickets.user_id is NOT NULL and the in-app createTicket
 *    handler requires an authenticated user. An inbound email has no user, so
 *    intake tickets are attributed to SUPPORT_INTAKE_USER_ID (a seeded system
 *    user). If it is unset, ticket creation is skipped (logged), never faked.
 */

import { randomUUID } from 'crypto';
import { getPool } from '../postgresql.js';
import type { TriageDecision, TriageEmail } from './classifier.js';

const OPS_SLACK_WEBHOOK_URL = process.env.OPS_SLACK_WEBHOOK_URL || '';
const SUPPORT_INTAKE_USER_ID = process.env.SUPPORT_INTAKE_USER_ID || '';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const FROM_EMAIL = process.env.FROM_EMAIL || 'AiVIS Cite Ledger <noreply@mailer.aivis.biz>';

export interface TriageEffectResult {
  slackSent: boolean;
  ticketId: string | null;
  ackSent: boolean;
  skipped: string[];
}

function isValidSlackWebhook(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === 'hooks.slack.com' && u.pathname.startsWith('/services/');
  } catch {
    return false;
  }
}

async function postSlack(text: string): Promise<boolean> {
  if (!isValidSlackWebhook(OPS_SLACK_WEBHOOK_URL)) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch(OPS_SLACK_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn('[email-triage] Slack post failed:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

async function createIntakeTicket(decision: TriageDecision, email: TriageEmail): Promise<string | null> {
  if (!SUPPORT_INTAKE_USER_ID) return null; // not configured — skip, never fabricate
  try {
    const pool = getPool();
    const ticketNumber = `EML-${Date.now()}-${randomUUID().slice(0, 6)}`;
    const description =
      `Inbound support email from ${email.from}\n\n` +
      `Subject: ${email.subject}\n\n` +
      `${(email.bodyText || '').slice(0, 4000)}`;
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO support_tickets (ticket_number, user_id, subject, category, priority, description, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        ticketNumber,
        SUPPORT_INTAKE_USER_ID,
        String(email.subject || '').slice(0, 200) || 'Inbound support email',
        'general',
        decision.priority <= 2 ? 'high' : 'normal',
        description,
        JSON.stringify({ source: 'email_triage', from: email.from, reasons: decision.reasons }),
      ],
    );
    return rows[0]?.id ?? null;
  } catch (err) {
    console.warn('[email-triage] ticket create failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function sendAck(email: TriageEmail): Promise<boolean> {
  if (!RESEND_API_KEY.startsWith('re_')) return false; // same gate emailService uses
  const to = email.from.replace(/^.*<|>.*$/g, '').trim();
  if (!/.+@.+\..+/.test(to)) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to,
        subject: `Re: ${String(email.subject || 'your message').slice(0, 180)}`,
        text:
          'Thanks for reaching out to AiVIS Cite Ledger. Your message has been received and ' +
          'routed to our support queue. We will follow up shortly.\n\n— AiVIS Cite Ledger Support',
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[email-triage] ack send failed:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Run the server-side actions implied by a triage decision. Idempotency and
 * mailbox routing are the caller's responsibility. Every effect degrades to a
 * logged skip when its integration is not configured — nothing is faked.
 */
export async function executeTriageSideEffects(
  decision: TriageDecision,
  email: TriageEmail,
): Promise<TriageEffectResult> {
  const result: TriageEffectResult = { slackSent: false, ticketId: null, ackSent: false, skipped: [] };

  if (decision.actions.includes('slack_alert')) {
    const line = `:incoming_envelope: *[${decision.label}] P${decision.priority}* from ${email.from}\n` +
      `> ${String(email.subject || '(no subject)').slice(0, 200)}\n` +
      `_${decision.reasons.join('; ')}_`;
    result.slackSent = await postSlack(line);
    if (!result.slackSent) result.skipped.push('slack (OPS_SLACK_WEBHOOK_URL unset or invalid)');
  }

  if (decision.actions.includes('create_ticket')) {
    result.ticketId = await createIntakeTicket(decision, email);
    if (!result.ticketId) result.skipped.push('ticket (SUPPORT_INTAKE_USER_ID unset)');
  }

  if (decision.actions.includes('send_ack')) {
    result.ackSent = await sendAck(email);
    if (!result.ackSent) result.skipped.push('ack (RESEND_API_KEY unset)');
  }

  return result;
}
