import { db } from '../db.ts';
import type {
  FoundReport,
  LostReport,
  PotentialMatch,
  UserProfile,
  VerificationSessionPublic,
} from '../../src/shared/types.ts';
import { computeImageHash, runImageIntelligenceAgent } from './imageAgent.ts';
import {
  createManualClaimMatch,
  runMatchingAgentForFoundReport,
  runMatchingAgentForLostReport,
} from './matchingAgent.ts';
import { runNotificationAgent } from './notificationAgent.ts';
import {
  evaluateVerificationSubmission,
  generatePrivateVerificationQuestions,
} from './verificationAgent.ts';

export async function orchestrateNewLostReport(input: {
  user: UserProfile;
  item_name: string;
  category: string;
  description: string;
  lost_at: string;
  location: string;
  primary_color: string;
  brand: string;
  distinctive_features: string;
  private_verification_details: string;
  file?: { buffer: Buffer; originalname: string; mimetype: string };
}): Promise<{ report: LostReport; matches: PotentialMatch[] }> {
  const pipelineStart = Date.now();

  let imageUrl: string | null = null;
  let imageHash: string | null = null;

  if (input.file) {
    imageHash = computeImageHash(input.file.buffer);
    imageUrl = await db.uploadImage(input.file.buffer, input.file.originalname, input.file.mimetype);
  }

  // Step 1: Image Intelligence Agent
  const { analysis, reusedCache, durationMs: imgMs } = await runImageIntelligenceAgent({
    buffer: input.file?.buffer,
    mimeType: input.file?.mimetype,
    imageUrl,
    existingHash: imageHash,
    fallbackContext: {
      itemName: input.item_name,
      category: input.category,
      primaryColor: input.primary_color,
      brand: input.brand,
      description: input.description,
    },
  });

  const savedReport = await db.createLostReport({
    reporter_id: input.user.id,
    reporter_name: input.user.full_name,
    item_name: input.item_name,
    category: input.category,
    description: input.description,
    image_url: imageUrl,
    image_hash: analysis?.image_hash || imageHash,
    lost_at: input.lost_at,
    location: input.location,
    primary_color: input.primary_color,
    brand: input.brand,
    distinctive_features: input.distinctive_features,
    private_verification_details: input.private_verification_details,
    status: 'open',
    is_demo: false,
  });
  savedReport.image_analysis = analysis;

  if (analysis) {
    await db.logAgentExecution({
      agent_name: 'Image Agent',
      task_name: `Analyse Lost Item: ${savedReport.item_name}`,
      status: 'completed',
      result_summary: reusedCache
        ? `Reused cached image analysis (${analysis.object_type}, ${analysis.primary_color}).`
        : `Extracted ${analysis.visible_features.length} visual features (${analysis.object_type}, ${analysis.primary_color}).`,
      duration_ms: imgMs,
      related_report_id: savedReport.id,
      related_match_id: null,
      ai_mode: analysis.ai_mode,
    });
  } else {
    await db.logAgentExecution({
      agent_name: 'Image Agent',
      task_name: `Check Photo: ${savedReport.item_name}`,
      status: 'skipped',
      result_summary: 'No image attached; matching will rely on text, category, and metadata.',
      duration_ms: imgMs,
      related_report_id: savedReport.id,
      related_match_id: null,
      ai_mode: 'deterministic',
    });
  }

  // Step 2: Matching Agent
  const { matches, durationMs: matchMs } = await runMatchingAgentForLostReport(savedReport);
  if (matches.length > 0) {
    await db.updateLostReportStatus(savedReport.id, 'matched');
    savedReport.status = 'matched';
  }

  await db.logAgentExecution({
    agent_name: 'Matching Agent',
    task_name: `Cross-Match Lost Report: ${savedReport.item_name}`,
    status: 'completed',
    result_summary: `${matches.length} potential match(es) identified above threshold.`,
    duration_ms: matchMs,
    related_report_id: savedReport.id,
    related_match_id: matches[0]?.id || null,
    ai_mode: matches[0]?.ai_mode || 'deterministic',
  });

  // Step 3: Notification Agent
  if (matches.length > 0) {
    const notifEntries = matches.map((m) => ({
      user_id: savedReport.reporter_id,
      type: 'potential_match' as const,
      title: `${Math.round(m.match_score * 100)}% Potential Match Found`,
      message: `A found item matches your lost "${savedReport.item_name}". Review the match and start private verification.`,
      related_match_id: m.id,
      is_demo: false,
    }));
    const { sentCount, durationMs: notifMs } = await runNotificationAgent(notifEntries);
    await db.logAgentExecution({
      agent_name: 'Notification Agent',
      task_name: 'Notify Lost Item Owner',
      status: 'completed',
      result_summary: `Sent ${sentCount} potential match notification(s) to ${input.user.full_name}.`,
      duration_ms: notifMs,
      related_report_id: savedReport.id,
      related_match_id: matches[0]?.id || null,
      ai_mode: 'deterministic',
    });
  }

  // Step 4: Orchestrator Log
  await db.logAgentExecution({
    agent_name: 'Orchestrator',
    task_name: `Lost Report Workflow: ${savedReport.item_name}`,
    status: 'completed',
    result_summary: `Workflow completed with ${matches.length} match(es) recorded.`,
    duration_ms: Date.now() - pipelineStart,
    related_report_id: savedReport.id,
    related_match_id: matches[0]?.id || null,
    ai_mode: 'deterministic',
  });

  return { report: savedReport, matches };
}

