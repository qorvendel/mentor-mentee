import { Router } from 'express';
import {
  getSaturdaySchedule,
  getMeetings,
  createMeetingRecord,
  createSaturdayCommonMeeting,
  getSaturdayHistory,
  getSaturdayPendingList,
} from './meeting.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

router.use(authenticate);

// Saturday schedule & next dates
router.get(
  '/schedule/current',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getSaturdaySchedule
);

// Saturday common meeting enhancement (Requirement 1 & 2)
router.get('/saturday/pending', authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN), getSaturdayPendingList);
router.get(
  '/saturday/history',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN, ROLES.PRINCIPAL),
  getSaturdayHistory
);
router.post(
  '/saturday/common',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  createSaturdayCommonMeeting
);

// List meetings (role-scoped)
router.get(
  '/',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getMeetings
);

// Create meeting record (Faculty, HOD, Admin)
router.post('/', authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN), createMeetingRecord);

export default router;

