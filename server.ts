import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import {
  attachUserMiddleware,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  requireStaffOrAdmin,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { config, hasRealGeminiKey } from './server/config.ts';
import { db } from './server/db.ts';
import {
  orchestrateAdminDecision,
  orchestrateClaimFoundItem,
  orchestrateInitiateVerification,
  orchestrateMarkLostRecovered,
  orchestrateNewFoundReport,
  orchestrateNewLostReport,
  orchestrateSubmitVerificationAnswers,
} from './server/agents/orchestratorAgent.ts';
import type { LostReport, SystemCapabilities, UserProfile } from './src/shared/types.ts';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images up to 5MB are allowed.'));
    }
  },
});

function sanitizeLostReport(
  report: LostReport,
  viewer?: UserProfile
): Omit<LostReport, 'private_verification_details'> & { private_verification_details?: string } {
  const canViewPrivate =
    viewer &&
    (viewer.id === report.reporter_id || viewer.role === 'admin' || viewer.role === 'staff');
  if (canViewPrivate) {
    return report;
  }
  const { private_verification_details: _hidden, ...publicFields } = report;
  return publicFields;
}

const recentSubmissions = new Map<string, number>();
function checkDuplicateSubmission(userId: string, kind: string, itemName: string, location: string): boolean {
  const key = `${userId}:${kind}:${itemName.toLowerCase().trim()}:${location.toLowerCase().trim()}`;
  const last = recentSubmissions.get(key);
  const now = Date.now();
  if (last && now - last < 90_000) {
    return true;
  }
  recentSubmissions.set(key, now);
  return false;
}

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(100),
  full_name: z.string().min(2).max(80),
  role: z.enum(['student', 'staff']).optional().default('student'),
  campus_id: z.string().max(40).optional(),
  department: z.string().max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const lostReportSchema = z.object({
  item_name: z.string().min(2).max(120),
  category: z.string().min(2).max(60),
  description: z.string().min(5).max(1500),
  lost_at: z.string().min(4),
  location: z.string().min(2).max(120),
  primary_color: z.string().min(2).max(40),
  brand: z.string().max(60).optional().default(''),
  distinctive_features: z.string().max(500).optional().default(''),
  private_verification_details: z.string().min(4).max(1000),
});

const foundReportSchema = z.object({
  item_name: z.string().min(2).max(120),
  category: z.string().min(2).max(60),
  description: z.string().min(5).max(1500),
  found_at: z.string().min(4),
  location: z.string().min(2).max(120),
  primary_color: z.string().min(2).max(40),
  brand: z.string().max(60).optional().default(''),
  visible_characteristics: z.string().max(500).optional().default(''),
  storage_location: z.string().min(2).max(160),
});

const submitAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        question_id: z.string().min(1),
        answer_text: z.string().min(1).max(1000),
      })
    )
    .min(1),
});

