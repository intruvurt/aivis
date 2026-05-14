import { Link } from 'react-router-dom';

export interface TopicClusterLink {
  label: string;
  to: string;
  context?: string;
}

export interface TopicCluster {
  title: string;
  summary: string;
  links: TopicClusterLink[];
}

interface TopicClusterRailProps {
  eyebrow?: string;
  heading: string;
  description: string;
  clusters: TopicCluster[];
  className?: string;
}

export default function TopicClusterRail({
  eyebrow = 'Topic clusters',
  heading,
  description,
  clusters,
  className = '',
}: TopicClusterRailProps) {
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
                    className="text-sm text-cyan-200/90 hover:text-cyan-100 underline underline-offset-2 decoration-cyan-300/40"
                  >
                    {link.label}
                  </Link>
                  {link.context && (
                    <span className="ml-2 text-xs text-white/45">{link.context}</span>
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
