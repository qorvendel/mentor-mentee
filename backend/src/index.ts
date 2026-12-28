import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { connectDB, disconnectDB, getStoreHealth } from './config/database.js';
import { ensureSystemBootstrap } from './database/bootstrap.js';
import { warmUpLexicon } from './modules/grammar/vocabulary/lexicon.js';
import { authenticate, enforcePasswordChange, enforceGuestReadOnly } from './middleware/auth.middleware.js';
import { serveLegacyUpload, UPLOADS_DIR } from './modules/documents/document.controller.js';
import { buildCorsOptions, resolveTrustProxy, isProduction } from './config/security.js';
import { gzipCompression } from './middleware/compression.middleware.js';
import { enforceProductionConfig } from './config/production-config.js';
import { apiRateLimit } from './middleware/api-rate-limit.middleware.js';
import {
  createPolicyLimiter,
  endpointRateLimit,
} from './middleware/endpoint-rate-limit.middleware.js';
import { dataDir } from './services/localStorage.service.js';
import { startBackupScheduler, stopBackupScheduler } from './services/backup-scheduler.service.js';
import { UPLOADS_BASE } from './config/storage.js';
// Optional MongoDB connectivity. Hybrid model façades register their canonical
// Mongoose models on import; reads/writes only prefer MongoDB after the
// persistence flag is enabled and a live connection has been established.
import {
  connectMongoIfConfigured,
  disconnectMongo,
  getMongoHealth,
} from './mongodb/connection.js';

import authRoutes from './modules/auth/auth.routes.js';
import passwordResetRoutes from './modules/password-reset/password-reset.routes.js';
import maintenanceRoutes from './modules/maintenance/maintenance.routes.js';
import { enforceMaintenance } from './middleware/maintenance.middleware.js';
import adminRoutes from './modules/admin/admin.routes.js';
import adminOverviewRoutes from './modules/admin/admin-overview.routes.js';
import subjectRoutes from './modules/subjects/subject.routes.js';
import referenceRoutes from './modules/reference/reference.routes.js';
import studentRoutes from './modules/students/student.routes.js';
import mentorshipRoutes from './modules/mentorship/mentorship.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import meetingRoutes from './modules/meetings/meeting.routes.js';
import counsellingRoutes from './modules/counselling/counselling.routes.js';
import aiAssistantRoutes from './modules/ai/ai-assistant.routes.js';
import hodRoutes from './modules/hod/hod.routes.js';
import progressRoutes from './modules/monthly-progress/progress.routes.js';
import notificationRoutes from './modules/notifications/notification.routes.js';
import announcementRoutes from './modules/announcements/announcement.routes.js';
import pdfRoutes from './modules/pdf/pdf.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import reportRoutes from './modules/reports/report.routes.js';
import documentRoutes from './modules/documents/document.routes.js';
import googleDriveRoutes from './modules/google-drive/google-drive.routes.js';
import {
  GOOGLE_DRIVE_CALLBACK_PATH,
  GOOGLE_DRIVE_ROUTE_PREFIX,
  isLocalDevelopmentAllowed,
} from './modules/google-drive/google-drive.config.js';
import schoolRoutes from './modules/schools/school.routes.js';
import studentProgressRoutes from './modules/student-progress/student-progress.routes.js';
import internalMarksRoutes from './modules/internal-marks/internal-marks.routes.js';
import placementRoutes from './modules/placements/placement.routes.js';
import achievementRoutes from './modules/achievements/achievement.routes.js';
import leaderboardRoutes from './modules/leaderboard/leaderboard.routes.js';
import earlyWarningRoutes from './modules/early-warning/early-warning.routes.js';
import growthTimelineRoutes from './modules/growth-timeline/growth-timeline.routes.js';
import followUpRoutes from './modules/follow-ups/follow-up.routes.js';
import growthPlanRoutes from './modules/growth-plans/growth-plan.routes.js';
import placementReadinessRoutes from './modules/placement-readiness/placement-readiness.routes.js';
import certificateRoutes from './modules/certificates/certificate.routes.js';
import snhRoutes from './modules/snh/snh.routes.js';
import guestRoutes from './modules/guest/guest.routes.js';
import academicYearRoutes from './modules/academic-year/promotion.routes.js';
import platformDeveloperRoutes from './modules/platform-developer/platform-developer.routes.js';
import collegeConfigRoutes from './modules/platform-developer/college-config.routes.js';
import {
  scheduleMeetingNotificationSync,
} from './modules/notifications/notification.service.js';
import { scheduleFollowUpReminderSync } from './modules/follow-ups/follow-up.service.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5050;

