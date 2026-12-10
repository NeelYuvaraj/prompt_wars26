import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireStaffOrAdmin, type AuthenticatedRequest } from '../auth.ts';
import type { DatabaseStore } from '../db.ts';
import { orchestrateAdminDecision } from '../agents/orchestratorAgent.ts';
import {
  adminDecisionSchema,
  HttpError,
  isValidUuid,
  parsePagination,
  updateRoleSchema,
} from '../validation.ts';

export function createAdminRouter(store: DatabaseStore): Router {
  const router = Router();

  router.get('/agents/logs', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit } = parsePagination(req.query as Record<string, unknown>, 50, 200);
      const logs = await store.listAgentLogs(limit);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/admin/overview',
    requireStaffOrAdmin,
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const [users, lost_reports, found_reports, matches, sessions, recovery_records, logs, stats] =
          await Promise.all([
            store.listProfiles(),
            store.listLostReports(),
            store.listFoundReports(),
            store.listMatches(),
            store.listVerificationSessions(),
            store.listRecoveryRecords(),
            store.listAgentLogs(60),
            store.getStats(),
          ]);

        const matchMap = new Map(matches.map((item) => [item.id, item]));
        const lostMap = new Map(lost_reports.map((l) => [l.id, l]));
        const foundMap = new Map(found_reports.map((f) => [f.id, f]));

        // Enrich verification sessions with confidential owner notes strictly for staff/admin review
        const enrichedSessions = sessions.map((s) => {
          const m = matchMap.get(s.match_id);
          const lost = m ? lostMap.get(m.lost_report_id) : undefined;
          const found = m ? foundMap.get(m.found_report_id) : undefined;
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

  router.post(
    '/admin/verification/:sessionId/decision',
    requireStaffOrAdmin,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!isValidUuid(req.params.sessionId)) {
          throw new HttpError(400, 'Invalid verification session identifier.');
        }
        const parsed = adminDecisionSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, 'Invalid decision payload.');
        }
        const result = await orchestrateAdminDecision(
          {
            sessionId: req.params.sessionId,
            decision: parsed.data.decision,
            reviewer: req.user!,
            notes: parsed.data.notes,
          },
          store
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/admin/users/:userId/role',
    requireStaffOrAdmin,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (req.user!.role !== 'admin') {
          throw new HttpError(403, 'Only administrators can change user roles.');
        }
        if (!isValidUuid(req.params.userId)) {
          throw new HttpError(400, 'Invalid user identifier.');
        }
        const parsed = updateRoleSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, 'Invalid role.');
        }
        if (req.params.userId === req.user!.id && parsed.data.role !== 'admin') {
          throw new HttpError(400, 'Administrators cannot remove their own admin privileges.');
        }
        const updated = await store.updateProfileRole(req.params.userId, parsed.data.role);
        if (!updated) {
          throw new HttpError(404, 'User not found.');
        }
        res.json({ user: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
