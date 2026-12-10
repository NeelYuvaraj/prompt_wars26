import type { VerificationSessionPublic } from '../shared/types';

export type AdminSessionItem = VerificationSessionPublic & {
  item_name: string;
  storage_location: string;
  owner_private_details: string;
};

interface AdminVerificationCardProps {
  session: AdminSessionItem;
  notes: string;
  onNotesChange: (value: string) => void;
  onDecision: (
    sessionId: string,
    decision: 'approve_recovery' | 'flag_dispute' | 'reject'
  ) => void;
}

export function AdminVerificationCard({
  session,
  notes,
  onNotesChange,
  onDecision,
}: AdminVerificationCardProps) {
  return (
    <div className="bg-[#111319] border border-white/[0.08] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
            <span>Status: {session.status.replace('_', ' ')}</span>
            <span aria-hidden="true">·</span>
            <span>Claimant: {session.claimant_name}</span>
            <span aria-hidden="true">·</span>
            <span>Desk: {session.storage_location}</span>
          </div>
          <h2 className="text-base font-semibold text-white mt-0.5">{session.item_name}</h2>
        </div>
        <div className="text-xs font-mono text-indigo-300 tabular-nums">
          AI Verdict: {session.ai_evaluation_verdict} ({Math.round(session.ai_confidence * 100)}%)
        </div>
      </div>

      <div className="p-3.5 bg-[#090A0D] border border-indigo-500/25 rounded-lg text-xs space-y-1">
        <div className="text-indigo-300 font-semibold">
          Confidential Owner Reference (Staff/Admin Only)
        </div>
        <p className="text-slate-200">{session.owner_private_details || 'Not provided'}</p>
      </div>

      <div className="space-y-2">
        {session.questions.map((q) => {
          const ans = session.answers.find((a) => a.question_id === q.id);
          return (
            <div
              key={q.id}
              className="p-3 bg-[#0D0F14] border border-white/[0.06] rounded-lg text-xs space-y-1"
            >
              <div className="text-slate-300 font-medium">
                Q{q.question_order}. {q.question_text}
              </div>
              <div className="text-slate-400">
                Claimant Answer:{' '}
                <span className="text-white">
                  {ans ? ans.answer_text : 'Awaiting claimant response'}
                </span>
              </div>
              {ans && (
                <div className="text-slate-400">
                  Evaluation: {ans.evaluation_note} ({Math.round(ans.confidence * 100)}%)
                </div>
              )}
            </div>
          );
        })}
      </div>

      {session.status !== 'approved' && session.status !== 'rejected' && (
        <div className="pt-2 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center gap-3">
          <label htmlFor={`admin-note-${session.id}`} className="sr-only">
            Reviewer notes for {session.item_name}
          </label>
          <input
            id={`admin-note-${session.id}`}
            type="text"
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Add handover or dispute notes..."
            className="flex-1 px-3 py-2 text-xs bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
          />
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDecision(session.id, 'approve_recovery')}
              className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg whitespace-nowrap"
            >
              Approve &amp; Complete Recovery
            </button>
            <button
              type="button"
              onClick={() => onDecision(session.id, 'flag_dispute')}
              className="px-3.5 py-2 text-xs font-medium bg-amber-600/20 hover:bg-amber-600/30 text-amber-200 border border-amber-500/30 rounded-lg whitespace-nowrap"
            >
              Flag Dispute
            </button>
            <button
              type="button"
              onClick={() => onDecision(session.id, 'reject')}
              className="px-3.5 py-2 text-xs font-medium bg-rose-600/20 hover:bg-rose-600/30 text-rose-200 border border-rose-500/30 rounded-lg whitespace-nowrap"
            >
              Reject
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
