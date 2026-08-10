import { Router } from "express";

import {
  getPublicFaqs,
  getTenant,
  getTenants,
} from "../controllers/publicController.js";

/** Tudo aqui é anônimo por design — é o que o chat público em /chat consome. */
export const publicRoutes = Router();

publicRoutes.get("/tenants", getTenants);
publicRoutes.get("/tenants/:slug", getTenant);
publicRoutes.get("/faqs", getPublicFaqs);
