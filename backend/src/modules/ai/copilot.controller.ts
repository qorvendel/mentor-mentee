/**
 * ============================================================================
 * AI MENTOR COPILOT (STEP 11) — `POST /api/ai/copilot`
 * ============================================================================
 * ONE structured entry point for every Step-11 capability. The flow is always
 * the same and always server-first:
 *
 *   1. Validate the request (capability, studentId, text).
 *   2. Enforce the ROLE MATRIX for the capability.
 *   3. Resolve the target student through the CENTRAL access util
 *      (`loadAccessibleStudent`) — FACULTY own mentees, HOD own department,
 *      STUDENT strictly self, ADMIN full access — with an explicit READ-ONLY
 *      branch for PRINCIPAL (same precedent as Step 10). A client-supplied
 *      studentId is never trusted; it is re-checked against the caller's scope.
 *   4. Rate-limit the request (per user, per surface).
 *   5. Derive the VERIFIED FACTS server-side (copilot-context.service.ts).
 *   6. Ask the existing provider selector for ONE advisory generation. On any
 *      provider failure the response still carries the verified facts plus an
 *      honest, provider-neutral error — the bot never pretends it answered.
 *
 * NOTHING IS PERSISTED. No conversation, no record, no notification. The only
 * write per call is an audit-trail entry (who asked about which student).
 * GRAMMAR is the local rule engine: it reads only the caller's pasted text.
 */
import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { Student } from '../../models/index.js';
import { ROLES } from '../../config/constants.js';
import { isValidId } from '../../services/localId.js';
import {
  generateAiReply,
  aiErrorStatus,
  AiProviderError,
} from '../../services/ai-provider.service.js';
import { correctGrammarAndSpelling } from '../counselling/ai-assistant.service.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { loadAccessibleStudent } from '../../utils/access.util.js';
import { enforceAiRateLimit, AI_RATE_LIMIT_MESSAGE } from './ai-rate-limit.js';
import {
  COPILOT_CAPABILITIES,
  COPILOT_CAPABILITY_LABEL,
  COPILOT_CAPABILITY_ROLES,
  COPILOT_CAPABILITY_DENIED_MESSAGE,
  COPILOT_DISCLAIMER,
  COPILOT_SCOPE_LABEL,
  GRAMMAR_SCOPE_LABEL,
  buildCopilotSystemPrompt,
  buildCopilotUserMessage,
  copilotStudentLabel,
  isCopilotCapability,
  isStudentScopedCapability,
  type CopilotCapability,
} from './copilot.service.js';
import { buildCopilotStudentFacts } from './copilot-context.service.js';

/** Same ceiling the existing grammar-check endpoint enforces. */
const MAX_GRAMMAR_CHARS = 4000;

/** Audit action name for every copilot call (facts/text are never logged). */
const AUDIT_ACTION = 'AI_COPILOT';

/** Best-effort audit write: an audit failure must not mask a real result. */
async function auditCopilot(
  req: AuthRequest,
  capability: CopilotCapability,
  details: Record<string, unknown>
): Promise<void> {
  try {
    await logAudit({
      userId: req.user?.id,
      action: AUDIT_ACTION,
      entity: 'Student',
      entityId: String(details.studentId || capability),
      details: { capability, role: req.user?.role, ...details },
      req,
    } as any);
  } catch (err) {
    console.error('[ai-copilot] audit write failed:', (err as Error).message);
  }
}

function studentDto(student: any) {
  return {
    id: String(student._id),
    registerNumber: String(student.registerNumber || ''),
    fullName: String(student.fullName || ''),
  };
}

