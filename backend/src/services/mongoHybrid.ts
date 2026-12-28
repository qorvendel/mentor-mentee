/**
 * ============================================================================
 * PHASE 4 — HYBRID MONGODB MODEL ADAPTER
 * ============================================================================
 *
 * The existing controllers know one query API: the local model facade in
 * `services/localModel.ts` (`find().populate().lean()`, `findOneAndUpdate`,
 * `create`, hydrated documents with `.save()`, and so on). This adapter keeps
 * that API exactly as it is and adds an opt-in Mongoose write-through behind a
 * small set of model pairs.
 *
 * Design rules:
 *   1. Local JSON remains the first writer and the fallback reader. Nothing is
 *      migrated, deleted or rewritten in bulk.
 *   2. MongoDB is used only when `MONGODB_PERSISTENCE_ENABLED=true` and a
 *      connection exists. Tests may inject an in-memory Mongo double.
 *   3. Ids stay 24-character hex strings at the API boundary. ObjectIds are
 *      converted only at the Mongoose edge, so JWT claims, RBAC comparisons and
 *      response formats do not change.
 *   4. A Mongo failure is logged and ignored unless strict mode is requested,
 *      so an optional database can never break a currently working endpoint.
 */
import { Types } from 'mongoose';
import {
  currentMongoSession,
  isMongoConnected,
  isMongoPersistenceEnabled,
  isMongoPersistenceStrict,
  mongoWriteOptions,
} from '../mongodb/connection.js';
import { collectPathValues, type LocalModelStatic } from './localModel.js';
import {
  getMongoMapping,
  mapDocument,
  mapFilter,
  mapPipeline,
  mapResultRow,
  mapUpdate,
  type FieldRule,
  type SecondaryTarget,
} from './mongoModelMap.js';

/** Narrow Mongoose-compatible surface used by the adapter. */
export interface HybridMongoModel {
  modelName: string;
  schema?: any;
  create(input: any, options?: any): Promise<any>;
  insertMany(inputs: any[], options?: any): Promise<any[]>;
  find(filter?: any, projection?: any): any;
  findOne(filter?: any, projection?: any): any;
  findOneAndUpdate(filter: any, update: any, options?: any): any;
  deleteMany(filter: any, options?: any): any;
  updateOne(filter: any, update: any, options?: any): Promise<any>;
  updateMany(filter: any, update: any, options?: any): Promise<any>;
  countDocuments(filter?: any): Promise<number>;
  distinct(field: string, filter?: any): Promise<any[]>;
  aggregate(pipeline: any[]): Promise<any[]>;
  syncIndexes?(): Promise<any>;
}

interface HybridPair {
  name: string;
  local: LocalModelStatic<any>;
  mongo: HybridMongoModel;
  fields: FieldRule;
  secondary: SecondaryTarget[];
}

interface ChainOp {
  type: 'select' | 'populate' | 'sort' | 'skip' | 'limit' | 'lean';
  value: any;
}

const pairs = new Map<string, HybridPair>();
const wrappedDocuments = new WeakSet<object>();
const reportedMongoErrors = new Set<string>();
let testOverrides: Map<string, HybridMongoModel> | null = null;

/** Test hook: replace the Mongoose side with an in-memory double. */
export function setHybridMongoOverrides(overrides: Map<string, HybridMongoModel> | null): void {
  testOverrides = overrides;
  if (overrides) reportedMongoErrors.clear();
}

function activeMongo(pair: HybridPair): HybridMongoModel | null {
  const override = testOverrides?.get(pair.name);
  if (override) return override;
  if (!isMongoPersistenceEnabled() || !isMongoConnected()) return null;
  return pair.mongo;
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function isObjectId(value: unknown): boolean {
  return value instanceof Types.ObjectId || (isPlainObject(value) && value._bsontype === 'ObjectID');
}

function isHexId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

function objectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value.toLowerCase());
}

/** Turn Mongoose values into the exact plain shape the local model used. */
export function toLocalPlain(value: any): any {
  if (value === null || value === undefined) return value;
  if (value instanceof Types.ObjectId) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toLocalPlain);
  if (isObjectId(value)) return String((value as any).toString());
  if (typeof value === 'object' && typeof value.toObject === 'function') {
    return toLocalPlain(value.toObject());
  }
  if (isPlainObject(value)) {
    const out: Record<string, any> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === '__v') continue;
      out[key] = toLocalPlain(child);
    }
    return out;
  }
  return value;
}

function pathType(schema: any, path: string): any {
  if (!schema || typeof schema.path !== 'function') return undefined;
  return schema.path(path);
}

function pathInstance(schema: any, path: string): string {
  const type: any = pathType(schema, path);
  if (!type) return '';
  const arrayType = Array.isArray(type.options?.type) ? type.options.type[0] : undefined;
  return String(type.instance || type.caster?.instance || arrayType?.instance || '').toLowerCase();
}

function isObjectIdPath(schema: any, path: string): boolean {
  return path === '_id' || pathInstance(schema, path).includes('objectid');
}

function isDatePath(schema: any, path: string): boolean {
  return pathInstance(schema, path).includes('date');
}

