import path from 'node:path';
import { z } from 'zod';
import type {
  FoundReport,
  LostReport,
  PotentialMatch,
  UserProfile,
  VerificationSessionPublic,
} from '../src/shared/types.ts';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Verifies actual file magic bytes so malicious HTML/SVG/JS scripts cannot
 * masquerade as JPEG, PNG, or WebP images via a spoofed Content-Type header.
 */
export function validateImageBufferSignature(buffer: Buffer, declaredMime: string): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return false;
  }

  if (declaredMime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (declaredMime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }

  if (declaredMime === 'image/webp') {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    return riff === 'RIFF' && webp === 'WEBP';
  }

  return false;
}

export function isSafeUploadFilename(filename: string): boolean {
  const base = path.basename(filename);
  return base === filename && /^[a-zA-Z0-9._-]+$/.test(base) && !base.includes('..');
}

const cleanText = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim())
    .refine((s) => s.length >= min, { message: `Must be at least ${min} characters.` })
    .refine((s) => s.length <= max, { message: `Must be at most ${max} characters.` });

const optionalCleanText = (max: number) =>
  z
    .string()
    .optional()
    .default('')
    .transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim())
    .refine((s) => s.length <= max, { message: `Must be at most ${max} characters.` });

const validTimestamp = z
  .string()
  .trim()
  .refine((val) => val.length >= 4 && !Number.isNaN(Date.parse(val)), {
    message: 'A valid date and time is required.',
  });

export const signupSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(100),
  full_name: cleanText(2, 80),
  role: z.enum(['student', 'staff']).optional().default('student'),
  campus_id: optionalCleanText(40).transform((v) => v || undefined),
  department: optionalCleanText(80).transform((v) => v || undefined),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(100),
});

export const demoLoginSchema = z.object({
  email: z.string().trim().email().max(160),
});

export const lostReportSchema = z.object({
  item_name: cleanText(2, 120),
  category: cleanText(2, 60),
  description: cleanText(5, 1500),
  lost_at: validTimestamp,
  location: cleanText(2, 120),
  primary_color: cleanText(2, 40),
  brand: optionalCleanText(60),
  distinctive_features: optionalCleanText(500),
  private_verification_details: cleanText(4, 1000),
});

export const foundReportSchema = z.object({
  item_name: cleanText(2, 120),
  category: cleanText(2, 60),
  description: cleanText(5, 1500),
  found_at: validTimestamp,
  location: cleanText(2, 120),
  primary_color: cleanText(2, 40),
  brand: optionalCleanText(60),
  visible_characteristics: optionalCleanText(500),
  storage_location: cleanText(2, 160),
});

export const claimMatchSchema = z.object({
  lost_report_id: z.string().trim().refine(isValidUuid, 'Valid lost_report_id is required.'),
  found_report_id: z.string().trim().refine(isValidUuid, 'Valid found_report_id is required.'),
});

export const submitAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        question_id: z.string().trim().min(1),
        answer_text: cleanText(1, 1000),
      })
    )
    .min(1),
});

export const adminDecisionSchema = z.object({
  decision: z.enum(['approve_recovery', 'flag_dispute', 'reject']),
  notes: optionalCleanText(1000),
});

export const updateRoleSchema = z.object({
  role: z.enum(['student', 'staff', 'admin']),
});

export function sanitizeLostReport(
  report: LostReport,
  viewer?: UserProfile
): Omit<LostReport, 'private_verification_details'> & { private_verification_details?: string } {
  const canViewPrivate =
    Boolean(viewer) &&
    (viewer!.id === report.reporter_id || viewer!.role === 'admin' || viewer!.role === 'staff');
  if (canViewPrivate) {
    return report;
  }
  const { private_verification_details: _hidden, ...publicFields } = report;
  return publicFields;
}

export function canViewVerificationSession(
  session: VerificationSessionPublic | null,
  lost: LostReport | undefined,
  viewer?: UserProfile
): boolean {
  if (!session || !viewer) return false;
  if (viewer.role === 'admin' || viewer.role === 'staff') return true;
  if (viewer.id === session.claimant_id) return true;
  if (lost && viewer.id === lost.reporter_id) return true;
  return false;
}

export function sanitizeMatchForViewer(
  match: PotentialMatch,
  lost: LostReport | undefined,
  found: FoundReport | undefined,
  session: VerificationSessionPublic | null,
  viewer?: UserProfile
): PotentialMatch {
  const showSession = canViewVerificationSession(session, lost, viewer);
  return {
    ...match,
    lost_report: lost ? sanitizeLostReport(lost, viewer) : undefined,
    found_report: found,
    verification_session: showSession ? session : null,
  };
}

export function parsePagination(
  query: Record<string, unknown>,
  defaultLimit = 100,
  maxLimit = 250
): { limit: number; offset: number } {
  const rawLimit = Number(query.limit);
  const rawOffset = Number(query.offset);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(maxLimit, Math.floor(rawLimit)) : defaultLimit;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  return { limit, offset };
}

export class DuplicateSubmissionTracker {
  private readonly entries = new Map<string, number>();
  private readonly windowMs: number;

  constructor(windowMs = 90_000) {
    this.windowMs = windowMs;
  }

  isDuplicate(userId: string, kind: 'lost' | 'found', itemName: string, location: string): boolean {
    const now = Date.now();
    // Prune stale keys periodically to keep memory bounded
    if (this.entries.size > 500) {
      for (const [k, ts] of this.entries.entries()) {
        if (now - ts >= this.windowMs) {
          this.entries.delete(k);
        }
      }
    }

    const key = `${userId}:${kind}:${itemName.toLowerCase().trim()}:${location.toLowerCase().trim()}`;
    const last = this.entries.get(key);
    if (last && now - last < this.windowMs) {
      return true;
    }
    this.entries.set(key, now);
    return false;
  }

  clear(): void {
    this.entries.clear();
  }
}
