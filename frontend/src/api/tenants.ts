import { request } from './client.ts';

export type BotGender = 'neutral' | 'female' | 'male';

export interface PublicTenant {
  slug: string;
  name: string;
  botName: string;
  botGender: BotGender;
}

export class TenantNotFoundError extends Error {
  readonly slug: string;

  constructor(slug: string) {
    super('tenant_not_found');
    this.name = 'TenantNotFoundError';
    this.slug = slug;
  }
}

/** Lista do seletor em `/chat`. Anônima — é a porta de entrada pública. */
export async function fetchTenants(): Promise<PublicTenant[]> {
  const data = await request<{ items: PublicTenant[] }>('/api/public/tenants', {
    auth: false,
  });
  return data.items;
}

export function fetchTenant(slug: string): Promise<PublicTenant> {
  return request<PublicTenant>(
    `/api/public/tenants/${encodeURIComponent(slug)}`,
    {
      auth: false,
      onStatus: { 404: () => new TenantNotFoundError(slug) },
    },
  );
}