const adminDecisionSchema = z.object({
  decision: z.enum(['approve_recovery', 'flag_dispute', 'reject']),
  notes: z.string().max(1000).optional().default(''),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again shortly.' },
  });

  app.use('/api', apiLimiter);
  app.use(express.json({ limit: '2mb' }));
  app.use(attachUserMiddleware);

  // Serve locally uploaded images safely (when Supabase Storage is not configured)
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const uploadsDir = db.getUploadsDir();
    const safeName = path.basename(req.params.filename);
    const resolved = path.resolve(uploadsDir, safeName);
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/capabilities', async (_req, res, next) => {
    try {
      const supabaseReady = await db.isSupabaseReady();
      const caps: SystemCapabilities = {
        ai_mode: hasRealGeminiKey() ? 'gemini' : 'demo-mock',
        gemini_model: config.geminiModel,
        persistence_mode: supabaseReady ? 'supabase' : 'local-demo-db',
        supabase_needs_migration: db.isSupabaseSchemaMissing(),
        match_threshold: config.matchThreshold,
      };
      res.json(caps);
    } catch (err) {
      next(err);
    }
  });

  // --- Auth Routes ---
  app.post('/api/auth/signup', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup fields.' });
        return;
      }
      const existing = await db.getProfileByEmail(parsed.data.email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      const user = await db.createProfileWithPassword(
        {
          email: parsed.data.email,
          full_name: parsed.data.full_name,
          role: parsed.data.role,
          campus_id: parsed.data.campus_id,
          department: parsed.data.department,
        },
        hashPassword(parsed.data.password),
        parsed.data.password
      );
      const token = signSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      res.status(201).json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid email and password are required.' });
        return;
      }

      let user: UserProfile | null = null;
      if (await db.isSupabaseReady()) {
        user = await db.verifySupabasePasswordLogin(parsed.data.email, parsed.data.password);
        if (!user) {
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }
      } else {
        user = await db.getProfileByEmail(parsed.data.email);
        if (!user) {
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }
        const hash = await db.getPasswordHash(user.id);
        if (!hash || !verifyPassword(parsed.data.password, hash)) {
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }
      }

      const token = signSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      res.json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/demo-login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const email = String(req.body?.email || '').trim();
      if (!email) {
        res.status(400).json({ error: 'Demo user email is required.' });
        return;
      }
      const user = await db.ensureDemoProfileByEmail(email);
      if (!user || !user.is_demo) {
        res.status(404).json({ error: 'Demo account not found.' });
        return;
      }
      const token = signSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      res.json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user || null });
  });

  // --- Stats & Public/Workspace Data ---
  app.get('/api/stats', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const stats = await db.getStats();
      res.json(stats);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/items', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [lostRaw, found] = await Promise.all([db.listLostReports(), db.listFoundReports()]);
      const lost = lostRaw.map((r) => sanitizeLostReport(r, req.user));
      res.json({ lost, found });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/items/:type/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { type, id } = req.params;
      if (type === 'lost') {
        const item = await db.getLostReportById(id);
        if (!item) {
          res.status(404).json({ error: 'Lost report not found.' });
          return;
        }
        res.json({ type: 'lost', item: sanitizeLostReport(item, req.user) });
        return;
      }
      if (type === 'found') {
        const item = await db.getFoundReportById(id);
        if (!item) {
          res.status(404).json({ error: 'Found report not found.' });
          return;
        }
        res.json({ type: 'found', item });
        return;
      }
      res.status(400).json({ error: 'Invalid item type.' });
    } catch (err) {
      next(err);
    }
  });

  // --- Reporting Routes ---
  app.post(
    '/api/reports/lost',
    requireAuth,
    upload.single('image'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const parsed = lostReportSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid lost report fields.' });
          return;
        }
        if (
          checkDuplicateSubmission(
            req.user!.id,
            'lost',
            parsed.data.item_name,
            parsed.data.location
          )
        ) {
          res.status(409).json({ error: 'Duplicate report detected. Your recent report is already logged.' });
          return;
        }
        const result = await orchestrateNewLostReport({
          user: req.user!,
          ...parsed.data,
          file: req.file
            ? {
                buffer: req.file.buffer,
                originalname: req.file.originalname,
                mimetype: req.file.mimetype,
              }
            : undefined,
        });
        res.status(201).json({
          report: sanitizeLostReport(result.report, req.user),
          matches: result.matches,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/reports/found',
    requireAuth,
    upload.single('image'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const parsed = foundReportSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid found report fields.' });
          return;
        }
        if (
          checkDuplicateSubmission(
            req.user!.id,
            'found',
            parsed.data.item_name,
            parsed.data.location
          )
        ) {
          res.status(409).json({ error: 'Duplicate report detected. Your recent report is already logged.' });
          return;
        }
        const result = await orchestrateNewFoundReport({
          user: req.user!,
          ...parsed.data,
          file: req.file
            ? {
                buffer: req.file.buffer,
                originalname: req.file.originalname,
                mimetype: req.file.mimetype,
              }
            : undefined,
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/reports/lost/:id/recover',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 600) : '';
        const result = await orchestrateMarkLostRecovered({
          lostReportId: req.params.id,
          actor: req.user!,
          notes,
        });
        res.json({
          status: result.status,
          report: sanitizeLostReport(result.report, req.user),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Could not mark item recovered.' });
      }
    }
  );

  // --- Matches & Verification ---
  app.get('/api/matches', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [matches, lostList, foundList, sessions] = await Promise.all([
        db.listMatches(),
        db.listLostReports(),
        db.listFoundReports(),
        db.listVerificationSessions(),
      ]);

      const enriched = matches.map((m) => {
        const lost = lostList.find((l) => l.id === m.lost_report_id);
        const found = foundList.find((f) => f.id === m.found_report_id);
        const session = sessions.find((s) => s.match_id === m.id) || null;
        return {
          ...m,
          lost_report: lost ? sanitizeLostReport(lost, req.user) : undefined,
          found_report: found,
          verification_session: session,
        };
      });
      res.json({ matches: enriched });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/claim', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const lostReportId = String(req.body?.lost_report_id || '').trim();
    const foundReportId = String(req.body?.found_report_id || '').trim();
    if (!lostReportId || !foundReportId) {
      res.status(400).json({ error: 'Both lost_report_id and found_report_id are required.' });
      return;
    }
    try {
      const result = await orchestrateClaimFoundItem({
        lostReportId,
        foundReportId,
        actor: req.user!,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Claim initiation failed.' });
    }
  });

  app.post('/api/matches/:id/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const session = await orchestrateInitiateVerification(req.params.id, req.user!);
      res.status(201).json({ session });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Verification failed.' });
    }
  });

  app.post(
    '/api/verification/:sessionId/submit',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = submitAnswersSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please answer every verification question.' });
        return;
      }
      try {
        const session = await orchestrateSubmitVerificationAnswers(
          req.params.sessionId,
          parsed.data.answers,
          req.user!
        );
        res.json({ session });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Submission failed.' });
      }
    }
  );

  // --- Notifications ---
  app.get('/api/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const notifications = await db.listNotificationsForUser(req.user!.id);
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/notifications/:id/read',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await db.markNotificationRead(req.params.id, req.user!.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/notifications/read-all',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await db.markAllNotificationsRead(req.user!.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Agent Execution Logs ---
  app.get('/api/agents/logs', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const logs = await db.listAgentLogs(50);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  // --- Admin & Staff Dashboard ---
  app.get(
    '/api/admin/overview',
    requireStaffOrAdmin,
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const [users, lost_reports, found_reports, matches, sessions, recovery_records, logs, stats] =
          await Promise.all([
            db.listProfiles(),
            db.listLostReports(),
            db.listFoundReports(),
            db.listMatches(),
            db.listVerificationSessions(),
            db.listRecoveryRecords(),
            db.listAgentLogs(60),
            db.getStats(),
          ]);

        // Enrich verification sessions with confidential owner notes strictly for staff/admin review
        const enrichedSessions = sessions.map((s) => {
          const m = matches.find((item) => item.id === s.match_id);
          const lost = m ? lost_reports.find((l) => l.id === m.lost_report_id) : undefined;
          const found = m ? found_reports.find((f) => f.id === m.found_report_id) : undefined;
          return {
            ...s,
            item_name: lost?.item_name || found?.item_name || 'Item',
            storage_location: found?.storage_location || 'Campus Security Desk',
            owner_private_details: lost?.private_verification_details || '',
          };
        });

        res.json({
          stats,
          users,
          lost_reports,
          found_reports,
          matches,
          sessions: enrichedSessions,
          recovery_records,
          logs,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/verification/:sessionId/decision',
    requireStaffOrAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = adminDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid decision payload.' });
        return;
      }
      try {
        const result = await orchestrateAdminDecision({
          sessionId: req.params.sessionId,
          decision: parsed.data.decision,
          reviewer: req.user!,
          notes: parsed.data.notes,
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Decision failed.' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:userId/role',
    requireStaffOrAdmin,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (req.user!.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can change user roles.' });
          return;
        }
        const role = req.body?.role;
        if (!['student', 'staff', 'admin'].includes(role)) {
          res.status(400).json({ error: 'Invalid role.' });
          return;
        }
        const updated = await db.updateProfileRole(req.params.userId, role);
        if (!updated) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        res.json({ user: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Global API error handler (multer size/type errors, unexpected exceptions)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    const status = message.includes('File too large') || message.includes('Only JPEG') ? 400 : 500;
    res.status(status).json({ error: message });
  });

  // Frontend Vite middleware in dev / static dist in prod
  if (!config.isProd) {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
        },
        appType: 'spa',
      })
    );
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`The Lost & Found Detective running on http://0.0.0.0:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
