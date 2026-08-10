import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sendChatMessage } from './chat.ts';
import { AUTH_TOKEN_STORAGE_KEY } from './authToken.ts';

const fetchMock = vi.fn();

function okReply() {
  return {
    ok: true,
    status: 200,
    json: async () => ({ status: 'ok', reply: 'hi', provider: 'retrieval' }),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function optionsOf() {
  return fetchMock.mock.calls[0]?.[1] as RequestInit & {
    headers: Record<string, string>;
  };
}

describe('sendChatMessage', () => {
  it('POSTs JSON body and returns parsed reply', async () => {
    fetchMock.mockResolvedValue(okReply());

    const result = await sendChatMessage('hello');

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/chat');
    expect(optionsOf().method).toBe('POST');
    expect(optionsOf().headers['Content-Type']).toBe('application/json');
    expect(optionsOf().body).toBe(
      JSON.stringify({ message: 'hello', mode: 'user' }),
    );
    expect(result).toEqual({
      status: 'ok',
      reply: 'hi',
      provider: 'retrieval',
    });
  });

  it('throws on non-2xx', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(sendChatMessage('x')).rejects.toThrow('HTTP 500');
  });

  it('forwards sessionId for session continuity', async () => {
    fetchMock.mockResolvedValue(okReply());

    await sendChatMessage('hello', { sessionId: 'session-1' });

    expect(optionsOf().body).toBe(
      JSON.stringify({
        message: 'hello',
        sessionId: 'session-1',
        mode: 'user',
      }),
    );
  });

  it('sends the tenantSlug on the public chat', async () => {
    fetchMock.mockResolvedValue(okReply());

    await sendChatMessage('hello', { tenantSlug: 'acme-shop' });

    expect(optionsOf().body).toBe(
      JSON.stringify({
        message: 'hello',
        mode: 'user',
        tenantSlug: 'acme-shop',
      }),
    );
  });

  it('never sends a bearer in user mode, even with a stored token', async () => {
    // Um admin logado abrindo /chat/outra-empresa não pode fazer o backend
    // resolver o tenant pelo JWT e contradizer o slug da URL.
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'tok');
    fetchMock.mockResolvedValue(okReply());

    await sendChatMessage('hello', { tenantSlug: 'acme-shop' });

    expect(optionsOf().headers.Authorization).toBeUndefined();
  });

  it('sends the bearer in admin mode and no slug', async () => {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'tok');
    fetchMock.mockResolvedValue(okReply());

    await sendChatMessage('hello', { mode: 'admin' });

    expect(optionsOf().headers.Authorization).toBe('Bearer tok');
    expect(optionsOf().body).toBe(
      JSON.stringify({ message: 'hello', mode: 'admin' }),
    );
  });
});
