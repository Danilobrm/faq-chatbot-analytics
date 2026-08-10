import cors from "cors";
import express, { type Express } from "express";

import { env } from "../config/env.js";
import { authRoutes } from "./routes/authRoutes.js";
import { chatRoutes } from "./routes/chatRoutes.js";
import { curatorRoutes } from "./routes/curatorRoutes.js";
import { dashboardRoutes } from "./routes/dashboardRoutes.js";
import { faqRoutes } from "./routes/faqRoutes.js";
import { healthRoutes } from "./routes/healthRoutes.js";
import { publicRoutes } from "./routes/publicRoutes.js";
import { settingsRoutes } from "./routes/settingsRoutes.js";
import { requireAuth } from "./middlewares/auth/requireAuth.js";
import { errorHandler } from "./middlewares/errorHandler.js";

export function createServer(): Express {
  const app = express();

  // CORS não precisa de ajuste para o Bearer: com apenas `origin` definido, o
  // pacote `cors` reflete o `Access-Control-Request-Headers` do preflight.
  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json());

  // ---- Superfície pública ----
  app.use("/health", healthRoutes);
  app.use("/api/auth", authRoutes); // POST /login aberto; GET /me guarda no router
  app.use("/api/public", publicRoutes);
  app.use("/api/chat", chatRoutes); // optionalAuth: slug OU token

  // ---- Superfície autenticada ----
  // O guard fica no MOUNT, não rota a rota. Antes cada GET era declarado sem
  // middleware e ficava aberto por omissão; aqui esquecer é impossível, porque
  // não existe lugar onde omitir.
  app.use("/dashboard", requireAuth, dashboardRoutes);
  app.use("/api/faqs", requireAuth, faqRoutes);
  app.use("/api/curator", requireAuth, curatorRoutes);
  app.use("/api/settings", requireAuth, settingsRoutes);

  app.use(errorHandler);

  return app;
}
