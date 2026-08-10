import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string;
  hint?: string;
  delta?: number;
}

export function MetricCardSkeleton() {
  return (
    <div
      className="rounded-2xl border border-line bg-surface p-5"
      aria-busy="true"
    >
      <div className="h-3 w-24 animate-pulse rounded bg-skeleton" />
      <div className="mt-3 h-7 w-16 animate-pulse rounded bg-skeleton" />
      <div className="mt-2 h-3 w-32 animate-pulse rounded bg-skeleton" />
    </div>
  );
}

export default function MetricCard({
  label,
  value,
  hint,
  delta,
}: MetricCardProps) {
  const positive = typeof delta === 'number' && delta >= 0;
  const DeltaIcon = positive ? ArrowUpRight : ArrowDownRight;
  const deltaClass = positive ? 'text-success' : 'text-danger';

  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">
        {label}
      </p>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-2xl font-semibold text-fg tabular-nums">
          {value}
        </span>
        {typeof delta === 'number' && (
          <span
            className={`inline-flex items-center gap-0.5 text-xs font-medium ${deltaClass}`}
          >
            <DeltaIcon className="h-3.5 w-3.5" />
            {Math.abs(delta)}%
          </span>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}
