import type { GoogleGenAI } from '@google/genai';
import { Router, type NextFunction, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth.ts';
import type { DatabaseStore } from '../db.ts';
import {
  orchestrateClaimFoundItem,
  orchestrateInitiateVerification,
  orchestrateSubmitVerificationAnswers,
} from '../agents/orchestratorAgent.ts';
import {
  claimMatchSchema,
  HttpError,
  isValidUuid,
  parsePagination,
  sanitizeMatchForViewer,
  submitAnswersSchema,
} from '../validation.ts';

export function createMatchRouter(
  store: DatabaseStore,
  aiClient?: GoogleGenAI | null
): Router {
  const router = Router();

  router.get('/matches', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
      const { limit, offset } = hasPagination
        ? parsePagination(req.query as Record<string, unknown>, 100, 250)
        : { limit: undefined, offset: 0 };

      const [matches, lostList, foundList, sessions] = await Promise.all([
        store.listMatches(limit, offset),
        store.listLostReports(),
        store.listFoundReports(),
        store.listVerificationSessions(),
      ]);

      const lostMap = new Map(lostList.map((l) => [l.id, l]));
      const foundMap = new Map(foundList.map((f) => [f.id, f]));
      const sessionByMatch = new Map(sessions.map((s) => [s.match_id, s]));

      const enriched = matches.map((m) =>
        sanitizeMatchForViewer(
          m,
          lostMap.get(m.lost_report_id),
          foundMap.get(m.found_report_id),
          sessionByMatch.get(m.id) || null,
          req.user
        )
      );
      res.json({ matches: enriched });
    } catch (err) {
      next(err);
    }
  });

  router.post('/matches/claim', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = claimMatchSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, parsed.error.issues[0]?.message || 'Both lost_report_id and found_report_id are required.');
      }
      const result = await orchestrateClaimFoundItem(
        {
          lostReportId: parsed.data.lost_report_id,
          foundReportId: parsed.data.found_report_id,
          actor: req.user!,
        },
        store,
        aiClient
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/matches/:id/verify', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!isValidUuid(req.params.id)) {
        throw new HttpError(400, 'Invalid match identifier.');
      }
      const session = await orchestrateInitiateVerification(
        req.params.id,
        req.user!,
        store,
        aiClient
      );
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/verification/:sessionId/submit',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!isValidUuid(req.params.sessionId)) {
          throw new HttpError(400, 'Invalid verification session identifier.');
        }
        const parsed = submitAnswersSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, 'Please answer every verification question.');
        }
        const session = await orchestrateSubmitVerificationAnswers(
          req.params.sessionId,
          parsed.data.answers,
          req.user!,
          store,
          aiClient
        );
        res.json({ session });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const notifications = await store.listNotificationsForUser(req.user!.id);
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/notifications/:id/read',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!isValidUuid(req.params.id)) {
          throw new HttpError(400, 'Invalid notification identifier.');
        }
        await store.markNotificationRead(req.params.id, req.user!.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/notifications/read-all',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await store.markAllNotificationsRead(req.user!.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
