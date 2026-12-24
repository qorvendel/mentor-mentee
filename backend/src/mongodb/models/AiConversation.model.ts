import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_AI_CONVERSATION_ROLES = [
  'ADMIN',
  'PRINCIPAL',
  'DIRECTOR',
  'HOD',
  'FACULTY',
  'STUDENT',
] as const;
export type MongoAiConversationRole = (typeof MONGO_AI_CONVERSATION_ROLES)[number];

export const MAX_AI_MESSAGES_PER_CONVERSATION = 200;

export interface IMongoAiMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: Date;
}

/**
 * Architectural Decision F: Persistent AI chat history scoped strictly to its
 * owning authenticated user (GUEST is excluded). Grounded role-context prompts
 * are assembled ephemerally per request and never stored here.
 */
export interface IMongoAiConversation {
  user: Types.ObjectId;
  role: MongoAiConversationRole;
  title: string;
  messages: IMongoAiMessage[];
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AiMessageSchema = new Schema<IMongoAiMessage>(
  {
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: [true, 'Message role is required'],
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      maxlength: 16000,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const AiConversationSchema = new Schema<IMongoAiConversation>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Owning user is required'],
      index: true,
    },
    role: {
      type: String,
      enum: {
        values: MONGO_AI_CONVERSATION_ROLES,
        message: '{VALUE} is not permitted for AI conversations',
      },
      required: [true, 'User role is required'],
    },
    title: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'New conversation',
    },
    messages: {
      type: [AiMessageSchema],
      default: () => [],
      validate: {
        validator: (value: IMongoAiMessage[]) =>
          !Array.isArray(value) || value.length <= MAX_AI_MESSAGES_PER_CONVERSATION,
        message: `Conversation cannot exceed ${MAX_AI_MESSAGES_PER_CONVERSATION} messages`,
      },
    },
    expiresAt: { type: Date, default: null },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.aiConversations }
);

AiConversationSchema.index({ user: 1, updatedAt: -1 });
AiConversationSchema.index({ role: 1, updatedAt: -1 });
AiConversationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_ai_conversation_expires_at' }
);

export const MongoAiConversation = registerModel<IMongoAiConversation>(
  mongoose,
  MONGO_MODEL_NAMES.AiConversation,
  AiConversationSchema
);
