from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


RoleType = Literal["patient", "junior_doctor", "senior_doctor", "admin"]
GrantType = Literal["standard_consent", "cross_hospital_consent", "emergency_override"]
DocCategory = Literal[
    "lab_report",
    "prescription",
    "discharge_summary",
    "imaging_report",
    "referral",
    "other",
]
AITaskMode = Literal[
    "patient_explain",
    "junior_note_draft",
    "report_classify",
    "missing_info",
    "senior_summary",
    "senior_copilot",
    "source_verify",
    "doc_availability",
]


class HospitalOut(BaseModel):
    id: str
    code: str
    name: str
    city: str
    emergency_phone: str
    emergency_protocol_summary: str
    on_call_policy: str
    required_doc_checklist: list[str]


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    role: RoleType
    hospital_id: Optional[str] = None
    hospital_code: Optional[str] = None
    hospital_name: Optional[str] = None
    specialty: Optional[str] = None
    staff_badge_id: Optional[str] = None
    is_available: bool
    is_on_call: bool
    is_demo_account: bool


class LoginRequest(BaseModel):
    email: str
    password: str
    expected_role: Optional[RoleType] = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    patient_health_id: Optional[str] = None


class PatientRegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=6, max_length=128)
    date_of_birth: str
    sex: str
    blood_group: str = "Unknown"
    phone: str
    emergency_contact: str
    allergies: list[str] = Field(default_factory=list)
    chronic_conditions: list[str] = Field(default_factory=list)
    primary_hospital_code: Literal["HOSP_A", "HOSP_B"] = "HOSP_A"
    demo_verification_code: str = Field(description="Use demo OTP 123456 to verify demo identity.")


class PatientProfileOut(BaseModel):
    id: str
    health_id: str
    qr_token: str
    consent_passcode: str
    full_name: str
    date_of_birth: str
    sex: str
    blood_group: str
    phone: str
    emergency_contact: str
    allergies: list[str]
    chronic_conditions: list[str]
    identity_verified: bool
    verification_method: str
    primary_hospital_id: Optional[str] = None
    primary_hospital_name: Optional[str] = None
    created_at: datetime


class ConsentGrantOut(BaseModel):
    id: str
    patient_id: str
    hospital_id: str
    hospital_code: str
    hospital_name: str
    grant_type: str
    status: str
    reason: str
    authorized_by_role: str
    expires_at: Optional[datetime] = None
    created_at: datetime
    revoked_at: Optional[datetime] = None


class ConsentGrantCreateRequest(BaseModel):
    hospital_code: Literal["HOSP_A", "HOSP_B"]
    reason: str = "Patient authorized hospital access via portal"


class StaffLookupResponse(BaseModel):
    lookup_method: str
    health_id: str
    full_name: str
    date_of_birth: str
    sex: str
    blood_group: str
    identity_verified: bool
    primary_hospital_name: Optional[str] = None
    access_authorized: bool
    active_grant_type: Optional[str] = None
    active_grant_expires_at: Optional[datetime] = None
    emergency_override_allowed: bool
    consent_message: str
    allergies_preview: list[str] = Field(default_factory=list)


class EmergencyOverrideRequest(BaseModel):
    health_id: str
    reason: str = Field(min_length=10, max_length=500)
    confirm_patient_cannot_consent: bool = True


class ConsentCodeVerifyRequest(BaseModel):
    health_id: str
    consent_passcode: str
    reason: str = "Patient provided consent passcode at care desk"


class DocumentClassificationOut(BaseModel):
    id: str
    proposed_category: str
    confidence: float
    rationale: str
    status: str
    confirmed_category: Optional[str] = None
    reviewed_by_name: Optional[str] = None
    reviewed_at: Optional[datetime] = None