export async function orchestrateNewFoundReport(input: {
  user: UserProfile;
  item_name: string;
  category: string;
  description: string;
  found_at: string;
  location: string;
  primary_color: string;
  brand: string;
  visible_characteristics: string;
  storage_location: string;
  file?: { buffer: Buffer; originalname: string; mimetype: string };
}): Promise<{ report: FoundReport; matches: PotentialMatch[] }> {
  const pipelineStart = Date.now();

  let imageUrl: string | null = null;
  let imageHash: string | null = null;

  if (input.file) {
    imageHash = computeImageHash(input.file.buffer);
    imageUrl = await db.uploadImage(input.file.buffer, input.file.originalname, input.file.mimetype);
  }

  const { analysis, reusedCache, durationMs: imgMs } = await runImageIntelligenceAgent({
    buffer: input.file?.buffer,
    mimeType: input.file?.mimetype,
    imageUrl,
    existingHash: imageHash,
    fallbackContext: {
      itemName: input.item_name,
      category: input.category,
      primaryColor: input.primary_color,
      brand: input.brand,
      description: input.description,
    },
  });

  const savedReport = await db.createFoundReport({
    reporter_id: input.user.id,
    reporter_name: input.user.full_name,
    item_name: input.item_name,
    category: input.category,
    description: input.description,
    image_url: imageUrl,
    image_hash: analysis?.image_hash || imageHash,
    found_at: input.found_at,
    location: input.location,
    primary_color: input.primary_color,
    brand: input.brand,
    visible_characteristics: input.visible_characteristics,
    storage_location: input.storage_location,
    status: 'open',
    is_demo: false,
  });
  savedReport.image_analysis = analysis;

  await db.logAgentExecution({
    agent_name: 'Image Agent',
    task_name: `Analyse Found Item: ${savedReport.item_name}`,
    status: analysis ? 'completed' : 'skipped',
    result_summary: analysis
      ? reusedCache
        ? `Reused cached image analysis (${analysis.object_type}, ${analysis.primary_color}).`
        : `Extracted ${analysis.visible_features.length} visual features (${analysis.object_type}, ${analysis.primary_color}).`
      : 'No image attached; matching will rely on text and metadata.',
    duration_ms: imgMs,
    related_report_id: savedReport.id,
    related_match_id: null,
    ai_mode: analysis?.ai_mode || 'deterministic',
  });

  const { matches, durationMs: matchMs } = await runMatchingAgentForFoundReport(savedReport);
  if (matches.length > 0) {
    await db.updateFoundReportStatus(savedReport.id, 'matched');
    savedReport.status = 'matched';
  }

  await db.logAgentExecution({
    agent_name: 'Matching Agent',
    task_name: `Cross-Match Found Report: ${savedReport.item_name}`,
    status: 'completed',
    result_summary: `${matches.length} potential match(es) identified above threshold.`,
    duration_ms: matchMs,
    related_report_id: savedReport.id,
    related_match_id: matches[0]?.id || null,
    ai_mode: matches[0]?.ai_mode || 'deterministic',
  });

  if (matches.length > 0) {
    const notifs = [];
    for (const m of matches) {
      const lost = await db.getLostReportById(m.lost_report_id);
      if (lost) {
        await db.updateLostReportStatus(lost.id, 'matched');
        notifs.push({
          user_id: lost.reporter_id,
          type: 'potential_match' as const,
          title: `${Math.round(m.match_score * 100)}% Match Found: ${savedReport.item_name}`,
          message: `Someone turned in a "${savedReport.item_name}" at ${savedReport.location}. Verify ownership to claim it.`,
          related_match_id: m.id,
          is_demo: false,
        });
      }
    }
    const { sentCount, durationMs: notifMs } = await runNotificationAgent(notifs);
    await db.logAgentExecution({
      agent_name: 'Notification Agent',
      task_name: 'Notify Matched Owners',
      status: 'completed',
      result_summary: `Notified ${sentCount} potential owner(s) about new found report.`,
      duration_ms: notifMs,
      related_report_id: savedReport.id,
      related_match_id: matches[0]?.id || null,
      ai_mode: 'deterministic',
    });
  }

  await db.logAgentExecution({
    agent_name: 'Orchestrator',
    task_name: `Found Report Workflow: ${savedReport.item_name}`,
    status: 'completed',
    result_summary: `Workflow completed; stored ${matches.length} potential match(es).`,
    duration_ms: Date.now() - pipelineStart,
    related_report_id: savedReport.id,
    related_match_id: matches[0]?.id || null,
    ai_mode: 'deterministic',
  });

  return { report: savedReport, matches };
}

