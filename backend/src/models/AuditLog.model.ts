import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoAuditLog } from '../mongodb/models/AuditLog.model.js';

export interface IAuditLog extends LocalDocument {
  user?: LocalId;
  userName?: string;
  role?: string;
  action: string;
  entity: string;
  entityId?: string;
  details?: any;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    user: {
      type: 'ObjectId',
      ref: 'User',
      index: true,
    },
    userName: {
      type: String,
    },
    role: {
      type: String,
    },
    action: {
      type: String,
      required: true,
      index: true,
    },
    entity: {
      type: String,
      required: true,
      index: true,
    },
    entityId: {
      type: String,
    },
    details: {
      type: 'Mixed',
    },
    ipAddress: {
      type: String,
    },
    userAgent: {
      type: String,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

// Index
AuditLogSchema.index({ createdAt: -1 });

/** Local store stays first writer; MongoAuditLog receives opt-in write-through. */
export const AuditLog = defineHybridModel<IAuditLog>(
  'AuditLog',
  defineModel<IAuditLog>('AuditLog', AuditLogSchema),
  MongoAuditLog
);
