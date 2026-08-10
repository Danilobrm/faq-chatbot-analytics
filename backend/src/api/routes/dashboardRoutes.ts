import { Router } from "express";

import {
  byCategory,
  metrics,
  timeseries,
  topQuestions,
  unansweredQuestions,
} from "../controllers/dashboardController.js";

/**
 * Montado em `/dashboard` (com `requireAuth` no mount). As URLs finais seguem
 * idênticas às de antes — `/health` mudou de arquivo, não de endereço.
 */
export const dashboardRoutes = Router();

dashboardRoutes.get("/metrics", metrics);
dashboardRoutes.get("/top-questions", topQuestions);
dashboardRoutes.get("/unanswered-questions", unansweredQuestions);
dashboardRoutes.get("/by-category", byCategory);
dashboardRoutes.get("/timeseries", timeseries);
