import { Router } from 'express';
import {
  assignMentor,
  reassignMentor,
  getMentorshipHistory,
  listMentorAssignments,
  exportMentorMenteesExcel,
} from './mentorship.controller.js';
import {
  getAiCounsellingSuggestion,
  askMentorAiBotController,
  grammarCheckController,
} from '../counselling/counselling.controller.js';
import {
  getMenteeProgressForMentor,
  verifyMenteeProgress,
} from '../student-progress/student-progress.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import bulkAssignmentRoutes from './bulk-assignment.routes.js';
import { getMentorDashboard } from './mentor-dashboard.controller.js';

const router = Router();

router.use(authenticate);

// Bulk mentee assignment (template / validate / assign / report). Declared
// before the single-student routes so its `/bulk/*` paths are never shadowed.
router.use('/bulk', bulkAssignmentRoutes);

// Paginated assignment directory. Declared before any /:id-style route so the
// literal `/assignments` path can never be swallowed by a parameter route.
router.get(
  '/assignments',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY),
  listMentorAssignments
);

// Download Overall Mentee Data as Institutional Excel (.xlsx) (Faculty, Admin, HOD)
router.get('/export/mentees', authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN), exportMentorMenteesExcel);

// Smart Mentor Dashboard — one mentor-scoped aggregate for the Faculty
// dashboard (academic overview, verified warnings, pending follow-ups, recent
// counselling and the mentee directory). Faculty-only: the mentor identity is
// resolved from the token, never from a parameter.
router.get('/dashboard', authorize(ROLES.FACULTY), getMentorDashboard);

// Initial allocation (Admin or HOD)
router.post('/assign', authorize(ROLES.ADMIN, ROLES.HOD), assignMentor);

// Mentor Reassignment (Admin or HOD) - 100% data preservation
router.post('/reassign', authorize(ROLES.ADMIN, ROLES.HOD), reassignMentor);

// History retrieval (Admin, HOD, Faculty, or Student)
router.get('/history/:studentId', getMentorshipHistory);

// AI Bot for Mentors (Q&A Advisory)
router.post(
  '/ai-bot/ask',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  askMentorAiBotController
);

// Real-time Writing Assistant (Spelling & Grammar Correction)
router.post(
  '/grammar-check',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  grammarCheckController
);

// AI Counselling Assistant (Faculty, Admin, HOD)
router.post(
  '/students/:studentId/counselling/ai-suggestion',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  getAiCounsellingSuggestion
);

// Mentee Progress & Achievements (Faculty, Admin, HOD)
router.get(
  '/mentees/:studentId/progress',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  getMenteeProgressForMentor
);

router.put(
  '/mentees/:studentId/progress/:id/verify',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  verifyMenteeProgress
);

export default router;
