import React from 'react';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export default function EmptyState({ icon, title, description, action, className = '' }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 rounded-2xl px-6 py-14 text-center ${className}`}
      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
    >
      {icon ? (
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ background: 'var(--bg-panel)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}
        >
          {icon}
        </div>
      ) : null}
      <div className="max-w-xs">
        <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{title}</p>
        {description ? (
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
