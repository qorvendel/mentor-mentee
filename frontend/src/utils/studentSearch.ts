/**
 * Shared client-side search matcher for the Admin "Mentoring Records"
 * (Student Mentoring Directory) screen.
 *
 * The directory renders the already role-scoped roster the API returned in one
 * request, so filtering happens in the browser: a keystroke never triggers a
 * network call, and an HOD can never surface a student the backend withheld.
 *
 * Matching is deliberately simple and safe (same vocabulary rules as
 * `facultyMatchesQuery`):
 *   - case-insensitive;
 *   - the query is trimmed, and blank/whitespace-only queries match everything;
 *   - partial substrings match (e.g. "19CS" matches "19CS1001");
 *   - every whitespace-separated token must appear somewhere in the record, so
 *     "vish cse" matches Vishnu in CSE, and "Dr CSE" matches a CSE mentor.
 *
 * Searched vocabulary: student name, register number, department (code and
 * name), batch, assigned mentor name and mentor employee ID.
 */
export interface StudentSearchFields {
  full_name?: string | null;
  register_number?: string | null;
  department_code?: string | null;
  department_name?: string | null;
  batch_name?: string | null;
  /** Mentor's full name from the ACTIVE assignment; 'Not Assigned' otherwise. */
  current_mentor_name?: string | null;
  /** Mentor's employee ID from the ACTIVE assignment; '' when unassigned. */
  mentor_employee_id?: string | null;
}

/**
 * The API's sentinel for "no active mentor". It is a display string, not real
 * mentor data, so it is dropped from the haystack: searching "assigned" must
 * not return every unassigned student, and searching an empty mentor must not
 * match anything.
 */
const NOT_ASSIGNED = 'Not Assigned';

/** Fields searched for every mentoring record (one shared vocabulary). */
const searchableValues = (record: StudentSearchFields): Array<string | null | undefined> => [
  record.full_name,
  record.register_number,
  record.department_code,
  record.department_name,
  record.batch_name,
  record.current_mentor_name === NOT_ASSIGNED ? '' : record.current_mentor_name,
  record.mentor_employee_id,
];

/** True when the (possibly empty) query matches the mentoring record. */
export const studentMatchesQuery = (
  record: StudentSearchFields,
  query: string
): boolean => {
  const tokens = String(query ?? '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = searchableValues(record)
    .filter((value) => value !== null && value !== undefined)
    .map((value) => String(value).toLowerCase())
    .join(' ');

  return tokens.every((token) => haystack.includes(token));
};
