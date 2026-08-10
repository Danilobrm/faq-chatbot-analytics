# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project rules

Additional rules live in `.claude/rules/` and MUST be followed for any change in their scope:

- [`ui-design-system.md`](.claude/rules/ui-design-system.md) — UI changes consume tokens from `frontend/src/styles/theme.css`; no hardcoded colors.
- [`ui-i18n.md`](.claude/rules/ui-i18n.md) — Every user-facing string goes through `frontend/src/i18n/`; every locale in `availableLocales` gets the key.
- [`ui-loading-skeleton.md`](.claude/rules/ui-loading-skeleton.md) — Loading skeletons render on the element that is loading, never on the parent/wrapper.
- [`error-handling.md`](.claude/rules/error-handling.md) — Every async Express handler wrapped in `asyncHandler`; typed error classes mapped to HTTP status in `errorHandler`; frontend renders per-code UX, not raw messages.
- [`faq-authoring.md`](.claude/rules/faq-authoring.md) — One FAQ = one question; every answer is `answer_short` (direct, one sentence) + `answer` (detail). Multi-topic answers get split, never paraphrased at runtime.
- [`testing.md`](.claude/rules/testing.md) — Every change ships with tests in BOTH `backend/` and `frontend/`. Vitest is the runner in both packages. No "tests to follow later".

## Stack & runtime

- Node.js **>= 22** (both `backend/` and `frontend/` set `engines.node`)
- Both packages are **TypeScript** ESM (`"type": "module"`) — always use `import`, not `require`
- Backend transpiles with `tsc` (build) and runs via `tsx` (dev/watch)
- Frontend uses Vite 5 + React 18 + TypeScript (bundler moduleResolution) + Tailwind v4
- Postgres 16 with `pgvector` and Ollama run in Docker; API and Vite dev server run on the host

## Common commands

Infrastructure (from repo root). The compose file now defines FOUR services — `postgres`, `ollama`, `backend`, `frontend`. Use profiles/service names to pick a subset:

```bash
# Full stack (postgres + ollama + backend + frontend as containers)
# JWT_SECRET has NO default in compose — the `up` aborts without it, on purpose:
# a committed secret is a published production signing key.
export JWT_SECRET="$(openssl rand -base64 48)"
docker compose up -d --build
docker exec -it faq_ollama ollama pull nomic-embed-text
docker exec -it faq_ollama ollama pull llama3.2
docker exec faq_backend node dist/scripts/seed.js        # seed inside container (no tsx at runtime)

# Dev workflow — only infra in Docker, backend + frontend on host
docker compose up -d postgres ollama

# Wipe everything (postgres_data + ollama_data)
docker compose down -v

# Inspect
docker compose ps
docker compose logs -f backend
docker exec faq_ollama ollama list
```

To re-run only `backend/db/init.sql` without losing the Ollama model cache:

```bash
docker compose down
docker volume rm faq-chatbot-analytics_postgres_data
docker compose up -d
docker exec faq_backend node dist/scripts/seed.js        # if backend is containerised
# OR: (cd backend && npm run seed)                       # if backend runs on host
```

### Container images

- `backend/Dockerfile` — two-stage: `node:22-alpine` builder runs `tsc`, runtime installs prod deps only and executes `node dist/index.js`. `db/init.sql` and `db/seed.sql` are copied into the runtime image so `runMigrations()` and the seed script find them at `../../db/*` relative to `dist/config/` and `dist/scripts/`.
- `frontend/Dockerfile` — two-stage: `node:22-alpine` builder runs `vite build`, runtime is `nginx:1.27-alpine` serving `dist/` on port 8080 with an SPA fallback (`try_files $uri $uri/ /index.html`). Compose maps host `5173 → container 8080`.
- Both packages have a `.dockerignore` that excludes `node_modules`, `dist`, `.env*`, `coverage`, `*.tsbuildinfo`.

Backend (from `backend/`):

```bash
cp .env.example .env              # first time only
npm install
npm run dev                       # tsx watch src/index.ts — restarts on file change
npm run typecheck                 # tsc --noEmit
npm run build                     # tsc → dist/
npm start                         # node dist/index.js (requires build first)
npm run seed                      # 2 tenants + 2 admins + indexes both FAQ sets into pgvector
npm run lint                      # eslint .
npm run format                    # prettier --write .
npm test                          # vitest run (single pass)
npm run test:watch                # vitest (watch mode)
curl http://localhost:3000/health # smoke test — expects {status:"ok", database:"connected", ...}

# Seed logins (both password 123456):
#   danilo@admin.com → acme-shop    (bot Nina)    → public chat at /chat/acme-shop
#   giulia@admin.com → clinica-vida (bot Théo)    → public chat at /chat/clinica-vida
```

Frontend (from `frontend/`):

```bash
npm install
npm run dev                       # Vite dev server on :5173, --host enabled
npm run typecheck                 # tsc --noEmit
npm run build                     # tsc --noEmit && vite build
npm run preview
npm run lint                      # eslint .
npm run format                    # prettier --write .
npm test                          # vitest run (jsdom + Testing Library)
npm run test:watch                # vitest (watch mode)
```

Tooling: ESLint (flat config) + Prettier + Vitest are configured in both packages. Do NOT ship code without running `npm run lint` and `npm test` in the affected package(s). See the `testing.md` rule for what to cover.

## TypeScript conventions

- Backend `tsconfig.json` uses `module: NodeNext` + `moduleResolution: NodeNext`. **Relative imports MUST end in `.js`** (TS resolves the `.js` back to the `.ts` source at compile time). Example: `import { env } from "./config/env.js";`
- Frontend `tsconfig.json` uses `moduleResolution: bundler` with `allowImportingTsExtensions: true`. Local imports use `.ts` / `.tsx` extensions explicitly. `noEmit: true` — Vite handles bundling.
- Both configs have `strict: true`. Backend additionally uses `noUncheckedIndexedAccess`; frontend uses `noUnusedLocals` / `noUnusedParameters`.
- Do NOT rename `.ts` back to `.js` — the project is fully TypeScript.

