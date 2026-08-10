import { createFaq, listFaqs } from "../../modules/faq/faq.service.js";
import { tenantOf } from "../utils/authContext.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const getFaqs = asyncHandler(async (req, res) => {
  const faqs = await listFaqs(tenantOf(req));

  res.json({ items: faqs });
});

export const postFaq = asyncHandler(async (req, res) => {
  const faq = await createFaq(tenantOf(req), req.body);

  res.status(201).json(faq);
});
