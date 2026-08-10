import { useCallback, useEffect, useState } from 'react';

import { fetchTenants, type PublicTenant } from '../api/tenants.ts';
import TenantList, {
  TenantListSkeleton,
} from '../components/tenant/TenantList.tsx';
import { useT } from '../i18n/index.tsx';

type Status = 'loading' | 'ready' | 'error';

/**
 * Porta de entrada pública. Título e subtítulo ficam renderizados nos quatro
 * estados — só a lista vira esqueleto, para o usuário saber em que página está
 * enquanto os dados chegam.
 */
export default function TenantPicker() {
  const t = useT();
  const [status, setStatus] = useState<Status>('loading');
  const [tenants, setTenants] = useState<PublicTenant[]>([]);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    fetchTenants()
      .then((items) => {
        if (cancelled) return;
        setTenants(items);
        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <div className="flex h-full items-center justify-center px-6">
      <div className="w-full max-w-md">
        <h1 className="text-center text-2xl font-medium text-fg">
          {t('tenantPicker.title')}
        </h1>
        <p className="mb-8 mt-2 text-center text-sm text-fg-muted">
          {t('tenantPicker.subtitle')}
        </p>

        {status === 'loading' && <TenantListSkeleton rows={3} />}

        {status === 'ready' && tenants.length > 0 && (
          <TenantList items={tenants} />
        )}

        {status === 'ready' && tenants.length === 0 && (
          <p className="text-center text-sm text-fg-muted">
            {t('tenantPicker.empty')}
          </p>
        )}

        {status === 'error' && (
          <div className="text-center">
            <p className="text-sm text-fg-muted">
              {t('tenantPicker.loadError')}
            </p>
            <button
              type="button"
              onClick={retry}
              className="mt-4 inline-flex items-center justify-center rounded-full border border-line px-4 py-2 text-sm font-medium text-fg transition hover:bg-hover"
            >
              {t('tenantPicker.retry')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
