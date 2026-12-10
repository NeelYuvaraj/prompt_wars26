import test from 'node:test';
import assert from 'node:assert/strict';
import {
  combineRecentReports,
  filterAndSortBrowseItems,
  validateClientImageFile,
} from './itemFilters.ts';
import type { FoundReport, LostReport } from '../shared/types.ts';

const nowIso = '2026-12-10T10:00:00.000Z';
const nowMs = Date.parse(nowIso);

const lostList: LostReport[] = [
  {
    id: 'l-1',
    reporter_id: 'u-1',
    item_name: 'Sony Noise Cancelling Headphones',
    category: 'Electronics',
    description: 'Silver WH-1000XM5 headphones left near quiet study carrel',
    image_url: null,
    image_hash: null,
    lost_at: '2026-12-10T04:00:00.000Z',
    location: 'Science Library',
    primary_color: 'Silver',
    brand: 'Sony',
    distinctive_features: 'Small nick on left earcup',
    status: 'open',
    is_demo: false,
    created_at: '2026-12-10T05:00:00.000Z',
    updated_at: '2026-12-10T05:00:00.000Z',
  },
  {
    id: 'l-2',
    reporter_id: 'u-2',
    item_name: 'Old Brass Keyring',
    category: 'Keys & ID Cards',
    description: 'Four brass keys on leather fob',
    image_url: null,
    image_hash: null,
    lost_at: '2026-11-25T10:00:00.000Z',
    location: 'Engineering Hall',
    primary_color: 'Gold',
    brand: '',
    distinctive_features: 'Stamped room 204',
    status: 'open',
    is_demo: false,
    created_at: '2026-11-25T10:15:00.000Z',
    updated_at: '2026-11-25T10:15:00.000Z',
  },
];

const foundList: FoundReport[] = [
  {
    id: 'f-1',
    reporter_id: 'u-3',
    item_name: 'Silver Wireless Headphones',
    category: 'Electronics',
    description: 'Over-ear Sony headphones handed in at front counter',
    image_url: null,
    image_hash: null,
    found_at: '2026-12-08T12:00:00.000Z',
    location: 'Science Library',
    primary_color: 'Silver',
    brand: 'Sony',
    visible_characteristics: 'Case included',
    storage_location: 'Science Library Desk',
    status: 'open',
    is_demo: false,
    created_at: '2026-12-08T12:30:00.000Z',
    updated_at: '2026-12-08T12:30:00.000Z',
  },
];

test('filterAndSortBrowseItems filters by kind, category, location, date window, and search text', () => {
  const allSorted = filterAndSortBrowseItems(lostList, foundList, {
    kind: 'all',
    search: '',
    category: 'all',
    location: 'all',
    dateRange: 'all',
    nowMs,
  });
  assert.deepEqual(
    allSorted.map((r) => r.id),
    ['l-1', 'f-1', 'l-2']
  );

  const last24h = filterAndSortBrowseItems(lostList, foundList, {
    kind: 'all',
    search: '',
    category: 'all',
    location: 'all',
    dateRange: '24h',
    nowMs,
  });
  assert.deepEqual(
    last24h.map((r) => r.id),
    ['l-1']
  );

  const foundOnly = filterAndSortBrowseItems(lostList, foundList, {
    kind: 'found',
    search: 'sony',
    category: 'Electronics',
    location: 'Science Library',
    dateRange: '7d',
    nowMs,
  });
  assert.deepEqual(
    foundOnly.map((r) => r.id),
    ['f-1']
  );

  const noMatch = filterAndSortBrowseItems(lostList, foundList, {
    kind: 'all',
    search: 'hydroflask',
    category: 'all',
    location: 'all',
    dateRange: 'all',
    nowMs,
  });
  assert.equal(noMatch.length, 0);
});

test('combineRecentReports merges and sorts descending with configurable limit', () => {
  const recent = combineRecentReports(lostList, foundList, 2);
  assert.equal(recent.length, 2);
  assert.deepEqual(
    recent.map((r) => `${r.type}:${r.id}`),
    ['lost:l-1', 'found:f-1']
  );
});

test('validateClientImageFile enforces MIME allowlist and 5MB cap', () => {
  assert.equal(validateClientImageFile(null), null);
  assert.equal(validateClientImageFile({ type: 'image/jpeg', size: 1024 }), null);
  assert.equal(validateClientImageFile({ type: 'image/png', size: 2048 }), null);
  assert.equal(validateClientImageFile({ type: 'image/webp', size: 2048 }), null);
  assert.equal(
    validateClientImageFile({ type: 'image/svg+xml', size: 512 }),
    'Please select a JPEG, PNG, or WebP image.'
  );
  assert.equal(
    validateClientImageFile({ type: 'image/jpeg', size: 5 * 1024 * 1024 + 1 }),
    'Image must be under 5MB.'
  );
});