function toMongoLeaf(path: string, value: any, schema: any): any {
  if (value === null || value === undefined) return value;
  if (isObjectId(value)) return value;
  if (Array.isArray(value)) return value.map((item) => toMongoLeaf(path, item, schema));
  if (isObjectIdPath(schema, path) && isHexId(value)) return objectId(value);
  if (isDatePath(schema, path) && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed;
  }
  if (isPlainObject(value) && isHexId(value._id)) return { ...value, _id: objectId(value._id) };
  return value;
}

/** Convert an active local record into the prepared Mongoose document shape. */
export function toMongoPayload(record: any, schema: any, prefix = ''): any {
  const source = toLocalPlain(record);

  // translateUpdate() calls this for each scalar $set value. Object.entries() on
  // a string would otherwise turn "ACTIVE" into {0:'A', 1:'C', ...}, so handle
  // non-object values at the root exactly the way nested leaves are handled.
  if (!isPlainObject(source)) return toMongoLeaf(prefix, source, schema);

  const convert = (object: Record<string, any>, parent: string): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(object)) {
      if (key === '__v' || value === undefined) continue;
      const path = parent ? `${parent}.${key}` : key;

      if (key === '_id' && isHexId(value)) {
        out._id = objectId(value);
      } else if (Array.isArray(value)) {
        out[key] = value.map((element) => {
          if (isPlainObject(element) && isObjectIdPath(schema, path) && element._id !== undefined) {
            return toMongoLeaf(path, element._id, schema);
          }
          if (isPlainObject(element)) return convert(element, path);
          return toMongoLeaf(path, element, schema);
        });
      } else if (isPlainObject(value) && isObjectIdPath(schema, path) && value._id !== undefined) {
        out[key] = toMongoLeaf(path, value._id, schema);
      } else if (isPlainObject(value)) {
        out[key] = convert(value, path);
      } else {
        out[key] = toMongoLeaf(path, value, schema);
      }
    }
    return out;
  };

  return convert(source, prefix);
}

function withoutId(payload: Record<string, any>): Record<string, any> {
  const { _id, ...rest } = payload;
  void _id;
  return rest;
}

/** Local document -> canonical Mongoose payload for this model pair. */
function mongoPayloadFor(pair: HybridPair, record: any): Record<string, any> {
  const mapped = mapDocument(toLocalPlain(record), pair.fields, 'toMongo');
  return toMongoPayload(mapped, pair.mongo.schema);
}

/** Local query -> canonical Mongoose filter for this model pair. */
function mongoFilterFor(pair: HybridPair, filter: any): Record<string, any> {
  return translateFilter(mapFilter(filter, pair.fields, 'toMongo'), pair.mongo.schema);
}

/** Local update -> canonical Mongoose update for this model pair. */
function mongoUpdateFor(pair: HybridPair, update: any): Record<string, any> {
  return translateUpdate(mapUpdate(update, pair.fields, 'toMongo'), pair.mongo.schema);
}

/** Mongoose document -> the exact local field shape the controllers expect. */
function localFromMongo(pair: HybridPair, document: any): any {
  return mapDocument(toLocalPlain(document), pair.fields, 'toLocal');
}

/**
 * Mongoose does not cast `aggregate()` filters the way it casts `find()`.
 * Translate $match values (ObjectIds, dates) explicitly so a mapped pipeline
 * reads the same rows as the equivalent local query.
 */
function aggregatePipelineFor(pair: HybridPair, stages: any[]): any[] {
  return mapPipeline(stages, pair.fields, 'toMongo').map((stage) => {
    if (!isPlainObject(stage) || !isPlainObject(stage.$match)) return stage;
    return { ...stage, $match: translateFilter(stage.$match, pair.mongo.schema) };
  });
}

function operatorKeys(value: any): boolean {
  return isPlainObject(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => key.startsWith('$'));
}

function translateCondition(path: string, condition: any, schema: any): any {
  if (condition instanceof RegExp) return condition;
  if (Array.isArray(condition)) return condition.map((value) => toMongoLeaf(path, value, schema));
  if (!isPlainObject(condition)) return toMongoLeaf(path, condition, schema);
  if (!operatorKeys(condition)) return toMongoLeaf(path, condition, schema);

  const out: Record<string, any> = {};
  for (const [operator, operand] of Object.entries(condition)) {
    if (operator === '$not') {
      out[operator] = operand instanceof RegExp ? operand : translateCondition(path, operand, schema);
    } else if (operator === '$elemMatch') {
      out[operator] = isPlainObject(operand) ? translateFilter(operand, schema) : operand;
    } else if (operator === '$options' || operator === '$exists' || operator === '$size' || operator === '$type') {
      out[operator] = operand;
    } else {
      out[operator] = translateCondition(path, operand, schema);
    }
  }
  return out;
}

/** Translate a local filter into ObjectId-aware Mongoose syntax. */
export function translateFilter(filter: any, schema: any): Record<string, any> {
  if (!isPlainObject(filter)) return filter ?? {};
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or' || key === '$and' || key === '$nor') {
      out[key] = Array.isArray(value) ? value.map((item) => translateFilter(item, schema)) : value;
    } else if (key.startsWith('$')) {
      out[key] = value;
    } else {
      out[key] = translateCondition(key, value, schema);
    }
  }
  return out;
}

