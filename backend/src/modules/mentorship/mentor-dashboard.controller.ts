import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import {
  Student,
  AcademicRecord,
  InternalMark,
  MentorAssignment,
  Faculty,
  CounsellingRecord,
  EarlyWarningFollowUp,
} from '../../models/index.js';
import {
  FOLLOW_UP_STATUS_LABEL,
  type FollowUpStatus,
} from '../../models/EarlyWarningFollowUp.model.js';
import { resolveFacultyIdForUser } from '../../utils/access.util.js';
import { loadEffectiveSeverityRules } from '../early-warning/early-warning.controller.js';
import type { FollowUpLookup } from '../early-warning/early-warning.service.js';
import { buildMentorDashboard, type MentorMenteeInput } from './mentor-dashboard.service.js';

/**
 * SMART MENTOR DASHBOARD — GET /api/mentorship/dashboard
 * ===========================================================================
 * One mentor-scoped aggregate for the Faculty dashboard.
 *
 * SCOPE (enforced HERE, on the server)
 * ---------------------------------------------------------------------------
 *   Only students with an ACTIVE MentorAssignment to the authenticated faculty
 *   member are ever loaded, and the mentor identity is resolved from the
 *   verified session/token — never from a query parameter. A mentor therefore
 *   cannot widen their own scope, and no other mentor's mentees are exposed.
 *
 * The route additionally carries `authorize(ROLES.FACULTY)`, so a Student, HOD,
 * Admin or Principal is refused before this function runs.
 *
 * Every number comes from records that were actually stored: nothing is
 * fabricated and a missing mark is never turned into a zero.
 */

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const text = (value: any): string => (typeof value === 'string' ? value : '');

export async function getMentorDashboard(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    // The mentor identity ALWAYS comes from the verified token/session.
    const mentorId = await resolveFacultyIdForUser(user);
    if (!mentorId) {
      return sendError(res, 'No faculty profile is linked to this account.', 403);
    }

    const faculty = (await Faculty.findById(mentorId)
      .populate('user', 'fullName')
      .populate('department', 'name code')
      .lean()) as any;
    const mentorName =
      text(faculty?.user?.fullName) || text(user.fullName) || text(faculty?.employeeId);
    const departmentName = text(faculty?.department?.name);

    // ONLY this mentor's active assignments.
    const assignments = (await MentorAssignment.find({ mentor: mentorId, status: 'ACTIVE' })
      .select('student')
      .lean()) as any[];
    const studentIds = assignments.map((a) => a.student).filter(Boolean);

    const { rules } = await loadEffectiveSeverityRules();

    if (studentIds.length === 0) {
      // A mentor with no mentees still gets a well-formed, all-zero dashboard so
      // the UI can render its empty state without special-casing.
      return sendSuccess(
        res,
        buildMentorDashboard({ mentorId, mentorName, departmentName, mentees: [], rules })
      );
    }

    const [studentsRaw, marksRaw, recordsRaw, followUpRows, counsellingRaw] = await Promise.all([
      Student.find({ _id: { $in: studentIds } })
        .select(
          '_id registerNumber fullName department batch section year isActive clearedSubjects arrearHistory profileCompleted'
        )
        .populate('department', 'name code')
        .populate('batch', 'name')
        .lean(),
      InternalMark.find({ student: { $in: studentIds } }).lean(),
      AcademicRecord.find({ student: { $in: studentIds } }).lean(),
      EarlyWarningFollowUp.find({ student: { $in: studentIds } }).lean(),
      CounsellingRecord.find({
        $or: [{ student: { $in: studentIds } }, { studentId: { $in: studentIds } }],
      })
        .populate({ path: 'mentor', populate: { path: 'user', select: 'fullName' } })
        .populate({ path: 'mentorId', populate: { path: 'user', select: 'fullName' } })
        .lean(),
    ]);

    const students = studentsRaw as any[];
    const marks = marksRaw as any[];
    const records = recordsRaw as any[];
    const counsellingRows = counsellingRaw as any[];

    // ---- index the loaded rows by student ---------------------------------
    const bucket = <T>(rows: any[]): Map<string, T[]> => {
      const map = new Map<string, T[]>();
      for (const row of rows) {
        const id = toId(row.student) || toId(row.studentId);
        if (!id) continue;
        const list = map.get(id) || [];
        list.push(row);
        map.set(id, list);
      }
      return map;
    };

    const marksByStudent = bucket<any>(marks);
    const recordsByStudent = bucket<any>(records);
    const counsellingByStudent = bucket<any>(counsellingRows);

    const followUpsByStudent = new Map<string, Map<string, FollowUpLookup>>();
    for (const row of followUpRows as any[]) {
      const id = toId(row.student);
      if (!id) continue;
      if (!followUpsByStudent.has(id)) followUpsByStudent.set(id, new Map());
      followUpsByStudent.get(id)!.set(String(row.alertKey), {
        status: row.status,
        statusLabel:
          FOLLOW_UP_STATUS_LABEL[row.status as FollowUpStatus] || FOLLOW_UP_STATUS_LABEL.OPEN,
        note: text(row.note),
        updatedByName: text(row.updatedByName),
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      });
    }

    const mentees: MentorMenteeInput[] = students.map((student) => {
      const id = toId(student._id);
      return {
        student,
        marks: marksByStudent.get(id) || [],
        records: recordsByStudent.get(id) || [],
        followUps: followUpsByStudent.get(id) || new Map(),
        counselling: counsellingByStudent.get(id) || [],
      };
    });

    const dashboard = buildMentorDashboard({
      mentorId,
      mentorName,
      departmentName,
      mentees,
      rules,
    });

    return sendSuccess(res, dashboard);
  } catch (err: any) {
    console.error('getMentorDashboard error:', err);
    return sendError(res, 'Failed to compute the mentor dashboard.', 500);
  }
}