// Trust the reverse proxy only when explicitly configured (e.g. TRUST_PROXY=1
// on Render). Without this, every user shares the proxy's IP and the login
// throttle can lock out unrelated accounts.
const trustProxy = resolveTrustProxy(process.env.TRUST_PROXY);
if (trustProxy !== null) {
  app.set('trust proxy', trustProxy);
}

// Lightweight request timing (no sensitive data)
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    if (ms > 500 && process.env.NODE_ENV !== 'test') {
      // `req.originalUrl` includes the query string. Student search accepts a
      // name, register number or email in `search`, so logging it verbatim wrote
      // PII into server logs whenever a request was slow. Log the path only.
      console.log(`[slow] ${req.method} ${req.path} ${res.statusCode} ${ms}ms`);
    }
  });
  next();
});

// Security & Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: false,
  })
);
app.use(cors(buildCorsOptions(process.env.CLIENT_URL, isProduction())));
app.use(gzipCompression);
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// ---------------------------------------------------------------------------
// Document storage is PRIVATE student data.
// The previous public `express.static('/uploads')` mount allowed anyone holding
// a URL to read any student's certificates. It is replaced by an authenticated,
// ownership-checked handler that resolves the file through its StudentDocument
// record, so existing stored fileUrl values keep working without being public.
// ---------------------------------------------------------------------------
// Private file reads still get a download budget before authentication so an
// anonymous flood of upload URLs cannot bypass the API limiter.
app.get('/uploads/*', createPolicyLimiter('download'), enforceMaintenance, enforcePasswordChange, authenticate, (req, res, next) => {
  const params = req.params as Record<string, string | undefined>;
  const wildcard = params['0'] ?? params['splat'];
  if (wildcard) (req.params as any)[0] = wildcard;
  return serveLegacyUpload(req as any, res).catch(next);
});

// Coarse request budget for expensive endpoints (production only).
app.use('/api', apiRateLimit);

// Institutional Database Health Check Endpoint (Requirement 13)
app.get('/api/health', (req, res) => {
  const health = getStoreHealth();
  if (health.healthy) {
    return res.status(200).json({
      status: 'ok',
      database: health.database,
      storage: { healthy: true, writer: health.writer },
    });
  }

  return res.status(503).json({
    status: 'error',
    database: health.database,
    storage: {
      healthy: false,
      issues: health.issues,
      writer: health.writer,
      ...(health.lastWriteErrorAt ? { lastWriteErrorAt: health.lastWriteErrorAt } : {}),
    },
  });
});

// Optional MongoDB connectivity health check (Phase 3). This verifies the
// configured target with a real ping, never opens a connection on demand, and
// reports a redacted URI. Local JSON/file storage remains authoritative.
app.get('/api/health/mongodb', async (_req, res) => {
  try {
    const health = await getMongoHealth();
    return res.status(health.healthy ? 200 : 503).json({
      status: health.status,
      healthy: health.healthy,
      configured: health.configured,
      connected: health.connected,
      database: health.database,
      source: health.source,
      uri: health.uri,
      message: health.message,
      ...(health.error && process.env.NODE_ENV !== 'production' ? { error: health.error } : {}),
    });
  } catch (error) {
    return res.status(503).json({
      status: 'error',
      healthy: false,
      configured: true,
      connected: false,
      message: 'MongoDB health check could not be completed.',
      ...(process.env.NODE_ENV !== 'production'
        ? { error: error instanceof Error ? error.message : String(error) }
        : {}),
    });
  }
});

// Guard: API routes require the local store to be open AND currently healthy.
// A disk that fills or a collection that becomes corrupt after boot must not
// keep serving writes while health reports success.
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/health/mongodb') return next();
  const health = getStoreHealth();
  if (!health.healthy) {
    return res.status(503).json({
      success: false,
      statusCode: 503,
      message: 'Service Unavailable: the local data store is not writable on this host. Please try again later.',
    });
  }
  next();
});

// Guard: Maintenance mode enforcement. Mounted before every business router
// so non-admin access to business APIs is refused with HTTP 503 while
// maintenance is ON. Auth, health, the public maintenance status endpoint and
// the admin settings control surface remain reachable (the middleware's
// allowlist); route-level `authenticate`/`authorize` still perform the real
// session and role validation.
app.use('/api', enforceMaintenance);

