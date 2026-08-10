import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import { renderWithProviders } from '../../test/render.tsx';

// Recharts renders inside a ResponsiveContainer that measures its parent —
// under jsdom the parent has 0px so nothing paints. We swap it for a plain
// div, and stub out the SVG primitives so we can assert on the mapped data.
vi.mock('recharts', () => {
  const passthrough = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ResponsiveContainer: passthrough,
    PieChart: passthrough,
    Pie: ({ data }: { data: Array<{ name: string; value: number }> }) => (
      <ul data-testid="pie-slices">
        {data.map((d) => (
          <li key={d.name}>
            {d.name}:{d.value}
          </li>
        ))}
      </ul>
    ),
    Cell: () => null,
    Tooltip: () => null,
    Legend: () => null,
  };
});

const { default: CategoryPieChart, CategoryPieChartSkeleton } =
  await import('./CategoryPieChart.tsx');

describe('CategoryPieChart', () => {
  it('renders a slice per category with i18n fallback for null names', () => {
    renderWithProviders(
      <CategoryPieChart
        items={[
          { categoryId: 1, categoryName: 'Contas', count: 12 },
          { categoryId: null, categoryName: null, count: 3 },
        ]}
      />,
    );

    expect(screen.getByText('Contas:12')).toBeInTheDocument();
    // "Outros" is the pt-BR translation for null category
    expect(screen.getByText('Outros:3')).toBeInTheDocument();
  });

  it('renders the empty state when items is []', () => {
    renderWithProviders(<CategoryPieChart items={[]} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});

describe('CategoryPieChartSkeleton', () => {
  it('has aria-busy on the skeleton element itself', () => {
    const { container } = renderWithProviders(<CategoryPieChartSkeleton />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});