/** Translate a local update into ObjectId-aware Mongoose syntax. */
export function translateUpdate(update: any, schema: any): Record<string, any> {
  if (!isPlainObject(update)) return {};
  const out: Record<string, any> = {};
  const keys = Object.keys(update);
  if (keys.length === 0) return out;

  if (!operatorKeys(update)) {
    for (const [key, value] of Object.entries(update)) {
      if (key === '_id' || value === undefined) continue;
      out[key] = toMongoPayload(value, schema, key);
    }
    return out;
  }

  for (const [operator, operand] of Object.entries(update)) {
    if (!isPlainObject(operand)) continue;
    const translated: Record<string, any> = {};
    for (const [path, value] of Object.entries(operand)) {
      if (value === undefined) continue;
      if (operator === '$unset' || operator === '$inc') translated[path] = value;
      else translated[path] = toMongoPayload(value, schema, path);
    }
    out[operator] = translated;
  }
  return out;
}

function reportMongoError(pair: HybridPair, action: string, error: unknown): void {
  if (isMongoPersistenceStrict()) throw error;
  const message = error instanceof Error ? error.message : String(error);
  const key = `${pair.name}:${action}:${message}`;
  if (reportedMongoErrors.has(key)) return;
  reportedMongoErrors.add(key);
  console.error(
    `[mongoHybrid] ${pair.name}.${action} failed; local file storage remains authoritative: ${message}`
  );
}

async function safeMongo<T>(pair: HybridPair, action: string, operation: () => Promise<T>): Promise<T | null> {
  const model = activeMongo(pair);
  if (!model) return null;
  try {
    return await operation();
  } catch (error) {
    reportMongoError(pair, action, error);
    return null;
  }
}

/**
 * Mirror one local row into any additional canonical collections it owns.
 * Secondary writes are best-effort in the same way as the primary mirror: a
 * failure is reported once, and strict mode makes it fail the request.
 */
async function writeSecondary(
  pair: HybridPair,
  action: 'create' | 'update' | 'delete',
  record: any
): Promise<void> {
  if (!pair.secondary.length) return;
  const plain = toLocalPlain(record);
  const id = idString(plain._id);

  for (const target of pair.secondary) {
    if (action === 'create' && target.when && !target.when(plain)) continue;
    await safeMongo(pair, `${target.name}.${action}`, async () => {
      const targetModel = testOverrides?.get(target.name) ?? target.model;
      const mapped = mapDocument(plain, target.fields, 'toMongo');
      const payload = toMongoPayload(mapped, target.model.schema);
      const mappedId = id ? objectId(id) : undefined;
      if (!mappedId) return null;

      if (action === 'delete') {
        return targetModel.deleteMany({ _id: mappedId }, mongoWriteOptions());
      }
      const document = { ...payload, _id: mappedId };
      if (action === 'create') {
        return targetModel.create(document, mongoWriteOptions());
      }
      const { _id, ...set } = document;
      void _id;
      return targetModel.updateOne(
        { _id: mappedId },
        { $set: set },
        { upsert: true, runValidators: true, ...mongoWriteOptions() }
      );
    });
  }
}

function idString(value: any): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const text = String(value && typeof value === 'object' && 'toString' in value ? value.toString() : value);
  return isHexId(text) ? text : undefined;
}

function getPath(record: any, path: string): any {
  let current: any = record;
  for (const part of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const values = current
        .map((element) => (element === null || element === undefined ? undefined : element[part]))
        .filter((value) => value !== undefined);
      current = values.length > 0 ? values[0] : undefined;
    } else {
      current = current[part];
    }
  }
  return current;
}

const FORBIDDEN_PATH_PARTS = new Set(['__proto__', 'constructor', 'prototype']);

function setPath(record: any, path: string, value: any): void {
  const parts = path.split('.');
  if (parts.some((part) => FORBIDDEN_PATH_PARTS.has(part))) return;
  let cursor = record;
  for (let index = 0; index < parts.length - 1; index++) {
    const part = parts[index];
    if (!isPlainObject(cursor[part]) && !Array.isArray(cursor[part])) cursor[part] = {};
    cursor = cursor[part];
  }
  cursor[parts[parts.length - 1]] = value;
}

function applySelect(record: any, input: any): any {
  if (input === undefined || input === null || input === '') return record;
  const exclude: string[] = [];
  const include: string[] = [];

  if (typeof input === 'string') {
    for (const token of input.split(/\s+/).filter(Boolean)) {
      if (token.startsWith('-')) exclude.push(token.slice(1));
      else include.push(token);
    }
  } else if (isPlainObject(input)) {
    for (const [key, value] of Object.entries(input)) {
      if (value === 0 || value === false) exclude.push(key);
      else include.push(key);
    }
  }

  if (include.length === 0 && exclude.length === 0) return record;

  const out: any = {};
  if (include.length > 0) {
    out._id = record._id;
    for (const path of include) {
      if (path === '_id') continue;
      const value = getPath(record, path);
      if (value !== undefined) setPath(out, path, value);
    }
    return out;
  }

  for (const [key, value] of Object.entries(record)) out[key] = value;
  for (const path of exclude) {
    if (path === '_id') delete out._id;
    else delete out[path];
  }
  return out;
}

