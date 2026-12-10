import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateWeightedMatchScore,
  computeCategoryFeaturesScore,
  computeDescriptionScore,
  computeImageAttributeScore,
  computeLocationScore,
  computeTimeScore,
  jaccardSimilarity,
  tokenizeText,
} from './matchingMath.ts';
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

test('tokenizeText strips punctuation, stop words, and single characters', () => {
  assert.deepEqual(tokenizeText('The, black & silver backpack! A bag at 2F'), [
    'black',
    'silver',
    'backpack',
    'bag',
    '2f',
  ]);
  assert.deepEqual(tokenizeText(''), []);
});

test('jaccardSimilarity handles empty inputs and exact/partial sets', () => {
  assert.equal(jaccardSimilarity([], []), 0);
  assert.equal(jaccardSimilarity(['apple', 'laptop'], ['apple', 'laptop']), 1);
  assert.equal(jaccardSimilarity(['apple'], ['sony']), 0);
  assert.equal(jaccardSimilarity(['black', 'sony'], ['black', 'apple']), 1 / 3);
});

test('weighted match score yields high score for matching lost and found backpacks and matches exact weights', () => {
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
  const expectedWeighted = Number(
    (
      result.image_score * 0.35 +
      result.description_score * 0.25 +
      result.category_features_score * 0.2 +
      result.location_score * 0.1 +
      result.time_score * 0.1
    ).toFixed(4)
  );
  assert.equal(result.match_score, expectedWeighted);
  assert.ok(result.match_score >= 0.8, `Expected >= 0.8, got ${result.match_score}`);
  assert.equal(result.location_score, 1);
  assert.equal(result.time_score, 1);
  assert.ok(result.matching_attributes.length >= 3);
  assert.equal(result.recommended_action, 'Initiate private ownership verification immediately');
});

test('weighted match score works cleanly when images are missing on both reports', () => {
  const imgFallback = computeImageAttributeScore(null, null, baseLost, matchingFound);
  assert.equal(imgFallback.score, 0.8);
  assert.ok(imgFallback.matches.includes('Primary color: Black'));

  const result = calculateWeightedMatchScore(baseLost, matchingFound, null, null);
  assert.ok(result.match_score >= 0.7);
});

test('weighted match score yields low score and conflicts for unrelated items', () => {
  const result = calculateWeightedMatchScore(baseLost, mismatchedFound);
  assert.ok(result.match_score < 0.4, `Expected < 0.4, got ${result.match_score}`);
  assert.ok(result.conflicting_attributes.some((c) => c.includes('Category mismatch')));
  assert.ok(result.conflicting_attributes.some((c) => c.includes('Found timestamp precedes')));
  assert.equal(result.recommended_action, 'Monitor for additional evidence');
});

test('location and time proximity functions respect all bounds and edge cases', () => {
  assert.deepEqual(computeLocationScore('', 'Science Library'), { score: 0.3, matched: false });
  assert.deepEqual(computeLocationScore('Science Library', 'Science Library'), {
    score: 1,
    matched: true,
  });
  assert.deepEqual(computeLocationScore('Library', 'Science Library West'), {
    score: 1,
    matched: true,
  });
  assert.deepEqual(computeLocationScore('Dining Hall', 'Athletic Center'), {
    score: 0.2,
    matched: false,
  });

  assert.equal(computeTimeScore('invalid', '2026-12-09T10:00:00Z').score, 0.5);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-09T12:00:00Z').score, 1);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-09T09:00:00Z').score, 1); // within 2h skew
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-10T06:00:00Z').score, 0.9);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-12T00:00:00Z').score, 0.75);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-15T00:00:00Z').score, 0.5);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-20T00:00:00Z').score, 0.3);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2027-01-20T00:00:00Z').score, 0.15);
  assert.equal(computeTimeScore('2026-12-09T10:00:00Z', '2026-12-08T01:00:00Z').score, 0.1);
});

test('category/description helpers handle empty descriptions safely', () => {
  const emptyDesc = computeDescriptionScore(
    { item_name: '', description: '', distinctive_features: '' },
    { item_name: '', description: '', visible_characteristics: '' }
  );
  assert.equal(emptyDesc, 0);

  const catFeat = computeCategoryFeaturesScore(
    { category: 'Electronics', primary_color: 'Silver', brand: '', distinctive_features: '' },
    { category: 'Electronics', primary_color: 'Silver', brand: '', visible_characteristics: '' }
  );
  assert.ok(catFeat.score >= 0.75);
});
