import { ApiError } from '../../errors/ApiError.js';
import { prisma } from '../../infrastructure/database.js';
import type { StudentCourseSelectionInput } from './student-courses.schemas.js';

const selectionInclude = {
  course: { select: { id: true, code: true, title: true, creditUnits: true, sharingScope: true, programme: { select: { name: true, department: { select: { name: true } } } } } },
  semester: { select: { id: true, code: true, label: true, programmeLevel: { select: { code: true, label: true } } } },
  academicSession: { select: { id: true, label: true } },
} as const;

export async function listStudentCourses(userId: string) {
  return prisma.studentCourseSelection.findMany({
    where: { userId, course: { status: 'ACTIVE', trashedAt: null }, semester: { status: 'ACTIVE', trashedAt: null }, academicSession: { status: 'ACTIVE', trashedAt: null } },
    orderBy: [{ academicSession: { label: 'desc' } }, { semester: { ordinal: 'asc' } }, { course: { code: 'asc' } }],
    include: selectionInclude,
  });
}

export async function saveStudentCourses(userId: string, selection: StudentCourseSelectionInput) {
  const session = await prisma.academicSession.findFirst({
    where: { id: selection.academicSessionId, status: 'ACTIVE', trashedAt: null },
    select: { id: true, universityId: true },
  });
  if (!session) throw new ApiError(422, 'INVALID_STUDENT_COURSES', 'The selected academic session is no longer available. Refresh the list and try again.');

  const [courses, semester] = await Promise.all([
    selection.courseIds.length ? prisma.course.findMany({
      where: {
        id: { in: selection.courseIds }, status: 'ACTIVE', trashedAt: null,
        programme: { status: 'ACTIVE', trashedAt: null, department: { faculty: { universityId: session.universityId } } },
      },
      select: { id: true },
    }) : Promise.resolve([]),
    prisma.semester.findFirst({
      where: {
        id: selection.semesterId, status: 'ACTIVE', trashedAt: null,
        programmeLevel: { status: 'ACTIVE', trashedAt: null, programme: { department: { faculty: { universityId: session.universityId } } } },
      },
      select: { id: true },
    }),
  ]);
  if (courses.length !== selection.courseIds.length || !semester) {
    throw new ApiError(422, 'INVALID_STUDENT_COURSES', 'Selected courses must be active and belong to the university of the selected semester and session. Refresh the list and try again.');
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.studentCourseSelection.deleteMany({ where: { userId, semesterId: selection.semesterId, academicSessionId: selection.academicSessionId } });
    if (selection.courseIds.length) await transaction.studentCourseSelection.createMany({ data: selection.courseIds.map((courseId) => ({ userId, courseId, semesterId: selection.semesterId, academicSessionId: selection.academicSessionId })) });
  });
  return listStudentCourses(userId);
}
