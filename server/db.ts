import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config, hasSupabaseConfig } from './config.ts';
import { HttpError } from './validation.ts';
import type {
  AgentExecutionLog,
  FoundReport,
  ImageAnalysisRecord,
  LostReport,
  NotificationRecord,
  PlatformStats,
  PotentialMatch,
  RecoveryRecord,
  UserProfile,
  VerificationAnswerRecord,
  VerificationQuestionInternal,
  VerificationSessionPublic,
} from '../src/shared/types.ts';

interface StoredAuthRecord {
  user_id: string;
  password_hash: string;
}

interface StoredVerificationSessionRow {
  id: string;
  match_id: string;
  claimant_id: string;
  status: VerificationSessionPublic['status'];
  ai_evaluation_verdict: VerificationSessionPublic['ai_evaluation_verdict'];
  ai_confidence: number;
  ai_summary: string;
  reviewed_by: string | null;
  reviewer_notes: string;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

interface LocalDatabaseState {
  profiles: UserProfile[];
  auth_credentials: StoredAuthRecord[];
  lost_reports: LostReport[];
  found_reports: FoundReport[];
  item_image_analysis: ImageAnalysisRecord[];
  potential_matches: PotentialMatch[];
  verification_sessions: StoredVerificationSessionRow[];
  verification_questions: VerificationQuestionInternal[];
  verification_answers: VerificationAnswerRecord[];
  notifications: NotificationRecord[];
  recovery_records: RecoveryRecord[];
  agent_execution_logs: AgentExecutionLog[];
}

const DEFAULT_DATA_DIR = config.dataDir
  ? path.resolve(config.dataDir)
  : path.resolve(process.cwd(), 'data');

export const REQUIRED_SUPABASE_TABLES = [
  'profiles',
  'lost_reports',
  'found_reports',
  'item_image_analysis',
  'potential_matches',
  'verification_sessions',
  'verification_questions',
  'verification_answers',
  'notifications',
  'recovery_records',
  'agent_execution_logs',
] as const;

export interface DatabaseStoreOptions {
  dataDir?: string;
  forceLocal?: boolean;
  isProd?: boolean;
  supabaseClient?: SupabaseClient | null;
}

export interface SupabaseSchemaStatus {
  configured: boolean;
  connected: boolean;
  missing_tables: string[];
  error: string | null;
}

export const DEMO_USER_IDS = {
  maya: '11111111-1111-4111-8111-111111111101',
  alex: '11111111-1111-4111-8111-111111111102',
  staff: '11111111-1111-4111-8111-111111111103',
  admin: '11111111-1111-4111-8111-111111111104',
};

function createDemoSeedState(): LocalDatabaseState {
  const now = Date.now();
  const isoAgo = (hours: number) => new Date(now - hours * 3600 * 1000).toISOString();

  const maya: UserProfile = {
    id: DEMO_USER_IDS.maya,
    email: 'maya.chen@campus.edu',
    full_name: 'Maya Chen',
    role: 'student',
    campus_id: 'STU-2026-4108',
    department: 'Computer Science',
    is_demo: true,
    created_at: isoAgo(120),
  };

  const alex: UserProfile = {
    id: DEMO_USER_IDS.alex,
    email: 'alex.rivera@campus.edu',
    full_name: 'Alex Rivera',
    role: 'student',
    campus_id: 'STU-2026-3892',
    department: 'Mechanical Engineering',
    is_demo: true,
    created_at: isoAgo(110),
  };

  const staff: UserProfile = {
    id: DEMO_USER_IDS.staff,
    email: 'staff@campus.edu',
    full_name: 'Jordan Patel',
    role: 'staff',
    campus_id: 'STF-LIB-019',
    department: 'Science Library Desk',
    is_demo: true,
    created_at: isoAgo(200),
  };

  const admin: UserProfile = {
    id: DEMO_USER_IDS.admin,
    email: 'admin@campus.edu',
    full_name: 'Elena Vance',
    role: 'admin',
    campus_id: 'ADM-SEC-001',
    department: 'Campus Lost & Found Operations',
    is_demo: true,
    created_at: isoAgo(240),
  };

  // Pre-hashed demo credential for judge testing ("demo1234" via scrypt)
  const demoSalt = '9f4a21c8e7b10d33';
  const demoHash = `${demoSalt}:${crypto.scryptSync('demo1234', demoSalt, 64).toString('hex')}`;

  return {
    profiles: [maya, alex, staff, admin],
    auth_credentials: [
      { user_id: maya.id, password_hash: demoHash },
      { user_id: alex.id, password_hash: demoHash },
      { user_id: staff.id, password_hash: demoHash },
      { user_id: admin.id, password_hash: demoHash },
    ],
    lost_reports: [],
    found_reports: [],
    item_image_analysis: [],
    potential_matches: [],
    verification_sessions: [],
    verification_questions: [],
    verification_answers: [],
    notifications: [],
    recovery_records: [],
    agent_execution_logs: [],
  };
}

export class DatabaseStore {
  private supabase: SupabaseClient | null = null;
  private localState: LocalDatabaseState | null = null;
  private supabaseSchemaReady: boolean | null = null;
  private missingSupabaseTables: string[] = [];
  private supabaseSchemaError: string | null = null;
  private lastSchemaCheckAt = 0;
  private loggedSchemaWarning = false;
  private readonly forceLocal: boolean;
  private readonly isProd: boolean;
  private readonly dataDir: string;
  private readonly uploadsDir: string;
  private readonly dbFile: string;

