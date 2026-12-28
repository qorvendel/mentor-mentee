import { Response } from 'express';
import {
  Meeting,
  Student,
  Faculty,
  MentorAssignment,
  SystemSetting,
  Notification,
  SaturdayMeeting,
  Achievement,
  Department,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES, ATTENDANCE_STATUS, MEETING_STATUS, isLeadershipRole } from '../../config/constants.js';
import {
  describeMeetingDate,
  formatMeetingDate,
  parseMeetingDate,
} from '../../utils/meetingDate.util.js';
import {
  checkStudentAccess,
  isActiveMentorOf,
  resolveFacultyIdForUser,
  toIdString,
} from '../../utils/access.util.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';
import { isValidAcademicYear } from '../../utils/academicYear.util.js';
import {
  academicYearFromDate,
  buildRecordScopeFilter,
  parseRecordScopeQuery,
  resolveRecordScope,
  scopeErrorMessage,
  scopeFieldsForWrite,
} from '../../utils/recordScope.util.js';
import { buildEvidenceViews } from '../counselling/evidence.service.js';

/** Latest meeting record for a student (the one notifications are built from). */
async function latestMeetingFor(studentId: any) {
  return Meeting.findOne({ student: studentId })
    .sort({ meetingDate: -1, createdAt: -1 })
    .select('meetingDate meetingTime location meetingStatus')
    .lean();
}

/** Department + session fields for a NEW meeting row. Never back-fills legacy rows. */
async function scopeFieldsForStudentRecord(student: any, date: unknown) {
  const departmentId = toIdString(student?.department) || toIdString(student?.departmentId) || '';
  const department = departmentId
    ? await Department.findById(departmentId).select('code').lean()
    : null;
  const source =
    department || (departmentId ? { _id: departmentId, code: student?.departmentCode } : null);
  const academicYear = isValidAcademicYear(student?.academicYear)
    ? student.academicYear
    : academicYearFromDate(date);
  return scopeFieldsForWrite(source, academicYear);
}

/**
 * Institutional Saturday configuration.
 * `nextMeetingDate` comes from the ACTUAL latest meeting record in MongoDB —
 * it is never computed from the system clock.
 */
export async function getSaturdaySchedule(req: AuthRequest, res: Response) {
  try {
    const settings = await SystemSetting.find({ key: { $regex: '^saturday_meeting_' } });
    const config: Record<string, string> = {};
    for (const s of settings) config[s.key] = s.value;

    // Find the most relevant meeting for this user.
    let meeting: any = null;
    if (req.user?.role === ROLES.STUDENT) {
      const sid = req.user.studentId;
      if (sid) {
        const student = isValidId(sid)
          ? await Student.findById(sid).select('_id')
          : await Student.findOne({ registerNumber: String(sid).toUpperCase() }).select('_id');
        if (student) meeting = await latestMeetingFor(student._id);
      }
    } else if (req.user?.role === ROLES.FACULTY && req.user.facultyId) {
      const faculty = isValidId(req.user.facultyId)
        ? await Faculty.findById(req.user.facultyId).select('_id')
        : await Faculty.findOne({ employeeId: req.user.facultyId }).select('_id');
      if (faculty) {
        meeting = await Meeting.findOne({ mentor: faculty._id })
          .sort({ meetingDate: -1, createdAt: -1 })
          .select('meetingDate meetingTime location meetingStatus')
          .lean();
      }
    }

    const label = meeting ? describeMeetingDate(meeting.meetingDate) : null;

    // `meetingDate` is a date-only field in the Meeting model, so it is always
    // returned as YYYY-MM-DD. Returning a raw Date here leaked a misleading
    // time component into every consumer of this endpoint.
    const storedDate = meeting?.meetingDate
      ? (() => {
          const d = new Date(meeting.meetingDate);
          if (Number.isNaN(d.getTime())) return null;
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        })()
      : null;

    return sendSuccess(res, {
      // When a meeting record exists the day label comes from the stored date,
      // not from the configured default. With no record the institutional
      // setting is all that is known, so it is used as an explicit fallback.
      day: meeting
        ? (label?.formatted ? new Date(meeting.meetingDate).toLocaleDateString('en-US', { weekday: 'long' }) : config['saturday_meeting_day'] || 'Saturday')
        : config['saturday_meeting_day'] || 'Saturday',
      time: meeting?.meetingTime || config['saturday_meeting_time'] || '10:30 AM',
      location: meeting?.location || config['saturday_meeting_location'] || 'Faculty Cabin / Mentoring Room',
      // Actual stored meeting date, formatted. Empty when none exists.
      nextSaturdayDate: meeting ? formatMeetingDate(meeting.meetingDate) : '',
      meetingDate: storedDate,
      meetingPhase: label?.phase || 'PAST',
      meetingTitle: label?.title || 'No upcoming meetings',
      meetingDescription: label?.description || 'No meeting has been recorded yet.',
      isUpcoming: label?.isUpcoming || false,
      hasMeetingRecord: Boolean(meeting),
    });
  } catch (err: any) {
    console.error('getSaturdaySchedule error:', err);
    return sendError(res, 'Failed to fetch Saturday schedule settings.', 500);
  }
}

