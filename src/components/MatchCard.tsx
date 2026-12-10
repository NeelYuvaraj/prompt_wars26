import React from 'react';
import type { PotentialMatch, UserProfile } from '../shared/types';
import { ItemImage } from './ItemImage';
import { VerificationPanel } from './VerificationPanel';

interface MatchCardProps {
  match: PotentialMatch;
  user: UserProfile | null;
  busy: boolean;
  answerMap: Record<string, string>;
  onAnswerChange: (questionId: string, value: string) => void;
  onStartVerification: (matchId: string) => void;
  onSubmitAnswers: (
    e: React.FormEvent,
    sessionId: string,
    questionIds: string[],
    matchId: string
  ) => void;
  onStaffApproveRecovery: (sessionId: string, matchId: string, storageLoc: string) => void;
  onConfirmRecovered: (lostId: string, matchId: string) => void;
}

export function MatchCard({
  match,
  user,
  busy,
  answerMap,
  onAnswerChange,
  onStartVerification,
  onSubmitAnswers,
  onStaffApproveRecovery,
  onConfirmRecovered,
}: MatchCardProps) {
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
      aria-label={`Potential match: ${lost?.item_name || 'Lost item'} and ${found?.item_name || 'Found item'}`}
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
                <span className="text-slate-400">Demo record</span>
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

          {!session && match.status !== 'recovered' && canOwnerRecover && (
            <button
              type="button"
              disabled={!user || busy}
              onClick={() => onStartVerification(match.id)}
              className="px-4 py-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {busy ? 'Generating...' : 'Start Verification'}
            </button>
          )}

          {isStaffOrAdmin &&
            session &&
            session.status !== 'approved' &&
            session.status !== 'rejected' &&
            match.status !== 'recovered' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onStaffApproveRecovery(
                    session.id,
                    match.id,
                    found?.storage_location || 'Campus Security Desk'
                  )
                }
                className="px-4 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {busy ? 'Authorizing...' : 'Approve & Complete Recovery'}
              </button>
            )}

          {canOwnerRecover && lost && match.status !== 'recovered' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onConfirmRecovered(lost.id, match.id)}
              className="px-3.5 py-2.5 text-xs font-medium bg-[#181B24] hover:bg-[#222633] disabled:opacity-50 text-emerald-300 border border-emerald-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Mark as Recovered
            </button>
          )}
        </div>
      </div>

      {/* 4-Step Recovery Progress */}
      <ol
        aria-label="Recovery progress"
        className="px-6 py-3 bg-[#0D0F14] border-b border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
      >
        {[
          { num: 1, label: '1. Match Found' },
          { num: 2, label: '2. Private Verification' },
          { num: 3, label: '3. Desk Authorization' },
          { num: 4, label: '4. Recovered' },
        ].map((step) => {
          const done = stepStage >= step.num;
          return (
            <li
              key={step.num}
              className={`flex items-center gap-2 font-medium ${
                done ? 'text-emerald-300' : 'text-slate-400'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  done ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
              />
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>

      {(match.status === 'recovered' || session?.status === 'approved') && (
        <div
          role="status"
          className="mx-6 mt-5 p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2"
        >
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
              alt={`Lost item photo: ${lost?.item_name || 'Lost item'}`}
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
              alt={`Found item photo: ${found?.item_name || 'Found item'}`}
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
          <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-white/[0.06] text-xs">
            <div>
              <dt className="text-slate-400">Image (35%)</dt>
              <dd className="font-mono text-white tabular-nums mt-0.5">
                {Math.round(match.image_score * 100)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Text (25%)</dt>
              <dd className="font-mono text-white tabular-nums mt-0.5">
                {Math.round(match.description_score * 100)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Features (20%)</dt>
              <dd className="font-mono text-white tabular-nums mt-0.5">
                {Math.round(match.category_features_score * 100)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Location (10%)</dt>
              <dd className="font-mono text-white tabular-nums mt-0.5">
                {Math.round(match.location_score * 100)}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Time (10%)</dt>
              <dd className="font-mono text-white tabular-nums mt-0.5">
                {Math.round(match.time_score * 100)}%
              </dd>
            </div>
          </dl>

          {/* Matching & Conflicting Attributes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06] text-xs">
            <div>
              <div className="text-emerald-400 font-medium mb-1">Matching Characteristics</div>
              <ul className="space-y-1 text-slate-300">
                {match.matching_attributes.map((attr) => (
                  <li key={attr}>· {attr}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-amber-300 font-medium mb-1">Differences Noted</div>
              {match.conflicting_attributes.length === 0 ? (
                <p className="text-slate-400">No conflicting attributes detected</p>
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

      {session && (
        <VerificationPanel
          matchId={match.id}
          session={session}
          user={user}
          busy={busy}
          answerMap={answerMap}
          onAnswerChange={onAnswerChange}
          onSubmitAnswers={onSubmitAnswers}
        />
      )}
    </article>
  );
}
