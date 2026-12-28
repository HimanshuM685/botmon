# botmon

Upload a WhatsApp or Instagram chat with someone you care about (crush, girlfriend, favorite person) and get an honest AI read: where things stand, what they like, red/green flags, next moves and ready-to-send messages.

- Google sign-in via Neon Auth, up to 3 people per user
- Bring your own key: Gemini (free from AI Studio), OpenAI, xAI Grok, Groq or NVIDIA NIM
- Chats are parsed in the browser, then stored gzipped + AES-256-GCM encrypted in Postgres
- Re-upload a newer export of the same chat: only messages after what's stored are sent and added (exact de-dupe on the overlap)
- Re-analysis is incremental: the previous read plus only new messages go to the model; "Full re-read" redoes everything
- Detailed read: status + trend, personality with evidence, love languages, mood/triggers, interests, key facts, important dates, open threads, relationship phases, conflicts, your strengths/blind spots, next moves, messages to send
- Coach chat per person: "this happened, what now?" answered with the chat, latest read and timeline; it can search the full chat and saves new facts to the timeline. Every message is stored.
- The coach investigates before it answers: it reads the exact quote behind a link and cites it with its date, lists stored findings, says what used to be true, searches earlier conversations, and checks every message it drafts against what the person avoids and against how you type. Long conversations keep a running summary of their older part (nothing is deleted). A "why?" under each reply shows what it was built from
- Memory graph per person: people, places and things linked by what they like, avoid, fear and did. Different spellings of one thing ("Paneer", "paneer cubes", "panir") resolve to one node and are kept as aliases
- The graph fills itself in after each reply, on your own key with the provider's cheapest model: a new thing ("paneer") is asked once what it belongs under ("milk product"), and older memories get typed links. Capped per person per hour
- Evidence on every link: the exact chat line it rests on (stored encrypted, like the chat), its date and how it was said (warm, sarcastic, reluctant…). A sarcastic offer is not read as care. A changed preference replaces the old one and keeps it as history
- Findings from the links, stored per person: effort at a cost, a changed mind, something they remembered weeks later, warming or cooling over a month, an open promise. A new finding refreshes the read's advice by itself
- With Qdrant set up and a Gemini, OpenAI or NVIDIA key, names are also matched by meaning ("curd" finds "dahi") using embeddings of node labels only, never chat lines. With Grok, Groq or OpenRouter the same flows run on spelling alone
- With Qdrant set up, chats and memories are also searched by meaning ("what food does she like" finds "wonton"). With `EMBED_URL` set, by one model on your own embedding server, for every user; without it, by the user's key where it can embed
- The coach texts like a friend: it investigates first (private notes you never see), then replies in a few short texts, in the way you text. A message to send comes in its own bubble with Copy. It picks up your nicknames, in-jokes, how they reacted last time and what is coming up this week. Anything in quotation marks is checked against the real chat
- Memory map: typed links from the person to each topic, coloured by what they say and how it was said, findings flagged on the topics they rest on; click a link to read the exact line behind it
- Scores you can work on: each of the 7 scores on the read comes with one specific thing to try (tied to something real in your chat, never "talk more"). "Improve this" opens a coach conversation about that score and sets it as a goal; later reads show how each score moved since about a month ago (or since you started working on it) and mark a goal reached when it goes up a level
- You (/me): one profile of you, learned only from your own side of every chat and what you tell the coach: interests, values, habits, how you text and show care, strengths and blind spots, each backed by your own lines. Every person's coach uses it and spots what you have in common; it stays when you delete a person (or you can make it forget). Edit, pin, hide or add to it, and talk about yourself in "Coach me".
- Timeline (long-term memory) per person: filled by reads and the coach, editable by you, used in every read and chat
- 30-day trash for everything (people, chats, reads, coach conversations, timeline items, the account); restore any time, then erased by a daily job (or `npm run purge`)
- Analysis streams in live; history kept per person
- Training is opt-in and off by default: "Help train botmon" (asked once on the dashboard, always in Settings). Only users who agreed go into a training set, with known names, contact details and dates replaced
- Export / delete everything from Settings; the export includes the memory graph, and purge removes graph nodes nothing stands behind any more

> Google AI Pro / Gemini app subscriptions can't be used by third-party apps (Google offers no OAuth path for that quota), so users bring an API key.

## Architecture

Three layers, explained with diagrams in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

- **Memory** (Postgres): every stretch of chat, encrypted, and the facts learned from it
- **Graph** (Postgres): how people, places and things connect, with the chat line behind each link
- **Vector** (Qdrant): finds chats, memories and names by meaning. It holds only numbers and ids, never text

Postgres is the source of truth. Qdrant is an index that can be rebuilt, and without it botmon still searches by words.

## Stack

Next.js 16 (App Router) · Neon Postgres + Neon Auth (Managed Better Auth) · Qdrant (vector search) · Prisma 7 (node-postgres) · Vercel AI SDK 7 · Tailwind 4

