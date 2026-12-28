/**
 * SNH (SCIENCE & HUMANITIES) CROSS-DEPARTMENT MENTOR-MENTEE SERVICE
 * ============================================================================
 * Handles first-year students across all departments and cross-department mentor
 * allocation where student and mentor departments do not need to match.
 *
 * Enforces:
 *   - Maximum 20 SNH mentees per faculty mentor (strict ceiling).
 *   - The 21st allocation is rejected.
 *   - No automatic rollover: remaining students stay unassigned until manually allocated.
 *   - No duplicate active SNH allocations per student.
 *   - Full audit logging and notifications.
 *   - Logical separation from normal MentorAssignment records (snh_mentor_assignments.json).
 * ============================================================================
 */

import {
  Student,
  Faculty,
  Department,
  Batch,
  User,
  SnhMentorAssignment,
  Notification,
} from '../../models/index.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { AuthUser } from '../../middleware/auth.middleware.js';
import { ROLES, isLeadershipRole } from '../../config/constants.js';
import { toIdString } from '../../utils/access.util.js';
import { resolveAuthorizedDepartmentIds } from '../subjects/subject.controller.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';
import {
  currentAcademicYear,
  studentMatchesBatchYear,
} from '../../utils/academicYear.util.js';

export const SNH_MAX_MENTEES_PER_MENTOR = 20;

export class SnhAccessError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'SnhAccessError';
    this.statusCode = statusCode;
  }
}

export interface SnhReadScope {
  /** Null when caller has college-wide SNH visibility (ADMIN / DIRECTOR / PRINCIPAL). */
  scopedDeptIds: string[] | null;
  /** Authorized department codes for scoped exports/labels when HOD. */
  scopedDeptCodes: string[];
}

/**
 * Resolve server-side SNH read/export scope from the authenticated user.
 * - ADMIN, DIRECTOR, PRINCIPAL: college-wide visibility (`scopedDeptIds = null`).
 * - HOD: strictly scoped to authorized department(s); fails closed with 403 if none.
 *        Any `?department=` or `?mentorId=` outside the HOD's department(s) is refused 403.
 */
export async function resolveSnhReadScope(
  user: AuthUser | undefined,
  options: { department?: string; mentorId?: string } = {}
): Promise<SnhReadScope> {
  if (!user) {
    throw new SnhAccessError(401, 'Authentication required.');
  }

  if (isLeadershipRole(user.role)) {
    return { scopedDeptIds: null, scopedDeptCodes: [] };
  }

  if (user.role !== ROLES.HOD) {
    throw new SnhAccessError(403, 'Access denied: you are not authorized to access SNH data.');
  }

  const authorizedDeptIds = await resolveAuthorizedDepartmentIds(user);
  if (authorizedDeptIds.length === 0) {
    throw new SnhAccessError(
      403,
      'Access denied: no authorized department is linked to your HOD account.'
    );
  }

  const reqDept = String(options.department ?? '').trim();
  let effectiveDeptIds = authorizedDeptIds;
  if (reqDept !== '') {
    if (!isValidId(reqDept) || !authorizedDeptIds.includes(reqDept)) {
      throw new SnhAccessError(
        403,
        'Access denied: you are not authorized to access SNH data for another department.'
      );
    }
    effectiveDeptIds = [reqDept];
  }

  const reqMentorId = String(options.mentorId ?? '').trim();
  if (reqMentorId !== '') {
    if (!isValidId(reqMentorId)) {
      throw new SnhAccessError(400, 'Valid mentor ID is required.');
    }
    const mentorDoc: any = await Faculty.findById(reqMentorId).select('department').lean();
    if (!mentorDoc) {
      throw new SnhAccessError(404, 'Mentor not found.');
    }
    const mentorDeptId = toIdString(mentorDoc.department);
    if (!mentorDeptId || !authorizedDeptIds.includes(mentorDeptId)) {
      throw new SnhAccessError(
        403,
        'Access denied: you cannot query SNH records for a mentor from another department.'
      );
    }
  }

  const deptDocs: any[] = await Department.find({ _id: { $in: effectiveDeptIds } })
    .select('code')
    .lean();
  const scopedDeptCodes = deptDocs
    .map((d) => String(d.code || '').trim())
    .filter(Boolean);

  return { scopedDeptIds: effectiveDeptIds, scopedDeptCodes };
}

/**
 * Determines whether a student is in Year 1 of the CURRENT academic year.
 *
 * Class Management derives the study year from the admission batch and the
 * academic calendar; the stored `year` / `yearOfStudy` fields go stale as a
 * cohort advances. SNH must use the same rule so older cohorts that still say
 * `year: 1` are never counted or allocated as first-years.
 */
export function isFirstYearStudent(student: any): boolean {
  if (!student) return false;
  return studentMatchesBatchYear(student, {
    year: 1,
    academicYearForCalendar: currentAcademicYear(),
  });
}

