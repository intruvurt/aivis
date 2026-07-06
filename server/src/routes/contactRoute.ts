/**
 * Public contact form endpoint.
 * No auth required — rate-limited to 5 req/hour per IP.
 * Routes inbound messages to the appropriate team inbox via Resend.
 */

import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import httpFetch from '../lib/httpClient.js';

const router = Router();

import { isPlaceholderValue } from '../config/envValidation.js';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const RESEND_VALID =
  RESEND_API_KEY.length > 0 &&
  !isPlaceholderValue(RESEND_API_KEY) &&
  RESEND_API_KEY.startsWith('re_');
const FROM_EMAIL =
  process.env.FROM_EMAIL || 'AiVIS Cite Ledger <noreply@mailer.aivis.biz>';

// Destination emails by department
const DEPT_EMAILS: Record<string, string> = {
  support: 'support@aivis.biz',
  billing: 'support@aivis.biz',   // alias to support until dedicated inbox ready
  partnerships: 'support@aivis.biz',
  press: 'support@aivis.biz',
  security: 'support@aivis.biz',
  api: 'support@aivis.biz',
  other: 'support@aivis.biz',
};

const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many contact requests. Please try again in an hour.' },
});

router.post('/', contactLimiter, async (req: Request, res: Response) => {
  try {
    const { name, email, department, subject, message } = req.body as {
      name?: string;
      email?: string;
      department?: string;
      subject?: string;
      message?: string;
    };

    if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'name, email, subject, and message are required.' });
    }

    // Basic email format guard
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(email.trim())) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }

    if (name.trim().length > 200) {
      return res.status(400).json({ error: 'Name exceeds 200 character limit.' });
    }
    if (subject.trim().length > 300) {
      return res.status(400).json({ error: 'Subject exceeds 300 character limit.' });
    }
    if (message.trim().length > 4000) {
      return res.status(400).json({ error: 'Message exceeds 4 000 character limit.' });
    }

    const VALID_DEPTS = new Set(Object.keys(DEPT_EMAILS));
    const dept = VALID_DEPTS.has(department || '') ? (department as keyof typeof DEPT_EMAILS) : 'support';
    const toEmail = DEPT_EMAILS[dept];

    const htmlBody = `
<div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;background:#0b100d;color:#e0e7e3;border-radius:12px;padding:32px;border:1px solid #1f2e28">
  <div style="margin-bottom:24px">
    <img src="https://aivis.biz/aivis-logo.webp" width="32" height="32" style="border-radius:8px" alt="AiVIS" />
    <span style="font-size:16px;font-weight:700;margin-left:10px;vertical-align:middle;color:#fff">AiVIS <span style="color:#22ff6e">Cite Ledger</span></span>
  </div>
  <h2 style="font-size:18px;font-weight:600;color:#fff;margin:0 0 4px">New contact form submission</h2>
  <p style="font-size:13px;color:#7d9b8a;margin:0 0 24px">Via aivis.biz/contact — department: <strong style="color:#fff">${escHtml(dept)}</strong></p>
  <table style="width:100%;border-collapse:collapse;font-size:14px">
    <tr><td style="padding:8px 0;color:#7d9b8a;width:110px">Name</td><td style="color:#e0e7e3">${escHtml(name.trim())}</td></tr>
    <tr><td style="padding:8px 0;color:#7d9b8a">Email</td><td><a href="mailto:${escHtml(email.trim())}" style="color:#22ff6e">${escHtml(email.trim())}</a></td></tr>
    <tr><td style="padding:8px 0;color:#7d9b8a">Subject</td><td style="color:#e0e7e3">${escHtml(subject.trim())}</td></tr>
  </table>
  <div style="margin-top:20px;background:#111a15;border:1px solid #1f2e28;border-radius:8px;padding:16px">
    <p style="font-size:13px;color:#7d9b8a;margin:0 0 8px">Message</p>
    <p style="font-size:14px;color:#e0e7e3;white-space:pre-wrap;margin:0">${escHtml(message.trim())}</p>
  </div>
  <p style="font-size:12px;color:#3d5a48;margin-top:24px">Sent from AiVIS Cite Ledger contact form · ${new Date().toISOString()}</p>
</div>`;

    const textBody = `New contact form submission (${dept})\n\nName: ${name.trim()}\nEmail: ${email.trim()}\nSubject: ${subject.trim()}\n\n${message.trim()}`;

    if (!RESEND_VALID) {
      // Log when email service is unconfigured so it's not silently dropped
      console.warn(
        `[contact] RESEND_API_KEY not configured — message NOT delivered. From: ${email.trim()} | Subject: ${subject.trim()}`,
      );
      return res.status(200).json({
        ok: true,
        warning: 'Email service is not configured on this server. Your message was received but not delivered.',
      });
    }

    const result = await httpFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: toEmail,
        reply_to: email.trim(),
        subject: `[Contact] ${subject.trim()} — ${name.trim()}`,
        html: htmlBody,
        text: textBody,
      }),
      timeoutMs: 10000,
      attempts: 2,
    });

    if (!result.ok) {
      const err = await result.text();
      console.error('[contact] Resend error:', err);
      return res.status(502).json({ error: 'Failed to send your message. Please email support@aivis.biz directly.' });
    }

    return res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error('[contact] Unexpected error:', err?.message || err);
    return res.status(500).json({ error: 'Unexpected error. Please email support@aivis.biz directly.' });
  }
});

function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default router;
