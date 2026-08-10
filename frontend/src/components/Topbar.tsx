import { ArrowLeft } from 'lucide-react';
import { Link, useMatch, useNavigate } from 'react-router-dom';

import { useAuth } from '../hooks/useAuth.tsx';
import { useT } from '../i18n/index.tsx';

import AccountMenu from './AccountMenu.tsx';
import ThemeToggle from './ThemeToggle.tsx';

export default function Topbar() {
  const t = useT();
  const { isAuthenticated, user, revalidating, logout } = useAuth();
  const navigate = useNavigate();
  // Só aparece dentro de um assistente escolhido — no picker (`/chat`) e no
  // login não faz sentido oferecer "trocar assistente".
  const inTenantChat = useMatch('/chat/:slug');
  const inTenantPicker = useMatch('/chat');
  // Menu de conta é interno ao painel administrativo — nas rotas públicas
  // (picker + chat do assistente) esconde mesmo quando o admin está logado,
  // pra tela ficar limpa pro usuário final.
  const inPublicChat = Boolean(inTenantChat || inTenantPicker);

  function handleLogout() {
    logout();
    navigate('/chat', { replace: true });
  }

  return (
    <header className="flex h-14 flex-none items-center justify-between border-b border-line bg-canvas px-6">
      <div className="flex items-center gap-2">
        {inTenantChat && (
          <Link
            to="/chat"
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[13px] text-fg-muted transition hover:border-line-strong hover:bg-hover hover:text-fg"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
            {t('userChat.changeBot')}
          </Link>
        )}
      </div>
      <div className="flex items-center gap-1">
        <ThemeToggle />
        {!inPublicChat && isAuthenticated && user && (
          <AccountMenu
            user={user}
            onLogout={handleLogout}
            revalidating={revalidating}
          />
        )}
      </div>
    </header>
  );
}