// List Meetings with role-based scoping
export async function getMeetings(req: AuthRequest, res: Response) {
  try {
    const { studentId, mentorId, date, status } = req.query as Record<string, string>;
    const requested = parseRecordScopeQuery(req.query as Record<string, any>);
    const hasScopeFilter = Object.keys(requested).length > 0;
    const scope = hasScopeFilter ? await resolveRecordScope(req.user, requested) : {};

    const filter: any = {};

    if (req.user?.role === ROLES.STUDENT && req.user.studentId) {
      if (isValidId(req.user.studentId)) {
        filter.student = req.user.studentId;
      } else {
        const s = await Student.findOne({ registerNumber: req.user.studentId });
        if (s) filter.student = s._id;
        else return sendSuccess(res, []);
      }
    } else if (req.user?.role === ROLES.FACULTY && req.user.facultyId) {
      const faculty = isValidId(req.user.facultyId)
        ? await Faculty.findById(req.user.facultyId).select('_id')
        : await Faculty.findOne({ employeeId: req.user.facultyId }).select('_id');
      if (faculty) filter.mentor = faculty._id;
      else return sendSuccess(res, []);
    } else if (req.user?.role === ROLES.HOD && req.user.departmentId) {
      const students = await Student.find({ department: toLocalId(req.user.departmentId) })
        .select('_id')
        .lean();
      filter.student = { $in: students.map((s: any) => s._id) };
    } else if (!isLeadershipRole(req.user?.role)) {
      return sendError(res, 'You are not authorized to view meeting records.', 403);
    }

    // A faculty member may only see meetings for currently-assigned mentees.
    if (req.user?.role === ROLES.FACULTY) {
      const faculty = await Faculty.findOne(
        isValidId(req.user.facultyId || '')
          ? { _id: req.user.facultyId }
          : { employeeId: req.user.facultyId }
      ).select('_id');
      if (faculty) {
        const asgs = await MentorAssignment.find({ mentor: faculty._id, status: 'ACTIVE' })
          .select('student')
          .lean();
        filter.student = { $in: asgs.map((a: any) => a.student) };
      }
    }

    if (studentId) {
      const s = isValidId(studentId)
        ? await Student.findById(studentId)
        : await Student.findOne({ registerNumber: String(studentId).toUpperCase() });
      if (!s) return sendSuccess(res, []);
      // Explicit filter must still respect scope.
      const access = await checkStudentAccess(req.user, s);
      if (!access.allowed) return sendError(res, access.message, access.status);
      filter.student = s._id;
    }

    if (mentorId) {
      const f = isValidId(mentorId)
        ? await Faculty.findById(mentorId)
        : await Faculty.findOne({ employeeId: mentorId });
      if (f) filter.mentor = f._id;
    }

    if (date) filter.meetingDate = date;
    if (status) filter.meetingStatus = status;

    const effectiveFilter = hasScopeFilter ? buildRecordScopeFilter(scope, filter) : filter;

    const meetingDocs = await Meeting.find(effectiveFilter)
      .populate({ path: 'student', populate: { path: 'department' } })
      .populate({ path: 'mentor', populate: { path: 'user' } })
      .sort({ meetingDate: -1, createdAt: -1 });

    const meetings = meetingDocs.map((m: any) => {
      const stu = m.student || {};
      const dept = stu.department || {};
      const mentor = m.mentor || {};
      const mentorUser = mentor.user || {};
      const label = describeMeetingDate(m.meetingDate);

      return {
        id: m._id.toString(),
        _id: m._id.toString(),
        student_id: stu._id ? stu._id.toString() : '',
        mentor_id: mentor._id ? mentor._id.toString() : '',
        meeting_date: m.meetingDate,
        meeting_date_formatted: formatMeetingDate(m.meetingDate),
        meeting_phase: label.phase,
        meeting_title: label.title,
        meeting_time: m.meetingTime,
        location: m.location,
        attendance_status: m.attendanceStatus,
        meeting_status: m.meetingStatus,
        challenges_discussed: m.challengesDiscussed || '',
        student_feedback: m.studentFeedback || '',
        counselling_provided: m.counsellingProvided || '',
        corrective_action: m.correctiveAction || '',
        follow_up_required: m.followUpRequired ? 1 : 0,
        follow_up_date: m.followUpDate || null,
        mentor_remarks: m.mentorRemarks || '',
        register_number: stu.registerNumber || '',
        student_name: stu.fullName || '',
        department_id: dept._id ? dept._id.toString() : '',
        department_name: dept.name || '',
        department_code: dept.code || '',
        mentor_name: mentorUser.fullName || '',
        mentor_cabin: mentor.cabinLocation || '',
        ...(m.departmentId ? { departmentId: String(m.departmentId) } : {}),
        ...(m.departmentCode ? { departmentCode: m.departmentCode } : {}),
        ...(m.academicYear ? { academicYear: m.academicYear, academic_year: m.academicYear } : {}),
        photo_upload_time: (() => {
          if (Array.isArray(m.evidence) && m.evidence.length > 0 && m.evidence[0]?.addedAt) {
            const d = new Date(m.evidence[0].addedAt);
            if (!isNaN(d.getTime())) return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
          }
          if (m.createdAt) {
            const d = new Date(m.createdAt);
            if (!isNaN(d.getTime())) return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
          }
          return m.meetingTime || '10:30 AM';
        })(),
        photo_upload_date: (() => {
          if (Array.isArray(m.evidence) && m.evidence.length > 0 && m.evidence[0]?.addedAt) {
            const d = new Date(m.evidence[0].addedAt);
            if (!isNaN(d.getTime())) {
              return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
            }
          }
          return formatMeetingDate(m.meetingDate);
        })(),
        created_at: m.createdAt,
      };
    });

    return sendSuccess(res, meetings);
  } catch (err: any) {
    const scopeError = scopeErrorMessage(err);
    if (scopeError) return sendError(res, scopeError.message, scopeError.statusCode);
    console.error('getMeetings error:', err);
    return sendError(res, 'Failed to fetch meetings ledger.', 500);
  }
}

