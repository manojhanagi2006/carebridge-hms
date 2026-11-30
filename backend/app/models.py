import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class Hospital(Base):
    __tablename__ = "hospitals"

    id = Column(String(36), primary_key=True, default=new_uuid)
    code = Column(String(20), unique=True, nullable=False, index=True)  # HOSP_A, HOSP_B
    name = Column(String(160), nullable=False)
    city = Column(String(100), nullable=False)
    emergency_phone = Column(String(40), nullable=False)
    emergency_protocol_summary = Column(Text, nullable=False)
    on_call_policy = Column(Text, nullable=False)
    required_doc_checklist_json = Column(Text, nullable=False, default="[]")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    users = relationship("User", back_populates="hospital")


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=new_uuid)
    email = Column(String(160), unique=True, nullable=False, index=True)
    password_hash = Column(String(256), nullable=False)
    full_name = Column(String(160), nullable=False)
    role = Column(String(32), nullable=False, index=True)  # patient | junior_doctor | senior_doctor | admin
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=True)
    specialty = Column(String(120), nullable=True)
    staff_badge_id = Column(String(40), nullable=True)
    is_available = Column(Boolean, default=True, nullable=False)
    is_on_call = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    is_demo_account = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    hospital = relationship("Hospital", back_populates="users")
    patient_profile = relationship("Patient", back_populates="user", uselist=False)


class Patient(Base):
    __tablename__ = "patients"

    id = Column(String(36), primary_key=True, default=new_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), unique=True, nullable=False)
    health_id = Column(String(32), unique=True, nullable=False, index=True)
    qr_token = Column(String(128), unique=True, nullable=False, index=True)
    consent_passcode = Column(String(16), nullable=False, default="4821")
    full_name = Column(String(160), nullable=False)
    date_of_birth = Column(String(20), nullable=False)
    sex = Column(String(24), nullable=False)
    blood_group = Column(String(12), nullable=False, default="Unknown")
    phone = Column(String(40), nullable=False)
    emergency_contact = Column(String(160), nullable=False)
    allergies_json = Column(Text, nullable=False, default="[]")
    chronic_conditions_json = Column(Text, nullable=False, default="[]")
    identity_verified = Column(Boolean, default=False, nullable=False)
    verification_method = Column(String(64), nullable=False, default="demo_otp")
    primary_hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="patient_profile")
    primary_hospital = relationship("Hospital")


class ConsentGrant(Base):
    __tablename__ = "consent_grants"

    id = Column(String(36), primary_key=True, default=new_uuid)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False, index=True)
    granted_by_user_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    grant_type = Column(String(40), nullable=False)  # standard_consent | cross_hospital_consent | emergency_override
    status = Column(String(24), nullable=False, default="active")  # active | revoked | expired
    reason = Column(Text, nullable=False)
    authorized_by_role = Column(String(32), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)

    patient = relationship("Patient")
    hospital = relationship("Hospital")
    granted_by = relationship("User")


class Encounter(Base):
    __tablename__ = "encounters"

    id = Column(String(36), primary_key=True, default=new_uuid)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False, index=True)
    created_by_junior_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    assigned_senior_id = Column(String(36), ForeignKey("users.id"), nullable=True)
    encounter_type = Column(String(32), nullable=False, default="emergency")  # emergency | outpatient
    status = Column(String(40), nullable=False, default="triage_in_progress", index=True)
    # triage_in_progress | pending_senior_review | more_info_requested | escalated_on_call | approved | completed
    triage_level = Column(String(32), nullable=False, default="Urgent")
    chief_complaint = Column(Text, nullable=False)
    triage_vitals_json = Column(Text, nullable=False, default="{}")
    initial_assessment = Column(Text, nullable=False, default="")
    protocol_actions_json = Column(Text, nullable=False, default="[]")
    senior_feedback = Column(Text, nullable=True)
    escalation_reason = Column(Text, nullable=True)
    escalation_target = Column(String(160), nullable=True)
    junior_execution_notes = Column(Text, nullable=True)
    arrival_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    patient = relationship("Patient")
    hospital = relationship("Hospital")
    created_by_junior = relationship("User", foreign_keys=[created_by_junior_id])
    assigned_senior = relationship("User", foreign_keys=[assigned_senior_id])


class ClinicalNote(Base):
    __tablename__ = "clinical_notes"

    id = Column(String(36), primary_key=True, default=new_uuid)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), nullable=False, index=True)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False)
    author_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    author_role = Column(String(32), nullable=False)
    note_type = Column(String(48), nullable=False)
    # junior_ai_draft | junior_reviewed | senior_copilot_draft | senior_review_note | senior_request_more_info
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=False)
    is_ai_generated = Column(Boolean, default=False, nullable=False)
    ai_provider_mode = Column(String(48), nullable=True)
    status = Column(String(32), nullable=False, default="needs_review")
    # ai_draft | needs_review | confirmed | signed_by_senior | rejected
    source_references_json = Column(Text, nullable=False, default="[]")
    missing_info_checklist_json = Column(Text, nullable=False, default="[]")
    version = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    encounter = relationship("Encounter")
    author = relationship("User")
    hospital = relationship("Hospital")


