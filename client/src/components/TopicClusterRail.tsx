import { Link } from 'react-router-dom';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';

export type TopicClusterPromptFamilyId = 'definition' | 'comparison' | 'implementation' | 'proof';

export interface TopicClusterLink {
  label: string;
  to: string;
  context?: string;
  promptFamilyId?: TopicClusterPromptFamilyId;
  telemetryTag?: string;
}

export interface TopicCluster {
  title: string;
  summary: string;
  links: readonly TopicClusterLink[];
}

interface TopicClusterRailProps {
  eyebrow?: string;
  heading: string;
  description: string;
  clusters: readonly TopicCluster[];
  className?: string;
  telemetrySource?: string;
  pageContext?: string;
}

export default function TopicClusterRail({
  eyebrow = 'Topic clusters',
  heading,
  description,
  clusters,
  className = '',
  telemetrySource = 'topic_cluster_rail',
  pageContext,
}: TopicClusterRailProps) {
  const handleClusterLinkClick = (clusterTitle: string, link: TopicClusterLink) => {
    const payload = {
      source: telemetrySource,
      clusterTitle,
      linkLabel: link.label,
      targetPath: link.to,
      promptFamilyId: link.promptFamilyId || 'unknown',
      telemetryTag: link.telemetryTag || 'none',
      pageContext: pageContext || 'unknown',
    };

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aivis:cluster-link-click', { detail: payload }));
    }

    void emitGrowthBrainEvent({
      eventType: 'finding_viewed',
      source: telemetrySource,
      metadata: {
        event: 'cluster_link_click',
        ...payload,
      },
    });
  };

  return (
    <section
      className={`rounded-2xl border border-white/10 bg-white/[0.03] p-6 ${className}`.trim()}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300/80">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-xl font-semibold text-white">{heading}</h2>
      <p className="mt-2 text-sm text-white/68 max-w-3xl">{description}</p>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {clusters.map((cluster) => (
          <article
            key={cluster.title}
            className="rounded-xl border border-white/10 bg-black/20 p-4"
          >
            <h3 className="text-sm font-semibold text-white">{cluster.title}</h3>
            <p className="mt-1 text-xs text-white/62 leading-relaxed">{cluster.summary}</p>
            <ul className="mt-3 space-y-2">
              {cluster.links.map((link) => (
                <li key={`${cluster.title}:${link.to}:${link.label}`}>
                  <Link
                    to={link.to}
                    onClick={() => handleClusterLinkClick(cluster.title, link)}
                    className="text-sm text-cyan-200/90 hover:text-cyan-100 underline underline-offset-2 decoration-cyan-300/40"
                    data-telemetry="cluster-link"
                    data-telemetry-source={telemetrySource}
                    data-telemetry-cluster={cluster.title}
                    data-telemetry-label={link.label}
                    data-telemetry-path={link.to}
                    data-telemetry-prompt-family-id={link.promptFamilyId || 'unknown'}
                    data-telemetry-tag={link.telemetryTag || 'none'}
                    data-telemetry-page-context={pageContext || 'unknown'}
                  >
                    {link.label}
                  </Link>
                  {(link.context || link.promptFamilyId) && (
                    <span className="ml-2 text-xs text-white/45">
                      {link.context || 'cluster path'}
                      {link.promptFamilyId ? ` • family:${link.promptFamilyId}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
