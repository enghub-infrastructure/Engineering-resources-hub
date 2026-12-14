CREATE TABLE "StudentCourseSelection" (
    "userId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "semesterId" UUID NOT NULL,
    "academicSessionId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentCourseSelection_pkey" PRIMARY KEY ("userId", "courseId", "semesterId", "academicSessionId"),
    CONSTRAINT "StudentCourseSelection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudentCourseSelection_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudentCourseSelection_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudentCourseSelection_academicSessionId_fkey" FOREIGN KEY ("academicSessionId") REFERENCES "AcademicSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "StudentCourseSelection_userId_academicSessionId_idx" ON "StudentCourseSelection"("userId", "academicSessionId");
