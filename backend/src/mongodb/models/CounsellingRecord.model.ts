import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoCounsellingRecord {
  student: Types.ObjectId;
  mentor: Types.ObjectId;
  assignment?: Types.ObjectId;
  department: Types.ObjectId;
  sessionDate: Date;
  mode: 'IN_PERSON' | 'ONLINE' | 'PHONE' | string;
  reason: string;
  summary: string;
  observations?: string;
  advice?: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  followUpRequired: boolean;
  followUpDate?: Date;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  attachments: Types.ObjectId[];
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CounsellingRecordSchema = new Schema<IMongoCounsellingRecord>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    mentor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Faculty,
      required: [true, 'Mentor is required'],
    },
    assignment: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.MentorAssignment },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: true,
    },
    sessionDate: { type: Date, required: true, default: Date.now },
    mode: { type: String, default: 'IN_PERSON' },
    reason: { type: String, required: [true, 'Reason is required'], trim: true },
    summary: { type: String, required: [true, 'Summary is required'], trim: true },
    observations: { type: String, trim: true },
    advice: { type: String, trim: true },
    riskLevel: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'LOW' },
    followUpRequired: { type: Boolean, default: false },
    followUpDate: { type: Date },
    status: { type: String, enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'], default: 'OPEN' },
    attachments: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile }],
      default: () => [],
    },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.counsellingRecords }
);

CounsellingRecordSchema.index({ student: 1, sessionDate: -1 });
CounsellingRecordSchema.index({ mentor: 1, sessionDate: -1 });
CounsellingRecordSchema.index({ status: 1, followUpDate: 1 });
CounsellingRecordSchema.index({ department: 1 });

export const MongoCounsellingRecord = registerModel<IMongoCounsellingRecord>(
  mongoose,
  MONGO_MODEL_NAMES.CounsellingRecord,
  CounsellingRecordSchema
);
