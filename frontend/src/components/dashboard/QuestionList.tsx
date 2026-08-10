import { useI18n } from '../../i18n/index.tsx';

export interface QuestionItem {
  question: string;
  count: number;
}

interface QuestionListProps {
  items: QuestionItem[];
  variant?: 'default' | 'warning';
}

export function QuestionListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-line" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, index) => (
        <li
          key={index}
          className="flex items-start gap-4 py-3 first:pt-0 last:pb-0"
        >
          <span className="mt-0.5 h-6 w-6 flex-none animate-pulse rounded-full bg-skeleton" />
          <span className="mt-1 h-3.5 flex-1 animate-pulse rounded bg-skeleton" />
          <span className="mt-1 h-3.5 w-8 flex-none animate-pulse rounded bg-skeleton" />
        </li>
      ))}
    </ul>
  );
}

export default function QuestionList({
  items,
  variant = 'default',
}: QuestionListProps) {
  const { locale } = useI18n();
  const countClass = variant === 'warning' ? 'text-danger' : 'text-fg-muted';

  return (
    <ul className="divide-y divide-line">
      {items.map((item, index) => (
        <li
          key={item.question}
          className="flex items-start gap-4 py-3 first:pt-0 last:pb-0"
        >
          <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-hover text-xs font-medium text-fg-muted tabular-nums">
            {index + 1}
          </span>
          <p className="flex-1 text-sm text-fg">{item.question}</p>
          <span className={`text-sm font-medium tabular-nums ${countClass}`}>
            {item.count.toLocaleString(locale)}
          </span>
        </li>
      ))}
    </ul>
  );
}
