import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

// Scratch store must be selected before importing modules that resolve DATA_DIR.
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
const store = useTemporaryLocalStore('record-scope');
process.env.SCOPE_REPORT_SKIP_CLI = '1';

let connectDB: typeof import('../config/database.js').connectDB;
let models: typeof import('../models/index.js');
let scope: typeof import('../utils/recordScope.util.js');
let matchesFilter: typeof import('../services/localModel.js').matchesFilter;
let buildScopeReport: typeof import('../database/report-record-scope.js').buildScopeReport;

before(async () => {
  ({ connectDB } = await import('../config/database.js'));
  models = await import('../models/index.js');
  scope = await import('../utils/recordScope.util.js');
  ({ matchesFilter } = await import('../services/localModel.js'));
  ({ buildScopeReport } = await import('../database/report-record-scope.js'));
});

after(async () => {
  await store.teardown();
});

describe('department / academic-year scope utility', () => {
  it('parses and validates scope query parameters', () => {
    const parsed = scope.parseRecordScopeQuery({
      department: '507f1f77bcf86cd799439011',
      departmentCode: ' cse ',
      academicYear: '2026-2027',
    });
    assert.equal(parsed.departmentId, undefined);
    assert.equal(parsed.departmentAlias, '507f1f77bcf86cd799439011');
    assert.equal(parsed.departmentCode, 'CSE');
    assert.equal(parsed.academicYear, '2026-2027');

    assert.throws(
      () => scope.parseRecordScopeQuery({ academicYear: '2024-2028' }),
      (error: unknown) => error instanceof scope.ScopeQueryError && error.statusCode === 400
    );
    assert.throws(
      () => scope.parseRecordScopeQuery({ academicYear: '2026-2028' }),
      (error: unknown) => error instanceof scope.ScopeQueryError
    );
  });

  it('matches legacy department aliases but never invents a missing academic year', () => {
    const requested = { departmentId: '507f1f77bcf86cd799439011', academicYear: '2026-2027' };
    const filter = scope.buildRecordScopeFilter(requested);
    assert.equal(
      matchesFilter({ department: requested.departmentId, academicYear: '2026-2027' }, filter),
      true
    );
    assert.equal(
      matchesFilter({ departmentId: requested.departmentId, academicYear: '2026-2027' }, filter),
      true
    );
    assert.equal(
      matchesFilter({ department: requested.departmentId }, filter),
      false,
      'a row with no stored session must not leak into a year-filtered result'
    );
    assert.equal(scope.matchesRecordScope({ department: requested.departmentId }, requested), false);
    assert.equal(
      scope.matchesRecordScope({ department: requested.departmentId, academicYear: '2026-2027' }, requested),
      true
    );
  });

  it('pins HOD scopes to the token department and keeps leadership scopes open', async () => {
    await connectDB();
    const dept: any = await models.Department.create({ name: 'Computer Science', code: 'CSE' });
    const foreign: any = await models.Department.create({ name: 'Electronics', code: 'ECE' });

    const hodUser: any = {
      id: 'u1', username: 'hod', role: 'HOD', email: 'hod@test', fullName: 'HOD',
      departmentId: String(dept._id),
    };
    const adminUser: any = {
      id: 'u2', username: 'admin', role: 'ADMIN', email: 'admin@test', fullName: 'Admin',
      departmentId: null,
    };
    const principalUser: any = {
      id: 'u3', username: 'principal', role: 'PRINCIPAL', email: 'principal@test',
      fullName: 'Principal', departmentId: null,
    };
    const directorUser: any = {
      id: 'u4', username: 'director', role: 'DIRECTOR', email: 'director@test',
      fullName: 'Director', departmentId: null,
    };

    const hodScope = await scope.resolveRecordScope(hodUser, {});
    assert.equal(hodScope.departmentId, String(dept._id));
    assert.equal(hodScope.academicYear, undefined);

    await assert.rejects(
      () => scope.resolveRecordScope(hodUser, { departmentId: String(foreign._id) }),
      (error: any) => error instanceof scope.ScopeQueryError && error.statusCode === 403
    );
    await assert.rejects(
      () => scope.resolveRecordScope(hodUser, { departmentCode: 'ECE' }),
      (error: any) => error instanceof scope.ScopeQueryError && error.statusCode === 403
    );

    // Historical `department` clients keep the old silent HOD override.
    const hodLegacy = await scope.resolveRecordScope(
      hodUser,
      scope.parseRecordScopeQuery({ department: String(foreign._id) })
    );
    assert.equal(hodLegacy.departmentId, String(dept._id));
    assert.equal(hodLegacy.departmentAlias, undefined);

    const adminScope = await scope.resolveRecordScope(adminUser, { departmentCode: 'ECE', academicYear: '2027-2028' });
    assert.deepEqual(adminScope, { departmentCode: 'ECE', academicYear: '2027-2028' });

    const principalScope = await scope.resolveRecordScope(principalUser, {
      departmentCode: 'ECE',
      academicYear: '2027-2028',
    });
    assert.deepEqual(principalScope, { departmentCode: 'ECE', academicYear: '2027-2028' });

    const directorScope = await scope.resolveRecordScope(directorUser, {
      departmentCode: 'ECE',
      academicYear: '2027-2028',
    });
    assert.deepEqual(directorScope, { departmentCode: 'ECE', academicYear: '2027-2028' });
  });

  it('writes only valid, explicit scope fields', () => {
    assert.deepEqual(
      scope.scopeFieldsForWrite({ _id: '507f1f77bcf86cd799439011', code: 'cse' }, '2026-2027'),
      {
        departmentId: '507f1f77bcf86cd799439011',
        departmentCode: 'CSE',
        academicYear: '2026-2027',
      }
    );
    assert.equal(scope.scopeFieldsForWrite({ _id: 'x', code: 'CSE' }, '2024-2028').academicYear, undefined);
    assert.equal(scope.academicYearForNewRecord({}, '2024-2028').length, 9);
  });
});

