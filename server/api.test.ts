import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app.ts';
import { DatabaseStore, DEMO_USER_IDS } from './db.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfd-api-'));
const store = new DatabaseStore({ dataDir: path.join(tmpDir, 'db'), forceLocal: true });
const app = createApp({ store, aiClient: null, enableRateLimit: false });
const server = app.listen(0);
const addr = server.address() as AddressInfo;
const baseUrl = `http://127.0.0.1:${addr.port}`;

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const SAMPLE_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03,
]);

async function apiJson<T = Record<string, unknown>>(
  route: string,
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; data: T; headers: Headers }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(opts.headers || {}),
  };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body,
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as T) : ({} as T);
  return { status: res.status, data, headers: res.headers };
}

test('health, capabilities, and initial zero-state stats expose no secrets and set security headers', async () => {
  const health = await apiJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const caps = await apiJson<Record<string, unknown>>('/api/capabilities');
  assert.equal(caps.status, 200);
  assert.equal(caps.data.persistence_mode, 'local-demo-db');
  const serialized = JSON.stringify(caps.data);
  assert.ok(!serialized.includes('GEMINI_API_KEY'));
  assert.ok(!serialized.includes('SERVICE_ROLE'));

  const stats = await apiJson<Record<string, number>>('/api/stats');
  assert.equal(stats.status, 200);
  assert.equal(stats.data.total_lost, 0);
  assert.equal(stats.data.total_found, 0);
});

test('auth signup, duplicate 409, invalid login 401, and demo role switcher behave securely', async () => {
  const signup = await apiJson<{ user: { id: string; role: string }; token: string }>(
    '/api/auth/signup',
    {
      method: 'POST',
      body: {
        email: 'newstudent@campus.edu',
        password: 'StrongPassword123',
        full_name: 'Taylor Brooks',
        role: 'student',
      },
    }
  );
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.role, 'student');
  assert.ok(signup.data.token.length > 20);

  // Privilege escalation via public signup is blocked
  const adminSignup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'attacker@campus.edu',
      password: 'StrongPassword123',
      full_name: 'Bad Actor',
      role: 'admin',
    },
  });
  assert.equal(adminSignup.status, 400);

  // Duplicate email rejected with 409
  const dup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'newstudent@campus.edu',
      password: 'StrongPassword123',
      full_name: 'Taylor Brooks',
    },
  });
  assert.equal(dup.status, 409);

  // Wrong password rejected with 401
  const badLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'newstudent@campus.edu', password: 'WrongPassword!' },
  });
  assert.equal(badLogin.status, 401);

  // Non-demo user rejected by demo-login switcher
  const nonDemoSwitch = await apiJson('/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'newstudent@campus.edu' },
  });
  assert.equal(nonDemoSwitch.status, 404);

  // Demo role switcher works for seeded personas
  const mayaDemo = await apiJson<{ user: { id: string; role: string }; token: string }>(
    '/api/auth/demo-login',
    { method: 'POST', body: { email: 'maya.chen@campus.edu' } }
  );
  assert.equal(mayaDemo.status, 200);
  assert.equal(mayaDemo.data.user.id, DEMO_USER_IDS.maya);
});

