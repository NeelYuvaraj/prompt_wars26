import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { MatchCard } from './MatchCard.tsx';
import { RecoveryActionsPanel } from './RecoveryActionsPanel.tsx';
import { ImageUploadField } from './ImageUploadField.tsx';
import { AgentActivityPanel } from './AgentActivityPanel.tsx';
import { StatusBanner } from './StatusBanner.tsx';
import { ItemImage } from './ItemImage.tsx';
import type { FoundReport, LostReport, PotentialMatch, UserProfile } from '../shared/types.ts';

const ownerUser: UserProfile = {
  id: 'u-owner',
  email: 'maya.chen@campus.edu',
  full_name: 'Maya Chen',
  role: 'student',
  is_demo: false,
  created_at: '2026-12-09T10:00:00.000Z',
};

const otherUser: UserProfile = {
  id: 'u-other',
  email: 'alex.rivera@campus.edu',
  full_name: 'Alex Rivera',
  role: 'student',
  is_demo: false,
  created_at: '2026-12-09T10:00:00.000Z',
};

const sampleLost: LostReport = {
  id: 'lost-10',
  reporter_id: 'u-owner',
  item_name: 'Navy Herschel Backpack',
  category: 'Bags & Backpacks',
  description: 'Navy canvas bag with brown leather straps',
  image_url: null,
  image_hash: null,
  lost_at: '2026-12-09T09:00:00.000Z',
  location: 'Student Union',
  primary_color: 'Navy',
  brand: 'Herschel',
  distinctive_features: 'Leather buckle',
  status: 'matched',
  is_demo: false,
  created_at: '2026-12-09T09:10:00.000Z',
  updated_at: '2026-12-09T09:10:00.000Z',
};

const sampleFound: FoundReport = {
  id: 'found-10',
  reporter_id: 'u-finder',
  item_name: 'Blue Canvas Backpack',
  category: 'Bags & Backpacks',
  description: 'Left on Student Union patio bench',
  image_url: null,
  image_hash: null,
  found_at: '2026-12-09T10:00:00.000Z',
  location: 'Student Union',
  primary_color: 'Navy',
  brand: 'Herschel',
  visible_characteristics: 'Brown straps',
  storage_location: 'Student Union Lost & Found Desk',
  status: 'matched',
  is_demo: false,
  created_at: '2026-12-09T10:05:00.000Z',
  updated_at: '2026-12-09T10:05:00.000Z',
};

const sampleMatch: PotentialMatch = {
  id: 'match-10',
  lost_report_id: sampleLost.id,
  found_report_id: sampleFound.id,
  match_score: 0.87,
  image_score: 0.85,
  description_score: 0.8,
  category_features_score: 0.9,
  location_score: 1,
  time_score: 1,
  matching_attributes: ['Category (Bags & Backpacks)', 'Location proximity (Student Union)'],
  conflicting_attributes: [],
  explanation: 'High confidence overlap across visual attributes and campus location.',
  recommended_action: 'Initiate private ownership verification immediately',
  status: 'pending',
  ai_mode: 'demo-mock',
  is_demo: false,
  created_at: '2026-12-09T10:06:00.000Z',
  updated_at: '2026-12-09T10:06:00.000Z',
  lost_report: sampleLost,
  found_report: sampleFound,
  verification_session: null,
};

test('MatchCard shows verification and recovery controls to owner but hides them from unrelated students', () => {
  const ownerHtml = renderToStaticMarkup(
    React.createElement(MatchCard, {
      match: sampleMatch,
      user: ownerUser,
      busy: false,
      answerMap: {},
      onAnswerChange: () => {},
      onStartVerification: () => {},
      onSubmitAnswers: () => {},
      onStaffApproveRecovery: () => {},
      onConfirmRecovered: () => {},
    })
  );
  assert.ok(ownerHtml.includes('Start Verification'));
  assert.ok(ownerHtml.includes('Mark as Recovered'));
  assert.ok(ownerHtml.includes('87%'));
  assert.ok(ownerHtml.includes('aria-label="Recovery progress"'));

  const strangerHtml = renderToStaticMarkup(
    React.createElement(MatchCard, {
      match: sampleMatch,
      user: otherUser,
      busy: false,
      answerMap: {},
      onAnswerChange: () => {},
      onStartVerification: () => {},
      onSubmitAnswers: () => {},
      onStaffApproveRecovery: () => {},
      onConfirmRecovered: () => {},
    })
  );
  assert.ok(!strangerHtml.includes('Start Verification'));
  assert.ok(!strangerHtml.includes('Mark as Recovered'));
});

