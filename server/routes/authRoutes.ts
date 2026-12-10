import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.ts';
import type { DatabaseStore } from '../db.ts';
import {
  demoLoginSchema,
  HttpError,
  loginSchema,
  signupSchema,
} from '../validation.ts';
import type { UserProfile } from '../../src/shared/types.ts';

export function createAuthRouter(store: DatabaseStore): Router {
  const router = Router();

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again shortly.' },
  });

  router.post('/signup', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, parsed.error.issues[0]?.message || 'Invalid signup fields.');
      }
      const existing = await store.getProfileByEmail(parsed.data.email);
      if (existing) {
        throw new HttpError(409, 'An account with this email already exists.');
      }
      const user = await store.createProfileWithPassword(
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

  router.post('/login', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, 'Valid email and password are required.');
      }

      let user: UserProfile | null = null;
      if (await store.isSupabaseReady()) {
        user = await store.verifySupabasePasswordLogin(parsed.data.email, parsed.data.password);
        if (!user) {
          throw new HttpError(401, 'Invalid email or password.');
        }
      } else {
        user = await store.getProfileByEmail(parsed.data.email);
        if (!user) {
          throw new HttpError(401, 'Invalid email or password.');
        }
        const hash = await store.getPasswordHash(user.id);
        if (!hash || !verifyPassword(parsed.data.password, hash)) {
          throw new HttpError(401, 'Invalid email or password.');
        }
      }

      const token = signSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      res.json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  router.post('/demo-login', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = demoLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, 'Valid demo user email is required.');
      }
      const user = await store.ensureDemoProfileByEmail(parsed.data.email);
      if (!user || !user.is_demo) {
        throw new HttpError(404, 'Demo account not found.');
      }
      const token = signSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      res.json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/me', (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user || null });
  });

  return router;
}
