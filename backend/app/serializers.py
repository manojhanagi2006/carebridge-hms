import json
from typing import Any
from sqlalchemy.orm import Session
from app.models import (
    AuditEvent,
    ClinicalNote,
    ConsentGrant,
    Document,
    Encounter,
    Hospital,
    MedicationReminder,
    Patient,
    Prescription,
    TreatmentPlan,
    User,
)
from app.schemas import (
    AuditEventOut,
    ClinicalNoteOut,
    ConsentGrantOut,
    DocumentClassificationOut,
    DocumentOut,
    EncounterOut,
    HospitalOut,
    MedicationReminderOut,
    PatientProfileOut,
    PrescriptionOut,
    TreatmentPlanOut,
    UserOut,
)


def _loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def serialize_hospital(h: Hospital) -> HospitalOut:
    return HospitalOut(
        id=h.id,
        code=h.code,
        name=h.name,
        city=h.city,
        emergency_phone=h.emergency_phone,
        emergency_protocol_summary=h.emergency_protocol_summary,
        on_call_policy=h.on_call_policy,
        required_doc_checklist=_loads(h.required_doc_checklist_json, []),
    )


def serialize_user(u: User) -> UserOut:
    return UserOut(
        id=u.id,
        email=u.email,
        full_name=u.full_name,
        role=u.role,
        hospital_id=u.hospital_id,
        hospital_code=u.hospital.code if u.hospital else None,
        hospital_name=u.hospital.name if u.hospital else None,
        specialty=u.specialty,
        staff_badge_id=u.staff_badge_id,
        is_available=u.is_available,
        is_on_call=u.is_on_call,
        is_demo_account=u.is_demo_account,
    )


def serialize_patient(p: Patient) -> PatientProfileOut:
    return PatientProfileOut(
        id=p.id,
        health_id=p.health_id,
        qr_token=p.qr_token,
        consent_passcode=p.consent_passcode,
        full_name=p.full_name,
        date_of_birth=p.date_of_birth,
        sex=p.sex,
        blood_group=p.blood_group,
        phone=p.phone,
        emergency_contact=p.emergency_contact,
        allergies=_loads(p.allergies_json, []),
        chronic_conditions=_loads(p.chronic_conditions_json, []),
        identity_verified=p.identity_verified,
        verification_method=p.verification_method,
        primary_hospital_id=p.primary_hospital_id,
        primary_hospital_name=p.primary_hospital.name if p.primary_hospital else None,
        created_at=p.created_at,
    )


def serialize_consent(g: ConsentGrant) -> ConsentGrantOut:
    return ConsentGrantOut(
        id=g.id,
        patient_id=g.patient_id,
        hospital_id=g.hospital_id,
        hospital_code=g.hospital.code,
        hospital_name=g.hospital.name,
        grant_type=g.grant_type,
        status=g.status,
        reason=g.reason,
        authorized_by_role=g.authorized_by_role,
        expires_at=g.expires_at,
        created_at=g.created_at,
        revoked_at=g.revoked_at,
    )


def serialize_document(d: Document) -> DocumentOut:
    cls_out = None
    if d.classification:
        cls_out = DocumentClassificationOut(
            id=d.classification.id,
            proposed_category=d.classification.proposed_category,
            confidence=d.classification.confidence,
            rationale=d.classification.rationale,
            status=d.classification.status,
            confirmed_category=d.classification.confirmed_category,
            reviewed_by_name=d.classification.reviewed_by.full_name if d.classification.reviewed_by else None,
            reviewed_at=d.classification.reviewed_at,
        )
    return DocumentOut(
        id=d.id,
        patient_id=d.patient_id,
        encounter_id=d.encounter_id,
        hospital_id=d.hospital_id,
        hospital_name=d.hospital.name if d.hospital else "Patient Personal Upload",
        uploaded_by_name=d.uploaded_by.full_name if d.uploaded_by else "Unknown",
        source_origin=d.source_origin,
        title=d.title,
        original_filename=d.original_filename,
        mime_type=d.mime_type,
        file_size=d.file_size,
        sha256_hash=d.sha256_hash,
        ocr_status=d.ocr_status,
        ocr_confidence=d.ocr_confidence,
        ocr_provider=d.ocr_provider,
        extracted_text=d.extracted_text,
        extracted_fields=_loads(d.extracted_fields_json, {}),
        patient_confirmation_status=d.patient_confirmation_status,
        uploaded_at=d.uploaded_at,
        confirmed_at=d.confirmed_at,
        classification=cls_out,
    )


def serialize_note(n: ClinicalNote) -> ClinicalNoteOut:
    return ClinicalNoteOut(
        id=n.id,
        encounter_id=n.encounter_id,
        hospital_id=n.hospital_id,
        hospital_name=n.hospital.name,
        author_id=n.author_id,
        author_name=n.author.full_name,
        author_role=n.author_role,
        note_type=n.note_type,
        title=n.title,
        content=n.content,
        is_ai_generated=n.is_ai_generated,
        ai_provider_mode=n.ai_provider_mode,
        status=n.status,
        source_references=_loads(n.source_references_json, []),
        missing_info_checklist=_loads(n.missing_info_checklist_json, []),
        version=n.version,
        created_at=n.created_at,
        updated_at=n.updated_at,
    )


