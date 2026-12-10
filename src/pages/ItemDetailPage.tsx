import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ItemImage } from '../components/ItemImage';
import type { FoundReport, LostReport, PotentialMatch } from '../shared/types';

export function ItemDetailPage() {
  const { type, id } = useParams<{ type: 'lost' | 'found'; id: string }>();
  const { user, refreshUnreadCount } = useAuth();
  const navigate = useNavigate();

  const [item, setItem] = useState<LostReport | FoundReport | null>(null);
  const [linkedMatches, setLinkedMatches] = useState<PotentialMatch[]>([]);
  const [openFoundReports, setOpenFoundReports] = useState<FoundReport[]>([]);
  const [myOpenLostReports, setMyOpenLostReports] = useState<LostReport[]>([]);
  const [selectedLostId, setSelectedLostId] = useState('');
  const [recoveryNotes, setRecoveryNotes] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!type || !id || (type !== 'lost' && type !== 'found')) {
      setError('Invalid item link.');
      setLoading(false);
      return;
    }

    try {
      const [detailRes, matchesRes, itemsRes] = await Promise.all([
        api.getItemDetail(type, id),
        api.getMatches(),
        api.getItems(),
      ]);

      setItem(detailRes.item);

      const matches = matchesRes.matches.filter((m) =>
        type === 'lost' ? m.lost_report_id === id : m.found_report_id === id
      );
      setLinkedMatches(matches);

      const openFound = itemsRes.found.filter(
        (f) => f.status !== 'recovered' && f.status !== 'closed'
      );
      setOpenFoundReports(openFound);

      if (user) {
        const mine = itemsRes.lost.filter(
          (l) =>
            (l.reporter_id === user.id || user.role === 'admin' || user.role === 'staff') &&
            l.status !== 'recovered' &&
            l.status !== 'closed'
        );
        setMyOpenLostReports(mine);
        if (mine.length > 0) {
          setSelectedLostId((prev) => (mine.some((m) => m.id === prev) ? prev : mine[0].id));
        }
      } else {
        setMyOpenLostReports([]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Item not found.');
    } finally {
      setLoading(false);
    }
  }, [type, id, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleMarkRecovered = async () => {
    if (!id || type !== 'lost') return;
    setActionError(null);
    setActionMessage(null);
    setBusyAction('recover');
    try {
      const res = await api.markLostRecovered(id, recoveryNotes);
      setItem(res.report);
      await Promise.all([loadData(), refreshUnreadCount()]);
      setActionMessage('Item marked as recovered. Status and campus statistics have been updated.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to mark item recovered.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimFound = async (lostId: string, foundId: string) => {
    setActionError(null);
    setActionMessage(null);
    setBusyAction(foundId);
    try {
      await api.claimFoundItem(lostId, foundId);
      await refreshUnreadCount();
      navigate('/matches');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not initiate verification.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="h-96 bg-[#111319] border border-white/[0.08] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <Link to="/browse" className="inline-flex items-center gap-1.5 text-xs text-indigo-400">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Browse</span>
        </Link>
        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-200 p-5 rounded-xl text-sm">
          {error || 'Item not found.'}
        </div>
      </div>
    );
  }

  const isLost = type === 'lost';
  const lostItem = isLost ? (item as LostReport) : null;
  const foundItem = !isLost ? (item as FoundReport) : null;
  const analysis = item.image_analysis;
  const canRecoverLost =
    Boolean(lostItem) &&
    Boolean(user) &&
    (user!.id === lostItem!.reporter_id || user!.role === 'admin' || user!.role === 'staff');

  const candidateFound = isLost
    ? openFoundReports.filter((f) => !linkedMatches.some((m) => m.found_report_id === f.id))
    : [];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/browse"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Browse Items</span>
        </Link>
        <Link
          to="/matches"
          className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
        >
          View Potential Matches
        </Link>
      </div>

      {actionError && (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 text-rose-200 px-4 py-3 rounded-lg text-sm"
        >
          {actionError}
        </div>
      )}

      {actionMessage && (
        <div
          role="status"
          className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 px-4 py-3 rounded-lg text-sm"
        >
          {actionMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden">
          <ItemImage src={item.image_url} alt={item.item_name} className="w-full h-72 sm:h-80" />
        </div>

        <div className="lg:col-span-7 bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5">
          <div>
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
              <span className={isLost ? 'text-amber-300' : 'text-emerald-300'}>
                {isLost ? 'Lost Report' : 'Found Report'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{item.category}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize font-mono text-slate-300">{item.status}</span>
              {item.is_demo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">Demo record</span>
                </>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">{item.item_name}</h1>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">{item.description}</p>
          </div>

          <dl className="grid grid-cols-2 gap-4 pt-4 border-t border-white/[0.08] text-sm">
            <div>
              <dt className="text-xs text-slate-500">Location</dt>
              <dd className="text-slate-200 mt-0.5">{item.location}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{isLost ? 'Lost At' : 'Found At'}</dt>
              <dd className="text-slate-200 font-mono text-xs mt-0.5">
                {new Date(isLost ? lostItem!.lost_at : foundItem!.found_at).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Primary Colour</dt>
              <dd className="text-slate-200 mt-0.5">{item.primary_color || 'Not specified'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Brand</dt>
              <dd className="text-slate-200 mt-0.5">{item.brand || 'Unmarked'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">
                {isLost ? 'Distinctive Characteristics' : 'Visible Characteristics'}
              </dt>
              <dd className="text-slate-200 mt-0.5">
                {(isLost ? lostItem!.distinctive_features : foundItem!.visible_characteristics) ||
                  'None listed'}
              </dd>
            </div>
            {foundItem && (
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">Current Storage Location</dt>
                <dd className="text-indigo-300 font-medium mt-0.5">{foundItem.storage_location}</dd>
              </div>
            )}
          </dl>

          {lostItem?.private_verification_details && (
            <div className="p-4 bg-[#090A0D] border border-indigo-500/30 rounded-lg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                <Lock className="w-3.5 h-3.5" />
                <span>Your Confidential Verification Note (Private)</span>
              </div>
              <p className="text-xs text-slate-300">{lostItem.private_verification_details}</p>
            </div>
          )}
        </div>
      </div>

      {/* Recovery & Claim Actions Panel */}
      <section
        aria-label="Recovery actions"
        className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {item.status === 'recovered' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
            )}
            <h2 className="text-base font-semibold text-white">
              {isLost ? 'How to Recover This Item' : 'Claim & Recovery Status'}
            </h2>
          </div>
          <span className="text-xs font-mono capitalize text-slate-400">
            Current Status: {item.status}
          </span>
        </div>

        {item.status === 'recovered' ? (
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-sm text-emerald-200">
            This item has been marked as recovered and logged in the campus recovery record.
          </div>
        ) : isLost ? (
          <div className="space-y-5">
            {linkedMatches.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  Found items matched with this lost report. Open Matches to answer private
                  ownership verification questions and arrange desk pickup:
                </p>
                {linkedMatches.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 bg-[#090A0D] border border-indigo-500/30 rounded-lg flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-white">
                        {m.found_report?.item_name || 'Matched Found Item'} (
                        {Math.round(m.match_score * 100)}% match)
                      </div>
                      <div className="text-xs text-slate-400">
                        Location: {m.found_report?.location || 'Campus'} · Storage:{' '}
                        {m.found_report?.storage_location || 'Campus Desk'}
                      </div>
                    </div>
                    <Link
                      to="/matches"
                      className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      {m.verification_session ? 'Open Verification' : 'Verify & Recover'}
                    </Link>
                  </div>
                ))}
              </div>
            ) : candidateFound.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  No automated match exceeded the score threshold yet, but you can claim any active
                  found item below to start private ownership verification:
                </p>
                <div className="space-y-2.5">
                  {candidateFound.slice(0, 4).map((f) => (
                    <div
                      key={f.id}
                      className="p-4 bg-[#090A0D] border border-white/[0.08] rounded-lg flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-medium text-white truncate">{f.item_name}</div>
                        <div className="text-xs text-slate-400">
                          {f.category} · {f.location} · Stored at {f.storage_location}
                        </div>
                      </div>
                      {canRecoverLost ? (
                        <button
                          type="button"
                          disabled={busyAction === f.id}
                          onClick={() => void handleClaimFound(lostItem!.id, f.id)}
                          className="px-3.5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          {busyAction === f.id ? 'Starting...' : 'Claim & Verify Ownership'}
                        </button>
                      ) : (
                        <Link
                          to={`/items/found/${f.id}`}
                          className="px-3.5 py-2 text-xs font-medium bg-[#181B24] text-slate-200 border border-white/10 rounded-lg"
                        >
                          Inspect Found Item
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                No matching found items have been submitted yet. When someone logs a found item,
                our Matching Agent automatically checks it against this report and alerts you in
                Notifications.
              </p>
            )}

            {canRecoverLost ? (
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <div className="text-xs font-medium text-slate-200">
                  Already recovered your item or picked it up in person?
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={recoveryNotes}
                    onChange={(e) => setRecoveryNotes(e.target.value)}
                    placeholder="Optional recovery note (e.g., Found in classroom / Picked up at desk)"
                    className="flex-1 px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'recover'}
                    onClick={() => void handleMarkRecovered()}
                    className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {busyAction === 'recover' ? 'Updating...' : 'Mark Item as Recovered'}
                  </button>
                </div>
              </div>
            ) : !user ? (
              <div className="pt-3 border-t border-white/[0.08] text-xs text-slate-400">
                <Link to="/auth" className="text-indigo-400 hover:underline">
                  Sign in as the report owner
                </Link>{' '}
                to claim matched items or mark this report as recovered.
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-slate-300 leading-relaxed">
              This item is held at{' '}
              <span className="text-indigo-300 font-medium">{foundItem!.storage_location}</span>. To
              recover it, link it with your lost item report and complete private ownership
              verification.
            </p>

            {user ? (
              myOpenLostReports.length > 0 ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <select
                    aria-label="Select your lost item report"
                    value={selectedLostId}
                    onChange={(e) => setSelectedLostId(e.target.value)}
                    className="flex-1 px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:border-indigo-500"
                  >
                    {myOpenLostReports.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.item_name} ({l.location})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedLostId || busyAction === foundItem!.id}
                    onClick={() => void handleClaimFound(selectedLostId, foundItem!.id)}
                    className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {busyAction === foundItem!.id
                      ? 'Opening Verification...'
                      : 'Claim & Start Verification'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to="/report/lost"
                    className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
                  >
                    Report Lost Item to Claim
                  </Link>
                  <span className="text-xs text-slate-400">
                    Submit your lost report with private ownership details to verify this item.
                  </span>
                </div>
              )
            ) : (
              <Link
                to="/auth"
                className="inline-flex px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
              >
                Sign In to Claim This Item
              </Link>
            )}
          </div>
        )}
      </section>

      {/* Image Intelligence Agent Structured Attributes */}
      {analysis && (
        <section className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-indigo-400" />
              <h2 className="text-base font-semibold text-white">
                Image Intelligence Agent Extraction
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Model: {analysis.model_used} · Mode: {analysis.ai_mode}
            </span>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-2 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Object Type</dt>
              <dd className="text-slate-200 mt-0.5">{analysis.object_type}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Primary Colour</dt>
              <dd className="text-slate-200 mt-0.5">{analysis.primary_color}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Secondary Colour</dt>
              <dd className="text-slate-200 mt-0.5">{analysis.secondary_color || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Brand Markings</dt>
              <dd className="text-slate-200 mt-0.5">{analysis.brand_markings}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">Shape</dt>
              <dd className="text-slate-200 mt-0.5">{analysis.shape}</dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06] text-xs">
            <div>
              <div className="text-slate-500 mb-1">Visible Features</div>
              <div className="text-slate-300">
                {analysis.visible_features.join(' · ') || 'None extracted'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 mb-1">Distinctive Characteristics</div>
              <div className="text-slate-300">
                {analysis.distinctive_characteristics.join(' · ') || 'None extracted'}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
