import { Router } from "express";

import {
  getPending,
  postApprove,
  postDraft,
  postLink,
  postVariations,
} from "../controllers/curatorController.js";

// Guardado no mount, em `server.ts` — incluindo o GET, que antes ficava aberto.
export const curatorRoutes = Router();

curatorRoutes.get("/pending", getPending);
curatorRoutes.post("/draft", postDraft);
curatorRoutes.post("/approve", postApprove);
curatorRoutes.post("/variations", postVariations);
curatorRoutes.post("/link", postLink);
