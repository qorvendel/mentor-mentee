import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  MONGO_ROLES,
  registerModel,
  type MongoRole,
} from '../common.js';

export interface IMongoAuditLog {
  actor?: Types.ObjectId;
  actorRole?: MongoRole;
  actorName?: string;
  action: string;
  entity: string;
  entityId?: Types.ObjectId;
  entityLabel?: string;
  targetUser?: Types.ObjectId;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  outcome: 'SUCCESS' | 'FAILURE';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  createdAt: Date;
  updatedAt: Date;
}

const AuditLogSchema = new Schema<IMongoAuditLog>(
  {
    actor: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    actorRole: { type: String, enum: MONGO_ROLES },
    actorName: { type: String, trim: true },
    action: { type: String, required: [true, 'Audit action is required'], trim: true },
    entity: { type: String, required: [true, 'Audited entity is required'], trim: true },
    entityId: { type: Schema.Types.ObjectId },
    entityLabel: { type: String, trim: true },
    targetUser: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    details: { type: Schema.Types.Mixed, default: () => ({}) },
    ipAddress: { type: String, trim: true },
    userAgent: { type: String, trim: true },
    outcome: { type: String, enum: ['SUCCESS', 'FAILURE'], default: 'SUCCESS' },
    severity: { type: String, enum: ['INFO', 'WARNING', 'CRITICAL'], default: 'INFO' },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.auditLogs }
);

AuditLogSchema.index({ actor: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });
AuditLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });
AuditLogSchema.index({ targetUser: 1, createdAt: -1 });
AuditLogSchema.index({ createdAt: -1 });

export const MongoAuditLog = registerModel<IMongoAuditLog>(
  mongoose,
  MONGO_MODEL_NAMES.AuditLog,
  AuditLogSchema
);