describe('scope migration dry run', () => {
  it('reports legacy gaps without changing records, then applies only authoritative values', async () => {
    await connectDB();
    const cse: any = await models.Department.findOne({ code: 'CSE' });
    const batch: any = await models.Batch.create({ name: '2024-2028', startYear: 2024, endYear: 2028 });

    const user: any = await models.User.create({
      username: 'scope-student', passwordHash: 'x', role: 'STUDENT',
      email: 'scope-student@test', fullName: 'Scope Student', department: cse._id, isActive: true,
    });
    const student: any = await models.Student.create({
      user: user._id, registerNumber: 'SCOPE001', fullName: 'Scope Student',
      department: cse._id, batch: batch._id, residentialType: 'DAY_SCHOLAR',
      parent: {}, siblings: [], school: {}, profileCompleted: false, isActive: true,
    } as any);
    const mentorUser: any = await models.User.create({
      username: 'scope-mentor', passwordHash: 'x', role: 'FACULTY',
      email: 'scope-mentor@test', fullName: 'Scope Mentor', department: cse._id, isActive: true,
    });
    const mentor: any = await models.Faculty.create({
      user: mentorUser._id, employeeId: 'SCOPEF1', department: cse._id,
      designation: 'Assistant Professor', cabinLocation: 'C-1', isActive: true,
    } as any);

    await models.AcademicRecord.create({ student: student._id, semesterNumber: 1 } as any);
    await models.Meeting.create({ student: student._id, mentor: mentor._id, meetingDate: '2026-02-10' } as any);

    const dry = await buildScopeReport(false);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.totals.changed, 0);

    const academic = dry.collections.find((row) => row.collection === 'academic_records');
    assert.ok(academic);
    assert.equal(academic.missing.academicYear, 1);
    assert.equal(academic.unresolved.academicYear, 1, 'legacy year must not be guessed from a batch');
    assert.equal(academic.authoritative.departmentId, 1);
    assert.equal(academic.authoritative.departmentCode, 1);

    const meeting = dry.collections.find((row) => row.collection === 'meetings');
    assert.ok(meeting);
    assert.equal(meeting.reviewOnlyDateSession, 1, 'date-derived session stays review-only');

    const unchanged: any = await models.AcademicRecord.findOne({ student: student._id });
    assert.equal(unchanged.academicYear, undefined, 'dry run changed nothing');

    const applied = await buildScopeReport(true);
    assert.equal(applied.dryRun, false);
    assert.ok(applied.totals.changed > 0);
    const after: any = await models.AcademicRecord.findOne({ student: student._id });
    assert.equal(String(after.departmentId), String(cse._id));
    assert.equal(after.departmentCode, 'CSE');
    assert.equal(after.academicYear, undefined);
  });
});
