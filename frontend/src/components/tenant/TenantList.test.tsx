import { describe, expect, it } from 'vitest';

import TenantList, { TenantListSkeleton } from './TenantList.tsx';
import { renderWithProviders, screen } from '../../test/render.tsx';

const TENANTS = [
  { slug: 'acme-shop', name: 'Acme Shop', botName: 'Nina', botGender: 'female' as const },
  { slug: 'clinica-vida', name: 'Clínica Vida', botName: 'Théo', botGender: 'male' as const },
];

describe('TenantList', () => {
  it('links each tenant to its own chat url', () => {
    renderWithProviders(<TenantList items={TENANTS} />, { route: '/chat' });

    expect(screen.getByRole('link', { name: /Nina/ })).toHaveAttribute(
      'href',
      '/chat/acme-shop',
    );
    expect(screen.getByRole('link', { name: /Théo/ })).toHaveAttribute(
      'href',
      '/chat/clinica-vida',
    );
  });

  it('shows the bot name and the company behind it', () => {
    renderWithProviders(<TenantList items={TENANTS} />, { route: '/chat' });

    expect(screen.getByText('Nina')).toBeInTheDocument();
    expect(screen.getByText('Acme Shop')).toBeInTheDocument();
  });
});

describe('TenantListSkeleton', () => {
  it('renders the requested number of rows and announces loading', () => {
    renderWithProviders(<TenantListSkeleton rows={3} />);

    const list = screen.getByRole('list', { name: 'Carregando assistentes' });
    expect(list).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
});
