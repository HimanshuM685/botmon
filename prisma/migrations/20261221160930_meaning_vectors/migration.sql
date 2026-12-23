-- Each sitting's meaning as a vector from one fixed model on botmon's own embedding server (lib/ai/embed.ts), so
-- finding a sitting by meaning no longer depends on which AI key the user has. The older per-key vectors stay in
-- "embedding" until this covers them. Exact search within one chat: no index.
ALTER TABLE "ChatEpisode" ADD COLUMN "meaning" halfvec(512), ADD COLUMN "meaningModel" TEXT;
