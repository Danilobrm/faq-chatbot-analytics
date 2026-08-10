export const templates = {
  answerFaq: "Answer the user using only the provided FAQ context.",
  routeIntent: "Classify the user intent before generating a response.",
} as const;

export type TemplateName = keyof typeof templates;
