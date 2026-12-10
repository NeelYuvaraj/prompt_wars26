import fs from 'node:fs';
import path from 'node:path';
import type { GoogleGenAI } from '@google/genai';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { createAttachUserMiddleware } from './auth.ts';
import { config, hasRealGeminiKey } from './config.ts';
import { db, type DatabaseStore } from './db.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createItemRouter } from './routes/itemRoutes.ts';
import { createMatchRouter } from './routes/matchRoutes.ts';
import { HttpError, isSafeUploadFilename } from './validation.ts';
import type { SystemCapabilities } from '../src/shared/types.ts';

export interface CreateAppOptions {
  store?: DatabaseStore;
  aiClient?: GoogleGenAI | null;
  enableRateLimit?: boolean;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const store = options.store || db;
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (preserve iframe embed compatibility by omitting X-Frame-Options)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  if (options.enableRateLimit !== false) {
    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many requests. Please slow down and try again shortly.' },
    });
    app.use('/api', apiLimiter);
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(createAttachUserMiddleware(store));

  // Serve locally uploaded images safely (when Supabase Storage is not configured)
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const rawName = req.params.filename;
    if (!isSafeUploadFilename(rawName)) {
      res.status(400).json({ error: 'Invalid upload filename.' });
      return;
    }
    const uploadsDir = store.getUploadsDir();
    const resolved = path.resolve(uploadsDir, rawName);
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.sendFile(resolved);
  });

  app.get('/api/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const supabaseReady = await store.isSupabaseReady();
      const status = store.getSupabaseStatus();
      if (store.isProductionStrictMode() && !supabaseReady) {
        res.status(503).json({
          ok: false,
          database: 'unavailable',
          missing_tables: status.missing_tables,
          error: status.error || 'Supabase database is unavailable in production.',
          timestamp: new Date().toISOString(),
        });
        return;
      }
      res.json({
        ok: true,
        database: supabaseReady ? 'supabase' : 'local-demo-db',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/capabilities', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const supabaseReady = await store.isSupabaseReady();
      const status = store.getSupabaseStatus();
      const persistenceMode: SystemCapabilities['persistence_mode'] = supabaseReady
        ? 'supabase'
        : store.isProductionStrictMode()
          ? 'unconfigured'
          : 'local-demo-db';
      const caps: SystemCapabilities = {
        ai_mode: hasRealGeminiKey() ? 'gemini' : 'demo-mock',
        gemini_model: config.geminiModel,
        persistence_mode: persistenceMode,
        supabase_configured: status.configured,
        supabase_needs_migration: store.isSupabaseSchemaMissing(),
        supabase_missing_tables: status.missing_tables.length > 0 ? status.missing_tables : undefined,
        supabase_error: !supabaseReady ? status.error : null,
        match_threshold: config.matchThreshold,
      };
      res.json(caps);
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', createAuthRouter(store));
  app.use('/api', createItemRouter(store, options.aiClient));
  app.use('/api', createMatchRouter(store, options.aiClient));
  app.use('/api', createAdminRouter(store));

  // Global API error handler: expose 4xx validation messages safely, hide raw 500 internals
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded image exceeds the 5MB size limit.'
          : err.message;
      res.status(400).json({ error: msg });
      return;
    }
    console.error('[API Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
