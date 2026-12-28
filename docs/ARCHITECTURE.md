# How botmon works

botmon reads a chat once, remembers what was said, connects it, and finds the right piece when you ask the coach something. This page explains the parts that do the remembering.

## The three layers

| Layer | Answers | Lives in | Tables |
|---|---|---|---|
| **Memory** | What was said? What do we know? | Postgres | `ChatEpisode`, `PersonFact` |
| **Graph** | How do things connect, and on what evidence? | Postgres | `MemoryNode`, `MemoryEdge`, `MemoryFinding` |
| **Vector** | What is close in meaning to this? | Qdrant | one collection of points |

Some words used below:

- **Sitting** (`ChatEpisode`): a stretch of chat with no gap over 30 minutes, at most 40 messages. Every message is in exactly one.
- **Memory** (`PersonFact`): one thing known about a person, such as "hates mushrooms". This is what the timeline shows.
- **Node and edge**: a person, place or thing, and a typed link between two of them (`them LIKES paneer`). An edge keeps the chat line it rests on.
- **Finding**: something the links show together, such as effort at a cost or a changed mind.
- **Vector**: a list of numbers an AI model makes from a text. Texts that mean similar things get similar numbers.

**The main rule: Postgres holds the truth, Qdrant is an index.** Qdrant never holds anything that can't be made again, and nothing it returns is trusted until the row has been read from Postgres.

```mermaid
flowchart LR
  U[Chat upload, coach, manual edits] --> PG[(Postgres<br/>encrypted chats, memories,<br/>graph, word index)]
  PG -->|text to embed| E[Embedding model<br/>user's key or EMBED_URL]
  E -->|vectors + ids| Q[(Qdrant)]
  C[Coach] -->|question as a vector| Q
  Q -->|row ids| C
  C -->|load rows by id| PG
```

## Writing: from chat to searchable

```mermaid
sequenceDiagram
  participant J as Background job
  participant PG as Postgres
  participant AI as Embedding model
  participant Q as Qdrant
  J->>PG: save sittings, memories, nodes (vectorSpace = null)
  J->>Q: is the collection there?
  Note over J,Q: No: stop here, before any AI quota is spent
  J->>AI: embed the text
  J->>Q: store vector + ids, wait until searchable
  J->>PG: mark the row (vectorSpace = the model's space)
```

1. The upload is stored encrypted. A background read (`lib/read/job.ts`) cuts it into sittings and picks out memories.
2. Memories are tied into the graph (`lib/graph-store.ts`). A new name is first compared with the existing ones, by spelling and by meaning, so "curd" joins "dahi" instead of becoming a second node.
3. Rows without a vector get one: sittings during the read, names and memories in the graph job (`lib/graph/job.ts`), which runs after a read, a coach reply or an edit.

`vectorSpace` on a row is the to-do list. Null means "not in Qdrant yet". It is set only after Qdrant confirms, so a crash in between just repeats one write. Editing a memory sets it back to null.

## Reading: how the coach finds things

Example: you ask *"what food does she like?"* and months ago she wrote *"i love wonton"*. No word matches.

```mermaid
flowchart TD
  A["what food does she like?"] --> V[Embed the question once]
  A --> W[Word search in Postgres]
  V --> S1[Closest sittings<br/>Qdrant]
  V --> S2[Closest memories<br/>Qdrant]
  S1 --> F[Fuse by rank]
  S2 --> F
  W --> F
  F --> L[Load the rows from Postgres:<br/>this person, this chat, not deleted]
  L --> R["[2026-02-01] Riya: i love wonton"]
```

- **By meaning** finds "wonton" from "food". **By words** finds exact names and places. The two lists are merged by rank (`fuse` in `lib/memory/split.ts`), so something high in both wins. Memories are not merged this way: the ones with the asked words all stay, and the closest by meaning are added after them, marked as maybe about something else.
- **The graph runs beside this.** The things your message names or means become starting nodes (`focusNodes`), and the graph gives the coach what is linked to them, with findings and evidence (`graph.brief` in `lib/graph.ts`). Vectors find the way in; the graph explains how things connect.

## Inside Qdrant

One collection per database, named `botmon_<hash of the database host, port and name>`. A dev branch and production can share a cluster without touching each other's points. For a database on localhost the machine's name is part of the hash too; `QDRANT_COLLECTION` sets the name by hand.

