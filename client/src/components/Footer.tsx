import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, Shield, ExternalLink, Mail, Globe, Phone, Zap } from 'lucide-react';
import { CloudflareBadge } from './CloudflareBadge';
import LanguageSwitcher from './LanguageSwitcher';
import footerLinksData from '../data/publicFooterLinks.json';

type FooterLink = {
  label: string;
  to: string;
  external?: boolean;
};

type FooterLinkGroup = {
  title: string;
  links: FooterLink[];
};

const linkGroups = footerLinksData.groups as FooterLinkGroup[];

function isExternalLink(link: FooterLink): boolean {
  return Boolean(link.external) || /^https?:\/\//i.test(link.to);
}

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="relative z-20 border-t border-[color:var(--border)] bg-[linear-gradient(180deg,#0b100d_0%,#080c0a_100%)] text-[color:var(--text)]">
      <div className="h-px bg-gradient-to-r from-transparent via-[#22ff6e]/35 to-transparent" />

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-x-6 gap-y-8 py-10 sm:grid-cols-4 sm:gap-y-10 sm:py-12 lg:grid-cols-6">
          <div className="col-span-1 sm:col-span-4 lg:col-span-2 lg:pr-8">
            <div className="mb-4 flex items-center gap-2.5">
              <img
                src="/aivis-logo.webp"
                alt="AiVIS Cite Ledger"
                width="32"
                height="32"
                loading="lazy"
                decoding="async"
                className="h-8 w-8 rounded-lg object-contain"
              />
              <span className="text-lg font-bold tracking-tight text-[color:var(--text)]">
                AiVIS <span className="text-[#22ff6e]">Cite Ledger</span>
              </span>
            </div>
            <p className="mb-5 max-w-xs text-[13px] leading-relaxed text-[color:var(--text-dim)]">
              AiVIS Cite Ledger is an AI visibility and entity authority system founded in 2026 that
              measures how AI systems interpret, trust, and cite web content. It operates through
              CITE LEDGER and BRAG, the zero-hallucination evidence gate, producing a verifiable
              record of how a brand is extracted, attributed, and cited within AI-generated answers.
            </p>
            <p className="mb-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#22ff6e]">
              Survive the answer.
            </p>
            <div className="flex flex-col gap-2 text-xs text-[color:var(--text-muted)]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Link
                  to="/help?tab=new-ticket"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-[#22ff6e]"
                >
                  <Mail className="h-3.5 w-3.5" />
                  support@aivis.biz
                </Link>
                <a
                  href="tel:+1-706-907-5299"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-[#22ff6e]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  +1-706-907-5299
                </a>
              </div>
              <a
                href="https://aivis.biz"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-[#22ff6e]"
              >
                <Globe className="h-3.5 w-3.5" />
                aivis.biz
              </a>
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href="https://orcid.org/0009-0008-3844-4738"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2.5 py-1 transition-colors hover:border-[#22ff6e]/40 hover:text-[#22ff6e]"
                >
                  ORCID
                </a>
                <a
                  href="https://open.substack.com/pub/dobleduche/p/google-doesnt-trust-you-yet-the-eeat?r=iut19&utm_campaign=post-expanded-share&utm_medium=web"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2.5 py-1 transition-colors hover:border-[#22ff6e]/40 hover:text-[#22ff6e]"
                >
                  EEAT article
                </a>
                <a
                  href="https://github.com/dobleduche"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2.5 py-1 transition-colors hover:border-[#22ff6e]/40 hover:text-[#22ff6e]"
                >
                  GitHub
                </a>
                <a
                  href="https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] px-2.5 py-1 transition-colors hover:border-[#22ff6e]/40 hover:text-[#22ff6e]"
                >
                  ProductHunt
                </a>
              </div>
            </div>
          </div>

          {linkGroups.map((group) => (
            <div key={group.title}>
              <details
                className="sm:hidden rounded-lg border border-[color:var(--border)] bg-[rgba(17,24,20,0.45)] px-3 py-2"
                name="footer-group"
              >
                <summary className="cursor-pointer list-none text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
                  {group.title}
                </summary>
                <ul className="mt-3 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.to}>
                      {isExternalLink(link) ? (
                        <a
                          href={link.to}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group inline-flex min-h-[28px] touch-manipulation items-center gap-1 py-0.5 text-[13px] text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]"
                        >
                          {link.label}
                          <ExternalLink className="h-2.5 w-2.5 -translate-y-px opacity-0 transition-opacity group-hover:opacity-60" />
                        </a>
                      ) : (
                        <Link
                          to={link.to}
                          className="inline-flex min-h-[28px] touch-manipulation items-center py-0.5 text-[13px] text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]"
                        >
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </details>

              <div className="hidden sm:block">
                <h4 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
                  {group.title}
                </h4>
                <ul className="space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.to}>
                      {isExternalLink(link) ? (
                        <a
                          href={link.to}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group inline-flex items-center gap-1 py-0.5 text-[13px] text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]"
                        >
                          {link.label}
                          <ExternalLink className="h-2.5 w-2.5 -translate-y-px opacity-0 transition-opacity group-hover:opacity-60" />
                        </a>
                      ) : (
                        <Link
                          to={link.to}
                          className="inline-block py-0.5 text-[13px] text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]"
                        >
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>

        <div className="h-px bg-[color:var(--border)]" />

        <div className="flex flex-col items-center justify-between gap-4 py-5 sm:flex-row">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[11px] text-[color:var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3 text-[#22ff6e]/70" />
              <span>TLS encrypted</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3 w-3 text-[#22ff6e]/55" />
              <span>No data resale</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="h-3 w-3 text-[#ffb830]/60" />
              <span>GDPR compliant</span>
            </span>
            <CloudflareBadge variant="footer" />
          </div>

          <div className="flex items-center gap-4">
            {/* Language switcher — always visible in footer */}
            <LanguageSwitcher />
            <p className="text-[11px] text-[color:var(--text-muted)]">
              © {currentYear} AiVIS Cite Ledger. All rights reserved.
            </p>
          </div>
        </div>

        <div className="border-t border-[color:var(--border)] py-4">
          <p className="text-[11px] leading-relaxed text-[color:var(--text-muted)]">
            <a
              href="https://www.activesearchresults.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[color:var(--text-dim)] transition-colors hover:text-[#22ff6e]"
            >
              Active Search Results (ASR)
            </a>{' '}
            is an independent Internet Search Engine using a proprietary page ranking
            technology with Millions of popular Web sites indexed.
          </p>
        </div>
      </div>
    </footer>
  );
}
