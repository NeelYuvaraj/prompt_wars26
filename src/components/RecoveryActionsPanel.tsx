import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import type { FoundReport, LostReport, PotentialMatch, UserProfile } from '../shared/types';

interface RecoveryActionsPanelProps {
  isLost: boolean;
  item: LostReport | FoundReport;
  lostItem: LostReport | null;
  foundItem: FoundReport | null;
  user: UserProfile | null;
  canRecoverLost: boolean;
  linkedMatches: PotentialMatch[];
  candidateFound: FoundReport[];
  myOpenLostReports: LostReport[];
  selectedLostId: string;
  onSelectLostId: (id: string) => void;
  recoveryNotes: string;
  onRecoveryNotesChange: (val: string) => void;
  busyAction: string | null;
  onClaimFound: (lostId: string, foundId: string) => void;
  onMarkRecovered: () => void;
}

export function RecoveryActionsPanel({
  isLost,
  item,
  lostItem,
  foundItem,
  user,
  canRecoverLost,
  linkedMatches,
  candidateFound,
  myOpenLostReports,
  selectedLostId,
  onSelectLostId,
  recoveryNotes,
  onRecoveryNotesChange,
  busyAction,
  onClaimFound,
  onMarkRecovered,
}: RecoveryActionsPanelProps) {
  return (
    <section
      aria-label="Recovery actions"
      className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {item.status === 'recovered' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-indigo-400" aria-hidden="true" />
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
                Found items matched with this lost report. Open Matches to answer private ownership
                verification questions and arrange desk pickup:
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
                        onClick={() => onClaimFound(lostItem!.id, f.id)}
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
              No matching found items have been submitted yet. When someone logs a found item, our
              Matching Agent automatically checks it against this report and alerts you in
              Notifications.
            </p>
          )}

          {canRecoverLost ? (
            <div className="pt-4 border-t border-white/[0.08] space-y-3">
              <label
                htmlFor="recovery-notes-input"
                className="block text-xs font-medium text-slate-200"
              >
                Already recovered your item or picked it up in person?
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  id="recovery-notes-input"
                  type="text"
                  value={recoveryNotes}
                  onChange={(e) => onRecoveryNotesChange(e.target.value)}
                  placeholder="Optional recovery note (e.g., Found in classroom / Picked up at desk)"
                  className="flex-1 px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
                />
                <button
                  type="button"
                  disabled={busyAction === 'recover'}
                  onClick={onMarkRecovered}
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
                <label htmlFor="claim-lost-select" className="sr-only">
                  Select your lost item report
                </label>
                <select
                  id="claim-lost-select"
                  value={selectedLostId}
                  onChange={(e) => onSelectLostId(e.target.value)}
                  className="flex-1 px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:border-indigo-400"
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
                  onClick={() => onClaimFound(selectedLostId, foundItem!.id)}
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
  );
}