/** 1. Dashboard Overview Stats */
export async function getSnhDashboardStats(scopedDeptIds: string[] | null = null) {
  const deptSet = scopedDeptIds ? new Set(scopedDeptIds) : null;
  const studentQuery = deptSet
    ? { isActive: true, department: scopedDeptIds!.length === 1 ? scopedDeptIds![0] : { $in: scopedDeptIds! } }
    : { isActive: true };
  const facultyQuery = deptSet
    ? { isActive: true, department: scopedDeptIds!.length === 1 ? scopedDeptIds![0] : { $in: scopedDeptIds! } }
    : { isActive: true };
  const assignmentQuery: Record<string, any> = deptSet
    ? {
        status: 'ACTIVE',
        $or: [
          { studentDepartment: { $in: scopedDeptIds! } },
          { mentorDepartment: { $in: scopedDeptIds! } },
        ],
      }
    : { status: 'ACTIVE' };

  const [allStudents, allFaculties, allDepartments, allActiveAssignments, scopedAssignments] =
    await Promise.all([
      Student.find(studentQuery).populate('department', 'code name').populate('batch', 'name startYear'),
      Faculty.find(facultyQuery).populate('user', 'fullName email').populate('department', 'code name'),
      Department.find({}),
      SnhMentorAssignment.find({ status: 'ACTIVE' }),
      SnhMentorAssignment.find(assignmentQuery),
    ]);

  // First-year students inside caller's department scope
  const firstYearStudents = (allStudents as any[]).filter(isFirstYearStudent);
  const totalFirstYearStudents = firstYearStudents.length;

  // Map active assignments by student and total SNH workload per mentor
  const activeByStudent = new Map<string, any>();
  const activeCountByMentor = new Map<string, number>();

  for (const asgn of allActiveAssignments as any[]) {
    const sid = toIdString(asgn.student);
    const mid = toIdString(asgn.mentor);
    if (sid && !activeByStudent.has(sid)) activeByStudent.set(sid, asgn);
    if (mid) activeCountByMentor.set(mid, (activeCountByMentor.get(mid) || 0) + 1);
  }

  // Assigned and unassigned first-year students
  let totalAssigned = 0;
  for (const stu of firstYearStudents) {
    const sid = toIdString(stu._id);
    if (sid && activeByStudent.has(sid)) totalAssigned++;
  }
  const totalUnassigned = Math.max(0, totalFirstYearStudents - totalAssigned);

  // Mentor capacity metrics (only mentors inside caller's department scope)
  const totalMentors = (allFaculties as any[]).length;
  let activeMentorsCount = 0;
  let fullMentorsCount = 0;
  let totalCapacityUsed = 0;

  for (const fac of allFaculties as any[]) {
    const mid = toIdString(fac._id);
    const count = (mid && activeCountByMentor.get(mid)) || 0;
    if (count > 0) activeMentorsCount++;
    if (count >= SNH_MAX_MENTEES_PER_MENTOR) fullMentorsCount++;
    totalCapacityUsed += count;
  }

  const maxCollegeCapacity = totalMentors * SNH_MAX_MENTEES_PER_MENTOR;
  const availableSlots = Math.max(0, maxCollegeCapacity - totalCapacityUsed);
  const coveragePercent =
    totalFirstYearStudents > 0
      ? Math.round((totalAssigned / totalFirstYearStudents) * 100)
      : 0;

  // Department code lookup covers all departments for flow label rendering,
  // while `deptMap` (returned in `departments`) stays strictly scoped.
  const deptCodeLookup = new Map<string, string>();
  const deptMap = new Map<string, any>();
  for (const d of allDepartments as any[]) {
    const id = toIdString(d._id);
    if (id) {
      deptCodeLookup.set(id, d.code || 'OTH');
      if (!deptSet || deptSet.has(id)) {
        deptMap.set(id, {
          departmentId: id,
          code: d.code || '',
          name: d.name || '',
          firstYearStudents: 0,
          assignedCount: 0,
          unassignedCount: 0,
          facultyCount: 0,
          menteesHostedByFaculty: 0,
        });
      }
    }
  }

  // Count students per scoped department
  for (const stu of firstYearStudents) {
    const did = toIdString(stu.department);
    const sid = toIdString(stu._id);
    if (did && deptMap.has(did)) {
      const entry = deptMap.get(did)!;
      entry.firstYearStudents++;
      if (sid && activeByStudent.has(sid)) {
        entry.assignedCount++;
      } else {
        entry.unassignedCount++;
      }
    }
  }

  // Count faculty & hosted SNH mentees per scoped faculty department
  for (const fac of allFaculties as any[]) {
    const did = toIdString(fac.department);
    const mid = toIdString(fac._id);
    if (did && deptMap.has(did)) {
      const entry = deptMap.get(did)!;
      entry.facultyCount++;
      const mCount = (mid && activeCountByMentor.get(mid)) || 0;
      entry.menteesHostedByFaculty += mCount;
    }
  }

  // Cross-department flow matrix summary (scoped for HOD)
  const crossDeptFlows: Array<{ fromDept: string; toDept: string; count: number }> = [];
  const flowKeyMap = new Map<string, number>();

  for (const asgn of scopedAssignments as any[]) {
    const sDeptId = toIdString(asgn.studentDepartment);
    const mDeptId = toIdString(asgn.mentorDepartment);
    const sCode = deptCodeLookup.get(sDeptId || '') || 'OTH';
    const mCode = deptCodeLookup.get(mDeptId || '') || 'OTH';
    const key = `${sCode}->${mCode}`;
    flowKeyMap.set(key, (flowKeyMap.get(key) || 0) + 1);
  }

  for (const [key, count] of flowKeyMap.entries()) {
    const [fromDept, toDept] = key.split('->');
    crossDeptFlows.push({ fromDept, toDept, count });
  }

  // Recent 10 allocations inside caller's department scope
  const recentRecords = await SnhMentorAssignment.find(assignmentQuery)
    .populate({
      path: 'student',
      select: 'fullName registerNumber department',
      populate: { path: 'department', select: 'code name' },
    })
    .populate({
      path: 'mentor',
      select: 'employeeId user department designation',
      populate: [
        { path: 'user', select: 'fullName' },
        { path: 'department', select: 'code name' },
      ],
    })
    .sort({ createdAt: -1 })
    .limit(10);

  const formattedRecent = (recentRecords as any[]).map((r) => {
    const stu = r.student || {};
    const men = r.mentor || {};
    const menUser = men.user || {};
    const stuDept = stu.department || {};
    const menDept = men.department || {};

    return {
      id: toIdString(r._id),
      studentName: stu.fullName || '—',
      registerNumber: stu.registerNumber || '—',
      studentDepartment: stuDept.code || '—',
      mentorName: menUser.fullName || men.employeeId || '—',
      mentorEmployeeId: men.employeeId || '—',
      mentorDepartment: menDept.code || '—',
      isCrossDepartment: (stuDept.code || '') !== (menDept.code || ''),
      assignedFrom: r.assignedFrom,
      notes: r.notes || '',
    };
  });

  return {
    summary: {
      totalFirstYearStudents,
      totalAssigned,
      totalUnassigned,
      coveragePercent,
      totalMentors,
      activeMentorsCount,
      fullMentorsCount,
      maxMenteesPerMentor: SNH_MAX_MENTEES_PER_MENTOR,
      totalCapacityUsed,
      availableSlots,
    },
    departments: Array.from(deptMap.values()).filter(
      (d) => d.firstYearStudents > 0 || d.facultyCount > 0
    ),
    crossDepartmentFlows: crossDeptFlows,
    recentAllocations: formattedRecent,
  };
}