test('upload security rejects MIME-spoofed scripts and path traversal while allowing valid JPEG uploads', async () => {
  const mayaAuth = await apiJson<{ token: string }>('/api/auth/demo-login', {
    method: 'POST',
    body: { email: 'maya.chen@campus.edu' },
  });
  const token = mayaAuth.data.token;

  // Attempt to upload an HTML/script payload disguised as image/jpeg
  const spoofFd = new FormData();
  spoofFd.append('item_name', 'Evil Upload');
  spoofFd.append('category', 'Electronics');
  spoofFd.append('description', 'Spoofed file upload security test.');
  spoofFd.append('lost_at', new Date().toISOString());
  spoofFd.append('location', 'Science Library');
  spoofFd.append('primary_color', 'Black');
  spoofFd.append('private_verification_details', 'Hidden scratch on base');
  spoofFd.append(
    'image',
    new Blob([Buffer.from('<script>alert("xss")</script>')], { type: 'image/jpeg' }),
    'evil.jpg'
  );

  const spoofRes = await apiJson('/api/reports/lost', { method: 'POST', token, body: spoofFd });
  assert.equal(spoofRes.status, 400);

  // Valid JPEG upload succeeds and triggers safe upload serving headers
  const validFd = new FormData();
  validFd.append('item_name', '<script>Silver</script> Sony Headphones');
  validFd.append('category', 'Electronics');
  validFd.append('description', 'Over-ear Sony headphones left at Science Library 2nd floor desk.');
  validFd.append('lost_at', new Date(Date.now() - 2 * 3600 * 1000).toISOString());
  validFd.append('location', 'Science Library');
  validFd.append('primary_color', 'Silver');
  validFd.append('brand', 'Sony');
  validFd.append('distinctive_features', 'Small scuff on headband');
  validFd.append('private_verification_details', 'Green turtle sticker inside right earcup');
  validFd.append('image', new Blob([SAMPLE_JPEG], { type: 'image/jpeg' }), 'sony.jpg');

  const validRes = await apiJson<{ report: { id: string; image_url: string } }>('/api/reports/lost', {
    method: 'POST',
    token,
    body: validFd,
  });
  assert.equal(validRes.status, 201);
  assert.ok(validRes.data.report.image_url.startsWith('/api/uploads/'));

  const imgGet = await fetch(`${baseUrl}${validRes.data.report.image_url}`);
  assert.equal(imgGet.status, 200);
  assert.equal(imgGet.headers.get('content-security-policy'), "default-src 'none'");
  assert.equal(imgGet.headers.get('x-content-type-options'), 'nosniff');

  // Path traversal attempt on uploads rejected cleanly
  const traversal = await apiJson('/api/uploads/..%2Fdetective-db.json');
  assert.ok(traversal.status === 400 || traversal.status === 404);

  // Rapid duplicate lost report submission rejected with 409
  const dupFd = new FormData();
  dupFd.append('item_name', '<script>Silver</script> Sony Headphones');
  dupFd.append('category', 'Electronics');
  dupFd.append('description', 'Duplicate submission check.');
  dupFd.append('lost_at', new Date().toISOString());
  dupFd.append('location', 'Science Library');
  dupFd.append('primary_color', 'Silver');
  dupFd.append('private_verification_details', 'Green turtle sticker inside right earcup');
  const dupRes = await apiJson('/api/reports/lost', { method: 'POST', token, body: dupFd });
  assert.equal(dupRes.status, 409);
});

