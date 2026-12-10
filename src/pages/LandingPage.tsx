import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Cpu, Eye, GitCompareArrows, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { ItemImage } from '../components/ItemImage';
import type { FoundReport, LostReport, PlatformStats, PotentialMatch } from '../shared/types';

export function LandingPage() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [featuredMatch, setFeaturedMatch] = useState<PotentialMatch | null>(null);
  const [latestReport, setLatestReport] = useState<{
    kind: 'lost' | 'found';
    id: string;
    item_name: string;
    location: string;
    description: string;
    image_url?: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([api.getStats(), api.getMatches(), api.getItems()])
      .then(([statsRes, matchesRes, itemsRes]) => {
        setStats(statsRes);
        if (matchesRes.matches.length > 0) {
          setFeaturedMatch(matchesRes.matches[0]);
        } else {
          const all: Array<{ kind: 'lost' | 'found'; created_at: string; item: LostReport | FoundReport }> = [
            ...itemsRes.lost.map((item) => ({ kind: 'lost' as const, created_at: item.created_at, item })),
            ...itemsRes.found.map((item) => ({ kind: 'found' as const, created_at: item.created_at, item })),
          ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
          if (all.length > 0) {
            setLatestReport({
              kind: all[0].kind,
              id: all[0].item.id,
              item_name: all[0].item.item_name,
              location: all[0].item.location,
              description: all[0].item.description,
              image_url: all[0].item.image_url || undefined,
            });
          }
        }
      })
      .catch(() => setStats(null));
  }, []);

  const howItWorks = [
    {
      step: '01. Submit & Analyse',
      detail:
        'Upload a photo and description of a lost or found belonging. Our Image Intelligence Agent extracts structured visual traits once and caches them.',
    },
    {
      step: '02. Weighted Cross-Matching',
      detail:
        'The Matching Agent scores candidates across visual attributes (35%), descriptions (25%), category & features (20%), location (10%), and time (10%).',
    },
    {
      step: '03. Confidential Verification',
      detail:
        'Private owner clues never appear publicly. The Verification Agent asks targeted, non-leaking questions before any desk handover.',
    },
    {
      step: '04. Authorized Recovery',
      detail:
        'Campus staff or administrators review uncertain cases and confirm release, updating both reports and permanent recovery logs.',
    },
  ];

  const features = [
    {
      Icon: Eye,
      title: 'Visual Feature Extraction',
      body: 'Extracts object type, primary and secondary colors, brand markings, and visible wear without duplicating API calls.',
    },
    {
      Icon: GitCompareArrows,
      title: 'Explainable Match Scoring',
      body: 'Shows side-by-side comparisons, exact weighted factor breakdowns, matching traits, and conflicting details.',
    },
    {
      Icon: Lock,
      title: 'Zero-Leak Ownership Checks',
      body: 'Confidential identifying marks stay isolated on the server and are never exposed to finders or public browse views.',
    },
    {
      Icon: ShieldCheck,
      title: 'Human-in-the-Loop Release',
      body: 'AI confidence flags likely matches and disputes, while authorized campus staff finalize every physical handover.',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 space-y-20">
      {/* Hero Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          <p className="text-xs font-medium tracking-wide text-indigo-400">
            Campus Multi-Agent Recovery Platform
          </p>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.08] text-balance">
            Lost something? Let AI find it.
          </h1>
          <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
            Connect lost-item reports with campus desk turn-ins through automated vision analysis,
            transparent weighted matching, and private ownership verification.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Link
              to="/report/lost"
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Report Lost Item</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/report/found"
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-[#141720] hover:bg-[#1C202C] text-slate-100 border border-white/[0.12] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Report Found Item</span>
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col justify-between">
          {featuredMatch ? (
            <>
              <ItemImage
                src={featuredMatch.found_report?.image_url || featuredMatch.lost_report?.image_url}
                alt={featuredMatch.lost_report?.item_name || 'Matched item'}
                className="w-full h-64 lg:h-72 object-cover"
              />
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Latest Active Match</span>
                  <span className="font-mono text-indigo-300 tabular-nums">
                    {Math.round(featuredMatch.match_score * 100)}% match
                  </span>
                </div>
                <h2 className="text-base font-semibold text-white">
                  {featuredMatch.lost_report?.item_name ||
                    featuredMatch.found_report?.item_name ||
                    'Matched Item'}
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">
                  {featuredMatch.explanation}
                </p>
                <Link
                  to="/matches"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 pt-1"
                >
                  <span>Inspect live match</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </>
          ) : latestReport ? (
            <>
              <ItemImage
                src={latestReport.image_url}
                alt={latestReport.item_name}
                className="w-full h-64 lg:h-72 object-cover"
              />
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="capitalize">Latest {latestReport.kind} Report</span>
                  <span>{latestReport.location}</span>
                </div>
                <h2 className="text-base font-semibold text-white">{latestReport.item_name}</h2>
                <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">
                  {latestReport.description}
                </p>
                <Link
                  to={`/items/${latestReport.kind}/${latestReport.id}`}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 pt-1"
                >
                  <span>View report details</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </>
          ) : (
            <div className="p-6 flex flex-col justify-between h-full space-y-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Multi-Agent Pipeline</span>
                  <span className="font-mono text-emerald-400">Standing by</span>
                </div>
                <h2 className="text-lg font-semibold text-white">
                  No reports submitted yet
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Submit a lost or found report with a photo to trigger vision extraction,
                  weighted cross-matching, and private ownership verification.
                </p>
              </div>

              <div className="space-y-2.5 border-t border-white/[0.08] pt-4 text-xs">
                {[
                  { agent: 'Image Agent', role: 'Extracts color, shape, brand & wear once' },
                  { agent: 'Matching Agent', role: 'Scores visual, text, category, location & time' },
                  { agent: 'Verification Agent', role: 'Asks non-leaking ownership questions' },
                  { agent: 'Notification Agent', role: 'Alerts owners and desk staff on high matches' },
                  { agent: 'Orchestrator', role: 'Coordinates end-to-end recovery & audit logs' },
                ].map((row) => (
                  <div key={row.agent} className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium shrink-0">
                      <Cpu className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
                      {row.agent}
                    </span>
                    <span className="text-slate-400 truncate text-right">{row.role}</span>
                  </div>
                ))}
              </div>

              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                <span>Open operations dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Live Database Statistics */}
      <section aria-label="Platform statistics" className="border-y border-white/[0.08] py-8">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <div className="text-xs text-slate-400">Lost Reports Logged</div>
            <div className="text-3xl font-display font-bold text-white tabular-nums mt-1">
              {stats ? stats.total_lost : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Found Items Catalogued</div>
            <div className="text-3xl font-display font-bold text-white tabular-nums mt-1">
              {stats ? stats.total_found : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Potential Matches</div>
            <div className="text-3xl font-display font-bold text-indigo-400 tabular-nums mt-1">
              {stats ? stats.potential_matches : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Verified Recoveries</div>
            <div className="text-3xl font-display font-bold text-emerald-400 tabular-nums mt-1">
              {stats ? stats.recovered_items : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="space-y-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            How It Works
          </h2>
          <p className="text-sm text-slate-400 mt-2">
            Five specialised backend agents coordinate every stage from photo intake to authorized
            campus pickup.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {howItWorks.map((item) => (
            <div
              key={item.step}
              className="bg-[#111319] border border-white/[0.08] rounded-xl p-5 space-y-2.5"
            >
              <h3 className="text-sm font-semibold text-white">{item.step}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="space-y-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Designed for Campus Accuracy and Privacy
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {features.map(({ Icon, title, body }) => (
            <div
              key={title}
              className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 flex items-start gap-4"
            >
              <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 shrink-0">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-white">{title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
