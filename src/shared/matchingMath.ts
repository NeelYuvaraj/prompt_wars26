import type { FoundReport, ImageAnalysisRecord, LostReport } from './types.ts';

export interface MatchScoreBreakdown {
  match_score: number;
  image_score: number;
  description_score: number;
  category_features_score: number;
  location_score: number;
  time_score: number;
  matching_attributes: string[];
  conflicting_attributes: string[];
  recommended_action: string;
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'by', 'near', 'around', 'my', 'was', 'is', 'it', 'this', 'that', 'left', 'found',
  'lost', 'item', 'has', 'have', 'some', 'very', 'small', 'large',
]);

export function tokenizeText(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export function jaccardSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 && bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

export function computeImageAttributeScore(
  lostAnalysis: ImageAnalysisRecord | null | undefined,
  foundAnalysis: ImageAnalysisRecord | null | undefined,
  lost: Pick<LostReport, 'category' | 'primary_color' | 'brand' | 'item_name'>,
  found: Pick<FoundReport, 'category' | 'primary_color' | 'brand' | 'item_name'>
): { score: number; matches: string[]; conflicts: string[] } {
  const matches: string[] = [];
  const conflicts: string[] = [];

  if (!lostAnalysis || !foundAnalysis) {
    // Fallback heuristic if one or both reports lack an uploaded image
    const colorMatch =
      lost.primary_color &&
      found.primary_color &&
      lost.primary_color.toLowerCase().trim() === found.primary_color.toLowerCase().trim();
    const catMatch = lost.category.toLowerCase() === found.category.toLowerCase();
    let base = 0.25;
    if (catMatch) base += 0.25;
    if (colorMatch) {
      base += 0.3;
      matches.push(`Primary color: ${lost.primary_color}`);
    }
    return { score: Math.min(1, base), matches, conflicts };
  }

  let total = 0;

  // Object type (0.30)
  const objA = tokenizeText(lostAnalysis.object_type);
  const objB = tokenizeText(foundAnalysis.object_type);
  const objSim = jaccardSimilarity(objA, objB);
  if (objSim >= 0.4 || lostAnalysis.object_type.toLowerCase() === foundAnalysis.object_type.toLowerCase()) {
    total += 0.3;
    matches.push(`Visual object type (${foundAnalysis.object_type})`);
  } else {
    total += objSim * 0.3;
    conflicts.push(`Visual object differs (${lostAnalysis.object_type} vs ${foundAnalysis.object_type})`);
  }

  // Primary colour (0.25)
  const cA = lostAnalysis.primary_color.toLowerCase().trim();
  const cB = foundAnalysis.primary_color.toLowerCase().trim();
  if (cA && cB && (cA === cB || cA.includes(cB) || cB.includes(cA))) {
    total += 0.25;
    matches.push(`Primary visual color (${lostAnalysis.primary_color})`);
  } else if (cA && cB) {
    conflicts.push(`Primary color differs (${lostAnalysis.primary_color} vs ${foundAnalysis.primary_color})`);
  }

  // Brand markings (0.15)
  const bA = (lostAnalysis.brand_markings || lost.brand || '').toLowerCase().trim();
  const bB = (foundAnalysis.brand_markings || found.brand || '').toLowerCase().trim();
  if (bA && bB && bA !== 'unbranded' && bB !== 'unbranded') {
    if (bA === bB || bA.includes(bB) || bB.includes(bA)) {
      total += 0.15;
      matches.push(`Brand marking (${lostAnalysis.brand_markings || lost.brand})`);
    } else {
      conflicts.push(`Brand differs (${bA} vs ${bB})`);
    }
  } else {
    total += 0.08;
  }

  // Shape & features overlap (0.30)
  const featA = tokenizeText(
    [lostAnalysis.shape, ...lostAnalysis.visible_features, ...lostAnalysis.distinctive_characteristics].join(' ')
  );
  const featB = tokenizeText(
    [foundAnalysis.shape, ...foundAnalysis.visible_features, ...foundAnalysis.distinctive_characteristics].join(' ')
  );
  const featSim = jaccardSimilarity(featA, featB);
  total += Math.min(1, featSim * 1.4) * 0.3;
  if (featSim >= 0.2) {
    matches.push('Shared visual structure & visible features');
  }

  return {
    score: Number(Math.min(1, Math.max(0, total)).toFixed(4)),
    matches,
    conflicts,
  };
}

export function computeDescriptionScore(
  lost: Pick<LostReport, 'item_name' | 'description' | 'distinctive_features'>,
  found: Pick<FoundReport, 'item_name' | 'description' | 'visible_characteristics'>
): number {
  const tokensA = tokenizeText(`${lost.item_name} ${lost.description} ${lost.distinctive_features}`);
  const tokensB = tokenizeText(`${found.item_name} ${found.description} ${found.visible_characteristics}`);
  const tokenJaccard = jaccardSimilarity(tokensA, tokensB);

  // Boost slightly when item name shares core nouns
  const nameA = tokenizeText(lost.item_name);
  const nameB = tokenizeText(found.item_name);
  const nameOverlap = jaccardSimilarity(nameA, nameB);

  const combined = tokenJaccard * 0.65 + nameOverlap * 0.35;
  // Normalize gently so realistic partial matches map meaningfully to [0, 1]
  return Number(Math.min(1, combined * 1.35).toFixed(4));
}

export function computeCategoryFeaturesScore(
  lost: Pick<LostReport, 'category' | 'primary_color' | 'brand' | 'distinctive_features'>,
  found: Pick<FoundReport, 'category' | 'primary_color' | 'brand' | 'visible_characteristics'>
): { score: number; matches: string[]; conflicts: string[] } {
  const matches: string[] = [];
  const conflicts: string[] = [];
  let score = 0;

  if (lost.category.toLowerCase() === found.category.toLowerCase()) {
    score += 0.45;
    matches.push(`Category (${lost.category})`);
  } else {
    conflicts.push(`Category mismatch (${lost.category} vs ${found.category})`);
  }

  const colA = lost.primary_color.toLowerCase().trim();
  const colB = found.primary_color.toLowerCase().trim();
  if (colA && colB) {
    if (colA === colB || colA.includes(colB) || colB.includes(colA)) {
      score += 0.25;
    } else {
      conflicts.push(`Reported color (${lost.primary_color} vs ${found.primary_color})`);
    }
  }

  const brandA = lost.brand.toLowerCase().trim();
  const brandB = found.brand.toLowerCase().trim();
  if (brandA && brandB) {
    if (brandA === brandB || brandA.includes(brandB) || brandB.includes(brandA)) {
      score += 0.15;
      matches.push(`Brand (${lost.brand})`);
    } else {
      conflicts.push(`Reported brand (${lost.brand} vs ${found.brand})`);
    }
  } else {
    score += 0.08;
  }

  const featSim = jaccardSimilarity(
    tokenizeText(lost.distinctive_features),
    tokenizeText(found.visible_characteristics)
  );
  score += Math.min(1, featSim * 1.5) * 0.15;
  if (featSim > 0.15) {
    matches.push('Matching physical characteristics');
  }

  return {
    score: Number(Math.min(1, score).toFixed(4)),
    matches,
    conflicts,
  };
}

export function computeLocationScore(lostLocation: string, foundLocation: string): { score: number; matched: boolean } {
  const normA = lostLocation.toLowerCase().trim();
  const normB = foundLocation.toLowerCase().trim();
  if (!normA || !normB) return { score: 0.3, matched: false };
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    return { score: 1, matched: true };
  }
  const sim = jaccardSimilarity(tokenizeText(normA), tokenizeText(normB));
  if (sim >= 0.4) return { score: 0.8, matched: true };
  if (sim > 0) return { score: 0.5, matched: false };
  // Same campus baseline proximity
  return { score: 0.2, matched: false };
}

