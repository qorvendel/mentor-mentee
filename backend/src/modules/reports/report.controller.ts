import { Response } from 'express';
import {
  Department,
  Student,
  Faculty,
  MentorAssignment,
  Meeting,
  CounsellingRecord,
  AcademicRecord,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { ROLES } from '../../config/constants.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';
import { sendUniversalExport, type UniversalExportTable } from '../../utils/universal-export.util.js';
import { neutralizeCsvFormula } from '../../utils/csv-safety.util.js';

/** Legacy CSV branch cells: quote RFC-4180 and neutralise spreadsheet formulas. */
function legacyCsvText(value: unknown): string {
  return `"${neutralizeCsvFormula(String(value ?? '')).replace(/"/g, '""')}"`;
}

export async function getDepartmentReport(req: AuthRequest, res: Response) {
  try {
    const filter: any = {};
    let hodDeptStudentIds: any[] | null = null;
    if (req.user?.role === ROLES.HOD) {
      if (!req.user.departmentId || !isValidId(req.user.departmentId)) {
        return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
      }
      filter._id = req.user.departmentId;
      hodDeptStudentIds = await Student.find({ department: req.user.departmentId }).distinct('_id');
    }

    const depts = await Department.find(filter).sort({ code: 1 });

    const departments = await Promise.all(
      depts.map(async (d) => {
        const totalStudents = await Student.countDocuments({ department: d._id, isActive: true });
        const totalFaculty = await Faculty.countDocuments({ department: d._id, isActive: true });

        // Assigned students (distinct student IDs with active assignments in this department)
        const activeAssignedStudents = await MentorAssignment.distinct('student', {
          department: d._id,
          status: 'ACTIVE',
        });

        // Find students in this department to count their meetings and counselling
        const deptStudentIds = await Student.find({ department: d._id }).distinct('_id');

        const completedMeetings = await Meeting.countDocuments({
          student: { $in: deptStudentIds },
          meetingStatus: 'COMPLETED',
        });

        const totalCounsellingSessions = await CounsellingRecord.countDocuments({
          student: { $in: deptStudentIds },
        });

        return {
          id: d._id.toString(),
          _id: d._id.toString(),
          code: d.code,
          name: d.name,
          total_students: totalStudents,
          total_faculty: totalFaculty,
          assigned_students: activeAssignedStudents.length,
          completed_meetings: completedMeetings,
          total_counselling_sessions: totalCounsellingSessions,
        };
      })
    );

    // Counselling category breakdown (scoped for HOD callers)
    const categoryPipeline: any[] = [];
    if (hodDeptStudentIds !== null) {
      categoryPipeline.push({ $match: { student: { $in: hodDeptStudentIds } } });
    }
    categoryPipeline.push(
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
        },
      },
      {
        $project: {
          category: '$_id',
          count: 1,
          _id: 0,
        },
      }
    );
    const categoryStatsRaw = await CounsellingRecord.aggregate(categoryPipeline);

    return sendSuccess(res, {
      departments,
      counsellingByCategory: categoryStatsRaw,
    });
  } catch (err: any) {
    console.error('getDepartmentReport error:', err);
    return sendError(res, 'Failed to generate institutional report.', 500);
  }
}

