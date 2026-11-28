import { Router } from 'express';
import { getDepartmentReport, exportStudents, exportStudentsCsv, exportFaculty } from './report.controller.js';
import { getExportCatalogue, downloadReportExport } from './export-centre.controller.js';
import { exportMentorMenteesExcel } from '../mentorship/mentorship.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

router.use(authenticate);

router.get('/departments', authorize(ROLES.ADMIN, ROLES.HOD), getDepartmentReport);
// Principal is institution-wide READ-ONLY and must not export full PII rosters;
// the individual PDF route already denies the same role.
router.get('/export/students', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), exportStudents);
router.get('/export/faculty', authorize(ROLES.ADMIN, ROLES.HOD), exportFaculty);
router.get('/export/csv', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), exportStudentsCsv);
router.get('/export/mentor-mentees', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), exportMentorMenteesExcel);

// Smart Reports & Export Centre (Step 17). Every role may open the catalogue;
// each role only sees the reports it is authorised to generate, and the
// download re-checks that same rule server-side.
router.get(
  '/exports',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getExportCatalogue
);
router.get(
  '/exports/:reportId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  downloadReportExport
);

export default router;
