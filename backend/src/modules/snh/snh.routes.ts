import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import * as snhController from './snh.controller.js';

const router = Router();

router.use(authenticate);

// View and review endpoints:
//   ADMIN / DIRECTOR / PRINCIPAL -> college-wide SNH read access
//   HOD                          -> strictly authorized department(s) only (fail closed if unassigned)
router.get('/dashboard', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getDashboard);
router.get('/mentors', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getMentors);
router.get('/mentors/:mentorId/mentees', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getMentorMentees);
router.get('/students', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getStudents);
router.get('/records', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getRecords);
router.get('/export', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.exportSnhRecords);
router.get('/records/:id', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD), snhController.getRecordById);

// Creation, editing, deletion and allocation: ADMIN only
router.post('/allocate', authorize(ROLES.ADMIN), snhController.allocateMentees);
router.post('/records', authorize(ROLES.ADMIN), snhController.createRecord);
router.put('/records/:id', authorize(ROLES.ADMIN), snhController.updateRecord);
router.delete('/records/:id', authorize(ROLES.ADMIN), snhController.deleteRecord);

export default router;
