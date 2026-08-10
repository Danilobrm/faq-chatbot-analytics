import { Link } from 'react-router-dom';

import { useT } from '../../i18n/index.tsx';

import type { PublicTenant } from '../../api/tenants.ts';

/**
 * O esqueleto mora ao lado do componente real e reproduz a MESMA caixa do
 * cartão, para a troca esqueleto → conteúdo não empurrar nada na página.
 */
export function TenantListSkeleton({ rows = 3 }: { rows?: number }) {
  const t = useT();

  return (
    <ul
      className="space-y-3"
      aria-busy="true"
      aria-live="polite"
      aria-label={t('tenantPicker.loading')}
    >
      {Array.from({ length: rows }).map((_, index) => (
        <li key={index}>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <span className="block h-4 w-40 animate-pulse rounded bg-skeleton" />
            <span className="mt-2 block h-3 w-24 animate-pulse rounded bg-skeleton" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function TenantList({ items }: { items: PublicTenant[] }) {
  return (
    <ul className="space-y-3">
      {items.map((tenant) => (
        <li key={tenant.slug}>
          <Link
            to={`/chat/${tenant.slug}`}
            className="block rounded-2xl border border-line bg-surface p-4 transition hover:bg-hover"
          >
            <span className="block text-sm font-medium text-fg">
              {tenant.botName}
            </span>
            <span className="mt-0.5 block text-xs text-fg-muted">
              {tenant.name}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
