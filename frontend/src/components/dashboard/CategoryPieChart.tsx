import { useMemo } from 'react';
import {
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';

import { useChartTokens } from '../../hooks/useChartTokens.ts';
import { useT } from '../../i18n/index.tsx';

export interface CategorySlice {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
}

interface CategoryPieChartProps {
  items: CategorySlice[];
}

export function CategoryPieChartSkeleton() {
  return (
    <div
      className="flex h-64 w-full items-center justify-center"
      aria-busy="true"
    >
      <div className="h-40 w-40 animate-pulse rounded-full bg-skeleton" />
    </div>
  );
}

export default function CategoryPieChart({ items }: CategoryPieChartProps) {
  const t = useT();
  const tokens = useChartTokens();

  const data = useMemo(() => {
    return items.map((it) => ({
      name: it.categoryName ?? t('dashboard.byCategory.other'),
      value: it.count,
    }));
  }, [items, t]);

  if (data.length === 0) {
    return (
      <p className="text-sm text-fg-muted" role="status">
        {t('dashboard.empty')}
      </p>
    );
  }

  return (
    <div
      className="h-64 w-full"
      role="figure"
      aria-label={t('dashboard.byCategory.title')}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={50}
            outerRadius={90}
            paddingAngle={2}
            stroke={tokens.surface}
          >
            {data.map((_, index) => (
              <Cell
                key={index}
                fill={tokens.palette[index % tokens.palette.length]}
              />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: tokens.surface,
              border: `1px solid ${tokens.line}`,
              color: tokens.fg,
              borderRadius: 8,
            }}
          />
          <Legend
            wrapperStyle={{ color: tokens.fgMuted, fontSize: 12 }}
            iconType="circle"
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
