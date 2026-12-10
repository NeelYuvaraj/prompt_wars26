import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWeightedMatchScore, computeLocationScore, computeTimeScore } from './matchingMath.ts';
import type { FoundReport, ImageAnalysisRecord, LostReport } from './types.ts';

const baseLost: LostReport = {
  id: 'lost-1',
  reporter_id: 'user-1',
  item_name: 'Matte Black Commuter Backpack',
  category: 'Bags & Backpacks',
  description: 'Black nylon backpack with silver zippers left at Science Library 2nd floor.',
  image_url: null,
  image_hash: null,
  lost_at: '2026-12-09T10:00:00.000Z',
  location: 'Science Library',
  primary_color: 'Black',
  brand: 'AeroPack',
  distinctive_features: 'Silver zippers, front zippered pocket',
  private_verification_details: 'Blue compass keychain inside front pocket',
  status: 'open',
  is_demo: false,
  created_at: '2026-12-09T10:30:00.000Z',
  updated_at: '2026-12-09T10:30:00.000Z',
};

const matchingFound: FoundReport = {
  id: 'found-1',
  reporter_id: 'user-2',
  item_name: 'Black Nylon Backpack',
  category: 'Bags & Backpacks',
  description: 'Found black nylon backpack with silver zippers near Science Library study desk.',
  image_url: null,
  image_hash: null,
  found_at: '2026-12-09T13:00:00.000Z',
  location: 'Science Library',
  primary_color: 'Black',
  brand: 'AeroPack',
  visible_characteristics: 'Silver zippers, front zippered pocket',
  storage_location: 'Science Library Desk',
  status: 'open',
  is_demo: false,
  created_at: '2026-12-09T13:15:00.000Z',
  updated_at: '2026-12-09T13:15:00.000Z',
};

const mismatchedFound: FoundReport = {
  ...matchingFound,
  id: 'found-2',
  item_name: 'Red Aluminum Water Bottle',
  category: 'Bottles & Accessories',
  description: 'Red insulated flask picked up at Athletic Center bleachers.',
  found_at: '2026-11-20T09:00:00.000Z',
  location: 'Athletic Center',
  primary_color: 'Red',
  brand: 'HydroFlask',
  visible_characteristics: 'Red matte finish with dented base',
};

test('weighted match score yields high score for matching lost and found backpacks', () => {
  const lostAnalysis: ImageAnalysisRecord = {
    id: 'a1',
    image_hash: 'h1',
    image_url: '',
    object_type: 'Backpack',
    category: 'Bags & Backpacks',
    primary_color: 'Black',
    secondary_color: 'Silver',
    brand_markings: 'AeroPack',
    shape: 'Rectangular daypack',
    visible_features: ['Silver zippers', 'Front pocket'],
    distinctive_characteristics: ['Matte nylon'],
    ai_mode: 'demo-mock',
    model_used: 'test',
    created_at: '2026-12-09T10:30:00.000Z',
  };
  const foundAnalysis: ImageAnalysisRecord = {
    ...lostAnalysis,
    id: 'a2',
    image_hash: 'h2',
  };

  const result = calculateWeightedMatchScore(baseLost, matchingFound, lostAnalysis, foundAnalysis);
  assert.ok(result.match_score >= 0.8, `Expected >= 0.8, got ${result.match_score}`);
  assert.equal(result.location_score, 1);
  assert.equal(result.time_score, 1);
  assert.ok(result.matching_attributes.length >= 3);
});

test('weighted match score yields low score for unrelated items', () => {
  const result = calculateWeightedMatchScore(baseLost, mismatchedFound);
  assert.ok(result.match_score < 0.4, `Expected < 0.4, got ${result.match_score}`);
  assert.ok(result.conflicting_attributes.length > 0);
});

test('location and time proximity functions respect bounds', () => {
  assert.equal(computeLocationScore('Science Library', 'Science Library').score, 1);
  assert.ok(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-09T12:00:00Z').score === 1);
  assert.ok(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-08T01:00:00Z').score <= 0.15);
});
