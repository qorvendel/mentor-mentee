import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const HERE = __dirname;
const FRONTEND_SRC = path.resolve(HERE, '..', '..', '..', 'frontend', 'src');
const PANEL_FILE = path.join(FRONTEND_SRC, 'components', 'mentor', 'InternalMarksMentorPanel.tsx');
const HELPER_FILE = path.join(FRONTEND_SRC, 'lib', 'markRequestAccess.ts');

type PolicyHelper = (viewOnly: boolean, role?: string | null) => boolean;

/**
 * Evaluate the real frontend helper without importing it into the backend
 * TypeScript program (its file lives outside backend/src and would break the
 * backend rootDir). The helper is a single dependency-free function, so this
 * keeps the test exercising shipped source rather than a duplicated copy.
 */
function loadPolicyHelper(): PolicyHelper {
  const source = fs
    .readFileSync(HELPER_FILE, 'utf8')
    .replace(
      /export function canManageMarkUpdateRequests\([^)]*\)\s*:\s*boolean\s*{/,
      'function canManageMarkUpdateRequests(viewOnly, role) {'
    );
  const factory = new Function(`${source}\nreturn { canManageMarkUpdateRequests };`) as () => {
    canManageMarkUpdateRequests: PolicyHelper;
  };
  return factory().canManageMarkUpdateRequests;
}

const canManageMarkUpdateRequests = loadPolicyHelper();

/**
 * The backend deliberately allows only FACULTY / HOD / ADMIN to list or raise
 * mark correction requests. A previous UI revision called the restricted list
 * endpoint from every render of the internal marks panel, including the
 * student's read-only view, producing a 403 on the Student Internal Assessment
 * tab. These checks keep the UI aligned with that unchanged server policy.
 */
describe('Student internal marks permission-aware UI', () => {
  const panel = fs.readFileSync(PANEL_FILE, 'utf8');
  const normalized = panel.replace(/\s+/g, ' ');

  it('lets mentor/HOD/Admin panels manage correction requests', () => {
    assert.strictEqual(canManageMarkUpdateRequests(false, 'FACULTY'), true);
    assert.strictEqual(canManageMarkUpdateRequests(false, 'HOD'), true);
    assert.strictEqual(canManageMarkUpdateRequests(false, 'ADMIN'), true);
  });

  it('never lets a student list or raise correction requests', () => {
    assert.strictEqual(canManageMarkUpdateRequests(true, 'STUDENT'), false);
    assert.strictEqual(canManageMarkUpdateRequests(false, 'STUDENT'), false);
    assert.strictEqual(canManageMarkUpdateRequests(false, undefined), true);
  });

  it('wires the panel to the permission helper', () => {
    assert.ok(
      normalized.includes('canManageMarkUpdateRequests(viewOnly, user?.role)'),
      'the panel must derive access from the pure policy helper and the current user role'
    );
  });

  it('guards every restricted request-list call', () => {
    assert.ok(
      normalized.includes('canManageRequests ? api.marks.listUpdateRequests({ studentId }).catch(() => null) : Promise.resolve(null)'),
      'the initial load must skip the restricted list for students'
    );
    assert.ok(
      normalized.includes('if (!canManageRequests) { setRequests([]); setRequestsLoading(false); return; }'),
      'reloadRequests must return early for students'
    );
    assert.ok(
      !normalized.includes('api.marks.getStudentMarks(studentId), api.marks.listUpdateRequests'),
      'the panel must not issue an unconditional parallel list call'
    );
  });

  it('hides correction actions and the queue modal from students', () => {
    assert.ok(normalized.includes('isOpen={canManageRequests && correction !== null}'));
    assert.ok(normalized.includes('{canManageRequests && <th>Actions</th>}'));
    assert.ok(normalized.includes('{canManageRequests && ( <div style={{ marginTop'));
  });
});