function compareValues(left: any, right: any): number {
  const a = left instanceof Date ? left.getTime() : left;
  const b = right instanceof Date ? right.getTime() : right;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''));
}

function applySort(records: any[], input: any): any[] {
  if (!input) return records;
  const specs: Array<[string, number]> = [];
  if (typeof input === 'string') {
    for (const token of input.split(/\s+/).filter(Boolean)) {
      specs.push(token.startsWith('-') ? [token.slice(1), -1] : [token, 1]);
    }
  } else if (isPlainObject(input)) {
    for (const [key, value] of Object.entries(input)) specs.push([key, value === -1 || value === 'desc' ? -1 : 1]);
  }
  if (specs.length === 0) return records;

  return [...records].sort((left, right) => {
    for (const [path, direction] of specs) {
      const diff = compareValues(getPath(left, path), getPath(right, path));
      if (diff !== 0) return diff * direction;
    }
    return 0;
  });
}

async function readRawByIds(pair: HybridPair, ids: string[]): Promise<any[]> {
  if (ids.length === 0) return [];
  const localRecords: any[] = await pair.local.find({ _id: { $in: ids } });
  const byId = new Map<string, any>();
  for (const doc of localRecords) {
    const plain = toLocalPlain(doc);
    byId.set(String(plain._id), plain);
  }

  await safeMongo(pair, 'find', async () => {
    const model = activeMongo(pair);
    if (!model) return [];
    const filter = translateFilter({ _id: { $in: ids } }, model.schema);
    let query = model.find(filter);
    if (pair.name === 'User') query = query.select('+passwordHash');
    const docs = await query;
    for (const doc of Array.isArray(docs) ? docs : [docs]) {
      if (!doc) continue;
      const plain = localFromMongo(pair, doc);
      // MongoDB wins: with persistence enabled it is the source of truth.
      byId.set(String(plain._id), plain);
    }
    return docs;
  });

  return ids.map((id) => byId.get(String(id))).filter(Boolean);
}

function referenceIds(value: any): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(referenceIds);
  if (isPlainObject(value) && value._id !== undefined) return [String(toLocalPlain(value._id))];
  return [String(toLocalPlain(value))];
}

async function applyPopulation(
  records: any[],
  specs: any[],
  owner: HybridPair | null,
  fallbackLocal?: any
): Promise<void> {
  for (const spec of specs) {
    const path = typeof spec === 'string' ? spec : String(spec.path);
    const select = typeof spec === 'string' ? undefined : spec.select;
    const nested = typeof spec === 'string' ? undefined : spec.populate;
    const ownerLocal = owner?.local ?? fallbackLocal;
    const reference: any = ownerLocal?.findRef ? ownerLocal.findRef(path) : null;
    if (!reference) continue;
    const targetPair = pairs.get(String(reference.modelName));

    const parts = path.split('.');
    const field = parts[parts.length - 1];
    const containerPath = parts.slice(0, -1).join('.');
    const containers = containerPath ? records.map((record) => getPath(record, containerPath)) : records;

    const allIds: string[] = [];
    for (const container of containers) {
      if (!isPlainObject(container)) continue;
      allIds.push(...referenceIds(container[field]));
    }
    const ids = [...new Set(allIds)];
    let targets: any[] = [];
    if (targetPair) {
      targets = await readRawByIds(targetPair, ids);
    } else if (ids.length && typeof reference.find === 'function') {
      // Not every referenced collection has a canonical Mongo model (Batch,
      // Department and other catalogue rows stay local-only). Populate them
      // from the local store instead of silently leaving an unresolvable id.
      const docs = await reference.find({ _id: { $in: ids } });
      targets = (Array.isArray(docs) ? docs : [docs])
        .filter(Boolean)
        .map((doc: any) => toLocalPlain(typeof doc.toObject === 'function' ? doc.toObject() : doc));
    }
    const byId = new Map(targets.map((target) => [String(target._id), target]));

    for (const container of containers) {
      if (!isPlainObject(container)) continue;
      const value = container[field];
      if (value === null || value === undefined) continue;
      const shape = async (raw: any): Promise<any> => {
        if (raw === null || raw === undefined) return null;
        const rawPlain = toLocalPlain(raw);
        const refId =
          isPlainObject(rawPlain) && rawPlain._id !== undefined
            ? String(rawPlain._id)
            : typeof rawPlain === 'string'
              ? rawPlain
              : null;
        if (!refId) return null;
        const target = byId.get(refId);
        if (!target) return null;
        let shaped = applySelect({ ...target }, select);
        if (nested && isPlainObject(shaped)) {
          await applyPopulation(
            [shaped],
            Array.isArray(nested) ? nested : [nested],
            targetPair ?? null,
            targetPair ? undefined : reference
          );
        }
        return shaped;
      };
      container[field] = Array.isArray(value)
        ? await Promise.all(value.map(shape))
        : await shape(value);
    }
  }
}

