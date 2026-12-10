import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { ItemImage } from '../components/ItemImage';
import { CAMPUS_LOCATIONS, ITEM_CATEGORIES, type FoundReport, type LostReport } from '../shared/types';

type BrowseKind = 'all' | 'lost' | 'found';
type DateRange = 'all' | '24h' | '7d' | '30d';

export function BrowseItemsPage() {
  const [lost, setLost] = useState<LostReport[]>([]);
  const [found, setFound] = useState<FoundReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kind, setKind] = useState<BrowseKind>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [dateRange, setDateRange] = useState<DateRange>('all');

  useEffect(() => {
    api
      .getItems()
      .then((res) => {
        setLost(res.lost);
        setFound(res.found);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load items.'))
      .finally(() => setLoading(false));
  }, []);

  const combined = useMemo(() => {
    const now = Date.now();
    const maxAgeMs =
      dateRange === '24h'
        ? 24 * 3600 * 1000
        : dateRange === '7d'
          ? 7 * 24 * 3600 * 1000
          : dateRange === '30d'
            ? 30 * 24 * 3600 * 1000
            : Infinity;

    const rows = [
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

    const q = search.trim().toLowerCase();

    return rows
      .filter((row) => {
        if (kind !== 'all' && row.kind !== kind) return false;
        if (categoryFilter !== 'all' && row.category !== categoryFilter) return false;
        if (locationFilter !== 'all' && row.location !== locationFilter) return false;
        if (maxAgeMs !== Infinity) {
          const ts = Date.parse(row.eventAt);
          if (!Number.isNaN(ts) && now - ts > maxAgeMs) return false;
        }
        if (q) {
          const hay = `${row.title} ${row.description} ${row.color} ${row.brand} ${row.location}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.eventAt) - Date.parse(a.eventAt));
  }, [lost, found, kind, categoryFilter, locationFilter, dateRange, search]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Browse Lost &amp; Found Items
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Filter active campus reports by type, category, location, or date. Private ownership
            details remain hidden.
          </p>
        </div>

        {/* Segmented Type Filter */}
        <div
          role="group"
          aria-label="Filter by report type"
          className="inline-flex p-1 bg-[#111319] border border-white/[0.08] rounded-lg self-start"
        >
          {(['all', 'lost', 'found'] as BrowseKind[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setKind(tab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap shrink-0 transition-colors ${
                kind === tab ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab === 'all' ? 'All Items' : `${tab} Items`}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label htmlFor="browse-search" className="sr-only">
            Search items
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="browse-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, color, brand..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#090A0D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="browse-category" className="sr-only">
            Category filter
          </label>
          <select
            id="browse-category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#090A0D] border border-white/[0.1] rounded-lg text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="all">All Categories</option>
            {ITEM_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="browse-location" className="sr-only">
            Location filter
          </label>
          <select
            id="browse-location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-[#090A0D] border border-white/[0.1] rounded-lg text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="all">All Campus Locations</option>
            {CAMPUS_LOCATIONS.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="browse-date" className="sr-only">
            Date filter
          </label>
          <select
            id="browse-date"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRange)}
            className="w-full px-3 py-2 text-sm bg-[#090A0D] border border-white/[0.1] rounded-lg text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="all">Any Date</option>
            <option value="24h">Last 24 Hours</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-rose-500/10 border border-rose-500/30 text-rose-200 p-4 rounded-lg text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-80 bg-[#111319] border border-white/[0.08] rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : lost.length === 0 && found.length === 0 ? (
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <p className="text-sm text-slate-300">No lost or found items have been reported yet.</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/report/lost"
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
            >
              Report Lost Item
            </Link>
            <Link
              to="/report/found"
              className="px-4 py-2 text-xs font-semibold bg-[#181B24] hover:bg-[#202430] text-slate-200 border border-white/10 rounded-lg transition-colors"
            >
              Report Found Item
            </Link>
          </div>
        </div>
      ) : combined.length === 0 ? (
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">No items match your current filter selection.</p>
          <button
            type="button"
            onClick={() => {
              setKind('all');
              setSearch('');
              setCategoryFilter('all');
              setLocationFilter('all');
              setDateRange('all');
            }}
            className="px-4 py-2 text-xs font-medium bg-[#181B24] hover:bg-[#202430] text-white border border-white/[0.1] rounded-lg"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {combined.map((item) => (
            <Link
              key={`${item.kind}-${item.id}`}
              to={`/items/${item.kind}/${item.id}`}
              className="group bg-[#111319] border border-white/[0.08] hover:border-indigo-500/40 rounded-xl overflow-hidden flex flex-col transition-colors"
            >
              <ItemImage
                src={item.image_url}
                alt={item.title}
                className="w-full h-48 group-hover:scale-[1.01] transition-transform"
              />
              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className={item.kind === 'lost' ? 'text-amber-300' : 'text-emerald-300'}>
                      {item.kind === 'lost' ? 'Lost' : 'Found'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.category}</span>
                    {item.is_demo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">Demo record</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-white group-hover:text-indigo-300 transition-colors">
                    {item.title}
                  </h2>
                  <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs text-slate-400">
                  <span>{item.location}</span>
                  <span className="font-mono capitalize text-slate-300">{item.status}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
