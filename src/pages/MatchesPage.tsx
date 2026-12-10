import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ItemImage } from '../components/ItemImage';
import type { PotentialMatch } from '../shared/types';

export function MatchesPage() {
  const { user, refreshUnreadCount } = useAuth();
  const [matches, setMatches] = useState<PotentialMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [answerMap, setAnswerMap] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    try {
      const res = await api.getMatches();
      setMatches(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load matches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  const handleStartVerification = async (matchId: string) => {
    setError(null);
    setStatusMessage(null);
    setBusyMatchId(matchId);
    try {
      await api.initiateVerification(matchId);
      await Promise.all([loadMatches(), refreshUnreadCount()]);
      setStatusMessage('Verification questions generated. Answer them below to submit your claim.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate verification.');
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleSubmitAnswers = async (
    e: React.FormEvent,
    sessionId: string,
    questionIds: string[],
    matchId: string
  ) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setBusyMatchId(matchId);

    const payload = questionIds.map((qid) => ({
      question_id: qid,
      answer_text: (answerMap[qid] || '').trim(),
    }));

    if (payload.some((p) => !p.answer_text)) {
      setError('Please answer every verification question before submitting.');
      setBusyMatchId(null);
      return;
    }

    try {
      const res = await api.submitVerificationAnswers(sessionId, payload);
      await Promise.all([loadMatches(), refreshUnreadCount()]);
      setStatusMessage(
        `Verification evaluated (${res.session.ai_evaluation_verdict.replace('_', ' ')}). Queued for authorized campus staff confirmation.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit answers.');
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleConfirmRecovered = async (lostId: string, matchId: string) => {
    setError(null);
    setStatusMessage(null);
    setBusyMatchId(matchId);
    try {
      await api.markLostRecovered(lostId, 'Confirmed recovered via Matches view.');
      await Promise.all([loadMatches(), refreshUnreadCount()]);
      setStatusMessage('Item marked as recovered. Linked lost & found reports are now closed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete recovery.');
    } finally {
      setBusyMatchId(null);
    }
  };

  const handleStaffApproveRecovery = async (sessionId: string, matchId: string, storageLoc: string) => {
    setError(null);
    setStatusMessage(null);
    setBusyMatchId(matchId);
    try {
      await api.submitAdminDecision(
        sessionId,
        'approve_recovery',
        `Desk handover authorized at ${storageLoc}.`
      );
      await Promise.all([loadMatches(), refreshUnreadCount()]);
      setStatusMessage(`Recovery authorized. Ready for handover at ${storageLoc}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not authorize recovery.');
    } finally {
      setBusyMatchId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            AI Potential Matches &amp; Verification
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Review side-by-side comparisons, weighted factor scores, differences, and private
            ownership verification.
          </p>
        </div>

        {(user?.role === 'admin' || user?.role === 'staff') && (
          <Link
            to="/admin"
            className="px-4 py-2 text-xs font-semibold bg-[#141720] hover:bg-[#1C202C] text-indigo-300 border border-indigo-500/30 rounded-lg whitespace-nowrap shrink-0"
          >
            Open Admin Review Queue
          </Link>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 text-rose-200 px-4 py-3 rounded-lg text-sm"
        >
          {error}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="bg-indigo-500/10 border border-indigo-500/30 text-indigo-200 px-4 py-3 rounded-lg text-sm"
        >
          {statusMessage}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-64 bg-[#111319] border border-white/[0.08] rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">No potential matches above threshold yet.</p>
          <div className="flex items-center justify-center gap-3">
            <Link
              to="/report/lost"
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
            >
              Report Lost Item
            </Link>
            <Link
              to="/report/found"
              className="px-4 py-2 text-xs font-semibold bg-[#181B24] text-slate-200 border border-white/10 rounded-lg"
            >
              Report Found Item
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {matches.map((match) => {
            const pct = Math.round(match.match_score * 100);
            const session = match.verification_session;
            const lost = match.lost_report;
            const found = match.found_report;

            const canOwnerRecover =
              Boolean(user) &&
              Boolean(lost) &&
              (user!.id === lost!.reporter_id || user!.role === 'admin' || user!.role === 'staff');
            const isStaffOrAdmin = user?.role === 'staff' || user?.role === 'admin';
            const stepStage =
              match.status === 'recovered' || session?.status === 'approved'
                ? 4
                : session?.status === 'under_review'
                  ? 3
                  : session
                    ? 2
                    : 1;

            return (
              <article
                key={match.id}
                className="bg-[#111319] border border-white/[0.08] rounded-xl overflow-hidden"
              >
                {/* Header Row */}
                <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                      <span>Match Status: {match.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>Scoring Mode: {match.ai_mode}</span>
                      {match.is_demo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">Demo record</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-semibold text-white">
                      {lost?.item_name || 'Lost Item'} ↔ {found?.item_name || 'Found Item'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right mr-1">
                      <div className="text-xs text-slate-400">Overall Match</div>
                      <div className="text-2xl font-display font-bold text-indigo-400 tabular-nums">
                        {pct}%
                      </div>
                    </div>

                    {!session && match.status !== 'recovered' && (
                      <button
                        type="button"
                        disabled={!user || busyMatchId === match.id}
                        onClick={() => void handleStartVerification(match.id)}
                        className="px-4 py-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        {busyMatchId === match.id ? 'Generating...' : 'Start Verification'}
                      </button>
                    )}

                    {isStaffOrAdmin &&
                      session &&
                      session.status !== 'approved' &&
                      session.status !== 'rejected' &&
                      match.status !== 'recovered' && (
                        <button
                          type="button"
                          disabled={busyMatchId === match.id}
                          onClick={() =>
                            void handleStaffApproveRecovery(
                              session.id,
                              match.id,
                              found?.storage_location || 'Campus Security Desk'
                            )
                          }
                          className="px-4 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          {busyMatchId === match.id ? 'Authorizing...' : 'Approve & Complete Recovery'}
                        </button>
                      )}

                    {canOwnerRecover && lost && match.status !== 'recovered' && (
                      <button
                        type="button"
                        disabled={busyMatchId === match.id}
                        onClick={() => void handleConfirmRecovered(lost.id, match.id)}
                        className="px-3.5 py-2.5 text-xs font-medium bg-[#181B24] hover:bg-[#222633] disabled:opacity-50 text-emerald-300 border border-emerald-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Mark as Recovered
                      </button>
                    )}
                  </div>
                </div>

                {/* 4-Step Recovery Progress */}
                <div className="px-6 py-3 bg-[#0D0F14] border-b border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {[
                    { num: 1, label: '1. Match Found' },
                    { num: 2, label: '2. Private Verification' },
                    { num: 3, label: '3. Desk Authorization' },
                    { num: 4, label: '4. Recovered' },
                  ].map((step) => {
                    const done = stepStage >= step.num;
                    return (
                      <div
                        key={step.num}
                        className={`flex items-center gap-2 font-medium ${
                          done ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            done ? 'bg-emerald-400' : 'bg-slate-700'
                          }`}
                        />
                        <span>{step.label}</span>
                      </div>
                    );
                  })}
                </div>

                {(match.status === 'recovered' || session?.status === 'approved') && (
                  <div className="mx-6 mt-5 p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Recovery Confirmed. Handover location:{' '}
                      <strong className="text-white">
                        {found?.storage_location || 'Campus Lost & Found Desk'}
                      </strong>
                    </span>
                    {session?.reviewer_notes && (
                      <span className="text-emerald-300/90">{session.reviewer_notes}</span>
                    )}
                  </div>
                )}

                {/* Body: Side-by-Side Images + Breakdown */}
                <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <div className="text-xs text-amber-300 font-medium">Lost Report</div>
                      <ItemImage
                        src={lost?.image_url}
                        alt={lost?.item_name || 'Lost item'}
                        className="w-full h-36 rounded-lg"
                      />
                      <div className="text-xs text-slate-400">
                        {lost?.location} · {lost?.primary_color}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs text-emerald-300 font-medium">Found Report</div>
                      <ItemImage
                        src={found?.image_url}
                        alt={found?.item_name || 'Found item'}
                        className="w-full h-36 rounded-lg"
                      />
                      <div className="text-xs text-slate-400">
                        {found?.location} · {found?.storage_location}
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 space-y-4">
                    <div>
                      <div className="text-xs font-medium text-slate-400 mb-1">AI Explanation</div>
                      <p className="text-sm text-slate-200 leading-relaxed">{match.explanation}</p>
                    </div>

                    {/* Weighted Breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-white/[0.06] text-xs">
                      <div>
                        <div className="text-slate-500">Image (35%)</div>
                        <div className="font-mono text-white tabular-nums mt-0.5">
                          {Math.round(match.image_score * 100)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Text (25%)</div>
                        <div className="font-mono text-white tabular-nums mt-0.5">
                          {Math.round(match.description_score * 100)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Features (20%)</div>
                        <div className="font-mono text-white tabular-nums mt-0.5">
                          {Math.round(match.category_features_score * 100)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Location (10%)</div>
                        <div className="font-mono text-white tabular-nums mt-0.5">
                          {Math.round(match.location_score * 100)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Time (10%)</div>
                        <div className="font-mono text-white tabular-nums mt-0.5">
                          {Math.round(match.time_score * 100)}%
                        </div>
                      </div>
                    </div>

                    {/* Matching & Conflicting Attributes */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06] text-xs">
                      <div>
                        <div className="text-emerald-400 font-medium mb-1">
                          Matching Characteristics
                        </div>
                        <ul className="space-y-1 text-slate-300">
                          {match.matching_attributes.map((attr) => (
                            <li key={attr}>· {attr}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="text-amber-300 font-medium mb-1">Differences Noted</div>
                        {match.conflicting_attributes.length === 0 ? (
                          <p className="text-slate-500">No conflicting attributes detected</p>
                        ) : (
                          <ul className="space-y-1 text-slate-300">
                            {match.conflicting_attributes.map((diff) => (
                              <li key={diff}>· {diff}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Ownership Verification Session Section */}
                {session && (
                  <div className="px-6 py-5 bg-[#0D0F14] border-t border-white/[0.08] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        {session.status === 'approved' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : session.status === 'flagged_dispute' ? (
                          <ShieldAlert className="w-4 h-4 text-amber-400" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-indigo-400" />
                        )}
                        <span>Ownership Verification · {session.status.replace('_', ' ')}</span>
                      </div>
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        Verdict: {session.ai_evaluation_verdict.replace('_', ' ')}
                        {session.ai_confidence > 0
                          ? ` (${Math.round(session.ai_confidence * 100)}%)`
                          : ''}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400">{session.ai_summary}</p>

                    {session.status === 'awaiting_answers' ? (
                      user ? (
                        <form
                          onSubmit={(e) =>
                            void handleSubmitAnswers(
                              e,
                              session.id,
                              session.questions.map((q) => q.id),
                              match.id
                            )
                          }
                          className="space-y-4"
                        >
                          {session.questions.map((q) => (
                            <div key={q.id} className="space-y-1.5">
                              <label
                                htmlFor={`vq-${q.id}`}
                                className="block text-xs font-medium text-slate-200"
                              >
                                Q{q.question_order}. {q.question_text}
                              </label>
                              <input
                                id={`vq-${q.id}`}
                                type="text"
                                required
                                value={answerMap[q.id] || ''}
                                onChange={(e) =>
                                  setAnswerMap((prev) => ({ ...prev, [q.id]: e.target.value }))
                                }
                                placeholder="Enter specific identifying answer..."
                                className="w-full px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                              />
                            </div>
                          ))}
                          <button
                            type="submit"
                            disabled={busyMatchId === match.id}
                            className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
                          >
                            {busyMatchId === match.id
                              ? 'Evaluating Answers...'
                              : 'Submit Verification Answers'}
                          </button>
                        </form>
                      ) : (
                        <div className="text-xs text-slate-400">
                          <Link to="/auth" className="text-indigo-400 hover:underline">
                            Sign in
                          </Link>{' '}
                          to submit ownership verification answers.
                        </div>
                      )
                    ) : (
                      <div className="space-y-2">
                        {session.questions.map((q) => {
                          const ans = session.answers.find((a) => a.question_id === q.id);
                          return (
                            <div
                              key={q.id}
                              className="p-3 bg-[#111319] border border-white/[0.06] rounded-lg text-xs space-y-1"
                            >
                              <div className="text-slate-300 font-medium">
                                Q{q.question_order}. {q.question_text}
                              </div>
                              {ans && (
                                <div className="text-slate-400">
                                  Submitted: <span className="text-white">{ans.answer_text}</span>
                                  <span aria-hidden="true" className="mx-2">
                                    ·
                                  </span>
                                  <span className="font-mono text-indigo-300">
                                    {Math.round(ans.confidence * 100)}% alignment
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
