import { Router } from 'express';
import {
  getAdminDashboardStats,
  getDepartments,
  createDepartment,
  getBatches,
  createBatch,
  getFacultyList,
  createFaculty,
  toggleFacultyStatus,
  deleteFaculty,
  reassignFacultyDepartment,
  getSystemSettings,
  updateSystemSettings,
  getMenteesByMentor,
  getStudentsForAssignment,
  assignMenteesToMentor,
  removeAssignment,
  deleteAllDocuments,
} from './admin.controller.js';
import {
  getHodList,
  createHod,
  updateHod,
  setHodStatus,
  deleteHod,
} from './admin-hod.controller.js';
import {
  getDirectorList,
  createDirector,
  updateDirector,
  setDirectorStatus,
  resetDirectorPassword,
  getDirectorActivity,
} from './admin-director.controller.js';
import {
  getActiveArrearsDetails,
  getMentoringSessionsDetails,
  getUploadedDocumentsDetails,
} from './admin-dashboard-details.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize, authorizeExact } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getAdminIdentityEditRequests,
  reviewIdentityEditRequest,
} from '../students/student-edit-request.controller.js';
import {
  downloadStudentTemplateHandler,
  downloadFacultyTemplateHandler,
  validateStudentsHandler,
  validateFacultyHandler,
  importStudentsHandler,
  importFacultyHandler,
  downloadErrorReportHandler,
  bulkUploadFileMiddleware,
} from './bulk-upload.controller.js';
import {
  getFacultySelectionIds,
  bulkDeleteFaculty,
  bulkDownloadFacultyDocuments,
} from './faculty-bulk.controller.js';
import {
  exportAdminStudentsExcelHandler,
  exportAdminFacultyExcelHandler,
  exportAdminMentorsExcelHandler,
  exportAdminFacultyAndMentorsExcelHandler,
} from './admin-excel-export.controller.js';
import { invalidateUserSessions } from '../auth/auth.controller.js';

const router = Router();

// Secure all admin routes
router.use(authenticate);

// Dashboard statistics. College-wide aggregates plus the recent audit trail,
// so the endpoint is Admin/Director-only. HODs read their own department
// figures from the department-scoped /api/hod/dashboard surface instead.
router.get('/dashboard-stats', authorize(ROLES.ADMIN), getAdminDashboardStats);

// Statistics-card detail views. The overview cards are aggregates; clicking one
// opens the records behind the number. Only the three aggregates that have no
// college-wide list elsewhere live here — students/faculty reuse the existing
// paginated directory endpoints. ADMIN-only, like the stats they drill into.
router.get('/dashboard-details/active-arrears', authorize(ROLES.ADMIN), getActiveArrearsDetails);
router.get('/dashboard-details/mentoring-sessions', authorize(ROLES.ADMIN), getMentoringSessionsDetails);
router.get('/dashboard-details/documents', authorize(ROLES.ADMIN), getUploadedDocumentsDetails);

// Departments
// ADMIN only. Identity dropdowns for other roles now use the non-admin-safe
// `GET /api/reference/departments`, so this list — which carries student and
// faculty counts — is no longer reachable by a Student / Faculty / HOD account.
router.get('/departments', authorize(ROLES.ADMIN), getDepartments);
router.post('/departments', authorize(ROLES.ADMIN), createDepartment);

// Batches
router.get('/batches', authorize(ROLES.ADMIN), getBatches);
router.post('/batches', authorize(ROLES.ADMIN), createBatch);

// Faculty
router.get('/faculty', authorize(ROLES.ADMIN, ROLES.HOD), getFacultyList);
router.post('/faculty', authorize(ROLES.ADMIN), createFaculty);
router.patch('/faculty/:facultyId/toggle-status', authorize(ROLES.ADMIN), toggleFacultyStatus);
router.patch('/faculty/:facultyId/department', authorize(ROLES.ADMIN), reassignFacultyDepartment);
router.delete('/faculty/:facultyId', authorize(ROLES.ADMIN), deleteFaculty);

// Faculty / Mentor bulk actions. ADMIN plus HOD scoped to its own department;
// the controller re-validates every id and re-checks the department per record.
router.get('/faculty/selection/ids', authorize(ROLES.ADMIN, ROLES.HOD), getFacultySelectionIds);
router.post('/faculty/bulk-delete', authorize(ROLES.ADMIN, ROLES.HOD), bulkDeleteFaculty);
router.post('/faculty/bulk-documents', authorize(ROLES.ADMIN, ROLES.HOD), bulkDownloadFacultyDocuments);

