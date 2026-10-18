/**
 * Truth helpers for a student's "Assigned Mentor" against the `/api/students`
 * payload (Student Master, Mentoring Records, Monthly Progress, PDF roster,
 * Student Documents header).
 *
 * The API only ever joins the student's ACTIVE MentorAssignment and answers
 * with the sentinel `current_mentor_name: 'Not Assigned'` (plus
 * `assignment_id: null` / `assignment_status: 'UNASSIGNED'`) when there is no
 * active assignment. A student therefore has a mentor only when the assignment
 * id, its ACTIVE status and a real mentor name all agree — anything else must
 * render as "Unassigned", never as a stale or sentinel mentor string.
 */
export interface StudentMentorFields {
  assignment_id?: string | null;
  assignment_status?: string | null;
  current_mentor_name?: string | null;
  /** Mentor employee ID from the ACTIVE assignment; '' when unassigned. */
  mentor_employee_id?: string | null;
}

/** True only when the student currently has an ACTIVE mentor assignment. */
export const hasActiveMentor = (student: StudentMentorFields | null | undefined): boolean =>
  Boolean(student?.assignment_id) &&
  student?.assignment_status === 'ACTIVE' &&
  Boolean(student?.current_mentor_name) &&
  student.current_mentor_name !== 'Not Assigned';

/** Display label for the mentor cell: the mentor's name, or 'Unassigned'. */
export const mentorLabel = (student: StudentMentorFields | null | undefined): string =>
  hasActiveMentor(student) ? String(student?.current_mentor_name) : 'Unassigned';