// Log a New Saturday Meeting Record
export async function createMeetingRecord(req: AuthRequest, res: Response) {
  const {
    studentId,
    meetingDate,
    meetingTime,
    location,
    attendanceStatus = ATTENDANCE_STATUS.PRESENT,
    meetingStatus = MEETING_STATUS.COMPLETED,
    challengesDiscussed,
    studentFeedback,
    counsellingProvided,
    correctiveAction,
    followUpRequired,
    followUpDate,
    mentorRemarks,
  } = req.body;

  if (!studentId || !meetingDate) {
    return sendError(res, 'Student ID and Saturday meeting date are required.', 400);
  }

  if (!Object.values(ATTENDANCE_STATUS).includes(attendanceStatus)) {
    return sendError(
      res,
      `Attendance must be one of: ${Object.values(ATTENDANCE_STATUS).join(', ')}.`,
      400
    );
  }

  if (!Object.values(MEETING_STATUS).includes(meetingStatus)) {
    return sendError(res, `Meeting status must be one of: ${Object.values(MEETING_STATUS).join(', ')}.`, 400);
  }

  // The meeting date must be a real, parseable calendar date.
  const parsedDate = parseMeetingDate(meetingDate);
  if (!parsedDate) {
    return sendError(res, 'A valid meeting date (YYYY-MM-DD or DD-MM-YYYY) is required.', 400);
  }
  const normalizedDate = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`;

  try {
    const student = isValidId(studentId)
      ? await Student.findById(studentId)
      : await Student.findOne({ registerNumber: String(studentId).toUpperCase() });
    if (!student) {
      return sendError(res, 'Student record not found.', 404);
    }

    // A faculty member may ONLY log meetings for students they are actually
    // assigned to mentor. The active mentor is never silently auto-substituted.
    let mentorDoc: any = null;
    if (req.user?.role === ROLES.FACULTY) {
      const isAssigned = await isActiveMentorOf(req.user, student._id.toString());
      if (!isAssigned) {
        return sendError(
          res,
          'Access denied: you are not the active assigned mentor for this student, so you cannot log a meeting for them.',
          403
        );
      }
      const facId = await resolveFacultyIdForUser(req.user);
      const faculty = facId
        ? await Faculty.findById(facId)
        : await Faculty.findOne({ employeeId: req.user.facultyId });
      if (!faculty) {
        return sendError(res, 'Faculty record not found for your account.', 404);
      }
      mentorDoc = faculty;
    } else {
      // HOD / Admin: department or institutional scope.
      const access = await checkStudentAccess(req.user, student);
      if (!access.allowed) {
        return sendError(res, access.message, access.status);
      }
      const activeAsg = await MentorAssignment.findOne({ student: student._id, status: 'ACTIVE' });
      if (!activeAsg) {
        return sendError(res, 'Student has no active mentor assigned to conduct this meeting.', 400);
      }
      mentorDoc = await Faculty.findById(activeAsg.mentor);
    }

    if (!mentorDoc) {
      return sendError(res, 'Active mentor not found for this student.', 400);
    }

    const settings = await SystemSetting.find({
      key: { $in: ['saturday_meeting_time', 'saturday_meeting_location'] },
    });
    const settingsMap = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    const finalTime = (meetingTime || '').trim() || settingsMap['saturday_meeting_time'] || '10:30 AM';
    const finalLocation = (location || '').trim() || settingsMap['saturday_meeting_location'] || 'Faculty Cabin';

    // The mentor Saturday-meeting form collects "Challenges & Topics Discussed"
    // and "Mentor Remarks & Action Agreed Upon" - it has no separate
    // "Corrective Action" input, so the agreed action IS the mentor remarks.
    // Nothing is invented here: the stored value is always text the mentor
    // actually submitted.
    const finalChallenges = (challengesDiscussed || '').trim();
    const finalRemarks = (mentorRemarks || '').trim();
    const finalCorrective = (correctiveAction || '').trim() || finalRemarks;

    // A meeting record with no narrative at all carries no institutional value,
    // so it is rejected with a message the mentor can act on instead of being
    // persisted as an empty row.
    if (!finalChallenges && !finalRemarks) {
      return sendError(
        res,
        'Please record what was discussed in the meeting. Enter the challenges and topics discussed, or your mentor remarks.',
        400
      );
    }

    const scopeFields = await scopeFieldsForStudentRecord(student, normalizedDate);

    const meeting = await Meeting.create({
      student: student._id,
      mentor: mentorDoc._id,
      ...scopeFields,
      meetingDate: normalizedDate,
      meetingTime: finalTime,
      location: finalLocation,
      attendanceStatus,
      meetingStatus,
      challengesDiscussed: finalChallenges,
      studentFeedback: (studentFeedback || '').trim(),
      counsellingProvided: (counsellingProvided || '').trim(),
      correctiveAction: finalCorrective,
      followUpRequired: Boolean(followUpRequired),
      followUpDate: followUpDate || null,
      mentorRemarks: finalRemarks,
    });

    // Notify using the label derived from the stored date.
    // The meeting is already persisted at this point, so a notification problem
    // must never be reported to the mentor as a failed meeting save. It is
    // logged and reported honestly in the response instead.
    let notificationSent = false;
    const label = describeMeetingDate(normalizedDate);
    try {
      if (student.user) {
        await Notification.create({
          user: student.user,
          title: 'Meeting Record Updated',
          message: `${label.title}: your mentor has updated the record for the meeting on ${formatMeetingDate(normalizedDate)}.`,
          type: 'MEETING_PENDING',
          relatedEntity: 'MEETING',
          relatedEntityId: meeting._id.toString(),
        });
        notificationSent = true;
      }
    } catch (notifyErr: any) {
      console.error(
        'createMeetingRecord: meeting saved but the student notification could not be created:',
        notifyErr?.message
      );
    }

    await logAudit({
      userId: req.user!.id,
      action: 'CREATE_MEETING_RECORD',
      entity: 'MEETING',
      entityId: meeting._id.toString(),
      details: {
        studentId: student._id.toString(),
        registerNumber: student.registerNumber,
        meetingDate: normalizedDate,
        submittedDateFormat: meetingDate,
        attendanceStatus,
        meetingStatus,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        meetingId: meeting._id.toString(),
        studentId: student._id.toString(),
        ...scopeFields,
        meetingDate: normalizedDate,
        meeting_title: label.title,
        notificationSent,
      },
      'Meeting record saved successfully.',
      201
    );
  } catch (err: any) {
    console.error('createMeetingRecord error:', err);
    // A schema violation is the caller's input problem, not a server fault.
    // Reporting it as 500 is what produced the unhelpful "Something went wrong
    // on our side" message on the mentor's screen.
    if (err?.name === 'ValidationError') {
      const details = Object.values(err.errors || {})
        .map((e: any) => e?.message)
        .filter(Boolean)
        .join(' ');
      return sendError(res, details || 'The meeting record could not be validated.', 400);
    }
    if (err?.code === 11000) {
      return sendError(res, 'A duplicate meeting record already exists for this student and date.', 409);
    }
    return sendError(res, 'Failed to save meeting record.', 500);
  }
}

// ---------------------------------------------------------------------------
// Saturday Common Meeting Records (Requirement 1 & 2)
// ---------------------------------------------------------------------------

/**
 * Log a common Saturday meeting for all assigned mentees.
 * Saves a single SaturdayMeeting record with common meeting details,
 * mutual exclusive PRESENT / ABSENT attendance per student,
 * idempotent +2 achievement points for PRESENT students,
 * and updates each student's individual role log.
 */
export async function createSaturdayCommonMeeting(req: AuthRequest, res: Response) {
  try {
    const facultyId = await resolveFacultyIdForUser(req.user);
    if (!facultyId && !isLeadershipRole(req.user?.role)) {
      return sendError(res, 'Only faculty mentors and administrators can log Saturday common meetings.', 403);
    }

    const {
      meetingDate,
      meetingTime = '10:30 AM',
      location = 'Faculty Cabin',
      challengesDiscussed = '',
      correctiveAction = '',
      mentorRemarks = '',
      attendanceList = [],
      evidenceIds = [],
      evidenceGroupId,
    } = req.body;

    if (!meetingDate) {
      return sendError(res, 'Meeting date is required (YYYY-MM-DD).', 400);
    }

    const parsedDate = parseMeetingDate(meetingDate);
    if (!parsedDate) {
      return sendError(res, 'A valid Saturday meeting date (YYYY-MM-DD or DD-MM-YYYY) is required.', 400);
    }
    const normalizedDate = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`;

    if (!Array.isArray(attendanceList) || attendanceList.length === 0) {
      return sendError(res, 'Attendance list with student records is required.', 400);
    }

    // Validate that every item has studentId and attendanceStatus is PRESENT or ABSENT
    for (const item of attendanceList) {
      if (!item.studentId && !item.student) {
        return sendError(res, 'Each attendance item must have a studentId.', 400);
      }
      const st = String(item.attendanceStatus || '').toUpperCase();
      if (st !== 'PRESENT' && st !== 'ABSENT') {
        return sendError(res, 'Attendance status must be mutually exclusive: PRESENT or ABSENT.', 400);
      }
    }

    // Determine mentor doc
    let mentorDoc: any = null;
    if (facultyId) {
      mentorDoc = await Faculty.findById(facultyId);
    } else if (req.body.mentorId) {
      mentorDoc = await Faculty.findById(req.body.mentorId);
    }
    if (!mentorDoc) {
      return sendError(res, 'Faculty mentor not found.', 404);
    }

    // Resolve students
    const studentIds = attendanceList.map((a: any) => a.studentId || a.student);
    const students = await Student.find({
      _id: { $in: studentIds.map((id: string) => toLocalId(id)) },
    }).lean();

    const studentMap = new Map((students as any[]).map((s: any) => [s._id.toString(), s]));

    // Authorise every resolved student BEFORE creating/updating any meeting or
    // achievement. One out-of-scope student rejects the whole submission, so a
    // caller cannot smuggle a foreign student into a common session and award
    // (or remove) their verified attendance points.
    for (const student of students as any[]) {
      const access = await checkStudentAccess(req.user, student);
      if (!access.allowed) {
        return sendError(res, access.message, access.status);
      }
    }

    const formattedAttendanceList: any[] = [];
    const presentStudentIds: LocalId[] = [];
    const absentStudentIds: LocalId[] = [];

    for (const item of attendanceList) {
      const sId = String(item.studentId || item.student);
      const student = studentMap.get(sId);
      if (!student) continue;

      const st = String(item.attendanceStatus).toUpperCase() as 'PRESENT' | 'ABSENT';
      formattedAttendanceList.push({
        student: student._id,
        registerNumber: student.registerNumber,
        studentName: student.fullName,
        attendanceStatus: st,
      });

      if (st === 'PRESENT') {
        presentStudentIds.push(student._id);
      } else {
        absentStudentIds.push(student._id);
      }
    }

    // Format evidence refs if any
    const evidenceRefs: any[] = Array.isArray(evidenceIds)
      ? evidenceIds.map((id: string) => ({
          evidenceId: String(id),
          addedAt: new Date().toISOString(),
          addedBy: String(req.user?.id || ''),
        }))
      : [];

    // Create or update SaturdayMeeting record (idempotent per mentor+date).
    let saturdayMeeting: any = await SaturdayMeeting.findOne({
      mentor: mentorDoc._id,
      meetingDate: normalizedDate,
    });
    const meetingPayload = {
      mentor: mentorDoc._id,
      meetingDate: normalizedDate,
      meetingTime,
      location,
      challengesDiscussed,
      correctiveAction,
      mentorRemarks,
      attendanceList: formattedAttendanceList,
      presentStudentIds,
      absentStudentIds,
      totalStudents: formattedAttendanceList.length,
      presentCount: presentStudentIds.length,
      absentCount: absentStudentIds.length,
      pointsAwardedPerPresentStudent: 2,
      totalPointsAwarded: presentStudentIds.length * 2,
      evidence: evidenceRefs,
      evidenceGroupId: evidenceGroupId || undefined,
    };
    if (saturdayMeeting) {
      Object.assign(saturdayMeeting, meetingPayload);
      await saturdayMeeting.save();
    } else {
      saturdayMeeting = await SaturdayMeeting.create(meetingPayload);
    }

    // Process students:
    // For PRESENT students:
    // 1. Create/update Meeting record with COMPLETED, PRESENT
    // 2. Award +2 points via Achievement (idempotently)
    // For ABSENT students:
    // 1. Create/update Meeting record with COMPLETED, ABSENT (so it's recorded, but not attended)
    // 2. 0 points
    for (const item of formattedAttendanceList) {
      const student = studentMap.get(item.student.toString());
      if (!student) continue;
      const scopeFields = await scopeFieldsForStudentRecord(student, normalizedDate);

      const isPresent = item.attendanceStatus === 'PRESENT';

      let meeting = await Meeting.findOne({
        student: student._id,
        meetingDate: normalizedDate,
      });

      if (meeting) {
        meeting.attendanceStatus = isPresent ? 'PRESENT' : 'ABSENT';
        meeting.meetingStatus = 'COMPLETED';
        meeting.challengesDiscussed = challengesDiscussed;
        meeting.correctiveAction = correctiveAction;
        meeting.mentorRemarks = mentorRemarks;
        meeting.meetingTime = meetingTime;
        meeting.location = location;
        if (evidenceRefs.length > 0) {
          meeting.evidence = evidenceRefs;
          if (evidenceGroupId) meeting.evidenceGroupId = evidenceGroupId;
        }
        await meeting.save();
      } else {
        meeting = await Meeting.create({
          student: student._id,
          mentor: mentorDoc._id,
          ...scopeFields,
          meetingDate: normalizedDate,
          meetingTime,
          location,
          attendanceStatus: isPresent ? 'PRESENT' : 'ABSENT',
          meetingStatus: 'COMPLETED',
          challengesDiscussed,
          correctiveAction,
          mentorRemarks,
          evidence: evidenceRefs,
          evidenceGroupId: evidenceGroupId || undefined,
        });
      }

      // Achievement points logic (unchanged business rule: one award per
      // meeting record, never stacked by re-submitting the same meeting).
      if (isPresent) {
        const existingAch = await Achievement.findOne({
          student: student._id,
          meetingId: saturdayMeeting._id,
        });

        if (!existingAch) {
          await Achievement.create({
            student: student._id,
            department: student.department,
            registerNumber: student.registerNumber,
            title: `Saturday Mentoring Meeting Attendance - ${normalizedDate}`,
            category: 'Saturday Meeting Attendance',
            description: `Attended Saturday mentor-mentee interaction on ${normalizedDate}`,
            eventDate: normalizedDate,
            verified: true,
            verifiedAt: new Date(),
            verificationStatus: 'Approved',
            points: 2,
            pointsAwarded: 2,
            meetingId: saturdayMeeting._id,
            createdBy: req.user?.id ? toLocalId(req.user.id) : undefined,
          });
        }
      } else {
        // If absent, ensure no points awarded for this meeting
        await Achievement.deleteMany({
          student: student._id,
          meetingId: saturdayMeeting._id,
        });
      }
    }

    await logAudit({
      userId: req.user!.id,
      action: 'LOG_SATURDAY_COMMON_MEETING',
      entity: 'SATURDAY_MEETING',
      entityId: saturdayMeeting._id.toString(),
      details: {
        meetingDate: normalizedDate,
        totalStudents: formattedAttendanceList.length,
        presentCount: presentStudentIds.length,
        absentCount: absentStudentIds.length,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        meetingId: saturdayMeeting._id.toString(),
        meetingDate: normalizedDate,
        totalStudents: formattedAttendanceList.length,
        presentCount: presentStudentIds.length,
        absentCount: absentStudentIds.length,
        totalPointsAwarded: presentStudentIds.length * 2,
      },
      `Saturday meeting logged successfully. ${presentStudentIds.length} marked present (+2 points each), ${absentStudentIds.length} marked absent.`,
      201
    );
  } catch (err: any) {
    console.error('createSaturdayCommonMeeting error:', err);
    return sendError(res, 'Failed to save Saturday common meeting.', 500);
  }
}

