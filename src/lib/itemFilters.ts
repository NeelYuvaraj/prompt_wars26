import type { FoundReport, LostReport, ReportStatus } from '../shared/types';

export type BrowseKind = 'all' | 'lost' | 'found';
export type DateRange = 'all' | '24h' | '7d' | '30d';

export interface BrowseFilterCriteria {
  kind: BrowseKind;
  search: string;
  category: string;
  location: string;
  dateRange: DateRange;
  nowMs?: number;
}

export interface BrowseItemRow {
  kind: 'lost' | 'found';
  id: string;
  title: string;
  category: string;
  description: string;
  location: string;
  color: string;
  brand: string;
  image_url: string | null;
  status: ReportStatus;
  eventAt: string;
  is_demo: boolean;
}

export function filterAndSortBrowseItems(
  lost: LostReport[],
  found: FoundReport[],
  criteria: BrowseFilterCriteria
): BrowseItemRow[] {
  const now = criteria.nowMs ?? Date.now();
  const maxAgeMs =
    criteria.dateRange === '24h'
      ? 24 * 3600 * 1000
      : criteria.dateRange === '7d'
        ? 7 * 24 * 3600 * 1000
        : criteria.dateRange === '30d'
          ? 30 * 24 * 3600 * 1000
          : Infinity;

  const rows: BrowseItemRow[] = [
    ...lost.map((item) => ({
      kind: 'lost' as const,
      id: item.id,
      title: item.item_name,
      category: item.category,
      description: item.description,
      location: item.location,
      color: item.primary_color,
      brand: item.brand,
      image_url: item.image_url,
      status: item.status,
      eventAt: item.lost_at,
      is_demo: item.is_demo,
    })),
    ...found.map((item) => ({
      kind: 'found' as const,
      id: item.id,
      title: item.item_name,
      category: item.category,
      description: item.description,
      location: item.location,
      color: item.primary_color,
      brand: item.brand,
      image_url: item.image_url,
      status: item.status,
      eventAt: item.found_at,
      is_demo: item.is_demo,
    })),
  ];

  const q = criteria.search.trim().toLowerCase();

  return rows
    .filter((row) => {
      if (criteria.kind !== 'all' && row.kind !== criteria.kind) return false;
      if (criteria.category !== 'all' && row.category !== criteria.category) return false;
      if (criteria.location !== 'all' && row.location !== criteria.location) return false;
      if (maxAgeMs !== Infinity) {
        const ts = Date.parse(row.eventAt);
        if (!Number.isNaN(ts) && now - ts > maxAgeMs) return false;
      }
      if (q) {
        const hay =
          `${row.title} ${row.description} ${row.color} ${row.brand} ${row.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.eventAt) - Date.parse(a.eventAt));
}

export function combineRecentReports(
  lost: LostReport[],
  found: FoundReport[],
  limit = 6
): Array<{
  id: string;
  type: 'lost' | 'found';
  title: string;
  category: string;
  location: string;
  status: ReportStatus;
  is_demo: boolean;
  date: string;
}> {
  return [
    ...lost.map((l) => ({
      id: l.id,
      type: 'lost' as const,
      title: l.item_name,
      category: l.category,
      location: l.location,
      status: l.status,
      is_demo: l.is_demo,
      date: l.created_at,
    })),
    ...found.map((f) => ({
      id: f.id,
      type: 'found' as const,
      title: f.item_name,
      category: f.category,
      location: f.location,
      status: f.status,
      is_demo: f.is_demo,
      date: f.created_at,
    })),
  ]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, limit);
}

const CLIENT_ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const CLIENT_MAX_BYTES = 5 * 1024 * 1024;

export function validateClientImageFile(
  file: Pick<File, 'type' | 'size'> | null | undefined
): string | null {
  if (!file) return null;
  if (!CLIENT_ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'Please select a JPEG, PNG, or WebP image.';
  }
  if (file.size > CLIENT_MAX_BYTES) {
    return 'Image must be under 5MB.';
  }
  return null;
}