class Document(Base):
    __tablename__ = "documents"

    id = Column(String(36), primary_key=True, default=new_uuid)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), nullable=True, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=True)
    uploaded_by_user_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    source_origin = Column(String(48), nullable=False)  # patient_upload | staff_upload
    title = Column(String(200), nullable=False)
    original_filename = Column(String(255), nullable=False)
    stored_rel_path = Column(String(300), nullable=False)
    mime_type = Column(String(120), nullable=False)
    file_size = Column(Integer, nullable=False)
    sha256_hash = Column(String(64), nullable=False)
    ocr_status = Column(String(48), nullable=False)
    # text_extracted | ocr_completed | ocr_unavailable_manual_required | manually_entered | failed
    ocr_confidence = Column(Float, nullable=True)
    ocr_provider = Column(String(64), nullable=False)
    extracted_text = Column(Text, nullable=False, default="")
    extracted_fields_json = Column(Text, nullable=False, default="{}")
    patient_confirmation_status = Column(String(32), nullable=False, default="needs_review")
    # needs_review | confirmed | needs_correction
    is_superseded = Column(Boolean, default=False, nullable=False)
    uploaded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)

    patient = relationship("Patient")
    encounter = relationship("Encounter")
    hospital = relationship("Hospital")
    uploaded_by = relationship("User")
    classification = relationship("ReportClassification", back_populates="document", uselist=False)


class ReportClassification(Base):
    __tablename__ = "report_classifications"

    id = Column(String(36), primary_key=True, default=new_uuid)
    document_id = Column(String(36), ForeignKey("documents.id"), unique=True, nullable=False)
    proposed_category = Column(String(48), nullable=False)
    # lab_report | prescription | discharge_summary | imaging_report | referral | other
    confidence = Column(Float, nullable=False, default=0.0)
    rationale = Column(Text, nullable=False, default="")
    status = Column(String(32), nullable=False, default="ai_proposed")  # ai_proposed | confirmed | corrected
    confirmed_category = Column(String(48), nullable=True)
    reviewed_by_user_id = Column(String(36), ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    document = relationship("Document", back_populates="classification")
    reviewed_by = relationship("User")


class TreatmentPlan(Base):
    __tablename__ = "treatment_plans"

    id = Column(String(36), primary_key=True, default=new_uuid)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), unique=True, nullable=False)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False)
    authored_by_senior_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    diagnosis_impression = Column(Text, nullable=False)
    clinical_plan = Column(Text, nullable=False)
    monitoring_instructions = Column(Text, nullable=False, default="")
    follow_up_instructions = Column(Text, nullable=False, default="")
    status = Column(String(32), nullable=False, default="signed_by_senior")
    # draft | signed_by_senior
    senior_signature_name = Column(String(160), nullable=False)
    signed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    encounter = relationship("Encounter")
    hospital = relationship("Hospital")
    authored_by_senior = relationship("User")


class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(String(36), primary_key=True, default=new_uuid)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), nullable=False, index=True)
    treatment_plan_id = Column(String(36), ForeignKey("treatment_plans.id"), nullable=False)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False)
    prescribed_by_senior_id = Column(String(36), ForeignKey("users.id"), nullable=False)
    medication_name = Column(String(160), nullable=False)
    dosage = Column(String(80), nullable=False)
    frequency = Column(String(80), nullable=False)
    route = Column(String(48), nullable=False, default="Oral")
    duration_days = Column(Integer, nullable=False, default=7)
    instructions = Column(Text, nullable=False, default="")
    schedule_times_json = Column(Text, nullable=False, default='["08:00 AM"]')
    status = Column(String(32), nullable=False, default="active_signed")
    signed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    hospital = relationship("Hospital")
    prescribed_by_senior = relationship("User")


class MedicationReminder(Base):
    __tablename__ = "medication_reminders"

    id = Column(String(36), primary_key=True, default=new_uuid)
    prescription_id = Column(String(36), ForeignKey("prescriptions.id"), nullable=False, index=True)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=False, index=True)
    schedule_time_label = Column(String(32), nullable=False)
    scheduled_date = Column(String(20), nullable=False)
    status = Column(String(24), nullable=False, default="upcoming")  # upcoming | taken | skipped
    last_acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    patient_note = Column(String(240), nullable=True)

    prescription = relationship("Prescription")


class AIRequestLog(Base):
    __tablename__ = "ai_request_logs"

    id = Column(String(36), primary_key=True, default=new_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    user_role = Column(String(32), nullable=False)
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=True)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=True, index=True)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), nullable=True)
    task_mode = Column(String(48), nullable=False)
    provider_mode = Column(String(48), nullable=False)  # deterministic_demo | openai | gemini
    model_name = Column(String(80), nullable=False)
    status = Column(String(40), nullable=False)  # success | blocked | no_supporting_record | error
    authorized_record_count = Column(Integer, default=0, nullable=False)
    citations_json = Column(Text, nullable=False, default="[]")
    latency_ms = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id = Column(String(36), primary_key=True, default=new_uuid)
    actor_user_id = Column(String(36), ForeignKey("users.id"), nullable=True)
    actor_role = Column(String(32), nullable=False)
    actor_hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=True)
    patient_id = Column(String(36), ForeignKey("patients.id"), nullable=True, index=True)
    encounter_id = Column(String(36), ForeignKey("encounters.id"), nullable=True)
    document_id = Column(String(36), ForeignKey("documents.id"), nullable=True)
    action_type = Column(String(64), nullable=False, index=True)
    target_type = Column(String(48), nullable=False)
    target_id = Column(String(64), nullable=True)
    hospital_context = Column(String(120), nullable=True)
    is_emergency_override = Column(Boolean, default=False, nullable=False)
    reason = Column(Text, nullable=True)
    details_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    actor = relationship("User")
    actor_hospital = relationship("Hospital")