test('E2E HTTP flow enforces confidentiality, prevents IDOR, enforces admin RBAC, and completes recovery', async () => {
  const [mayaRes, alexRes, staffRes, adminRes] = await Promise.all([
    apiJson<{ token: string; user: { id: string } }>('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'maya.chen@campus.edu' },
    }),
    apiJson<{ token: string; user: { id: string } }>('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'alex.rivera@campus.edu' },
    }),
    apiJson<{ token: string; user: { id: string } }>('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'staff@campus.edu' },
    }),
    apiJson<{ token: string; user: { id: string } }>('/api/auth/demo-login', {
      method: 'POST',
      body: { email: 'admin@campus.edu' },
    }),
  ]);

  const mayaToken = mayaRes.data.token;
  const alexToken = alexRes.data.token;
  const staffToken = staffRes.data.token;
  const adminToken = adminRes.data.token;

  // Alex submits a found report matching Maya's headphones from earlier test
  const foundFd = new FormData();
  foundFd.append('item_name', 'Silver Sony Over-Ear Headphones');
  foundFd.append('category', 'Electronics');
  foundFd.append('description', 'Found silver Sony headphones on Science Library 2nd floor table.');
  foundFd.append('found_at', new Date(Date.now() - 1800 * 1000).toISOString());
  foundFd.append('location', 'Science Library');
  foundFd.append('primary_color', 'Silver');
  foundFd.append('brand', 'Sony');
  foundFd.append('visible_characteristics', 'Small scuff on headband');
  foundFd.append('storage_location', 'Science Library Desk');

  const foundCreated = await apiJson<{
    report: { id: string };
    matches: Array<{ id: string; lost_report_id: string; match_score: number }>;
  }>('/api/reports/found', { method: 'POST', token: alexToken, body: foundFd });
  assert.equal(foundCreated.status, 201);
  assert.ok(foundCreated.data.matches.length >= 1);
  const match = foundCreated.data.matches[0];

  // Anonymous & Alex cannot see Maya's private_verification_details in /api/items
  const anonItems = await apiJson<{ lost: Array<{ private_verification_details?: string }> }>('/api/items');
  assert.equal(anonItems.status, 200);
  assert.ok(anonItems.data.lost.every((l) => l.private_verification_details === undefined));

  // Unauthenticated caller cannot initiate verification (401)
  const unauthVerify = await apiJson(`/api/matches/${match.id}/verify`, { method: 'POST' });
  assert.equal(unauthVerify.status, 401);

  // IDOR test: Alex cannot initiate verification on Maya's lost item (403)
  const idorVerify = await apiJson(`/api/matches/${match.id}/verify`, {
    method: 'POST',
    token: alexToken,
  });
  assert.equal(idorVerify.status, 403);

  // Malformed UUID rejected cleanly (400)
  const badUuid = await apiJson('/api/matches/not-a-uuid/verify', {
    method: 'POST',
    token: mayaToken,
  });
  assert.equal(badUuid.status, 400);

  // Maya initiates verification (201)
  const verified = await apiJson<{
    session: { id: string; questions: Array<{ id: string; question_text: string }> };
  }>(`/api/matches/${match.id}/verify`, { method: 'POST', token: mayaToken });
  assert.equal(verified.status, 201);
  const sessionId = verified.data.session.id;

  // Anonymous & Alex calling GET /api/matches do NOT receive Maya's confidential verification_session
  const anonMatches = await apiJson<{ matches: Array<{ id: string; verification_session: unknown }> }>(
    '/api/matches'
  );
  const targetForAnon = anonMatches.data.matches.find((m) => m.id === match.id);
  assert.equal(targetForAnon?.verification_session, null);

  const alexMatches = await apiJson<{ matches: Array<{ id: string; verification_session: unknown }> }>(
    '/api/matches',
    { token: alexToken }
  );
  const targetForAlex = alexMatches.data.matches.find((m) => m.id === match.id);
  assert.equal(targetForAlex?.verification_session, null);

  // Maya sees her verification_session
  const mayaMatches = await apiJson<{ matches: Array<{ id: string; verification_session: { id: string } | null }> }>(
    '/api/matches',
    { token: mayaToken }
  );
  const targetForMaya = mayaMatches.data.matches.find((m) => m.id === match.id);
  assert.equal(targetForMaya?.verification_session?.id, sessionId);

  // Maya submits answers
  const submitAns = await apiJson<{ session: { status: string } }>(
    `/api/verification/${sessionId}/submit`,
    {
      method: 'POST',
      token: mayaToken,
      body: {
        answers: verified.data.session.questions.map((q) => ({
          question_id: q.id,
          answer_text: 'Green turtle sticker inside right earcup',
        })),
      },
    }
  );
  assert.equal(submitAns.status, 200);
  assert.equal(submitAns.data.session.status, 'under_review');

  // Student RBAC check: Maya cannot call /api/admin/overview or decide verification
  const studentAdmin = await apiJson('/api/admin/overview', { token: mayaToken });
  assert.equal(studentAdmin.status, 403);

  const studentApprove = await apiJson(`/api/admin/verification/${sessionId}/decision`, {
    method: 'POST',
    token: mayaToken,
    body: { decision: 'approve_recovery', notes: 'Self-approve attempt' },
  });
  assert.equal(studentApprove.status, 403);

  // Staff approves recovery
  const staffApprove = await apiJson(`/api/admin/verification/${sessionId}/decision`, {
    method: 'POST',
    token: staffToken,
    body: { decision: 'approve_recovery', notes: 'ID verified at Science Library Desk.' },
  });
  assert.equal(staffApprove.status, 200);
  assert.equal(staffApprove.data.status, 'recovered');

  // Admin cannot self-demote
  const selfDemote = await apiJson(`/api/admin/users/${adminRes.data.user.id}/role`, {
    method: 'PATCH',
    token: adminToken,
    body: { role: 'student' },
  });
  assert.equal(selfDemote.status, 400);

  // Staff cannot modify user roles (admin only)
  const staffRoleAttempt = await apiJson(`/api/admin/users/${alexRes.data.user.id}/role`, {
    method: 'PATCH',
    token: staffToken,
    body: { role: 'staff' },
  });
  assert.equal(staffRoleAttempt.status, 403);

  // Verify Maya has recovery_confirmed notification and final stats reflect 1 recovery
  const notifs = await apiJson<{ notifications: Array<{ type: string; id: string }> }>(
    '/api/notifications',
    { token: mayaToken }
  );
  assert.ok(notifs.data.notifications.some((n) => n.type === 'recovery_confirmed'));

  const finalStats = await apiJson<Record<string, number>>('/api/stats');
  assert.equal(finalStats.data.recovered_items, 1);
});