function normaliseSpecs(specs: any[]): any[] {
  const out: any[] = [];
  for (const spec of specs) {
    if (typeof spec === 'string') {
      for (const path of spec.split(/\s+/).filter(Boolean)) out.push({ path });
    } else if (Array.isArray(spec)) {
      out.push(...normaliseSpecs(spec));
    } else if (isPlainObject(spec)) {
      if (typeof spec.path === 'string') out.push(spec);
      else for (const [path, select] of Object.entries(spec)) out.push({ path, select });
    }
  }
  return out;
}

async function runRead(pair: HybridPair, action: string, filter: any, ops: ChainOp[]): Promise<any> {
  // Fast path when MongoDB persistence is inactive and no test overrides are
  // installed: delegate directly to the local query engine so projection,
  // sort, skip, limit, populate, and lean run once without full-collection
  // cloning or double hydration.
  if (!activeMongo(pair) && (!testOverrides || testOverrides.size === 0)) {
    const isSingleId =
      action === 'findOne' &&
      isPlainObject(filter) &&
      Object.keys(filter).length === 1 &&
      typeof filter._id === 'string';
    let query: any = isSingleId
      ? pair.local.findById(filter._id)
      : action === 'findOne'
        ? pair.local.findOne(filter)
        : pair.local.find(filter);

    for (const op of ops) {
      if (op.type === 'select' && op.value !== undefined && op.value !== null && op.value !== '') {
        query = query.select(op.value);
      } else if (op.type === 'sort' && op.value) {
        query = query.sort(op.value);
      } else if (op.type === 'skip' && typeof op.value === 'number' && op.value > 0) {
        query = query.skip(op.value);
      } else if (op.type === 'limit' && typeof op.value === 'number' && op.value >= 0) {
        query = query.limit(op.value);
      } else if (op.type === 'populate' && op.value !== undefined && op.value !== null) {
        query = query.populate(op.value);
      } else if (op.type === 'lean' && op.value) {
        query = query.lean();
      }
    }
    return query;
  }

  // `findOne()` is allowed to chain sort/skip/limit in this codebase. The local
  // fast path (`local.findOne`) ignores those chain operations, so use the full
  // local read whenever one is present and let the merge below apply them.
  const needsOrderedRead =
    action === 'findOne' && ops.some((op) => op.type === 'sort' || op.type === 'skip' || op.type === 'limit');
  const localRecords: any[] =
    action === 'findOne' && !needsOrderedRead
      ? [await pair.local.findOne(filter)]
      : await pair.local.find(filter);
  const presentLocalRecords = localRecords.filter(Boolean);
  const localPlain = presentLocalRecords.map((doc) =>
    toLocalPlain(typeof (doc as any).toObject === 'function' ? (doc as any).toObject() : doc)
  );

  const mongoDocs = await safeMongo(pair, action, async () => {
    const model = activeMongo(pair);
    if (!model) return [];
    let query = model.find(mongoFilterFor(pair, filter));
    if (pair.name === 'User') query = query.select('+passwordHash');
    const session = currentMongoSession();
    if (session && typeof query.session === 'function') query = query.session(session);
    const docs = await query;
    return Array.isArray(docs) ? docs : [docs];
  });

  const merged = new Map<string, any>();
  const originals = new Map<string, any>();
  const mongoOwned = new Set<string>();
  for (let index = 0; index < localPlain.length; index++) {
    const plain = localPlain[index];
    const id = String(plain._id);
    merged.set(id, plain);
    originals.set(id, presentLocalRecords[index]);
  }
  for (const doc of mongoDocs || []) {
    if (!doc) continue;
    const plain = localFromMongo(pair, doc);
    const id = String(plain._id);
    // MongoDB is primary when enabled; local rows are retained only as a
    // fallback for records that have not been written to MongoDB yet.
    merged.set(id, plain);
    mongoOwned.add(id);
  }

  let rows = [...merged.values()];
  const lean = ops.some((op) => op.type === 'lean');
  const select = [...ops].reverse().find((op) => op.type === 'select' && op.value !== undefined)?.value;
  const sort = ops.find((op) => op.type === 'sort')?.value;
  const skip = ops.find((op) => op.type === 'skip')?.value;
  const limit = ops.find((op) => op.type === 'limit')?.value;
  const populate = normaliseSpecs(ops.filter((op) => op.type === 'populate').flatMap((op) => [op.value]));

  if (select !== undefined && select !== null && select !== '') rows = rows.map((row) => applySelect(row, select));
  if (sort) rows = applySort(rows, sort);
  if (populate.length) await applyPopulation(rows, populate, pair);
  if (typeof skip === 'number' && skip > 0) rows = rows.slice(skip);
  if (typeof limit === 'number' && limit >= 0) rows = rows.slice(0, limit);

  const shaped = rows.map((row) => {
    const id = String(row._id);
    if (lean) return row;
    if (populate.length > 0 || (select !== undefined && select !== null && select !== '')) {
      return pair.local.hydrate(row);
    }
    if (originals.has(id) && !mongoOwned.has(id)) return originals.get(id);
    return pair.local.hydrate(row);
  });

  if (action === 'findOne') return shaped[0] ?? null;
  return shaped;
}

