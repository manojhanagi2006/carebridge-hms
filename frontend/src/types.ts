export type RoleType = "patient" | "junior_doctor" | "senior_doctor" | "admin";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: RoleType;
  hospital_id?: string | null;
  hospital_code?: string | null;
  hospital_name?: string | null;
  specialty?: string | null;
  staff_badge_id?: string | null;
  is_available: boolean;
  is_on_call: boolean;
  is_demo_account: boolean;
}

export interface Hospital {
  id: string;
  code: string;
  name: string;
  city: string;
  emergency_phone: string;
  emergency_protocol_summary: string;
  on_call_policy: string;
  required_doc_checklist: string[];
}

export interface PatientProfile {
  id: string;
  health_id: string;
  qr_token: string;
  consent_passcode: string;
  full_name: string;
  date_of_birth: string;
  sex: string;
  blood_group: string;
  phone: string;
  emergency_contact: string;
  allergies: string[];
  chronic_conditions: string[];
  identity_verified: boolean;
  verification_method: string;
  primary_hospital_id?: string | null;
  primary_hospital_name?: string | null;
  created_at: string;
}

export interface ConsentGrant {
  id: string;
  patient_id: string;
  hospital_id: string;
  hospital_code: string;
  hospital_name: string;
  grant_type: string;
  status: string;
  reason: string;
  authorized_by_role: string;
  expires_at?: string | null;
  created_at: string;
  revoked_at?: string | null;
  patient_health_id?: string;
  patient_name?: string;
}

export interface DocumentClassification {
  id: string;
  proposed_category: string;
  confidence: number;
  rationale: string;
  status: string;
  confirmed_category?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
}

export interface ClinicalDocument {
  id: string;
  patient_id: string;
  encounter_id?: string | null;
  hospital_id?: string | null;
  hospital_name?: string | null;
  uploaded_by_name: string;
  source_origin: string;
  title: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string;
  ocr_status: string;
  ocr_confidence?: number | null;
  ocr_provider: string;
  extracted_text: string;
  extracted_fields: Record<string, string>;
  patient_confirmation_status: string;
  uploaded_at: string;
  confirmed_at?: string | null;
  classification?: DocumentClassification | null;
}

export interface ClinicalNote {
  id: string;
  encounter_id: string;
  hospital_id: string;
  hospital_name: string;
  author_id: string;
  author_name: string;
  author_role: string;
  note_type: string;
  title: string;
  content: string;
  is_ai_generated: boolean;
  ai_provider_mode?: string | null;
  status: string;
  source_references: Array<Record<string, unknown>>;
  missing_info_checklist: Array<Record<string, unknown>>;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface TreatmentPlan {
  id: string;
  encounter_id: string;
  hospital_id: string;
  hospital_name: string;
  authored_by_senior_name: string;
  diagnosis_impression: string;
  clinical_plan: string;
  monitoring_instructions: string;
  follow_up_instructions: string;
  status: string;
  senior_signature_name: string;
  signed_at: string;
}

export interface Prescription {
  id: string;
  encounter_id: string;
  treatment_plan_id: string;
  hospital_id: string;
  hospital_name: string;
  prescribed_by_senior_name: string;
  medication_name: string;
  dosage: string;
  frequency: string;
  route: string;
  duration_days: number;
  instructions: string;
  schedule_times: string[];
  status: string;
  signed_at: string;
}

export interface MedicationReminder {
  id: string;
  prescription_id: string;
  medication_name: string;
  dosage: string;
  frequency: string;
  hospital_name: string;
  prescribed_by_senior_name: string;
  instructions: string;
  schedule_time_label: string;
  scheduled_date: string;
  status: string;
  last_acknowledged_at?: string | null;
  patient_note?: string | null;
}

export interface Encounter {
  id: string;
  patient_id: string;
  patient_health_id: string;
  patient_name: string;
  hospital_id: string;
  hospital_code: string;
  hospital_name: string;
  created_by_junior_id: string;
  created_by_junior_name: string;
  assigned_senior_id?: string | null;
  assigned_senior_name?: string | null;
  encounter_type: string;
  status: string;
  triage_level: string;
  chief_complaint: string;
  triage_vitals: Record<string, string>;
  initial_assessment: string;
  protocol_actions: string[];
  senior_feedback?: string | null;
  escalation_reason?: string | null;
  escalation_target?: string | null;
  junior_execution_notes?: string | null;
  arrival_at: string;
  submitted_at?: string | null;
  approved_at?: string | null;
  created_at: string;
  updated_at: string;
  notes: ClinicalNote[];
  treatment_plan?: TreatmentPlan | null;
  prescriptions: Prescription[];
  documents: ClinicalDocument[];
}

export interface StaffLookupResult {
  lookup_method: string;
  health_id: string;
  full_name: string;
  date_of_birth: string;
  sex: string;
  blood_group: string;
  identity_verified: boolean;
  primary_hospital_name?: string | null;
  access_authorized: boolean;
  active_grant_type?: string | null;
  active_grant_expires_at?: string | null;
  emergency_override_allowed: boolean;
  consent_message: string;
  allergies_preview: string[];
}

export interface AICitation {
  source_type: string;
  source_id: string;
  title: string;
  hospital_name?: string | null;
  date: string;
  section: string;
  excerpt: string;
  author?: string | null;
  record_status: string;
}

export interface AIResponse {
  ai_request_id: string;
  task_mode: string;
  provider_mode: string;
  model_name: string;
  is_demo_mode: boolean;
  status: string;
  answer_or_draft: string;
  structured_items: Array<Record<string, unknown>>;
  citations: AICitation[];
  emergency_escalation_triggered: boolean;
  emergency_banner?: string | null;
  disclaimer: string;
  authorized_record_count: number;
  created_at: string;
}

export interface AuditEvent {
  id: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  actor_role: string;
  actor_hospital_name?: string | null;
  patient_id?: string | null;
  patient_health_id?: string | null;
  encounter_id?: string | null;
  document_id?: string | null;
  action_type: string;
  target_type: string;
  target_id?: string | null;
  hospital_context?: string | null;
  is_emergency_override: boolean;
  reason?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