export async function orchestrateInitiateVerification(
  matchId: string,
  actor: UserProfile
): Promise<VerificationSessionPublic> {
  const existing = await db.getVerificationSessionByMatchId(matchId);
  if (existing) {
    return existing;
  }

  const match = await db.getMatchById(matchId);
  if (!match) {
    throw new Error('Match not found.');
  }

  const lostReport = await db.getLostReportById(match.lost_report_id);
  if (!lostReport) {
    throw new Error('Linked lost report not found.');
  }

  const { session, aiMode, durationMs } = await generatePrivateVerificationQuestions(
    lostReport,
    match,
    actor.id
  );

  await db.updateMatchStatus(match.id, 'verifying');
  await db.updateLostReportStatus(match.lost_report_id, 'verifying');
  await db.updateFoundReportStatus(match.found_report_id, 'verifying');

  await db.logAgentExecution({
    agent_name: 'Verification Agent',
    task_name: `Generate Questions: ${lostReport.item_name}`,
    status: 'completed',
    result_summary: `Generated ${session.questions.length} confidential verification question(s).`,
    duration_ms: durationMs,
    related_report_id: lostReport.id,
    related_match_id: match.id,
    ai_mode: aiMode,
  });

  await runNotificationAgent([
    {
      user_id: actor.id,
      type: 'verification_request',
      title: 'Ownership Verification Ready',
      message: `Answer ${session.questions.length} private question(s) to verify ownership of "${lostReport.item_name}".`,
      related_match_id: match.id,
      is_demo: match.is_demo,
    },
  ]);

  await db.logAgentExecution({
    agent_name: 'Orchestrator',
    task_name: 'Verification Session Initiated',
    status: 'completed',
    result_summary: `Session ${session.id.slice(0, 8)} active and awaiting claimant answers.`,
    duration_ms: durationMs,
    related_report_id: lostReport.id,
    related_match_id: match.id,
    ai_mode: 'deterministic',
  });

  return session;
}

