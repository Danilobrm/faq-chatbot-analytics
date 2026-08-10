export const tasks = ["classify-intent", "retrieve-faq", "draft-response"] as const;

export type PromptTask = (typeof tasks)[number];
