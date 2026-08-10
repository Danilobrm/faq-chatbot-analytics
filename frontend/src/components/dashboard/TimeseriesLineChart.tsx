import { useMemo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useChartTokens } from '../../hooks/useChartTokens.ts';
import { useT } from '../../i18n/index.tsx';

export interface TimeseriesPoint {
  date: string;
  total: number;
  answered: number;
}

interface TimeseriesLineChartProps {
  items: TimeseriesPoint[];
}

export function TimeseriesLineChartSkeleton() {
  return (
    <div
      className="flex h-64 w-full flex-col justify-end gap-2"
      aria-busy="true"
    >
      <div className="h-full w-full animate-pulse rounded-md bg-skeleton" />
    </div>
  );
}

export default function TimeseriesLineChart({
  items,
}: TimeseriesLineChartProps) {
  const t = useT();
  const tokens = useChartTokens();
  const visibleItems = useMemo(() => {
    const firstIdx = items.findIndex((p) => p.total > 0 || p.answered > 0);
    return firstIdx === -1 ? [] : items.slice(firstIdx);
  }, [items]);

  if (visibleItems.length === 0) {
    return (
      <p className="text-sm text-fg-muted" role="status">
        {t('dashboard.empty')}
      </p>
    );
  }

  const labels = {
    total: t('dashboard.timeseries.total'),
    answered: t('dashboard.timeseries.answered'),
  };

  return (
    <div
      className="h-64 w-full overflow-hidden"
      role="figure"
      aria-label={t('dashboard.timeseries.title')}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={visibleItems}
          margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
        >
          <CartesianGrid stroke={tokens.line} strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            stroke={tokens.fgMuted}
            tick={{ fill: tokens.fgMuted, fontSize: 11 }}
            tickFormatter={(value: string) => value.slice(5)}
          />
          <YAxis
            stroke={tokens.fgMuted}
            tick={{ fill: tokens.fgMuted, fontSize: 11 }}
            allowDecimals={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: tokens.surface,
              border: `1px solid ${tokens.line}`,
              color: tokens.fg,
              borderRadius: 8,
            }}
            labelStyle={{ color: tokens.fgMuted }}
          />
          <Legend
            wrapperStyle={{ color: tokens.fgMuted, fontSize: 12 }}
            iconType="line"
          />
          <Line
            type="monotone"
            dataKey="total"
            name={labels.total}
            stroke={tokens.accent}
            strokeWidth={2}
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="answered"
            name={labels.answered}
            stroke={tokens.success}
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
