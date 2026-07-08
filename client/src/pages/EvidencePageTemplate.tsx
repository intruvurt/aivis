import { useState } from 'react';
import { useParams, useLocation, Link, Navigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, ArrowRight, CircleDot } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema } from '../lib/seoSchema.js';
import {
  getEvidencePageBySlug,
  EVIDENCE_CLUSTER_META,
  type EvidenceCluster,
} from '../data/evidenceClusters/index.js';

const VALID_CLUSTERS = new Set<string>(Object.keys(EVIDENCE_CLUSTER_META));

export default function EvidencePageTemplate() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();

  const pathCluster = location.pathname.split('/')[1];

  if (!slug || !pathCluster || !VALID_CLUSTERS.has(pathCluster)) {
    return <Navigate to="/" replace />;
  }

  const cluster = pathCluster as EvidenceCluster;
  const page = getEvidencePageBySlug(cluster, slug);
  if (!page) {
    return <Navigate to="/" replace />;
  }

  const meta = EVIDENCE_CLUSTER_META[cluster];
  const basePath = `${meta.basePath}/${page.slug}`;

  return <EvidencePageContent page={page} meta={meta} basePath={basePath} />;
}

/* ── Inner component ─────────────────────────────────────────────────────── */
function EvidencePageContent({
  page,
  meta,
  basePath,
}: {
  page: NonNullable<ReturnType<typeof getEvidencePageBySlug>>;
  meta: (typeof EVIDENCE_CLUSTER_META)[EvidenceCluster];
  basePath: string;
}) {
  const fallbackFaqs = [
    {
      question: `What does this ${meta.label.toLowerCase()} page resolve?`,
      answer: `This page identifies the citation-readiness gap behind ${page.title} and maps evidence-backed actions required to close it.`,
    },
    {
      question: 'How should this page be used in remediation?',
      answer:
        'Treat this page as your remediation brief: map its fix guidance to the audited URL, then validate completion through a follow-up scan and evidence comparison.',
    },
  ];
  const mergedFaqs = page.faqs.length > 0 ? page.faqs : fallbackFaqs;

  usePageMeta({
    title: page.metaTitle,
    description: page.metaDescription,
    path: basePath,
    structuredData: [
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: meta.label, path: meta.basePath },
        { name: page.title, path: basePath },
      ]),
      buildFaqSchema(mergedFaqs, { path: basePath }),
    ],
  });

  return (
    <div className="public-shell">
      <article
        style={{ maxWidth: '720px', margin: '0 auto', padding: 'var(--space-8) var(--space-4)' }}
      >
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexWrap: 'wrap',
            fontSize: 'var(--text-sm)',
            color: 'var(--text-muted)',
            marginBottom: 'var(--space-6)',
            fontWeight: 'var(--fw-regular)',
          }}
        >
          <Link to="/" className="dt-link">
            Home
          </Link>
          <ChevronRight style={{ width: '14px', height: '14px', opacity: 0.4 }} />
          <Link to={meta.basePath} className="dt-link">
            {meta.label}
          </Link>
          <ChevronRight style={{ width: '14px', height: '14px', opacity: 0.4 }} />
          <span style={{ color: 'var(--text-secondary)' }}>{page.title}</span>
        </nav>

        {/* Pillar badge */}
        {page.pillar === 'core' && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <span className="dt-badge">Pillar Guide</span>
          </div>
        )}

        {/* H1 */}
        <h1
          style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 'var(--fw-medium)',
            color: 'var(--text-primary)',
            lineHeight: '1.25',
            marginBottom: 'var(--space-3)',
            letterSpacing: '-0.02em',
          }}
        >
          {page.title}
        </h1>

        {/* Gap statement, forensic positioning */}
        <div className="dt-tldr" style={{ marginBottom: 'var(--space-5)' }}>
          <span
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--fw-medium)',
              color: 'var(--accent-primary)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              display: 'block',
              marginBottom: '6px',
            }}
          >
            Gap
          </span>
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-secondary)',
              fontWeight: 'var(--fw-regular)',
              lineHeight: '1.6',
              margin: 0,
            }}
          >
            {page.gapStatement}
          </p>
        </div>

        {/* Hook paragraph */}
        <p
          style={{
            fontSize: 'var(--text-base)',
            color: 'var(--text-secondary)',
            lineHeight: '1.75',
            fontWeight: 'var(--fw-regular)',
            marginBottom: 'var(--space-7)',
          }}
        >
          {page.hook}
        </p>

        <section
          className="dt-card"
          style={{ marginBottom: 'var(--space-6)', padding: 'var(--space-4)' }}
        >
          <h2
            style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--fw-medium)',
              color: 'var(--accent-primary)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              marginBottom: '8px',
            }}
          >
            Page Summary
          </h2>
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-secondary)',
              lineHeight: '1.6',
              margin: 0,
            }}
          >
            This page follows a gap, evidence, and fix sequence so each claim can be traced to
            citation state or corrective action.
          </p>
          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: '8px' }}>
            Canonical: https://aivis.biz{basePath}
          </p>
        </section>

        {/* Evidence Gaps table */}
        {page.evidenceGaps.length > 0 && (
          <section style={{ marginBottom: 'var(--space-7)' }}>
            <h2
              style={{
                fontSize: 'var(--text-base)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-primary)',
                marginBottom: 'var(--space-3)',
              }}
            >
              Evidence Gaps
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {page.evidenceGaps.map((gap, i) => (
                <div key={i} className="dt-card" style={{ padding: 'var(--space-4)' }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 'var(--space-3)',
                      marginBottom: 'var(--space-3)',
                    }}
                  >
                    <div>
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--color-score-d)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        AI currently reports
                      </span>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: '1.5',
                          margin: 0,
                          fontWeight: 'var(--fw-regular)',
                        }}
                      >
                        {gap.aiState}
                      </p>
                    </div>
                    <div>
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--color-score-a)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        Correct state
                      </span>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: '1.5',
                          margin: 0,
                          fontWeight: 'var(--fw-regular)',
                        }}
                      >
                        {gap.correctState}
                      </p>
                    </div>
                  </div>
                  <div
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      paddingTop: 'var(--space-3)',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--fw-medium)',
                        color: 'var(--accent-primary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        display: 'block',
                        marginBottom: '4px',
                      }}
                    >
                      Fix
                    </span>
                    <p
                      style={{
                        fontSize: 'var(--text-sm)',
                        color: 'var(--text-primary)',
                        lineHeight: '1.5',
                        margin: 0,
                        fontWeight: 'var(--fw-regular)',
                      }}
                    >
                      {gap.fix}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Content sections */}
        {page.sections.map((section, i) => (
          <section key={i} style={{ marginBottom: 'var(--space-6)' }}>
            <h2
              style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-primary)',
                marginBottom: 'var(--space-3)',
                letterSpacing: '-0.01em',
              }}
            >
              {section.heading}
            </h2>
            {section.content.map((para, j) => (
              <p
                key={j}
                style={{
                  fontSize: 'var(--text-base)',
                  color: 'var(--text-secondary)',
                  lineHeight: '1.75',
                  marginBottom: 'var(--space-3)',
                  fontWeight: 'var(--fw-regular)',
                }}
              >
                {para}
              </p>
            ))}
          </section>
        ))}

        {/* FAQs */}
        {mergedFaqs.length > 0 && (
          <section style={{ marginTop: 'var(--space-7)', marginBottom: 'var(--space-6)' }}>
            <h2
              style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-primary)',
                marginBottom: 'var(--space-4)',
              }}
            >
              Route FAQ
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {mergedFaqs.map((faq, i) => (
                <EvidenceFaqItem key={i} question={faq.question} answer={faq.answer} />
              ))}
            </div>
          </section>
        )}

        <section className="dt-card" style={{ marginBottom: 'var(--space-7)' }}>
          <h2
            style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--fw-medium)',
              color: 'var(--text-primary)',
              marginBottom: 'var(--space-3)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            Citation Sources
          </h2>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)' }}>
            {['https://aivis.biz/methodology', 'https://aivis.biz/faq', 'https://schema.org'].map(
              (source) => (
                <li key={source} style={{ marginBottom: '6px', fontSize: 'var(--text-sm)' }}>
                  <a href={source} className="dt-link" target="_blank" rel="noopener noreferrer">
                    {source}
                  </a>
                </li>
              )
            )}
          </ul>
        </section>

        {/* Internal links */}
        {page.internalLinks.length > 0 && (
          <section style={{ marginBottom: 'var(--space-7)' }}>
            <h2
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-muted)',
                marginBottom: 'var(--space-3)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              Related
            </h2>
            <div className="dt-grid-2">
              {page.internalLinks.map((link, i) => (
                <Link
                  key={i}
                  to={link.to}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-2)',
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    padding: 'var(--space-3) var(--space-4)',
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-secondary)',
                    textDecoration: 'none',
                    fontWeight: 'var(--fw-regular)',
                    transition: 'border-color 0.15s, color 0.15s',
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.color = 'var(--text-primary)';
                    (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-default)';
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)';
                    (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-subtle)';
                  }}
                >
                  <CircleDot
                    style={{ width: '14px', height: '14px', opacity: 0.35, flexShrink: 0 }}
                  />
                  {link.label}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* CTA */}
        <div
          style={{
            borderRadius: '12px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-subtle)',
            padding: 'var(--space-6)',
            textAlign: 'center',
          }}
        >
          <p
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-muted)',
              marginBottom: 'var(--space-4)',
              fontWeight: 'var(--fw-regular)',
            }}
          >
            Run a free scan to measure your citation readiness across ChatGPT, Claude, Perplexity,
            and Gemini.
          </p>
          <Link to={page.ctaLink} className="dt-btn-primary">
            {page.ctaText}
            <ArrowRight style={{ width: '14px', height: '14px' }} />
          </Link>
        </div>
      </article>
    </div>
  );
}

/* ── FAQ accordion ─────────────────────────────────────────────────────────── */
function EvidenceFaqItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="dt-accordion-item">
      <button onClick={() => setOpen(!open)} className="dt-accordion-trigger" aria-expanded={open}>
        <span>{question}</span>
        <ChevronDown
          className="dt-accordion-chevron"
          style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>
      {open && <div className="dt-accordion-content">{answer}</div>}
    </div>
  );
}
