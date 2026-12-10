-- The Lost & Found Detective: Row Level Security (RLS) & Storage Policies
-- Ensures private verification details are never exposed to unauthorized users.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.found_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_image_analysis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.potential_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recovery_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_execution_logs ENABLE ROW LEVEL SECURITY;

-- Helper function to check admin/staff role
CREATE OR REPLACE FUNCTION public.is_staff_or_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('staff', 'admin')
  );
$$ LANGUAGE sql SECURITY DEFINER;

-- Profiles: users read own profile or basic public names; admins read all
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_staff_or_admin());

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Public safe view for lost reports (excludes private_verification_details)
CREATE OR REPLACE VIEW public.public_lost_reports AS
SELECT
  id, reporter_id, item_name, category, description, image_url,
  lost_at, location, primary_color, brand, distinctive_features,
  status, is_demo, created_at, updated_at
FROM public.lost_reports;

-- Lost reports: only owner or staff/admin can read raw table containing private_verification_details
CREATE POLICY "lost_reports_select_owner_or_staff" ON public.lost_reports
  FOR SELECT USING (auth.uid() = reporter_id OR public.is_staff_or_admin());

CREATE POLICY "lost_reports_insert_auth" ON public.lost_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "lost_reports_update_owner_or_staff" ON public.lost_reports
  FOR UPDATE USING (auth.uid() = reporter_id OR public.is_staff_or_admin());

-- Found reports: authenticated & public browse can view non-confidential found items
CREATE POLICY "found_reports_select_all" ON public.found_reports
  FOR SELECT USING (true);

CREATE POLICY "found_reports_insert_auth" ON public.found_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "found_reports_update_owner_or_staff" ON public.found_reports
  FOR UPDATE USING (auth.uid() = reporter_id OR public.is_staff_or_admin());

-- Image analysis cache: readable by authenticated users
CREATE POLICY "image_analysis_select_all" ON public.item_image_analysis
  FOR SELECT USING (true);

-- Potential matches: visible to involved reporters and staff/admin
CREATE POLICY "potential_matches_select_involved" ON public.potential_matches
  FOR SELECT USING (
    public.is_staff_or_admin()
    OR EXISTS (SELECT 1 FROM public.lost_reports lr WHERE lr.id = lost_report_id AND lr.reporter_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.found_reports fr WHERE fr.id = found_report_id AND fr.reporter_id = auth.uid())
  );

-- Verification sessions: visible only to claimant, lost item owner, or staff/admin
CREATE POLICY "verification_sessions_select_authorized" ON public.verification_sessions
  FOR SELECT USING (
    auth.uid() = claimant_id
    OR public.is_staff_or_admin()
  );

-- Verification questions: expected_answer_summary should only be queried via service_role on backend
CREATE POLICY "verification_questions_select_staff_only" ON public.verification_questions
  FOR SELECT USING (public.is_staff_or_admin());

-- Verification answers: visible to claimant or staff/admin
CREATE POLICY "verification_answers_select_authorized" ON public.verification_answers
  FOR SELECT USING (
    public.is_staff_or_admin()
    OR EXISTS (
      SELECT 1 FROM public.verification_sessions vs
      WHERE vs.id = session_id AND vs.claimant_id = auth.uid()
    )
  );

-- Notifications: strictly own user
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE USING (auth.uid() = user_id);

-- Recovery records: involved parties or staff/admin
CREATE POLICY "recovery_records_select_authorized" ON public.recovery_records
  FOR SELECT USING (
    auth.uid() = owner_id OR auth.uid() = finder_id OR public.is_staff_or_admin()
  );

-- Agent logs: staff/admin or authenticated read-only
CREATE POLICY "agent_logs_select_auth" ON public.agent_execution_logs
  FOR SELECT USING (auth.role() = 'authenticated');

-- Supabase Storage bucket for uploaded item photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'item-images',
  'item-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "item_images_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'item-images');

CREATE POLICY "item_images_auth_upload" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'item-images' AND auth.role() = 'authenticated');