## Local setup

```bash
npm install
neon login                          # once
neon deploy                         # provisions Postgres + Auth from neon.ts, writes DATABASE_URL* and NEON_AUTH_* to .env
echo "NEON_AUTH_COOKIE_SECRET=$(openssl rand -base64 32)" >> .env
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)" >> .env
npx prisma migrate deploy
# optional, for search by meaning: put QDRANT_URL and QDRANT_API_KEY in .env, then
npm run vectors
npm run dev
```

Google sign-in uses Neon's shared development credentials out of the box; localhost is a trusted domain by default.

## Production

1. Your own Google OAuth app (required for production): create an OAuth client in Google Cloud with redirect URI
   `<NEON_AUTH_BASE_URL>/callback/google`, then
   `neon neon-auth oauth-provider add google --oauth-client-id ... --oauth-client-secret ...`
2. Trust your domain: `neon neon-auth domain add https://<your-domain>`
3. Vercel env vars: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET` (the daily trash purge refuses to run without it). `vercel.json` runs the app in Singapore (`sin1`), next to the database; if yours is elsewhere, change it to match.
   On a host other than Vercel or Netlify, also set `APP_URL` to the app's own address (`https://<your-domain>`): background reads call it and don't start without it. This includes `npm start` on your own machine (`APP_URL=http://localhost:3000`). On Vercel, keep "Automatically expose System Environment Variables" on (Settings, Environment Variables), or set `APP_URL` for Production: reads need one of the two.
   Migrations run on production deploys (`vercel-build` runs `prisma migrate deploy`). Preview deploys skip them, so a pull request can't change the database before it is merged. Set `EMBED_URL` for Production only: a preview may run on a database without its newest columns.
4. Custom SMTP for auth emails if you add email sign-in later: https://neon.com/docs/auth/production-checklist.md

Qdrant (search by meaning): use a [Qdrant Cloud](https://cloud.qdrant.io) cluster close to the app, with a database API key that can write.

1. Put `QDRANT_URL` and `QDRANT_API_KEY` in `.env` and in the host's Production variables. Never expose them to the browser.
2. Run `npx prisma migrate deploy`, then `npm run vectors` (add `-- --dry-run` to only count). It creates the collection and copies the vectors still in Postgres, without AI calls. The version already running is not affected.
3. Deploy, then run `npm run vectors` once more for what was written in between. It is safe to repeat.

A free cluster has no backups, is suspended after a week without use and deleted after four: fine for trying it, not for real users. If the data is lost, run `npm run vectors` again (`-- --rebuild` if the collection still exists but is incomplete). Moving to another database host starts a new collection, so run it then too, and delete the old collection in the Qdrant console: it still holds users' vectors, and the daily purge only cleans the current one.

Embedding server (optional): run Qwen3-Embedding-0.6B behind an OpenAI-style `/v1/embeddings` (Text Embeddings Inference or vLLM) on HTTPS, with an API key and request logging off: it receives chat text. Set `EMBED_URL` (ending in `/v1`) and `EMBED_KEY`, deploy, then run `npm run embed` (needs Qdrant set up; uses `.env`, add `-- --dry-run` to preview) for the chats already stored. If the server is down, recall searches by words. Unset `EMBED_URL` and deploy to turn it off.

Trash purge: deleted items stay 30 days, then a daily Vercel cron (`vercel.json`, `/api/jobs/purge`) permanently erases them, including Neon Auth identities of deleted accounts. On another host, call that route daily with `Authorization: Bearer $CRON_SECRET`. By hand: `npm run purge` (uses `.env`, add `-- --dry-run` to preview).

Training set: `npm run training` (uses `.env`, add `-- --dry-run` to count) writes de-identified JSONL to `training-data/` from users who agreed. Run it right before training and delete the folder within 30 days, as the privacy page promises. `-- --ai-outputs` adds what the AI providers' models wrote: check their terms first. If you change what training covers, update the privacy page and raise `TRAINING_VERSION` (`lib/training/consent.ts`) so everyone is asked again.

**Never change or lose `ENCRYPTION_KEY`** — stored chats and API keys become unreadable.

## Scripts

- `npm test` — pure unit tests: parsers, stats, crypto, the memory graph, findings, coach tools, and the scenario fixtures
- `npm run lint`, `npm run build`
- `npm run vectors` — sets up Qdrant for this database and copies older vectors into it
- `npm run eval` — runs the scenario fixtures (`tests/fixtures/scenarios`) through a real model: extraction, categories, evidence, then the coach, and checks that the reply sounds like a person. Needs `EVAL_PROVIDER` and `EVAL_API_KEY` (optional `EVAL_MODEL`, `EVAL_RUNS`, `EVAL_ONLY`, `EVAL_SHOW=1` to print the replies); skipped without them
