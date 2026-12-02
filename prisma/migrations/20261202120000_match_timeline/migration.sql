-- AlterTable
ALTER TABLE "Match" ADD COLUMN "timeline" JSONB;
ALTER TABLE "Match" ADD COLUMN "timelineFetchedAt" TIMESTAMP(3);