## Environment loading

`src/index.ts` imports `dotenv/config` on its first line, so `backend/.env` is loaded automatically for both `npm run dev` (tsx) and `npm start` (built output). No `--env-file` flag needed.

Inside Docker (`faq_backend` container) the vars come from `docker-compose.yml` — no `.env` file is copied into the image. Defaults in `src/config/env.ts` still match the compose network (`postgres:5432`, `ollama:11434`) via the overrides passed by the compose file, and they match `localhost` when the backend runs on the host — so both flows work without editing `env.ts`.

`JWT_SECRET` is the one variable with **no default in compose** (`${JWT_SECRET:?…}`): `docker compose up` aborts without it. A committed default would be the production signing key published in the repo, and `assertProductionSecrets()` cannot save you from it — the guard only rejects `DEV_JWT_SECRET` and lengths under 32, so any 32-char string in the YAML passes and lets anyone forge a token for any tenant. Generate one with `openssl rand -base64 48`.

`JWT_EXPIRES_IN_SECONDS` (default `28800` = 8h) is the token lifetime. `verifyAuthToken` rejects a token without `exp`, so this value is not optional bookkeeping — it is what makes a stolen token expire.

**Two Ollama timeouts, on purpose.** `OLLAMA_TIMEOUT_MS` (default 300000) bounds the curator's chat model, where waiting minutes is fine. `OLLAMA_EMBED_TIMEOUT_MS` (default 15000) bounds the embedding call, which is the **only** Ollama hop on the chat hot path — a visitor will not wait 5 minutes, and an unbounded `fetch` leaves the Express socket open forever. Both are applied via `fetchWithTimeout` in `modules/ai/ollama-client.ts`; a new Ollama client MUST pass one.

**The frontend has exactly one env var, and it is BUILD-time.** `VITE_API_BASE_URL` (`frontend/.env.example`, default `http://localhost:3000`) is inlined by Vite into the bundle. Setting it through `environment:` in compose does nothing — the bundle is already generated — so `docker-compose.yml` passes it as a **build arg** to `frontend`. Changing it requires `docker compose up -d --build frontend`, not a restart.

## Backend architecture

Layered, single-responsibility per file. Follow this shape when adding features:

```
src/
├── index.ts                 # boot: assertProductionSecrets → migrations → app.listen
├── app.ts                   # re-exports index.ts (compat shim)
├── config/
│   ├── env.ts               # env vars + assertProductionSecrets()
│   ├── db.ts                # pg Pool + query() helper — import query, not the pool
│   └── migrate.ts           # runs backend/db/init.sql at boot
├── types/express.d.ts       # augments Express.Request with optional `auth`
├── scripts/
│   └── seed.ts              # db/seed.sql + bcrypt admins + indexes both tenants
└── api/
    ├── server.ts            # createServer() wires cors, json, routers, errorHandler
    ├── routes/*Routes.ts    # Router() only — no logic
    ├── controllers/*.ts     # req/res translation only, delegate to services
    ├── utils/authContext.ts # tenantOf(req) / authOf(req) — the only req.auth readers
    ├── middlewares/
    │   ├── errorHandler.ts  # terminal error handler (must be last)
    │   └── auth/requireAuth.ts # requireAuth + optionalAuth (validator.ts is GONE)
    └── modules/             # (lives at src/modules, imported via ../../modules)
        ├── tenants/         # TenantId brand, slug resolution (cached), public list
        ├── auth/            # jwt.ts, password.ts, auth.service.ts, auth.errors.ts
        ├── errors/          # InvalidInputError — campo obrigatório ausente → 422
        ├── faq/             # faq.service.ts → faq.repository.ts
        ├── curator/         # draft/approve/link + gates de groundedness
        ├── dashboard/       # dashboard.service.ts → dashboard.repository.ts
        ├── interactions/    # interactions.repository.ts (analytics writes)
        ├── unanswered/      # clustering semântico da fila + reconciliação
        ├── settings/        # persona do bot (nome, gênero, personalidade, idiomas)
        └── ai/              # llm.ts, guardrails.ts, ollama-client.ts, prompts/, retrieval/
```

Route mounting in `api/server.ts`. **The guard lives on the MOUNT, not per route** — before this, every `GET` was declared without middleware and was therefore open by omission:

```ts
app.use("/health",       healthRoutes);            // público (healthcheck do compose)
app.use("/api/auth",     authRoutes);              // POST /login aberto; GET /me guardado
app.use("/api/public",   publicRoutes);            // /tenants, /tenants/:slug, /faqs?tenantSlug=
app.use("/api/chat",     chatRoutes);              // optionalAuth: slug OU token

app.use("/dashboard",    requireAuth, dashboardRoutes);
app.use("/api/faqs",     requireAuth, faqRoutes);
app.use("/api/curator",  requireAuth, curatorRoutes);
app.use("/api/settings", requireAuth, settingsRoutes);
```

Do NOT add a route to an authenticated router expecting to opt out of the guard — mount it under `/api/public` instead, deliberately.

Every URL the frontend used before still resolves: `/health` only moved file (`healthRoutes`), and `dashboardRoutes` now declares its paths relative to the `/dashboard` mount.

`GET /api/public/faqs?tenantSlug=` exists because the **public** chat builds its `?` suggestion menu from published FAQs; `GET /api/faqs` now requires a token, so without the public twin the anonymous chat would lose its menu.

### Multi-tenancy — `tenantId` is ALWAYS the first repository argument

This is the single most important convention in the backend. Break it and tenants leak into each other silently.