/** 2. List SNH Mentors with capacity & counts */
export async function getSnhMentors(options: {
  search?: string;
  department?: string;
  capacityStatus?: 'all' | 'available' | 'full';
  scopedDeptIds?: string[] | null;
} = {}) {
  const { search = '', department = '', capacityStatus = 'all', scopedDeptIds = null } = options;

  const facFilter: any = { isActive: true };
  if (scopedDeptIds && scopedDeptIds.length > 0) {
    facFilter.department = scopedDeptIds.length === 1 ? scopedDeptIds[0] : { $in: scopedDeptIds };
  } else if (department && isValidId(department)) {
    facFilter.department = department;
  }

  const [faculties, activeAssignments] = await Promise.all([
    Faculty.find(facFilter)
      .populate('user', 'fullName email')
      .populate('department', 'code name')
      .sort({ 'user.fullName': 1 }),
    SnhMentorAssignment.find({ status: 'ACTIVE' }).select('mentor'),
  ]);

  const countByMentor = new Map<string, number>();
  for (const asgn of activeAssignments as any[]) {
    const mid = toIdString(asgn.mentor);
    if (mid) countByMentor.set(mid, (countByMentor.get(mid) || 0) + 1);
  }

  let list = (faculties as any[]).map((fac) => {
    const mid = toIdString(fac._id) || '';
    const currentMentees = countByMentor.get(mid) || 0;
    const availableCapacity = Math.max(0, SNH_MAX_MENTEES_PER_MENTOR - currentMentees);
    const isAtCapacity = currentMentees >= SNH_MAX_MENTEES_PER_MENTOR;
    const user = fac.user || {};
    const dept = fac.department || {};

    return {
      id: mid,
      mentor_id: mid,
      employee_id: fac.employeeId || '',
      full_name: user.fullName || fac.employeeId || 'Faculty Mentor',
      email: user.email || '',
      department_id: toIdString(dept._id) || '',
      department_code: dept.code || '',
      department_name: dept.name || '',
      designation: fac.designation || 'Faculty',
      current_mentees: currentMentees,
      max_capacity: SNH_MAX_MENTEES_PER_MENTOR,
      available_capacity: availableCapacity,
      is_at_capacity: isAtCapacity,
    };
  });

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.employee_id.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.department_code.toLowerCase().includes(q) ||
        m.department_name.toLowerCase().includes(q)
    );
  }

  if (capacityStatus === 'available') {
    list = list.filter((m) => !m.is_at_capacity);
  } else if (capacityStatus === 'full') {
    list = list.filter((m) => m.is_at_capacity);
  }

  return list;
}

