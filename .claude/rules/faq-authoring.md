# Rule — FAQ granularity and answer shape

The bot returns approved text verbatim. That means **adaptability comes from the data, not from runtime generation**. A FAQ that is too broad or written as a documentation paragraph produces the "engessado" feeling — and no rewriting layer fixes it, because rewriting cannot add information that was never curated.

Every FAQ published through the curator (`POST /api/curator/approve`) or seeded in `backend/db/seed.sql` MUST follow the shape below.

## One FAQ = one question

- A FAQ answers **exactly one** user question. If the answer covers two subtopics, it is two FAQs.
- Symptom of a violation: the user asks a narrow question, gets a correct-but-bloated answer covering four other things.
- Splitting is what makes retrieval feel adaptive: with narrow FAQs, the vector search **picks the right piece** instead of returning the whole block.
- Never merge FAQs "to reduce the count". Count is not a metric; precision is.

## Two-field answer

`faq_translations` carries both fields. Both are curated text — neither is generated at query time.

| Column | What it is | Where it shows |
|---|---|---|
| `answer_short` | The direct answer, **one sentence**, no preamble | The chat reply itself |
| `answer` | The same answer plus the detail that matters | Behind "Ver detalhes" |

Rules:

1. `answer_short` MUST answer the question standing alone. No "Depende.", no "Para isso, siga os passos abaixo." — those defer instead of answering.
2. `answer_short` MUST NOT contain information absent from `answer`. It is a compression, never an addition. The curator enforces this in `resolveAnswerShort` (`curator.service.ts`): an ungrounded short from the LLM is discarded and replaced by the deterministic first sentence.
3. `answer_short` is optional (`NULL`). NULL means the answer is already one sentence — the chat then returns `answer` and shows no disclosure. Do NOT store a short identical to `answer`.
4. `answer` MUST start with the direct answer, then develop. Never bury the answer under context.
5. Sequential instructions go in a list (`- ` or `1. `), not in running text.

## Curation warnings

`analyzeAnswerShape` (`modules/ai/guardrails.ts`) diagnoses the answer at draft time and returns warnings. They surface in the curator inbox and **never block publishing** — per the guardrails convention, they return, they do not throw.

| Code | Trigger | Fix |
|---|---|---|
| `answer_too_long` | > 600 chars or > 5 sentences | Cut what does not answer the question |
| `answer_multi_topic` | ≥ 2 embedded questions, or ≥ 2 topic-shift markers in a long answer | **Split into separate FAQs** |
| `answer_unstructured_steps` | ≥ 3 sequence markers in running text | Rewrite as a list |

A warning is a signal about **granularity**, not about wording. `answer_multi_topic` in particular almost always means "this should be two FAQs", not "shorten this paragraph".

## What NOT to do

- Do NOT add a runtime rewriting layer to compensate for a badly-shaped FAQ. Fix the FAQ. A generated paraphrase of a wrong-granularity answer is still the wrong answer, now non-deterministic.
- Do NOT let the LLM write `answer_short` unchecked — it is displayed **instead of** `answer`, so an ungrounded short is a user-visible hallucination on the direct answer line.
- Do NOT store translations of the short in `faq_variations`. Variations carry paraphrased **questions** with embeddings, nothing else.
- Do NOT skip `answer_short` on long answers because "the chat still works". It works by returning the whole block — which is the problem this rule exists to prevent.

## Where the LLM belongs

At curation time only: drafting `answer`/`answer_short`, proposing paraphrases, suggesting a split. Every output passes a human review before it reaches `status = 'approved'`. The query path stays retrieval-only — see the chat flow in `CLAUDE.md`.

## Why

Rigid answers have three distinct causes, and only one is a delivery problem:

1. **Wrong tone/format** — fixed by the two-field answer above.
2. **Wrong granularity** — fixed by splitting. No other fix exists.
3. **Partial intent** (the user asked something adjacent to what the FAQ covers) — not a delivery problem at all. It is a curation gap, and it must stay visible in the unanswered queue. Covering it with generated text destroys the signal that this product exists to measure.
