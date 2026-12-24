/**
 * ============================================================================
 * PHASE 5 — MONGO FIELD MAPPING
 * ============================================================================
 *
 * The active controllers and APIs speak the local model's field names. The
 * prepared Mongoose schemas use canonical MongoDB names and ObjectId refs.
 * This module is the single translation layer between the two. It keeps every
 * existing request/response shape unchanged while MongoDB stores documents in
 * its own canonical form.
 *
 * Rules are deliberately explicit: no field is silently renamed without a
 * matching inverse rule, so a document written to MongoDB can be read back in
 * exactly the shape the existing frontend expects.
 */

import { MongoUploadedFile } from '../mongodb/models/UploadedFile.model.js';
import { MongoCertificate } from '../mongodb/models/Certificate.model.js';

/** Minimal Mongoose-compatible surface needed by secondary write targets. */
export interface SecondaryMongoModel {
  modelName: string;
  schema?: any;
  create(input: any, options?: any): Promise<any>;
  updateOne(filter: any, update: any, options?: any): Promise<any>;
  deleteMany(filter: any, options?: any): any;
}

export interface FieldRule {
  /** local path -> MongoDB path */
  toMongo?: Record<string, string>;
  /** MongoDB path -> local path (inverse of toMongo) */
  toLocal?: Record<string, string>;
  /** Transform a value when writing to MongoDB. */
  transformToMongo?: Record<string, (value: any, document: any) => any>;
  /** Transform a value when reading from MongoDB. */
  transformToLocal?: Record<string, (value: any, document: any) => any>;
  /** Local fields intentionally not mirrored into this MongoDB model. */
  dropOnMongo?: string[];
  /** MongoDB fields intentionally not projected back into the local shape. */
  dropOnLocal?: string[];
  /** Canonical values supplied when the local document has no equivalent. */
  defaultsOnMongo?: Record<string, any | ((document: any) => any)>;
  /** Back-fill local-only defaults when a canonical Mongo row is read back. */
  defaultsOnLocal?: Record<string, any | ((document: any) => any)>;
}

export interface SecondaryTarget {
  name: string;
  model: SecondaryMongoModel;
  fields: FieldRule;
  /** Optional guard so one local row can feed more than one domain collection. */
  when?: (localDocument: any) => boolean;
}

export interface MongoMapping {
  fields: FieldRule;
  secondary?: SecondaryTarget[];
}

type Direction = 'toMongo' | 'toLocal';

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function mapKeys(value: any, names: Record<string, string> | undefined): any {
  if (!names || !isPlainObject(value)) return value;
  const out: Record<string, any> = {};
  for (const [key, child] of Object.entries(value)) {
    const target = names[key] ?? key;
    out[target] = child;
  }
  return out;
}

function renamePath(path: string, names: Record<string, string> | undefined): string {
  if (!names) return path;
  const index = path.indexOf('.');
  if (index === -1) return names[path] ?? path;
  const head = path.slice(0, index);
  const tail = path.slice(index + 1);
  const renamedHead = names[head] ?? head;
  return `${renamedHead}.${tail}`;
}

function transformValue(value: any, path: string, transforms: FieldRule['transformToMongo'], document: any): any {
  if (!transforms) return value;
  const transform = transforms[path];
  return typeof transform === 'function' ? transform(value, document) : value;
}