/** 3. List Mentees of a specific SNH Mentor */
export async function getSnhMentorMentees(
  mentorId: string,
  search = '',
  scopedDeptIds: string[] | null = null
) {
  if (!mentorId || !isValidId(mentorId)) {
    throw new SnhAccessError(400, 'Valid mentor ID is required.');
  }

  const mentor = await Faculty.findById(mentorId)
    .populate('user', 'fullName email')
    .populate('department', 'code name');
  if (!mentor) throw new SnhAccessError(404, 'Mentor not found.');

  if (scopedDeptIds && scopedDeptIds.length > 0) {
    const mentorDeptId = toIdString(mentor.department);
    if (!mentorDeptId || !scopedDeptIds.includes(mentorDeptId)) {
      throw new SnhAccessError(
        403,
        'Access denied: you can only inspect mentees of mentors in your authorized department.'
      );
    }
  }

  const assignments = await SnhMentorAssignment.find({
    mentor: mentor._id,
    status: 'ACTIVE',
  })
    .populate({
      path: 'student',
      populate: [
        { path: 'department', select: 'code name' },
        { path: 'batch', select: 'name startYear' },
      ],
    })
    .sort({ createdAt: -1 });

  const mentorUser: any = mentor.user || {};
  const mentorDept: any = mentor.department || {};

  let mentees = (assignments as any[]).map((asgn) => {
    const s = asgn.student || {};
    const sDept = s.department || {};
    const sBatch = s.batch || {};

    return {
      assignment_id: toIdString(asgn._id),
      student_id: toIdString(s._id),
      full_name: s.fullName || '',
      register_number: s.registerNumber || '',
      student_department_code: sDept.code || '',
      student_department_name: sDept.name || '',
      batch_name: sBatch.name || '',
      year: s.year || 1,
      assigned_from: asgn.assignedFrom,
      notes: asgn.notes || '',
      is_cross_department: (sDept.code || '') !== (mentorDept.code || ''),
    };
  });

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    mentees = mentees.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.register_number.toLowerCase().includes(q) ||
        m.student_department_code.toLowerCase().includes(q)
    );
  }

  return {
    mentor: {
      id: toIdString(mentor._id),
      full_name: mentorUser.fullName || mentor.employeeId,
      employee_id: mentor.employeeId,
      department_code: mentorDept.code || '',
      department_name: mentorDept.name || '',
      mentee_count: mentees.length,
      max_capacity: SNH_MAX_MENTEES_PER_MENTOR,
      available_capacity: Math.max(0, SNH_MAX_MENTEES_PER_MENTOR - mentees.length),
    },
    mentees,
  };
}