export async function orchestrateSubmitVerificationAnswers(
  sessionId: string,
  answers: Array<{ question_id: string; answer_text: string }>,
  claimant: UserProfile
): Promise<VerificationSessionPublic> {
  const session = await db.getVerificationSessionById(sessionId);
  if (!session) throw new Error('Verification session not found.');
  if (session.claimant_id !== claimant.id && claimant.role !== 'admin' && claimant.role !== 'staff') {
    throw new Error('Unauthorized to submit answers for this session.');
  }

  const match = await db.getMatchById(session.match_id);
  if (!match) throw new Error('Match not found.');
  const lostReport = await db.getLostReportById(match.lost_report_id);
  if (!lostReport) throw new Error('Lost report not found.');

  const questionsInternal = await db.getVerificationQuestionsInternal(sessionId);
  const evaluation = await evaluateVerificationSubmission(
    session,
    questionsInternal,
    answers,
    lostReport
  );

  await db.saveVerificationAnswersAndEvaluation({
    session_id: sessionId,
    answers: evaluation.evaluatedAnswers,
    status: evaluation.nextStatus,
    ai_evaluation_verdict: evaluation.verdict,
    ai_confidence: evaluation.confidence,
    ai_summary: evaluation.summary,
  });

  if (evaluation.nextStatus === 'flagged_dispute') {
    await db.updateMatchStatus(match.id, 'disputed');
  }

  await db.logAgentExecution({
    agent_name: 'Verification Agent',
    task_name: `Evaluate Claimant Answers (${lostReport.item_name})`,
    status: 'completed',
    result_summary: `Verdict: ${evaluation.verdict} (${Math.round(evaluation.confidence * 100)}% confidence). Queued for staff review.`,
    duration_ms: evaluation.durationMs,
    related_report_id: lostReport.id,
    related_match_id: match.id,
    ai_mode: evaluation.aiMode,
  });

  const profiles = await db.listProfiles();
  const staffAndAdmins = profiles.filter((p) => p.role === 'admin' || p.role === 'staff');

  const notifs = [
    {
      user_id: claimant.id,
      type: 'verification_result' as const,
      title: 'Verification Answers Submitted',
      message: `Evaluation status: ${evaluation.verdict.replace('_', ' ')}. A campus staff member will confirm final desk release.`,
      related_match_id: match.id,
      is_demo: match.is_demo,
    },
    ...staffAndAdmins.map((admin) => ({
      user_id: admin.id,
      type: 'verification_result' as const,
      title:
        evaluation.nextStatus === 'flagged_dispute'
          ? `Dispute Flagged: ${lostReport.item_name}`
          : `Verification Ready for Review: ${lostReport.item_name}`,
      message: `${claimant.full_name} submitted verification answers (${Math.round(evaluation.confidence * 100)}% alignment).`,
      related_match_id: match.id,
      is_demo: match.is_demo,
    })),
  ];

  const { sentCount, durationMs: notifMs } = await runNotificationAgent(notifs);
  await db.logAgentExecution({
    agent_name: 'Notification Agent',
    task_name: 'Dispatch Verification Evaluation Alerts',
    status: 'completed',
    result_summary: `Notified claimant and ${sentCount - 1} staff/admin reviewer(s).`,
    duration_ms: notifMs,
    related_report_id: lostReport.id,
    related_match_id: match.id,
    ai_mode: 'deterministic',
  });

  const updated = await db.getVerificationSessionById(sessionId);
  if (!updated) throw new Error('Failed to reload session');
  return updated;
}