/** Map a document (or projection) in either direction, preserving unknown paths. */
export function mapDocument(input: any, rule: FieldRule, direction: Direction): any {
  if (!isPlainObject(input)) return input;
  const names = direction === 'toMongo' ? rule.toMongo : rule.toLocal;
  const transforms = direction === 'toMongo' ? rule.transformToMongo : rule.transformToLocal;
  const dropped = direction === 'toMongo' ? rule.dropOnMongo : rule.dropOnLocal;
  const dropSet = new Set(dropped ?? []);

  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(input)) {
    const target = names?.[key] ?? key;
    // Drop by the *destination* path: a local alias such as `studentId` may be
    // deliberately renamed into the canonical `student` field and must survive.
    if (dropSet.has(target)) continue;
    // Rules may be declared by the source field (toMongo) or by the field the
    // caller expects after translation (toLocal). Accept both so date/status
    // transforms keep working in either direction.
    const transform = transforms?.[key] ?? transforms?.[target];
    out[target] = typeof transform === 'function' ? transform(value, input) : value;
  }

  const defaults = direction === 'toMongo' ? rule.defaultsOnMongo : rule.defaultsOnLocal;
  if (defaults) {
    for (const [key, defaultValue] of Object.entries(defaults)) {
      if (out[key] === undefined || out[key] === null || out[key] === '') {
        out[key] = typeof defaultValue === 'function' ? defaultValue(input) : defaultValue;
      }
    }
  }
  return out;
}

/** Map a query filter, including dotted paths and logical/operator clauses. */
export function mapFilter(input: any, rule: FieldRule, direction: Direction): any {
  if (!isPlainObject(input)) return input ?? {};
  const names = direction === 'toMongo' ? rule.toMongo : rule.toLocal;
  const transforms = direction === 'toMongo' ? rule.transformToMongo : rule.transformToLocal;
  const out: Record<string, any> = {};

  for (const [key, value] of Object.entries(input)) {
    if (key === '$or' || key === '$and' || key === '$nor') {
      out[key] = Array.isArray(value)
        ? value.map((clause: any) => mapFilter(clause, rule, direction))
        : value;
      continue;
    }
    if (key === '$not') {
      out[key] = mapFilter(value, rule, direction);
      continue;
    }
    if (key.startsWith('$')) {
      out[key] = value;
      continue;
    }

    const target = renamePath(key, names);
    if (isPlainObject(value) && Object.keys(value).length > 0 && Object.keys(value).every((k) => k.startsWith('$'))) {
      const operatorValue: Record<string, any> = {};
      for (const [operator, operand] of Object.entries(value)) {
        if (operator === '$elemMatch') {
          operatorValue[operator] = mapFilter(operand, rule, direction);
        } else if (operator === '$not') {
          operatorValue[operator] = mapFilter(operand, rule, direction);
        } else if (operator === '$options' || operator === '$exists' || operator === '$size' || operator === '$type') {
          operatorValue[operator] = operand;
        } else if (Array.isArray(operand)) {
          operatorValue[operator] = operand.map((item) => transformValue(item, key, transforms, input));
        } else {
          operatorValue[operator] = transformValue(operand, key, transforms, input);
        }
      }
      out[target] = operatorValue;
    } else if (Array.isArray(value)) {
      out[target] = value.map((item) => transformValue(item, key, transforms, input));
    } else {
      out[target] = transformValue(value, key, transforms, input);
    }
  }
  return out;
}

const UPDATE_OPERATORS = new Set(['$set', '$unset', '$inc', '$push', '$addToSet', '$pull', '$setOnInsert', '$min', '$max', '$mul']);

/** Map an update document, including update operators. */
export function mapUpdate(input: any, rule: FieldRule, direction: Direction): any {
  if (!isPlainObject(input)) return {};
  const names = direction === 'toMongo' ? rule.toMongo : rule.toLocal;
  const transforms = direction === 'toMongo' ? rule.transformToMongo : rule.transformToLocal;
  const out: Record<string, any> = {};
  const isOperatorUpdate = Object.keys(input).some((key) => UPDATE_OPERATORS.has(key));

  for (const [key, value] of Object.entries(input)) {
    if (UPDATE_OPERATORS.has(key)) {
      const mapped: Record<string, any> = {};
      for (const [path, child] of Object.entries(isPlainObject(value) ? value : {})) {
        const target = key === '$unset' || key === '$inc' ? path : renamePath(path, names);
        mapped[target] = key === '$unset' || key === '$inc' ? child : transformValue(child, path, transforms, input);
      }
      out[key] = mapped;
      continue;
    }
    if (isOperatorUpdate) continue;
    if (key === '_id') {
      out[key] = value;
      continue;
    }
    const target = renamePath(key, names);
    out[target] = transformValue(value, key, transforms, input);
  }
  return out;
}

