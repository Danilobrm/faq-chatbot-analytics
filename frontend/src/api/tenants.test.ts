import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUTH_TOKEN_STORAGE_KEY } from './authToken.ts';
import { TenantNotFoundError, fetchTenant, fetchTenants } from './tenants.ts';

const fetchMock = vi.fn();

const ACME = { slug: 'acme-shop', name: 'Acme Shop', botName: 'Nina' };

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('fetchTenants', () => {
  it('unwraps the items envelope', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [ACME] }),
    });

    await expect(fetchTenants()).resolves.toEqual([ACME]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/api/public/tenants',
    );
  });

  it('stays anonymous even when a token is stored', async () => {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'tok');
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [] }),
    });

    await fetchTenants();

    const init = fetchMock.mock.calls[0]?.[1] as {
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toBeUndefined();
  });
});

describe('fetchTenant', () => {
  it('encodes the slug in the path', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ACME,
    });

    await fetchTenant('acme shop/../x');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/api/public/tenants/acme%20shop%2F..%2Fx',
    );
  });

  it('maps 404 to TenantNotFoundError carrying the slug', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ code: 'tenant_not_found' }),
    });

    const error = await fetchTenant('nao-existe').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TenantNotFoundError);
    expect((error as TenantNotFoundError).slug).toBe('nao-existe');
  });
});
