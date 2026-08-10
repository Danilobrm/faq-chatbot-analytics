import { Router } from "express";

import { sendChatMessage } from "../controllers/chatController.js";
import { optionalAuth } from "../middlewares/auth/requireAuth.js";

export const chatRoutes = Router();

// optionalAuth: admin autenticado OU visitante anônimo com slug. O controller
// decide qual dos dois é, e o token sempre vence o slug.
chatRoutes.post("/", optionalAuth, sendChatMessage);
