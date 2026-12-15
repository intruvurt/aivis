import { describe, it, expect } from 'vitest';
import { buildAuditReportHtml } from '../services/reportPdfService.js';

const branding = {
  company_name: 'Acme Digital',
  primary_color: '#112233',
  accent_color: '#445566',
  logo_url: 'https://acme.test/logo.png',
} as any;

describe('white-label audit report', () => {
  it('shows only the agency brand: no AiVIS name, logo, footer or aivis.biz link', () => {
    const html = buildAuditReportHtml({
      auditId: 'a1',
      url: 'https://client.com',
      result: { overall_score: 70 },
      branded: true,
      branding,
      publicReportUrl: 'https://aivis.biz/report/a1',
    });
    expect(html).toContain('Acme Digital');
    expect(html).toContain('https://acme.test/logo.png');
    expect(html).toContain('#112233');
    expect(html).not.toMatch(/aivis/i);
  });

  it('omits the logo instead of falling back to the AiVIS logo', () => {
    const html = buildAuditReportHtml({
      auditId: 'a1',
      url: 'https://client.com',
      result: {},
      branded: true,
      branding: { company_name: 'Acme Digital' } as any,
    });
    expect(html).not.toMatch(/aivis-logo/);
    expect(html).toContain('Prepared by Acme Digital');
  });

  it('keeps AiVIS branding on unbranded reports', () => {
    const html = buildAuditReportHtml({ auditId: 'a1', url: 'https://client.com', result: {} });
    expect(html).toMatch(/AiVIS Cite Ledger/);
  });
});