def serialize_treatment_plan(tp: TreatmentPlan) -> TreatmentPlanOut:
    return TreatmentPlanOut(
        id=tp.id,
        encounter_id=tp.encounter_id,
        hospital_id=tp.hospital_id,
        hospital_name=tp.hospital.name,
        authored_by_senior_name=tp.authored_by_senior.full_name,
        diagnosis_impression=tp.diagnosis_impression,
        clinical_plan=tp.clinical_plan,
        monitoring_instructions=tp.monitoring_instructions,
        follow_up_instructions=tp.follow_up_instructions,
        status=tp.status,
        senior_signature_name=tp.senior_signature_name,
        signed_at=tp.signed_at,
    )


def serialize_prescription(rx: Prescription) -> PrescriptionOut:
    return PrescriptionOut(
        id=rx.id,
        encounter_id=rx.encounter_id,
        treatment_plan_id=rx.treatment_plan_id,
        hospital_id=rx.hospital_id,
        hospital_name=rx.hospital.name,
        prescribed_by_senior_name=rx.prescribed_by_senior.full_name,
        medication_name=rx.medication_name,
        dosage=rx.dosage,
        frequency=rx.frequency,
        route=rx.route,
        duration_days=rx.duration_days,
        instructions=rx.instructions,
        schedule_times=_loads(rx.schedule_times_json, []),
        status=rx.status,
        signed_at=rx.signed_at,
    )


def serialize_reminder(rem: MedicationReminder) -> MedicationReminderOut:
    rx = rem.prescription
    return MedicationReminderOut(
        id=rem.id,
        prescription_id=rem.prescription_id,
        medication_name=rx.medication_name,
        dosage=rx.dosage,
        frequency=rx.frequency,
        hospital_name=rx.hospital.name,
        prescribed_by_senior_name=rx.prescribed_by_senior.full_name,
        instructions=rx.instructions,
        schedule_time_label=rem.schedule_time_label,
        scheduled_date=rem.scheduled_date,
        status=rem.status,
        last_acknowledged_at=rem.last_acknowledged_at,
        patient_note=rem.patient_note,
    )


def serialize_encounter(db: Session, enc: Encounter) -> EncounterOut:
    notes = (
        db.query(ClinicalNote)
        .filter(ClinicalNote.encounter_id == enc.id)
        .order_by(ClinicalNote.created_at.desc())
        .all()
    )
    plan = db.query(TreatmentPlan).filter(TreatmentPlan.encounter_id == enc.id).first()
    rxs = (
        db.query(Prescription)
        .filter(Prescription.encounter_id == enc.id)
        .order_by(Prescription.created_at.asc())
        .all()
    )
    docs = (
        db.query(Document)
        .filter(Document.encounter_id == enc.id, Document.is_superseded.is_(False))
        .order_by(Document.uploaded_at.desc())
        .all()
    )

    return EncounterOut(
        id=enc.id,
        patient_id=enc.patient_id,
        patient_health_id=enc.patient.health_id,
        patient_name=enc.patient.full_name,
        hospital_id=enc.hospital_id,
        hospital_code=enc.hospital.code,
        hospital_name=enc.hospital.name,
        created_by_junior_id=enc.created_by_junior_id,
        created_by_junior_name=enc.created_by_junior.full_name,
        assigned_senior_id=enc.assigned_senior_id,
        assigned_senior_name=enc.assigned_senior.full_name if enc.assigned_senior else None,
        encounter_type=enc.encounter_type,
        status=enc.status,
        triage_level=enc.triage_level,
        chief_complaint=enc.chief_complaint,
        triage_vitals=_loads(enc.triage_vitals_json, {}),
        initial_assessment=enc.initial_assessment,
        protocol_actions=_loads(enc.protocol_actions_json, []),
        senior_feedback=enc.senior_feedback,
        escalation_reason=enc.escalation_reason,
        escalation_target=enc.escalation_target,
        junior_execution_notes=enc.junior_execution_notes,
        arrival_at=enc.arrival_at,
        submitted_at=enc.submitted_at,
        approved_at=enc.approved_at,
        created_at=enc.created_at,
        updated_at=enc.updated_at,
        notes=[serialize_note(n) for n in notes],
        treatment_plan=serialize_treatment_plan(plan) if plan else None,
        prescriptions=[serialize_prescription(r) for r in rxs],
        documents=[serialize_document(d) for d in docs],
    )


def serialize_audit_event(db: Session, ev: AuditEvent) -> AuditEventOut:
    patient_hid = None
    if ev.patient_id:
        p = db.query(Patient).filter(Patient.id == ev.patient_id).first()
        patient_hid = p.health_id if p else None
    return AuditEventOut(
        id=ev.id,
        actor_user_id=ev.actor_user_id,
        actor_name=ev.actor.full_name if ev.actor else "System",
        actor_role=ev.actor_role,
        actor_hospital_name=ev.actor_hospital.name if ev.actor_hospital else None,
        patient_id=ev.patient_id,
        patient_health_id=patient_hid,
        encounter_id=ev.encounter_id,
        document_id=ev.document_id,
        action_type=ev.action_type,
        target_type=ev.target_type,
        target_id=ev.target_id,
        hospital_context=ev.hospital_context,
        is_emergency_override=ev.is_emergency_override,
        reason=ev.reason,
        details=_loads(ev.details_json, {}),
        created_at=ev.created_at,
    )
