import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const ephemSessionSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 3000),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim(),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  matchThreshold: Math.min(0.95, Math.max(0.25, Number(process.env.MATCH_THRESHOLD || 0.55))),
  sessionSecret: (process.env.SESSION_SECRET || ephemSessionSecret).trim(),
  dataDir: (process.env.LFD_DATA_DIR || '').trim(),
  isProd: process.env.NODE_ENV === 'production',
};

export function hasRealGeminiKey(): boolean {
  return (
    Boolean(config.geminiApiKey) &&
    config.geminiApiKey !== 'MY_GEMINI_API_KEY' &&
    !config.geminiApiKey.startsWith('YOUR_')
  );
}

export function hasSupabaseConfig(): boolean {
  return Boolean(
    config.supabaseUrl &&
      config.supabaseServiceRoleKey &&
      /^https?:\/\//.test(config.supabaseUrl) &&
      !config.supabaseUrl.includes('YOUR_') &&
      !config.supabaseUrl.includes('MY_') &&
      !config.supabaseServiceRoleKey.includes('YOUR_') &&
      !config.supabaseServiceRoleKey.includes('MY_')
  );
}
