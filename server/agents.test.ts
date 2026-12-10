import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { GoogleGenAI } from '@google/genai';
import { DatabaseStore, DEMO_USER_IDS } from './db.ts';
import { runImageIntelligenceAgent } from './agents/imageAgent.ts';
import {
  orchestrateAdminDecision,
  orchestrateClaimFoundItem,
  orchestrateInitiateVerification,
  orchestrateMarkLostRecovered,
  orchestrateNewFoundReport,
  orchestrateNewLostReport,
  orchestrateSubmitVerificationAnswers,
} from './agents/orchestratorAgent.ts';
import { HttpError } from './validation.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfd-agents-'));
after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const SAMPLE_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x03,
]);

function makeStubAiClient(behavior: 'success' | 'throw'): GoogleGenAI {
  let callIndex = 0;
  return {
    models: {
      generateContent: async (req: { contents?: unknown }) => {
        if (behavior === 'throw') {
          throw new Error('Simulated Gemini 503 outage');
        }
        callIndex++;
        const contentStr = JSON.stringify(req.contents || '');
        if (contentStr.includes('inlineData')) {
          return {
            text: JSON.stringify({
              object_type: 'Commuter Backpack',
              category: 'Bags & Backpacks',
              primary_color: 'Black',
              secondary_color: 'Silver',
              brand_markings: 'AeroPack',
              shape: 'Structured daypack',
              visible_features: ['Silver metal zippers', 'Front pocket'],
              distinctive_characteristics: ['Side mesh bottle pocket'],
            }),
          } as Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
        }
        if (contentStr.includes('Generate 2 to 3 concise')) {
          return {
            text: JSON.stringify([
              {
                question_order: 1,
                question_text: 'What keychain is clipped inside the front pocket?',
                expected_answer_summary: 'Cobalt blue enamel compass keychain',
              },
              {
                question_order: 2,
                question_text: 'What sticker is inside the laptop sleeve?',
                expected_answer_summary: 'Red 2026 Robotics Lab sticker',
              },
            ]),
          } as Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
        }
        if (contentStr.includes('Evaluate a Lost & Found ownership verification submission')) {
          const idMatches = Array.from(contentStr.matchAll(/\\"question_id\\":\\"([^\\"]+)\\"/g)).map(
            (m) => m[1]
          );
          return {
            text: JSON.stringify({
              overall_verdict: 'high_confidence',
              overall_confidence: 0.92,
              summary: 'Claimant accurately recalled both the compass keychain and Robotics Lab sticker.',
              per_question: idMatches.map((qid) => ({
                question_id: qid,
                is_match: true,
                confidence: 0.92,
                evaluation_note: 'Exact match with owner notes.',
              })),
            }),
          } as Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
        }
        // Matching explanation stub
        return {
          text: JSON.stringify({
            explanation: `AI Call ${callIndex}: Strong visual and location alignment between reports.`,
            recommended_action: 'Start private ownership verification immediately',
          }),
        } as Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
      },
    },
  } as unknown as GoogleGenAI;
}

test('Image Intelligence Agent analyses via Gemini stub, caches by SHA-256 hash, and falls back gracefully on API error', async () => {
  const store = new DatabaseStore({ dataDir: path.join(tmpDir, 'img-store'), forceLocal: true });
  const stubAi = makeStubAiClient('success');

  const first = await runImageIntelligenceAgent({
    buffer: SAMPLE_JPEG,
    mimeType: 'image/jpeg',
    imageUrl: '/api/uploads/sample.jpg',
    fallbackContext: {
      itemName: 'Backpack',
      category: 'Bags & Backpacks',
      primaryColor: 'Black',
      brand: 'AeroPack',
      description: 'Black commuter bag',
    },
    store,
    aiClient: stubAi,
  });

  assert.equal(first.reusedCache, false);
  assert.ok(first.analysis);
  assert.equal(first.analysis.ai_mode, 'gemini');
  assert.equal(first.analysis.object_type, 'Commuter Backpack');

  // Same image buffer must hit SHA-256 cache even if Gemini is set to throw
  const cachedRun = await runImageIntelligenceAgent({
    buffer: SAMPLE_JPEG,
    mimeType: 'image/jpeg',
    imageUrl: '/api/uploads/sample-dup.jpg',
    fallbackContext: {
      itemName: 'Backpack',
      category: 'Bags & Backpacks',
      primaryColor: 'Black',
      brand: 'AeroPack',
      description: 'Duplicate upload',
    },
    store,
    aiClient: makeStubAiClient('throw'),
  });
  assert.equal(cachedRun.reusedCache, true);
  assert.equal(cachedRun.analysis?.id, first.analysis.id);

  // Distinct buffer under Gemini error falls back safely to labelled demo-mock
  const otherBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
  const fallbackRun = await runImageIntelligenceAgent({
    buffer: otherBuffer,
    mimeType: 'image/png',
    imageUrl: '/api/uploads/fallback.png',
    fallbackContext: {
      itemName: 'Silver Flask',
      category: 'Bottles & Accessories',
      primaryColor: 'Silver',
      brand: 'HydroFlask',
      description: 'Dented flask on bottom edge.',
    },
    store,
    aiClient: makeStubAiClient('throw'),
  });
  assert.equal(fallbackRun.reusedCache, false);
  assert.equal(fallbackRun.analysis?.ai_mode, 'demo-mock');
});