  constructor(options: DatabaseStoreOptions = {}) {
    this.forceLocal = Boolean(options.forceLocal);
    this.isProd = options.isProd ?? config.isProd;
    this.dataDir = options.dataDir ? path.resolve(options.dataDir) : DEFAULT_DATA_DIR;
    this.uploadsDir = path.resolve(this.dataDir, 'uploads');
    this.dbFile = path.resolve(this.dataDir, 'detective-db.json');

    if (!fs.existsSync(this.dataDir)) fs.mkdirSync(this.dataDir, { recursive: true });
    if (!fs.existsSync(this.uploadsDir)) fs.mkdirSync(this.uploadsDir, { recursive: true });

    if (options.supabaseClient !== undefined) {
      this.supabase = this.forceLocal ? null : options.supabaseClient;
    } else if (!this.forceLocal && hasSupabaseConfig()) {
      this.supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }

    if (!this.supabase) {
      if (this.isProductionStrictMode()) {
        this.supabaseSchemaReady = false;
        this.supabaseSchemaError =
          'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production. Local Demo Database fallback is disabled.';
        console.error(`[DatabaseStore] CRITICAL (production): ${this.supabaseSchemaError}`);
      } else {
        this.loadLocalState();
      }
    }
  }

  isProductionStrictMode(): boolean {
    return this.isProd && !this.forceLocal;
  }

  resetSchemaCache(): void {
    this.supabaseSchemaReady = null;
    this.lastSchemaCheckAt = 0;
  }

  async isSupabaseReady(): Promise<boolean> {
    if (!this.supabase) return false;
    if (this.supabaseSchemaReady === true) return true;
    if (this.supabaseSchemaReady === false && Date.now() - this.lastSchemaCheckAt < 15_000) {
      return false;
    }

    try {
      const checks = await Promise.all(
        REQUIRED_SUPABASE_TABLES.map(async (table) => {
          try {
            const { error } = await this.supabase!.from(table).select('id').limit(1);
            return { table, error };
          } catch (err) {
            return {
              table,
              error: {
                message: err instanceof Error ? err.message : 'Connection failed',
                code: 'CONN_ERR',
              },
            };
          }
        })
      );

      const missingTables: string[] = [];
      const otherErrors: string[] = [];

      for (const { table, error } of checks) {
        if (!error) continue;
        const msg = error.message || '';
        const code = (error as { code?: string }).code || '';
        if (
          code === 'PGRST205' ||
          code === '42P01' ||
          msg.includes('Could not find the table') ||
          msg.includes('does not exist') ||
          msg.includes('schema cache')
        ) {
          missingTables.push(table);
        } else {
          otherErrors.push(`${table}: ${msg || code || 'unknown error'}`);
        }
      }

      if (missingTables.length === 0 && otherErrors.length === 0) {
        this.supabaseSchemaReady = true;
        this.missingSupabaseTables = [];
        this.supabaseSchemaError = null;
        this.lastSchemaCheckAt = Date.now();
        return true;
      }

      this.supabaseSchemaReady = false;
      this.missingSupabaseTables = missingTables;
      this.lastSchemaCheckAt = Date.now();

      if (missingTables.length > 0) {
        this.supabaseSchemaError = `Supabase schema tables missing (${missingTables.join(', ')}). Apply supabase/migrations/001_initial_schema.sql and 002_rls_and_storage.sql.`;
      } else {
        this.supabaseSchemaError = `Supabase database check failed: ${otherErrors[0]}`;
      }

      if (!this.loggedSchemaWarning) {
        this.loggedSchemaWarning = true;
        if (this.isProductionStrictMode()) {
          console.error(
            `[DatabaseStore] CRITICAL (production): ${this.supabaseSchemaError} Local Demo Database fallback is disabled in production.`
          );
        } else {
          console.warn(
            `[DatabaseStore] ${this.supabaseSchemaError} Falling back to Local Demo Database in development.`
          );
        }
      }

      if (!this.isProductionStrictMode()) {
        this.loadLocalState();
      }
      return false;
    } catch (err) {
      this.supabaseSchemaReady = false;
      this.lastSchemaCheckAt = Date.now();
      this.supabaseSchemaError =
        err instanceof Error ? `Supabase health check error: ${err.message}` : 'Supabase health check failed.';
      if (this.isProductionStrictMode()) {
        console.error(`[DatabaseStore] CRITICAL (production): ${this.supabaseSchemaError}`);
      } else {
        this.loadLocalState();
      }
      return false;
    }
  }

  isSupabaseSchemaMissing(): boolean {
    return (
      Boolean(this.supabase) &&
      this.supabaseSchemaReady === false &&
      this.missingSupabaseTables.length > 0
    );
  }

  getMissingSupabaseTables(): string[] {
    return [...this.missingSupabaseTables];
  }

