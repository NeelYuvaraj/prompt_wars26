import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken } from './auth.ts';
import {
  DuplicateSubmissionTracker,
  HttpError,
  adminDecisionSchema,
  canViewVerificationSession,
  foundReportSchema,
  isSafeUploadFilename,
  isValidUuid,
  lostReportSchema,
  parsePagination,
  sanitizeLostReport,
  sanitizeMatchForViewer,
  signupSchema,
  submitAnswersSchema,
  validateImageBufferSignature,
} from './validation.ts';
import type { FoundReport, LostReport, PotentialMatch, UserProfile, VerificationSessionPublic } from '../src/shared/types.ts';

test('password hashing uses salted scrypt and verifies accurately', () => {
  const hash = hashPassword('CampusSecret!2026');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('CampusSecret!2026', hash), true);
  assert.equal(verifyPassword('WrongPassword', hash), false);
  assert.equal(verifyPassword('any', 'malformed'), false);
});

test('HMAC session tokens verify valid tokens and reject tampered tokens', () => {
  const token = signSessionToken('user-123', 'student');
  const decoded = verifySessionToken(token);
  assert.deepEqual(decoded, { sub: 'user-123', role: 'student' });

  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifySessionToken(tampered), null);
  assert.equal(verifySessionToken('invalid.token.parts'), null);
});

test('validateImageBufferSignature detects true magic bytes and blocks disguised HTML/SVG/scripts', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  const spoofedScript = Buffer.from('<script>alert(1)</script>');
  const spoofedSvg = Buffer.from('<svg onload="alert(1)"></svg>');

  assert.equal(validateImageBufferSignature(jpeg, 'image/jpeg'), true);
  assert.equal(validateImageBufferSignature(png, 'image/png'), true);
  assert.equal(validateImageBufferSignature(webp, 'image/webp'), true);
  assert.equal(validateImageBufferSignature(jpeg, 'image/png'), false);
  assert.equal(validateImageBufferSignature(spoofedScript, 'image/jpeg'), false);
  assert.equal(validateImageBufferSignature(spoofedSvg, 'image/png'), false);
  assert.equal(validateImageBufferSignature(Buffer.from('short'), 'image/jpeg'), false);
});

test('UUID and upload filename validators block path traversal and malformed IDs', () => {
  assert.equal(isValidUuid('00000000-0000-4000-8000-000000000101'), true);
  assert.equal(isValidUuid('../../etc/passwd'), false);
  assert.equal(isValidUuid('not-a-uuid'), false);

  assert.equal(isSafeUploadFilename('17340000-item.jpg'), true);
  assert.equal(isSafeUploadFilename('../secrets.json'), false);
  assert.equal(isSafeUploadFilename('sub/file.png'), false);
  assert.equal(isSafeUploadFilename('..'), false);
});

test('Zod validation schemas enforce domain constraints and strip control characters', () => {
  const goodSignup = signupSchema.safeParse({
    email: ' student@campus.edu ',
    password: 'Password123',
    full_name: 'Jordan\u0007 Lee',
  });
  assert.equal(goodSignup.success, true);
  if (goodSignup.success) {
    assert.equal(goodSignup.data.full_name, 'Jordan Lee');
    assert.equal(goodSignup.data.role, 'student');
  }

  // Attempting to pass admin role during public signup fails schema enum check
  const adminEscSignup = signupSchema.safeParse({
    email: 'evil@campus.edu',
    password: 'Password123',
    full_name: 'Attacker',
    role: 'admin',
  });
  assert.equal(adminEscSignup.success, false);

  const badLost = lostReportSchema.safeParse({
    item_name: 'A',
    category: 'Electronics',
    description: 'short',
    lost_at: 'not-a-date',
    location: 'Science Library',
    primary_color: 'B',
    private_verification_details: 'ab',
  });
  assert.equal(badLost.success, false);

  assert.equal(
    foundReportSchema.safeParse({
      item_name: 'Black Umbrella',
      category: 'Other',
      description: 'Compact black folding umbrella left near bench.',
      found_at: '2026-12-09T11:00:00Z',
      location: 'Main Quad',
      primary_color: 'Black',
      storage_location: 'Main Security Desk',
    }).success,
    true
  );

  assert.equal(submitAnswersSchema.safeParse({ answers: [] }).success, false);
  assert.equal(adminDecisionSchema.safeParse({ decision: 'approve_recovery' }).success, true);
});