export async function exportStudents(req: AuthRequest, res: Response) {
  try {
    const format = String(req.query.format || (req.path.endsWith('/csv') ? 'csv' : 'xlsx')).trim().toLowerCase();
    if (!['xlsx', 'csv', 'pdf'].includes(format)) return sendError(res, 'format must be one of: xlsx, csv, pdf.', 400);
    const filter: any = { isActive: true };

    if (req.user?.role === ROLES.HOD) {
      if (!req.user.departmentId || !isValidId(req.user.departmentId)) {
        return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
      }
      filter.department = req.user.departmentId;
    } else if (req.user?.role === ROLES.FACULTY) {
      const activeAssignments = await MentorAssignment.find({
        mentor: req.user.facultyId || req.user.id,
        status: 'ACTIVE',
      }).lean();
      const studentIds = (activeAssignments as any[]).map((a) => a.student);
      filter._id = { $in: studentIds };
    } else if (req.query.departmentId && isValidId(String(req.query.departmentId))) {
      filter.department = req.query.departmentId;
    }

    const students = await Student.find(filter)
      .populate('department')
      .populate('batch')
      .sort({ registerNumber: 1 });

    // Preload every per-student lookup in a handful of bulk queries instead of
    // 3-4 queries per student (which, for 150+ students, was the slowest
    // endpoint in the app). The data produced is identical: the first ACTIVE
    // assignment per student, that student's academic records, and the count of
    // COMPLETED Saturday meetings.
    const studentIds = (students as any[]).map((s: any) => String(s._id));

    const [assignments, academicRecords, meetings] = await Promise.all([
      studentIds.length
        ? MentorAssignment.find({ student: { $in: studentIds }, status: 'ACTIVE' })
            .populate({ path: 'mentor', populate: { path: 'user' } })
            .lean()
        : Promise.resolve([] as any[]),
      studentIds.length
        ? AcademicRecord.find({ student: { $in: studentIds } }).lean()
        : Promise.resolve([] as any[]),
      studentIds.length
        ? Meeting.find({ student: { $in: studentIds }, meetingStatus: 'COMPLETED' })
            .select('student')
            .lean()
        : Promise.resolve([] as any[]),
    ]);

    const mentorNameByStudent = new Map<string, string>();
    for (const asg of assignments as any[]) {
      const key = String(asg.student);
      if (mentorNameByStudent.has(key)) continue; // first ACTIVE assignment wins
      const mentorUser = (asg.mentor as any)?.user;
      mentorNameByStudent.set(key, mentorUser?.fullName || 'Unassigned');
    }

    const recordsByStudent = new Map<string, any[]>();
    for (const r of academicRecords as any[]) {
      const key = String(r.student);
      if (!recordsByStudent.has(key)) recordsByStudent.set(key, []);
      recordsByStudent.get(key)!.push(r);
    }

    const meetingCountByStudent = new Map<string, number>();
    for (const m of meetings as any[]) {
      const key = String(m.student);
      meetingCountByStudent.set(key, (meetingCountByStudent.get(key) ?? 0) + 1);
    }

    const rows = (students as any[]).map((s: any) => {
      const dept = s.department || {};
      const batch = s.batch || {};
      const key = String(s._id);

      const mentorName = mentorNameByStudent.get(key) || 'Unassigned';
      const arrearStats = calculateArrearStatistics(
        recordsByStudent.get(key) || [],
        s.clearedSubjects || []
      );
      const completedMeetings = meetingCountByStudent.get(key) ?? 0;

      return [
        legacyCsvText(s.registerNumber),
        legacyCsvText(s.fullName),
        legacyCsvText(dept.code || ''),
        legacyCsvText(batch.name || ''),
        legacyCsvText(s.residentialType || 'DAY_SCHOLAR'),
        legacyCsvText(s.mobileNumber || ''),
        legacyCsvText(s.email || ''),
        legacyCsvText(mentorName),
        arrearStats.activeArrearsCount,
        arrearStats.historicalArrearsCount,
        completedMeetings,
      ];
    });

    const headers = [
      'Register Number',
      'Student Name',
      'Department',
      'Batch',
      'Residential Type',
      'Mobile',
      'Email',
      'Active Mentor',
      'Active Arrears',
      'Historical Arrears',
      'Completed Saturday Meetings',
    ];

    if (req.path.endsWith('/csv') && !req.query.format) {
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="KSRCE_Mentee_Roster.csv"');
      return res.send(csvContent);
    }

    const unquotedRows = (students as any[]).map((s: any) => {
      const dept = s.department || {};
      const batch = s.batch || {};
      const key = String(s._id);
      const mentorName = mentorNameByStudent.get(key) || 'Unassigned';
      const arrearStats = calculateArrearStatistics(
        recordsByStudent.get(key) || [],
        s.clearedSubjects || []
      );
      const completedMeetings = meetingCountByStudent.get(key) ?? 0;

      return [
        s.registerNumber || '',
        s.fullName || '',
        dept.code || '',
        batch.name || '',
        s.residentialType || 'DAY_SCHOLAR',
        s.mobileNumber || '',
        s.email || '',
        mentorName,
        arrearStats.activeArrearsCount,
        arrearStats.historicalArrearsCount,
        completedMeetings,
      ];
    });

    const table: UniversalExportTable = {
      title: 'Student Directory & Mentee Roster',
      scopeLabel:
        req.user?.role === ROLES.HOD
          ? 'Department Students'
          : req.user?.role === ROLES.FACULTY
          ? 'Assigned Mentees'
          : 'Institution-wide',
      columns: headers,
      rows: unquotedRows,
    };

    return await sendUniversalExport(res, table, format, 'Student_Mentee_Roster');
  } catch (err: any) {
    console.error('exportStudents error:', err);
    return sendError(res, 'Failed to export students data.', 500);
  }
}

export const exportStudentsCsv = exportStudents;

export async function exportFaculty(req: AuthRequest, res: Response) {
  try {
    const format = String(req.query.format || 'xlsx').trim().toLowerCase();
    if (!['xlsx', 'csv', 'pdf'].includes(format)) return sendError(res, 'format must be one of: xlsx, csv, pdf.', 400);
    const filter: any = {};
    if (req.user?.role === ROLES.HOD) {
      if (!req.user.departmentId || !isValidId(req.user.departmentId)) {
        return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
      }
      filter.department = req.user.departmentId;
    } else if (req.query.departmentId && isValidId(String(req.query.departmentId))) {
      filter.department = req.query.departmentId;
    }

    const facultyList = await Faculty.find(filter)
      .populate('department')
      .populate('user')
      .sort({ employeeId: 1 })
      .lean();

    const facultyIds = (facultyList as any[]).map((f) => String(f._id));
    const assignments = facultyIds.length
      ? await MentorAssignment.find({ mentor: { $in: facultyIds }, status: 'ACTIVE' }).lean()
      : [];
    const countByFaculty = new Map<string, number>();
    for (const a of assignments as any[]) {
      const key = String(a.mentor);
      countByFaculty.set(key, (countByFaculty.get(key) || 0) + 1);
    }

    const rows = (facultyList as any[]).map((f) => [
      f.employeeId || '',
      f.fullName || f.user?.fullName || '',
      f.department?.name || f.department?.code || '',
      f.designation || 'Faculty Member',
      f.email || f.user?.email || '',
      f.phoneNumber || '',
      countByFaculty.get(String(f._id)) || 0,
      f.user?.isActive ? 'Active' : 'Inactive',
    ]);

    const table: UniversalExportTable = {
      title: 'Faculty & Mentor Master Directory',
      scopeLabel: req.user?.role === ROLES.HOD ? 'Department Faculty' : 'Institution-wide',
      columns: [
        'Employee ID',
        'Faculty Name',
        'Department',
        'Designation',
        'Email',
        'Mobile Number',
        'Assigned Mentees',
        'Status',
      ],
      rows,
    };

    return await sendUniversalExport(res, table, format, 'Faculty_Master_Directory');
  } catch (err: any) {
    console.error('exportFaculty error:', err);
    return sendError(res, 'Failed to export faculty directory.', 500);
  }
}