/** 4. List First-Year Students for SNH Allocation */
export async function getSnhStudents(options: {
  search?: string;
  department?: string;
  assignmentStatus?: 'all' | 'assigned' | 'unassigned';
  page?: number;
  limit?: number;
  scopedDeptIds?: string[] | null;
} = {}) {
  const {
    search = '',
    department = '',
    assignmentStatus = 'all',
    page = 1,
    limit = 50,
    scopedDeptIds = null,
  } = options;

  const stuFilter: any = { isActive: true };
  if (scopedDeptIds && scopedDeptIds.length > 0) {
    stuFilter.department = scopedDeptIds.length === 1 ? scopedDeptIds[0] : { $in: scopedDeptIds };
  } else if (department && isValidId(department)) {
    stuFilter.department = department;
  }

  const [allStudents, allActiveAssignments] = await Promise.all([
    Student.find(stuFilter)
      .populate('department', 'code name')
      .populate('batch', 'name startYear')
      .sort({ fullName: 1 }),
    SnhMentorAssignment.find({ status: 'ACTIVE' }).populate({
      path: 'mentor',
      populate: [
        { path: 'user', select: 'fullName' },
        { path: 'department', select: 'code name' },
      ],
    }),
  ]);

  // Filter only first-year students
  const firstYearStudents = (allStudents as any[]).filter(isFirstYearStudent);

  // Map active assignments by student ID
  const asgnByStudent = new Map<string, any>();
  for (const asgn of allActiveAssignments as any[]) {
    const sid = toIdString(asgn.student);
    if (sid) asgnByStudent.set(sid, asgn);
  }

  let list = firstYearStudents.map((s) => {
    const sid = toIdString(s._id) || '';
    const dept = s.department || {};
    const batch = s.batch || {};
    const asgn = asgnByStudent.get(sid);
    const mentor = asgn?.mentor;
    const mentorUser = mentor?.user;
    const mentorDept = mentor?.department;

    return {
      student_id: sid,
      full_name: s.fullName || '',
      register_number: s.registerNumber || '',
      department_id: toIdString(dept._id) || '',
      department_code: dept.code || '',
      department_name: dept.name || '',
      batch_name: batch.name || '',
      // The list only contains students derived into Year 1 for the current
      // academic year, so report the derived year rather than the stale stored one.
      year: 1,
      has_snh_mentor: !!asgn,
      snh_assignment_id: asgn ? toIdString(asgn._id) : null,
      snh_mentor_id: mentor ? toIdString(mentor._id) : null,
      snh_mentor_name: mentorUser?.fullName || mentor?.employeeId || null,
      snh_mentor_employee_id: mentor?.employeeId || null,
      snh_mentor_department: mentorDept?.code || null,
      is_cross_department: asgn ? (dept.code || '') !== (mentorDept?.code || '') : false,
      assigned_from: asgn?.assignedFrom || null,
    };
  });

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.register_number.toLowerCase().includes(q) ||
        s.department_code.toLowerCase().includes(q)
    );
  }

  if (assignmentStatus === 'assigned') {
    list = list.filter((s) => s.has_snh_mentor);
  } else if (assignmentStatus === 'unassigned') {
    list = list.filter((s) => !s.has_snh_mentor);
  }

  const total = list.length;
  const pageNum = Math.max(1, page);
  const limitNum = Math.max(1, Math.min(100, limit));
  const skip = (pageNum - 1) * limitNum;
  const paginated = list.slice(skip, skip + limitNum);

  return {
    students: paginated,
    total,
    page: pageNum,
    limit: limitNum,
  };
}

/**
 * 5. Allocate First-Year Students to an SNH Mentor
 *
 * CRITICAL ALLOCATION RULES:
 * - Up to 20 SNH mentees per mentor.
 * - The 21st allocation is REJECTED.
 * - Remaining students are NOT automatically allocated to another mentor.
 * - Students stay unassigned until manually allocated.
 * - No duplicate active allocation for the same student.
 * - Cross-department matching is fully supported and allowed.
 */