- **Every** repository function and every tenant-scoped service function takes `tenantId: TenantId` as its **first positional parameter**. The one deliberate exception is `auth.repository.findUserByEmail`, because login happens *before* a tenant is known — it carries a comment saying so.
- `TenantId` (`modules/tenants/tenant.types.ts`) is a **branded** `number`: it is assignable to `number`, but a raw `number` is not assignable to it. That turns `findClusterQuestions(clusterId, tenantId, …)` argument transposition into a compile error instead of a leak. The brand is minted in exactly three places — JWT verification, slug resolution, and the seed — via `asTenantId()`.
- The compiler is the enforcement mechanism. A new repository query that forgets the scope is a *missing required argument* at every call site. This is why explicit threading was chosen over AsyncLocalStorage (which hides tenancy from signatures, so a forgotten `WHERE` compiles clean) and over Postgres RLS (same signature churn *plus* policy DDL, and the compose user owns the tables, so policies are bypassed unless `FORCE ROW LEVEL SECURITY` is also set).

**Which tables carry `tenant_id`:** `tenants`, `users`, `categories`, `faqs`, `interactions`, `unanswered_clusters`, `bot_settings`.

**Which do NOT, on purpose:** `faq_translations` and `faq_variations`. Both are only ever reached through a join on `faqs`, so the filter is `f.tenant_id = $n` at zero cost and there is no denormalized column to drift. Their writes use an `EXISTS (SELECT 1 FROM faqs WHERE id = $1 AND tenant_id = $n)` guard, so a foreign `faqId` is a no-op instead of a cross-tenant overwrite. Do NOT "simplify" this by adding the column.

Every `tenant_id` FK is `ON DELETE CASCADE` — that is what lets the seed replace itself with one `DELETE FROM tenants` instead of a global `TRUNCATE`.

Queries that are easy to get wrong, and why:

- `markAnsweredByTexts` matches by **normalized text**. Without `AND tenant_id = $3`, publishing "Aceitam Pix?" in tenant A silently closes the same pending question in tenant B.
- `findPendingQuestions` needs the filter in **both** CTEs (`cluster_rows` *and* `legacy_rows`). Missing either half merges the two curation queues.
- `resolveCluster` runs **two** UPDATEs; both need the scope.
- `findInteractionsTimeseries` puts the filter in the `LEFT JOIN` condition, not a `WHERE` — in a `WHERE` it would drop the empty days and the chart would lose its gaps.
- `findFaqs` must carry `f.status = 'active'`, the same filter `searchVectors` and `findApprovedTranslation` use. Without it a draft leaks through the anonymous `GET /api/public/faqs`, lands in the visitor's `?` menu, and the bot answers its own suggestion with the fallback.

**Known limitation:** the hnsw index cannot lead with a scalar column, so `searchVectors` post-filters by tenant over the `ef_search` candidate set. Irrelevant at demo scale; at scale it can return fewer than `TOP_K` rows and would need per-tenant partial indexes.

**Testing caveat:** unit tests mock `query`, so they prove the filter was *typed into the string*, not that it isolates. `tenant_id = $2` with the parameter at `$3` passes every assertion and leaks in production. Real isolation is verified end-to-end (see the curl checks in the README/verification flow); an opt-in integration suite against a disposable schema is the recommended next step.

### Authentication

Real auth replaced a client-side-only stub. Before this, `useAuth` hardcoded `admin`/`admin`, stored a token nothing ever transmitted, and every backend endpoint was reachable unauthenticated.

- **Transport**: HS256 JWT carrying `{ userId, tenantId }`, stored in `localStorage` under `auth_token`, sent as `Authorization: Bearer`. `jsonwebtoken` is used with an explicit `{ algorithms: ['HS256'] }` allowlist — that allowlist is what kills the `alg: none` / algorithm-confusion family. `verifyAuthToken` **returns** a discriminated union and never throws, per the guardrails convention; it also rejects a token without `exp` (an eternal token is not a valid token).
- **Passwords**: `bcryptjs`, cost 10. Pure JS, so the Alpine image needs no build toolchain.
- **No user enumeration**: unknown e-mail and wrong password both produce `UnauthorizedError('invalid_credentials')`, and the unknown-e-mail path still runs `verifyPassword` against a constant dummy hash so the endpoint is not a timing oracle.
- **`req.auth` is optional** (public routes have none). Read it only through `tenantOf(req)` / `authOf(req)` in `api/utils/authContext.ts` — the single audited place, which degrades a mis-mounted route into a clean 401 instead of a `TypeError` → 500. Never write `req.auth!`.
- **`optionalAuth`** (used only by `POST /api/chat`) tolerates a *missing* header but still 401s on a *present-but-invalid* one. Silently downgrading an expired admin session to anonymous would make the curator think they were testing their own bot while talking as a visitor.
- **`JWT_SECRET`**: defaults to `DEV_JWT_SECRET` so dev and tests work without `.env`. `assertProductionSecrets()` runs first thing in `src/index.ts` and refuses to boot in production with the dev value or fewer than 32 characters. It is a function, not a module-level throw, because `env.ts` is pure data imported by dozens of files. That guard is a **backstop, not the whole defence**: it accepts any 32-char string, so the secret must never be committed. `docker-compose.yml` therefore requires it from the environment (`${JWT_SECRET:?…}`) instead of shipping a default — see **Environment loading**.

### Tenant resolution for the chat

`POST /api/chat` serves two audiences, and the rules are enforced in `chatController` (not a middleware, because the outcome is a service argument):

1. **Token beats slug.** An authenticated admin never operates by URL slug; `tenantSlug` in the body is ignored entirely when `req.auth` is present. Otherwise an admin opening `/chat/outra-empresa` would write into someone else's base.
2. **`mode: "admin"` without a token is 401.** Otherwise any visitor could post `{ mode: "admin" }` to suppress `logInteraction` + `assignCluster`, and their questions would vanish from the dashboard and never reach the curation queue.
3. **Missing, malformed and unknown slug all raise `TenantNotFoundError` → 404.** Same situation for the user, one branch. The slug is regex-validated *before* touching the DB.
4. `resolveTenantBySlug` caches hits for 60s, **positive-only** — the key is attacker-controlled, so caching misses would let anyone grow the Map without bound.

