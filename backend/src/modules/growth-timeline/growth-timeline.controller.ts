import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { ROLES } from '../../config/constants.js';
import {
  Student,
  InternalMark,
  AcademicRecord,
  CounsellingRecord,
  Achievement,
  StudentDocument,
  StudentProgress,
  MonthlyProgress,
  EarlyWarningFollowUp,
  MentorAssignment,
  Faculty,
} from '../../models/index.js';
import { loadAccessibleStudent, toIdString } from '../../utils/access.util.js';
import { isValidId } from '../../services/localId.js';
import {
  buildGrowthTimeline,
  GROWTH_EVENT_TYPES,
  GROWTH_FILTER_GROUPS,
  type GrowthFilterGroup,
  type GrowthEventType,
} from './growth-timeline.service.js';

/**
 * STUDENT GROWTH TIMELINE — GET /api/growth-timeline/student/:studentId
 * ===========================================================================
 * One student-scoped aggregate for the growth timeline UI in the student
 * profile.
 *
 * SCOPE (enforced HERE, on the server)
 * ---------------------------------------------------------------------------
 *   - STUDENT  -> own record only (verified session identity, never a query id)
 *   - FACULTY  -> only a student they hold an ACTIVE MentorAssignment for
 *   - HOD      -> only a student inside their own department
 *   - ADMIN    -> institution-wide
 *   - PRINCIPAL-> institution-wide, READ-ONLY (handled explicitly, like the
 *                 Early Warning module, because the shared `checkStudentAccess`
 *                 deliberately grants a Principal nothing)
 *
 * The :studentId path parameter is NEVER trusted as proof of authorisation; the
 * caller's role + verified identity decide what may be read. Sensitive
 * counselling narrative is withheld from roles that may not read the mentoring
 * narrative, and the event is flagged `restricted: true`.
 */

const csv = (value: unknown): string[] =>
  typeof value === 'string' && value.trim()
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** Which roles may read the confidential mentoring narrative. */
function roleCanViewCounsellingNotes(role: string | undefined): boolean {
  return role === ROLES.ADMIN || role === ROLES.DIRECTOR || role === ROLES.HOD || role === ROLES.FACULTY;
}

function roleCanManageFollowUp(role: string | undefined): boolean {
  return role === ROLES.ADMIN || role === ROLES.DIRECTOR || role === ROLES.HOD || role === ROLES.FACULTY;
}

const SCOPE_LABEL: Record<string, { label: string; description: string }> = {
  ADMIN: {
    label: 'Institution-wide',
    description: 'Every student, across all departments.',
  },
  DIRECTOR: {
    label: 'Institution-wide',
    description: 'Every student, across all departments.',
  },
  PRINCIPAL: {
    label: 'Institution-wide (read-only)',
    description: 'Institution-wide read-only access.',
  },
  HOD: {
    label: 'Department scope',
    description: 'Students inside your own department only.',
  },
  FACULTY: {
    label: 'Assigned mentees',
    description: 'Only students you are the active mentor for.',
  },
  STUDENT: {
    label: 'Own record',
    description: 'Your own growth timeline only.',
  },
};

export async function getStudentGrowthTimeline(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  const studentId = String(req.params.studentId || '');
  if (!studentId) return sendError(res, 'A student id or register number is required.', 400);

  try {
    // ---- 1. Resolve + authorise the student -------------------------------
    let student: any = null;

    if (user.role === ROLES.PRINCIPAL) {
      // Principal keeps institution-wide read-only visibility; resolved by
      // ObjectId or register number but never permitted to write.
      if (isValidId(studentId)) student = await Student.findById(studentId);
      if (!student) {
        student = await Student.findOne({ registerNumber: studentId.toUpperCase() });
      }
      if (!student) return sendError(res, 'Student record not found.', 404);
    } else {
      const { student: accessible, decision } = await loadAccessibleStudent(user, studentId);
      if (!accessible) return sendError(res, decision.message, decision.status);
      student = accessible;
    }

    const sid = toIdString(student._id) as string;

    // ---- 2. Load this ONE student's records -------------------------------
    const [mentorAssignment, marks, records, counselling, achievements, documents, progress, monthlyProgress, followUps] =
      await Promise.all([
        MentorAssignment.findOne({ student: sid, status: 'ACTIVE' })
          .populate({ path: 'mentor', populate: { path: 'user', select: 'fullName' } })
          .lean(),
        InternalMark.find({ student: sid }).lean(),
        AcademicRecord.find({ student: sid }).lean(),
        CounsellingRecord.find({ $or: [{ student: sid }, { studentId: sid }] })
          .populate({ path: 'mentor', populate: { path: 'user', select: 'fullName' } })
          .populate({ path: 'mentorId', populate: { path: 'user', select: 'fullName' } })
          .lean(),
        Achievement.find({ student: sid }).lean(),
        StudentDocument.find({ studentId: sid }).lean(),
        StudentProgress.find({ studentId: sid }).lean(),
        MonthlyProgress.find({ student: sid }).lean(),
        EarlyWarningFollowUp.find({ student: sid }).lean(),
      ]);

    // Populate the student's department/batch for the header. `loadAccessibleStudent`
    // returns a bare document, so re-read it with the reference fields populated
    // (single query; the builder only reads names/section/year).
    const populated = (await Student.findById(sid)
      .populate('department', 'name code')
      .populate('batch', 'name')
      .lean()) as any;
    if (populated) student = populated;

    const mentorName =
      (mentorAssignment as any)?.mentor?.user?.fullName ||
      (mentorAssignment as any)?.mentor?.fullName ||
      '';

    const scopeMeta = SCOPE_LABEL[user.role] || { label: 'Scoped access', description: '' };
    const canViewCounsellingNotes = roleCanViewCounsellingNotes(user.role);

    const timeline = buildGrowthTimeline({
      student,
      mentorName,
      role: user.role,
      canViewCounsellingNotes,
      canManageFollowUp: roleCanManageFollowUp(user.role),
      marks: marks as any[],
      records: records as any[],
      counselling: counselling as any[],
      achievements: achievements as any[],
      documents: documents as any[],
      progress: progress as any[],
      monthlyProgress: monthlyProgress as any[],
      followUps: followUps as any[],
      filterGroups: csv(req.query.groups).filter((g): g is GrowthFilterGroup =>
        (GROWTH_FILTER_GROUPS as readonly string[]).includes(g)
      ),
      filterTypes: csv(req.query.types).filter((t): t is GrowthEventType =>
        (GROWTH_EVENT_TYPES as readonly string[]).includes(t)
      ),
      filterFrom: typeof req.query.from === 'string' ? req.query.from : null,
      filterTo: typeof req.query.to === 'string' ? req.query.to : null,
      filterQuery: typeof req.query.q === 'string' ? req.query.q : '',
      filterVerified:
        req.query.verified === 'true' || req.query.verified === 'false'
          ? (req.query.verified as 'true' | 'false')
          : null,
    });

    // Attach the human scope label resolved from the caller's role.
    timeline.scope.label = scopeMeta.label;
    timeline.scope.description = scopeMeta.description;

    return sendSuccess(res, timeline);
  } catch (err: any) {
    console.error('getStudentGrowthTimeline error:', err);
    return sendError(res, 'Failed to build the student growth timeline.', 500);
  }
}
