import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import {
  getRecordHistory,
  getStudentCertificates,
} from './certificate.controller.js';

/**
 * ============================================================================
 * /api/certificates — Achievement & Certificate Intelligence (Step 13)
 * ============================================================================
 *
 * READ-ONLY ROUTER: it exposes no mutation endpoint at all. Verification
 * decisions keep flowing through the existing record-permission state machine
 * (documents + student-progress routers); points keep flowing through the
 * leaderboard engine. This router only REPORTS.
 *
 *   GET /student/:studentId   Every role. STUDENT self only, FACULTY active
 *                             mentees only, HOD own department, ADMIN
 *                             institution-wide, PRINCIPAL institution-wide
 *                             READ-ONLY (explicit branch in the handler).
 *   GET /record/:recordId/history
 *                             Same scope, resolved through the owning student
 *                             of the certificate record (either store).
 *
 * Both handlers re-check authorisation on the SERVER through the central
 * access util; the ids in the path are requests, never proof of authority.
 */
const router = Router();

router.use(authenticate);

router.get('/student/:studentId', getStudentCertificates);
router.get('/record/:recordId/history', getRecordHistory);

export default router;