export async function orchestrateAdminDecision(input: {
  sessionId: string;
  decision: 'approve_recovery' | 'flag_dispute' | 'reject';
  reviewer: UserProfile;
  notes: string;
}): Promise<{ status: string }> {
  const start = Date.now();
  const session = await db.getVerificationSessionById(input.sessionId);
  if (!session) throw new Error('Verification session not found.');

  const match = await db.getMatchById(session.match_id);
  if (!match) throw new Error('Match not found.');

  const [lostReport, foundReport] = await Promise.all([
    db.getLostReportById(match.lost_report_id),
    db.getFoundReportById(match.found_report_id),
  ]);
  if (!lostReport || !foundReport) throw new Error('Linked reports not found.');

  if (input.decision === 'approve_recovery') {
    await db.reviewVerificationSession({
      session_id: session.id,
      status: 'approved',
      reviewed_by: input.reviewer.id,
      reviewer_notes: input.notes || 'Ownership confirmed by authorized personnel.',
    });

    await db.updateMatchStatus(match.id, 'recovered');
    await db.updateLostReportStatus(lostReport.id, 'recovered');
    await db.updateFoundReportStatus(foundReport.id, 'recovered');

    await db.createRecoveryRecord({
      match_id: match.id,
      lost_report_id: lostReport.id,
      found_report_id: foundReport.id,
      owner_id: lostReport.reporter_id,
      finder_id: foundReport.reporter_id,
      authorized_by: input.reviewer.id,
      handover_notes: input.notes || `Authorized desk release at ${foundReport.storage_location}.`,
      is_demo: match.is_demo,
    });

    await runNotificationAgent([
      {
        user_id: lostReport.reporter_id,
        type: 'recovery_confirmed',
        title: `Recovery Confirmed: ${lostReport.item_name}`,
        message: `${input.reviewer.full_name} approved your ownership claim. Ready for pickup at ${foundReport.storage_location}.`,
        related_match_id: match.id,
        is_demo: match.is_demo,
      },
      {
        user_id: foundReport.reporter_id,
        type: 'status_changed',
        title: `Item Returned to Owner: ${foundReport.item_name}`,
        message: `Thank you! The item you found at ${foundReport.location} has been verified and recovered.`,
        related_match_id: match.id,
        is_demo: match.is_demo,
      },
    ]);

    await db.logAgentExecution({
      agent_name: 'Orchestrator',
      task_name: `Recovery Authorized: ${lostReport.item_name}`,
      status: 'completed',
      result_summary: `${input.reviewer.full_name} authorized recovery. Lost, Found, and Match records marked recovered.`,
      duration_ms: Date.now() - start,
      related_report_id: lostReport.id,
      related_match_id: match.id,
      ai_mode: 'deterministic',
    });

    return { status: 'recovered' };
  }

  const nextSessionStatus = input.decision === 'flag_dispute' ? 'flagged_dispute' : 'rejected';
  const nextMatchStatus = input.decision === 'flag_dispute' ? 'disputed' : 'rejected';

  await db.reviewVerificationSession({
    session_id: session.id,
    status: nextSessionStatus,
    reviewed_by: input.reviewer.id,
    reviewer_notes: input.notes,
  });
  await db.updateMatchStatus(match.id, nextMatchStatus);

  await runNotificationAgent([
    {
      user_id: session.claimant_id,
      type: 'status_changed',
      title:
        input.decision === 'flag_dispute'
          ? 'Verification Placed in Dispute Review'
          : 'Verification Claim Declined',
      message: input.notes || 'Please contact Campus Lost & Found Desk with physical ID.',
      related_match_id: match.id,
      is_demo: match.is_demo,
    },
  ]);

  await db.logAgentExecution({
    agent_name: 'Orchestrator',
    task_name: `Admin Decision (${nextSessionStatus})`,
    status: 'completed',
    result_summary: `${input.reviewer.full_name} set verification session to ${nextSessionStatus}.`,
    duration_ms: Date.now() - start,
    related_report_id: lostReport.id,
    related_match_id: match.id,
    ai_mode: 'deterministic',
  });

  return { status: nextSessionStatus };
}