test('MatchCard renders private verification question inputs cleanly when awaiting answers', () => {
  const matchWithSession: PotentialMatch = {
    ...sampleMatch,
    verification_session: {
      id: 'sess-1',
      match_id: 'match-10',
      claimant_id: ownerUser.id,
      claimant_name: ownerUser.full_name,
      status: 'awaiting_answers',
      ai_evaluation_verdict: 'pending',
      ai_confidence: 0,
      ai_summary: 'Answer questions privately.',
      reviewed_by: null,
      reviewer_notes: '',
      is_demo: false,
      created_at: '2026-12-09T10:10:00.000Z',
      updated_at: '2026-12-09T10:10:00.000Z',
      questions: [
        {
          id: 'q-1',
          session_id: 'sess-1',
          question_order: 1,
          question_text: 'What keychain or tag is attached inside your backpack?',
        },
      ],
      answers: [],
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(MatchCard, {
      match: matchWithSession,
      user: ownerUser,
      busy: false,
      answerMap: {},
      onAnswerChange: () => {},
      onStartVerification: () => {},
      onSubmitAnswers: () => {},
      onStaffApproveRecovery: () => {},
      onConfirmRecovered: () => {},
    })
  );
  assert.ok(html.includes('for="vq-q-1"'));
  assert.ok(html.includes('id="vq-q-1"'));
  assert.ok(html.includes('Submit Verification Answers'));
});

test('RecoveryActionsPanel exposes lost recovery and found claim controls with accessible labels', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(RecoveryActionsPanel, {
        isLost: false,
        item: sampleFound,
        lostItem: null,
        foundItem: sampleFound,
        user: ownerUser,
        canRecoverLost: false,
        linkedMatches: [],
        candidateFound: [],
        myOpenLostReports: [sampleLost],
        selectedLostId: sampleLost.id,
        onSelectLostId: () => {},
        recoveryNotes: '',
        onRecoveryNotesChange: () => {},
        busyAction: null,
        onClaimFound: () => {},
        onMarkRecovered: () => {},
      })
    )
  );
  assert.ok(html.includes('id="claim-lost-select"'));
  assert.ok(html.includes('Claim &amp; Start Verification'));
  assert.ok(html.includes('Student Union Lost &amp; Found Desk'));
});

test('StatusBanner, ImageUploadField, ItemImage, and AgentActivityPanel emit accessible semantic markup', () => {
  const errBanner = renderToStaticMarkup(
    React.createElement(StatusBanner, { variant: 'error', message: 'Invalid image signature' })
  );
  assert.ok(errBanner.includes('role="alert"'));
  assert.ok(errBanner.includes('aria-live="assertive"'));

  const okBanner = renderToStaticMarkup(
    React.createElement(StatusBanner, { variant: 'success', message: 'Saved!' })
  );
  assert.ok(okBanner.includes('role="status"'));
  assert.ok(okBanner.includes('aria-live="polite"'));

  const uploadField = renderToStaticMarkup(
    React.createElement(ImageUploadField, {
      id: 'photo-input',
      label: 'Reference Photo',
      emptyPrompt: 'Upload photo',
      previewAlt: 'Preview',
      file: null,
      onFileSelect: () => {},
      onValidationError: () => {},
    })
  );
  assert.ok(uploadField.includes('for="photo-input"'));
  assert.ok(uploadField.includes('accept="image/jpeg,image/png,image/webp"'));

  const noPhoto = renderToStaticMarkup(
    React.createElement(ItemImage, { src: null, alt: 'Silver Keys' })
  );
  assert.ok(noPhoto.includes('role="img"'));
  assert.ok(noPhoto.includes('aria-label="Silver Keys"'));

  const emptyLogs = renderToStaticMarkup(
    React.createElement(AgentActivityPanel, { logs: [] })
  );
  assert.ok(emptyLogs.includes('Awaiting next workflow event'));
});
