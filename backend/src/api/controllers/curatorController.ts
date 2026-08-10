import {
  approveDraft,
  draftFaq,
  generateVariations,
  linkQuestionToFaq,
  listPending,
} from "../../modules/curator/curator.service.js";
import { tenantOf } from "../utils/authContext.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const getPending = asyncHandler(async (req, res) => {
  const limitParam = req.query.limit;
  const limit =
    typeof limitParam === "string" && Number.isFinite(Number(limitParam))
      ? Number(limitParam)
      : undefined;

  const items = await listPending(tenantOf(req), limit);
  res.json({ items });
});

export const postDraft = asyncHandler(async (req, res) => {
  const draft = await draftFaq(tenantOf(req), req.body);
  res.json(draft);
});

export const postApprove = asyncHandler(async (req, res) => {
  const { faq, resolvedInteractions, promotedVariations } = await approveDraft(
    tenantOf(req),
    req.body,
  );
  res.status(201).json({ ...faq, resolvedInteractions, promotedVariations });
});

export const postVariations = asyncHandler(async (req, res) => {
  const variations = await generateVariations(req.body);
  res.json({ variations });
});

export const postLink = asyncHandler(async (req, res) => {
  const result = await linkQuestionToFaq(tenantOf(req), req.body);
  res.status(201).json(result);
});
