import { z } from 'zod';

export const studentCourseSelectionSchema = z.object({
  semesterId: z.uuid(),
  academicSessionId: z.uuid(),
  courseIds: z.array(z.uuid()).max(300),
}).strict().superRefine(({ courseIds }, context) => {
  if (new Set(courseIds).size !== courseIds.length) context.addIssue({ code: 'custom', path: ['courseIds'], message: 'Each course can only be selected once.' });
});

export type StudentCourseSelectionInput = z.infer<typeof studentCourseSelectionSchema>;
