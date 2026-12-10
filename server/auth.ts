import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config, hasSupabaseConfig } from './config.ts';
import { db, type DatabaseStore } from './db.ts';
import type { UserProfile, UserRole } from '../src/shared/types.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

const SESSION_COOKIE = 'lfd_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signSessionToken(userId: string, role: UserRole): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      role,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { sub: string; role: UserRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return { sub: parsed.sub, role: parsed.role };
  } catch {
    return null;
  }
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'Max-Age=604800'];
  if (isHttpsRequest(req)) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const suffix = isHttpsRequest(req) ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0; ${suffix}`);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export async function resolveAuthUser(
  req: Request,
  store: DatabaseStore = db
): Promise<UserProfile | null> {
  const authHeader = req.headers.authorization;
  let bearerToken: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice(7).trim();
  }

  if (bearerToken) {
    if (hasSupabaseConfig()) {
      const supaUser = await store.verifySupabaseJwt(bearerToken);
      if (supaUser) return supaUser;
    }
    const decoded = verifySessionToken(bearerToken);
    if (decoded) {
      return await store.getProfileById(decoded.sub);
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE];
  if (cookieToken) {
    const decoded = verifySessionToken(cookieToken);
    if (decoded) {
      return await store.getProfileById(decoded.sub);
    }
  }

  return null;
}

export function createAttachUserMiddleware(store: DatabaseStore = db) {
  return async function attachUserMiddleware(
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const user = await resolveAuthUser(req, store);
      if (user) {
        req.user = user;
      }
    } catch {
      // Ignore auth resolution errors on public middleware
    }
    next();
  };
}

export const attachUserMiddleware = createAttachUserMiddleware(db);

export function verifyCsrfForCookieMutations(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
  if (origin) {
    if (!host) return false;
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  return Boolean(origin);
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !verifyCsrfForCookieMutations(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  next();
}

export function requireStaffOrAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin' && req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff or Administrator permissions required.' });
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !verifyCsrfForCookieMutations(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  next();
}
