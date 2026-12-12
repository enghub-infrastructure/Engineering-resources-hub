CREATE TYPE "CourseSharingScope" AS ENUM ('PROGRAMME', 'FACULTY', 'UNIVERSITY');

ALTER TABLE "Course"
ADD COLUMN "sharingScope" "CourseSharingScope" NOT NULL DEFAULT 'PROGRAMME';

UPDATE "Course"
SET "sharingScope" = 'FACULTY'
WHERE "isGeneralEngineering" = true
   OR upper("code") ~ '(^|-)GET[0-9]+'
   OR upper("code") ~ '^PHY(-|[0-9])'
   OR upper("code") ~ '^ENT[0-9]+';

UPDATE "Course"
SET "sharingScope" = 'UNIVERSITY'
WHERE upper("code") ~ '^GST[0-9]+';

CREATE INDEX "Course_sharingScope_idx" ON "Course"("sharingScope");