export async function allocateSnhMentees(params: {
  mentorId: string;
  studentIds: string[];
  adminUserId: string;
  notes?: string;
  req?: any;
}) {
  const { mentorId, studentIds, adminUserId, notes = '', req } = params;

  if (!mentorId || !isValidId(mentorId)) {
    throw new Error('Valid faculty mentor ID is required.');
  }

  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw new Error('At least one student ID is required for allocation.');
  }

  const mentor = await Faculty.findById(mentorId)
    .populate('user', 'fullName _id')
    .populate('department', 'code name');
  if (!mentor || mentor.isActive === false) {
    throw new Error('Active faculty mentor not found.');
  }

  // Count current active mentees for this mentor
  const currentCount = await SnhMentorAssignment.countDocuments({
    mentor: mentor._id,
    status: 'ACTIVE',
  });

  const availableCapacity = Math.max(0, SNH_MAX_MENTEES_PER_MENTOR - currentCount);

  if (availableCapacity <= 0) {
    throw new Error(
      `Mentor ${mentor.employeeId} is already at maximum capacity (${SNH_MAX_MENTEES_PER_MENTOR} SNH mentees). The 21st allocation is rejected.`
    );
  }

  // Find candidate students and check for existing active allocations
  const validStudentDocs: any[] = [];
  const alreadyAssignedRegisters: string[] = [];
  const notFoundIds: string[] = [];
  const nonFirstYearRegisters: string[] = [];

  for (const sid of studentIds) {
    let student: any = null;
    if (isValidId(sid)) student = await Student.findById(sid).populate('department batch');
    if (!student) student = await Student.findOne({ registerNumber: sid }).populate('department batch');

    if (!student) {
      notFoundIds.push(sid);
      continue;
    }

    if (!isFirstYearStudent(student)) {
      nonFirstYearRegisters.push(student.registerNumber);
      continue;
    }

    // Check if student already has an active SNH assignment
    const existingActive = await SnhMentorAssignment.findOne({
      student: student._id,
      status: 'ACTIVE',
    });

    if (existingActive) {
      alreadyAssignedRegisters.push(student.registerNumber);
      continue;
    }

    validStudentDocs.push(student);
  }

  if (validStudentDocs.length === 0) {
    if (alreadyAssignedRegisters.length > 0) {
      throw new Error(
        `All selected students already have an active SNH mentor assigned (${alreadyAssignedRegisters.join(
          ', '
        )}).`
      );
    }
    if (nonFirstYearRegisters.length > 0) {
      throw new Error(
        `SNH module is reserved for first-year students. Students (${nonFirstYearRegisters.join(
          ', '
        )}) are not in Year 1.`
      );
    }
    throw new Error('No eligible first-year students found to allocate.');
  }

  // STRICT 20-MENTEE LIMIT CHECK
  if (currentCount + validStudentDocs.length > SNH_MAX_MENTEES_PER_MENTOR) {
    const attemptedTotal = currentCount + validStudentDocs.length;
    throw new Error(
      `Allocation limit exceeded: A mentor cannot have more than ${SNH_MAX_MENTEES_PER_MENTOR} SNH mentees. ` +
        `Mentor currently has ${currentCount} mentees, available capacity is ${availableCapacity}, but attempted to allocate ${validStudentDocs.length} (total ${attemptedTotal}). ` +
        `The 21st allocation is rejected. Remaining students are not automatically allocated and must be manually allocated to another mentor.`
    );
  }

  const fromDate = new Date().toISOString().split('T')[0];
  const assignerId = isValidId(adminUserId) ? toLocalId(adminUserId) : undefined;
  const mentorUser: any = mentor.user;

  const assignedResults: any[] = [];

  for (const student of validStudentDocs) {
    const snhAssignment = await SnhMentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      studentDepartment: student.department?._id || student.department,
      mentorDepartment: (mentor.department as any)?._id || mentor.department,
      assignedFrom: fromDate,
      status: 'ACTIVE',
      assignedBy: assignerId,
      notes: notes.trim(),
      changeReason: 'Initial SNH Allocation',
    });

    // Student notification
    if (student.user) {
      await Notification.create({
        user: student.user,
        title: 'SNH Mentor Assigned',
        message: `You have been assigned to SNH faculty mentor ${
          mentorUser?.fullName || mentor.employeeId
        } (${(mentor.department as any)?.code || ''}).`,
        type: 'MENTOR_ASSIGNMENT',
        relatedEntity: 'SNH_MENTOR_ASSIGNMENT',
        relatedEntityId: snhAssignment._id.toString(),
      });
    }

    assignedResults.push({
      assignmentId: snhAssignment._id.toString(),
      registerNumber: student.registerNumber,
      fullName: student.fullName,
      studentDepartment: student.department?.code || '',
      mentorDepartment: (mentor.department as any)?.code || '',
    });
  }

  // Mentor notification
  if (mentorUser?._id) {
    await Notification.create({
      user: mentorUser._id,
      title: 'New SNH Mentees Assigned',
      message: `${assignedResults.length} first-year student(s) have been allocated as your SNH mentees.`,
      type: 'MENTOR_ASSIGNMENT',
      relatedEntity: 'SNH_MENTOR_ASSIGNMENT',
      relatedEntityId: mentor._id.toString(),
    });
  }

  await logAudit({
    userId: adminUserId,
    action: 'ALLOCATE_SNH_MENTEES',
    entity: 'SNH_MENTOR_ASSIGNMENT',
    entityId: mentor._id.toString(),
    details: {
      mentorId: mentor._id.toString(),
      mentorEmployeeId: mentor.employeeId,
      assignedCount: assignedResults.length,
      assignedStudents: assignedResults.map((r) => r.registerNumber),
      currentMenteeCount: currentCount + assignedResults.length,
      maxCapacity: SNH_MAX_MENTEES_PER_MENTOR,
    },
    req,
  });

  return {
    success: true,
    mentorId: toIdString(mentor._id),
    mentorName: mentorUser?.fullName || mentor.employeeId,
    assignedCount: assignedResults.length,
    assigned: assignedResults,
    alreadyAssigned: alreadyAssignedRegisters,
    nonFirstYear: nonFirstYearRegisters,
    notFound: notFoundIds,
    newMenteeCount: currentCount + assignedResults.length,
    remainingCapacity: SNH_MAX_MENTEES_PER_MENTOR - (currentCount + assignedResults.length),
  };
}

/** 6. Create Individual SNH Record */
export async function createSnhRecord(data: {
  studentId: string;
  mentorId: string;
  assignedFrom?: string;
  notes?: string;
  adminUserId: string;
  req?: any;
}) {
  const { studentId, mentorId, assignedFrom, notes, adminUserId, req } = data;

  if (!studentId || !mentorId) {
    throw new Error('Both student ID and mentor ID are required.');
  }

  const result = await allocateSnhMentees({
    mentorId,
    studentIds: [studentId],
    adminUserId,
    notes,
    req,
  });

  return result;
}