// Guard: an account flagged `mustChangePassword` may only reach the allow-listed
// authentication routes until it sets a new password. Mounted before every
// business router so it cannot be bypassed by any one module's own guard.
app.use('/api', enforcePasswordChange);
// Guest demo accounts are read-only and must never mutate real/demo stores via API.
app.use('/api', enforceGuestReadOnly);

// Per-surface budgets (login/auth, password, search, files, counselling,
// exports, general traffic). The login brute-force middleware and the coarse
// production API budget above are unchanged; this layer is additive.
app.use('/api', endpointRateLimit);

// Mount Institutional API Modules
// Maintenance status is public and never blocked by maintenance mode, so it is
// mounted before the general enforcement guard can see it.
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/auth', authRoutes);
// Admin-controlled password reset workflow. Public request/status routes are
// identity-verified and rate-limited; all management routes are Admin-exact.
app.use('/api/password-reset', passwordResetRoutes);
// College-wide mentoring dashboard. Registered BEFORE the general `/api/admin`
// router so its ADMIN-only guard is the first handler that ever sees the
// request, and so the dashboard surface is auditable in one place.
app.use('/api/admin/overview', adminOverviewRoutes);
// Subject catalogue (Admin). Registered BEFORE the general `/api/admin` router
// so `/api/admin/subjects` is matched here first, never by a wildcard below.
app.use('/api/admin/subjects', subjectRoutes);
app.use('/api/hod/subjects', subjectRoutes);
app.use('/api/admin', adminRoutes);
// Non-admin-safe reference lists (departments / batches) for any authenticated
// user. Identity dropdowns must not depend on an ADMIN-only route.
app.use('/api/reference', referenceRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/mentorship', mentorshipRoutes);
app.use('/api/mentor', mentorshipRoutes); // Alias for mentor-scoped paths
app.use('/api/snh', snhRoutes);
// Dedicated Guest demo API (GUEST role only, read-only, isolated demo data).
app.use('/api/guest', guestRoutes);
// Academic-year promotion: read for Admin + HOD, confirmation Admin-only.
app.use('/api/academic-year', academicYearRoutes);
app.use('/api/meetings', meetingRoutes);
app.use('/api/counselling', counsellingRoutes);
app.use('/api/hod', hodRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/notifications', notificationRoutes);
// Announcements — role-aware institutional notices. Management is Admin/Director
// only; reads are filtered by the caller's role, department and publication window.
app.use('/api/announcements', announcementRoutes);
app.use('/api/pdf', pdfRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/documents', documentRoutes);
// Google Drive OAuth 2.0 integration (LOCAL DEVELOPMENT ONLY). Disabled outside
// local development; tokens are encrypted server-side and never returned.
app.use(GOOGLE_DRIVE_ROUTE_PREFIX, googleDriveRoutes);
// Achievement & Certificate Intelligence (Step 13) — READ-ONLY reporting over
// the existing certificate stores: the de-duplicated archive with full details
// and the audit-derived status timeline. Verification decisions keep flowing
// through the documents / student-progress state machines, and points keep
// flowing through the leaderboard engine; this router changes neither.
app.use('/api/certificates', certificateRoutes);
app.use('/api/schools', schoolRoutes);
app.use('/api/student/progress', studentProgressRoutes);
app.use('/api/students/progress', studentProgressRoutes);
// Internal marks + Admin-controlled mark entry (permission, subject-wise marks,
// post-expiry correction requests). Server-authoritative expiry lives here.
app.use('/api/marks', internalMarksRoutes);
app.use('/api/internal-marks', internalMarksRoutes);

// Placement monitoring (final-year students), achievement points and the
// deterministic achievement leaderboard. Scope is enforced per request.
app.use('/api/placements', placementRoutes);
app.use('/api/achievements', achievementRoutes);
app.use('/api/leaderboard', leaderboardRoutes);

// Early Warning System — consolidated at-risk dashboard combining verified
// marks-decline (IA1→IA2) and active-arrear signals, plus mentor follow-up.
// Scope is resolved per request (student self, mentor mentees, HOD department,
// Admin/Principal institution-wide). Attendance alerts are intentionally
// deferred and no attendance signal exists in this surface.
app.use('/api/early-warning', earlyWarningRoutes);

// Smart Follow-up & Reminder (Step 9) — dated mentor action items with
// SERVER-derived urgency (overdue is never stored) and idempotent in-app
// reminder notifications to the responsible mentor. Scope is resolved per
// request (student self, mentor mentees, HOD department, Admin/Principal
// institution-wide); writes are refused to STUDENT and PRINCIPAL by role.
app.use('/api/follow-ups', followUpRoutes);

// Student Growth Plan (Step 10) — mentor-set goals per student across the
// existing 5 mentoring domains, with SERVER-derived plan progress (completion
// percentage and overdue/urgency are never stored or client-supplied). Scope
// is resolved per request (student self read-only, mentor mentees, HOD
// department, Admin/Principal institution-wide); writes are refused to
// STUDENT and PRINCIPAL by role. No notifications or email are generated.
app.use('/api/growth-plans', growthPlanRoutes);

// Placement Readiness Tracker (Step 12) — the placement-PREPARATION checklist
// (resume / skills / aptitude / communication / projects / mock interviews /
// career goals) plus two SERVER-DERIVED read-only categories (verified
// certifications, documented final-year eligibility). No readiness percentage
// exists anywhere in this surface. Scope is resolved per request (student self,
// mentor mentees, HOD department, Admin/Principal institution-wide); PRINCIPAL
// is view-only and the two derived categories refuse every write.
app.use('/api/placement-readiness', placementReadinessRoutes);

// Student Growth Timeline — one chronological, record-backed view merging
// academic marks/results, counselling, achievements, certificates, skills,
// mentor follow-ups and verified milestones. Read-only; scope + counselling
// privacy are resolved per request.
app.use('/api/growth-timeline', growthTimelineRoutes);

// Qorvendel Platform Developer APIs (Developer-only, role enforced server-side).
app.use('/api/platform-developer', platformDeveloperRoutes);

// College branding & theme configuration (public read, Developer-only write).
app.use('/api/platform-developer', collegeConfigRoutes);

// Institution Analytics — Principal/Admin institution-wide, HOD own department,
// Faculty assigned mentees. Read-only by construction (no mutation route on the
// router); every metric definition ships with the payload so the dashboards
// never restate a rule in their own words.
app.use('/api/analytics', analyticsRoutes);

// Ollama-backed AI assistant (role-scoped, advisory only, own-conversation
// ownership enforced per request). Mounted after the password-change gate, so
// flagged accounts are refused before reaching it.
app.use('/api/ai', aiAssistantRoutes);

// Catch-all 404 for unmatched API routes
app.all('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    statusCode: 404,
    message: `API endpoint '${req.method} ${req.path}' not found.`,
    meta: { timestamp: new Date().toISOString() },
  });
});

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled Server Error:', err);
  // A download may fail after its headers/body have started. Calling json()
  // again would throw a second error and can corrupt the stream; stop here.
  if (res.headersSent) return next(err);
  const status = Number(err.status || err.statusCode) || 500;
  // In production or for 500s, never expose raw exception stack traces or DB errors to client
  const safeMessage = status === 500
    ? 'Something went wrong on our side. Please try again later.'
    : (err.message || 'An unexpected institutional error occurred.');

  res.status(status).json({
    success: false,
    statusCode: status,
    message: safeMessage,
    meta: { timestamp: new Date().toISOString() },
  });
});