/** Translate aggregation stage field names so reports read canonical Mongo paths. */
export function mapPipeline(input: any[], rule: FieldRule, direction: Direction): any[] {
  if (!Array.isArray(input)) return [];
  const names = direction === 'toMongo' ? rule.toMongo : rule.toLocal;
  const stages = new Set(['$match', '$group', '$project', '$sort', '$unwind', '$addFields', '$replaceRoot']);

  return input.map((stage) => {
    if (!isPlainObject(stage)) return stage;
    const out: Record<string, any> = {};
    for (const [operator, value] of Object.entries(stage)) {
      if (!stages.has(operator) || !isPlainObject(value)) {
        out[operator] = value;
        continue;
      }
      const mapped: Record<string, any> = {};
      for (const [key, expression] of Object.entries(value)) {
        const target = key.startsWith('$') ? key : renamePath(key, names);
        mapped[target] = translateExpression(expression, names);
      }
      out[operator] = mapped;
    }
    return out;
  });
}

function translateExpression(expression: any, names: Record<string, string> | undefined): any {
  if (typeof expression === 'string' && expression.startsWith('$')) {
    return `$${renamePath(expression.slice(1), names)}`;
  }
  if (Array.isArray(expression)) return expression.map((item) => translateExpression(item, names));
  if (isPlainObject(expression)) {
    const out: Record<string, any> = {};
    for (const [key, child] of Object.entries(expression)) out[key] = translateExpression(child, names);
    return out;
  }
  return expression;
}

/** Map a Mongo result row back to the local API shape (group keys included). */
export function mapResultRow(row: any, rule: FieldRule): any {
  if (!isPlainObject(row)) return row;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === '_id') {
      out._id = isPlainObject(value) ? mapDocument(value, rule, 'toLocal') : value;
      continue;
    }
    // Aggregation aliases are usually plain metric names, but a projected
    // canonical field (e.g. `recipient`) must come back under its local name.
    const localKey = renamePath(key, rule.toLocal);
    const transform = rule.transformToLocal?.[key] ?? rule.transformToLocal?.[localKey];
    out[localKey] = typeof transform === 'function' ? transform(value, row) : value;
  }
  return out;
}

/* --------------------------------------------------------------------------
 * Value helpers
 * ------------------------------------------------------------------------ */

const idString = (value: any): string | undefined => {
  if (value === null || value === undefined || value === '') return undefined;
  return String(value && typeof value === 'object' && 'toString' in value ? value.toString() : value);
};

const evidenceIds = (value: any): any[] =>
  (Array.isArray(value) ? value : [])
    .map((item: any) => idString(isPlainObject(item) ? item.evidenceId ?? item.id ?? item._id : item))
    .filter((item): item is string => Boolean(item));

const evidenceRefs = (value: any): any[] =>
  (Array.isArray(value) ? value : []).map((item: any) => ({
    evidenceId: idString(item),
    addedAt: '',
    addedBy: '',
  }));

const counsellingStatusToMongo = (value: any): string => {
  const status = String(value ?? '').toLowerCase();
  if (status.includes('progress')) return 'IN_PROGRESS';
  if (status.includes('open') || status.includes('pending')) return 'OPEN';
  return 'RESOLVED';
};

const counsellingStatusToLocal = (value: any): string => {
  if (value === 'IN_PROGRESS') return 'In Progress';
  if (value === 'OPEN') return 'Open';
  return 'Completed';
};

const achievementStatusToMongo = (value: any): string => {
  const status = String(value ?? '').toLowerCase();
  if (status.includes('approv') || status === 'verified') return 'VERIFIED';
  if (status.includes('reject')) return 'REJECTED';
  return 'PENDING';
};

const achievementStatusToLocal = (value: any): string => {
  if (value === 'VERIFIED') return 'Approved';
  if (value === 'REJECTED') return 'Rejected';
  return 'Pending';
};

const dateOnly = (value: any): string | undefined => {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
};

