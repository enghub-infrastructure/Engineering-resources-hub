-- CreateEnum
CREATE TYPE "AcademicDeletionTargetType" AS ENUM ('COURSE', 'COURSE_OFFERING');

-- AlterTable
ALTER TABLE "University" ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "Faculty" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "Department" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "Programme" ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "AcademicSession" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "ProgrammeSession" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "ProgrammeLevel" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "Semester" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- AlterTable
ALTER TABLE "CourseOffering" ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusBeforeTrash" "RecordStatus",
ADD COLUMN     "trashReason" TEXT,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "trashedById" UUID;

-- CreateTable
CREATE TABLE "AcademicModeratorAssignment" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "departmentId" UUID,
    "programmeId" UUID,
    "grantedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademicModeratorAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicCatalogueEvent" (
    "id" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityIdSnapshot" TEXT NOT NULL,
    "actorId" UUID,
    "actorRole" TEXT,
    "action" TEXT NOT NULL,
    "previousValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademicCatalogueEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicDeletionRequest" (
    "id" UUID NOT NULL,
    "targetType" "AcademicDeletionTargetType" NOT NULL,
    "targetCourseIdSnapshot" UUID NOT NULL,
    "targetSemesterIdSnapshot" UUID,
    "targetAcademicSessionIdSnapshot" UUID,
    "requestedById" UUID NOT NULL,
    "requestedByRole" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DeletionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedByRole" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicDeletionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcademicModeratorAssignment_userId_idx" ON "AcademicModeratorAssignment"("userId");

-- CreateIndex
CREATE INDEX "AcademicModeratorAssignment_departmentId_idx" ON "AcademicModeratorAssignment"("departmentId");

-- CreateIndex
CREATE INDEX "AcademicModeratorAssignment_programmeId_idx" ON "AcademicModeratorAssignment"("programmeId");

-- CreateIndex
CREATE INDEX "AcademicModeratorAssignment_grantedById_idx" ON "AcademicModeratorAssignment"("grantedById");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicModeratorAssignment_userId_departmentId_key" ON "AcademicModeratorAssignment"("userId", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicModeratorAssignment_userId_programmeId_key" ON "AcademicModeratorAssignment"("userId", "programmeId");

-- CreateIndex
CREATE INDEX "AcademicCatalogueEvent_entityType_entityIdSnapshot_createdA_idx" ON "AcademicCatalogueEvent"("entityType", "entityIdSnapshot", "createdAt");

-- CreateIndex
CREATE INDEX "AcademicCatalogueEvent_actorId_createdAt_idx" ON "AcademicCatalogueEvent"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AcademicDeletionRequest_status_createdAt_idx" ON "AcademicDeletionRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AcademicDeletionRequest_targetType_targetCourseIdSnapshot_idx" ON "AcademicDeletionRequest"("targetType", "targetCourseIdSnapshot");

-- CreateIndex
CREATE INDEX "AcademicDeletionRequest_requestedById_createdAt_idx" ON "AcademicDeletionRequest"("requestedById", "createdAt");

-- CreateIndex
CREATE INDEX "Faculty_status_trashedAt_idx" ON "Faculty"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "Department_status_trashedAt_idx" ON "Department"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "Programme_status_trashedAt_idx" ON "Programme"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "AcademicSession_status_trashedAt_idx" ON "AcademicSession"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "ProgrammeSession_status_trashedAt_idx" ON "ProgrammeSession"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "ProgrammeLevel_status_trashedAt_idx" ON "ProgrammeLevel"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "Semester_status_trashedAt_idx" ON "Semester"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "Course_status_trashedAt_idx" ON "Course"("status", "trashedAt");

-- CreateIndex
CREATE INDEX "CourseOffering_status_trashedAt_idx" ON "CourseOffering"("status", "trashedAt");

-- AddForeignKey
ALTER TABLE "AcademicModeratorAssignment" ADD CONSTRAINT "AcademicModeratorAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicModeratorAssignment" ADD CONSTRAINT "AcademicModeratorAssignment_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicModeratorAssignment" ADD CONSTRAINT "AcademicModeratorAssignment_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicModeratorAssignment" ADD CONSTRAINT "AcademicModeratorAssignment_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce a single, explicit scope for every academic moderator assignment.
ALTER TABLE "AcademicModeratorAssignment"
  ADD CONSTRAINT "AcademicModeratorAssignment_exactly_one_scope_check"
  CHECK (("departmentId" IS NOT NULL)::integer + ("programmeId" IS NOT NULL)::integer = 1);

-- Preserve target identity in snapshots while enforcing the target shape.
ALTER TABLE "AcademicDeletionRequest"
  ADD CONSTRAINT "AcademicDeletionRequest_target_shape_check"
  CHECK (
    ("targetType" = 'COURSE'
      AND "targetSemesterIdSnapshot" IS NULL
      AND "targetAcademicSessionIdSnapshot" IS NULL)
    OR
    ("targetType" = 'COURSE_OFFERING'
      AND "targetSemesterIdSnapshot" IS NOT NULL
      AND "targetAcademicSessionIdSnapshot" IS NOT NULL)
  );