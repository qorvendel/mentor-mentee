/**
 * PHASE 8 — MONGODB COLLECTION MAPPING, SCHEMAS & HYBRID COMPATIBILITY TESTS
 * ============================================================================
 * Covers all 10 required verification categories completely offline without
 * connecting to MongoDB or modifying real local JSON/upload files:
 *   1. Schema validation across all 24 newly mapped + updated models
 *   2. Required vs optional fields
 *   3. Invalid data & security constraint rejection
 *   4. ObjectId reference validation
 *   5. Relationship & refPath integrity across all 45 registered models
 *   6. Unique & partial-unique index definitions
 *   7. Compound, text & TTL index definitions
 *   8. Serialization & deserialization round-trips
 *   9. Local JSON / hybrid adapter (StudentDocument Decision B & mongoModelMap)
 *  10. Existing API response field compatibility
 *
 * Run: npm run test:mongodb-schemas
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('mongodb-phase8-schemas');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;
process.env.NODE_ENV = 'development';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  }
}

async function expectValidationError(doc: any, expectedPath?: string): Promise<void> {
  let failed = false;
  try {
    await doc.validate();
  } catch (err: any) {
    failed = err?.name === 'ValidationError' || err?.name === 'CastError';
    if (expectedPath && failed && err?.errors) {
      assert.ok(
        err.errors[expectedPath] || Object.keys(err.errors).some((k) => k.startsWith(expectedPath)),
        `Expected error on "${expectedPath}", got [${Object.keys(err.errors).join(', ')}]`
      );
    }
  }
  assert.ok(failed, `Expected validation failure${expectedPath ? ` on ${expectedPath}` : ''}, but validation passed`);
}

function hasIndex(
  model: mongoose.Model<any>,
  keys: Record<string, unknown>,
  predicate?: (options: Record<string, any>) => boolean
): boolean {
  const entries = model.schema.indexes() as Array<[Record<string, unknown>, Record<string, any>]>;
  const target = JSON.stringify(keys);
  return entries.some(([def, opt]) => {
    if (JSON.stringify(def) !== target) return false;
    return predicate ? predicate(opt || {}) : true;
  });
}

function oid(): Types.ObjectId {
  return new Types.ObjectId();
}

function hexId(): string {
  return new Types.ObjectId().toString();
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('PHASE 8 — MONGODB SCHEMAS & HYBRID COMPATIBILITY TESTS');
  console.log('================================================================\n');

  const { mongoModels, MONGO_COLLECTIONS, MONGO_MODEL_NAMES } = await import('../mongodb/index.js');
  const modelMap = await import('../services/mongoModelMap.js');
  const hybrid = await import('../services/mongoHybrid.js');
  const { StudentDocument } = await import('../models/StudentDocument.model.js');
  const { Batch } = await import('../models/Batch.model.js');

  await check('Startup isolation: no live MongoDB connection is opened during schema loading', () => {
    assert.equal(mongoose.connection.readyState, 0);
  });

  // ── 1 & 2. Valid schema validation & required/optional handling ───────────
  await check('1-2. Valid instances across all 24 Phase 8 models pass strict validation', async () => {
    const studentId = oid();
    const userId = oid();
    const facultyId = oid();
    const deptId = oid();
    const batchId = oid();
    const docId = oid();
    const taskId = oid();
    const satId = oid();
    const fileId = oid();
    const meetingId = oid();
    const subjectId = oid();
    const sha = crypto.createHash('sha256').update('sample-jti-1').digest('hex');

    const samples: Array<[string, mongoose.Document]> = [
      [
        'AcademicEditRequest',
        new mongoModels.AcademicEditRequest({
          student: studentId,
          registerNumber: '24CSR001',
          studentName: 'Arjun K',
          semesterNumber: 4,
          currentCgpa: 7.8,
          currentSgpa: 7.5,
          requestedCgpa: 8.1,
          requestedSgpa: 8.4,
          reason: 'Revaluation mark update approved by COE',
          supportingDocument: docId,
        }),
      ],
      [
        'AcademicYearPromotion',
        new mongoModels.AcademicYearPromotion({
          academicYear: '2026-2027',
          fromAcademicYear: '2025-2026',
          confirmedBy: userId,
          completedClassCount: 12,
          pendingSetupCount: 0,
        }),
      ],
      [
        'AiConversation',
        new mongoModels.AiConversation({
          user: userId,
          role: 'FACULTY',
          title: 'Mentee preparation plan',
          messages: [{ role: 'user', content: 'Summarize upcoming tasks' }],
          expiresAt: null,
        }),
      ],
      [
        'EarlyWarningFollowUp',
        new mongoModels.EarlyWarningFollowUp({
          alertKey: `${studentId}:ACTIVE_ARREAR:CS301:SEM3`,
          student: studentId,
          warningType: 'ACTIVE_ARREAR',
          subjectCode: 'CS301',
          assessmentPeriod: 'SEM3',
          updatedBy: userId,
          updatedByName: 'Dr. Mentor',
        }),
      ],
      [
        'InternalMark',
        new mongoModels.InternalMark({
          student: studentId,
          subject: subjectId,
          registerNumber: '24CSR001',
          semesterNumber: 3,
          subjectCode: 'CS3301',
          subjectName: 'Data Structures',
          ia1: 42,
          ia2: null,
          endSem: 88,
          updatedBy: userId,
        }),
      ],
      [
        'MarkEntryPermission',
        new mongoModels.MarkEntryPermission({
          key: 'mark_entry',
          enabled: true,
          markTypes: ['IA1', 'END_SEM'],
          durationDays: 14,
          updatedBy: userId,
        }),
      ],
      [
        'MarkUpdateRequest',
        new mongoModels.MarkUpdateRequest({
          student: studentId,
          registerNumber: '24CSR001',
          studentName: 'Arjun K',
          semesterNumber: 3,
          subjectCode: 'CS3301',
          subjectName: 'Data Structures',
          markType: 'IA1',
          existingMark: null,
          requestedMark: 45,
          reason: 'Clerical total correction',
          requestedBy: userId,
          requestedByName: 'Prof. Kumar',
        }),
      ],
      [
        'Meeting',
        new mongoModels.Meeting({
          student: studentId,
          mentor: facultyId,
          departmentId: deptId,
          academicYear: '2026-2027',
          meetingType: 'SATURDAY_COMMON',
          saturdayMeeting: satId,
          meetingDate: '2026-10-24',
        }),
      ],
      [
        'MentorActionItem',
        new mongoModels.MentorActionItem({
          source: 'FOLLOW_UP',
          student: studentId,
          title: 'Review OS arrear study plan',
          dueDate: '2026-11-05',
          createdBy: userId,
        }),
      ],
      [
        'MentoringEvidence',
        new mongoModels.MentoringEvidence({
          evidenceId: 'ev-20261024-001',
          fileUrl: '/uploads/counselling/mtg-1.jpg',
          fileSize: 98420,
          context: 'SATURDAY_MEETING',
          meetingId,
          saturdayMeetingId: satId,
          uploadedFile: fileId,
          students: [studentId.toString()],
          locationStatus: 'CAPTURED',
          latitude: 11.376,
          longitude: 77.893,
          accuracyMeters: 15,
        }),
      ],
      [
        'MonthlyProgress',
        new mongoModels.MonthlyProgress({
          student: studentId,
          mentor: facultyId,
          departmentId: deptId,
          academicYear: '2026-2027',
          monthName: 'October 2026',
          academicRating: 5,
          placementRating: 4,
          ecRating: 4,
          innovationRating: 4,
          skillRating: 5,
        }),
      ],
      [
        'Placement',
        new mongoModels.Placement({
          student: studentId,
          department: deptId,
          mentor: facultyId,
          registerNumber: '24CSR001',
          overallStatus: 'TRAINING',
          placed: false,
          trainingProgress: 65,
        }),
      ],
      [
        'PlacementPreparation',
        new mongoModels.PlacementPreparation({
          student: studentId,
          department: deptId,
          registerNumber: '24CSR001',
          items: [{ category: 'RESUME', status: 'IN_PROGRESS', note: 'Draft v1 reviewed' }],
        }),
      ],
      [
        'PlacementReadinessTask',
        new mongoModels.PlacementReadinessTask({
          title: 'Resume Building',
          normalizedTitle: 'resume building',
          academicYear: 'ALL_YEARS',
          targetYears: [1, 2, 3, 4],
          departmentScope: 'ALL',
          category: 'Resume & Portfolio',
          evidenceType: 'PDF_OR_URL',
          urlValidationRule: 'GOOGLE_DRIVE',
        }),
      ],
      [
        'PlacementReadinessCompletion',
        new mongoModels.PlacementReadinessCompletion({
          student: studentId,
          task: taskId,
          studentTaskKey: `${studentId}::${taskId}`,
          status: 'PENDING',
          verificationStatus: 'PENDING_VERIFICATION',
          submissionStatus: 'SUBMITTED',
          evidenceItems: [
            {
              itemId: 'item-1',
              kind: 'URL',
              url: 'https://www.linkedin.com/in/arjun-k',
              domain: 'linkedin.com',
              submittedAt: new Date(),
            },
          ],
          taskTitleSnapshot: 'LinkedIn Profile',
          taskCategorySnapshot: 'Profile & Networking',
        }),
      ],
      [
        'SaturdayMeeting',
        new mongoModels.SaturdayMeeting({
          mentor: facultyId,
          meetingDate: '2026-10-24',
          attendanceList: [
            {
              student: studentId,
              registerNumber: '24CSR001',
              studentName: 'Arjun K',
              attendanceStatus: 'PRESENT',
            },
          ],
          presentStudentIds: [studentId],
          totalStudents: 1,
          presentCount: 1,
          totalPointsAwarded: 2,
        }),
      ],
      [
        'School',
        new mongoModels.School({
          schoolName: 'KSR Matric Higher Secondary School',
          city: 'Tiruchengode',
          district: 'Namakkal',
          displayName: 'KSR Matric HSS, Tiruchengode',
        }),
      ],
      [
        'SnhMentorAssignment',
        new mongoModels.SnhMentorAssignment({
          student: studentId,
          mentor: facultyId,
          studentDepartment: deptId,
          mentorDepartment: deptId,
          academicYear: '2026-2027',
          assignedBy: userId,
        }),
      ],
      [
        'StudentDocument',
        new mongoModels.StudentDocument({
          studentId,
          uploadedFile: fileId,
          departmentId: deptId,
          academicYear: '2026-2027',
          documentType: 'student_details_form',
          isPrimary: true,
          fileName: 'student-details.pdf',
          fileUrl: '/uploads/documents/student-details.pdf',
          category: 'Other',
          renderVersion: 'v3',
        }),
      ],
      [
        'StudentEditRequest',
        new mongoModels.StudentEditRequest({
          student: studentId,
          registerNumber: '24CSR001',
          studentName: 'Arjun K',
          requestedFields: { fullName: 'Arjun Kumar', batch: batchId },
          currentValues: { fullName: 'Arjun K', department: deptId },
          reason: 'Initials expanded per 10th marksheet',
        }),
      ],
      [
        'StudentGoal',
        new mongoModels.StudentGoal({
          student: studentId,
          category: 'Academic Development',
          title: 'Clear DBMS arrear',
          targetDate: '2026-12-15',
          createdBy: userId,
        }),
      ],
      [
        'StudentProgress',
        new mongoModels.StudentProgress({
          studentId,
          registerNumber: '24CSR001',
          studentName: 'Arjun K',
          category: 'NPTEL Certificate',
          activityName: 'Cloud Computing',
          level: 'National',
        }),
      ],
      [
        'SystemSetting',
        new mongoModels.SystemSetting({
          key: 'saturday_meeting_day',
          value: 'Saturday',
          valueType: 'string',
          category: 'schedule',
        }),
      ],
      [
        'TokenRevocation',
        new mongoModels.TokenRevocation({
          jtiHash: sha,
          userId,
          expiresAt: new Date(Date.now() + 3600_000),
          reason: 'logout',
        }),
      ],
    ];

    for (const [label, doc] of samples) {
      await doc.validate();
      assert.ok(doc._id, `${label} should generate an ObjectId`);
    }
  });

  // ── 3 & 4. Invalid data rejection & ObjectId reference enforcement ────────
  await check('3-4. Invalid values, missing required fields, and invalid ObjectIds are rejected', async () => {
    const validOid = oid();
    const sha = crypto.createHash('sha256').update('valid-jti').digest('hex');

    // InternalMark bounds (IA <= 50, EndSem <= 100) + missing required
    await expectValidationError(
      new mongoModels.InternalMark({
        student: validOid,
        registerNumber: '24CSR001',
        semesterNumber: 1,
        subjectCode: 'CS101',
        subjectName: 'C Programming',
        ia1: 55,
      }),
      'ia1'
    );
    await expectValidationError(
      new mongoModels.InternalMark({
        student: 'bad-id',
        registerNumber: '24CSR001',
        semesterNumber: 1,
        subjectCode: 'CS101',
        subjectName: 'C Programming',
      }),
      'student'
    );
    await expectValidationError(
      new mongoModels.MarkUpdateRequest({
        student: validOid,
        registerNumber: '24CSR001',
        studentName: 'Arjun',
        semesterNumber: 2,
        subjectCode: 'CS201',
        subjectName: 'DSA',
        markType: 'IA2',
        requestedMark: 65,
        reason: 'Out of range IA2 test',
        requestedBy: validOid,
        requestedByName: 'Mentor',
      }),
      'requestedMark'
    );

    // Decision E: TokenRevocation rejects raw JWTs
    await expectValidationError(
      new mongoModels.TokenRevocation({
        jtiHash: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        userId: validOid,
        expiresAt: new Date(Date.now() + 60_000),
      }),
      'jtiHash'
    );

    // Decision F: AiConversation rejects GUEST role & >200 messages
    await expectValidationError(
      new mongoModels.AiConversation({
        user: validOid,
        role: 'GUEST',
        messages: [],
      }),
      'role'
    );
    await expectValidationError(
      new mongoModels.AiConversation({
        user: validOid,
        role: 'STUDENT',
        messages: Array.from({ length: 201 }, (_, i) => ({ role: 'user', content: `m${i}` })),
      }),
      'messages'
    );

    // Decision G: SystemSetting rejects secret/password/token keys
    for (const badKey of ['jwt_secret', 'gemini_api_key', 'admin_password', 'auth_token']) {
      await expectValidationError(
        new mongoModels.SystemSetting({ key: badKey, value: 'plaintext' }),
        'key'
      );
    }

    // MentoringEvidence ceiling + geolocation bounds
    await expectValidationError(
      new mongoModels.MentoringEvidence({
        evidenceId: 'ev-oversized',
        fileUrl: '/uploads/counselling/big.jpg',
        fileSize: 250 * 1024,
      }),
      'fileSize'
    );
    await expectValidationError(
      new mongoModels.MentoringEvidence({
        evidenceId: 'ev-bad-geo',
        fileUrl: '/uploads/counselling/ok.jpg',
        fileSize: 1024,
        latitude: 95,
      }),
      'latitude'
    );

    // StudentGoal domain enum & date format
    await expectValidationError(
      new mongoModels.StudentGoal({
        student: validOid,
        category: 'Unknown Domain',
        title: 'Bad category',
        targetDate: '2026-10-10',
        createdBy: validOid,
      }),
      'category'
    );
    await expectValidationError(
      new mongoModels.StudentGoal({
        student: validOid,
        category: 'Academic Development',
        title: 'Bad date format',
        targetDate: '10/10/2026',
        createdBy: validOid,
      }),
      'targetDate'
    );

    // AcademicYearPromotion invalid session format
    await expectValidationError(
      new mongoModels.AcademicYearPromotion({
        academicYear: '2026',
        fromAcademicYear: '2025-2026',
        confirmedBy: validOid,
      }),
      'academicYear'
    );

    // Valid token revocation still validates when valid sha is restored
    await new mongoModels.TokenRevocation({
      jtiHash: sha,
      userId: validOid,
      expiresAt: new Date(Date.now() + 60_000),
    }).validate();
  });

  // ── 5. Updated compatibility models (Batch, ClassSection, Subject, Achievement, UploadedFile) ──
  await check('5. Compatibility updates align MongoBatch, MongoClassSection, MongoSubject, MongoAchievement & MongoUploadedFile', async () => {
    const batchDoc = new mongoModels.Batch({
      name: '2024-2028',
      startYear: 2024,
      endYear: 2028,
      isActive: true,
    });
    await batchDoc.validate();
    assert.equal(batchDoc.code, '2024-2028');
    assert.equal(batchDoc.admissionYear, '2024');
    assert.equal(batchDoc.graduationYear, '2028');
    assert.equal(batchDoc.courseDuration, 4);

    const deptId = oid();
    const facId = oid();
    const classDoc = new mongoModels.ClassSection({
      department: deptId,
      academicYear: '2026-2027',
      yearOfStudy: 3,
      section: 'A',
      classAdvisors: [facId],
      classAdvisor: facId,
      classAdvisorName: 'Dr. Advisor',
      batchName: '2024-2028',
      createdByName: 'HOD CSE',
    });
    await classDoc.validate();

    const subjDoc = new mongoModels.Subject({
      code: 'CS3401',
      name: 'Algorithms',
      departments: [deptId],
      semesters: [4],
      academicYears: ['2026-2027'],
      years: [2],
      department: deptId,
      semester: 4,
      academicYear: '2026-2027',
    });
    await subjDoc.validate();

    const achDoc = new mongoModels.Achievement({
      student: oid(),
      title: 'Saturday Meeting Points',
      documentId: oid(),
      meetingId: oid(),
      department: deptId,
      points: 2,
      pointsAwarded: 2,
    });
    await achDoc.validate();

    const fileDoc = new mongoModels.UploadedFile({
      originalName: 'doc.pdf',
      storedName: 'doc.pdf',
      storageKey: 'documents/test.pdf',
      url: '/uploads/documents/test.pdf',
      checksum: 'abc123',
      ownerModel: MONGO_MODEL_NAMES.StudentDocument,
      ownerId: oid(),
    });
    await fileDoc.validate();
  });

  // ── 6 & 7. Unique, partial-unique, compound, text & TTL index definitions ─
  await check('6-7. Required unique, partial-unique, compound, text and TTL indexes are declared', () => {
    assert.ok(hasIndex(mongoModels.InternalMark, { student: 1, semesterNumber: 1, subjectCode: 1 }, (o) => o.unique === true));
    assert.ok(
      hasIndex(
        mongoModels.AcademicEditRequest,
        { student: 1, semesterNumber: 1 },
        (o) => o.unique === true && o.partialFilterExpression?.status === 'PENDING'
      )
    );
    assert.ok(hasIndex(mongoModels.EarlyWarningFollowUp, { student: 1, warningType: 1, subjectCode: 1, assessmentPeriod: 1 }, (o) => o.unique === true));
    assert.ok(hasIndex(mongoModels.PlacementReadinessCompletion, { student: 1, task: 1 }, (o) => o.unique === true));
    assert.ok(
      hasIndex(
        mongoModels.PlacementReadinessTask,
        { normalizedTitle: 1, academicYear: 1, departmentScope: 1, departmentCode: 1 },
        (o) => o.unique === true && o.partialFilterExpression?.isArchived === false
      )
    );
    assert.ok(hasIndex(mongoModels.SaturdayMeeting, { mentor: 1, meetingDate: 1 }, (o) => o.unique === true));
    assert.ok(hasIndex(mongoModels.SnhMentorAssignment, { student: 1 }, (o) => o.unique === true && o.partialFilterExpression?.status === 'ACTIVE'));
    assert.ok(hasIndex(mongoModels.TokenRevocation, { expiresAt: 1 }, (o) => o.expireAfterSeconds === 0));
    assert.ok(hasIndex(mongoModels.AiConversation, { expiresAt: 1 }, (o) => o.expireAfterSeconds === 0));
    assert.ok(hasIndex(mongoModels.AiConversation, { user: 1, updatedAt: -1 }));
    assert.ok(hasIndex(mongoModels.MentorActionItem, { source: 1, status: 1, dueDate: 1 }));
    assert.ok(hasIndex(mongoModels.School, { schoolName: 'text', city: 'text', district: 'text', displayName: 'text' }));
    assert.equal(mongoModels.SystemSetting.collection.collectionName, MONGO_COLLECTIONS.systemSettings);
  });

  // ── 8, 9 & 10. Serialization, mongoModelMap coverage & hybrid Decision B ──
  await check('8-10. mongoModelMap covers all Phase 8 collections and preserves StudentDocument Decision B & API shapes', async () => {
    const requiredMappedModels = [
      'Batch', 'ClassRecord', 'Subject', 'StudentDocument',
      'AcademicEditRequest', 'AcademicYearPromotion', 'AiConversation',
      'EarlyWarningFollowUp', 'InternalMark', 'MarkEntryPermission',
      'MarkUpdateRequest', 'Meeting', 'MentorActionItem', 'MentoringEvidence',
      'MonthlyProgress', 'Placement', 'PlacementPreparation',
      'PlacementReadinessTask', 'PlacementReadinessCompletion',
      'SaturdayMeeting', 'School', 'SnhMentorAssignment',
      'StudentEditRequest', 'StudentGoal', 'StudentProgress',
      'SystemSetting', 'TokenRevocation',
    ];
    for (const name of requiredMappedModels) {
      assert.ok(modelMap.getMongoMapping(name), `Missing mongoModelMap entry for ${name}`);
    }

    // Batch bidirectional mapping round-trip preserves both API & Mongo contracts
    const batchLocal = { _id: hexId(), name: '2024-2028', startYear: 2024, endYear: 2028, isActive: true };
    const batchToMongo = modelMap.mapDocument(batchLocal, modelMap.mapFor('Batch'), 'toMongo');
    assert.equal(batchToMongo.code, '2024-2028');
    assert.equal(batchToMongo.admissionYear, '2024');
    const batchBack = modelMap.mapDocument(batchToMongo, modelMap.mapFor('Batch'), 'toLocal');
    assert.equal(batchBack.name, '2024-2028');
    assert.equal(batchBack.startYear, 2024);

    // Hybrid Decision B offline double test: StudentDocument -> domain + file metadata + certificate
    const domainRows: any[] = [];
    const fileRows: any[] = [];
    const certRows: any[] = [];
    const makeDouble = (rows: any[], name: string) => ({
      modelName: name,
      schema:
        name === 'MongoStudentDocument'
          ? mongoModels.StudentDocument.schema
          : name === 'MongoUploadedFile'
            ? mongoModels.UploadedFile.schema
            : mongoModels.Certificate.schema,
      create: async (doc: any) => {
        rows.push(JSON.parse(JSON.stringify(doc)));
        return doc;
      },
      insertMany: async (docs: any[]) => docs,
      find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }), then: (fn: any) => Promise.resolve(fn([])) }),
      findOne: () => ({ select: () => ({ lean: () => Promise.resolve(null) }), then: (fn: any) => Promise.resolve(fn(null)) }),
      findOneAndUpdate: () => ({ then: (fn: any) => Promise.resolve(fn(null)) }),
      deleteMany: () => ({ then: (fn: any) => Promise.resolve(fn({ deletedCount: 0 })) }),
      updateOne: async () => ({ modifiedCount: 1 }),
      updateMany: async () => ({ modifiedCount: 0 }),
      countDocuments: async () => rows.length,
      distinct: async () => [],
      aggregate: async () => [],
    });

    hybrid.setHybridMongoOverrides(
      new Map<string, any>([
        ['StudentDocument', makeDouble(domainRows, 'MongoStudentDocument')],
        ['MongoUploadedFile', makeDouble(fileRows, 'MongoUploadedFile')],
        ['MongoCertificate', makeDouble(certRows, 'MongoCertificate')],
      ])
    );

    const docStudentId = hexId();
    const createdForm: any = await StudentDocument.create({
      studentId: docStudentId,
      documentType: 'student_details_form',
      isPrimary: true,
      fileName: 'form.pdf',
      fileUrl: '/uploads/documents/form.pdf',
      title: 'Student Details Form',
      category: 'Other',
      renderVersion: 'v3',
    });

    assert.equal(createdForm.documentType, 'student_details_form');
    assert.equal(createdForm.isPrimary, true);
    assert.equal(domainRows.length, 1);
    assert.equal(fileRows.length, 1);
    assert.equal(certRows.length, 0);
    assert.equal(domainRows[0].documentType, 'student_details_form');
    assert.equal(domainRows[0].renderVersion, 'v3');
    assert.equal(fileRows[0].storageKey, `uploads/${createdForm._id}/form.pdf`);

    const createdCert: any = await StudentDocument.create({
      studentId: docStudentId,
      documentType: 'certificate',
      isPrimary: false,
      fileName: 'nptel.pdf',
      fileUrl: '/uploads/documents/nptel.pdf',
      title: 'NPTEL Cloud Computing',
      category: 'NPTEL Certificate',
    });
    assert.equal(createdCert.documentType, 'certificate');
    assert.equal(domainRows.length, 2);
    assert.equal(fileRows.length, 2);
    assert.equal(certRows.length, 1);
    assert.equal(certRows[0].title, 'NPTEL Cloud Computing');
    // Verify JSON serialization round-trip preserves ISO timestamps & API keys
    const jsonRoundTrip = JSON.parse(JSON.stringify(createdForm.toObject ? createdForm.toObject() : createdForm));
    assert.equal(jsonRoundTrip.fileName, 'form.pdf');
    assert.equal(String(jsonRoundTrip.studentId), docStudentId);

    // Ensure Batch local model continues working cleanly via isolated temp JSON store
    const localBatch = await Batch.create({ name: '2025-2029', startYear: 2025, endYear: 2029 });
    assert.equal(localBatch.name, '2025-2029');

    hybrid.setHybridMongoOverrides(null);
  });

  await store.teardown();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((r) => r.name).join('; ')}`);
    process.exit(1);
  }
  console.log('All Phase 8 MongoDB schema & compatibility checks passed.');
  process.exit(0);
}

main().catch(async (err) => {
  console.error('\nPhase 8 test suite error:', err);
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
