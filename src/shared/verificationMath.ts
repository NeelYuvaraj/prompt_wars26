import { jaccardSimilarity, tokenizeText } from './matchingMath.ts';

export interface DeterministicAnswerEval {
  is_match: boolean;
  confidence: number;
  evaluation_note: string;
}

export function evaluateAnswerDeterministic(
  expectedSummary: string,
  submittedAnswer: string
): DeterministicAnswerEval {
  const cleanSubmitted = submittedAnswer.trim();
  if (!cleanSubmitted || cleanSubmitted.length < 2) {
    return {
      is_match: false,
      confidence: 0.05,
      evaluation_note: 'Answer was blank or too brief to verify ownership.',
    };
  }

  const expectedTokens = tokenizeText(expectedSummary);
  const answerTokens = tokenizeText(cleanSubmitted);

  if (expectedTokens.length === 0) {
    return {
      is_match: false,
      confidence: 0.4,
      evaluation_note: 'Requires manual staff comparison against confidential report.',
    };
  }

  // Compute recall of expected key tokens inside claimant's answer
  const answerSet = new Set(answerTokens);
  let matchedCount = 0;
  for (const token of expectedTokens) {
    if (answerSet.has(token)) {
      matchedCount++;
    } else {
      // Partial substring match for compound/inflected words (e.g. "enamel" / "keychain")
      for (const ansTok of answerSet) {
        if (ansTok.length >= 4 && token.length >= 4 && (ansTok.includes(token) || token.includes(ansTok))) {
          matchedCount += 0.8;
          break;
        }
      }
    }
  }

  const recall = matchedCount / expectedTokens.length;
  const jaccard = jaccardSimilarity(expectedTokens, answerTokens);
  const confidence = Number(Math.min(0.98, recall * 0.75 + jaccard * 0.25).toFixed(2));

  if (confidence >= 0.55) {
    return {
      is_match: true,
      confidence,
      evaluation_note: 'Key identifying terms align with owner private details.',
    };
  }
  if (confidence >= 0.28) {
    return {
      is_match: false,
      confidence,
      evaluation_note: 'Partial or ambiguous match; flagged for authorized staff review.',
    };
  }
  return {
    is_match: false,
    confidence,
    evaluation_note: 'Submitted details do not match confidential owner notes.',
  };
}

export function generateDeterministicQuestionsFromDetails(
  itemName: string,
  privateDetails: string
): Array<{ question_order: number; question_text: string; expected_answer_summary: string }> {
  const sentences = privateDetails
    .split(/[.!?\n;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4);

  const lower = privateDetails.toLowerCase();
  const questions: Array<{
    question_order: number;
    question_text: string;
    expected_answer_summary: string;
  }> = [];

  if (lower.includes('keychain') || lower.includes('charm') || lower.includes('tag')) {
    questions.push({
      question_order: questions.length + 1,
      question_text: `What distinctive keychain, tag, or charm is attached to or inside your ${itemName}?`,
      expected_answer_summary: sentences[0] || privateDetails,
    });
  }

  if (lower.includes('sticker') || lower.includes('patch') || lower.includes('decal')) {
    questions.push({
      question_order: questions.length + 1,
      question_text: `Describe any sticker, patch, or decal placed inside or on your ${itemName}.`,
      expected_answer_summary:
        sentences.find((s) => /sticker|patch|decal/i.test(s)) || privateDetails,
    });
  }

  if (lower.includes('initial') || lower.includes('engrav') || lower.includes('name') || lower.includes('scratch')) {
    questions.push({
      question_order: questions.length + 1,
      question_text: `What private engraving, initials, or hidden mark identifies your ${itemName}?`,
      expected_answer_summary:
        sentences.find((s) => /initial|engrav|name|scratch/i.test(s)) || privateDetails,
    });
  }

  if (lower.includes('inside') || lower.includes('pocket') || lower.includes('content') || lower.includes('serial')) {
    questions.push({
      question_order: questions.length + 1,
      question_text: `What specific personal item, serial detail, or marking can be found inside the ${itemName}?`,
      expected_answer_summary:
        sentences.find((s) => /inside|pocket|content|serial/i.test(s)) || privateDetails,
    });
  }

  if (questions.length === 0) {
    questions.push({
      question_order: 1,
      question_text: `Describe the private identifying detail or hidden contents you recorded for this ${itemName}.`,
      expected_answer_summary: privateDetails,
    });
  }

  return questions.slice(0, 3).map((q, idx) => ({ ...q, question_order: idx + 1 }));
}
