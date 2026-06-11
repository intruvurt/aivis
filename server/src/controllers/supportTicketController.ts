// server/src/controllers/supportTicketController.ts
import type { Request, Response } from 'express';
import { getPool } from '../services/postgresql.js';
import crypto from 'node:crypto';
import type {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../../shared/types.js';

/* ────────────────────────────────────────────────────────────────────────── */

const VALID_CATEGORIES: SupportTicketCategory[] = [
  'billing', 'technical', 'account', 'audit_results',
  'api_integration', 'feature_request', 'bug_report', 'general',
];
const VALID_PRIORITIES: SupportTicketPriority[] = ['low', 'normal', 'high', 'urgent'];
const VALID_STATUSES: SupportTicketStatus[] = [
  'open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed',
];

function generateTicketNumber(): string {
  const ts = new Date().getTime().toString(36).toUpperCase().slice(-4);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TK-${ts}${rand}`;
}

interface SensitiveSnippetEscalationInput {
  url?: string;
  snippets?: Array<{
    evidenceKey?: string;
    snippet?: string;
    flagged?: boolean;
  }>;
  citeCount?: number;
  findingCount?: number;
}

/* ────────────────────────────────────────────────────────────────────────── */
/* POST /api/support/tickets - Create a new ticket                           */
/* ────────────────────────────────────────────────────────────────────────── */
export async function createTicket(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const { subject, category, priority, description, metadata } = req.body as {
      subject?: string;
      category?: string;
      priority?: string;
      description?: string;
      metadata?: Record<string, unknown>;
    };

    // Zod shape validation for the feedback-like fields
    const { feedbackSchema, sanitizeHtmlServer } = await import('../middleware/securityMiddleware.js');
    // feedbackSchema covers the core risk fields; we validate the most critical ones
    const feedbackParsed = feedbackSchema.safeParse({
      message: description || '',
      category: category === 'bug_report' ? 'bug' : category === 'feature_request' ? 'feature' : 'other',
    });
    if (!feedbackParsed.success) {
      return res.status(400).json({ error: feedbackParsed.error.issues[0]?.message || 'Invalid input' });
    }

    if (!subject || typeof subject !== 'string' || subject.trim().length < 3 || subject.trim().length > 200) {
      return res.status(400).json({ error: 'Subject must be 3–200 characters' });
    }
    if (!description || typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 5000) {
      return res.status(400).json({ error: 'Description must be 10–5000 characters' });
    }

    const safeCategory = VALID_CATEGORIES.includes(category as SupportTicketCategory)
      ? (category as SupportTicketCategory)
      : 'general';
    const safePriority = VALID_PRIORITIES.includes(priority as SupportTicketPriority)
      ? (priority as SupportTicketPriority)
      : 'normal';

    const ticketNumber = generateTicketNumber();
    const safeMetadata = metadata && typeof metadata === 'object' ? metadata : {};

    const pool = getPool();
    const { rows } = await pool.query(
      `INSERT INTO support_tickets (ticket_number, user_id, subject, category, priority, description, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [ticketNumber, user.id, sanitizeHtmlServer(subject.trim()), safeCategory, safePriority, sanitizeHtmlServer(description.trim()), JSON.stringify(safeMetadata)],
    );

    // Insert initial message
    await pool.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_id, message)
       VALUES ($1, 'user', $2, $3)`,
      [rows[0].id, user.id, sanitizeHtmlServer(description.trim())],
    );

    return res.status(201).json({ success: true, ticket: rows[0] });
  } catch (err: any) {
    console.error('[Support] Create ticket error:', err.message);
    return res.status(500).json({ error: 'Failed to create support ticket' });
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* GET /api/support/tickets - List user's tickets                            */
/* ────────────────────────────────────────────────────────────────────────── */
export async function listTickets(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const status = req.query.status as string | undefined;
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    let query = `SELECT * FROM support_tickets WHERE user_id = $1`;
    const params: unknown[] = [user.id];

    if (status && VALID_STATUSES.includes(status as SupportTicketStatus)) {
      query += ` AND status = $${params.length + 1}`;
      params.push(status);
    }

    query += ` ORDER BY updated_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const pool = getPool();
    const { rows } = await pool.query(query, params);

    const countResult = await pool.query(
      `SELECT COUNT(*)::int as total FROM support_tickets WHERE user_id = $1`,
      [user.id],
    );

    return res.json({
      success: true,
      tickets: rows,
      total: countResult.rows[0]?.total ?? 0,
    });
  } catch (err: any) {
    console.error('[Support] List tickets error:', err.message);
    return res.status(500).json({ error: 'Failed to list tickets' });
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* GET /api/support/tickets/stream - Stream user's tickets via SSE          */
/* ────────────────────────────────────────────────────────────────────────── */
export async function streamTickets(req: Request, res: Response) {
  const user = req.user as any;
  if (!user?.id) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let isClosed = false;
  let chunkInterval: ReturnType<typeof setInterval> | null = null;
  let resolveTimer: ReturnType<typeof setTimeout> | null = null;

  const send = (event: string, data: Record<string, unknown>) => {
    if (isClosed) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const heartbeatInterval = setInterval(() => {
    if (!isClosed) res.write(': heartbeat\n\n');
  }, 20_000);

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    clearInterval(heartbeatInterval);
    if (chunkInterval) clearInterval(chunkInterval);
    if (resolveTimer) clearTimeout(resolveTimer);
    if (!res.writableEnded) res.end();
  };

  req.on('close', cleanup);

  try {
    const status = req.query.status as string | undefined;
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    let query = `SELECT * FROM support_tickets WHERE user_id = $1`;
    const params: unknown[] = [user.id];

    if (status && VALID_STATUSES.includes(status as SupportTicketStatus)) {
      query += ` AND status = $${params.length + 1}`;
      params.push(status);
    }

    query += ` ORDER BY updated_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const pool = getPool();

    send('phase', { phase: 'requesting', label: 'stream connected' });
    const { rows } = await pool.query(query, params);
    const total = rows.length;

    send('phase', {
      phase: 'receiving',
      label: total > 0 ? 'streaming ticket records' : 'no tickets found',
      expected: total,
    });

    if (total === 0) {
      send('phase', { phase: 'resolving', label: 'finalizing stream' });
      send('complete', { total: 0 });
      return cleanup();
    }

    let index = 0;
    chunkInterval = setInterval(() => {
      if (isClosed) return;

      if (index < rows.length) {
        send('chunk', {
          ticket: rows[index],
          index: index + 1,
          total,
        });
        index += 1;
        return;
      }

      if (chunkInterval) {
        clearInterval(chunkInterval);
        chunkInterval = null;
      }

      send('phase', { phase: 'resolving', label: 'finalizing stream' });
      resolveTimer = setTimeout(() => {
        send('complete', { total });
        cleanup();
      }, 120);
    }, 120);
  } catch (err: any) {
    console.error('[Support] Stream tickets error:', err.message);
    send('error', { message: 'Failed to stream tickets' });
    cleanup();
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* GET /api/support/tickets/:id - Get single ticket with messages            */
/* ────────────────────────────────────────────────────────────────────────── */
export async function getTicket(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const ticketId = req.params.id;
    const pool = getPool();

    const { rows } = await pool.query(
      `SELECT * FROM support_tickets WHERE id = $1 AND user_id = $2`,
      [ticketId, user.id],
    );

    if (!rows[0]) return res.status(404).json({ error: 'Ticket not found' });

    const messages = await pool.query(
      `SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY created_at ASC`,
      [ticketId],
    );

    return res.json({
      success: true,
      ticket: rows[0],
      messages: messages.rows,
    });
  } catch (err: any) {
    console.error('[Support] Get ticket error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch ticket' });
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* POST /api/support/tickets/:id/reply - Add message to ticket               */
/* ────────────────────────────────────────────────────────────────────────── */
export async function replyToTicket(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const ticketId = req.params.id;
    const { message } = req.body as { message?: string };

    if (!message || typeof message !== 'string' || message.trim().length < 1 || message.trim().length > 5000) {
      return res.status(400).json({ error: 'Message must be 1–5000 characters' });
    }

    const pool = getPool();

    // Verify ownership
    const ticket = await pool.query(
      `SELECT id, status FROM support_tickets WHERE id = $1 AND user_id = $2`,
      [ticketId, user.id],
    );
    if (!ticket.rows[0]) return res.status(404).json({ error: 'Ticket not found' });

    if (ticket.rows[0].status === 'closed') {
      return res.status(400).json({ error: 'Cannot reply to a closed ticket' });
    }

    // Sanitize message before storage
    const { sanitizeHtmlServer: sanitize } = await import('../middleware/securityMiddleware.js');

    const { rows } = await pool.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_id, message)
       VALUES ($1, 'user', $2, $3)
       RETURNING *`,
      [ticketId, user.id, sanitize(message.trim())],
    );

    // Update ticket timestamp and set to open if it was waiting on customer
    await pool.query(
      `UPDATE support_tickets SET updated_at = NOW(),
        status = CASE WHEN status = 'waiting_on_customer' THEN 'open' ELSE status END
       WHERE id = $1`,
      [ticketId],
    );

    return res.status(201).json({ success: true, message: rows[0] });
  } catch (err: any) {
    console.error('[Support] Reply error:', err.message);
    return res.status(500).json({ error: 'Failed to send reply' });
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* PATCH /api/support/tickets/:id/close - Close a ticket                     */
/* ────────────────────────────────────────────────────────────────────────── */
export async function closeTicket(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const ticketId = req.params.id;
    const pool = getPool();

    const { rows } = await pool.query(
      `UPDATE support_tickets SET status = 'closed', resolved_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [ticketId, user.id],
    );

    if (!rows[0]) return res.status(404).json({ error: 'Ticket not found' });

    return res.json({ success: true, ticket: rows[0] });
  } catch (err: any) {
    console.error('[Support] Close ticket error:', err.message);
    return res.status(500).json({ error: 'Failed to close ticket' });
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* POST /api/support/escalations/sensitive-snippet - Auto escalate scan risk */
/* ────────────────────────────────────────────────────────────────────────── */
export async function escalateSensitiveSnippetAlert(req: Request, res: Response) {
  try {
    const user = req.user as any;
    if (!user?.id) return res.status(401).json({ error: 'Authentication required' });

    const body = (req.body || {}) as SensitiveSnippetEscalationInput;
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
    const parsed = (() => {
      try {
        return new URL(rawUrl);
      } catch {
        return null;
      }
    })();

    if (!parsed || !/^https?:$/.test(parsed.protocol)) {
      return res.status(400).json({ error: 'A valid http(s) url is required' });
    }

    const snippets = Array.isArray(body.snippets) ? body.snippets : [];
    const flaggedSnippets = snippets
      .filter((s) => s && s.flagged)
      .map((s) => ({
        evidenceKey: String(s.evidenceKey || '').slice(0, 80),
        snippet: String(s.snippet || '').slice(0, 240),
      }))
      .filter((s) => s.evidenceKey || s.snippet)
      .slice(0, 5);

    if (flaggedSnippets.length === 0) {
      return res.status(400).json({ error: 'At least one flagged snippet is required' });
    }

    const scanContext = {
      citeCount: Number.isFinite(body.citeCount) ? Math.max(0, Number(body.citeCount)) : null,
      findingCount: Number.isFinite(body.findingCount)
        ? Math.max(0, Number(body.findingCount))
        : null,
    };

    const evidenceKeys = flaggedSnippets.map((s) => s.evidenceKey || 'unknown-evidence');
    const signatureSource = `${user.id}|${parsed.origin}${parsed.pathname}|${evidenceKeys.join('|')}`;
    const signature = crypto.createHash('sha256').update(signatureSource).digest('hex').slice(0, 20);

    const domainLabel = parsed.hostname.slice(0, 80);
    const subject = `Sensitive snippet exposure alert: ${domainLabel}`;

    const pool = getPool();
    const existing = await pool.query(
      `SELECT id, ticket_number
         FROM support_tickets
        WHERE user_id = $1
          AND subject = $2
          AND created_at >= NOW() - INTERVAL '24 hours'
        ORDER BY created_at DESC
        LIMIT 1`,
      [user.id, subject],
    );

    if (existing.rows[0]) {
      return res.status(200).json({
        success: true,
        escalated: false,
        deduplicated: true,
        ticket_id: existing.rows[0].id,
        ticket_number: existing.rows[0].ticket_number,
        signature,
      });
    }

    const { sanitizeHtmlServer } = await import('../middleware/securityMiddleware.js');

    const description = [
      `Sensitive snippet exposure risk was detected in replay snippets for ${parsed.origin}${parsed.pathname}.`,
      `Evidence keys: ${evidenceKeys.join(', ')}.`,
      'The UI redacted matched values and auto-escalated this event for review.',
    ].join(' ');

    const ticketNumber = generateTicketNumber();
    const metadata = {
      escalation_type: 'sensitive_snippet_exposure',
      source: 'result_view_alert',
      signature,
      url: `${parsed.origin}${parsed.pathname}`,
      evidence_keys: evidenceKeys,
      flagged_snippets: flaggedSnippets,
      scan_context: scanContext,
    };

    const inserted = await pool.query(
      `INSERT INTO support_tickets (ticket_number, user_id, subject, category, priority, description, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, ticket_number`,
      [
        ticketNumber,
        user.id,
        sanitizeHtmlServer(subject),
        'technical',
        'high',
        sanitizeHtmlServer(description),
        JSON.stringify(metadata),
      ],
    );

    await pool.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_id, message)
       VALUES ($1, 'user', $2, $3)`,
      [inserted.rows[0].id, user.id, sanitizeHtmlServer(description)],
    );

    return res.status(201).json({
      success: true,
      escalated: true,
      ticket_id: inserted.rows[0].id,
      ticket_number: inserted.rows[0].ticket_number,
      signature,
    });
  } catch (err: any) {
    console.error('[Support] Sensitive snippet escalation error:', err.message);
    return res.status(500).json({ error: 'Failed to escalate sensitive snippet alert' });
  }
}
