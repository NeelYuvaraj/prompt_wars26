import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Lock } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ItemImage } from '../components/ItemImage';
import { StatusBanner } from '../components/StatusBanner';
import { RecoveryActionsPanel } from '../components/RecoveryActionsPanel';
import { ImageAnalysisCard } from '../components/ImageAnalysisCard';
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
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Browse</span>
        </Link>
        <StatusBanner variant="error" message={error || 'Item not found.'} />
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
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Browse Items</span>
        </Link>
        <Link
          to="/matches"
          className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors"
        >
          View Potential Matches
        </Link>
      </div>

      <StatusBanner variant="error" message={actionError} />
      <StatusBanner variant="success" message={actionMessage} />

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
                  <span className="text-slate-400">Demo record</span>
                </>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">{item.item_name}</h1>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">{item.description}</p>
          </div>

          <dl className="grid grid-cols-2 gap-4 pt-4 border-t border-white/[0.08] text-sm">
            <div>
              <dt className="text-xs text-slate-400">Location</dt>
              <dd className="text-slate-200 mt-0.5">{item.location}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">{isLost ? 'Lost At' : 'Found At'}</dt>
              <dd className="text-slate-200 font-mono text-xs mt-0.5">
                {new Date(isLost ? lostItem!.lost_at : foundItem!.found_at).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Primary Colour</dt>
              <dd className="text-slate-200 mt-0.5">{item.primary_color || 'Not specified'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-400">Brand</dt>
              <dd className="text-slate-200 mt-0.5">{item.brand || 'Unmarked'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-400">
                {isLost ? 'Distinctive Characteristics' : 'Visible Characteristics'}
              </dt>
              <dd className="text-slate-200 mt-0.5">
                {(isLost ? lostItem!.distinctive_features : foundItem!.visible_characteristics) ||
                  'None listed'}
              </dd>
            </div>
            {foundItem && (
              <div className="col-span-2">
                <dt className="text-xs text-slate-400">Current Storage Location</dt>
                <dd className="text-indigo-300 font-medium mt-0.5">{foundItem.storage_location}</dd>
              </div>
            )}
          </dl>

          {lostItem?.private_verification_details && (
            <div className="p-4 bg-[#090A0D] border border-indigo-500/30 rounded-lg space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Your Confidential Verification Note (Private)</span>
              </div>
              <p className="text-xs text-slate-300">{lostItem.private_verification_details}</p>
            </div>
          )}
        </div>
      </div>

      <RecoveryActionsPanel
        isLost={isLost}
        item={item}
        lostItem={lostItem}
        foundItem={foundItem}
        user={user}
        canRecoverLost={canRecoverLost}
        linkedMatches={linkedMatches}
        candidateFound={candidateFound}
        myOpenLostReports={myOpenLostReports}
        selectedLostId={selectedLostId}
        onSelectLostId={setSelectedLostId}
        recoveryNotes={recoveryNotes}
        onRecoveryNotesChange={setRecoveryNotes}
        busyAction={busyAction}
        onClaimFound={(lostId, foundId) => void handleClaimFound(lostId, foundId)}
        onMarkRecovered={() => void handleMarkRecovered()}
      />

      {analysis && <ImageAnalysisCard analysis={analysis} />}
    </div>
  );
}