class DocumentOut(BaseModel):
    id: str
    patient_id: str
    encounter_id: Optional[str] = None
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    uploaded_by_name: str
    source_origin: str
    title: str
    original_filename: str
    mime_type: str
    file_size: int
    sha256_hash: str
    ocr_status: str
    ocr_confidence: Optional[float] = None
    ocr_provider: str
    extracted_text: str
    extracted_fields: dict[str, Any]
    patient_confirmation_status: str
    uploaded_at: datetime
    confirmed_at: Optional[datetime] = None
    classification: Optional[DocumentClassificationOut] = None


class DocumentConfirmRequest(BaseModel):
    extracted_text: str
    extracted_fields: dict[str, Any] = Field(default_factory=dict)
    confirmed_category: Optional[DocCategory] = None
    confirmation_status: Literal["confirmed", "needs_correction"] = "confirmed"


class ClassificationReviewRequest(BaseModel):
    confirmed_category: DocCategory
    status: Literal["confirmed", "corrected"] = "confirmed"


class ClinicalNoteOut(BaseModel):
    id: str
    encounter_id: str
    hospital_id: str
    hospital_name: str
    author_id: str
    author_name: str
    author_role: str
    note_type: str
    title: str
    content: str
    is_ai_generated: bool
    ai_provider_mode: Optional[str] = None
    status: str
    source_references: list[dict[str, Any]]
    missing_info_checklist: list[dict[str, Any]]
    version: int
    created_at: datetime
    updated_at: datetime


class TreatmentPlanOut(BaseModel):
    id: str
    encounter_id: str
    hospital_id: str
    hospital_name: str
    authored_by_senior_name: str
    diagnosis_impression: str
    clinical_plan: str
    monitoring_instructions: str
    follow_up_instructions: str
    status: str
    senior_signature_name: str
    signed_at: datetime


class PrescriptionOut(BaseModel):
    id: str
    encounter_id: str
    treatment_plan_id: str
    hospital_id: str
    hospital_name: str
    prescribed_by_senior_name: str
    medication_name: str
    dosage: str
    frequency: str
    route: str
    duration_days: int
    instructions: str
    schedule_times: list[str]
    status: str
    signed_at: datetime


class MedicationReminderOut(BaseModel):
    id: str
    prescription_id: str
    medication_name: str
    dosage: str
    frequency: str
    hospital_name: str
    prescribed_by_senior_name: str
    instructions: str
    schedule_time_label: str
    scheduled_date: str
    status: str
    last_acknowledged_at: Optional[datetime] = None
    patient_note: Optional[str] = None


class ReminderActionRequest(BaseModel):
    status: Literal["taken", "skipped"]
    patient_note: Optional[str] = None


class EncounterCreateRequest(BaseModel):
    health_id: str
    encounter_type: Literal["emergency", "outpatient"] = "emergency"
    triage_level: Literal["Critical", "Urgent", "Standard"] = "Urgent"
    chief_complaint: str = Field(min_length=3)
    triage_vitals: dict[str, Any] = Field(default_factory=dict)
    initial_assessment: str = ""
    protocol_actions: list[str] = Field(default_factory=list)


class EncounterUpdateRequest(BaseModel):
    triage_level: Optional[Literal["Critical", "Urgent", "Standard"]] = None
    chief_complaint: Optional[str] = None
    triage_vitals: Optional[dict[str, Any]] = None
    initial_assessment: Optional[str] = None
    protocol_actions: Optional[list[str]] = None
    junior_execution_notes: Optional[str] = None


class NoteSaveRequest(BaseModel):
    note_type: Literal[
        "junior_ai_draft",
        "junior_reviewed",
        "senior_copilot_draft",
        "senior_review_note",
    ]
    title: str
    content: str
    is_ai_generated: bool = False
    ai_provider_mode: Optional[str] = None
    status: Literal["ai_draft", "needs_review", "confirmed"] = "needs_review"
    source_references: list[dict[str, Any]] = Field(default_factory=list)
    missing_info_checklist: list[dict[str, Any]] = Field(default_factory=list)


class SubmitForReviewRequest(BaseModel):
    preferred_senior_id: Optional[str] = None
    escalation_action: Optional[Literal["notify_on_call", "transfer_protocol"]] = None
    escalation_reason: Optional[str] = None