// HOD Management — Admin/Director leadership administration. The Principal is
// read-only, so it is not admitted here. A HOD must never be able to mint, edit,
// deactivate or delete another HOD, and every handler below re-checks the role
// as well. Deactivate is a status flip only. `DELETE /hods/:hodId` is the ONE exception
// to "nothing here deletes a User": permanent deletion of an already-INACTIVE
// HOD is allowed ONLY for accounts on the reviewed demo-cleanup allowlist and
// only when no historical record references them (see `deleteHod`).
router.get('/hods', authorize(ROLES.ADMIN), getHodList);
router.post('/hods', authorize(ROLES.ADMIN), createHod);
router.put('/hods/:hodId', authorize(ROLES.ADMIN), updateHod);
router.patch('/hods/:hodId/status', authorize(ROLES.ADMIN), setHodStatus);
router.delete('/hods/:hodId', authorize(ROLES.ADMIN), deleteHod);

// Director Management — Administrative account surface for independent
// DIRECTOR users. Strictly Admin: every handler re-checks the role as defence in
// depth, so a Director or Principal cannot mint, edit or disable another
// Director account. Directors keep the same operational access as Admin
// everywhere else; this route only manages their identities.
router.get('/directors', authorizeExact(ROLES.ADMIN), getDirectorList);
router.post('/directors', authorizeExact(ROLES.ADMIN), createDirector);
router.put('/directors/:directorId', authorizeExact(ROLES.ADMIN), updateDirector);
router.patch('/directors/:directorId/status', authorizeExact(ROLES.ADMIN), setDirectorStatus);
router.post('/directors/:directorId/reset-password', authorizeExact(ROLES.ADMIN), resetDirectorPassword);
router.get('/directors/:directorId/activity', authorizeExact(ROLES.ADMIN), getDirectorActivity);

// Administrative session termination. Admin/Director-only at the router and
// again in the handler. Advances one user's token version; no bearer token is stored.
router.post('/users/:userId/invalidate-sessions', authorize(ROLES.ADMIN), invalidateUserSessions);

// Mentor/Mentee Assignment Management
router.get('/mentors/:mentorId/mentees', authorize(ROLES.ADMIN, ROLES.HOD), getMenteesByMentor);
router.get('/students', authorize(ROLES.ADMIN, ROLES.HOD), getStudentsForAssignment);
router.post('/mentors/:mentorId/assign-mentees', authorize(ROLES.ADMIN), assignMenteesToMentor);
router.patch('/mentor-assignments/:assignmentId/remove', authorize(ROLES.ADMIN), removeAssignment);

// Institutional Saturday Settings
router.get('/settings', authorize(ROLES.ADMIN), getSystemSettings);
router.put('/settings', authorize(ROLES.ADMIN), updateSystemSettings);

// Global purge of the Student Document repository.
// `authenticate` is applied router-wide above; `authorize(ROLES.ADMIN)` is the
// server-side guarantee that Student / Faculty / Mentor / HOD are rejected with
// 403 regardless of what the frontend renders.
router.delete('/documents/all', authorize(ROLES.ADMIN), deleteAllDocuments);

// Mentee Institutional Identity Edit Requests (Admin review)
router.get('/identity-edit-requests', authorize(ROLES.ADMIN), getAdminIdentityEditRequests);
router.put('/identity-edit-requests/:id/review', authorize(ROLES.ADMIN), reviewIdentityEditRequest);
router.patch('/identity-edit-requests/:id/review', authorize(ROLES.ADMIN), reviewIdentityEditRequest);

// Bulk Upload (Excel .xlsx only, Admin only)
// Route order matches the client (`api.bulkUpload.*`) and the documented contract:
// /bulk-upload/<type>/<action>.
router.get('/bulk-upload/students/template', authorize(ROLES.ADMIN), downloadStudentTemplateHandler);
router.get('/bulk-upload/faculty/template', authorize(ROLES.ADMIN), downloadFacultyTemplateHandler);
router.post('/bulk-upload/students/validate', authorize(ROLES.ADMIN), bulkUploadFileMiddleware, validateStudentsHandler);
router.post('/bulk-upload/faculty/validate', authorize(ROLES.ADMIN), bulkUploadFileMiddleware, validateFacultyHandler);
router.post('/bulk-upload/students/import', authorize(ROLES.ADMIN), bulkUploadFileMiddleware, importStudentsHandler);
router.post('/bulk-upload/faculty/import', authorize(ROLES.ADMIN), bulkUploadFileMiddleware, importFacultyHandler);
router.post('/bulk-upload/error-report', authorize(ROLES.ADMIN), downloadErrorReportHandler);
router.post('/bulk-upload/invalid-report', authorize(ROLES.ADMIN), downloadErrorReportHandler);

// Admin Master Excel Exports (template-aligned .xlsx workbooks, Admin/Director only)
router.get('/export/students', authorize(ROLES.ADMIN), exportAdminStudentsExcelHandler);
router.get('/export/faculty', authorize(ROLES.ADMIN), exportAdminFacultyExcelHandler);
router.get('/export/mentors', authorize(ROLES.ADMIN), exportAdminMentorsExcelHandler);
router.get('/export/faculty-and-mentors', authorize(ROLES.ADMIN), exportAdminFacultyAndMentorsExcelHandler);

export default router;
