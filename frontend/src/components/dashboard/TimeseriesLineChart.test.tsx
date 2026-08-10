import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import { renderWithProviders } from '../../test/render.tsx';

vi.mock('recharts', () => {
  const passthrough = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ResponsiveContainer: passthrough,
    LineChart: ({
      data,
      children,
    }: {
      data: Array<{ date: string; total: number; answered: number }>;
      children?: React.ReactNode;
    }) => (
      <div>
        <ul data-testid="ts-points">
          {data.map((d) => (
            <li key={d.date}>
              {d.date}={d.total}/{d.answered}
            </li>
          ))}
        </ul>
        {children}
      </div>
    ),
    Line: ({ name }: { name: string }) => (
      <span data-testid="ts-line">{name}</span>
    ),
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Legend: () => null,
  };
});

const { default: TimeseriesLineChart, TimeseriesLineChartSkeleton } =
  await import('./TimeseriesLineChart.tsx');

describe('TimeseriesLineChart', () => {
  it('renders one line per series (total + answered) with i18n names', () => {
    renderWithProviders(
      <TimeseriesLineChart
        items={[
          { date: '2026-08-01', total: 5, answered: 4 },
          { date: '2026-08-02', total: 3, answered: 2 },
        ]}
      />,
    );

    const lines = screen.getAllByTestId('ts-line');
    expect(lines).toHaveLength(2);
    const labels = lines.map((l) => l.textContent);
    // pt-BR: "Total" and "Respondidas"
    expect(labels).toContain('Total');
    expect(labels).toContain('Respondidas');

    expect(screen.getByText('2026-08-01=5/4')).toBeInTheDocument();
    expect(screen.getByText('2026-08-02=3/2')).toBeInTheDocument();
  });

  it('renders empty state when items is []', () => {
    renderWithProviders(<TimeseriesLineChart items={[]} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('trims leading days with no data so the line starts on the first day with activity', () => {
    renderWithProviders(
      <TimeseriesLineChart
        items={[
          { date: '2026-07-30', total: 0, answered: 0 },
          { date: '2026-07-31', total: 0, answered: 0 },
          { date: '2026-08-01', total: 2, answered: 1 },
          { date: '2026-08-02', total: 3, answered: 2 },
        ]}
      />,
    );

    expect(screen.queryByText('2026-07-30=0/0')).not.toBeInTheDocument();
    expect(screen.queryByText('2026-07-31=0/0')).not.toBeInTheDocument();
    expect(screen.getByText('2026-08-01=2/1')).toBeInTheDocument();
    expect(screen.getByText('2026-08-02=3/2')).toBeInTheDocument();
  });

  it('shows empty state when every day in the span has zero activity', () => {
    renderWithProviders(
      <TimeseriesLineChart
        items={[
          { date: '2026-08-01', total: 0, answered: 0 },
          { date: '2026-08-02', total: 0, answered: 0 },
        ]}
      />,
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});

describe('TimeseriesLineChartSkeleton', () => {
  it('has aria-busy on the skeleton element itself', () => {
    const { container } = renderWithProviders(<TimeseriesLineChartSkeleton />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});
