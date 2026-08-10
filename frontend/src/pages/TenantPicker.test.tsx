import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/tenants.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/tenants.ts')>();
  return { ...actual, fetchTenants: vi.fn() };
});

import { fetchTenants } from '../api/tenants.ts';
import TenantPicker from './TenantPicker.tsx';
import { renderWithProviders, screen, waitFor } from '../test/render.tsx';

const fetchTenantsMock = vi.mocked(fetchTenants);

const TENANTS = [
  { slug: 'acme-shop', name: 'Acme Shop', botName: 'Nina', botGender: 'female' as const },
  { slug: 'clinica-vida', name: 'Clínica Vida', botName: 'Théo', botGender: 'male' as const },
];

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPicker() {
  return renderWithProviders(<TenantPicker />, { route: '/chat' });
}

describe('TenantPicker', () => {
  it('mantém título e subtítulo enquanto carrega', () => {
    fetchTenantsMock.mockReturnValue(new Promise(() => undefined));
    renderPicker();

    // Regra do esqueleto: a moldura da página fica, só a lista vira placeholder.
    expect(screen.getByText('Escolha um assistente')).toBeInTheDocument();
    expect(
      screen.getByRole('list', { name: 'Carregando assistentes' }),
    ).toHaveAttribute('aria-busy', 'true');
  });

  it('lista um link por tenant depois de carregar', async () => {
    fetchTenantsMock.mockResolvedValue(TENANTS);
    renderPicker();

    expect(
      await screen.findByRole('link', { name: /Nina/ }),
    ).toHaveAttribute('href', '/chat/acme-shop');
    expect(screen.getByRole('link', { name: /Théo/ })).toBeInTheDocument();
  });

  it('mostra estado vazio sem esconder o cabeçalho', async () => {
    fetchTenantsMock.mockResolvedValue([]);
    renderPicker();

    expect(
      await screen.findByText('Nenhum assistente disponível no momento.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Escolha um assistente')).toBeInTheDocument();
  });

  it('oferece nova tentativa quando a carga falha', async () => {
    fetchTenantsMock.mockRejectedValue(new Error('HTTP 500'));
    renderPicker();

    const retry = await screen.findByRole('button', {
      name: 'Tentar novamente',
    });

    fetchTenantsMock.mockResolvedValue(TENANTS);
    await userEvent.click(retry);

    await waitFor(() => expect(fetchTenantsMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('link', { name: /Nina/ })).toBeInTheDocument();
  });
});
