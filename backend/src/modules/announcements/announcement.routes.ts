import { Router } from 'express';
import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncementById,
  getAnnouncements,
  updateAnnouncement,
} from './announcement.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

router.use(authenticate);

// Every authenticated role may read the notices aimed at it; audience/window
// checks happen in the controller against the verified token.
router.get('/', getAnnouncements);
router.get('/:id', getAnnouncementById);

// Publication is an institutional management action. `authorize(ADMIN)` also
// admits DIRECTOR; PRINCIPAL remains read-only and HOD/FACULTY/STUDENT cannot
// create, edit or remove college-wide notices.
router.post('/', authorize(ROLES.ADMIN), createAnnouncement);
router.patch('/:id', authorize(ROLES.ADMIN), updateAnnouncement);
router.delete('/:id', authorize(ROLES.ADMIN), deleteAnnouncement);

export default router;
