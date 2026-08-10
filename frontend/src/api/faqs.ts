import { request } from './client.ts';

export interface Faq {
  id: number;
  question: string;
  answer: string;
  language: string;
  categoryId: number | null;
}

/**
 * FAQs publicadas, com a tradução aprovada inline.
 *
 * Com `tenantSlug` usa a rota pública (chat anônimo em `/chat/:slug`); sem ele
 * usa a rota autenticada e o tenant sai do JWT (chat do curador).
 */
export async function fetchFaqs(tenantSlug?: string): Promise<Faq[]> {
  const path = tenantSlug
    ? `/api/public/faqs?tenantSlug=${encodeURIComponent(tenantSlug)}`
    : '/api/faqs';

  const data = await request<{ items: Faq[] }>(path, {
    auth: !tenantSlug,
  });
  return data.items;
}
