import type { GoogleGenAI } from '@google/genai';
import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { requireAuth, type AuthenticatedRequest } from '../auth.ts';
import type { DatabaseStore } from '../db.ts';
import {
  orchestrateMarkLostRecovered,
  orchestrateNewFoundReport,
  orchestrateNewLostReport,
} from '../agents/orchestratorAgent.ts';
import {
  ALLOWED_IMAGE_TYPES,
  DuplicateSubmissionTracker,
  foundReportSchema,
  HttpError,
  isValidUuid,
  lostReportSchema,
  MAX_UPLOAD_BYTES,
  parsePagination,
  sanitizeLostReport,
  validateImageBufferSignature,
} from '../validation.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new HttpError(400, 'Only JPEG, PNG, and WebP images up to 5MB are allowed.'));
    }
  },
});

function assertValidUploadedImage(file: Express.Multer.File | undefined): void {
  if (!file) return;
  if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
    throw new HttpError(400, 'Only JPEG, PNG, and WebP images are allowed.');
  }
  if (!validateImageBufferSignature(file.buffer, file.mimetype)) {
    throw new HttpError(400, 'Uploaded image file content does not match a valid JPEG, PNG, or WebP signature.');
  }
}

export function createItemRouter(
  store: DatabaseStore,
  aiClient?: GoogleGenAI | null
): Router {
  const router = Router();
  const duplicates = new DuplicateSubmissionTracker(90_000);

  router.get('/stats', async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const stats = await store.getStats();
      res.json(stats);
    } catch (err) {
      next(err);
    }
  });

  router.get('/items', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
      const { limit, offset } = hasPagination
        ? parsePagination(req.query as Record<string, unknown>, 100, 250)
        : { limit: undefined, offset: 0 };

      const [lostRaw, found] = await Promise.all([
        store.listLostReports(limit, offset),
        store.listFoundReports(limit, offset),
      ]);
      const lost = lostRaw.map((r) => sanitizeLostReport(r, req.user));
      res.json({ lost, found });
    } catch (err) {
      next(err);
    }
  });

  router.get('/items/:type/:id', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { type, id } = req.params;
      if (!isValidUuid(id)) {
        throw new HttpError(400, 'Invalid report identifier.');
      }
      if (type === 'lost') {
        const item = await store.getLostReportById(id);
        if (!item) {
          throw new HttpError(404, 'Lost report not found.');
        }
        res.json({ type: 'lost', item: sanitizeLostReport(item, req.user) });
        return;
      }
      if (type === 'found') {
        const item = await store.getFoundReportById(id);
        if (!item) {
          throw new HttpError(404, 'Found report not found.');
        }
        res.json({ type: 'found', item });
        return;
      }
      throw new HttpError(400, 'Invalid item type.');
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/reports/lost',
    requireAuth,
    upload.single('image'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        assertValidUploadedImage(req.file);
        const parsed = lostReportSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, parsed.error.issues[0]?.message || 'Invalid lost report fields.');
        }
        if (duplicates.isDuplicate(req.user!.id, 'lost', parsed.data.item_name, parsed.data.location)) {
          throw new HttpError(409, 'Duplicate report detected. Your recent report is already logged.');
        }
        const result = await orchestrateNewLostReport(
          {
            user: req.user!,
            ...parsed.data,
            lost_at: new Date(parsed.data.lost_at).toISOString(),
            file: req.file
              ? {
                  buffer: req.file.buffer,
                  originalname: req.file.originalname,
                  mimetype: req.file.mimetype,
                }
              : undefined,
          },
          store,
          aiClient
        );
        res.status(201).json({
          report: sanitizeLostReport(result.report, req.user),
          matches: result.matches,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/reports/found',
    requireAuth,
    upload.single('image'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        assertValidUploadedImage(req.file);
        const parsed = foundReportSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, parsed.error.issues[0]?.message || 'Invalid found report fields.');
        }
        if (duplicates.isDuplicate(req.user!.id, 'found', parsed.data.item_name, parsed.data.location)) {
          throw new HttpError(409, 'Duplicate report detected. Your recent report is already logged.');
        }
        const result = await orchestrateNewFoundReport(
          {
            user: req.user!,
            ...parsed.data,
            found_at: new Date(parsed.data.found_at).toISOString(),
            file: req.file
              ? {
                  buffer: req.file.buffer,
                  originalname: req.file.originalname,
                  mimetype: req.file.mimetype,
                }
              : undefined,
          },
          store,
          aiClient
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/reports/lost/:id/recover',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!isValidUuid(req.params.id)) {
          throw new HttpError(400, 'Invalid lost report identifier.');
        }
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 600).trim() : '';
        const result = await orchestrateMarkLostRecovered(
          {
            lostReportId: req.params.id,
            actor: req.user!,
            notes,
          },
          store
        );
        res.json({
          status: result.status,
          report: sanitizeLostReport(result.report, req.user),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
