import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  downloadGuestDocument,
  getGuestAbout,
  getGuestContact,
  getGuestDashboard,
  getGuestDocuments,
  getGuestFeatures,
  getGuestMentoringProcess,
} from './guest.controller.js';

const router = Router();

router.use(authenticate);
router.use(authorize(ROLES.GUEST));

router.get('/dashboard', getGuestDashboard);
router.get('/about', getGuestAbout);
router.get('/mentoring-process', getGuestMentoringProcess);
router.get('/features', getGuestFeatures);
router.get('/documents', getGuestDocuments);
router.get('/documents/:docId/download', downloadGuestDocument);
router.get('/contact', getGuestContact);

export default router;