/** 7. Update SNH Record (Edit mentor, status, or notes) */
export async function updateSnhRecord(
  assignmentId: string,
  data: {
    mentorId?: string;
    notes?: string;
    status?: 'ACTIVE' | 'COMPLETED' | 'INACTIVE';
    changeReason?: string;
  },
  adminUserId: string,
  req?: any
) {
  if (!assignmentId || !isValidId(assignmentId)) {
    throw new Error('Valid SNH assignment ID is required.');
  }

  const assignment = await SnhMentorAssignment.findById(assignmentId)
    .populate('student')
    .populate('mentor');
  if (!assignment) throw new Error('SNH assignment record not found.');

  const previousMentorId = toIdString(assignment.mentor);

  // If changing mentor
  if (data.mentorId && toIdString(data.mentorId) !== previousMentorId) {
    const newMentor = await Faculty.findById(data.mentorId);
    if (!newMentor || newMentor.isActive === false) {
      throw new Error('Target new faculty mentor not found or inactive.');
    }

    // Check target mentor's capacity
    const targetCount = await SnhMentorAssignment.countDocuments({
      mentor: newMentor._id,
      status: 'ACTIVE',
    });

    if (targetCount >= SNH_MAX_MENTEES_PER_MENTOR) {
      throw new Error(
        `Target mentor ${newMentor.employeeId} has already reached the maximum limit of ${SNH_MAX_MENTEES_PER_MENTOR} SNH mentees. The 21st allocation is rejected.`
      );
    }

    assignment.mentor = newMentor._id;
    assignment.mentorDepartment = newMentor.department;
    assignment.changeReason = data.changeReason || 'Mentor changed by Administrator';
  }

  if (data.notes !== undefined) assignment.notes = data.notes.trim();

  if (data.status && ['ACTIVE', 'COMPLETED', 'INACTIVE'].includes(data.status)) {
    assignment.status = data.status;
    if (data.status !== 'ACTIVE' && !assignment.assignedUntil) {
      assignment.assignedUntil = new Date().toISOString().split('T')[0];
    }
  }

  await assignment.save();

  await logAudit({
    userId: adminUserId,
    action: 'UPDATE_SNH_RECORD',
    entity: 'SNH_MENTOR_ASSIGNMENT',
    entityId: assignmentId,
    details: {
      assignmentId,
      studentId: toIdString(assignment.student),
      mentorId: toIdString(assignment.mentor),
      previousMentorId,
      status: assignment.status,
      changeReason: assignment.changeReason,
    },
    req,
  });

  return assignment;
}

/** 8. Delete / De-allocate SNH Record */
export async function deleteSnhRecord(assignmentId: string, adminUserId: string, req?: any) {
  if (!assignmentId || !isValidId(assignmentId)) {
    throw new Error('Valid SNH assignment ID is required.');
  }

  const assignment = await SnhMentorAssignment.findById(assignmentId);
  if (!assignment) throw new Error('SNH assignment record not found.');

  const studentId = toIdString(assignment.student);
  const mentorId = toIdString(assignment.mentor);

  await assignment.deleteOne();

  await logAudit({
    userId: adminUserId,
    action: 'DELETE_SNH_RECORD',
    entity: 'SNH_MENTOR_ASSIGNMENT',
    entityId: assignmentId,
    details: {
      assignmentId,
      studentId,
      mentorId,
      reason: 'Deleted by administrator; student returned to unassigned pool.',
    },
    req,
  });

  // Calculate new count for the freed mentor
  const newMenteeCount = await SnhMentorAssignment.countDocuments({
    mentor: mentorId,
    status: 'ACTIVE',
  });

  return {
    deleted: true,
    assignmentId,
    studentId,
    mentorId,
    newMenteeCount,
    remainingCapacity: SNH_MAX_MENTEES_PER_MENTOR - newMenteeCount,
  };
}