  getSupabaseStatus(): SupabaseSchemaStatus {
    return {
      configured: Boolean(this.supabase),
      connected: Boolean(this.supabase) && this.supabaseSchemaReady === true,
      missing_tables: [...this.missingSupabaseTables],
      error: this.supabaseSchemaError,
    };
  }

  private async getSupabase(): Promise<SupabaseClient | null> {
    if (await this.isSupabaseReady()) {
      return this.supabase;
    }
    if (this.isProductionStrictMode()) {
      throw new HttpError(
        503,
        this.supabaseSchemaError ||
          'Supabase database is unavailable in production. Local Demo Database fallback is disabled.'
      );
    }
    return null;
  }

  private loadLocalState(): LocalDatabaseState {
    if (this.isProductionStrictMode()) {
      throw new HttpError(
        503,
        this.supabaseSchemaError ||
          'Local Demo Database cannot be used in production. Configure and migrate Supabase first.'
      );
    }
    if (this.localState) return this.localState;
    if (fs.existsSync(this.dbFile)) {
      try {
        const raw = fs.readFileSync(this.dbFile, 'utf8');
        this.localState = JSON.parse(raw) as LocalDatabaseState;
        return this.localState;
      } catch {
        // Re-seed if corrupted
      }
    }
    this.localState = createDemoSeedState();
    this.saveLocalState();
    return this.localState;
  }

  private saveLocalState(): void {
    if (!this.localState) return;
    fs.writeFileSync(this.dbFile, JSON.stringify(this.localState, null, 2), 'utf8');
  }

  getUploadsDir(): string {
    return this.uploadsDir;
  }

  async verifySupabaseJwt(token: string): Promise<UserProfile | null> {
    const sb = await this.getSupabase();
    if (!sb) return null;
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    return await this.getProfileById(data.user.id);
  }