export async function orchestrateClaimFoundItem(input: {
  lostReportId: string;
  foundReportId: string;
  actor: UserProfile;
}): Promise<{ match: PotentialMatch; session: VerificationSessionPublic }> {
  const [lostReport, foundReport, matches] = await Promise.all([
    db.getLostReportById(input.lostReportId),
    db.getFoundReportById(input.foundReportId),
    db.listMatches(),
  ]);

  if (!lostReport) throw new Error('Lost report not found.');
  if (!foundReport) throw new Error('Found report not found.');

  if (
    lostReport.reporter_id !== input.actor.id &&
    input.actor.role !== 'admin' &&
    input.actor.role !== 'staff'
  ) {
    throw new Error('You can only link found items to your own lost reports.');
  }

  if (lostReport.status === 'recovered' || lostReport.status === 'closed') {
    throw new Error('This lost report is already closed or recovered.');
  }
  if (foundReport.status === 'recovered' || foundReport.status === 'closed') {
    throw new Error('This found item has already been recovered.');
  }

  let match = matches.find(
    (m) => m.lost_report_id === lostReport.id && m.found_report_id === foundReport.id
  );

  if (!match) {
    match = await createManualClaimMatch(lostReport, foundReport);
    await db.logAgentExecution({
      agent_name: 'Matching Agent',
      task_name: `Owner Claim Match: ${lostReport.item_name}`,
      status: 'completed',
      result_summary: `Scored claimant link (${Math.round(match.match_score * 100)}%) and opened private verification.`,
      duration_ms: 45,
      related_report_id: lostReport.id,
      related_match_id: match.id,
      ai_mode: match.ai_mode,
    });
  }

  const session = await orchestrateInitiateVerification(match.id, input.actor);
  const refreshedMatch = (await db.getMatchById(match.id)) || match;
  return { match: refreshedMatch, session };
}

export async function orchestrateMarkLostRecovered(input: {
  lostReportId: string;
  actor: UserProfile;
  notes?: string;
}): Promise<{ status: string; report: LostReport }> {
  const start = Date.now();
  const lostReport = await db.getLostReportById(input.lostReportId);
  if (!lostReport) {
    throw new Error('Lost report not found.');
  }

  if (
    lostReport.reporter_id !== input.actor.id &&
    input.actor.role !== 'admin' &&
    input.actor.role !== 'staff'
  ) {
    throw new Error('Only the report owner or campus staff can mark this item recovered.');
  }

  if (lostReport.status === 'recovered') {
    return { status: 'recovered', report: lostReport };
  }

  await db.updateLostReportStatus(lostReport.id, 'recovered');

  const [matches, sessions] = await Promise.all([db.listMatches(), db.listVerificationSessions()]);
  const activeMatch = matches.find(
    (m) => m.lost_report_id === lostReport.id && m.status !== 'rejected' && m.status !== 'recovered'
  );

  if (activeMatch) {
    await db.updateMatchStatus(activeMatch.id, 'recovered');
    await db.updateFoundReportStatus(activeMatch.found_report_id, 'recovered');

    const session = sessions.find((s) => s.match_id === activeMatch.id);
    if (session && session.status !== 'approved') {
      await db.reviewVerificationSession({
        session_id: session.id,
        status: 'approved',
        reviewed_by: input.actor.id,
        reviewer_notes: input.notes || 'Confirmed recovered by owner.',
      });
    }

    const foundReport = await db.getFoundReportById(activeMatch.found_report_id);
    if (foundReport) {
      await db.createRecoveryRecord({
        match_id: activeMatch.id,
        lost_report_id: lostReport.id,
        found_report_id: foundReport.id,
        owner_id: lostReport.reporter_id,
        finder_id: foundReport.reporter_id,
        authorized_by: input.actor.id,
        handover_notes: input.notes || `Recovery confirmed for ${lostReport.item_name}.`,
        is_demo: activeMatch.is_demo,
      });
    }
  }

  await runNotificationAgent([
    {
      user_id: lostReport.reporter_id,
      type: 'recovery_confirmed',
      title: `Item Marked Recovered: ${lostReport.item_name}`,
      message: input.notes?.trim()
        ? `Recovery logged: ${input.notes.trim()}`
        : `Your lost item "${lostReport.item_name}" has been marked as recovered.`,
      related_match_id: activeMatch?.id || null,
      is_demo: lostReport.is_demo,
    },
  ]);

  await db.logAgentExecution({
    agent_name: 'Orchestrator',
    task_name: `Recovery Completed: ${lostReport.item_name}`,
    status: 'completed',
    result_summary: `${input.actor.full_name} marked "${lostReport.item_name}" as recovered.`,
    duration_ms: Date.now() - start,
    related_report_id: lostReport.id,
    related_match_id: activeMatch?.id || null,
    ai_mode: 'deterministic',
  });

  const updated = (await db.getLostReportById(lostReport.id)) || {
    ...lostReport,
    status: 'recovered' as const,
  };
  return { status: 'recovered', report: updated };
}
