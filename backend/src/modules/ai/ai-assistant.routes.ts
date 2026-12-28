import { Router } from 'express';
import {
  getAiStatus,
  startConversation,
  listConversations,
  getConversation,
  deleteConversation,
  sendChatMessage,
} from './ai-assistant.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import { runCopilot } from './copilot.controller.js';

/**
 * ============================================================================
 * /api/ai — KSRCE AI Assistant (Gemini or Ollama, role-scoped, advisory only)
 * ============================================================================
 *
 * The provider is chosen server-side from configuration: Google Gemini when
 * `GEMINI_API_KEY` is set, otherwise the local Ollama server. The browser never
 * receives the key, and the vendor URL/model are never shipped to the client.
 *
 * Every endpoint requires authentication. The global `enforcePasswordChange`
 * middleware (mounted at `/api` before all routers) already refuses these
 * routes for flag-flagged first-login accounts, so the assistant cannot be
 * reached before the mandatory password change either.
 *
 * The AI is advisory and read-only: `/chat` only ever READS the caller's
 * authorized data (built server-side in ai-context.service) and stores the
 * transcript. No endpoint creates, edits or deletes student/mentoring/
 * academic records, and conversation ownership is enforced per request.
 *
 * Step 11 adds `/copilot` to this SAME surface: structured, task-scoped
 * advisory generation (academic summaries, early-warning explanations,
 * counselling preparation, growth-plan suggestions, follow-up
 * recommendations, progress summaries, note grammar checks). It reuses the
 * same provider selector, the same rate-limiting approach and the central
 * access util; it persists nothing at all.
 */
const router = Router();

router.use(authenticate, authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT));

router.get('/status', getAiStatus);
router.post('/conversations', startConversation);
router.get('/conversations', listConversations);
router.get('/conversations/:id', getConversation);
router.delete('/conversations/:id', deleteConversation);
router.post('/chat', sendChatMessage);

// AI Mentor Copilot (Step 11). Every capability re-checks the role matrix and
// re-resolves the target student's scope inside the handler.
router.post(
  '/copilot',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  runCopilot
);

export default router;