function upsertMongoDocument(pair: HybridPair, record: any): void {
  void safeMongo(pair, 'save', async () => {
    const model = activeMongo(pair);
    if (!model) return null;
    const payload = mongoPayloadFor(pair, record);
    if (!payload._id) return null;
    const result = await model.updateOne(
      { _id: payload._id },
      { $set: withoutId(payload) },
      { upsert: true, runValidators: true, ...mongoWriteOptions() }
    );
    await writeSecondary(pair, 'update', record);
    return result;
  });
}

function wrapDocument(pair: HybridPair, document: any): any {
  if (!document || wrappedDocuments.has(document)) return document;
  wrappedDocuments.add(document);

  const originalSave = document.save?.bind(document);
  if (originalSave) {
    document.save = async () => {
      const saved = await originalSave();
      upsertMongoDocument(pair, saved.toObject());
      return saved;
    };
  }

  const originalDelete = document.deleteOne?.bind(document);
  if (originalDelete) {
    document.deleteOne = async () => {
      const result = await originalDelete();
      if (result?.deletedCount) {
        await safeMongo(pair, 'deleteOne', async () => {
          const model = activeMongo(pair);
          if (!model || !isHexId(document._id)) return null;
          const outcome = await model.deleteMany({ _id: objectId(document._id) }, mongoWriteOptions());
          await writeSecondary(pair, 'delete', document);
          return outcome;
        });
      }
      return result;
    };
  }

  const originalUpdate = document.updateOne?.bind(document);
  if (originalUpdate) {
    document.updateOne = async (update: any, options?: any) => {
      const result = await originalUpdate(update, options);
      await safeMongo(pair, 'updateOne', async () => {
        const model = activeMongo(pair);
        if (!model || !isHexId(document._id)) return null;
        return model.updateOne(
          { _id: objectId(document._id) },
          mongoUpdateFor(pair, update),
          mongoWriteOptions()
        );
      });
      return result;
    };
  }

  return document;
}

function mongoUpdateOptions(options: any): any {
  const session = currentMongoSession();
  const out: any = { runValidators: true };
  if (options?.upsert) out.upsert = true;
  if (options?.new !== undefined) out.new = options.new;
  if (session) out.session = session;
  return out;
}

class HybridQuery implements PromiseLike<any> {
  private readonly ops: ChainOp[] = [];

  constructor(
    private readonly pair: HybridPair,
    private readonly action: string,
    private readonly filter: any,
    private readonly update?: any,
    private readonly options?: any,
    private readonly field?: string,
    private readonly pipeline?: any[]
  ) {}

  select(value: any): this {
    this.ops.push({ type: 'select', value });
    return this;
  }

  populate(value: any): this {
    this.ops.push({ type: 'populate', value });
    return this;
  }

  sort(value: any): this {
    this.ops.push({ type: 'sort', value });
    return this;
  }

  skip(value: number): this {
    this.ops.push({ type: 'skip', value });
    return this;
  }

  limit(value: number): this {
    this.ops.push({ type: 'limit', value });
    return this;
  }

  lean(value = true): this {
    this.ops.push({ type: 'lean', value });
    return this;
  }

  session(_session: any): this {
    return this;
  }

  /** `Model.find(...).distinct(field)` must behave like the local query facade. */
  async distinct(field: string): Promise<any[]> {
    const rows = await runRead(this.pair, 'find', this.filter, this.ops);
    const seen = new Set<string>();
    const out: any[] = [];
    for (const row of rows) {
      for (const value of collectPathValues(row, field)) {
        if (value === undefined || value === null) continue;
        const key = typeof value === 'object' ? JSON.stringify(value) : String(value);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
      }
    }
    return out;
  }

  catch<TResult = never>(onRejected?: ((reason: any) => TResult | PromiseLike<TResult>) | null): Promise<any> {
    return this.exec().catch(onRejected);
  }

  finally(onFinally?: (() => void) | null): Promise<any> {
    return this.exec().finally(onFinally);
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.exec().then(onfulfilled, onrejected);
  }