/* --------------------------------------------------------------------------
 * Per-model rules
 * ------------------------------------------------------------------------ */

const counsellingFields: FieldRule = {
  toMongo: {
    student: 'student',
    studentId: 'student',
    mentor: 'mentor',
    mentorId: 'mentor',
    departmentId: 'department',
    date: 'sessionDate',
    concernReason: 'reason',
    discussionObservation: 'observations',
    challengeObserved: 'summary',
    correctiveAction: 'advice',
    evidence: 'attachments',
    attachments: 'attachments',
  },
  toLocal: {
    student: 'studentId',
    mentor: 'mentorId',
    department: 'departmentId',
    sessionDate: 'date',
    reason: 'concernReason',
    observations: 'discussionObservation',
    summary: 'challengeObserved',
    advice: 'correctiveAction',
    attachments: 'evidence',
  },
  transformToMongo: {
    attachments: evidenceIds,
    evidence: evidenceIds,
    status: counsellingStatusToMongo,
    followUpDate: (value) => (value ? value : undefined),
  },
  transformToLocal: {
    evidence: evidenceRefs,
    attachments: evidenceRefs,
    status: counsellingStatusToLocal,
    date: dateOnly,
    sessionDate: dateOnly,
    followUpDate: dateOnly,
  },
  defaultsOnMongo: {
    department: (doc: any) => doc.departmentId ?? doc.department ?? undefined,
    student: (doc: any) => doc.studentId ?? doc.student ?? undefined,
    mentor: (doc: any) => doc.mentorId ?? doc.mentor ?? undefined,
    sessionDate: (doc: any) => doc.date ?? doc.sessionDate ?? new Date().toISOString().slice(0, 10),
    reason: (doc: any) => doc.concernReason ?? doc.category ?? 'General mentoring discussion',
    summary: (doc: any) => doc.challengeObserved ?? doc.discussionObservation ?? '',
    mode: (doc: any) => doc.mode ?? 'IN_PERSON',
    riskLevel: (doc: any) => doc.riskLevel ?? 'LOW',
    followUpRequired: (doc: any) => Boolean(doc.followUpRequired || doc.followUpDate),
    status: (doc: any) => counsellingStatusToMongo(doc.status ?? 'Completed'),
  },
  defaultsOnLocal: {
    student: (doc: any) => doc.student ?? doc.studentId,
    studentId: (doc: any) => doc.student ?? doc.studentId,
    mentor: (doc: any) => doc.mentor ?? doc.mentorId,
    mentorId: (doc: any) => doc.mentor ?? doc.mentorId,
    departmentId: (doc: any) => doc.department ?? doc.departmentId,
    date: (doc: any) => dateOnly(doc.sessionDate ?? doc.date),
    sessionDate: (doc: any) => dateOnly(doc.sessionDate ?? doc.date),
    categories: () => ['Academic Development'],
    category: () => 'Academic Development',
    discussionWith: () => [],
    recordKind: () => 'INDIVIDUAL',
    skillNeedingImprovement: () => '',
    actionPlan: () => '',
    expectedImprovement: () => '',
    studentFeedback: () => 'Acknowledged',
    mentorRemarks: () => '',
    status: (doc: any) => counsellingStatusToLocal(doc.status ?? 'RESOLVED'),
    aiGenerated: () => false,
    studentAcknowledgementStatus: () => 'ACKNOWLEDGED',
    mentorSignatureStatus: () => 'SIGNED',
    evidence: (doc: any) => evidenceRefs(doc.attachments ?? doc.evidence),
  },
  dropOnMongo: [
    'studentId', 'mentorId', 'departmentId', 'departmentCode', 'academicYear',
    'categories', 'category', 'discussionWith', 'recordKind', 'skillNeedingImprovement',
    'actionPlan', 'expectedImprovement', 'studentFeedback', 'mentorRemarks',
    'evidenceGroupId', 'aiGenerated', 'studentAcknowledgementStatus',
    'mentorSignatureStatus', 'createdAt', 'updatedAt',
  ],
};

