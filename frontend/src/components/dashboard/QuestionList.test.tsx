import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';

import QuestionList, { QuestionListSkeleton } from './QuestionList.tsx';
import { renderWithProviders } from '../../test/render.tsx';

describe('QuestionList', () => {
  const items = [
    { question: 'Como troco senha?', count: 12 },
    { question: 'Como faço pix?', count: 5 },
  ];

  it('renders every question with its rank + count', () => {
    renderWithProviders(<QuestionList items={items} />);
    expect(screen.getByText('Como troco senha?')).toBeInTheDocument();
    expect(screen.getByText('Como faço pix?')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('applies the warning variant class to counts', () => {
    const { container } = renderWithProviders(
      <QuestionList items={items} variant="warning" />,
    );
    const dangerCount = container.querySelector('.text-danger');
    expect(dangerCount).not.toBeNull();
  });

  it('renders empty when items is []', () => {
    const { container } = renderWithProviders(<QuestionList items={[]} />);
    expect(container.querySelectorAll('li').length).toBe(0);
  });
});

describe('QuestionListSkeleton', () => {
  it('renders the requested number of rows with aria-busy', () => {
    const { container } = renderWithProviders(
      <QuestionListSkeleton rows={3} />,
    );
    const list = container.querySelector('[aria-busy="true"]');
    expect(list).not.toBeNull();
    expect(container.querySelectorAll('li').length).toBe(3);
  });
});
