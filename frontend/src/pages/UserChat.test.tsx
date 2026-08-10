import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders, screen, waitFor } from '../test/render.tsx';

vi.mock('../api/faqs.ts', () => ({
  fetchFaqs: vi.fn(),
}));

vi.mock('../api/chat.ts', () => ({
  sendChatMessage: vi.fn(),
}));

vi.mock('../api/tenants.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/tenants.ts')>();
  return { ...actual, fetchTenant: vi.fn() };
});

import { sendChatMessage } from '../api/chat.ts';
import { fetchFaqs } from '../api/faqs.ts';
import { fetchTenant } from '../api/tenants.ts';

import UserChat from './UserChat.tsx';

const fetchFaqsMock = vi.mocked(fetchFaqs);
const sendMock = vi.mocked(sendChatMessage);
const fetchTenantMock = vi.mocked(fetchTenant);

const TENANT = {
  slug: 'acme-shop',
  name: 'Acme Shop',
  botName: 'Nina',
  botGender: 'neutral' as const,
};

const faqs = [
  {
    id: 1,
    question: 'Como rastrear meu pedido?',
    answer: 'Use o código no e-mail de confirmação.',
    language: 'pt-BR',
    categoryId: null,
  },
  {
    id: 2,
    question: 'Quais formas de pagamento são aceitas?',
    answer: 'Pix, boleto e cartão.',
    language: 'pt-BR',
    categoryId: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  fetchFaqsMock.mockResolvedValue(structuredClone(faqs));
  fetchTenantMock.mockResolvedValue({ ...TENANT });
  sendMock.mockResolvedValue({
    status: 'ok',
    reply: 'Use o código no e-mail de confirmação.',
    provider: 'retrieval',
    sessionId: 's1',
    matched: true,
  } as never);
});

describe('UserChat', () => {
  it('teaches the ? shortcut in the placeholder', async () => {
    renderWithProviders(<UserChat slug="acme-shop" />);

    expect(
      await screen.findByPlaceholderText(
        'Pergunte ou digite ? para ver perguntas frequentes',
      ),
    ).toBeInTheDocument();
  });

  it('does not scatter suggestion chips around the chat', async () => {
    renderWithProviders(<UserChat slug="acme-shop" />);
    await waitFor(() => expect(fetchFaqsMock).toHaveBeenCalled());

    expect(
      screen.queryByRole('button', { name: 'Como rastrear meu pedido?' }),
    ).not.toBeInTheDocument();
  });

  it('lists the published questions when the user types ?', async () => {
    renderWithProviders(<UserChat slug="acme-shop" />);
    await waitFor(() => expect(fetchFaqsMock).toHaveBeenCalled());

    await userEvent.type(screen.getByRole('textbox'), '?');

    expect(
      await screen.findByRole('listbox', { name: 'Perguntas frequentes' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Como rastrear meu pedido?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', {
        name: 'Quais formas de pagamento são aceitas?',
      }),
    ).toBeInTheDocument();
  });

  it('sends the picked question as natural language', async () => {
    renderWithProviders(<UserChat slug="acme-shop" />);
    await waitFor(() => expect(fetchFaqsMock).toHaveBeenCalled());

    await userEvent.type(screen.getByRole('textbox'), '?rastrear');
    await userEvent.click(
      await screen.findByRole('option', { name: 'Como rastrear meu pedido?' }),
    );

    await waitFor(() =>
      expect(sendMock.mock.calls[0]?.[0]).toBe('Como rastrear meu pedido?'),
    );
    expect(
      await screen.findByText('Como rastrear meu pedido?'),
    ).toBeInTheDocument();
  });

  it('still lets the user type when the FAQ list fails to load', async () => {
    fetchFaqsMock.mockRejectedValue(new Error('HTTP 500'));
    renderWithProviders(<UserChat slug="acme-shop" />);
    await waitFor(() => expect(fetchFaqsMock).toHaveBeenCalled());

    const input = screen.getByRole('textbox');
    await userEvent.type(input, '/');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toBeEnabled();
  });
});