const academicFields: FieldRule = {
  toMongo: { departmentId: 'department' },
  toLocal: { department: 'departmentId' },
  defaultsOnMongo: {
    academicYear: (doc: any) => doc.academicYear ?? '2026-2027',
  },
};

const monthlyAttendanceFields: FieldRule = {
  // The canonical Mongo model now mirrors the active monthly ledger exactly.
  // Keeping the rule explicit documents that no aggregate field is discarded.
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    studentName: (doc: any) => doc.studentName ?? '',
    academicYear: (doc: any) => doc.academicYear ?? '',
    isLowAttendance: (doc: any) => Boolean(doc.isLowAttendance),
  },
};

const studentDocumentFileFields: FieldRule = {
  toMongo: {
    fileName: 'originalName',
    fileUrl: 'url',
    fileType: 'mimeType',
    fileSize: 'size',
    contentHash: 'checksum',
    uploadedBy: 'uploadedBy',
    studentId: 'ownerId',
  },
  toLocal: {
    originalName: 'fileName',
    url: 'fileUrl',
    mimeType: 'fileType',
    size: 'fileSize',
    checksum: 'contentHash',
    ownerId: 'studentId',
  },
  transformToMongo: {
    storageKey: (value, doc) => value ?? (idString(doc._id) ? `uploads/${String(doc._id)}/${doc.fileName ?? 'file'}` : undefined),
    originalName: (value, doc) => value ?? doc.fileName,
    storedName: (value, doc) => value ?? doc.fileName,
    url: (value, doc) => value ?? doc.fileUrl,
    mimeType: (value, doc) => value ?? doc.fileType ?? 'application/octet-stream',
    size: (value, doc) => value ?? doc.fileSize ?? 0,
    checksum: (value, doc) => value ?? doc.contentHash ?? '',
    ownerModel: () => 'MongoStudent',
  },
  defaultsOnMongo: {
    storageProvider: 'LOCAL',
    storageKey: (doc: any) => `uploads/${String(doc._id)}/${doc.fileName ?? 'file'}`,
    originalName: (doc: any) => doc.fileName ?? 'document',
    storedName: (doc: any) => doc.fileName ?? 'document',
    url: (doc: any) => doc.fileUrl ?? '',
    mimeType: (doc: any) => doc.fileType ?? 'application/octet-stream',
    size: (doc: any) => doc.fileSize ?? 0,
    checksum: (doc: any) => doc.contentHash ?? '',
    ownerModel: 'MongoStudent',
    ownerId: (doc: any) => doc.studentId ?? doc.ownerId ?? undefined,
  },
  dropOnMongo: [
    'title', 'category', 'eventName', 'organizer', 'eventDate', 'description',
    'documentType', 'isPrimary', 'watermarkedFileUrl', 'watermarkStatus',
    'watermarkText', 'watermarkAppliedAt', 'renderVersion', 'verificationStatus',
    'rejectionReason', 'rejectedBy', 'rejectedDate', 'departmentId',
    'departmentCode', 'academicYear', 'uploadedAt',
  ],
};

