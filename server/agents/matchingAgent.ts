import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import { config } from '../config.ts';
import { db, type DatabaseStore } from '../db.ts';
import { getGeminiClient, withGeminiRetry } from '../geminiClient.ts';
import { calculateWeightedMatchScore } from '../../src/shared/matchingMath.ts';
import type { FoundReport, LostReport, PotentialMatch } from '../../src/shared/types.ts';

async function buildMatchExplanation(
  lost: LostReport,
  found: FoundReport,
  scorePct: number,
  matchingAttributes: string[],
  conflictingAttributes: string[],
  aiClient?: GoogleGenAI | null
): Promise<{ explanation: string; aiMode: 'gemini' | 'deterministic' }> {
  const ai = aiClient !== undefined ? aiClient : getGeminiClient();
  if (!ai) {
    const matchText =
      matchingAttributes.length > 0
        ? `Matching attributes: ${matchingAttributes.slice(0, 3).join(', ')}.`
        : 'Partial category and description overlap.';
    const conflictText =
      conflictingAttributes.length > 0
        ? ` Differences noted: ${conflictingAttributes[0]}.`
        : '';
    return {
      explanation: `Weighted score ${scorePct}% between lost "${lost.item_name}" and found "${found.item_name}". ${matchText}${conflictText}`,
      aiMode: 'deterministic',
    };
  }

  try {
    const response = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: config.geminiModel,
          contents: `Compare these two campus Lost & Found reports in 2 concise sentences. Do NOT mention any private details.
Lost item: ${lost.item_name} (${lost.category}, ${lost.primary_color}, brand: ${lost.brand || 'unmarked'}, location: ${lost.location}, description: ${lost.description})
Found item: ${found.item_name} (${found.category}, ${found.primary_color}, brand: ${found.brand || 'unmarked'}, location: ${found.location}, description: ${found.description})
Calculated score: ${scorePct}%. Matching: ${matchingAttributes.join('; ')}. Differences: ${conflictingAttributes.join('; ')}.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      1
    );
    const text = (response.text || '').trim();
    if (text) {
      return { explanation: text, aiMode: 'gemini' };
    }
  } catch {
    // Fall back to deterministic summary if reasoning call fails
  }

  return {
    explanation: `Weighted score ${scorePct}% across visual attributes, description, category, location, and timeline.`,
    aiMode: 'deterministic',
  };
}

async function scoreAndUpsertCandidateMatch(
  lost: LostReport,
  found: FoundReport,
  options: { onlyAboveThreshold: boolean; store: DatabaseStore; aiClient?: GoogleGenAI | null }
): Promise<PotentialMatch | null> {
  const breakdown = calculateWeightedMatchScore(
    lost,
    found,
    lost.image_analysis,
    found.image_analysis
  );

  if (options.onlyAboveThreshold && breakdown.match_score < config.matchThreshold) {
    return null;
  }

  const pct = Math.round(breakdown.match_score * 100);
  const { explanation, aiMode } = await buildMatchExplanation(
    lost,
    found,
    pct,
    breakdown.matching_attributes,
    breakdown.conflicting_attributes,
    options.aiClient
  );

  return options.store.upsertMatch({
    lost_report_id: lost.id,
    found_report_id: found.id,
    match_score: breakdown.match_score,
    image_score: breakdown.image_score,
    description_score: breakdown.description_score,
    category_features_score: breakdown.category_features_score,
    location_score: breakdown.location_score,
    time_score: breakdown.time_score,
    matching_attributes: breakdown.matching_attributes,
    conflicting_attributes: breakdown.conflicting_attributes,
    explanation,
    recommended_action: breakdown.recommended_action,
    status: 'pending',
    ai_mode: aiMode,
    is_demo: lost.is_demo && found.is_demo,
  });
}

export async function runMatchingAgentForLostReport(
  lost: LostReport,
  store: DatabaseStore = db,
  aiClient?: GoogleGenAI | null
): Promise<{ matches: PotentialMatch[]; durationMs: number }> {
  const start = Date.now();
  const foundList = await store.listFoundReports();
  const candidates = foundList.filter((f) => f.status !== 'recovered' && f.status !== 'closed');
  const createdMatches: PotentialMatch[] = [];

  for (const found of candidates) {
    const match = await scoreAndUpsertCandidateMatch(lost, found, {
      onlyAboveThreshold: true,
      store,
      aiClient,
    });
    if (match) {
      createdMatches.push(match);
    }
  }

  return { matches: createdMatches, durationMs: Date.now() - start };
}

export async function runMatchingAgentForFoundReport(
  found: FoundReport,
  store: DatabaseStore = db,
  aiClient?: GoogleGenAI | null
): Promise<{ matches: PotentialMatch[]; durationMs: number }> {
  const start = Date.now();
  const lostList = await store.listLostReports();
  const candidates = lostList.filter((l) => l.status !== 'recovered' && l.status !== 'closed');
  const createdMatches: PotentialMatch[] = [];

  for (const lost of candidates) {
    const match = await scoreAndUpsertCandidateMatch(lost, found, {
      onlyAboveThreshold: true,
      store,
      aiClient,
    });
    if (match) {
      createdMatches.push(match);
    }
  }

  return { matches: createdMatches, durationMs: Date.now() - start };
}

export async function createManualClaimMatch(
  lost: LostReport,
  found: FoundReport,
  store: DatabaseStore = db,
  aiClient?: GoogleGenAI | null
): Promise<PotentialMatch> {
  const match = await scoreAndUpsertCandidateMatch(lost, found, {
    onlyAboveThreshold: false,
    store,
    aiClient,
  });
  return match!;
}
