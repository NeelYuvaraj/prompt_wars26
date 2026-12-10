-- The Lost & Found Detective: Initial PostgreSQL / Supabase Schema
-- Covers all 11 core tables with UUID PKs, FKs, constraints, timestamps, and indexes.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. User Profiles (linked to auth.users in Supabase)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'staff', 'admin')),
  campus_id TEXT,
  department TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Lost Item Reports
-- Note: private_verification_details is strictly confidential and protected by RLS/API projection.
CREATE TABLE IF NOT EXISTS public.lost_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  image_hash TEXT,
  lost_at TIMESTAMPTZ NOT NULL,
  location TEXT NOT NULL,
  primary_color TEXT NOT NULL,
  brand TEXT DEFAULT '',
  distinctive_features TEXT NOT NULL DEFAULT '',
  private_verification_details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'verifying', 'recovered', 'closed')),
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lost_reports_reporter ON public.lost_reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_lost_reports_status ON public.lost_reports(status);
CREATE INDEX IF NOT EXISTS idx_lost_reports_category ON public.lost_reports(category);
CREATE INDEX IF NOT EXISTS idx_lost_reports_lost_at ON public.lost_reports(lost_at DESC);

-- 3. Found Item Reports
CREATE TABLE IF NOT EXISTS public.found_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  image_hash TEXT,
  found_at TIMESTAMPTZ NOT NULL,
  location TEXT NOT NULL,
  primary_color TEXT NOT NULL DEFAULT '',
  brand TEXT DEFAULT '',
  visible_characteristics TEXT NOT NULL DEFAULT '',
  storage_location TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'verifying', 'recovered', 'closed')),
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_found_reports_reporter ON public.found_reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_found_reports_status ON public.found_reports(status);
CREATE INDEX IF NOT EXISTS idx_found_reports_category ON public.found_reports(category);
CREATE INDEX IF NOT EXISTS idx_found_reports_found_at ON public.found_reports(found_at DESC);

-- 4. Image Intelligence Analysis Cache (reused by image_hash so images are analysed once)
CREATE TABLE IF NOT EXISTS public.item_image_analysis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  image_hash TEXT NOT NULL UNIQUE,
  image_url TEXT NOT NULL,
  object_type TEXT NOT NULL,
  category TEXT NOT NULL,
  primary_color TEXT NOT NULL,
  secondary_color TEXT DEFAULT '',
  brand_markings TEXT DEFAULT '',
  shape TEXT NOT NULL DEFAULT '',
  visible_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  distinctive_characteristics JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_mode TEXT NOT NULL DEFAULT 'gemini' CHECK (ai_mode IN ('gemini', 'demo-mock')),
  model_used TEXT NOT NULL,
  raw_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_image_analysis_hash ON public.item_image_analysis(image_hash);

-- 5. Potential Matches
CREATE TABLE IF NOT EXISTS public.potential_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lost_report_id UUID NOT NULL REFERENCES public.lost_reports(id) ON DELETE CASCADE,
  found_report_id UUID NOT NULL REFERENCES public.found_reports(id) ON DELETE CASCADE,
  match_score NUMERIC(5, 4) NOT NULL CHECK (match_score >= 0 AND match_score <= 1),
  image_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
  description_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
  category_features_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
  location_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
  time_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
  matching_attributes JSONB NOT NULL DEFAULT '[]'::jsonb,
  conflicting_attributes JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verifying', 'verified', 'disputed', 'rejected', 'recovered')),
  ai_mode TEXT NOT NULL DEFAULT 'deterministic' CHECK (ai_mode IN ('gemini', 'deterministic', 'demo-mock')),
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lost_report_id, found_report_id)
);

CREATE INDEX IF NOT EXISTS idx_potential_matches_lost ON public.potential_matches(lost_report_id);
CREATE INDEX IF NOT EXISTS idx_potential_matches_found ON public.potential_matches(found_report_id);
CREATE INDEX IF NOT EXISTS idx_potential_matches_score ON public.potential_matches(match_score DESC);

