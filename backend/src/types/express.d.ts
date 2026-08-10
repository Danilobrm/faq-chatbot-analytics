import type { RequestAuth } from "../modules/auth/auth.types.js";

declare global {
  namespace Express {
    interface Request {
      /**
       * Preenchido por `requireAuth` / `optionalAuth`. OPCIONAL de propósito:
       * rotas públicas (`/api/chat` por slug, `/api/public/*`) chegam sem ele.
       * Leia sempre via `tenantOf(req)` / `authOf(req)` — nunca com `req.auth!`.
       */
      auth?: RequestAuth;
    }
  }
}

export {};
