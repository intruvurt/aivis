import React from 'react';
import { useLocation, Link, Navigate } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema } from '../lib/seoSchema.js';
import {
  getEvidencePagesByCluster,
  getPillarPages,
  EVIDENCE_CLUSTER_META,
  type EvidenceCluster,
} from '../data/evidenceClusters/index.js';

const VALID_CLUSTERS = new Set<string>(Object.keys(EVIDENCE_CLUSTER_META));

export default function EvidenceClusterIndex() {
  const location = useLocation();
  const cluster = location.pathname.replace(/^\//, '').replace(/\/$/, '');

  if (!cluster || !VALID_CLUSTERS.has(cluster)) {
    return <Navigate to="/" replace />;
  }

  const meta = EVIDENCE_CLUSTER_META[cluster as EvidenceCluster];
  const pages = getEvidencePagesByCluster(cluster as EvidenceCluster);
  const allPillars = getPillarPages();
  const otherPillars = allPillars.filter((p) => p.cluster !== cluster);

  return <ClusterContent meta={meta} pages={pages} otherPillars={otherPillars} />;
}

function ClusterContent({
  meta,
  pages,
  otherPillars,
}: {
  meta: (typeof EVIDENCE_CLUSTER_META)[EvidenceCluster];
  pages: ReturnType<typeof getEvidencePagesByCluster>;
  otherPillars: ReturnType<typeof getPillarPages>;
}) {
  usePageMeta({
    title: meta.label,
    description: meta.description,
    path: meta.basePath,
    structuredData: [
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: meta.label, path: meta.basePath },
      ]),
    ],
  });

  const pillarPage = pages.find((p) => p.pillar === 'core');
  const subtopicPages = pages.filter((p) => p.pillar === 'subtopic');

  return (
    <div className="public-shell">
      <div
        style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--space-8) var(--space-4)' }}
      >
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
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
          <span style={{ color: 'var(--text-secondary)' }}>{meta.label}</span>
        </nav>

        {/* Cluster header */}
        <div style={{ marginBottom: 'var(--space-7)' }}>
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <span className="dt-badge">Evidence Cluster</span>
          </div>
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
            {meta.pillarTitle}
          </h1>
          <p
            style={{
              fontSize: 'var(--text-base)',
              color: 'var(--text-secondary)',
              lineHeight: '1.7',
              fontWeight: 'var(--fw-regular)',
              maxWidth: '600px',
            }}
          >
            {meta.description}
          </p>
        </div>

        {/* Pillar (core) page, featured card */}
        {pillarPage && (
          <div style={{ marginBottom: 'var(--space-6)' }}>
            <h2
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: 'var(--space-3)',
              }}
            >
              Foundation Guide
            </h2>
            <Link
              to={`${meta.basePath}/${pillarPage.slug}`}
              style={{
                display: 'block',
                borderRadius: '12px',
                border: `1px solid var(--accent-primary)`,
                backgroundColor: 'var(--bg-surface)',
                padding: 'var(--space-5)',
                textDecoration: 'none',
                transition: 'background-color 0.15s',
              }}
              onMouseEnter={(e: React.MouseEvent) =>
                ((e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-subtle)')
              }
              onMouseLeave={(e: React.MouseEvent) =>
                ((e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-surface)')
              }
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 'var(--space-4)',
                }}
              >
                <div>
                  <h3
                    style={{
                      fontSize: 'var(--text-base)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    {pillarPage.title}
                  </h3>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: '1.6',
                      margin: 0,
                      fontWeight: 'var(--fw-regular)',
                    }}
                  >
                    {pillarPage.gapStatement}
                  </p>
                </div>
                <ArrowRight
                  style={{
                    width: '18px',
                    height: '18px',
                    color: 'var(--accent-primary)',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                />
              </div>
            </Link>
          </div>
        )}

        {/* Subtopics */}
        {subtopicPages.length > 0 && (
          <div style={{ marginBottom: 'var(--space-8)' }}>
            <h2
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: 'var(--space-3)',
              }}
            >
              Subtopics
            </h2>
            <div className="dt-grid-2">
              {subtopicPages.map((page) => (
                <Link
                  key={page.slug}
                  to={`${meta.basePath}/${page.slug}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--space-2)',
                    borderRadius: '10px',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    padding: 'var(--space-4)',
                    textDecoration: 'none',
                    transition: 'border-color 0.15s, background-color 0.15s',
                  }}
                  onMouseEnter={(e: React.MouseEvent) => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-default)';
                    (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-subtle)';
                  }}
                  onMouseLeave={(e: React.MouseEvent) => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-subtle)';
                    (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-surface)';
                  }}
                >
                  <h3
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      margin: 0,
                    }}
                  >
                    {page.title}
                  </h3>
                  <p
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--text-muted)',
                      lineHeight: '1.5',
                      margin: 0,
                      fontWeight: 'var(--fw-regular)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {page.gapStatement}
                  </p>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--accent-primary)',
                      fontWeight: 'var(--fw-medium)',
                      marginTop: 'auto',
                    }}
                  >
                    Read guide
                    <ArrowRight style={{ width: '12px', height: '12px' }} />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Other pillars, cross-cluster nav */}
        {otherPillars.length > 0 && (
          <div
            style={{
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 'var(--space-6)',
            }}
          >
            <h2
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--fw-medium)',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: 'var(--space-3)',
              }}
            >
              Other Evidence Clusters
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {otherPillars.map((p) => {
                const otherMeta = EVIDENCE_CLUSTER_META[p.cluster];
                return (
                  <Link
                    key={p.cluster}
                    to={otherMeta.basePath}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 'var(--space-3)',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                      padding: 'var(--space-3) var(--space-4)',
                      textDecoration: 'none',
                      transition: 'border-color 0.15s',
                    }}
                    onMouseEnter={(e: React.MouseEvent) =>
                      ((e.currentTarget as HTMLElement).style.borderColor = 'var(--border-default)')
                    }
                    onMouseLeave={(e: React.MouseEvent) =>
                      ((e.currentTarget as HTMLElement).style.borderColor = 'var(--border-subtle)')
                    }
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: '2px',
                        }}
                      >
                        {otherMeta.label}
                      </div>
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-muted)',
                          fontWeight: 'var(--fw-regular)',
                        }}
                      >
                        {otherMeta.pillarTitle}
                      </div>
                    </div>
                    <ArrowRight
                      style={{
                        width: '16px',
                        height: '16px',
                        color: 'var(--text-muted)',
                        flexShrink: 0,
                      }}
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