Each point is one row:

```json
{
  "id": "uuid made from kind + row id",
  "vector": { "gemini-embedding-001-256": [0.01, 0.42] },
  "payload": { "userId": "…", "kind": "sitting | node | memory", "scope": "chat id or person id", "ref": "row id" }
}
```

| Choice | Why |
|---|---|
| One collection for everyone, `userId` as the tenant | What Qdrant advises for many small tenants. Links between vectors are built per user (`m: 0`, `payload_m: 16`), not across users. |
| Tenant is the user, not the person | Moving a chat to another person changes nothing in Qdrant. |
| A named vector per model and size | Users bring different AI keys, and vectors of different models can't be compared. Each search stays inside one space. |
| Ids only in the payload | Chats are encrypted in Postgres; copying text here would undo that. |
| Word search stays in Postgres | It is the fallback when Qdrant is down, and a second copy would be one more thing to keep in step. |

Who makes the vectors:

| | Sittings and memories | Names in the graph |
|---|---|---|
| Gemini, OpenAI or NVIDIA key | the user's key | the user's key |
| Grok, Groq or OpenRouter key | none: words only | none: spelling only |
| `EMBED_URL` set (botmon's own server) | that server, for everyone | the user's key, if it can |

## Deleting

Deleting something puts it in the trash for 30 days. Its vector stays, because it can be restored, but every hit is checked against Postgres, so it is never shown.

The daily purge (`lib/purge.ts`) erases expired rows and then sweeps Qdrant: any point whose row is gone is deleted. One sweep covers every way a row can vanish (purge, removed chat, merged names, rebuilt sittings), so no delete path can be forgotten. A row erased outside the purge loses its vector at the next daily run. Editing a memory erases its old vector at once; if Qdrant is down then, the sweep does it. If the sweep fails, the purge job reports failure and the next run catches up.

## When something is down

| What | Effect |
|---|---|
| Qdrant down, slow (over 2 s) or not set up | Recall searches by words, names match by spelling. Indexing waits, without spending AI quota. |
| Database moved to another host | A new collection starts empty. Run `npm run vectors`, then delete the old collection by hand (the script lists it): the sweep never touches other collections. |
| Rows moving to another model (`EMBED_URL` turned on) | Both spaces are searched until the move ends, so nothing goes missing. |
| Embedding server down | Same, for that question. Indexing goes on with the next read. |
| Qdrant data lost | No user data is lost. Run `npm run vectors`; what Postgres no longer has a copy of is embedded again in the background, on the users' keys unless `EMBED_URL` is set. |

## Security rules

1. `userId` comes from the signed-in session, or from the row's owner in background jobs. Never from the request body or the model.
2. `lib/vector-store.ts` is the only file that talks to Qdrant. A search without an owner, a kind and a scope throws.
3. A hit is only an id. Its row is loaded with the person or chat in the query, and never from the trash.
4. `QDRANT_URL` must be https, or this machine. `QDRANT_API_KEY` is used on the server only.
5. Vectors are not readable text, but they are not anonymous either: someone holding them could guess at the topic. Treat the cluster as user data.

## Where things are

| File | Does |
|---|---|
| `lib/vector-store.ts` | Everything Qdrant: spaces, setup, store, search, sweep |
| `lib/memory/split.ts` | Cuts sittings, word hashes, rank fusion (pure) |
| `lib/memory/episodes.ts` | Stores sittings, reads their details, embeds sittings and memories |
| `lib/memory/recall.ts` | Answers "what do we know about…" |
| `lib/graph.ts` | The graph in memory: neighbours, paths, brief, tensions (pure) |
| `lib/graph-store.ts` | Saves memories, nodes and edges; merges and prunes |
| `lib/graph/vectors.ts` | Embeds with the user's key; matches names by meaning |
| `lib/graph/job.ts` | Background work: categories, evidence, indexing |
| `lib/ai/embed.ts` | botmon's own embedding server |
| `scripts/vectors.mts` | `npm run vectors`: sets up Qdrant and copies older vectors |

## Still to do

The older pgvector columns (`ChatEpisode.embedding`, `ChatEpisode.meaning`, `MemoryNode.embedding` and their model names) are no longer written or searched. Only `npm run vectors` reads them. They can be dropped once Qdrant has run well in production.

`docs/brain-plan.md` and `docs/self-profile.md` are earlier design notes, kept for history.