  async uploadImage(buffer: Buffer, filename: string, mimeType: string): Promise<string> {
    const sb = await this.getSupabase();
    if (sb) {
      const storagePath = `uploads/${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      let { error } = await sb.storage
        .from('item-images')
        .upload(storagePath, buffer, { contentType: mimeType, upsert: false });

      if (error && (error.message.includes('Bucket not found') || error.message.includes('not found'))) {
        await sb.storage.createBucket('item-images', { public: true }).catch(() => null);
        const retry = await sb.storage
          .from('item-images')
          .upload(storagePath, buffer, { contentType: mimeType, upsert: false });
        error = retry.error;
      }

      if (!error) {
        const { data } = sb.storage.from('item-images').getPublicUrl(storagePath);
        return data.publicUrl;
      }
      if (this.isProductionStrictMode()) {
        throw new HttpError(503, `Supabase Storage upload failed: ${error.message}`);
      }
      // In development only, fall through to local upload directory if bucket policy rejects upload
    }

    const safeName = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const fullPath = path.resolve(this.uploadsDir, safeName);
    if (!fullPath.startsWith(this.uploadsDir + path.sep)) {
      throw new Error('Invalid upload path');
    }
    fs.writeFileSync(fullPath, buffer);
    return `/api/uploads/${safeName}`;
  }

  // --- Profiles & Auth ---
  async getProfileById(id: string): Promise<UserProfile | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      return data as UserProfile | null;
    }
    const state = this.loadLocalState();
    return state.profiles.find((p) => p.id === id) || null;
  }

  async getProfileByEmail(email: string): Promise<UserProfile | null> {
    const normalized = email.toLowerCase().trim();
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('profiles')
        .select('*')
        .eq('email', normalized)
        .maybeSingle();
      return data as UserProfile | null;
    }
    const state = this.loadLocalState();
    return state.profiles.find((p) => p.email.toLowerCase() === normalized) || null;
  }

  async ensureDemoProfileByEmail(email: string): Promise<UserProfile | null> {
    const normalized = email.toLowerCase().trim();
    const seed = createDemoSeedState().profiles.find((p) => p.email.toLowerCase() === normalized);
    if (!seed) return null;

    const sb = await this.getSupabase();
    if (sb) {
      const existing = await this.getProfileByEmail(normalized);
      if (existing) return existing;
      const { data, error } = await sb
        .from('profiles')
        .upsert(seed, { onConflict: 'email' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as UserProfile;
    }

    const state = this.loadLocalState();
    return state.profiles.find((p) => p.email.toLowerCase() === normalized) || null;
  }

  async listProfiles(): Promise<UserProfile[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      return (data || []) as UserProfile[];
    }
    return [...this.loadLocalState().profiles];
  }

  async createProfileWithPassword(
    input: {
      email: string;
      full_name: string;
      role: UserProfile['role'];
      campus_id?: string;
      department?: string;
    },
    passwordHash: string,
    rawPassword?: string
  ): Promise<UserProfile> {
    const normalizedEmail = input.email.toLowerCase().trim();
    let userId: string = crypto.randomUUID();

    const sb = await this.getSupabase();
    if (sb) {
      if (rawPassword) {
        const { data: authData, error: authErr } = await sb.auth.admin.createUser({
          email: normalizedEmail,
          password: rawPassword,
          email_confirm: true,
          user_metadata: {
            full_name: input.full_name.trim(),
            role: input.role,
          },
        });
        if (authErr) {
          const msg = authErr.message || 'Could not create Supabase Auth user.';
          throw new HttpError(msg.toLowerCase().includes('already') ? 409 : 400, msg);
        }
        if (authData.user) {
          userId = authData.user.id;
        }
      }

      const profile: UserProfile = {
        id: userId,
        email: normalizedEmail,
        full_name: input.full_name.trim(),
        role: input.role,
        campus_id: input.campus_id?.trim() || undefined,
        department: input.department?.trim() || undefined,
        is_demo: false,
        created_at: new Date().toISOString(),
      };
      const { data, error } = await sb
        .from('profiles')
        .upsert(profile, { onConflict: 'id' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as UserProfile;
    }

    const profile: UserProfile = {
      id: userId,
      email: normalizedEmail,
      full_name: input.full_name.trim(),
      role: input.role,
      campus_id: input.campus_id?.trim() || undefined,
      department: input.department?.trim() || undefined,
      is_demo: false,
      created_at: new Date().toISOString(),
    };
    const state = this.loadLocalState();
    state.profiles.push(profile);
    state.auth_credentials.push({ user_id: profile.id, password_hash: passwordHash });
    this.saveLocalState();
    return profile;
  }

  async verifySupabasePasswordLogin(email: string, password: string): Promise<UserProfile | null> {
    const sb = await this.getSupabase();
    if (!sb) return null;
    const authClient = createClient(
      config.supabaseUrl,
      config.supabaseAnonKey || config.supabaseServiceRoleKey,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data, error } = await authClient.auth.signInWithPassword({
      email: email.toLowerCase().trim(),
      password,
    });
    if (error || !data.user) return null;
    return await this.getProfileByEmail(email);
  }

  async getPasswordHash(userId: string): Promise<string | null> {
    const state = this.loadLocalState();
    return state.auth_credentials.find((c) => c.user_id === userId)?.password_hash || null;
  }

  async updateProfileRole(userId: string, role: UserProfile['role']): Promise<UserProfile | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('profiles')
        .update({ role, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select()
        .single();
      return data as UserProfile | null;
    }
    const state = this.loadLocalState();
    const user = state.profiles.find((p) => p.id === userId);
    if (!user) return null;
    user.role = role;
    this.saveLocalState();
    return user;
  }

  // --- Image Analysis Cache ---
  async getImageAnalysisByHash(hash: string): Promise<ImageAnalysisRecord | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('item_image_analysis')
        .select('*')
        .eq('image_hash', hash)
        .maybeSingle();
      return data as ImageAnalysisRecord | null;
    }
    const state = this.loadLocalState();
    return state.item_image_analysis.find((a) => a.image_hash === hash) || null;
  }

  async saveImageAnalysis(
    record: Omit<ImageAnalysisRecord, 'id' | 'created_at'>
  ): Promise<ImageAnalysisRecord> {
    const full: ImageAnalysisRecord = {
      ...record,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('item_image_analysis')
        .upsert(full, { onConflict: 'image_hash' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as ImageAnalysisRecord;
    }
    const state = this.loadLocalState();
    const existing = state.item_image_analysis.find((a) => a.image_hash === record.image_hash);
    if (existing) return existing;
    state.item_image_analysis.push(full);
    this.saveLocalState();
    return full;
  }

  // --- Lost Reports ---
  async createLostReport(
    report: Omit<LostReport, 'id' | 'created_at' | 'updated_at' | 'image_analysis'>
  ): Promise<LostReport> {
    const now = new Date().toISOString();
    const full: LostReport = {
      ...report,
      id: crypto.randomUUID(),
      created_at: now,
      updated_at: now,
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { reporter_name: _rn, ...dbRow } = full;
      const { data, error } = await sb
        .from('lost_reports')
        .insert(dbRow)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { ...(data as LostReport), reporter_name: report.reporter_name };
    }
    const state = this.loadLocalState();
    state.lost_reports.unshift(full);
    this.saveLocalState();
    return full;
  }

  async listLostReports(limit?: number, offset = 0): Promise<LostReport[]> {
    const sb = await this.getSupabase();
    if (sb) {
      let query = sb.from('lost_reports').select('*').order('created_at', { ascending: false });
      if (typeof limit === 'number') {
        query = query.range(offset, offset + limit - 1);
      }
      const [{ data }, profiles, analyses] = await Promise.all([
        query,
        this.listProfiles(),
        this.listImageAnalyses(),
      ]);
      const rows = (data || []) as LostReport[];
      const profileMap = new Map(profiles.map((p) => [p.id, p.full_name]));
      const analysisMap = new Map(analyses.map((a) => [a.image_hash, a]));
      return rows.map((r) => ({
        ...r,
        reporter_name: profileMap.get(r.reporter_id) || 'Campus Member',
        image_analysis: r.image_hash ? analysisMap.get(r.image_hash) || null : null,
      }));
    }
    const state = this.loadLocalState();
    const profileMap = new Map(state.profiles.map((p) => [p.id, p.full_name]));
    const analysisMap = new Map(state.item_image_analysis.map((a) => [a.image_hash, a]));
    const slice =
      typeof limit === 'number'
        ? state.lost_reports.slice(offset, offset + limit)
        : state.lost_reports;
    return slice.map((r) => ({
      ...r,
      reporter_name: r.reporter_name || profileMap.get(r.reporter_id) || 'Campus Member',
      image_analysis: r.image_hash ? analysisMap.get(r.image_hash) || null : null,
    }));
  }

  async getLostReportById(id: string): Promise<LostReport | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb.from('lost_reports').select('*').eq('id', id).maybeSingle();
      if (!data) return null;
      const row = data as LostReport;
      const [profile, analysis] = await Promise.all([
        this.getProfileById(row.reporter_id),
        row.image_hash ? this.getImageAnalysisByHash(row.image_hash) : Promise.resolve(null),
      ]);
      return {
        ...row,
        reporter_name: profile?.full_name || 'Campus Member',
        image_analysis: analysis,
      };
    }
    const state = this.loadLocalState();
    const found = state.lost_reports.find((r) => r.id === id);
    if (!found) return null;
    const profile = state.profiles.find((p) => p.id === found.reporter_id);
    const analysis = found.image_hash
      ? state.item_image_analysis.find((a) => a.image_hash === found.image_hash) || null
      : null;
    return {
      ...found,
      reporter_name: found.reporter_name || profile?.full_name || 'Campus Member',
      image_analysis: analysis,
    };
  }

  async updateLostReportStatus(id: string, status: LostReport['status']): Promise<void> {
    const now = new Date().toISOString();
    const sb = await this.getSupabase();
    if (sb) {
      await sb.from('lost_reports').update({ status, updated_at: now }).eq('id', id);
      return;
    }
    const state = this.loadLocalState();
    const r = state.lost_reports.find((item) => item.id === id);
    if (r) {
      r.status = status;
      r.updated_at = now;
      this.saveLocalState();
    }
  }

  // --- Found Reports ---
  async createFoundReport(
    report: Omit<FoundReport, 'id' | 'created_at' | 'updated_at' | 'image_analysis'>
  ): Promise<FoundReport> {
    const now = new Date().toISOString();
    const full: FoundReport = {
      ...report,
      id: crypto.randomUUID(),
      created_at: now,
      updated_at: now,
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { reporter_name: _rn, ...dbRow } = full;
      const { data, error } = await sb
        .from('found_reports')
        .insert(dbRow)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { ...(data as FoundReport), reporter_name: report.reporter_name };
    }
    const state = this.loadLocalState();
    state.found_reports.unshift(full);
    this.saveLocalState();
    return full;
  }

  async listFoundReports(limit?: number, offset = 0): Promise<FoundReport[]> {
    const sb = await this.getSupabase();
    if (sb) {
      let query = sb.from('found_reports').select('*').order('created_at', { ascending: false });
      if (typeof limit === 'number') {
        query = query.range(offset, offset + limit - 1);
      }
      const [{ data }, profiles, analyses] = await Promise.all([
        query,
        this.listProfiles(),
        this.listImageAnalyses(),
      ]);
      const rows = (data || []) as FoundReport[];
      const profileMap = new Map(profiles.map((p) => [p.id, p.full_name]));
      const analysisMap = new Map(analyses.map((a) => [a.image_hash, a]));
      return rows.map((r) => ({
        ...r,
        reporter_name: profileMap.get(r.reporter_id) || 'Campus Member',
        image_analysis: r.image_hash ? analysisMap.get(r.image_hash) || null : null,
      }));
    }
    const state = this.loadLocalState();
    const profileMap = new Map(state.profiles.map((p) => [p.id, p.full_name]));
    const analysisMap = new Map(state.item_image_analysis.map((a) => [a.image_hash, a]));
    const slice =
      typeof limit === 'number'
        ? state.found_reports.slice(offset, offset + limit)
        : state.found_reports;
    return slice.map((r) => ({
      ...r,
      reporter_name: r.reporter_name || profileMap.get(r.reporter_id) || 'Campus Member',
      image_analysis: r.image_hash ? analysisMap.get(r.image_hash) || null : null,
    }));
  }

  async getFoundReportById(id: string): Promise<FoundReport | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb.from('found_reports').select('*').eq('id', id).maybeSingle();
      if (!data) return null;
      const row = data as FoundReport;
      const [profile, analysis] = await Promise.all([
        this.getProfileById(row.reporter_id),
        row.image_hash ? this.getImageAnalysisByHash(row.image_hash) : Promise.resolve(null),
      ]);
      return {
        ...row,
        reporter_name: profile?.full_name || 'Campus Member',
        image_analysis: analysis,
      };
    }
    const state = this.loadLocalState();
    const found = state.found_reports.find((r) => r.id === id);
    if (!found) return null;
    const profile = state.profiles.find((p) => p.id === found.reporter_id);
    const analysis = found.image_hash
      ? state.item_image_analysis.find((a) => a.image_hash === found.image_hash) || null
      : null;
    return {
      ...found,
      reporter_name: found.reporter_name || profile?.full_name || 'Campus Member',
      image_analysis: analysis,
    };
  }

  async updateFoundReportStatus(id: string, status: FoundReport['status']): Promise<void> {
    const now = new Date().toISOString();
    const sb = await this.getSupabase();
    if (sb) {
      await sb.from('found_reports').update({ status, updated_at: now }).eq('id', id);
      return;
    }
    const state = this.loadLocalState();
    const r = state.found_reports.find((item) => item.id === id);
    if (r) {
      r.status = status;
      r.updated_at = now;
      this.saveLocalState();
    }
  }

  private async listImageAnalyses(): Promise<ImageAnalysisRecord[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb.from('item_image_analysis').select('*');
      return (data || []) as ImageAnalysisRecord[];
    }
    return this.loadLocalState().item_image_analysis;
  }

  // --- Potential Matches ---
  async upsertMatch(
    match: Omit<PotentialMatch, 'id' | 'created_at' | 'updated_at'>
  ): Promise<PotentialMatch> {
    const now = new Date().toISOString();
    const sb = await this.getSupabase();
    if (sb) {
      const payload = {
        ...match,
        id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
      };
      const { data, error } = await sb
        .from('potential_matches')
        .upsert(payload, { onConflict: 'lost_report_id,found_report_id' })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as PotentialMatch;
    }
    const state = this.loadLocalState();
    const existing = state.potential_matches.find(
      (m) =>
        m.lost_report_id === match.lost_report_id && m.found_report_id === match.found_report_id
    );
    if (existing) {
      Object.assign(existing, match, { updated_at: now });
      this.saveLocalState();
      return existing;
    }
    const created: PotentialMatch = {
      ...match,
      id: crypto.randomUUID(),
      created_at: now,
      updated_at: now,
    };
    state.potential_matches.unshift(created);
    this.saveLocalState();
    return created;
  }

  async listMatches(limit?: number, offset = 0): Promise<PotentialMatch[]> {
    const sb = await this.getSupabase();
    if (sb) {
      let query = sb
        .from('potential_matches')
        .select('*')
        .order('match_score', { ascending: false });
      if (typeof limit === 'number') {
        query = query.range(offset, offset + limit - 1);
      }
      const { data } = await query;
      return (data || []) as PotentialMatch[];
    }
    const sorted = [...this.loadLocalState().potential_matches].sort(
      (a, b) => b.match_score - a.match_score
    );
    return typeof limit === 'number' ? sorted.slice(offset, offset + limit) : sorted;
  }

  async getMatchById(id: string): Promise<PotentialMatch | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb.from('potential_matches').select('*').eq('id', id).maybeSingle();
      return (data as PotentialMatch | null) || null;
    }
    return this.loadLocalState().potential_matches.find((m) => m.id === id) || null;
  }

  async updateMatchStatus(id: string, status: PotentialMatch['status']): Promise<void> {
    const now = new Date().toISOString();
    const sb = await this.getSupabase();
    if (sb) {
      await sb.from('potential_matches').update({ status, updated_at: now }).eq('id', id);
      return;
    }
    const state = this.loadLocalState();
    const m = state.potential_matches.find((item) => item.id === id);
    if (m) {
      m.status = status;
      m.updated_at = now;
      this.saveLocalState();
    }
  }

  // --- Verification Sessions, Questions, Answers ---
  async createVerificationSession(input: {
    match_id: string;
    claimant_id: string;
    questions: Array<{ question_order: number; question_text: string; expected_answer_summary: string }>;
    is_demo?: boolean;
  }): Promise<VerificationSessionPublic> {
    const now = new Date().toISOString();
    const sessionRow: StoredVerificationSessionRow = {
      id: crypto.randomUUID(),
      match_id: input.match_id,
      claimant_id: input.claimant_id,
      status: 'awaiting_answers',
      ai_evaluation_verdict: 'pending',
      ai_confidence: 0,
      ai_summary: 'Private ownership questions generated; awaiting claimant submission.',
      reviewed_by: null,
      reviewer_notes: '',
      is_demo: Boolean(input.is_demo),
      created_at: now,
      updated_at: now,
    };

    const questionRows: VerificationQuestionInternal[] = input.questions.map((q) => ({
      id: crypto.randomUUID(),
      session_id: sessionRow.id,
      question_order: q.question_order,
      question_text: q.question_text,
      expected_answer_summary: q.expected_answer_summary,
    }));

    const sb = await this.getSupabase();
    if (sb) {
      const { error: sErr } = await sb.from('verification_sessions').insert(sessionRow);
      if (sErr) throw new Error(sErr.message);
      const { error: qErr } = await sb.from('verification_questions').insert(questionRows);
      if (qErr) throw new Error(qErr.message);
    } else {
      const state = this.loadLocalState();
      state.verification_sessions.unshift(sessionRow);
      state.verification_questions.push(...questionRows);
      this.saveLocalState();
    }

    return {
      ...sessionRow,
      questions: questionRows.map(({ expected_answer_summary: _exp, ...pub }) => pub),
      answers: [],
    };
  }

  async getVerificationSessionByMatchId(matchId: string): Promise<VerificationSessionPublic | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('verification_sessions')
        .select('*')
        .eq('match_id', matchId)
        .maybeSingle();
      if (!data) return null;
      return this.hydrateVerificationSession(sb, data as StoredVerificationSessionRow);
    }
    const sessions = await this.listVerificationSessions();
    return sessions.find((s) => s.match_id === matchId) || null;
  }

  async getVerificationSessionById(sessionId: string): Promise<VerificationSessionPublic | null> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('verification_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();
      if (!data) return null;
      return this.hydrateVerificationSession(sb, data as StoredVerificationSessionRow);
    }
    const sessions = await this.listVerificationSessions();
    return sessions.find((s) => s.id === sessionId) || null;
  }

  private async hydrateVerificationSession(
    sb: SupabaseClient,
    row: StoredVerificationSessionRow
  ): Promise<VerificationSessionPublic> {
    const [{ data: questions }, { data: answers }, profile] = await Promise.all([
      sb
        .from('verification_questions')
        .select('id, session_id, question_order, question_text')
        .eq('session_id', row.id)
        .order('question_order', { ascending: true }),
      sb.from('verification_answers').select('*').eq('session_id', row.id),
      this.getProfileById(row.claimant_id),
    ]);
    return {
      ...row,
      claimant_name: profile?.full_name || 'Campus Member',
      questions: (questions || []) as VerificationSessionPublic['questions'],
      answers: (answers || []) as VerificationAnswerRecord[],
    };
  }

  async getVerificationQuestionsInternal(sessionId: string): Promise<VerificationQuestionInternal[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('verification_questions')
        .select('*')
        .eq('session_id', sessionId)
        .order('question_order', { ascending: true });
      return (data || []) as VerificationQuestionInternal[];
    }
    return this.loadLocalState()
      .verification_questions.filter((q) => q.session_id === sessionId)
      .sort((a, b) => a.question_order - b.question_order);
  }

  async listVerificationSessions(): Promise<VerificationSessionPublic[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const [{ data: sessions }, { data: questions }, { data: answers }, profiles] =
        await Promise.all([
          sb.from('verification_sessions').select('*').order('created_at', { ascending: false }),
          sb.from('verification_questions').select('id, session_id, question_order, question_text'),
          sb.from('verification_answers').select('*'),
          this.listProfiles(),
        ]);

      const profileMap = new Map(profiles.map((p) => [p.id, p.full_name]));
      const questionsBySession = new Map<string, VerificationSessionPublic['questions']>();
      for (const q of (questions || []) as VerificationSessionPublic['questions']) {
        const list = questionsBySession.get(q.session_id) || [];
        list.push(q);
        questionsBySession.set(q.session_id, list);
      }
      const answersBySession = new Map<string, VerificationAnswerRecord[]>();
      for (const a of (answers || []) as VerificationAnswerRecord[]) {
        const list = answersBySession.get(a.session_id) || [];
        list.push(a);
        answersBySession.set(a.session_id, list);
      }

      return ((sessions || []) as StoredVerificationSessionRow[]).map((s) => ({
        ...s,
        claimant_name: profileMap.get(s.claimant_id) || 'Campus Member',
        questions: (questionsBySession.get(s.id) || []).sort(
          (a, b) => a.question_order - b.question_order
        ),
        answers: answersBySession.get(s.id) || [],
      }));
    }

    const state = this.loadLocalState();
    const profileMap = new Map(state.profiles.map((p) => [p.id, p.full_name]));
    const questionsBySession = new Map<string, VerificationSessionPublic['questions']>();
    for (const q of state.verification_questions) {
      const { expected_answer_summary: _exp, ...pub } = q;
      const list = questionsBySession.get(q.session_id) || [];
      list.push(pub);
      questionsBySession.set(q.session_id, list);
    }
    const answersBySession = new Map<string, VerificationAnswerRecord[]>();
    for (const a of state.verification_answers) {
      const list = answersBySession.get(a.session_id) || [];
      list.push(a);
      answersBySession.set(a.session_id, list);
    }

    return state.verification_sessions.map((s) => ({
      ...s,
      claimant_name: profileMap.get(s.claimant_id) || 'Campus Member',
      questions: (questionsBySession.get(s.id) || []).sort(
        (a, b) => a.question_order - b.question_order
      ),
      answers: answersBySession.get(s.id) || [],
    }));
  }

  async saveVerificationAnswersAndEvaluation(input: {
    session_id: string;
    answers: Array<Omit<VerificationAnswerRecord, 'id' | 'submitted_at'>>;
    status: VerificationSessionPublic['status'];
    ai_evaluation_verdict: VerificationSessionPublic['ai_evaluation_verdict'];
    ai_confidence: number;
    ai_summary: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    const answerRows: VerificationAnswerRecord[] = input.answers.map((a) => ({
      ...a,
      id: crypto.randomUUID(),
      submitted_at: now,
    }));

    const sb = await this.getSupabase();
    if (sb) {
      await sb.from('verification_answers').insert(answerRows);
      await sb
        .from('verification_sessions')
        .update({
          status: input.status,
          ai_evaluation_verdict: input.ai_evaluation_verdict,
          ai_confidence: input.ai_confidence,
          ai_summary: input.ai_summary,
          updated_at: now,
        })
        .eq('id', input.session_id);
      return;
    }

    const state = this.loadLocalState();
    state.verification_answers.push(...answerRows);
    const session = state.verification_sessions.find((s) => s.id === input.session_id);
    if (session) {
      session.status = input.status;
      session.ai_evaluation_verdict = input.ai_evaluation_verdict;
      session.ai_confidence = input.ai_confidence;
      session.ai_summary = input.ai_summary;
      session.updated_at = now;
    }
    this.saveLocalState();
  }

  async reviewVerificationSession(input: {
    session_id: string;
    status: VerificationSessionPublic['status'];
    reviewed_by: string;
    reviewer_notes: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    const sb = await this.getSupabase();
    if (sb) {
      await sb
        .from('verification_sessions')
        .update({
          status: input.status,
          reviewed_by: input.reviewed_by,
          reviewer_notes: input.reviewer_notes,
          updated_at: now,
        })
        .eq('id', input.session_id);
      return;
    }
    const state = this.loadLocalState();
    const session = state.verification_sessions.find((s) => s.id === input.session_id);
    if (session) {
      session.status = input.status;
      session.reviewed_by = input.reviewed_by;
      session.reviewer_notes = input.reviewer_notes;
      session.updated_at = now;
      this.saveLocalState();
    }
  }

  // --- Notifications ---
  async createNotification(
    notif: Omit<NotificationRecord, 'id' | 'created_at' | 'is_read'>
  ): Promise<NotificationRecord> {
    const full: NotificationRecord = {
      ...notif,
      id: crypto.randomUUID(),
      is_read: false,
      created_at: new Date().toISOString(),
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('notifications')
        .insert(full)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as NotificationRecord;
    }
    const state = this.loadLocalState();
    state.notifications.unshift(full);
    this.saveLocalState();
    return full;
  }

  async listNotificationsForUser(userId: string): Promise<NotificationRecord[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      return (data || []) as NotificationRecord[];
    }
    return this.loadLocalState().notifications.filter((n) => n.user_id === userId);
  }

  async markNotificationRead(id: string, userId: string): Promise<void> {
    const sb = await this.getSupabase();
    if (sb) {
      await sb
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id)
        .eq('user_id', userId);
      return;
    }
    const state = this.loadLocalState();
    const n = state.notifications.find((item) => item.id === id && item.user_id === userId);
    if (n) {
      n.is_read = true;
      this.saveLocalState();
    }
  }

  async markAllNotificationsRead(userId: string): Promise<void> {
    const sb = await this.getSupabase();
    if (sb) {
      await sb.from('notifications').update({ is_read: true }).eq('user_id', userId);
      return;
    }
    const state = this.loadLocalState();
    for (const n of state.notifications) {
      if (n.user_id === userId) n.is_read = true;
    }
    this.saveLocalState();
  }

  // --- Recovery Records ---
  async createRecoveryRecord(
    rec: Omit<RecoveryRecord, 'id' | 'recovered_at'>
  ): Promise<RecoveryRecord> {
    const full: RecoveryRecord = {
      ...rec,
      id: crypto.randomUUID(),
      recovered_at: new Date().toISOString(),
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('recovery_records')
        .insert(full)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as RecoveryRecord;
    }
    const state = this.loadLocalState();
    state.recovery_records.unshift(full);
    this.saveLocalState();
    return full;
  }

  async listRecoveryRecords(): Promise<RecoveryRecord[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('recovery_records')
        .select('*')
        .order('recovered_at', { ascending: false });
      return (data || []) as RecoveryRecord[];
    }
    return [...this.loadLocalState().recovery_records];
  }

  // --- Agent Execution Logs ---
  async logAgentExecution(
    entry: Omit<AgentExecutionLog, 'id' | 'created_at'>
  ): Promise<AgentExecutionLog> {
    const full: AgentExecutionLog = {
      ...entry,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };
    const sb = await this.getSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('agent_execution_logs')
        .insert(full)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as AgentExecutionLog;
    }
    const state = this.loadLocalState();
    state.agent_execution_logs.unshift(full);
    if (state.agent_execution_logs.length > 250) {
      state.agent_execution_logs = state.agent_execution_logs.slice(0, 250);
    }
    this.saveLocalState();
    return full;
  }

  async listAgentLogs(limit = 40): Promise<AgentExecutionLog[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('agent_execution_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      return (data || []) as AgentExecutionLog[];
    }
    return this.loadLocalState().agent_execution_logs.slice(0, limit);
  }

  // --- Stats ---
  async getStats(): Promise<PlatformStats> {
    const [lost, found, matches, sessions, recovered] = await Promise.all([
      this.listLostReports(),
      this.listFoundReports(),
      this.listMatches(),
      this.listVerificationSessions(),
      this.listRecoveryRecords(),
    ]);

    const pendingVerification = sessions.filter(
      (s) => s.status === 'awaiting_answers' || s.status === 'under_review'
    ).length;
    const disputes = sessions.filter((s) => s.status === 'flagged_dispute').length;
    const totalReports = lost.length + found.length;
    const recoveredLostCount = lost.filter((l) => l.status === 'recovered').length;
    const recoveredCount = Math.max(recovered.length, recoveredLostCount);
    const recoveryRate =
      lost.length > 0 ? Math.min(100, Math.round((recoveredCount / lost.length) * 100)) : 0;

    return {
      total_lost: lost.length,
      total_found: found.length,
      potential_matches: matches.length,
      recovered_items: recoveredCount,
      pending_verification: pendingVerification,
      disputes,
      recovery_rate_percent: totalReports > 0 ? recoveryRate : 0,
    };
  }
}

export const db = new DatabaseStore();