The frontend mirrors rule 1: user-mode `sendChatMessage` sends `auth: false`, so a stored token can never contradict the slug in the URL.

### FAQ data model (3 tables)

The FAQ domain is split across three tables — see `backend/db/init.sql`. Do NOT collapse them.

- **`faqs`** — aggregator only. Holds `id`, `category_id`, `canonical_language`, `status`, `source_version`. No question/answer text lives here.
- **`faq_translations`** (PK `faq_id, language`) — question + `answer_short` + `answer` + `translation_status_enum` (`approved` | `draft` | `stale`) per language. This is the source of truth for the response text. `answer_short` is the direct one-sentence answer the chat returns; `answer` is the detail behind "Ver detalhes". `answer_short` is nullable — NULL means the answer is already a single sentence. See the [`faq-authoring`](.claude/rules/faq-authoring.md) rule.
- **`faq_variations`** — paraphrases per (faq_id, language) with `embedding vector(768)`. Boosts semantic retrieval. Answers are NOT stored here.

Semantics: "sinônimos in the same language" = variation. "Same FAQ in another language" = translation. Two different tables.

### Bot persona (`bot_settings`, one row PER TENANT)

`/admin/settings` is where the bot itself is configured — name, gender, personality and spoken languages. **One row per tenant** (PK = `tenant_id`), read/written through `modules/settings/`. The old singleton (`id = 1` with a CHECK constraint) is gone; the migration adopts a legacy row into the `legado` tenant rather than dropping it.

- `buildPersonaTexts(settings)` derives the texts the bot writes **on its own**: `greeting`, `identity` ("quem é você?"), `fallback` ("não encontrei"), `junk` ("não entendi"). Deterministic templates per personality; gender only inflects the role noun (`a assistente` / `o assistente` / `assistente virtual`). No LLM.
- **The bot's identity comes from `bot_settings`, never from a FAQ.** `classifyMessage` returns `kind: "identity"` for "qual seu nome?" / "quem é você?" / "você é um robô?", and `llm.ts` answers with `persona.identity` before any embedding. A FAQ carrying the name would go stale on the first rename in `/admin/settings`. The `IDENTITY_PATTERNS` in `guardrails.ts` are deliberately narrow (2nd-person pronoun or the noun `bot`/`assistente`/`chatbot`) so business questions like "qual o nome do sistema?" still reach retrieval.
- **Persona NEVER touches a FAQ answer — not even as a prefix.** The answered branch returns `bestHit.answer` verbatim and does not read `bot_settings` at all. A previous `answerLead` field prefixed `friendly` replies with `"Claro! "`; because it was a constant, **every** answer in a conversation opened with the same word, which reads as more robotic than no opening. Do not reintroduce a per-answer lead — tone belongs in the curated text. Any transformation of the curated body — prefix, paraphrase, summarize, re-tone — violates the [`faq-authoring`](.claude/rules/faq-authoring.md) rule.
- Persona is read only on the greeting / identity / fallback / junk branches, so it is off the answered hot path. The 30s cache is now a `Map<TenantId, …>` with **lazy eviction on read** — no `setInterval` sweeper, because a timer keeps the Node event loop alive and hangs vitest teardown. `updateBotSettings(tenantId, …)` refreshes that tenant's entry in place. `invalidateBotSettingsCache(tenantId?)` clears one tenant, or everything when called with no argument (which is what the tests do).
- A failed settings read is logged and falls back to `DEFAULT_BOT_SETTINGS` — persona bookkeeping must never break a conversation.
- `languages` is an array because a second locale is meant to be data, not migration. `SUPPORTED_LANGUAGES` in `settings.types.ts` is the gate — today `['pt-BR']`, and the UI locks the only language on (turning it off would mute the bot; the backend rejects with `languages_required`).
- Invalid payloads throw `InvalidSettingsError(code, field)` → 422 via `errorHandler`; the frontend renders `settings.errors.<code>`.

### Query-time chat flow (retrieval-only, no LLM in the hot path)

`POST /api/chat` runs, in order:

1. `guardrails.shouldBlockMessage` — reject empty/invalid input.
2. `guardrails.classifyMessage` — greeting shortcuts reply with the configured persona greeting (`resolvePersonaTexts()`), log `interaction_type = 'GREETING'`, skip retrieval entirely. Identity questions ("qual seu nome?") reply with `persona.identity` and log `IDENTITY`. Junk replies with the persona "não entendi" and logs `OUT_OF_SCOPE`. All three skip embedding + vector search.
3. `buildEmbeddings(message)` — vector via Ollama embedding model.
4. `searchVectors(vector, language, TOP_K)` in `retrieval/vector-store.ts` — JOINs `faq_variations` × `faq_translations` filtered by `t.status = 'approved'` AND `v.language = $language`.
5. If top hit ≥ `ANSWER_THRESHOLD` → return the approved text, log `FAQ_ANSWERED`. The reply is `translation.answer` byte-for-byte — no persona prefix, no rewriting, no extra settings read.
6. If not confident → return the persona fallback, log `UNANSWERED_BUSINESS`.

**Analytics never degrade a reply.** `trackInteraction` (the `logInteraction` wrapper inside `generateChatReply`) swallows and logs its own failures. By the time it runs the answer is already decided, so a bookkeeping error — an over-long `sessionId` against `interactions.session_id VARCHAR(100)`, Postgres in recovery — must not discard a retrieved answer nor turn a greeting into a 500. This is the same reasoning as the `assignCluster` guard; keep both.

**The error branch returns a `code`, not a stack trace.** `ChatReply` carries `code` (`retrieval_unavailable`, `invalid_message`) and a neutral `reply`; the driver text goes to `console.error` only. `POST /api/chat` answers HTTP 200 even on failure, so this is the only signal the client has — `useChat` renders `chat.errors.<code>` and falls back to `chat.error`. Never interpolate `err.message` into `reply`: that bubble is rendered to anonymous visitors and would disclose host, port and column names.

