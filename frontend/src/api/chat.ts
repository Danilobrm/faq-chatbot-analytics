import { request } from './client.ts';

export type ChatStatus = 'ok' | 'blocked' | 'error';

export interface ChatReply {
  status: ChatStatus;
  reply: string;
  provider: string;
  sessionId?: string;
  matched?: boolean;
  /** Presente quando `status === 'error'`. Resolve `chat.error.<code>`. */
  code?: string;
}

export type ChatMode = 'user' | 'admin';

export interface SendChatOptions {
  sessionId?: string;
  mode?: ChatMode;
  /** Obrigatório no modo user. No admin o tenant vem do JWT. */
  tenantSlug?: string;
}

export async function sendChatMessage(
  message: string,
  options: SendChatOptions = {},
): Promise<ChatReply> {
  const { sessionId, mode = 'user', tenantSlug } = options;

  return request<ChatReply>('/api/chat', {
    method: 'POST',
    body: { message, sessionId, mode, tenantSlug },
    // O chat público NÃO manda bearer. Se um admin abre /chat/outra-empresa, um
    // token na requisição faria o backend resolver o tenant pelo JWT e
    // contradizer o slug da URL em silêncio.
    auth: mode === 'admin',
  });
}
