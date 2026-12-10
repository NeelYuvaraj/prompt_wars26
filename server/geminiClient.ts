import { GoogleGenAI } from '@google/genai';
import { config, hasRealGeminiKey } from './config.ts';

let sharedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI | null {
  if (!hasRealGeminiKey()) {
    return null;
  }
  if (!sharedClient) {
    sharedClient = new GoogleGenAI({
      apiKey: config.geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedClient;
}

export function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'The Gemini AI service is experiencing temporary high demand. Please retry in a few seconds.';
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API quota limit reached. Check your API tier or try again shortly.';
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.';
  }
  return raw;
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('DEADLINE_EXCEEDED: Gemini API request timed out.')), 12_000)
      );
      return await Promise.race([fn(), timeoutPromise]);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('DEADLINE_EXCEEDED') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('timed out');
      if (!isTransient || attempt === maxAttempts) {
        throw new Error(formatGeminiError(err));
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    }
  }
  throw new Error(formatGeminiError(lastErr));
}
