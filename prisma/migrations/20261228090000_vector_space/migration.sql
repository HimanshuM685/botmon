-- Vectors live in Qdrant (lib/vector-store.ts). Each row names the vector space its own is in; null: not indexed yet.
-- Additive: the pgvector columns stay until Qdrant has been seen working.
ALTER TABLE "ChatEpisode" ADD COLUMN "vectorSpace" TEXT;
ALTER TABLE "MemoryNode" ADD COLUMN "vectorSpace" TEXT;
ALTER TABLE "PersonFact" ADD COLUMN "vectorSpace" TEXT;