/**
 * List Saturday meeting history for a mentor with attendance and evidence.
 */
export async function getSaturdayHistory(req: AuthRequest, res: Response) {
  try {
    const filter: Record<string, any> = {};

    if (req.user?.role === ROLES.FACULTY) {
      const facultyId = await resolveFacultyIdForUser(req.user);
      if (facultyId) {
        filter.mentor = facultyId;
      } else {
        return sendSuccess(res, []);
      }
    } else if (req.query.mentorId) {
      const requestedMentorId = String(req.query.mentorId);
      if (req.user?.role === ROLES.HOD) {
        if (!req.user.departmentId || !isValidId(req.user.departmentId)) {
          return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
        }
        // A HOD may only read Saturday history for mentors in their own
        // department. Faculty callers above always stay token-scoped and ignore
        // this parameter; Admin/Principal remain broad.
        const targetFaculty = isValidId(requestedMentorId)
          ? await Faculty.findById(requestedMentorId)
          : await Faculty.findOne({ employeeId: requestedMentorId });
        if (!targetFaculty) {
          return sendError(res, 'Mentor not found.', 404);
        }
        if (
          !toIdString(targetFaculty.department) ||
          toIdString(targetFaculty.department) !== req.user.departmentId
        ) {
          return sendError(res, 'Access denied: this mentor belongs to another department.', 403);
        }
        filter.mentor = targetFaculty._id;
      } else {
        filter.mentor = toLocalId(requestedMentorId);
      }
    } else if (req.user?.role === ROLES.HOD) {
      if (!req.user.departmentId || !isValidId(req.user.departmentId)) {
        return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
      }
      const deptFaculty = await Faculty.find({ department: toLocalId(req.user.departmentId) }).select('_id').lean();
      const deptFacultyIds = (deptFaculty as any[]).map((f) => f._id).filter(Boolean);
      if (deptFacultyIds.length === 0) {
        return sendSuccess(res, []);
      }
      filter.mentor = { $in: deptFacultyIds };
    }

    const meetings = await SaturdayMeeting.find(filter)
      .populate({ path: 'mentor', populate: { path: 'user', select: 'fullName email' } })
      .sort({ meetingDate: -1, createdAt: -1 });

    const formatted = await Promise.all(
      meetings.map(async (m: any) => {
        const mentorUser = (m.mentor as any)?.user || {};
        let evidenceViews: any[] = [];
        if (Array.isArray(m.evidence) && m.evidence.length > 0) {
          const evIds = m.evidence.map((e: any) => e.evidenceId).filter(Boolean);
          if (evIds.length > 0) {
            evidenceViews = await buildEvidenceViews(evIds);
          }
        }

        // Upload time from evidence or createdAt
        let photoUploadTime = '';
        let photoUploadDate = '';
        if (evidenceViews.length > 0 && evidenceViews[0]?.serverUploadedAt) {
          const d = new Date(evidenceViews[0].serverUploadedAt);
          if (!isNaN(d.getTime())) {
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const yr = d.getFullYear();
            photoUploadDate = `${day}-${month}-${yr}`;
            photoUploadTime = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
          }
        }
        if (!photoUploadTime && m.createdAt) {
          const d = new Date(m.createdAt);
          if (!isNaN(d.getTime())) {
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const yr = d.getFullYear();
            photoUploadDate = `${day}-${month}-${yr}`;
            photoUploadTime = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
          }
        }

        return {
          id: m._id.toString(),
          _id: m._id.toString(),
          mentor_id: m.mentor?._id?.toString() || '',
          mentor_name: mentorUser.fullName || '',
          meeting_date: m.meetingDate,
          meeting_date_formatted: formatMeetingDate(m.meetingDate),
          meeting_time: m.meetingTime,
          location: m.location,
          challenges_discussed: m.challengesDiscussed || '',
          corrective_action: m.correctiveAction || '',
          mentor_remarks: m.mentorRemarks || '',
          attendance_list: (m.attendanceList || []).map((a: any) => ({
            student_id: a.student ? a.student.toString() : '',
            register_number: a.registerNumber,
            student_name: a.studentName,
            attendance_status: a.attendanceStatus,
          })),
          present_student_ids: (m.presentStudentIds || []).map((id: any) => id.toString()),
          absent_student_ids: (m.absentStudentIds || []).map((id: any) => id.toString()),
          total_students: m.totalStudents || (m.attendanceList || []).length,
          present_count: m.presentCount ?? (m.presentStudentIds || []).length,
          absent_count: m.absentCount ?? (m.absentStudentIds || []).length,
          points_awarded_per_present_student: m.pointsAwardedPerPresentStudent || 2,
          total_points_awarded: m.totalPointsAwarded ?? (m.presentCount || 0) * 2,
          evidence: evidenceViews,
          photo_upload_time: photoUploadTime,
          photo_upload_date: photoUploadDate,
          created_at: m.createdAt,
        };
      })
    );

    return sendSuccess(res, formatted);
  } catch (err: any) {
    console.error('getSaturdayHistory error:', err);
    return sendError(res, 'Failed to fetch Saturday meeting history.', 500);
  }
}

