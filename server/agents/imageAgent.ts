import crypto from 'node:crypto';
import { ThinkingLevel, Type, type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { config } from '../config.ts';
import { db, type DatabaseStore } from '../db.ts';
import { getGeminiClient, withGeminiRetry } from '../geminiClient.ts';
import type { ImageAnalysisRecord } from '../../src/shared/types.ts';

const geminiImageJsonSchema = z.object({
  object_type: z.string().trim().optional().default(''),
  category: z.string().trim().optional().default(''),
  primary_color: z.string().trim().optional().default(''),
  secondary_color: z.string().trim().optional().default(''),
  brand_markings: z.string().trim().optional().default(''),
  shape: z.string().trim().optional().default(''),
  visible_features: z.array(z.string().trim()).optional().default([]),
  distinctive_characteristics: z.array(z.string().trim()).optional().default([]),
});

export interface AnalyzeImageInput {
  buffer?: Buffer;
  mimeType?: string;
  imageUrl: string | null;
  existingHash?: string | null;
  fallbackContext: {
    itemName: string;
    category: string;
    primaryColor: string;
    brand: string;
    description: string;
  };
  store?: DatabaseStore;
  aiClient?: GoogleGenAI | null;
}

export function computeImageHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function runImageIntelligenceAgent(
  input: AnalyzeImageInput
): Promise<{ analysis: ImageAnalysisRecord | null; reusedCache: boolean; durationMs: number }> {
  const start = Date.now();
  const store = input.store || db;

  if (!input.imageUrl && !input.buffer) {
    return { analysis: null, reusedCache: false, durationMs: Date.now() - start };
  }

  const hash =
    input.existingHash ||
    (input.buffer
      ? computeImageHash(input.buffer)
      : crypto.createHash('sha256').update(input.imageUrl || '').digest('hex'));

  // Reuse cached image analysis if we already analysed this exact image
  const cached = await store.getImageAnalysisByHash(hash);
  if (cached) {
    return { analysis: cached, reusedCache: true, durationMs: Date.now() - start };
  }

  const ai = input.aiClient !== undefined ? input.aiClient : getGeminiClient();

  if (ai && input.buffer && input.mimeType) {
    try {
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: config.geminiModel,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: input.mimeType!,
                  data: input.buffer!.toString('base64'),
                },
              },
              {
                text:
                  'Analyze this lost-or-found campus item photo. Extract structured visual attributes accurately without guessing hidden details.',
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                object_type: {
                  type: Type.STRING,
                  description: 'Specific object type (e.g. Commuter Backpack)',
                },
                category: {
                  type: Type.STRING,
                  description: 'Campus category (e.g. Bags & Backpacks, Electronics)',
                },
                primary_color: { type: Type.STRING },
                secondary_color: { type: Type.STRING },
                brand_markings: { type: Type.STRING, description: 'Visible brand or Unbranded' },
                shape: { type: Type.STRING },
                visible_features: { type: Type.ARRAY, items: { type: Type.STRING } },
                distinctive_characteristics: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'object_type',
                'category',
                'primary_color',
                'secondary_color',
                'brand_markings',
                'shape',
                'visible_features',
                'distinctive_characteristics',
              ],
            },
          },
        })
      );

      const rawJson = JSON.parse((response.text ?? '{}').trim());
      const parsed = geminiImageJsonSchema.parse(rawJson);
      const saved = await store.saveImageAnalysis({
        image_hash: hash,
        image_url: input.imageUrl || '',
        object_type: parsed.object_type || input.fallbackContext.itemName,
        category: parsed.category || input.fallbackContext.category,
        primary_color: parsed.primary_color || input.fallbackContext.primaryColor || 'Unknown',
        secondary_color: parsed.secondary_color || '',
        brand_markings: parsed.brand_markings || input.fallbackContext.brand || 'Unbranded',
        shape: parsed.shape || 'Standard silhouette',
        visible_features: parsed.visible_features.filter(Boolean),
        distinctive_characteristics: parsed.distinctive_characteristics.filter(Boolean),
        ai_mode: 'gemini',
        model_used: config.geminiModel,
      });

      return { analysis: saved, reusedCache: false, durationMs: Date.now() - start };
    } catch {
      // Fall back cleanly to metadata extraction if Gemini Vision has a temporary outage
    }
  }

  // Labelled Demo AI Mode when GEMINI_API_KEY is not configured or unavailable
  const ctx = input.fallbackContext;
  const words = ctx.description
    .split(/[.,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4)
    .slice(0, 3);

  const saved = await store.saveImageAnalysis({
    image_hash: hash,
    image_url: input.imageUrl || '',
    object_type: ctx.itemName,
    category: ctx.category,
    primary_color: ctx.primaryColor || 'Dark',
    secondary_color: 'Metallic',
    brand_markings: ctx.brand || 'Unbranded',
    shape: `${ctx.category} form factor`,
    visible_features: words.length > 0 ? words : [ctx.primaryColor, ctx.category].filter(Boolean),
    distinctive_characteristics: ctx.brand
      ? [`Brand: ${ctx.brand}`]
      : ['Standard campus item profile'],
    ai_mode: 'demo-mock',
    model_used: 'demo-mock-vision',
  });

  return { analysis: saved, reusedCache: false, durationMs: Date.now() - start };
}
