-- Strictness is no longer chosen by people: every tag uses the same automatic rule.
ALTER TABLE "group_tags" DROP COLUMN "level";
-- Sort every tag again under that rule (the worker picks these up on start).
UPDATE "group_tags" SET "matchedAt" = NULL;