// Server Initialization
let httpServer: ReturnType<typeof app.listen> | null = null;
let shuttingDown = false;

function positiveTimeout(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Last-resort crash handling. Express 4 does not forward every rejected async
// handler to the error middleware, so an unhandled rejection must never leave a
// half-updated JSON store running with no operator notification.
process.on('unhandledRejection', (reason) => {
  console.error('[fatal] Unhandled promise rejection:', reason);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  console.error('[fatal] Uncaught exception:', err);
  process.exit(1);
});

async function startServer() {
  try {
    // 0. Fail closed on unsafe production configuration (missing JWT secret or
    //    CORS allowlist). Temporary JSON storage on an ephemeral volume is
    //    allowed; development keeps its permissive defaults.
    enforceProductionConfig({
      dataDir: dataDir(),
      uploadsDir: UPLOADS_BASE,
      allowInsecure: process.env.ALLOW_INSECURE_PRODUCTION_START === '1',
    });

    // 1. Open the local file store and prove the data directory is writable.
    //    It remains the only store serving requests in this phase.
    await connectDB();

    // 1b. Open optional MongoDB connectivity in the background when configured.
    //     Never await a remote atlas selection timeout on the startup path: a
    //     missing/unreachable MongoDB must not delay or break the existing app.
    void connectMongoIfConfigured().then((result) => {
      if (result.status === 'not_configured') {
        console.info('MongoDB not configured; local file storage remains authoritative.');
      }
      // `connected` and `failed` are already logged by the connection module.
    });

    // 2. Apply non-destructive system defaults (Admin account, Feeder schools, master lookups)
    await ensureSystemBootstrap();

    // 2b. Arm scheduled off-host backups only when an operator explicitly
    //     configures them. None of these variables are required for the
    //     temporary JSON store on the free plan.
    startBackupScheduler();

    // 3. Start automatic reminder synchronisation. Reminders must fire
    //    without an operator pressing a button, so the schedulers run at boot
    //    and then hourly. They share their logic with the manual endpoints and
    //    with the immediate sync each follow-up create/update triggers.
    scheduleMeetingNotificationSync();
    scheduleFollowUpReminderSync();

    // 4. Warm the grammar lexicon once, off the request path, so the first
    //    writing-assistant request does not pay the one-time dictionary load.
    //    Non-fatal: if the data files are missing the engine degrades to its
    //    curated rules and logs a warning (see lexicon.ts).
    const lexStats = warmUpLexicon();
    if (lexStats.available) {
      console.log(
        `Grammar lexicon ready: ${lexStats.wordCount.toLocaleString()} words, ` +
          `${lexStats.frequencyCount.toLocaleString()} ranked, loaded in ${lexStats.loadMs}ms.`
      );
    }

    // 5. Start listening for incoming API requests
    httpServer = app.listen(PORT, () => {
      console.log(`============================================================`);
      console.log(`KSRCE Digital Mentor-Mentee Management Server`);
      console.log(`K.S.R. College of Engineering (Tiruchengode)`);
      console.log(`Running on: http://localhost:${PORT}`);
      console.log(`Health endpoint: http://localhost:${PORT}/api/health`);
      console.log(`MongoDB health: http://localhost:${PORT}/api/health/mongodb`);
      if (isLocalDevelopmentAllowed()) {
        console.log(`Google Drive OAuth callback (local dev): http://localhost:${PORT}${GOOGLE_DRIVE_CALLBACK_PATH}`);
      }
      console.log(`Secure document storage (authenticated): ${UPLOADS_DIR}`);
      console.log(`============================================================`);
      console.warn(
        'Temporary local file storage. Replace with a persistent database/storage implementation ' +
          'before production deployment.'
      );
      console.warn(
        'TEMPORARY LOCAL FILE STORAGE. Records live as JSON in backend/data and uploads as files ' +
          'in backend/storage/uploads. Both are lost on a redeploy or a change of host unless ' +
          'DATA_DIR / UPLOADS_DIR point at a persistent volume.'
      );
    });

    // Bound slow headers and whole requests so a stalled client or a long PDF
    // cannot hold an event-loop slot forever. Values are configurable because
    // large dossier exports legitimately take longer than short API calls.
    httpServer.headersTimeout = positiveTimeout('HEADERS_TIMEOUT_MS', 10_000);
    httpServer.requestTimeout = positiveTimeout('REQUEST_TIMEOUT_MS', 120_000);
    httpServer.keepAliveTimeout = 5_000;

    async function shutdown(signal: string): Promise<void> {
      if (shuttingDown || !httpServer) return;
      shuttingDown = true;
      console.log(`\nReceived ${signal}. Closing HTTP listener and draining JSON writes...`);

      const hardExit = setTimeout(() => {
        console.error('Graceful shutdown timed out; exiting with code 1.');
        process.exit(1);
      }, 10_000);
      hardExit.unref();

      try {
        await new Promise<void>((resolve, reject) => {
          httpServer!.close((err) => (err ? reject(err) : resolve()));
          httpServer!.closeAllConnections?.();
        });
        stopBackupScheduler();
        await disconnectMongo();
        await disconnectDB();
        clearTimeout(hardExit);
        console.log('Shutdown complete.');
        process.exit(0);
      } catch (err: any) {
        clearTimeout(hardExit);
        console.error('Error during graceful shutdown:', err?.message || err);
        process.exit(1);
      }
    }

    process.once('SIGINT', () => void shutdown('SIGINT'));
    process.once('SIGTERM', () => void shutdown('SIGTERM'));
  } catch (err: any) {
    console.error('Failed to initialize server:', err.message);
    process.exit(1);
  }
}

startServer();

export default app;

