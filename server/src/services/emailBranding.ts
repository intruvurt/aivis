export const EMAIL_BRAND = {
  name: 'AiVIS Cite Ledger',
  tagline: 'CITE LEDGER - BRAG Evidence-Linked Scores',
  logoUrl: 'https://aivis.biz/aivis-logo.webp',
  siteUrl: 'https://aivis.biz',
  supportEmail: 'support@aivis.biz',
  company: 'AiVIS Cite Ledger',
  location: 'Georgia, USA',
} as const;

export function escapeEmailHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type FrameOptions = {
  title: string;
  recipientEmail?: string;
  bodyHtml: string;
  antiSpamText: string;
  accentGradient?: string;
  unsubscribeUrl?: string;
};

export function renderBrandedEmailFrame(options: FrameOptions): string {
  const accentGradient = options.accentGradient || 'linear-gradient(135deg,#c8a96e,#9f7f47)';
  const footerEmail = options.recipientEmail ? escapeEmailHtml(options.recipientEmail) : null;

  const unsubscribeRow = options.unsubscribeUrl
    ? `
      <tr>
        <td align="center" style="padding-top:12px;">
          <a href="${options.unsubscribeUrl}" style="color:#64748b;font-size:11px;text-decoration:underline;">Unsubscribe from email updates</a>
        </td>
      </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
  <title>${escapeEmailHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;background:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#1e293b;border-radius:16px;border:1px solid #334155;overflow:hidden;max-width:560px;">
          <tr>
            <td style="background:${accentGradient};padding:30px 40px;text-align:center;">
              <a href="${EMAIL_BRAND.siteUrl}" style="text-decoration:none;display:inline-block;">
                <img src="${EMAIL_BRAND.logoUrl}" alt="${EMAIL_BRAND.name}" width="52" height="52" style="width:52px;height:52px;border-radius:12px;border:2px solid rgba(255,255,255,0.25);display:block;margin:0 auto;" />
                <div style="padding-top:12px;font-size:23px;font-weight:800;color:#ffffff;letter-spacing:-0.4px;">${EMAIL_BRAND.name}</div>
                <div style="padding-top:3px;font-size:11px;color:rgba(255,255,255,0.82);letter-spacing:1.2px;text-transform:uppercase;font-weight:500;">${EMAIL_BRAND.tagline}</div>
              </a>
            </td>
          </tr>

          ${options.bodyHtml}

          <tr>
            <td style="padding:26px 36px;border-top:1px solid #334155;background:#0f172a;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${footerEmail ? `<tr><td style="color:#64748b;font-size:12px;line-height:1.6;text-align:center;padding-bottom:8px;">Sent to <span style="color:#94a3b8;">${footerEmail}</span></td></tr>` : ''}
                <tr>
                  <td style="color:#64748b;font-size:12px;line-height:1.6;text-align:center;">
                    <div>${EMAIL_BRAND.company} &bull; ${EMAIL_BRAND.location}</div>
                    <div style="margin-top:6px;">
                      <a href="mailto:${EMAIL_BRAND.supportEmail}" style="color:#c8a96e;text-decoration:none;">${EMAIL_BRAND.supportEmail}</a>
                      &nbsp;&middot;&nbsp;
                      <a href="${EMAIL_BRAND.siteUrl}" style="color:#c8a96e;text-decoration:none;">aivis.biz</a>
                    </div>
                  </td>
                </tr>
                ${unsubscribeRow}
              </table>
            </td>
          </tr>
        </table>

        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;">
          <tr>
            <td style="padding:22px 16px;text-align:center;">
              <p style="margin:0;color:#475569;font-size:11px;line-height:1.55;">${escapeEmailHtml(options.antiSpamText)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

