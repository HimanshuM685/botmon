-- Whether the user agreed to help train botmon's models (lib/training/consent.ts). Null for everyone: off until they say yes.
ALTER TABLE "User" ADD COLUMN     "trainingAnsweredAt" TIMESTAMP(3),
ADD COLUMN     "trainingConsentAt" TIMESTAMP(3),
ADD COLUMN     "trainingVersion" INTEGER;
