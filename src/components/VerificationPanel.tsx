import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { UserProfile, VerificationSessionPublic } from '../shared/types';

interface VerificationPanelProps {
  matchId: string;
  session: VerificationSessionPublic;
  user: UserProfile | null;
  busy: boolean;
  answerMap: Record<string, string>;
  onAnswerChange: (questionId: string, value: string) => void;
  onSubmitAnswers: (
    e: React.FormEvent,
    sessionId: string,
    questionIds: string[],
    matchId: string
  ) => void;
}

export function VerificationPanel({
  matchId,
  session,
  user,
  busy,
  answerMap,
  onAnswerChange,
  onSubmitAnswers,
}: VerificationPanelProps) {
  return (
    <div className="px-6 py-5 bg-[#0D0F14] border-t border-white/[0.08] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          {session.status === 'approved' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          ) : session.status === 'flagged_dispute' ? (
            <ShieldAlert className="w-4 h-4 text-amber-400" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-indigo-400" aria-hidden="true" />
          )}
          <span>Ownership Verification · {session.status.replace('_', ' ')}</span>
        </div>
        <span className="text-xs font-mono text-slate-400 tabular-nums">
          Verdict: {session.ai_evaluation_verdict.replace('_', ' ')}
          {session.ai_confidence > 0 ? ` (${Math.round(session.ai_confidence * 100)}%)` : ''}
        </span>
      </div>

      <p className="text-xs text-slate-400">{session.ai_summary}</p>

      {session.status === 'awaiting_answers' ? (
        user ? (
          <form
            onSubmit={(e) =>
              onSubmitAnswers(
                e,
                session.id,
                session.questions.map((q) => q.id),
                matchId
              )
            }
            className="space-y-4"
          >
            {session.questions.map((q) => (
              <div key={q.id} className="space-y-1.5">
                <label htmlFor={`vq-${q.id}`} className="block text-xs font-medium text-slate-200">
                  Q{q.question_order}. {q.question_text}
                </label>
                <input
                  id={`vq-${q.id}`}
                  type="text"
                  required
                  value={answerMap[q.id] || ''}
                  onChange={(e) => onAnswerChange(q.id, e.target.value)}
                  placeholder="Enter specific identifying answer..."
                  className="w-full px-3.5 py-2 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
                />
              </div>
            ))}
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
            >
              {busy ? 'Evaluating Answers...' : 'Submit Verification Answers'}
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
  );
}
