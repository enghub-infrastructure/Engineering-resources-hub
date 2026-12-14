import { prisma } from '../../infrastructure/database.js';
import type { Prisma } from '../../generated/prisma/client.js';

export async function listUniversities() {
  return prisma.university.findMany({
    where: { status: 'ACTIVE', trashedAt: null },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      slug: true,
      countryCode: true,
      _count: { select: { faculties: { where: { status: 'ACTIVE', trashedAt: null } } } },
    },
  });
}

export async function listAcademicSessions(universitySlug?: string) {
  return prisma.academicSession.findMany({
    where: { status: 'ACTIVE', trashedAt: null, ...(universitySlug ? { university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } : {}) },
    orderBy: [{ startDate: 'desc' }, { label: 'desc' }],
    select: { id: true, label: true, university: { select: { id: true, name: true, slug: true } } },
  });
}

export async function listFaculties(universitySlug: string) {
  return prisma.faculty.findMany({
    where: { status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true, _count: { select: { departments: { where: { status: 'ACTIVE', trashedAt: null } } } } },
  });
}

export async function findFaculty(universitySlug: string, facultySlug: string) {
  return prisma.faculty.findFirst({ where: { slug: facultySlug, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } }, select: { id: true } });
}

export async function findDepartment(universitySlug: string, facultySlug: string, departmentSlug: string) {
  return prisma.department.findFirst({ where: { slug: departmentSlug, status: 'ACTIVE', trashedAt: null, faculty: { slug: facultySlug, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } }, select: { id: true } });
}

