import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePasswordResetList } from '../src/utils/passwordResetRequests.js';

const sampleRow = {
  id: 'req-1',
  studentId: 'stu-1',
  studentName: 'Student One',
  registerNumber: '7315001',
  department: 'dept-1',
  departmentName: 'CSE',
  departmentCode: 'CSE',
  year: 3,
  section: 'A',
  email: 'student@example.com',
  requestedAt: '2026-12-21T00:00:00.000Z',
  status: 'PENDING',
  processedBy: null,
  processedByName: null,
  processedAt: null,
  remarks: null,
} as any;

describe('normalizePasswordResetList', () => {
  it('returns empty array for undefined', () => {
    assert.deepEqual(normalizePasswordResetList(undefined), []);
  });

  it('returns empty array for null', () => {
    assert.deepEqual(normalizePasswordResetList(null), []);
  });

  it('returns empty array for malformed payloads', () => {
    assert.deepEqual(normalizePasswordResetList({}), []);
    assert.deepEqual(normalizePasswordResetList({ requests: null }), []);
    assert.deepEqual(normalizePasswordResetList({ history: 'oops' }), []);
    assert.deepEqual(normalizePasswordResetList('bad'), []);
  });

  it('returns empty array when a valid array is empty', () => {
    assert.deepEqual(normalizePasswordResetList([]), []);
    assert.deepEqual(normalizePasswordResetList({ requests: [] }), []);
    assert.deepEqual(normalizePasswordResetList({ history: [] }), []);
  });

  it('accepts the pending-requests payload shape ({ requests })', () => {
    const rows = normalizePasswordResetList({ requests: [sampleRow] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].registerNumber, '7315001');
  });

  it('accepts the history payload shape ({ history })', () => {
    const rows = normalizePasswordResetList({ history: [{ ...sampleRow, status: 'COMPLETED' }] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'COMPLETED');
  });

  it('accepts a direct array response defensively', () => {
    const rows = normalizePasswordResetList([sampleRow]);
    assert.equal(rows.length, 1);
  });
});