/** 9. List All SNH Allocation Records with Filters & Pagination */
export async function getSnhRecords(options: {
  search?: string;
  department?: string;
  status?: string;
  mentorId?: string;
  page?: number;
  limit?: number;
  scopedDeptIds?: string[] | null;
} = {}) {
  const {
    search = '',
    department = '',
    status = '',
    mentorId = '',
    page = 1,
    limit = 50,
    scopedDeptIds = null,
  } = options;

  const filter: any = {};
  if (status) filter.status = status;
  if (mentorId && isValidId(mentorId)) filter.mentor = mentorId;
  if (scopedDeptIds && scopedDeptIds.length > 0) {
    filter.$or = [
      { studentDepartment: { $in: scopedDeptIds } },
      { mentorDepartment: { $in: scopedDeptIds } },
    ];
  } else if (department && isValidId(department)) {
    filter.$or = [{ studentDepartment: department }, { mentorDepartment: department }];
  }

  const pageNum = Math.max(1, page);
  const limitNum = Math.max(1, Math.min(100, limit));
  const skip = (pageNum - 1) * limitNum;

  const [records, total] = await Promise.all([
    SnhMentorAssignment.find(filter)
      .populate({
        path: 'student',
        select: 'fullName registerNumber department batch',
        populate: [
          { path: 'department', select: 'code name' },
          { path: 'batch', select: 'name startYear' },
        ],
      })
      .populate({
        path: 'mentor',
        select: 'employeeId user department designation',
        populate: [
          { path: 'user', select: 'fullName email' },
          { path: 'department', select: 'code name' },
        ],
      })
      .populate('assignedBy', 'fullName username role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    SnhMentorAssignment.countDocuments(filter),
  ]);

  let list = (records as any[]).map((r) => {
    const s = r.student || {};
    const sDept = s.department || {};
    const m = r.mentor || {};
    const mUser = m.user || {};
    const mDept = m.department || {};
    const assignedBy = r.assignedBy || {};

    return {
      id: toIdString(r._id),
      student_id: toIdString(s._id),
      student_name: s.fullName || '',
      register_number: s.registerNumber || '',
      student_department_code: sDept.code || '',
      student_department_name: sDept.name || '',
      mentor_id: toIdString(m._id),
      mentor_name: mUser.fullName || m.employeeId || '',
      mentor_employee_id: m.employeeId || '',
      mentor_department_code: mDept.code || '',
      mentor_department_name: mDept.name || '',
      is_cross_department: (sDept.code || '') !== (mDept.code || ''),
      status: r.status,
      assigned_from: r.assignedFrom,
      assigned_until: r.assignedUntil || null,
      assigned_by_name: assignedBy.fullName || assignedBy.username || 'Admin',
      notes: r.notes || '',
      change_reason: r.changeReason || '',
      created_at: r.createdAt,
    };
  });

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (r) =>
        r.student_name.toLowerCase().includes(q) ||
        r.register_number.toLowerCase().includes(q) ||
        r.mentor_name.toLowerCase().includes(q) ||
        r.mentor_employee_id.toLowerCase().includes(q) ||
        r.student_department_code.toLowerCase().includes(q) ||
        r.mentor_department_code.toLowerCase().includes(q)
    );
  }

  return {
    records: list,
    total,
    page: pageNum,
    limit: limitNum,
  };
}

/** 10. Get Single SNH Record */
export async function getSnhRecordById(id: string, scopedDeptIds: string[] | null = null) {
  if (!id || !isValidId(id)) throw new SnhAccessError(400, 'Valid SNH assignment ID required.');

  const r = await SnhMentorAssignment.findById(id)
    .populate({
      path: 'student',
      populate: [{ path: 'department' }, { path: 'batch' }],
    })
    .populate({
      path: 'mentor',
      populate: [{ path: 'user' }, { path: 'department' }],
    })
    .populate('assignedBy', 'fullName username role');

  if (!r) throw new SnhAccessError(404, 'SNH record not found.');

  const s: any = r.student || {};
  const sDept: any = s.department || {};
  const m: any = r.mentor || {};
  const mUser: any = m.user || {};
  const mDept: any = m.department || {};
  const assignedBy: any = r.assignedBy || {};

  if (scopedDeptIds && scopedDeptIds.length > 0) {
    const stuDeptId = toIdString(r.studentDepartment) || toIdString(sDept._id);
    const menDeptId = toIdString(r.mentorDepartment) || toIdString(mDept._id);
    const inStudentDept = Boolean(stuDeptId && scopedDeptIds.includes(stuDeptId));
    const inMentorDept = Boolean(menDeptId && scopedDeptIds.includes(menDeptId));
    if (!inStudentDept && !inMentorDept) {
      throw new SnhAccessError(
        403,
        'Access denied: you are not authorized to view SNH records for another department.'
      );
    }
  }

  return {
    id: toIdString(r._id),
    student: {
      id: toIdString(s._id),
      fullName: s.fullName || '',
      registerNumber: s.registerNumber || '',
      department: sDept.code || '',
      departmentName: sDept.name || '',
      year: s.year || 1,
    },
    mentor: {
      id: toIdString(m._id),
      fullName: mUser.fullName || m.employeeId || '',
      employeeId: m.employeeId || '',
      department: mDept.code || '',
      departmentName: mDept.name || '',
      designation: m.designation || '',
    },
    isCrossDepartment: (sDept.code || '') !== (mDept.code || ''),
    status: r.status,
    assignedFrom: r.assignedFrom,
    assignedUntil: r.assignedUntil || null,
    assignedBy: assignedBy.fullName || 'Admin',
    notes: r.notes || '',
    changeReason: r.changeReason || '',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
