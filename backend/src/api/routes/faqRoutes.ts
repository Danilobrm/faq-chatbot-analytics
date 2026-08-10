import { Router } from "express";

import { getFaqs, postFaq } from "../controllers/faqController.js";

// Guardado no mount, em `server.ts`. O GET público equivalente vive em
// `/api/public/faqs?tenantSlug=`.
export const faqRoutes = Router();

faqRoutes.get("/", getFaqs);
faqRoutes.post("/", postFaq);