**No LLM runs in the hot path.** The bot returns approved answers verbatim; the Ollama chat model is only used by the curator (`modules/curator/`) to draft answers for the unanswered queue, propose `answer_short`, and generate question paraphrases — all behind human review before `status = 'approved'`.

Perceived adaptability comes from the curated data, not from generation: narrow FAQs (one question each) + the `answer_short` / `answer` split. A multi-topic answer is fixed by splitting the FAQ, never by paraphrasing at query time — see the [`faq-authoring`](.claude/rules/faq-authoring.md) rule.

### Unanswered queue — clustering and reconciliation

Grouping the queue by normalized text only collapses people who typed the same characters. `modules/unanswered/` groups by **meaning** instead:

- **Clustering** (`assignCluster`) — on the `UNANSWERED_BUSINESS` branch of `llm.ts`, the query vector is **already computed** for the FAQ search, so clustering costs no extra Ollama call. The vector is matched against open clusters at `CLUSTER_THRESHOLD` (0.85, deliberately stricter than `ANSWER_THRESHOLD`) and either joins one or opens a new one. `interactions.cluster_id` links the row. A clustering failure is logged and swallowed **only there** — the user's answer is already decided and must not degrade over queue bookkeeping.
- **Reconciliation** (`reconcileClusters`) — runs after `approveDraft` and `linkQuestionToFaq`. For each open cluster it runs the **same `searchVectors` + same `ANSWER_THRESHOLD` the chat uses**: a cluster closes if and only if the bot would now answer it. Never introduce a second notion of "answered" — it diverges from the chat silently.
- **Promotion** — when a cluster closes, up to `MAX_PROMOTED_VARIATIONS` (5) of its real user phrasings become indexed `faq_variations` of the resolving FAQ. Real phrasing is the best retrieval training data there is, so recall improves with usage without any LLM. `insertVariationIfAbsent` keeps repeated reconciliation runs idempotent.

Both `ANSWER_THRESHOLD` and `CLUSTER_THRESHOLD` live in `modules/ai/retrieval/thresholds.ts` — `llm.ts` re-exports the former for compatibility. Do NOT redefine either inline.

`findPendingQuestions` unions cluster rows with legacy rows (`cluster_id IS NULL`, still grouped by normalized text) so the queue is not empty right after the migration.

### Curator flow lives in the chat

Answering an unanswered question is a **conversation**, not a form — it happens in the admin chat (`/admin/chat`), not in Settings:

