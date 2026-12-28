import { Router } from 'express';
import {
  getCounsellingRecords,
  getAllCounsellingRecords,
  createCounsellingRecord,
  updateCounsellingRecord,
  removeCounsellingEvidence,
  saveSaturdayCommonEvidence,
  getEvidenceFile,
  downloadEvidenceFile,
  reverseGeocodeLocation,
  updateEvidencePlaceName,
  getAiCounsellingSuggestion,
  askMentorAiBotController,
  grammarCheckController,
} from './counselling.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import { evidenceUploadArray } from './evidence.service.js';
import {
  isFiveDomainMentoringEnabled,
  requireFiveDomainMentoring,
} from '../../utils/five-domain-feature.util.js';
import { sendSuccess } from '../../utils/response.js';
import {
  createCounsellingAction,
  deleteCounsellingAction,
  getCounsellingActions,
  updateCounsellingAction,
} from './counselling-action.controller.js';

const router = Router();

router.use(authenticate);

// Feature status for every authenticated role. Reads the same JSON-backed
// SystemSetting row as the admin toggle; a missing row fails closed.
router.get(
  '/status',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  async (_req, res) => {
    return sendSuccess(res, { enabled: await isFiveDomainMentoringEnabled() });
  }
);

// 1. Separate AI Bot for Mentors (Q&A Advisory - Does NOT save or alter records)
router.post(
  '/ai-bot/ask',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  askMentorAiBotController
);

// 2. Real-time Writing Assistant (Spelling & Grammar Correction)
router.post(
  '/grammar-check',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  grammarCheckController
);

// 3. Legacy AI Suggestion Assistant (Does NOT save to DB)
router.post(
  '/ai-suggestion',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  getAiCounsellingSuggestion
);
router.post(
  '/student/:studentId/ai-suggestion',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  getAiCounsellingSuggestion
);

// ---------------------------------------------------------------------------
// EVIDENCE ROUTES — declared BEFORE `/:studentId` so "evidence" is never
// swallowed by the dynamic student route.
// ---------------------------------------------------------------------------

// 4. Saturday COMMON meeting evidence. One physical upload, shared by every
//    participating student.
router.post(
  '/evidence/saturday',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  evidenceUploadArray('evidence'),
  saveSaturdayCommonEvidence
);

// 5. Authenticated photo bytes. `/uploads` is not a public static mount, so a
//    photo is only ever served through here after an ownership check.
router.get('/evidence/:evidenceId/file', getEvidenceFile);
router.get('/evidence/:evidenceId/download', downloadEvidenceFile);

// 5a. Reverse-geocode a browser location fix. Server-side so no provider key or
//     contact header is ever shipped to the browser. A provider failure is an
//     honest status, never a fabricated place name.
router.post(
  '/geocode',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  reverseGeocodeLocation
);

// 5b. Correct or clear the saved place name of one evidence photo. Coordinates
//     are rejected as text: the location label is always a place name.
router.patch(
  '/evidence/:evidenceId/location',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  updateEvidencePlaceName
);

// ---------------------------------------------------------------------------
// COUNSELLING ACTION TRACKER (Step 15) — declared BEFORE `/:studentId` so
// "actions" is never swallowed by the dynamic student route. These rows live in
// the shared MentorActionItem collection (source COUNSELLING_ACTION) and are
// the ONLY writer of that source.
// ---------------------------------------------------------------------------

// 6a. Tracked actions in the caller's server-scoped student set.
router.get(
  '/actions',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getCounsellingActions
);

// 6b. Raise an action FROM one counselling record (student derived from it).
router.post(
  '/actions',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  createCounsellingAction
);

// 6c. Explicit, authorised status/detail update — the only way to complete one.
router.patch(
  '/actions/:id',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  updateCounsellingAction
);

// 6d. Remove an action (and its reminder notices).
router.delete(
  '/actions/:id',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  deleteCounsellingAction
);

// ---------------------------------------------------------------------------
// FORMAL 5-DOMAIN MENTORING RECORDS — gated by the admin switch.
// Saturday Meetings use their own /api/meetings routes and the deliberately
// ungated /evidence/saturday + shared evidence helpers above, so they keep
// working when this feature is hidden.
// ---------------------------------------------------------------------------

// 5c. Role-scoped mentoring-record ledger. Declared BEFORE `/:studentId` so
// "records" is never swallowed by the dynamic student route.
router.get(
  '/records',
  requireFiveDomainMentoring,
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY, ROLES.PRINCIPAL),
  getAllCounsellingRecords
);

// 6. Mentoring records for a student
router.get('/:studentId', requireFiveDomainMentoring, getCounsellingRecords);

// 7. Official Save (Only when mentor types and clicks Save)
router.post(
  '/',
  requireFiveDomainMentoring,
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  evidenceUploadArray('evidence'),
  createCounsellingRecord
);

// 8. Update Mentoring Record (Existing evidence is preserved and appended to)
router.put(
  '/:id',
  requireFiveDomainMentoring,
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  evidenceUploadArray('evidence'),
  updateCounsellingRecord
);

// 9. Explicit evidence detachment. Photos still shared with another record are
//    retained on disk, never deleted.
router.delete(
  '/:id/evidence',
  requireFiveDomainMentoring,
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  removeCounsellingEvidence
);

export default router;
