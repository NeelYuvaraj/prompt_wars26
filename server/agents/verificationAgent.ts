import { ThinkingLevel, Type, type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { config } from '../config.ts';
import { db, type DatabaseStore } from '../db.ts';
import { getGeminiClient, withGeminiRetry } from '../geminiClient.ts';
import {
  evaluateAnswerDeterministic,
  generateDeterministicQuestionsFromDetails,
} from '../../src/shared/verificationMath.ts';
import type {
  LostReport,
  PotentialMatch,
  VerificationAnswerRecord,
  VerificationQuestionInternal,
  VerificationSessionPublic,
} from '../../src/shared/types.ts';

const generatedQuestionsSchema = z
  .array(
    z.object({
      question_order: z.number().optional(),
      question_text: z.string().trim().min(3),
      expected_answer_summary: z.string().trim().optional().default(''),
    })
  )
  .min(1);

const geminiEvalResponseSchema = z.object({
  overall_verdict: z.enum(['high_confidence', 'uncertain', 'mismatch', 'suspicious']),
  overall_confidence: z.number().min(0).max(1),
  summary: z.string().trim().optional().default(''),
  per_question: z
    .array(
      z.object({
        question_id: z.string(),
        is_match: z.boolean(),
        confidence: z.number().min(0).max(1),
        evaluation_note: z.string().trim().optional().default(''),
      })
    )
    .optional()
    .default([]),
});

export async function generatePrivateVerificationQuestions(
  lostReport: LostReport,
  match: PotentialMatch,
  claimantId: string,
  store: DatabaseStore = db,
  aiClient?: GoogleGenAI | null
): Promise<{ session: VerificationSessionPublic; aiMode: 'gemini' | 'demo-mock'; durationMs: number }> {
  const start = Date.now();
  const privateDetails = lostReport.private_verification_details || lostReport.distinctive_features;
  const ai = aiClient !== undefined ? aiClient : getGeminiClient();

  let generatedQuestions: Array<{
    question_order: number;
    question_text: string;
    expected_answer_summary: string;
  }> = [];
  let aiMode: 'gemini' | 'demo-mock' = 'demo-mock';

  if (ai) {
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: config.geminiModel,
          contents: `You are an Ownership Verification Agent for a campus Lost & Found platform.
Item: ${lostReport.item_name} (${lostReport.category})
Owner's confidential verification details: "${privateDetails}"

Generate 2 to 3 concise, specific ownership verification questions to test whether a claimant truly owns this item.
CRITICAL RULES:
- NEVER reveal or hint at the correct answer inside question_text.
- Ask about hidden contents, keychains, stickers, engravings, lock screens, or private marks mentioned in the confidential details.
- For each question, include expected_answer_summary for internal backend evaluation only.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question_order: { type: Type.INTEGER },
                  question_text: { type: Type.STRING },
                  expected_answer_summary: { type: Type.STRING },
                },
                required: ['question_order', 'question_text', 'expected_answer_summary'],
              },
            },
          },
        })
      );

      const rawJson = JSON.parse((response.text ?? '[]').trim());
      const parsed = generatedQuestionsSchema.parse(rawJson);
      generatedQuestions = parsed.slice(0, 3).map((q, idx) => ({
        question_order: idx + 1,
        question_text: q.question_text,
        expected_answer_summary: q.expected_answer_summary || privateDetails,
      }));
      aiMode = 'gemini';
    } catch {
      // Transient Gemini outage falls back to deterministic question generation below
    }
  }

  if (generatedQuestions.length === 0) {
    generatedQuestions = generateDeterministicQuestionsFromDetails(
      lostReport.item_name,
      privateDetails
    );
    aiMode = 'demo-mock';
  }

  const session = await store.createVerificationSession({
    match_id: match.id,
    claimant_id: claimantId,
    questions: generatedQuestions,
    is_demo: match.is_demo,
  });

  return { session, aiMode, durationMs: Date.now() - start };
}

export async function evaluateVerificationSubmission(
  session: VerificationSessionPublic,
  questionsInternal: VerificationQuestionInternal[],
  submittedAnswers: Array<{ question_id: string; answer_text: string }>,
  lostReport: LostReport,
  aiClient?: GoogleGenAI | null
): Promise<{
  verdict: VerificationSessionPublic['ai_evaluation_verdict'];
  confidence: number;
  summary: string;
  nextStatus: VerificationSessionPublic['status'];
  evaluatedAnswers: Array<Omit<VerificationAnswerRecord, 'id' | 'submitted_at'>>;
  aiMode: 'gemini' | 'demo-mock';
  durationMs: number;
}> {
  const start = Date.now();
  const ai = aiClient !== undefined ? aiClient : getGeminiClient();
  const privateDetails = lostReport.private_verification_details || '';

  if (ai) {
    try {
      const qaContext = questionsInternal.map((q) => {
        const sub = submittedAnswers.find((a) => a.question_id === q.id);
        return {
          question_id: q.id,
          question_text: q.question_text,
          expected_answer_summary: q.expected_answer_summary,
          claimant_answer: sub?.answer_text || '',
        };
      });

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: config.geminiModel,
          contents: `Evaluate a Lost & Found ownership verification submission.
Confidential owner details: "${privateDetails}"
Questions, expected answers, and claimant submissions:
${JSON.stringify(qaContext)}

Rules:
- Be rigorous. Never treat partial guessing as definitive proof.
- Flag contradictory, vague, or evasive responses as "uncertain", "mismatch", or "suspicious".
- Return per-question match assessment and an overall verdict.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overall_verdict: {
                  type: Type.STRING,
                  description: 'One of: high_confidence, uncertain, mismatch, suspicious',
                },
                overall_confidence: { type: Type.NUMBER },
                summary: { type: Type.STRING },
                per_question: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question_id: { type: Type.STRING },
                      is_match: { type: Type.BOOLEAN },
                      confidence: { type: Type.NUMBER },
                      evaluation_note: { type: Type.STRING },
                    },
                    required: ['question_id', 'is_match', 'confidence', 'evaluation_note'],
                  },
                },
              },
              required: ['overall_verdict', 'overall_confidence', 'summary', 'per_question'],
            },
          },
        })
      );

      const rawJson = JSON.parse((response.text ?? '{}').trim());
      const parsed = geminiEvalResponseSchema.parse(rawJson);

      const evaluatedAnswers: Array<Omit<VerificationAnswerRecord, 'id' | 'submitted_at'>> =
        questionsInternal.map((q) => {
          const sub = submittedAnswers.find((a) => a.question_id === q.id);
          const evalItem = parsed.per_question.find((p) => p.question_id === q.id);
          return {
            session_id: session.id,
            question_id: q.id,
            answer_text: sub?.answer_text || '',
            is_match: typeof evalItem?.is_match === 'boolean' ? evalItem.is_match : null,
            confidence: Number((evalItem?.confidence ?? 0.5).toFixed(2)),
            evaluation_note:
              evalItem?.evaluation_note || 'Evaluated by Gemini Verification Agent.',
          };
        });

      const nextStatus: VerificationSessionPublic['status'] =
        parsed.overall_verdict === 'mismatch' || parsed.overall_verdict === 'suspicious'
          ? 'flagged_dispute'
          : 'under_review';

      return {
        verdict: parsed.overall_verdict,
        confidence: Number(parsed.overall_confidence.toFixed(2)),
        summary:
          parsed.summary ||
          'Verification evaluated. Requires authorized campus staff review before release.',
        nextStatus,
        evaluatedAnswers,
        aiMode: 'gemini',
        durationMs: Date.now() - start,
      };
    } catch {
      // Fall back to deterministic evaluation below if Gemini experiences a temporary outage
    }
  }

  // Labelled Demo AI Mode deterministic evaluation
  const evaluatedAnswers: Array<Omit<VerificationAnswerRecord, 'id' | 'submitted_at'>> =
    questionsInternal.map((q) => {
      const sub = submittedAnswers.find((a) => a.question_id === q.id);
      const res = evaluateAnswerDeterministic(q.expected_answer_summary, sub?.answer_text || '');
      return {
        session_id: session.id,
        question_id: q.id,
        answer_text: sub?.answer_text || '',
        is_match: res.is_match,
        confidence: res.confidence,
        evaluation_note: res.evaluation_note,
      };
    });

  const avgConf =
    evaluatedAnswers.length > 0
      ? evaluatedAnswers.reduce((sum, a) => sum + a.confidence, 0) / evaluatedAnswers.length
      : 0;
  const allMatched = evaluatedAnswers.length > 0 && evaluatedAnswers.every((a) => a.is_match);

  let verdict: VerificationSessionPublic['ai_evaluation_verdict'] = 'uncertain';
  let nextStatus: VerificationSessionPublic['status'] = 'under_review';
  let summary =
    'Partial alignment detected; queued for authorized campus staff review before item release.';

  if (allMatched && avgConf >= 0.6) {
    verdict = 'high_confidence';
    nextStatus = 'under_review';
    summary =
      'Submitted responses align closely with private owner records. Ready for final authorized desk confirmation.';
  } else if (avgConf < 0.28) {
    verdict = 'mismatch';
    nextStatus = 'flagged_dispute';
    summary =
      'Submitted details do not match confidential owner notes. Flagged for administrator dispute review.';
  }

  return {
    verdict,
    confidence: Number(avgConf.toFixed(2)),
    summary,
    nextStatus,
    evaluatedAnswers,
    aiMode: 'demo-mock',
    durationMs: Date.now() - start,
  };
}
