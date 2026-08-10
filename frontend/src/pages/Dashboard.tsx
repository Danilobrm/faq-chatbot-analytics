import { useEffect, useState, type ReactNode } from 'react';

import {
  fetchByCategoryDistribution,
  fetchDashboardMetrics,
  fetchTimeseries,
  fetchTopQuestions,
  fetchUnansweredQuestions,
  type CategoryDistributionItem,
  type DashboardMetrics,
  type QuestionItem,
  type TimeseriesItem,
} from '../api/dashboard.ts';
import CategoryPieChart, {
  CategoryPieChartSkeleton,
} from '../components/dashboard/CategoryPieChart.tsx';
import MetricCard, {
  MetricCardSkeleton,
} from '../components/dashboard/MetricCard.tsx';
import QuestionList, {
  QuestionListSkeleton,
} from '../components/dashboard/QuestionList.tsx';
import TimeseriesLineChart, {
  TimeseriesLineChartSkeleton,
} from '../components/dashboard/TimeseriesLineChart.tsx';
import { useI18n, useT } from '../i18n/index.tsx';

type MetricKey = 'total' | 'responseRate' | 'unanswered' | 'categories';

interface CardProps {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
}: CardProps) {
  return (
    <section
      className={`rounded-2xl border border-line bg-surface p-6 ${className}`}
    >
      {(title || action) && (
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            {title && (
              <h2 className="text-sm font-semibold text-fg">{title}</h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-fg-muted">{subtitle}</p>
            )}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; data: T };

function useLoader<T>(loader: () => Promise<T>): LoadState<T> {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    loader()
      .then((data) => {
        if (!cancelled) setState({ status: 'ok', data });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}

function QuestionListSection({
  state,
  variant,
}: {
  state: LoadState<QuestionItem[]>;
  variant?: 'default' | 'warning';
}) {
  const t = useT();
  if (state.status === 'loading') {
    return <QuestionListSkeleton rows={5} />;
  }
  if (state.status === 'error') {
    return <p className="text-sm text-danger">{t('dashboard.error')}</p>;
  }
  if (state.data.length === 0) {
    return <p className="text-sm text-fg-muted">{t('dashboard.empty')}</p>;
  }
  return <QuestionList items={state.data} variant={variant} />;
}

function CategoryChartSection({
  state,
}: {
  state: LoadState<CategoryDistributionItem[]>;
}) {
  const t = useT();
  if (state.status === 'loading') return <CategoryPieChartSkeleton />;
  if (state.status === 'error') {
    return <p className="text-sm text-danger">{t('dashboard.error')}</p>;
  }
  return <CategoryPieChart items={state.data} />;
}

function TimeseriesChartSection({
  state,
}: {
  state: LoadState<TimeseriesItem[]>;
}) {
  const t = useT();
  if (state.status === 'loading') return <TimeseriesLineChartSkeleton />;
  if (state.status === 'error') {
    return <p className="text-sm text-danger">{t('dashboard.error')}</p>;
  }
  return <TimeseriesLineChart items={state.data} />;
}

function MetricsGrid({ state }: { state: LoadState<DashboardMetrics> }) {
  const t = useT();
  const { locale } = useI18n();

  if (state.status === 'loading') {
    return (
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="metrics-skeleton-grid"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <MetricCardSkeleton key={i} />
        ))}
      </div>
    );
  }

  if (state.status === 'error') {
    return <p className="text-sm text-danger">{t('dashboard.error')}</p>;
  }

  const m = state.data;
  const values: Record<MetricKey, string> = {
    total: m.totalChats.toLocaleString(locale),
    responseRate: `${Math.round(m.responseRate * 100)}%`,
    unanswered: m.unansweredCount.toLocaleString(locale),
    categories: m.totalCategories.toLocaleString(locale),
  };

  const order: MetricKey[] = [
    'total',
    'responseRate',
    'unanswered',
    'categories',
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {order.map((key) => (
        <MetricCard
          key={key}
          label={t(`dashboard.metrics.${key}`)}
          hint={t(`dashboard.metrics.${key}Hint`)}
          value={values[key]}
        />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const t = useT();
  const metrics = useLoader(() => fetchDashboardMetrics());
  const top = useLoader(() => fetchTopQuestions().then((r) => r.items));
  const unanswered = useLoader(() =>
    fetchUnansweredQuestions().then((r) => r.items),
  );
  const byCategory = useLoader(() =>
    fetchByCategoryDistribution().then((r) => r.items),
  );
  const timeseries = useLoader(() => fetchTimeseries(30).then((r) => r.items));

  return (
    <div className="h-full overflow-y-auto">
      <main className="mx-auto flex w-full flex-col gap-6 px-8 py-10">
        <MetricsGrid state={metrics} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card
            title={t('dashboard.byCategory.title')}
            subtitle={t('dashboard.byCategory.subtitle')}
          >
            <CategoryChartSection state={byCategory} />
          </Card>

          <Card
            title={t('dashboard.timeseries.title')}
            subtitle={t('dashboard.timeseries.subtitle')}
          >
            <TimeseriesChartSection state={timeseries} />
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card
            title={t('dashboard.topQuestions.title')}
            subtitle={t('dashboard.topQuestions.subtitle')}
          >
            <QuestionListSection state={top} />
          </Card>

          <Card
            title={t('dashboard.unanswered.title')}
            subtitle={t('dashboard.unanswered.subtitle')}
          >
            <QuestionListSection state={unanswered} variant="warning" />
          </Card>
        </div>
      </main>
    </div>
  );
}
