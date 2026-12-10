export type UserRole = 'student' | 'staff' | 'admin';

export type ReportStatus = 'open' | 'matched' | 'verifying' | 'recovered' | 'closed';

export type MatchStatus = 'pending' | 'verifying' | 'verified' | 'disputed' | 'rejected' | 'recovered';

export type VerificationSessionStatus =
  | 'awaiting_answers'
  | 'under_review'
  | 'approved'
  | 'flagged_dispute'
  | 'rejected';

export type AgentName =
  | 'Image Agent'
  | 'Matching Agent'
  | 'Verification Agent'
  | 'Notification Agent'
  | 'Orchestrator';

export type ItemCategory =
  | 'Bags & Backpacks'
  | 'Electronics'
  | 'Keys & Access Cards'
  | 'Wallets & IDs'
  | 'Bottles & Accessories'
  | 'Books & Notebooks'
  | 'Clothing'
  | 'Other';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Bags & Backpacks',
  'Electronics',
  'Keys & Access Cards',
  'Wallets & IDs',
  'Bottles & Accessories',
  'Books & Notebooks',
  'Clothing',
  'Other',
];

export const CAMPUS_LOCATIONS: string[] = [
  'Science Library',
  'Engineering Hall',
  'Student Union',
  'Main Quad',
  'North Dining Commons',
  'Athletic Center',
  'Arts & Design Studio',
  'Central Transit Plaza',
];

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  campus_id?: string;
  department?: string;
  is_demo: boolean;
  created_at: string;
}

export interface ImageAnalysisRecord {
  id: string;
  image_hash: string;
  image_url: string;
  object_type: string;
  category: string;
  primary_color: string;
  secondary_color: string;
  brand_markings: string;
  shape: string;
  visible_features: string[];
  distinctive_characteristics: string[];
  ai_mode: 'gemini' | 'demo-mock';
  model_used: string;
  created_at: string;
}

export interface LostReport {
  id: string;
  reporter_id: string;
  reporter_name?: string;
  item_name: string;
  category: ItemCategory | string;
  description: string;
  image_url: string | null;
  image_hash: string | null;
  lost_at: string;
  location: string;
  primary_color: string;
  brand: string;
  distinctive_features: string;
  /** Confidential field — NEVER returned on public browse/finder responses */
  private_verification_details?: string;
  status: ReportStatus;
  image_analysis?: ImageAnalysisRecord | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface FoundReport {
  id: string;
  reporter_id: string;
  reporter_name?: string;
  item_name: string;
  category: ItemCategory | string;
  description: string;
  image_url: string | null;
  image_hash: string | null;
  found_at: string;
  location: string;
  primary_color: string;
  brand: string;
  visible_characteristics: string;
  storage_location: string;
  status: ReportStatus;
  image_analysis?: ImageAnalysisRecord | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface PotentialMatch {
  id: string;
  lost_report_id: string;
  found_report_id: string;
  match_score: number;
  image_score: number;
  description_score: number;
  category_features_score: number;
  location_score: number;
  time_score: number;
  matching_attributes: string[];
  conflicting_attributes: string[];
  explanation: string;
  recommended_action: string;
  status: MatchStatus;
  ai_mode: 'gemini' | 'deterministic' | 'demo-mock';
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  lost_report?: Omit<LostReport, 'private_verification_details'>;
  found_report?: FoundReport;
  verification_session?: VerificationSessionPublic | null;
}

export interface VerificationQuestionPublic {
  id: string;
  session_id: string;
  question_order: number;
  question_text: string;
}

export interface VerificationQuestionInternal extends VerificationQuestionPublic {
  expected_answer_summary: string;
}

export interface VerificationAnswerRecord {
  id: string;
  session_id: string;
  question_id: string;
  answer_text: string;
  is_match: boolean | null;
  confidence: number;
  evaluation_note: string;
  submitted_at: string;
}

export interface VerificationSessionPublic {
  id: string;
  match_id: string;
  claimant_id: string;
  claimant_name?: string;
  status: VerificationSessionStatus;
  ai_evaluation_verdict: 'pending' | 'high_confidence' | 'uncertain' | 'mismatch' | 'suspicious';
  ai_confidence: number;
  ai_summary: string;
  reviewed_by: string | null;
  reviewer_notes: string;
  questions: VerificationQuestionPublic[];
  answers: VerificationAnswerRecord[];
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  type:
    | 'potential_match'
    | 'verification_request'
    | 'verification_result'
    | 'recovery_confirmed'
    | 'status_changed';
  title: string;
  message: string;
  related_match_id: string | null;
  is_read: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface RecoveryRecord {
  id: string;
  match_id: string;
  lost_report_id: string;
  found_report_id: string;
  owner_id: string;
  finder_id: string;
  authorized_by: string;
  handover_notes: string;
  is_demo: boolean;
  recovered_at: string;
}

export interface AgentExecutionLog {
  id: string;
  agent_name: AgentName;
  task_name: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  result_summary: string;
  duration_ms: number;
  related_report_id: string | null;
  related_match_id: string | null;
  ai_mode: 'gemini' | 'deterministic' | 'demo-mock';
  created_at: string;
}

export interface PlatformStats {
  total_lost: number;
  total_found: number;
  potential_matches: number;
  recovered_items: number;
  pending_verification: number;
  disputes: number;
  recovery_rate_percent: number;
}

export interface SystemCapabilities {
  ai_mode: 'gemini' | 'demo-mock';
  gemini_model: string;
  persistence_mode: 'supabase' | 'local-demo-db' | 'unconfigured';
  supabase_configured?: boolean;
  supabase_needs_migration?: boolean;
  supabase_missing_tables?: string[];
  supabase_error?: string | null;
  match_threshold: number;
}