  async exec(): Promise<any> {
    const { pair, action, filter, update, options, field, pipeline } = this;

    if (action === 'find' || action === 'findOne') return runRead(pair, action, filter, this.ops);

    if (action === 'countDocuments') {
      if (!activeMongo(pair)) return pair.local.countDocuments(filter);
      // Count the UNION of local-only rows and MongoDB rows. Both stores can
      // legitimately contain the same id; counting each store separately would
      // double-report paginated totals.
      const localRows: any[] = await pair.local.find(filter).select('_id').lean();
      const localIds = new Set(localRows.map((row: any) => String(toLocalPlain(row)._id)));
      const mongoIds = await safeMongo(pair, 'countDocuments', async () => {
        const model = activeMongo(pair);
        if (!model) return [] as string[];
        const docs = await model.find(mongoFilterFor(pair, filter)).select('_id');
        return (Array.isArray(docs) ? docs : [docs]).map((doc: any) => String(toLocalPlain(doc)._id));
      });
      for (const id of mongoIds ?? []) localIds.add(id);
      return localIds.size;
    }

    if (action === 'estimatedDocumentCount') {
      const localCount = await pair.local.estimatedDocumentCount();
      const mongoCount = await safeMongo(pair, 'estimatedDocumentCount', async () => {
        const model = activeMongo(pair);
        return model ? model.countDocuments() : 0;
      });
      return Math.max(localCount, mongoCount ?? 0);
    }

    if (action === 'exists') {
      if (!activeMongo(pair)) return pair.local.exists(filter);
      const found = await runRead(pair, 'findOne', filter, []);
      return found ? { _id: toLocalPlain(found)._id } : null;
    }

    if (action === 'distinct') {
      if (!activeMongo(pair)) return pair.local.distinct(String(field ?? ''), filter);
      const rows = await runRead(pair, 'find', filter, []);
      return [...new Set(rows.map((row: any) => getPath(row, String(field ?? ''))).filter((value: any) => value !== undefined))];
    }

    if (action === 'aggregate') {
      const stages = pipeline ?? [];
      const model = activeMongo(pair);
      if (!model) return pair.local.aggregate(stages);

      // MongoDB is the source of truth once persistence is enabled. Adding the
      // local results here would double-count every row that was written through
      // to MongoDB; the local aggregate is used only when Mongo is unavailable.
      const mongoRows = await safeMongo(pair, 'aggregate', async () => {
        if (!model.aggregate || stages.length === 0) return [] as any[];
        const rows = await model.aggregate(aggregatePipelineFor(pair, stages));
        return (Array.isArray(rows) ? rows : []).map((row: any) =>
          mapResultRow(toLocalPlain(row), pair.fields)
        );
      });
      if (mongoRows === null) return pair.local.aggregate(stages);
      return mongoRows;
    }

    if (action === 'syncIndexes') {
      await safeMongo(pair, 'syncIndexes', async () => {
        const model = activeMongo(pair);
        if (!model?.syncIndexes) return null;
        return model.syncIndexes();
      });
      return pair.local.syncIndexes();
    }

    if (action === 'findOneAndUpdate') {
      const query: any = (pair.local as any).findOneAndUpdate(filter, update, options ?? {});
      const result = await query;
      const saved = result ? toLocalPlain(typeof result.toObject === 'function' ? result.toObject() : result) : null;

      await safeMongo(pair, 'findOneAndUpdate', async () => {
        const model = activeMongo(pair);
        if (!model) return null;
        let translated = mongoUpdateFor(pair, update);
        if (options?.upsert && saved?._id) {
          const setOnInsert = { ...(translated.$setOnInsert || {}), _id: objectId(saved._id) };
          translated = { ...translated, $setOnInsert: setOnInsert };
        }
        return model.findOneAndUpdate(
          saved && options?.upsert ? { _id: objectId(saved._id) } : mongoFilterFor(pair, filter),
          translated,
          mongoUpdateOptions(options)
        );
      });

      if (result) return result;
      if (!saved) return null;
      return pair.local.hydrate(saved);
    }

    if (action === 'findOneAndDelete') {
      const result = await (pair.local as any).findOneAndDelete(filter);
      if (result) {
        const id = toLocalPlain(typeof result.toObject === 'function' ? result.toObject() : result)._id;
        await safeMongo(pair, 'findOneAndDelete', async () => {
          const model = activeMongo(pair);
          if (!model || !isHexId(id)) return null;
          const outcome = await model.deleteMany({ _id: objectId(id) }, mongoWriteOptions());
          await writeSecondary(pair, 'delete', result);
          return outcome;
        });
      }
      return result;
    }

    if (action === 'deleteOne' || action === 'deleteMany') {
      if (!activeMongo(pair)) return (pair.local as any)[action](filter);
      const existing = await pair.local.find(filter).select('_id').lean();
      const ids = (existing as any[]).map((row: any) => String(row._id)).filter(isHexId);
      const result = await (pair.local as any)[action](filter);
      await safeMongo(pair, action, async () => {
        const model = activeMongo(pair);
        if (!model) return null;
        const mongoFilter = ids.length
          ? { _id: { $in: ids.map(objectId) } }
          : mongoFilterFor(pair, filter);
        const outcome = await model.deleteMany(mongoFilter, mongoWriteOptions());
        for (const row of existing as any[]) await writeSecondary(pair, 'delete', row);
        return outcome;
      });
      return result;
    }

    if (action === 'updateOne' || action === 'updateMany') {
      const result = await (pair.local as any)[action](filter, update);
      await safeMongo(pair, action, async () => {
        const model = activeMongo(pair);
        if (!model) return null;
        const options = mongoWriteOptions();
        if (action === 'updateOne') return model.updateOne(mongoFilterFor(pair, filter), mongoUpdateFor(pair, update), options);
        return model.updateMany(mongoFilterFor(pair, filter), mongoUpdateFor(pair, update), options);
      });
      return result;
    }

    throw new Error(`[mongoHybrid] Unsupported action "${action}"`);
  }
}

/**
 * Wrap an existing local model in the hybrid facade. The facade is still
 * constructable and keeps every static the controllers already call.
 */