export function computeTimeScore(lostAtIso: string, foundAtIso: string): { score: number; deltaHours: number } {
  const lostMs = Date.parse(lostAtIso);
  const foundMs = Date.parse(foundAtIso);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) {
    return { score: 0.5, deltaHours: 0 };
  }
  const deltaHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found significantly before lost is unlikely (small penalty unless within 2h clock skew)
  if (deltaHours < -2) {
    return { score: 0.1, deltaHours };
  }
  const absHours = Math.abs(deltaHours);
  if (absHours <= 6) return { score: 1.0, deltaHours };
  if (absHours <= 24) return { score: 0.9, deltaHours };
  if (absHours <= 72) return { score: 0.75, deltaHours };
  if (absHours <= 168) return { score: 0.5, deltaHours };
  if (absHours <= 336) return { score: 0.3, deltaHours };
  return { score: 0.15, deltaHours };
}

/**
 * Weighted Matching Algorithm (exact weights per specification):
 * - Image attributes: 35%
 * - Description similarity: 25%
 * - Category and features: 20%
 * - Location: 10%
 * - Time: 10%
 */
export function calculateWeightedMatchScore(
  lost: LostReport,
  found: FoundReport,
  lostAnalysis?: ImageAnalysisRecord | null,
  foundAnalysis?: ImageAnalysisRecord | null
): MatchScoreBreakdown {
  const img = computeImageAttributeScore(lostAnalysis, foundAnalysis, lost, found);
  const descriptionScore = computeDescriptionScore(lost, found);
  const catFeat = computeCategoryFeaturesScore(lost, found);
  const loc = computeLocationScore(lost.location, found.location);
  const time = computeTimeScore(lost.lost_at, found.found_at);

  const weighted =
    img.score * 0.35 +
    descriptionScore * 0.25 +
    catFeat.score * 0.20 +
    loc.score * 0.10 +
    time.score * 0.10;

  const matchingAttributes = Array.from(new Set([...img.matches, ...catFeat.matches]));
  if (loc.matched) {
    matchingAttributes.push(`Location proximity (${found.location})`);
  }
  if (time.score >= 0.75) {
    matchingAttributes.push('Timeline consistent (found shortly after loss)');
  }

  const conflictingAttributes = Array.from(new Set([...img.conflicts, ...catFeat.conflicts]));
  if (time.deltaHours < -2) {
    conflictingAttributes.push('Found timestamp precedes reported loss timestamp');
  }

  const finalScore = Number(Math.min(1, Math.max(0, weighted)).toFixed(4));
  let recommendedAction = 'Monitor for additional evidence';
  if (finalScore >= 0.75) {
    recommendedAction = 'Initiate private ownership verification immediately';
  } else if (finalScore >= 0.55) {
    recommendedAction = 'Request private ownership verification from owner';
  }

  return {
    match_score: finalScore,
    image_score: img.score,
    description_score: descriptionScore,
    category_features_score: catFeat.score,
    location_score: loc.score,
    time_score: time.score,
    matching_attributes: matchingAttributes,
    conflicting_attributes: conflictingAttributes,
    recommended_action: recommendedAction,
  };
}