-- 6. Verification Sessions
CREATE TABLE IF NOT EXISTS public.verification_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.potential_matches(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'awaiting_answers' CHECK (status IN ('awaiting_answers', 'under_review', 'approved', 'flagged_dispute', 'rejected')),
  ai_evaluation_verdict TEXT DEFAULT 'pending' CHECK (ai_evaluation_verdict IN ('pending', 'high_confidence', 'uncertain', 'mismatch', 'suspicious')),
  ai_confidence NUMERIC(5, 4) DEFAULT 0,
  ai_summary TEXT DEFAULT '',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewer_notes TEXT DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_verification_sessions_match ON public.verification_sessions(match_id);
CREATE INDEX IF NOT EXISTS idx_verification_sessions_claimant ON public.verification_sessions(claimant_id);
CREATE INDEX IF NOT EXISTS idx_verification_sessions_status ON public.verification_sessions(status);

-- 7. Verification Questions (expected_answer is strictly server/admin only!)
CREATE TABLE IF NOT EXISTS public.verification_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  question_order INT NOT NULL DEFAULT 1,
  question_text TEXT NOT NULL,
  expected_answer_summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_questions_session ON public.verification_questions(session_id);

-- 8. Verification Answers
CREATE TABLE IF NOT EXISTS public.verification_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.verification_questions(id) ON DELETE CASCADE,
  answer_text TEXT NOT NULL,
  is_match BOOLEAN,
  confidence NUMERIC(5, 4) DEFAULT 0,
  evaluation_note TEXT DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_answers_session ON public.verification_answers(session_id);

-- 9. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('potential_match', 'verification_request', 'verification_result', 'recovery_confirmed', 'status_changed')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_match_id UUID REFERENCES public.potential_matches(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications(user_id, is_read, created_at DESC);

-- 10. Recovery Records
CREATE TABLE IF NOT EXISTS public.recovery_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL UNIQUE REFERENCES public.potential_matches(id) ON DELETE CASCADE,
  lost_report_id UUID NOT NULL REFERENCES public.lost_reports(id) ON DELETE CASCADE,
  found_report_id UUID NOT NULL REFERENCES public.found_reports(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finder_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  authorized_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  handover_notes TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT false,
  recovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recovery_records_owner ON public.recovery_records(owner_id);
CREATE INDEX IF NOT EXISTS idx_recovery_records_finder ON public.recovery_records(finder_id);
CREATE INDEX IF NOT EXISTS idx_recovery_records_recovered_at ON public.recovery_records(recovered_at DESC);

-- 11. Agent Execution Logs
CREATE TABLE IF NOT EXISTS public.agent_execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_name TEXT NOT NULL CHECK (agent_name IN ('Image Agent', 'Matching Agent', 'Verification Agent', 'Notification Agent', 'Orchestrator')),
  task_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'skipped')),
  result_summary TEXT NOT NULL,
  duration_ms INT NOT NULL DEFAULT 0,
  related_report_id UUID,
  related_match_id UUID,
  ai_mode TEXT NOT NULL DEFAULT 'deterministic',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_logs_created ON public.agent_execution_logs(created_at DESC);

-- Triggers: Keep updated_at timestamps accurate automatically
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_lost_reports_updated_at ON public.lost_reports;
CREATE TRIGGER trg_lost_reports_updated_at
  BEFORE UPDATE ON public.lost_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_found_reports_updated_at ON public.found_reports;
CREATE TRIGGER trg_found_reports_updated_at
  BEFORE UPDATE ON public.found_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_potential_matches_updated_at ON public.potential_matches;
CREATE TRIGGER trg_potential_matches_updated_at
  BEFORE UPDATE ON public.potential_matches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_verification_sessions_updated_at ON public.verification_sessions;
CREATE TRIGGER trg_verification_sessions_updated_at
  BEFORE UPDATE ON public.verification_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Sync Supabase Auth signups to public.profiles (never auto-grant admin role)
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  requested_role TEXT;
  safe_role TEXT;
BEGIN
  requested_role := COALESCE(NEW.raw_user_meta_data ->> 'role', 'student');
  safe_role := CASE WHEN requested_role = 'staff' THEN 'staff' ELSE 'student' END;

  INSERT INTO public.profiles (id, email, full_name, role, is_demo)
  VALUES (
    NEW.id,
    LOWER(COALESCE(NEW.email, '')),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), SPLIT_PART(COALESCE(NEW.email, 'User'), '@', 1)),
    safe_role,
    false
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