export function defineHybridModel<T = any>(
  name: string,
  local: LocalModelStatic<any>,
  mongo: HybridMongoModel
): LocalModelStatic<any> {
  const mapping = getMongoMapping(name);
  const pair: HybridPair = {
    name,
    local,
    mongo,
    fields: mapping?.fields ?? {},
    secondary: mapping?.secondary ?? [],
  };
  pairs.set(name, pair);

  const facade = function HybridModelDocument(this: unknown, data?: Record<string, any>) {
    return wrapDocument(pair, new local(data));
  } as unknown as LocalModelStatic<any>;

  const unwrapId = (id: any): any => {
    if (id === null || id === undefined) return id;
    if (isObjectId(id)) return String(id.toString());
    if (isPlainObject(id) && id._id !== undefined) return unwrapId(id._id);
    return isHexId(id) ? id : String(id);
  };

  const statics: Record<string, (...args: any[]) => any> = {
    find: (filter = {}, projection?: any) => {
      const query = new HybridQuery(pair, 'find', filter);
      return projection !== undefined ? query.select(projection) : query;
    },
    findOne: (filter = {}, projection?: any) => {
      const query = new HybridQuery(pair, 'findOne', filter);
      return projection !== undefined ? query.select(projection) : query;
    },
    findById: (id: any, projection?: any) => {
      const query = new HybridQuery(pair, 'findOne', { _id: unwrapId(id) });
      return projection !== undefined ? query.select(projection) : query;
    },
    findOneAndUpdate: (filter: any, value: any, options: any = {}) =>
      new HybridQuery(pair, 'findOneAndUpdate', filter, value, options),
    findByIdAndUpdate: (id: any, value: any, options: any = {}) =>
      new HybridQuery(pair, 'findOneAndUpdate', { _id: unwrapId(id) }, value, options),
    findOneAndDelete: (filter: any) => new HybridQuery(pair, 'findOneAndDelete', filter),
    findByIdAndDelete: (id: any) =>
      new HybridQuery(pair, 'findOneAndDelete', { _id: unwrapId(id) }),
    deleteOne: (filter: any) => new HybridQuery(pair, 'deleteOne', filter),
    deleteMany: (filter: any = {}) => new HybridQuery(pair, 'deleteMany', filter),
    updateOne: (filter: any, value: any) => new HybridQuery(pair, 'updateOne', filter, value),
    updateMany: (filter: any, value: any) => new HybridQuery(pair, 'updateMany', filter, value),
    countDocuments: (filter: any = {}) => new HybridQuery(pair, 'countDocuments', filter),
    estimatedDocumentCount: () => new HybridQuery(pair, 'estimatedDocumentCount', {}),
    exists: (filter: any) => new HybridQuery(pair, 'exists', filter),
    distinct: (field: string, filter: any = {}) => new HybridQuery(pair, 'distinct', filter, undefined, undefined, field),
    aggregate: (pipeline: any[]) => new HybridQuery(pair, 'aggregate', {}, undefined, undefined, undefined, pipeline),
    syncIndexes: () => new HybridQuery(pair, 'syncIndexes', {}),
    hydrate: (data: any) => wrapDocument(pair, local.hydrate(data)),
    create: async (input: any, options?: any) => {
      const isArray = Array.isArray(input);
      const created: any[] = [];
      for (const item of isArray ? input : [input]) {
        const doc = await local.create(item);
        const plain = toLocalPlain(typeof doc.toObject === 'function' ? doc.toObject() : doc);
        const payload = mongoPayloadFor(pair, plain);
        await safeMongo(pair, 'create', async () => {
          const model = activeMongo(pair);
          if (!model) return null;
          const outcome = await model.create(payload, { ...mongoWriteOptions(), ...(options || {}) });
          await writeSecondary(pair, 'create', plain);
          return outcome;
        });
        created.push(wrapDocument(pair, doc));
      }
      return isArray ? created : created[0];
    },
    insertMany: async (inputs: any[], options?: any) => {
      const created: any[] = [];
      for (const item of inputs) {
        const doc = await local.create(item);
        const plain = toLocalPlain(doc.toObject());
        const payload = mongoPayloadFor(pair, plain);
        await safeMongo(pair, 'insertMany', async () => {
          const model = activeMongo(pair);
          if (!model) return null;
          const outcome = await model.create(payload, { ...mongoWriteOptions(), ...(options || {}) });
          await writeSecondary(pair, 'create', plain);
          return outcome;
        });
        created.push(wrapDocument(pair, doc));
      }
      return created;
    },
  };

  for (const [key, value] of Object.entries(statics)) {
    Object.defineProperty(facade, key, { value, enumerable: true, configurable: true });
  }
  Object.defineProperty(facade, 'modelName', { value: local.modelName, enumerable: true });
  Object.defineProperty(facade, 'collectionName', { value: local.collectionName, enumerable: true });
  Object.defineProperty(facade, 'schema', { value: local.schema, enumerable: true });
  Object.defineProperty(facade, 'collection', { value: local.collection, enumerable: true });

  return facade;
}

/** Diagnostic used by verification scripts and tests. */
export function hybridModelNames(): string[] {
  return [...pairs.keys()];
}
