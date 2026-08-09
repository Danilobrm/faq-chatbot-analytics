import { useCallback, useEffect, useState } from 'react';

const HEALTH_URL = 'http://localhost:3000/health';

function StatusBadge({ state }) {
  const styles = {
    loading: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
    ok: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
    error: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  };

  const labels = {
    loading: 'Verificando...',
    ok: 'Online',
    error: 'Offline',
  };

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${styles[state]}`}
    >
      <span className="relative flex h-2 w-2">
        {state === 'loading' && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-75" />
        )}
        <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
      </span>
      {labels[state]}
    </span>
  );
}

export default function App() {
  const [state, setState] = useState('loading');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const checkHealth = useCallback(async () => {
    setState('loading');
    setError(null);

    try {
      const response = await fetch(HEALTH_URL);
      const payload = await response.json();

      if (!response.ok || payload.status !== 'ok') {
        throw new Error(payload.message || `HTTP ${response.status}`);
      }

      setData(payload);
      setState('ok');
    } catch (err) {
      setError(err.message);
      setState('error');
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 antialiased">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.15),transparent_55%)]" />

      <main className="relative mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-8 px-6 py-16">
        <header className="text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-sky-400">
            FAQ Chatbot
          </p>
          <h1 className="mt-3 bg-gradient-to-r from-white to-slate-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
            Dashboard Analítico
          </h1>
          <p className="mt-4 text-balance text-slate-400">
            Node 22 + Express + PostgreSQL 16 com pgvector, Ollama e React/Vite
            estilizado com Tailwind CSS.
          </p>
        </header>

        <section className="w-full rounded-2xl border border-white/10 bg-white/5 p-8 shadow-2xl shadow-sky-950/40 backdrop-blur">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold">Status do Backend</h2>
            <StatusBadge state={state} />
          </div>

          <dl className="mt-6 space-y-4 text-sm">
            <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
              <dt className="text-slate-400">Endpoint</dt>
              <dd className="font-mono text-slate-200">{HEALTH_URL}</dd>
            </div>

            <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
              <dt className="text-slate-400">Banco de dados</dt>
              <dd className="font-mono text-slate-200">
                {state === 'ok' ? data?.database : '—'}
              </dd>
            </div>

            <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
              <dt className="text-slate-400">Mensagem</dt>
              <dd className="text-slate-200">
                {state === 'ok' && data?.message}
                {state === 'error' && (
                  <span className="text-rose-300">{error}</span>
                )}
                {state === 'loading' && (
                  <span className="text-slate-500">Consultando API...</span>
                )}
              </dd>
            </div>

            {state === 'ok' && data?.checkedAt && (
              <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
                <dt className="text-slate-400">Verificado em</dt>
                <dd className="font-mono text-slate-200">
                  {new Date(data.checkedAt).toLocaleString('pt-BR')}
                </dd>
              </div>
            )}
          </dl>

          <button
            type="button"
            onClick={checkHealth}
            disabled={state === 'loading'}
            className="mt-8 w-full rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {state === 'loading' ? 'Verificando...' : 'Verificar novamente'}
          </button>
        </section>

        <footer className="text-xs text-slate-500">
          Certifique-se de que <code className="font-mono">docker compose up -d</code>{' '}
          está rodando antes de testar.
        </footer>
      </main>
    </div>
  );
}