const certificateFields: FieldRule = {
  toMongo: {
    studentId: 'student',
    eventDate: 'issuedOn',
    issuedOrganization: 'issuingOrganization',
  },
  toLocal: {
    student: 'studentId',
    issuedOn: 'eventDate',
    issuingOrganization: 'issuedOrganization',
  },
  transformToMongo: {
    verificationStatus: (value, doc) => {
      if (value === 'Approved' || value === 'Verified' || doc.verificationStatus === 'Approved') return 'VERIFIED';
      if (value === 'Rejected' || doc.verificationStatus === 'Rejected') return 'REJECTED';
      return 'PENDING';
    },
    document: (value, doc) => value ?? doc._id ?? doc.documentId,
  },
  transformToLocal: {
    verificationStatus: (value) => (value === 'VERIFIED' ? 'Approved' : value === 'REJECTED' ? 'Rejected' : 'Pending'),
    issuedOn: dateOnly,
  },
  defaultsOnMongo: {
    student: (doc: any) => doc.studentId ?? doc.student,
    title: (doc: any) => doc.activityName ?? doc.title ?? doc.fileName ?? 'Certificate',
    category: (doc: any) => doc.category ?? 'Other',
    issuingOrganization: (doc: any) => doc.issuedOrganization ?? doc.organization ?? doc.organizer ?? '',
    description: (doc: any) => doc.description ?? '',
    issuedOn: (doc: any) =>
      doc.eventDate ?? doc.date ?? doc.issuedOn ?? doc.uploadedAt ?? doc.createdAt ?? new Date().toISOString(),
    skills: () => [],
    verificationStatus: (doc: any) => achievementStatusToMongo(doc.verificationStatus ?? doc.status),
    document: (doc: any) => doc.document ?? doc.documentId ?? doc._id,
  },
  dropOnMongo: [
    'fileUrl', 'fileName', 'fileType', 'fileSize', 'contentHash', 'isPrimary',
    'documentType', 'watermarkedFileUrl', 'watermarkStatus', 'watermarkText',
    'watermarkAppliedAt', 'renderVersion', 'rejectionReason', 'rejectedBy',
    'rejectedDate', 'departmentId', 'departmentCode', 'academicYear',
  ],
};

const achievementFields: FieldRule = {
  toMongo: {
    eventDate: 'achievedOn',
    documentId: 'evidence',
    verificationStatus: 'verificationStatus',
  },
  toLocal: {
    achievedOn: 'eventDate',
    evidence: 'documentId',
  },
  transformToMongo: {
    verificationStatus: achievementStatusToMongo,
    evidence: (value, doc) => {
      const direct = idString(value);
      if (direct) return [direct];
      return evidenceIds(doc.evidence ?? (doc.documentId ? [doc.documentId] : []));
    },
  },
  transformToLocal: {
    verificationStatus: achievementStatusToLocal,
    documentId: (value) => (Array.isArray(value) ? idString(value[0]) : idString(value)),
    eventDate: dateOnly,
    achievedOn: dateOnly,
  },
  defaultsOnMongo: {
    achievedOn: (doc: any) => doc.eventDate ?? doc.createdAt ?? new Date().toISOString(),
    category: (doc: any) => doc.category ?? 'Other',
    level: (doc: any) => doc.level ?? 'COLLEGE',
    verificationStatus: (doc: any) => achievementStatusToMongo(doc.verificationStatus ?? doc.verified),
    evidence: (doc: any) => evidenceIds(doc.documentId ? [doc.documentId] : doc.evidence),
  },
};

const notificationFields: FieldRule = {
  toMongo: { user: 'recipient' },
  toLocal: { recipient: 'user' },
};

const resetRequestFields: FieldRule = {
  toMongo: { studentId: 'student' },
  toLocal: { student: 'studentId' },
  transformToMongo: {
    processedByRole: (value, doc) => (doc.status === 'PENDING' ? undefined : 'ADMIN'),
  },
  defaultsOnMongo: {
    studentUser: (doc: any) => doc.studentUser ?? undefined,
    requestedAt: (doc: any) => doc.requestedAt ?? new Date().toISOString(),
    status: (doc: any) => doc.status ?? 'PENDING',
    temporaryPasswordIssued: (doc: any) => doc.temporaryPasswordIssued ?? false,
    forcePasswordChange: (doc: any) => doc.forcePasswordChange ?? true,
  },
};

const resetHistoryFields: FieldRule = {
  toMongo: { studentId: 'student', requestId: 'request' },
  toLocal: { student: 'studentId', request: 'requestId' },
  defaultsOnMongo: {
    student: (doc: any) => doc.studentId ?? doc.student,
    request: (doc: any) => doc.requestId ?? doc.request,
    requestedAt: (doc: any) => doc.requestedAt ?? new Date().toISOString(),
    action: (doc: any) => doc.action ?? 'REQUESTED',
    status: (doc: any) => doc.status ?? 'PENDING',
    actorRole: (doc: any) => doc.actorRole ?? 'STUDENT',
    temporaryPasswordDelivered: (doc: any) => doc.temporaryPasswordDelivered ?? false,
    forcePasswordChangeAtNextLogin: (doc: any) => doc.forcePasswordChangeAtNextLogin ?? false,
  },
  defaultsOnLocal: {
    studentId: (doc: any) => doc.student ?? doc.studentId,
    requestId: (doc: any) => doc.request ?? doc.requestId,
  },
};

