import type { ReactNode } from 'react';

type StatItem = {
  label: string;
  value: string;
};

type ForensicHeroProps = {
  eyebrow: string;
  title: string;
  subtitle: string;
  id?: string;
  className?: string;
  actions?: ReactNode;
  children?: ReactNode;
};

export function ForensicHero({
  eyebrow,
  title,
  subtitle,
  id,
  className,
  actions,
  children,
}: ForensicHeroProps) {
  return (
    <section id={id} className={`forensic-hero ${className || ''}`.trim()}>
      <p className="forensic-eyebrow">{eyebrow}</p>
      <h1 className="forensic-display">{title}</h1>
      <p className="forensic-subtitle">{subtitle}</p>
      {actions ? <div className="forensic-actions">{actions}</div> : null}
      {children ? <div className="forensic-hero-rail">{children}</div> : null}
    </section>
  );
}

export function ForensicStatStrip({ items }: { items: StatItem[] }) {
  return (
    <div className="forensic-stat-strip" role="list" aria-label="summary metrics">
      {items.map((item) => (
        <article key={item.label} className="forensic-stat" role="listitem">
          <p className="forensic-stat-value">{item.value}</p>
          <p className="forensic-stat-label">{item.label}</p>
        </article>
      ))}
    </div>
  );
}
