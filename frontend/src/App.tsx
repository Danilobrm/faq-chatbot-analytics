import { Navigate, Route, Routes, useParams } from 'react-router-dom';

import AdminLayout from './components/AdminLayout.tsx';
import PublicLayout from './components/PublicLayout.tsx';
import RequireAuth from './components/RequireAuth.tsx';
import Chat from './pages/Chat.tsx';
import Dashboard from './pages/Dashboard.tsx';
import Login from './pages/Login.tsx';
import Settings from './pages/Settings.tsx';
import TenantPicker from './pages/TenantPicker.tsx';
import UserChat from './pages/UserChat.tsx';

/**
 * O `key={slug}` NÃO é cosmético. O React Router reaproveita o mesmo elemento
 * entre mudanças de `:slug`, então ir de /chat/a para /chat/b manteria o
 * `sessionIdRef` e o histórico de mensagens do tenant A e os enviaria contra o
 * tenant B. A key força a remontagem.
 */
function TenantChatRoute() {
  const { slug = '' } = useParams();
  return <UserChat key={slug} slug={slug} />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/chat" element={<TenantPicker />} />
        <Route path="/chat/:slug" element={<TenantChatRoute />} />
        <Route path="/login" element={<Login />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="chat" element={<Chat />} />
          <Route path="settings" element={<Settings />} />
        </Route>
      </Route>

      {/* /chat agora é o seletor — melhor aterrissagem que um chat sem tenant. */}
      <Route path="/" element={<Navigate to="/chat" replace />} />
      <Route path="*" element={<Navigate to="/chat" replace />} />
    </Routes>
  );
}
