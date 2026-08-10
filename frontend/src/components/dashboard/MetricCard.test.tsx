import { describe, expect, it } from 'vitest';

import { render, screen } from '@testing-library/react';

import MetricCard, { MetricCardSkeleton } from './MetricCard.tsx';

describe('MetricCard', () => {
  it('renders label, value and hint', () => {
    render(<MetricCard label="Total" value="42" hint="últimos 7 dias" />);
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('últimos 7 dias')).toBeInTheDocument();
  });

  it('shows positive delta with percent', () => {
    render(<MetricCard label="Consultas" value="120" delta={12} />);
    expect(screen.getByText('12%')).toBeInTheDocument();
  });

  it('shows negative delta as absolute value', () => {
    render(<MetricCard label="Erros" value="5" delta={-4} />);
    expect(screen.getByText('4%')).toBeInTheDocument();
  });

  it('omits delta block when delta is undefined', () => {
    render(<MetricCard label="Categorias" value="8" />);
    expect(screen.queryByText(/%$/)).toBeNull();
  });
});

describe('MetricCardSkeleton', () => {
  it('renders with aria-busy', () => {
    const { container } = render(<MetricCardSkeleton />);
    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
  });
});
