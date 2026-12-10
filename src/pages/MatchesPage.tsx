import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { StatusBanner } from '../components/StatusBanner';
import { MatchCard } from '../components/MatchCard';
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

      <StatusBanner variant="error" message={error} />
      <StatusBanner variant="info" message={statusMessage} />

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
          {matches.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              user={user}
              busy={busyMatchId === match.id}
              answerMap={answerMap}
              onAnswerChange={(qid, value) =>
                setAnswerMap((prev) => ({ ...prev, [qid]: value }))
              }
              onStartVerification={(matchId) => void handleStartVerification(matchId)}
              onSubmitAnswers={(e, sessionId, qids, matchId) =>
                void handleSubmitAnswers(e, sessionId, qids, matchId)
              }
              onStaffApproveRecovery={(sessionId, matchId, loc) =>
                void handleStaffApproveRecovery(sessionId, matchId, loc)
              }
              onConfirmRecovered={(lostId, matchId) =>
                void handleConfirmRecovered(lostId, matchId)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