class RequestMoreInfoRequest(BaseModel):
    feedback: str = Field(min_length=5, max_length=1000)


class PrescriptionDraftInput(BaseModel):
    medication_name: str = Field(min_length=2)
    dosage: str = Field(min_length=1)
    frequency: str = Field(min_length=1)
    route: str = "Oral"
    duration_days: int = Field(default=7, ge=1, le=365)
    instructions: str = ""
    schedule_times: list[str] = Field(default_factory=lambda: ["08:00 AM", "08:00 PM"])


class SignTreatmentPlanRequest(BaseModel):
    diagnosis_impression: str = Field(min_length=3)
    clinical_plan: str = Field(min_length=5)
    monitoring_instructions: str = ""
    follow_up_instructions: str = ""
    prescriptions: list[PrescriptionDraftInput] = Field(default_factory=list)
    attest_clinician_reviewed: bool = True


class EncounterOut(BaseModel):
    id: str
    patient_id: str
    patient_health_id: str
    patient_name: str
    hospital_id: str
    hospital_code: str
    hospital_name: str
    created_by_junior_id: str
    created_by_junior_name: str
    assigned_senior_id: Optional[str] = None
    assigned_senior_name: Optional[str] = None
    encounter_type: str
    status: str
    triage_level: str
    chief_complaint: str
    triage_vitals: dict[str, Any]
    initial_assessment: str
    protocol_actions: list[str]
    senior_feedback: Optional[str] = None
    escalation_reason: Optional[str] = None
    escalation_target: Optional[str] = None
    junior_execution_notes: Optional[str] = None
    arrival_at: datetime
    submitted_at: Optional[datetime] = None
    approved_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    notes: list[ClinicalNoteOut] = Field(default_factory=list)
    treatment_plan: Optional[TreatmentPlanOut] = None
    prescriptions: list[PrescriptionOut] = Field(default_factory=list)
    documents: list[DocumentOut] = Field(default_factory=list)


class AICitation(BaseModel):
    source_type: Literal["document", "encounter", "treatment_plan", "prescription", "patient_profile", "general_help"]
    source_id: str
    title: str
    hospital_name: Optional[str] = None
    date: str
    section: str
    excerpt: str
    author: Optional[str] = None
    record_status: str


class AIRequestPayload(BaseModel):
    task_mode: AITaskMode
    patient_health_id: Optional[str] = None
    encounter_id: Optional[str] = None
    document_id: Optional[str] = None
    question: Optional[str] = None
    draft_context: Optional[dict[str, Any]] = None


class AIResponseOut(BaseModel):
    ai_request_id: str
    task_mode: AITaskMode
    provider_mode: str
    model_name: str
    is_demo_mode: bool
    status: str
    answer_or_draft: str
    structured_items: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[AICitation] = Field(default_factory=list)
    emergency_escalation_triggered: bool = False
    emergency_banner: Optional[str] = None
    disclaimer: str
    authorized_record_count: int
    created_at: datetime


class AuditEventOut(BaseModel):
    id: str
    actor_user_id: Optional[str] = None
    actor_name: Optional[str] = None
    actor_role: str
    actor_hospital_name: Optional[str] = None
    patient_id: Optional[str] = None
    patient_health_id: Optional[str] = None
    encounter_id: Optional[str] = None
    document_id: Optional[str] = None
    action_type: str
    target_type: str
    target_id: Optional[str] = None
    hospital_context: Optional[str] = None
    is_emergency_override: bool
    reason: Optional[str] = None
    details: dict[str, Any]
    created_at: datetime


class AdminChecklistUpdate(BaseModel):
    required_doc_checklist: list[str]
    emergency_protocol_summary: Optional[str] = None
    on_call_policy: Optional[str] = None


class UserAvailabilityUpdate(BaseModel):
    is_available: bool
    is_on_call: Optional[bool] = None