export async function runCopilot(req: AuthRequest, res: Response) {
  if (!req.user) return sendError(res, 'Authentication required.', 401);

  const body = (req.body || {}) as any;

  // ---- 1. Capability validation ------------------------------------------
  const capability = body.capability;
  if (!isCopilotCapability(capability)) {
    return sendError(
      res,
      `capability must be one of: ${COPILOT_CAPABILITIES.join(', ')}.`,
      400
    );
  }

  // ---- 2. Role matrix -----------------------------------------------------
  if (!COPILOT_CAPABILITY_ROLES[capability].includes(req.user.role as any)) {
    return sendError(
      res,
      capability === 'COUNSELLING_PREP'
        ? COPILOT_CAPABILITY_DENIED_MESSAGE
        : 'Your role may not use this capability.',
      403
    );
  }

  // ---- 2b. GRAMMAR: local engine, no student data, no provider ------------
  if (!isStudentScopedCapability(capability)) {
    const rawText = body.text;
    if (typeof rawText !== 'string') {
      return sendError(res, 'text (string) is required for grammar correction.', 400);
    }
    if (!rawText.trim()) {
      return sendError(res, 'text cannot be empty.', 400);
    }
    if (rawText.length > MAX_GRAMMAR_CHARS) {
      return sendError(res, `text must be at most ${MAX_GRAMMAR_CHARS} characters.`, 400);
    }
    if (!enforceAiRateLimit(req.user.id, 'copilot')) {
      return sendError(res, AI_RATE_LIMIT_MESSAGE, 429);
    }
    try {
      const grammar = await correctGrammarAndSpelling(rawText);
      await auditCopilot(req, capability, {
        textLength: rawText.length,
        hasCorrections: grammar.hasCorrections,
      });
      return sendSuccess(
        res,
        {
          capability,
          capabilityLabel: COPILOT_CAPABILITY_LABEL[capability],
          scopeLabel: GRAMMAR_SCOPE_LABEL,
          student: null,
          facts: [],
          recommendation: null,
          grammar,
          provider: null,
          model: null,
          aiError: null,
          disclaimer:
            'The original text is returned unchanged and is kept until you accept the correction. Nothing is saved to any record from this check.',
        },
        'Grammar check completed.'
      );
    } catch (err) {
      console.error('ai-copilot grammar error:', err);
      return sendError(res, 'Failed to check the text.', 500);
    }
  }

  // ---- 3. Resolve the ONE authorized student (server-side) ----------------
  const requestedRaw = typeof body.studentId === 'string' ? body.studentId.trim() : '';

  if (req.user.role === ROLES.STUDENT) {
    // Own record only: an explicit studentId must resolve to SELF; when it is
    // omitted the token's own student reference is used.
    if (requestedRaw && !isValidId(requestedRaw)) {
      return sendError(res, 'studentId must be a valid student id.', 400);
    }
    const ownRef = requestedRaw || String(req.user.studentId || '');
    if (!ownRef) {
      return sendError(res, 'No student profile is linked to this account.', 400);
    }
    const { student, decision } = await loadAccessibleStudent(req.user, ownRef);
    if (!student) return sendError(res, decision.message, decision.status);
    return finishStudentScoped(req, res, capability, student);
  }

  if (!requestedRaw) {
    return sendError(res, 'studentId is required for this capability.', 400);
  }
  if (!isValidId(requestedRaw)) {
    return sendError(res, 'studentId must be a valid student id.', 400);
  }

  if (req.user.role === ROLES.PRINCIPAL) {
    // View-only role with college-wide READ access (Step-10 precedent): the
    // id is a real object id and the record must exist, nothing else to scope.
    const student = await Student.findById(requestedRaw).lean();
    if (!student) return sendError(res, 'Student record not found.', 404);
    return finishStudentScoped(req, res, capability, student as any);
  }

  // FACULTY / HOD / ADMIN — central access util decides, never the client.
  const { student, decision } = await loadAccessibleStudent(req.user, requestedRaw);
  if (!student) return sendError(res, decision.message, decision.status);
  return finishStudentScoped(req, res, capability, student);
}

/**
 * Steps 4–6 for an already-authorized student: rate limit, derive verified
 * facts, one advisory generation, honest response.
 */
async function finishStudentScoped(
  req: AuthRequest,
  res: Response,
  capability: CopilotCapability,
  student: any
) {
  const user = req.user!;

  // ---- 4. Rate limit (after authorization so denials never eat quota) ----
  if (!enforceAiRateLimit(user.id, 'copilot')) {
    return sendError(res, AI_RATE_LIMIT_MESSAGE, 429);
  }

  // Re-load a lean, populated copy for fact building (department/batch names).
  const loaded = await Student.findById(student._id)
    .select(
      '_id registerNumber fullName department batch section year isActive clearedSubjects arrearHistory'
    )
    .populate('department', 'name code')
    .populate('batch', 'name')
    .lean();
  if (!loaded) return sendError(res, 'Student record not found.', 404);

  const scopeLabel = COPILOT_SCOPE_LABEL[user.role] || 'your authorized scope';
  const studentLabel = copilotStudentLabel(loaded as any);

  // ---- 5. Verified facts (server-derived; present even if the AI fails) ---
  let facts: string[];
  try {
    facts = await buildCopilotStudentFacts(loaded, capability, user.role);
  } catch (err) {
    console.error('ai-copilot fact builder error:', err);
    return sendError(res, 'Failed to derive the verified facts for this request.', 500);
  }

  // ---- 6. One advisory generation through the existing provider selector --
  try {
    const result = await generateAiReply([
      {
        role: 'system',
        content: buildCopilotSystemPrompt(user.role, scopeLabel, capability, facts),
      },
      { role: 'user', content: buildCopilotUserMessage(capability, studentLabel) },
    ]);

    await auditCopilot(req, capability, {
      studentId: String(loaded._id),
      provider: result.provider,
      model: result.model,
      recommendationLength: result.content.length,
      factCount: facts.length,
    });

    return sendSuccess(
      res,
      {
        capability,
        capabilityLabel: COPILOT_CAPABILITY_LABEL[capability],
        scopeLabel,
        student: studentDto(loaded),
        facts,
        recommendation: result.content,
        grammar: null,
        provider: result.provider,
        model: result.model,
        aiError: null,
        disclaimer: COPILOT_DISCLAIMER,
      },
      'Recommendation generated from verified facts.'
    );
  } catch (err) {
    if (err instanceof AiProviderError) {
      // Honest failure: the verified facts are still returned (they came from
      // the database, not the model), the recommendation is null, and the
      // error message is the provider-neutral copy already vetted for chat.
      await auditCopilot(req, capability, {
        studentId: String(loaded._id),
        aiErrorKind: err.kind,
        factCount: facts.length,
      });
      const status = aiErrorStatus(err.kind);
      return res.status(status).json({
        success: false,
        statusCode: status,
        message: err.message,
        errors: null,
        meta: { timestamp: new Date().toISOString() },
        data: {
          capability,
          capabilityLabel: COPILOT_CAPABILITY_LABEL[capability],
          scopeLabel,
          student: studentDto(loaded),
          facts,
          recommendation: null,
          grammar: null,
          provider: err.provider,
          model: null,
          aiError: { kind: err.kind, message: err.message },
          disclaimer: COPILOT_DISCLAIMER,
        },
      });
    }
    console.error('ai-copilot provider error:', err);
    return sendError(res, 'Failed to generate a recommendation.', 500);
  }
}