test('Multi-agent pipeline runs lost -> found -> match -> verify -> answers -> admin approval -> recovery cleanly', async () => {
  const store = new DatabaseStore({ dataDir: path.join(tmpDir, 'pipeline-store'), forceLocal: true });
  const stubAi = makeStubAiClient('success');

  const maya = await store.getProfileById(DEMO_USER_IDS.maya);
  const alex = await store.getProfileById(DEMO_USER_IDS.alex);
  const staff = await store.getProfileById(DEMO_USER_IDS.staff);
  assert.ok(maya && alex && staff);

  // 1. Maya submits Lost report
  const lostRes = await orchestrateNewLostReport(
    {
      user: maya,
      item_name: 'Black AeroPack Commuter Backpack',
      category: 'Bags & Backpacks',
      description: 'Black nylon backpack with silver zippers left near Science Library tables.',
      lost_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
      location: 'Science Library',
      primary_color: 'Black',
      brand: 'AeroPack',
      distinctive_features: 'Silver metal zippers, front pocket',
      private_verification_details: 'Cobalt blue enamel compass keychain inside front pocket; red 2026 Robotics Lab sticker.',
      file: { buffer: SAMPLE_JPEG, originalname: 'lost.jpg', mimetype: 'image/jpeg' },
    },
    store,
    stubAi
  );
  assert.equal(lostRes.matches.length, 0);
  assert.equal(lostRes.report.status, 'open');

  // 2. Alex submits Found report matching Maya's lost item
  const foundImage = Buffer.concat([SAMPLE_JPEG, Buffer.from([0x09, 0x08])]);
  const foundRes = await orchestrateNewFoundReport(
    {
      user: alex,
      item_name: 'Black Commuter Backpack',
      category: 'Bags & Backpacks',
      description: 'Found black nylon backpack with silver zippers at Science Library 2nd floor.',
      found_at: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
      location: 'Science Library',
      primary_color: 'Black',
      brand: 'AeroPack',
      visible_characteristics: 'Silver metal zippers, front pocket',
      storage_location: 'Science Library Security Desk',
      file: { buffer: foundImage, originalname: 'found.jpg', mimetype: 'image/jpeg' },
    },
    store,
    stubAi
  );

  assert.equal(foundRes.matches.length, 1);
  const match = foundRes.matches[0];
  assert.ok(match.match_score >= 0.75);
  assert.equal(foundRes.report.status, 'matched');

  // Verify Maya received automated potential_match notification
  const mayaNotifs = await store.listNotificationsForUser(maya.id);
  assert.ok(mayaNotifs.some((n) => n.type === 'potential_match'));

  // 3. IDOR Check: Alex cannot initiate verification on Maya's lost item
  await assert.rejects(
    () => orchestrateInitiateVerification(match.id, alex, store, stubAi),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  // 4. Maya initiates verification
  const session = await orchestrateInitiateVerification(match.id, maya, store, stubAi);
  assert.equal(session.status, 'awaiting_answers');
  assert.equal(session.questions.length, 2);

  // 5. Maya submits correct answers
  const submitted = await orchestrateSubmitVerificationAnswers(
    session.id,
    [
      { question_id: session.questions[0].id, answer_text: 'Cobalt blue enamel compass keychain' },
      { question_id: session.questions[1].id, answer_text: 'Red 2026 Robotics Lab sticker' },
    ],
    maya,
    store,
    stubAi
  );
  assert.equal(submitted.status, 'under_review');
  assert.equal(submitted.ai_evaluation_verdict, 'high_confidence');

  // Duplicate answer submission is blocked with 409 Conflict
  await assert.rejects(
    () =>
      orchestrateSubmitVerificationAnswers(
        session.id,
        [{ question_id: session.questions[0].id, answer_text: 'duplicate' }],
        maya,
        store,
        stubAi
      ),
    (err: unknown) => err instanceof HttpError && err.status === 409
  );

  // 6. Staff approves recovery
  const approved = await orchestrateAdminDecision(
    {
      sessionId: session.id,
      decision: 'approve_recovery',
      reviewer: staff,
      notes: 'Verified student ID and compass keychain at Science Library Desk.',
    },
    store
  );
  assert.equal(approved.status, 'recovered');

  const stats = await store.getStats();
  assert.equal(stats.recovered_items, 1);
  const recoveries = await store.listRecoveryRecords();
  assert.equal(recoveries.length, 1);

  // Recovered items must NOT be matched again against newly reported lost items
  const newLost = await orchestrateNewLostReport(
    {
      user: maya,
      item_name: 'Black Commuter Backpack Second',
      category: 'Bags & Backpacks',
      description: 'Black nylon backpack with silver zippers at Science Library.',
      lost_at: new Date().toISOString(),
      location: 'Science Library',
      primary_color: 'Black',
      brand: 'AeroPack',
      distinctive_features: 'Silver metal zippers',
      private_verification_details: 'Green notebook inside',
    },
    store,
    stubAi
  );
  assert.equal(newLost.matches.length, 0);
});

test('Manual claim flow handles mismatch disputes and direct owner mark-as-recovered cleanly', async () => {
  const store = new DatabaseStore({ dataDir: path.join(tmpDir, 'manual-store'), forceLocal: true });
  const maya = await store.getProfileById(DEMO_USER_IDS.maya);
  const alex = await store.getProfileById(DEMO_USER_IDS.alex);
  assert.ok(maya && alex);

  const lostRes = await orchestrateNewLostReport(
    {
      user: maya,
      item_name: 'Red Water Bottle',
      category: 'Bottles & Accessories',
      description: 'Insulated water bottle left at gym.',
      lost_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      location: 'Athletic Center',
      primary_color: 'Red',
      brand: 'HydroFlask',
      distinctive_features: 'Sticker on side',
      private_verification_details: 'Engraved initials MC and silver mountain sticker inside cap',
    },
    store,
    null
  );

  const foundRes = await orchestrateNewFoundReport(
    {
      user: alex,
      item_name: 'Insulated Metal Flask',
      category: 'Bottles & Accessories',
      description: 'Found near Dining Hall entrance.',
      found_at: new Date().toISOString(),
      location: 'Dining Hall',
      primary_color: 'Maroon',
      brand: '',
      visible_characteristics: 'Matte bottle',
      storage_location: 'Main Security Desk',
    },
    store,
    null
  );

  // Non-owner cannot claim using Maya's lost report
  await assert.rejects(
    () =>
      orchestrateClaimFoundItem(
        { lostReportId: lostRes.report.id, foundReportId: foundRes.report.id, actor: alex },
        store,
        null
      ),
    (err: unknown) => err instanceof HttpError && err.status === 403
  );

  // Maya manually claims found item
  const claimed = await orchestrateClaimFoundItem(
    { lostReportId: lostRes.report.id, foundReportId: foundRes.report.id, actor: maya },
    store,
    null
  );
  assert.ok(claimed.session.questions.length >= 1);

  // Submitting wrong answer flags dispute deterministically
  const mismatch = await orchestrateSubmitVerificationAnswers(
    claimed.session.id,
    claimed.session.questions.map((q) => ({
      question_id: q.id,
      answer_text: 'Blue polka dot umbrella handle',
    })),
    maya,
    store,
    null
  );
  assert.equal(mismatch.status, 'flagged_dispute');
  assert.equal(mismatch.ai_evaluation_verdict, 'mismatch');

  // Owner marks lost report directly recovered
  const directRecover = await orchestrateMarkLostRecovered(
    { lostReportId: lostRes.report.id, actor: maya, notes: 'Picked up at Main Security Desk.' },
    store
  );
  assert.equal(directRecover.status, 'recovered');
  const updatedFound = await store.getFoundReportById(foundRes.report.id);
  assert.equal(updatedFound?.status, 'recovered');

  // Notification read isolation: marking Maya's notification as Alex must not mutate Maya's read status
  const mayaNotifs = await store.listNotificationsForUser(maya.id);
  assert.ok(mayaNotifs.length > 0);
  const targetNotifId = mayaNotifs[0].id;
  await store.markNotificationRead(targetNotifId, alex.id);
  const reloadedNotif = (await store.listNotificationsForUser(maya.id)).find((n) => n.id === targetNotifId);
  assert.equal(reloadedNotif?.is_read, false);
});