export async function listDepartments(universitySlug: string, facultySlug: string) {
  return prisma.department.findMany({
    where: { status: 'ACTIVE', trashedAt: null, faculty: { slug: facultySlug, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true },
  });
}

export async function listProgrammesInDepartment(universitySlug: string, facultySlug: string, departmentSlug: string) {
  return prisma.programme.findMany({
    where: { status: 'ACTIVE', trashedAt: null, department: { slug: departmentSlug, status: 'ACTIVE', trashedAt: null, faculty: { slug: facultySlug, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true, award: true, durationYears: true, levels: { where: { status: 'ACTIVE', trashedAt: null }, orderBy: { ordinal: 'asc' }, select: { id: true, code: true, label: true, ordinal: true, semesters: { where: { status: 'ACTIVE', trashedAt: null }, orderBy: { ordinal: 'asc' }, select: { id: true, code: true, label: true, ordinal: true } } } } },
  });
}

export async function findProgrammeInDepartment(universitySlug: string, facultySlug: string, departmentSlug: string, programmeSlug: string) {
  return prisma.programme.findFirst({
    where: { slug: programmeSlug, status: 'ACTIVE', trashedAt: null, department: { slug: departmentSlug, status: 'ACTIVE', trashedAt: null, faculty: { slug: facultySlug, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } } },
    select: {
      id: true, name: true, slug: true, award: true, durationYears: true,
      levels: { where: { status: 'ACTIVE', trashedAt: null }, orderBy: { ordinal: 'asc' }, select: { id: true, code: true, label: true, ordinal: true, semesters: { where: { status: 'ACTIVE', trashedAt: null }, orderBy: { ordinal: 'asc' }, select: { id: true, code: true, label: true, ordinal: true } } } },
      courses: { where: { status: 'ACTIVE', trashedAt: null }, orderBy: { code: 'asc' }, select: { id: true, code: true, title: true, creditUnits: true } },
    },
  });
}

type CourseFilters = { university?: string; faculty?: string; department?: string; q?: string; level?: string; session?: string; semester?: string; page: number; pageSize: number };

async function courseWhere(filters: CourseFilters): Promise<Prisma.CourseWhereInput> {
  const targetDepartment = filters.department ? await prisma.department.findFirst({
    where: {
      slug: filters.department,
      status: 'ACTIVE',
      trashedAt: null,
      faculty: {
        status: 'ACTIVE',
        trashedAt: null,
        ...(filters.faculty ? { slug: filters.faculty } : {}),
        university: { status: 'ACTIVE', trashedAt: null, ...(filters.university ? { slug: filters.university } : {}) },
      },
    },
    select: { id: true, facultyId: true, faculty: { select: { universityId: true } } },
  }) : null;
  const offeringFilters = [
    { status: 'ACTIVE' as const, trashedAt: null, semester: { status: 'ACTIVE' as const, trashedAt: null, programmeLevel: { status: 'ACTIVE' as const, trashedAt: null } }, academicSession: { status: 'ACTIVE' as const, trashedAt: null } },
    filters.level ? { semester: { programmeLevel: { code: filters.level } } } : undefined,
    filters.session ? { academicSession: { label: filters.session } } : undefined,
    filters.semester ? { semester: { code: filters.semester } } : undefined,
  ].filter((filter): filter is NonNullable<typeof filter> => filter !== undefined);
  return {
    status: 'ACTIVE' as const,
    trashedAt: null,
    programme: { status: 'ACTIVE' as const, trashedAt: null, department: { status: 'ACTIVE' as const, trashedAt: null,
      faculty: { status: 'ACTIVE' as const, trashedAt: null, ...(!filters.department && filters.faculty ? { slug: filters.faculty } : {}), university: filters.university ? { slug: filters.university, status: 'ACTIVE' as const, trashedAt: null } : { status: 'ACTIVE' as const, trashedAt: null } },
    } },
    ...(filters.department ? { OR: [
      { programme: { department: targetDepartment ? { id: targetDepartment.id } : { slug: filters.department } } },
      ...(targetDepartment ? [
        { sharingScope: 'FACULTY' as const, programme: { department: { facultyId: targetDepartment.facultyId } } },
        { sharingScope: 'UNIVERSITY' as const, programme: { department: { faculty: { universityId: targetDepartment.faculty.universityId } } } },
      ] : []),
    ] } : {}),
    ...(filters.q ? { AND: [{ OR: [
      { code: { contains: filters.q, mode: 'insensitive' as const } },
      { title: { contains: filters.q, mode: 'insensitive' as const } },
      { description: { contains: filters.q, mode: 'insensitive' as const } },
      { programme: { name: { contains: filters.q, mode: 'insensitive' as const } } },
      { programme: { department: { name: { contains: filters.q, mode: 'insensitive' as const } } } },
    ] }] } : {}),
    ...(filters.level || filters.session || filters.semester ? { offerings: { some: { AND: offeringFilters } } } : {}),
  };
}

const courseRelations = {
  programme: { select: { id: true, name: true, slug: true, department: { select: { id: true, name: true, slug: true, faculty: { select: { id: true, name: true, slug: true, university: { select: { id: true, name: true, slug: true } } } } } } } },
  offerings: { where: { status: 'ACTIVE', trashedAt: null, semester: { status: 'ACTIVE', trashedAt: null, programmeLevel: { status: 'ACTIVE', trashedAt: null } }, academicSession: { status: 'ACTIVE', trashedAt: null } }, select: { academicSession: { select: { id: true, label: true } }, semester: { select: { id: true, code: true, label: true, programmeLevel: { select: { id: true, code: true, label: true } } } } } },
} as const;

export async function listCourses(filters: CourseFilters) {
  const where = await courseWhere(filters);
  const [total, items] = await Promise.all([
    prisma.course.count({ where }),
    prisma.course.findMany({ where, orderBy: [{ code: 'asc' }, { title: 'asc' }], skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize, select: { id: true, code: true, title: true, description: true, creditUnits: true, isGeneralEngineering: true, sharingScope: true, ...courseRelations } }),
  ]);
  return { items, meta: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}

export async function findCourseById(courseId: string) {
  return prisma.course.findFirst({ where: { id: courseId, status: 'ACTIVE', trashedAt: null, programme: { status: 'ACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { status: 'ACTIVE', trashedAt: null, university: { status: 'ACTIVE', trashedAt: null } } } } }, select: { id: true, code: true, title: true, description: true, creditUnits: true, isGeneralEngineering: true, sharingScope: true, ...courseRelations } });
}

export async function findUniversityBySlug(slug: string) {
  return prisma.university.findFirst({
    where: { slug, status: 'ACTIVE', trashedAt: null },
    select: {
      id: true,
      name: true,
      slug: true,
      countryCode: true,
      faculties: {
        where: { status: 'ACTIVE', trashedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          departments: {
            where: { status: 'ACTIVE', trashedAt: null },
            orderBy: { name: 'asc' },
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  });
}

export async function findDepartmentInUniversity(
  universitySlug: string,
  facultySlug: string,
  departmentSlug: string,
) {
  const department = await prisma.department.findFirst({
    where: {
      slug: departmentSlug,
      status: 'ACTIVE',
      trashedAt: null,
      faculty: {
        slug: facultySlug,
        status: 'ACTIVE',
        trashedAt: null,
        university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null },
      },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      faculty: { select: { id: true, name: true, slug: true } },
      programmes: {
        where: { status: 'ACTIVE', trashedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          award: true,
          durationYears: true,
          levels: {
            where: { status: 'ACTIVE', trashedAt: null },
            orderBy: { ordinal: 'asc' },
            select: {
              id: true,
              code: true,
              label: true,
              ordinal: true,
              semesters: {
                where: { status: 'ACTIVE', trashedAt: null },
                orderBy: { ordinal: 'asc' },
                select: { id: true, code: true, label: true, ordinal: true },
              },
            },
          },
          courses: {
            where: { status: 'ACTIVE', trashedAt: null },
            orderBy: { code: 'asc' },
            select: {
              id: true,
              code: true,
              title: true,
              creditUnits: true,
              offerings: {
                where: { status: 'ACTIVE', trashedAt: null, academicSession: { status: 'ACTIVE', trashedAt: null }, semester: { status: 'ACTIVE', trashedAt: null, programmeLevel: { status: 'ACTIVE', trashedAt: null } } },
                select: {
                  academicSession: { select: { label: true } },
                  semester: {
                    select: {
                      label: true,
                      programmeLevel: { select: { code: true, label: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!department) return null;

  const generalCourses = await prisma.course.findMany({
    where: {
      status: 'ACTIVE',
      trashedAt: null,
      OR: [
        { isGeneralEngineering: true, programme: { status: 'ACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { id: department.faculty.id, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } } } },
        { sharingScope: 'FACULTY', programme: { status: 'ACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { id: department.faculty.id, status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } } } },
        { sharingScope: 'UNIVERSITY', programme: { status: 'ACTIVE', trashedAt: null, department: { status: 'ACTIVE', trashedAt: null, faculty: { status: 'ACTIVE', trashedAt: null, university: { slug: universitySlug, status: 'ACTIVE', trashedAt: null } } } } },
      ],
      id: { notIn: department.programmes.flatMap((programme) => programme.courses.map((course) => course.id)) },
    },
    orderBy: [{ code: 'asc' }, { title: 'asc' }],
    select: { id: true, code: true, title: true, description: true, creditUnits: true, sharingScope: true, ...courseRelations },
  });
  return { ...department, generalCourses };
}