test('privacy helpers redact confidential notes and verification sessions from non-owners', () => {
  const owner: UserProfile = {
    id: 'owner-1',
    email: 'owner@campus.edu',
    full_name: 'Owner',
    role: 'student',
    is_demo: false,
    created_at: '',
  };
  const stranger: UserProfile = { ...owner, id: 'stranger-1' };
  const staff: UserProfile = { ...owner, id: 'staff-1', role: 'staff' };

  const lost: LostReport = {
    id: '00000000-0000-4000-8000-000000000201',
    reporter_id: owner.id,
    item_name: 'Wallet',
    category: 'Wallets & Purses',
    description: 'Brown leather bifold',
    image_url: null,
    image_hash: null,
    lost_at: '2026-12-09T10:00:00Z',
    location: 'Cafeteria',
    primary_color: 'Brown',
    brand: '',
    distinctive_features: '',
    private_verification_details: 'SECRET BANK CARD ENDING 4412',
    status: 'matched',
    is_demo: false,
    created_at: '',
    updated_at: '',
  };
  const found: FoundReport = {
    id: '00000000-0000-4000-8000-000000000202',
    reporter_id: 'finder-1',
    item_name: 'Brown Wallet',
    category: 'Wallets & Purses',
    description: 'Found near tables',
    image_url: null,
    image_hash: null,
    found_at: '2026-12-09T11:00:00Z',
    location: 'Cafeteria',
    primary_color: 'Brown',
    brand: '',
    visible_characteristics: '',
    storage_location: 'Security Desk',
    status: 'matched',
    is_demo: false,
    created_at: '',
    updated_at: '',
  };
  const session: VerificationSessionPublic = {
    id: '00000000-0000-4000-8000-000000000203',
    match_id: '00000000-0000-4000-8000-000000000204',
    claimant_id: owner.id,
    claimant_name: 'Owner',
    status: 'awaiting_answers',
    ai_evaluation_verdict: 'pending',
    ai_confidence: 0,
    ai_summary: '',
    reviewed_by: null,
    reviewer_notes: '',
    is_demo: false,
    created_at: '',
    updated_at: '',
    questions: [
      { id: 'q1', session_id: '00000000-0000-4000-8000-000000000203', question_order: 1, question_text: 'What card is inside?' },
    ],
    answers: [],
  };
  const match: PotentialMatch = {
    id: session.match_id,
    lost_report_id: lost.id,
    found_report_id: found.id,
    match_score: 0.85,
    image_score: 0.8,
    description_score: 0.8,
    category_features_score: 0.9,
    location_score: 1,
    time_score: 1,
    matching_attributes: [],
    conflicting_attributes: [],
    explanation: 'Match',
    recommended_action: 'Verify',
    status: 'verifying',
    ai_mode: 'demo-mock',
    is_demo: false,
    created_at: '',
    updated_at: '',
  };

  assert.equal(sanitizeLostReport(lost, undefined).private_verification_details, undefined);
  assert.equal(sanitizeLostReport(lost, stranger).private_verification_details, undefined);
  assert.equal(
    sanitizeLostReport(lost, owner).private_verification_details,
    'SECRET BANK CARD ENDING 4412'
  );
  assert.equal(
    sanitizeLostReport(lost, staff).private_verification_details,
    'SECRET BANK CARD ENDING 4412'
  );

  assert.equal(canViewVerificationSession(session, lost, undefined), false);
  assert.equal(canViewVerificationSession(session, lost, stranger), false);
  assert.equal(canViewVerificationSession(session, lost, owner), true);
  assert.equal(canViewVerificationSession(session, lost, staff), true);

  const sanitizedForStranger = sanitizeMatchForViewer(match, lost, found, session, stranger);
  assert.equal(sanitizedForStranger.verification_session, null);
  assert.equal(
    (sanitizedForStranger.lost_report as LostReport | undefined)?.private_verification_details,
    undefined
  );

  const sanitizedForOwner = sanitizeMatchForViewer(match, lost, found, session, owner);
  assert.ok(sanitizedForOwner.verification_session);
  assert.equal(
    (sanitizedForOwner.lost_report as LostReport | undefined)?.private_verification_details,
    'SECRET BANK CARD ENDING 4412'
  );
});

test('parsePagination, HttpError, and DuplicateSubmissionTracker behave deterministically', () => {
  assert.deepEqual(parsePagination({}), { limit: 100, offset: 0 });
  assert.deepEqual(parsePagination({ limit: '999', offset: '-5' }), { limit: 250, offset: 0 });
  assert.deepEqual(parsePagination({ limit: '20', offset: '40' }), { limit: 20, offset: 40 });

  const tracker = new DuplicateSubmissionTracker(60_000);
  assert.equal(tracker.isDuplicate('u1', 'lost', 'Keys', 'Library'), false);
  assert.equal(tracker.isDuplicate('u1', 'lost', 'keys ', ' library'), true);
  assert.equal(tracker.isDuplicate('u2', 'lost', 'Keys', 'Library'), false);
  tracker.clear();
  assert.equal(tracker.isDuplicate('u1', 'lost', 'Keys', 'Library'), false);

  const err = new HttpError(403, 'Forbidden');
  assert.equal(err.status, 403);
  assert.equal(err.message, 'Forbidden');
});