/**
 * List assigned mentees who need Saturday mentoring (pending list).
 * A mentee is pending if they have never attended a Saturday meeting,
 * or their latest recorded Saturday meeting attendance was ABSENT.
 */
export async function getSaturdayPendingList(req: AuthRequest, res: Response) {
  try {
    const facultyId = await resolveFacultyIdForUser(req.user);
    if (!facultyId && !isLeadershipRole(req.user?.role)) {
      return sendError(res, 'Only faculty mentors can view their Saturday pending list.', 403);
    }

    let targetFacultyId = facultyId;
    if (isLeadershipRole(req.user?.role) && req.query.mentorId) {
      targetFacultyId = toLocalId(String(req.query.mentorId));
    }

    if (!targetFacultyId) {
      return sendSuccess(res, { pendingStudents: [], count: 0 });
    }

    // Find all ACTIVE assignments for this faculty mentor
    const assignments = await MentorAssignment.find({
      mentor: targetFacultyId,
      status: 'ACTIVE',
    }).populate({ path: 'student', populate: { path: 'department' } });

    const studentDocs = assignments.map((a: any) => a.student).filter(Boolean);

    // For each student, check their latest Saturday meeting attendance
    const pendingStudents: any[] = [];

    for (const stu of studentDocs) {
      const latestMeet = await Meeting.findOne({
        student: stu._id,
      })
        .sort({ meetingDate: -1, createdAt: -1 })
        .lean();

      // If no meeting recorded yet, or latest attendance was ABSENT, they are pending!
      const isAttended = latestMeet && latestMeet.attendanceStatus === 'PRESENT' && latestMeet.meetingStatus === 'COMPLETED';

      if (!isAttended) {
        pendingStudents.push({
          student_id: stu._id.toString(),
          register_number: stu.registerNumber,
          student_name: stu.fullName,
          department_name: stu.department?.name || '',
          year: stu.year || 1,
          section: stu.section || '',
          last_attendance_status: latestMeet?.attendanceStatus || 'NOT_LOGGED',
          last_meeting_date: latestMeet?.meetingDate || null,
          pending_reason: !latestMeet ? 'Never attended Saturday meeting' : 'Marked absent in latest Saturday meeting',
        });
      }
    }

    return sendSuccess(res, {
      pendingStudents,
      count: pendingStudents.length,
      totalAssigned: studentDocs.length,
    });
  } catch (err: any) {
    console.error('getSaturdayPendingList error:', err);
    return sendError(res, 'Failed to fetch Saturday pending list.', 500);
  }
}
