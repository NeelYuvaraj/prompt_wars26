import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config, hasSupabaseConfig } from './config.ts';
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_FILE = path.resolve(DATA_DIR, 'detective-db.json');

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

class DatabaseStore {
  private supabase: SupabaseClient | null = null;
  private localState: LocalDatabaseState | null = null;
  private supabaseSchemaReady: boolean | null = null;
  private lastSchemaCheckAt = 0;
  private loggedSchemaWarning = false;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

    if (hasSupabaseConfig()) {
      this.supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    } else {
      this.loadLocalState();
    }
  }

  async isSupabaseReady(): Promise<boolean> {
    if (!this.supabase) return false;
    if (this.supabaseSchemaReady === true) return true;
    if (this.supabaseSchemaReady === false && Date.now() - this.lastSchemaCheckAt < 15_000) {
      return false;
    }

    try {
      const { error } = await this.supabase.from('profiles').select('id').limit(1);
      if (!error) {
        this.supabaseSchemaReady = true;
        return true;
      }
      const msg = error.message || '';
      const code = (error as { code?: string }).code || '';
      if (
        code === 'PGRST205' ||
        code === '42P01' ||
        msg.includes('Could not find the table') ||
        msg.includes('does not exist')
      ) {
        this.supabaseSchemaReady = false;
        this.lastSchemaCheckAt = Date.now();
        if (!this.loggedSchemaWarning) {
          this.loggedSchemaWarning = true;
          console.warn(
            '[DatabaseStore] Supabase schema tables not found yet (public.profiles missing). Using Local Demo Database until supabase/migrations/001_initial_schema.sql is applied.'
          );
        }
        this.loadLocalState();
        return false;
      }
      this.supabaseSchemaReady = false;
      this.lastSchemaCheckAt = Date.now();
      this.loadLocalState();
      return false;
    } catch {
      this.supabaseSchemaReady = false;
      this.lastSchemaCheckAt = Date.now();
      this.loadLocalState();
      return false;
    }
  }

  isSupabaseSchemaMissing(): boolean {
    return Boolean(this.supabase) && this.supabaseSchemaReady === false;
  }

  private async getSupabase(): Promise<SupabaseClient | null> {
    return (await this.isSupabaseReady()) ? this.supabase : null;
  }

  private loadLocalState(): LocalDatabaseState {
    if (this.localState) return this.localState;
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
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
    fs.writeFileSync(DB_FILE, JSON.stringify(this.localState, null, 2), 'utf8');
  }

  getUploadsDir(): string {
    return UPLOADS_DIR;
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
      // Fall through cleanly to local upload directory if bucket policy rejects upload
    }

    const safeName = `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const fullPath = path.resolve(UPLOADS_DIR, safeName);
    if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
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
        if (!authErr && authData.user) {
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
        .insert(profile)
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

  async listLostReports(): Promise<LostReport[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('lost_reports')
        .select('*')
        .order('created_at', { ascending: false });
      const rows = (data || []) as LostReport[];
      const profiles = await this.listProfiles();
      const analyses = await this.listImageAnalyses();
      return rows.map((r) => ({
        ...r,
        reporter_name: profiles.find((p) => p.id === r.reporter_id)?.full_name || 'Campus Member',
        image_analysis: r.image_hash
          ? analyses.find((a) => a.image_hash === r.image_hash) || null
          : null,
      }));
    }
    const state = this.loadLocalState();
    return state.lost_reports.map((r) => ({
      ...r,
      reporter_name:
        r.reporter_name ||
        state.profiles.find((p) => p.id === r.reporter_id)?.full_name ||
        'Campus Member',
      image_analysis: r.image_hash
        ? state.item_image_analysis.find((a) => a.image_hash === r.image_hash) || null
        : null,
    }));
  }

  async getLostReportById(id: string): Promise<LostReport | null> {
    const all = await this.listLostReports();
    return all.find((r) => r.id === id) || null;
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

  async listFoundReports(): Promise<FoundReport[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('found_reports')
        .select('*')
        .order('created_at', { ascending: false });
      const rows = (data || []) as FoundReport[];
      const profiles = await this.listProfiles();
      const analyses = await this.listImageAnalyses();
      return rows.map((r) => ({
        ...r,
        reporter_name: profiles.find((p) => p.id === r.reporter_id)?.full_name || 'Campus Member',
        image_analysis: r.image_hash
          ? analyses.find((a) => a.image_hash === r.image_hash) || null
          : null,
      }));
    }
    const state = this.loadLocalState();
    return state.found_reports.map((r) => ({
      ...r,
      reporter_name:
        r.reporter_name ||
        state.profiles.find((p) => p.id === r.reporter_id)?.full_name ||
        'Campus Member',
      image_analysis: r.image_hash
        ? state.item_image_analysis.find((a) => a.image_hash === r.image_hash) || null
        : null,
    }));
  }

  async getFoundReportById(id: string): Promise<FoundReport | null> {
    const all = await this.listFoundReports();
    return all.find((r) => r.id === id) || null;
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

  async listMatches(): Promise<PotentialMatch[]> {
    const sb = await this.getSupabase();
    if (sb) {
      const { data } = await sb
        .from('potential_matches')
        .select('*')
        .order('match_score', { ascending: false });
      return (data || []) as PotentialMatch[];
    }
    return [...this.loadLocalState().potential_matches].sort(
      (a, b) => b.match_score - a.match_score
    );
  }

  async getMatchById(id: string): Promise<PotentialMatch | null> {
    const list = await this.listMatches();
    return list.find((m) => m.id === id) || null;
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
    const sessions = await this.listVerificationSessions();
    return sessions.find((s) => s.match_id === matchId) || null;
  }

  async getVerificationSessionById(sessionId: string): Promise<VerificationSessionPublic | null> {
    const sessions = await this.listVerificationSessions();
    return sessions.find((s) => s.id === sessionId) || null;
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

      return ((sessions || []) as StoredVerificationSessionRow[]).map((s) => ({
        ...s,
        claimant_name: profiles.find((p) => p.id === s.claimant_id)?.full_name || 'Campus Member',
        questions: ((questions || []) as VerificationSessionPublic['questions'])
          .filter((q) => q.session_id === s.id)
          .sort((a, b) => a.question_order - b.question_order),
        answers: ((answers || []) as VerificationAnswerRecord[]).filter(
          (a) => a.session_id === s.id
        ),
      }));
    }

    const state = this.loadLocalState();
    return state.verification_sessions.map((s) => ({
      ...s,
      claimant_name:
        state.profiles.find((p) => p.id === s.claimant_id)?.full_name || 'Campus Member',
      questions: state.verification_questions
        .filter((q) => q.session_id === s.id)
        .sort((a, b) => a.question_order - b.question_order)
        .map(({ expected_answer_summary: _exp, ...pub }) => pub),
      answers: state.verification_answers.filter((a) => a.session_id === s.id),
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