1. Curator types `/` → `ChatComposer` opens the command menu (`hooks/chatCommands.ts`). Three commands: `/pendentes` (unanswered queue), `/respostas` (published FAQs, via `GET /api/faqs`) and `/faq` (submenu of published questions to send as a message — the admin's way to test what a visitor gets).
2. `/pendentes` → assistant posts a `pending` card listing clusters with their alternative phrasings.
3. Curator clicks "Responder" → phase `awaiting_answer`, assistant asks what to answer.
4. Curator types the answer → phase `awaiting_confirm`, assistant asks for confirmation **in text** ("Ajustei assim: … Publico?"). The curator replies "sim" / "não" — there is no confirm card with buttons.
5. Curator confirms → **only now** `generateVariations` + `approveDraft` run, which triggers reconciliation.

The state machine is `useChat({ curator: true })` (`phase`, `pickPending`, `confirmAnswer`, `cancelAnswer`). Interactive steps are `card` values on the message stream, so the flow stays a single conversation. Nothing is written before step 5 — a cancel leaves no trace, and a rejected publish returns to `awaiting_confirm` with the typed answer intact.

**Step 1 has a shortcut, and its condition is narrow.** When the admin's own message hits the fallback, the reply carries an `answerCta` card ("responder agora") that jumps straight to phase `awaiting_answer` with that question as the target — no `/pendentes` round trip. It renders only when `curator && matched === false && provider === 'retrieval'`. The `provider` half is what matters: an `intent-gate` reply (greeting / identity / junk) also has `matched === false`, and offering to author a FAQ for "oi" is how the base fills with garbage.

### The `/` menu serves both chats

`hooks/chatCommands.ts` + `ChatComposer` back two different menus with one mechanism:

- **Admin** (`/admin/chat`) — `CHAT_COMMANDS`, prefix `/`. Item carries `labelKey`/`descriptionKey` (i18n) and submits its own `trigger`. Matching is **prefix-only** on the trigger.
- **User** (`/chat/:slug`) — suggested questions built by `buildQuestionCommands(questions, 8, '?')` from the published FAQs (`GET /api/public/faqs?tenantSlug=`), so the visitor's prefix is **`?`**, not `/`. Item carries `label` (the question text) and `submit` (the same question), so picking one sends **natural language**, never a command string. These declare `searchText`, which enables accent-insensitive **content** matching: `?pagamento` finds "Quais formas de pagamento são aceitas?".

`searchText` is what gates the two matching modes — without it an item stays prefix-only, so `/s` never lists `/pendentes`. Suggestions come from published FAQs on purpose: proposing a question the bot cannot answer is the shortest path to the first bad impression. A failed `fetchFaqs` degrades to a plain composer — the chat still works, there is just no menu.

**`/faq` is a submenu, built from the same two primitives.** Typing `/faq ` (with the trailing space, `expand` on the command) swaps `composerCommands` to `buildQuestionCommands(faqQuestions, 20)` and rewrites the matcher input to `` `/${value.slice('/faq '.length)}` ``. That slice is the whole trick: the question triggers do not start with `/faq`, so without it `/faq pix` would match nothing. It gives the admin the visitor's menu inside the curator chat without a second component.

Do NOT reintroduce loose suggestion chips around the user conversation. They competed with the composer for attention and did not scale past a handful of FAQs; the menu filters as you type. `SuggestionsCard` is not a relapse — it is a card **inside the message stream**, posted as the reply to `/faq`, so it scrolls away like any other turn instead of standing permanently next to the composer.

### Multi-language design

- FAQs are canonically stored in one language (`faqs.canonical_language`, default `pt-BR`). Every other supported language exists as an entry in `faq_translations` with its own `status`.
- **Detection is NOT implemented yet.** `generateChatReply` reads `body.language` and falls back to `"pt-BR"`; there is no `franc-min` (or any detector) in the dependency tree. Retrieval already filters by that language end to end (`searchVectors`, `assignCluster`, the persona texts), so adding detection is a change in one place — do not "prepare" for it by threading a second language parameter through the repositories.
- Whatever the source, the flow retrieves **inside** the resolved language and returns the pre-approved answer. No runtime translation, ever.
- The admin panel is where LLM enters the picture: (a) suggest a draft answer for `UNANSWERED_BUSINESS` items, (b) auto-draft translations of a newly approved FAQ into the other locales (each translation lands as `status = 'draft'` for review). Each locale carries its own `answer_short` — never derive one language's short from another's.
- Never add a `language` column to `faqs` beyond `canonical_language`. Never store translations of the same answer as duplicated rows in `faq_variations` — variations carry only paraphrases + embeddings.

### Intent gate

`modules/ai/guardrails.ts` exports `classifyIntent(message)` which returns `{ intent: "greeting" | "faq_query", cannedReply? }`. Greeting detection uses a normalized keyword match against a small list (pt-BR / en / es). Greetings short-circuit the pipeline so the bot does NOT consume embedding + vector search + LLM for "oi" / "hi" / "hola".

`normalize()` strips punctuation **anywhere in the string**, not only at the end. It used to strip only trailing punctuation, so "Oi, tudo bem?" left `oi,` / `bem?` as tokens that `stripGreetingTerms` could not match: the greeting was classified as a business question, consumed an embedding, missed the threshold, and opened an `unanswered_clusters` row that reconciliation can never close — the curator queue filled with "oi" and "bom dia". Any change to `normalize` must keep the comma cases in `guardrails.test.ts` green.

### Dashboard metrics count questions, not messages

`interactions` holds every turn of every conversation, and `was_answered = TRUE` on `GREETING` / `IDENTITY` / `OUT_OF_SCOPE` rows (the bot did reply — from the persona). So `was_answered` is **not** a question-level metric, and the aggregations filter on `interaction_type` instead:

- `answered_chats` = `FAQ_ANSWERED`, `unanswered_count` = `UNANSWERED_BUSINESS`, and `responseRate = answered / (answered + unanswered)`. Dividing by `total_chats` counted "oi" and "obrigado" in the denominator and reported a high rate for a bot that answered nothing.
- `total_chats` stays raw volume (every interaction) — that card is about traffic, not accuracy.
- `findUnansweredQuestions` filters on `interaction_type = 'UNANSWERED_BUSINESS'`, the **same criterion as `/api/curator/pending`**. The old `matched_faq_id IS NULL OR was_answered = FALSE` matched every greeting, so the card listed "oi (120)" and contradicted both the counter above it and the curator queue. Keep the two in sync: a dashboard that disagrees with the queue is worse than no dashboard.

### FAQ creation is embed-first

`createFaq` computes every embedding **before** `saveFaq`, and deletes the FAQ (`deleteFaq`, cascading) if the variation insert fails afterwards. `saveFaq` publishes immediately (`faqs.status = 'active'` + translation `approved`), so indexing after the commit meant an Ollama outage left a FAQ that `GET /api/faqs` lists — and the `?` menu suggests — while `searchVectors` cannot see it. Retrying then created a duplicate instead of repairing the first. Same reason `indexFaq` runs embed → delete → insert: a failed embedding must not wipe the variations that still answer.

### The curator draft is gated twice, and the gates are not interchangeable

`draftFaq` never trusts the LLM output. `DraftRejectionCode` = the `TrainableRejectionCode` union plus `llm_rejected`, `llm_invalid_json`, `answer_not_grounded`, `answer_hallucinated` — all → 422 via `DraftRejectedError`.

- **Groundedness (soft, statistical).** `coverage(answerTokens, groundingTokens)` must reach `MIN_ANSWER_GROUNDEDNESS` (0.35). The threshold is deliberately loose: `llama3.2` pads with connectives and echoes the question, so a strict ratio rejects usable drafts. Token comparison runs through a **pt-BR Snowball stemmer** (`snowball-stemmers`, the project's only reason for that dependency) so "entrega"/"entregas"/"entregamos" count as the same evidence — a raw `Set` match failed on inflection alone and reported honest answers as ungrounded.
- **Hard entities (strict, verbatim).** URLs, e-mails and numbers must appear **byte-for-byte** in the raw source or the draft is `answer_hallucinated`. This is the gate that actually stops invention; the 0.35 above is a smell test, not a defence. Do NOT "fix" a false rejection by loosening this one — a fabricated price or link is the worst possible output of a FAQ bot.

`resolveAnswerShort` is the third check and belongs to the [`faq-authoring`](.claude/rules/faq-authoring.md) rule: an ungrounded `answer_short` is discarded and replaced by the deterministic first sentence of `answer`.

### Error handling convention

Full policy: [`error-handling.md`](.claude/rules/error-handling.md). Key points:

- Every async handler MUST be wrapped in `asyncHandler(...)` from `src/api/utils/asyncHandler.ts`. Express 4 does not auto-forward promise rejections to the error middleware — a bare `async` handler that throws crashes Node.
- Services throw typed error classes (e.g. `DraftRejectedError` in `modules/curator/curator.service.ts`) that carry a machine-readable `code` and a human `reason`. A missing required field is `InvalidInputError(code, field)` from `modules/errors/` → 422 — never a bare `throw new Error("question é obrigatória")`, which lands in the 500 fallback and freezes pt-BR in the service.
- `errorHandler.ts` is the single Error → HTTP mapper: known error classes get their own status (e.g. `DraftRejectedError → 422`); everything else falls through to 500.
- **The 500 fallback never echoes `error.message`.** It logs the stack and returns `{ status: "error", code: "internal_error", message: <fixed safe text> }`. A pg/fetch message carries host, port, table and column names, and this handler also serves anonymous callers (`/api/auth/login`, `/api/public/*`, `/api/chat`). `getHealthReport` follows the same rule — `/health` is public.
- Auth/tenant branches: `UnauthorizedError → 401`, `ForbiddenError → 403`, `TenantNotFoundError → 404`. These three **never echo `error.message`**, unlike the 500 fallback — the message would be pt-BR frozen in the service (killing i18n), and for `invalid_credentials` it would hint which half of the credential was wrong. The `code` is the contract; the frontend renders `login.errors.<code>`.
- Frontend uses the returned `code` to render the right UX (i18n key like `chat.draft.rejected.<code>`), never the raw `message`.
- Do NOT add per-controller `try/catch` for the sole purpose of returning 500 — that duplicates `errorHandler`. Use `try/catch` only when the endpoint needs a non-500 structured response without throwing (see `dashboardController.health`).

## Frontend architecture

React 18 SPA with `react-router-dom` v7. Entry is `src/main.tsx` → `App.tsx`. Layout components live in `src/components/` (`AdminLayout`, `PublicLayout`, `Sidebar`, `Topbar`). Pages live in `src/pages/`.

- API client modules under `src/api/`. **All of them go through `client.ts`** — `request(path, { method, body, auth, onStatus })`, which is the single place that attaches `Authorization: Bearer`, resolves `API_BASE_URL`, and maps 401. Do not call `fetch` directly from a new api module.
  - `authToken.ts` — the only module touching the `auth_token` / `auth_user` storage keys. No imports, so `client.ts → authToken.ts` stays acyclic.
  - The client reads `localStorage` on **every** request rather than caching a token injected by the provider: a setter has an ordering hazard (requests fired before the provider's first effect would go out unauthenticated) and an in-memory copy goes stale against the `localStorage.clear()` the tests already do.
  - **Mapping a status yourself in `onStatus` opts that call out of the global sign-out.** That single rule is what stops a rejected login from triggering "session expired" + redirect. It is also how the curator/settings 422 handling survived the refactor byte-for-byte.
  - `ApiError.message` is `` `HTTP ${status}` ``. Several tests assert `rejects.toThrow('HTTP 500')`, but it is **not** rendered anywhere: `useChat` logs the exception and shows `t('chat.error')`. Do not print an `ApiError` (or any `err.message`) into UI — the chat bubble is a public surface.
- Hooks under `src/hooks/` (`useAuth`, `useChat`, `useTheme`, `useChartTokens`, `chatCommands`).
  - `useChat` treats a `status !== 'ok'` payload as an error even though the HTTP status is 200: it renders `chat.errors.<code>`, falling back to `chat.error` for a code this build does not know. The server's `reply` text is never shown on that branch.
  - `useChartTokens` subscribes to the `data-theme` attribute on `<html>` with a `MutationObserver` and re-reads `readChartTokens()`. `useTheme` is local `useState` with no context to subscribe to, so the attribute is the only signal; the previous `useMemo(readChartTokens, [])` froze the light palette and left the charts invisible on the dark canvas until a reload. Any new Recharts component MUST use this hook, never `readChartTokens()` directly.
  - `useAuth` hydrates from storage **synchronously** (only when *both* `auth_token` and `auth_user` are present — the token is authoritative), then revalidates in the background via `GET /api/auth/me`. Synchronous hydration is what lets `RequireAuth` keep no loading branch and never flash the login page on refresh; a route-level spinner would also violate the loading-skeleton rule. A network failure during revalidation does **not** sign anyone out — only a real 401 does.
  - The 401 handler **never navigates**. It clears the session and flips `sessionExpired`; `RequireAuth` re-renders and issues its own `<Navigate>`, preserving the `from` breadcrumb. That is why `AuthProvider` can stay outside `BrowserRouter` in `main.tsx`.
- Chat cards under `src/components/chat/`, rendered from `message.card` by `pages/Chat.tsx`. The `ChatCard` union in `useChat.ts` is the contract — adding a card means adding a variant there **and** a branch in `renderCard`:

  | `kind` | Card | Posted by |
  |---|---|---|
  | `pending` | `PendingQuestionsCard` | `/pendentes` |
  | `faqs` | `FaqListCard` | `/respostas` |
  | `suggestions` | `SuggestionsCard` | `/faq` |
  | `answerCta` | `AnswerCtaCard` | admin fallback (see curator flow) |
  | `confirm` | `ConfirmAnswerCard` | phase `awaiting_confirm` |

- Bot config widgets under `src/components/settings/` (`BotNameField`, `OptionCardGroup`, `LanguageList`, `FlagIcon`, `PersonaPreviewCard`, `SyncButton`) — each exports its own skeleton, per the `ui-loading-skeleton` rule. `FlagIcon` is the one place with literal colors: national flag colors are spec-fixed, not theme tokens. `SyncButton` is icon-only, so its accessible name is a **prop per state** (`label` / `syncingLabel` / `syncedLabel`) — an `aria-label` frozen at "salvar" would lie to a screen reader for the whole `syncing` → `synced` transition. Its `synced` check only survives while nothing changes: any edit patches back to `idle`, so the icon never claims persisted state that is stale.
- Design tokens: `src/styles/theme.css` — see the `ui-design-system` rule.
- i18n: `src/i18n/index.tsx` + `src/i18n/translations/<locale>.ts`, today `pt-BR` only. See the `ui-i18n` rule. `useI18n()` returns `{ locale, setLocale, t }`; `useT()` is the shorthand most components use. `t()` returns the key verbatim on a miss, so anywhere a **backend code** drives the message (`login.errors.<code>`, `settings.errors.<code>`) must compare the result to the key and fall back to a generic one — otherwise an unknown code prints `login.errors.foo` to the user.
- `i18n/fill.ts` interpolates `{placeholders}` into an already-translated string. It sits **outside** `t()` on purpose: interpolation is formatting, not translation, and folding it into `t()` would make every call site pay for a variadic signature it does not use.
- Tenant picker: `pages/TenantPicker.tsx` + `components/tenant/TenantList.tsx` (which exports its own `TenantListSkeleton`).
- Account menu: `components/AccountMenu.tsx` — avatar with the first letter of the e-mail, opening a `role="menu"` panel with the e-mail + tenant name above a "Sair" item. Hidden on the public routes (`/chat`, `/chat/:slug`) even for a logged-in admin, so the end-user surface stays clean.

### Routing

| Route | Auth | Notes |
|---|---|---|
| `/chat` | public | tenant picker |
| `/chat/:slug` | public | the tenant's chat; `?` opens its FAQ menu |
| `/login` | public | e-mail + password |
| `/admin`, `/admin/chat`, `/admin/settings` | `RequireAuth` | tenant comes from the JWT |
| `/` and `*` | — | redirect to `/chat` |

`<UserChat key={slug} …>` in `App.tsx` is **not cosmetic**: React Router reuses the same element across `:slug` changes, so `/chat/a` → `/chat/b` would keep tenant A's `sessionIdRef` and message history and post them against tenant B. The `key` forces a remount. `slug` is passed as a **prop**, not read with `useParams()` inside the page, so the page stays renderable without a router (which is how its tests mount it).

An unknown slug renders an inline "not found" card with a link back to `/chat` — never an automatic redirect, which would make a typo in a shared link look like a system failure.

Tailwind CSS **v4** is used via `@tailwindcss/vite` plugin. Styles are enabled by the single line `@import "tailwindcss";` in `src/index.css` — there is no `tailwind.config.js` and none is needed for v4's default preset. All theme colors come from `@theme inline` inside `src/styles/theme.css`.

## Database re-initialization

`backend/db/init.sql` is mounted at `/docker-entrypoint-initdb.d/` and runs on the **first** Postgres container start — but `src/index.ts` also calls `runMigrations()` on every backend boot, which replays the same file. So **idempotent additions reach existing volumes without a nuke**: use `CREATE ... IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, or a `DO $$ ... EXCEPTION WHEN duplicate_object $$` block (this is how `answer_short` was added). A destructive change (dropped column, changed type, new NOT NULL without default) still needs one of the resets below.

To apply non-idempotent schema changes during development:

- **Nuke both volumes:** `docker compose down -v && docker compose up -d` — this ALSO wipes the Ollama model cache. Re-pull models afterwards.
- **Nuke only Postgres:** `docker compose down && docker volume rm faq-chatbot-analytics_postgres_data && docker compose up -d` — keeps `ollama_data`.

After re-init, run `npm run seed` from `backend/` to repopulate categories, faqs, translations, and index variations into pgvector.

### The multi-tenant migration is non-destructive

Adding tenancy did **not** require `docker compose down -v`. Every statement is idempotent or self-disabling, and pre-existing rows are preserved:

- Rows with no owner are adopted by an auto-created `legado` tenant, and `bot_settings`' old `id = 1` row is re-keyed onto it (name/personality/gender/languages all survive). A fresh volume never creates `legado`. It shows up in the public picker until you remove it: `DELETE FROM tenants WHERE slug = 'legado';` (cascades).
- The `SET NOT NULL` sweep is catalog-driven and only touches columns still nullable — an unconditional `ALTER` would take `ACCESS EXCLUSIVE` on every table at every backend boot.
- `token_logs` was **dropped**: zero code referenced it, and an untenanted table inside a tenant database invites untenanted writes later.
- Two long-standing bugs were fixed alongside: the vector-dimension guard's `DROP TABLE unanswered_clusters CASCADE` silently removed the `interactions.cluster_id` FK (the recovery `ADD COLUMN IF NOT EXISTS` was a no-op because the column still existed), and `categories` had a **global** `UNIQUE(name)` that stopped two tenants from both having "Pagamentos".

### Seed

`db/seed.sql` no longer `TRUNCATE`s. It deletes only its own two tenants (`DELETE FROM tenants WHERE slug IN ('acme-shop','clinica-vida')`, cascading) so it is re-runnable without touching anyone else's data. Because `RESTART IDENTITY` is gone, FAQ ids are captured one at a time with `RETURNING … INTO` — `INSERT … SELECT … RETURNING` does not guarantee that returned rows correlate positionally with source rows, so the old "insert 5, then reference ids 1..5" scheme was relying on undefined behaviour.

Admin users are created in `scripts/seed.ts`, not in SQL, so the hash comes from the same `hashPassword` that `verifyPassword` checks against — a frozen bcrypt literal would silently drift if the cost factor ever changed, and the symptom would be "correct password rejected".

| Tenant | Admin | Bot | Domain |
|---|---|---|---|
| `acme-shop` — Acme Shop | `danilo@admin.com` | **Nina** · friendly · female | e-commerce, 5 FAQs |
| `clinica-vida` — Clínica Vida | `giulia@admin.com` | **Théo** · technical · male | clínica, 6 FAQs |

Both passwords are `123456` (override with `SEED_ADMIN_PASSWORD`). Interaction volumes and `created_at` spread differ per tenant on purpose, so the two dashboards diverge on every chart.

## GitHub workflow

### Branch names

Use the format `type/short-problem-summary` (kebab-case, no accents):

- `feat/nova-tela-login` — new features
- `fix/correcao-botao-enviar` — bug fixes
- `refactor/limpeza-codigo` — improvements that do not change business rules

### Commit messages

Use the format `type: short description in the imperative`:

- `feat: adiciona validação de email no login`
- `fix: corrige erro de carregamento da API`
- `refactor: extrai lógica de retrieval para módulo próprio`

Rules:

- Subject line in the imperative mood, lowercase after the type, no trailing period.
- One logical change per commit — do not mix a feature with an unrelated refactor.
- The commit body (optional) explains **why**, not what — the diff already shows what.
- Never commit or push unless explicitly asked. If the current branch is `main`, create a branch first.