const auditLogFields: FieldRule = {
  toMongo: {
    user: 'actor',
    role: 'actorRole',
    userName: 'actorName',
  },
  toLocal: {
    actor: 'user',
    actorRole: 'role',
    actorName: 'userName',
  },
  transformToMongo: {
    entityId: (value: any) => (/^[0-9a-f]{24}$/i.test(String(value || '')) ? String(value) : undefined),
  },
  defaultsOnMongo: {
    entityLabel: (doc: any) =>
      doc.entityLabel ??
      (doc.entityId && !/^[0-9a-f]{24}$/i.test(String(doc.entityId)) ? String(doc.entityId) : undefined),
    outcome: (doc: any) => doc.outcome ?? 'SUCCESS',
    severity: (doc: any) => doc.severity ?? 'INFO',
  },
};

const announcementFields: FieldRule = { toMongo: {}, toLocal: {} };

const uploadedFileMetadataFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    storageProvider: (doc: any) => doc.storageProvider ?? 'LOCAL',
    mimeType: (doc: any) => doc.mimeType ?? 'application/octet-stream',
    size: (doc: any) => doc.size ?? 0,
    checksum: (doc: any) => doc.checksum ?? '',
    isPublic: (doc: any) => doc.isPublic ?? false,
    status: (doc: any) => doc.status ?? 'ACTIVE',
  },
};

const studentDocumentDomainFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    uploadedFile: (doc: any) => doc.uploadedFile ?? doc._id,
    documentType: (doc: any) => doc.documentType ?? 'certificate',
    isPrimary: (doc: any) => Boolean(doc.isPrimary),
    category: (doc: any) => doc.category ?? 'Other',
    verificationStatus: (doc: any) => doc.verificationStatus ?? 'Pending',
  },
};

const identityFieldsRule: FieldRule = { toMongo: {}, toLocal: {} };

const batchFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    code: (doc: any) => doc.code ?? doc.name,
    label: (doc: any) => doc.label ?? doc.name,
    admissionYear: (doc: any) => doc.admissionYear ?? (doc.startYear != null ? String(doc.startYear) : undefined),
    graduationYear: (doc: any) => doc.graduationYear ?? (doc.endYear != null ? String(doc.endYear) : undefined),
    courseDuration: (doc: any) =>
      doc.courseDuration ??
      (typeof doc.startYear === 'number' && typeof doc.endYear === 'number'
        ? Math.max(1, Math.min(8, doc.endYear - doc.startYear))
        : 4),
  },
  defaultsOnLocal: {
    name: (doc: any) => doc.name ?? doc.code,
    startYear: (doc: any) => doc.startYear ?? (doc.admissionYear ? Number(doc.admissionYear) : undefined),
    endYear: (doc: any) => doc.endYear ?? (doc.graduationYear ? Number(doc.graduationYear) : undefined),
  },
};

const classRecordFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    classAdvisors: (doc: any) =>
      Array.isArray(doc.classAdvisors) && doc.classAdvisors.length > 0
        ? doc.classAdvisors
        : doc.classAdvisor
          ? [doc.classAdvisor]
          : [],
    classAdvisorNames: (doc: any) =>
      Array.isArray(doc.classAdvisorNames) && doc.classAdvisorNames.length > 0
        ? doc.classAdvisorNames
        : doc.classAdvisorName
          ? [doc.classAdvisorName]
          : [],
  },
  defaultsOnLocal: {
    classAdvisor: (doc: any) => doc.classAdvisor ?? (Array.isArray(doc.classAdvisors) ? doc.classAdvisors[0] ?? null : null),
    classAdvisorName: (doc: any) =>
      doc.classAdvisorName ?? (Array.isArray(doc.classAdvisorNames) ? doc.classAdvisorNames[0] ?? '' : ''),
  },
};

const subjectFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    departments: (doc: any) => (Array.isArray(doc.departments) && doc.departments.length ? doc.departments : doc.department ? [doc.department] : []),
    semesters: (doc: any) => (Array.isArray(doc.semesters) && doc.semesters.length ? doc.semesters : doc.semester != null ? [doc.semester] : []),
    academicYears: (doc: any) => (Array.isArray(doc.academicYears) && doc.academicYears.length ? doc.academicYears : doc.academicYear ? [doc.academicYear] : []),
  },
};

const meetingFields: FieldRule = {
  toMongo: {},
  toLocal: {},
  defaultsOnMongo: {
    meetingType: (doc: any) => doc.meetingType ?? 'INDIVIDUAL',
  },
};

export const mongoModelMaps: Record<string, MongoMapping> = {
  CounsellingRecord: { fields: counsellingFields },
  AcademicRecord: { fields: academicFields },
  MonthlyAttendance: { fields: monthlyAttendanceFields },
  StudentDocument: {
    // Primary target is domain MongoStudentDocument; secondary targets sync physical file
    // metadata (MongoUploadedFile) and unified verified certificates (MongoCertificate).
    fields: studentDocumentDomainFields,
    secondary: [
      {
        name: 'MongoUploadedFile',
        model: MongoUploadedFile as unknown as SecondaryMongoModel,
        fields: studentDocumentFileFields,
        when: (doc) => Boolean(doc?.fileUrl),
      },
      {
        name: 'MongoCertificate',
        model: MongoCertificate as unknown as SecondaryMongoModel,
        fields: certificateFields,
        when: (doc) => String(doc.documentType ?? 'certificate') === 'certificate',
      },
    ],
  },
  Achievement: { fields: achievementFields },
  Notification: { fields: notificationFields },
  PasswordResetRequest: { fields: resetRequestFields },
  PasswordResetHistory: { fields: resetHistoryFields },
  AuditLog: { fields: auditLogFields },
  Announcement: { fields: announcementFields },
  Certificate: { fields: certificateFields },
  UploadedFileMetadata: { fields: uploadedFileMetadataFields },
  UploadedFile: { fields: uploadedFileMetadataFields },
  Batch: { fields: batchFields },
  ClassRecord: { fields: classRecordFields },
  Subject: { fields: subjectFields },
  AcademicEditRequest: { fields: identityFieldsRule },
  AcademicYearPromotion: { fields: identityFieldsRule },
  AiConversation: { fields: identityFieldsRule },
  EarlyWarningFollowUp: { fields: identityFieldsRule },
  InternalMark: { fields: identityFieldsRule },
  MarkEntryPermission: { fields: identityFieldsRule },
  MarkUpdateRequest: { fields: identityFieldsRule },
  Meeting: { fields: meetingFields },
  MentorActionItem: { fields: identityFieldsRule },
  MentoringEvidence: { fields: identityFieldsRule },
  MonthlyProgress: { fields: identityFieldsRule },
  Placement: { fields: identityFieldsRule },
  PlacementPreparation: { fields: identityFieldsRule },
  PlacementReadinessTask: { fields: identityFieldsRule },
  PlacementReadinessCompletion: { fields: identityFieldsRule },
  SaturdayMeeting: { fields: identityFieldsRule },
  School: { fields: identityFieldsRule },
  SnhMentorAssignment: { fields: identityFieldsRule },
  StudentEditRequest: { fields: identityFieldsRule },
  StudentGoal: { fields: identityFieldsRule },
  StudentProgress: { fields: identityFieldsRule },
  SystemSetting: { fields: identityFieldsRule },
  TokenRevocation: { fields: identityFieldsRule },
};

export function getMongoMapping(name: string): MongoMapping | undefined {
  return mongoModelMaps[name];
}

export function mapFor(name: string): FieldRule {
  return mongoModelMaps[name]?.fields ?? {};
}

export { mapKeys };
