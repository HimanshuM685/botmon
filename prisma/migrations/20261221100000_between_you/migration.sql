-- What two people have between them (nicknames, in-jokes, topics), encrypted, one per chat. Filled by the background job.
ALTER TABLE "ChatUpload" ADD COLUMN "betweenCipher" TEXT;
