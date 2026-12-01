import json
import time
from datetime import datetime, timezone
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.models import (
    AIRequestLog,
    Document,
    Encounter,
    Hospital,
    Patient,
    Prescription,
    TreatmentPlan,
    User,
)
from app.schemas import AICitation, AIRequestPayload, AIResponseOut
from app.services.access_control import ensure_patient_access, find_patient_by_identifier
from app.services.ai.provider import AIProviderUnavailableError, get_ai_provider
from app.services.ai.types import RecordSnippet
from app.services.audit import log_audit_event


URGENT_SYMPTOM_KEYWORDS = [
    "chest pain",
    "can't breathe",
    "cannot breathe",
    "difficulty breathing",
    "shortness of breath",
    "unconscious",
    "fainting",
    "severe bleeding",
    "stroke",
    "face drooping",
    "facial droop",
    "arm weakness",
    "slurred speech",
    "trouble speaking",
    "heart attack",
    "severe allergic reaction",
    "anaphylaxis",
    "throat swelling",
    "tongue swelling",
    "urgent help",
    "emergency",
    "suicidal",
    "thoughts of self-harm",
    "want to kill myself",
    "overdose",
]

ROLE_ALLOWED_MODES: dict[str, set[str]] = {
    "patient": {"patient_explain"},
    "junior_doctor": {"junior_note_draft", "report_classify", "missing_info"},
    "senior_doctor": {"senior_summary", "senior_copilot", "source_verify", "doc_availability", "report_classify"},
    "admin": set(),
}

DISCLAIMERS: dict[str, str] = {
    "patient_explain": "AI Assistant provides general health information, precautions, home remedies, and common OTC options to discuss with a pharmacist or clinician. It cannot diagnose or prescribe; seek urgent care if you feel unwell.",
    "junior_note_draft": "AI Draft Only — must be reviewed, edited, and confirmed by a clinician before submission.",
    "report_classify": "Automated classification proposal — clinician confirmation required.",
    "missing_info": "Checklist suggestions only — never treat missing-info prompts as confirmed clinical facts.",
    "senior_summary": "AI summary grounded in authorized records. Verify source files prior to clinical sign-off.",
    "senior_copilot": "Copilot support draft only — AI cannot sign or approve treatment plans.",
    "source_verify": "Source verification displays stored record text; existence of a document does not prove clinical accuracy.",
    "doc_availability": "Document availability check compares stored files against checklist labels; 'Not found in this record' is not a medical conclusion.",
}


def _calculate_age_label(dob_str: str) -> str:
    try:
        dob = datetime.strptime(dob_str.strip(), "%Y-%m-%d").date()
        today = datetime.now(timezone.utc).date()
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        if 0 <= age <= 130:
            return f"{age} yrs (DOB: {dob_str})"
    except Exception:
        pass
    return dob_str


def _build_authorized_snippets(
    db: Session,
    *,
    patient: Patient,
    task_mode: str,
    encounter: Optional[Encounter] = None,
    document: Optional[Document] = None,
) -> list[RecordSnippet]:
    snippets: list[RecordSnippet] = []

    allergies = json.loads(patient.allergies_json or "[]")
    conditions = json.loads(patient.chronic_conditions_json or "[]")
    age_label = _calculate_age_label(patient.date_of_birth)
    snippets.append(
        RecordSnippet(
            source_type="patient_profile",
            source_id=f"profile:{patient.health_id}",
            title=f"Patient Profile & Allergy Summary ({patient.health_id})",
            hospital_name=patient.primary_hospital.name if patient.primary_hospital else None,
            date=patient.created_at.strftime("%Y-%m-%d"),
            section="Demographics, Allergies & Chronic Conditions",
            excerpt=(
                f"Age/DOB: {age_label}. Sex: {patient.sex}. "
                f"Allergies: {', '.join(allergies) if allergies else 'None recorded'}. "
                f"Chronic conditions: {', '.join(conditions) if conditions else 'None recorded'}. "
                f"Blood group: {patient.blood_group}."
            ),
            author="Patient Profile",
            record_status="confirmed" if patient.identity_verified else "unverified",
        )
    )

    if document is not None:
        docs = [document]
    else:
        docs = (
            db.query(Document)
            .filter(Document.patient_id == patient.id, Document.is_superseded.is_(False))
            .order_by(Document.uploaded_at.desc())
            .all()
        )

    for d in docs:
        # Patient AI should only treat confirmed documents as verified facts, though it can note unconfirmed uploads clearly
        cat = (
            d.classification.confirmed_category or d.classification.proposed_category
            if d.classification
            else "other"
        )
        snippet_text = (
            d.extracted_text.strip()[:6000 if document is d else 1200]
            if d.extracted_text.strip()
            else f"[{d.ocr_status}] No extracted text available yet."
        )
        snippets.append(
            RecordSnippet(
                source_type="document",
                source_id=d.id,
                title=d.title,
                hospital_name=d.hospital.name if d.hospital else "Patient Upload",
                date=d.uploaded_at.strftime("%Y-%m-%d"),
                section=f"Document ({cat}, {d.ocr_status})",
                excerpt=snippet_text[:6000 if document is d else 1200],
                author=d.uploaded_by.full_name if d.uploaded_by else "Uploader",
                record_status=d.patient_confirmation_status,
                category=cat,
            )
        )

    enc_query = db.query(Encounter).filter(Encounter.patient_id == patient.id)
    if encounter is not None and task_mode in ("junior_note_draft", "missing_info"):
        encounters = [encounter]
    else:
        encounters = enc_query.order_by(Encounter.arrival_at.desc()).all()

    for enc in encounters:
        vitals = json.loads(enc.triage_vitals_json or "{}")
        vitals_str = ", ".join(f"{k}={v}" for k, v in vitals.items())
        snippets.append(
            RecordSnippet(
                source_type="encounter",
                source_id=enc.id,
                title=f"{enc.encounter_type.title()} Encounter — {enc.chief_complaint[:60]}",
                hospital_name=enc.hospital.name,
                date=enc.arrival_at.strftime("%Y-%m-%d"),
                section=f"Vitals & Initial Assessment ({enc.status})",
                excerpt=f"Complaint: {enc.chief_complaint}. Vitals: {vitals_str}. Assessment: {enc.initial_assessment[:360]}",
                author=enc.created_by_junior.full_name,
                record_status="signed_by_senior" if enc.status in ("approved", "completed") else enc.status,
            )
        )

    plans = (
        db.query(TreatmentPlan)
        .filter(TreatmentPlan.patient_id == patient.id)
        .order_by(TreatmentPlan.signed_at.desc())
        .all()
    )
    for tp in plans:
        snippets.append(
            RecordSnippet(
                source_type="treatment_plan",
                source_id=tp.id,
                title="Signed Senior Treatment Plan",
                hospital_name=tp.hospital.name,
                date=tp.signed_at.strftime("%Y-%m-%d"),
                section="Diagnosis Impression & Follow-up Plan",
                excerpt=f"Impression: {tp.diagnosis_impression}. Plan: {tp.clinical_plan[:320]}. Follow-up: {tp.follow_up_instructions}",
                author=tp.senior_signature_name,
                record_status=tp.status,
            )
        )

    rxs = (
        db.query(Prescription)
        .filter(Prescription.patient_id == patient.id)
        .order_by(Prescription.signed_at.desc())
        .all()
    )
    for rx in rxs:
        snippets.append(
            RecordSnippet(
                source_type="prescription",
                source_id=rx.id,
                title=f"Prescription: {rx.medication_name} {rx.dosage}",
                hospital_name=rx.hospital.name,
                date=rx.signed_at.strftime("%Y-%m-%d"),
                section=f"{rx.frequency} ({rx.route})",
                excerpt=f"{rx.medication_name} {rx.dosage}, {rx.frequency} for {rx.duration_days} days. Instructions: {rx.instructions}",
                author=rx.prescribed_by_senior.full_name,
                record_status="signed_by_senior",
            )
        )

    if task_mode == "patient_explain":
        snippets.append(
            RecordSnippet(
                source_type="general_help",
                source_id="help:carebridge-portal",
                title="CareBridge Patient Portal Help Guide",
                hospital_name="CareBridge System",
                date="2026-11-01",
                section="General Portal Guide (Non-Clinical)",
                excerpt=(
                    "You can share your Health ID or QR token at hospital registration, manage hospital consent grants under Consent & Sharing, "
                    "review uploaded document text before confirming it, and mark clinician-prescribed medication reminders."
                ),
                author="System Guide",
                record_status="confirmed",
            )
        )

    return snippets


def execute_ai_task(db: Session, *, user: User, payload: AIRequestPayload) -> AIResponseOut:
    """
    6-Step Grounded AI Pipeline:
    1. User authenticated (caller dependency)
    2. Role + hospital + patient access grant + consent verified in backend
    3. Retrieve ONLY records this user is authorized to see
    4. Pass minimal relevant excerpts to configured AI provider adapter
    5. Attach verified source citations strictly from retrieved records
    6. Log AIRequestLog metadata without duplicating sensitive raw text
    """
    started = time.perf_counter()

    # Step 2a: Role enforcement for task mode
    if payload.task_mode not in ROLE_ALLOWED_MODES.get(user.role, set()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{user.role}' is not authorized for AI task mode '{payload.task_mode}'.",
        )

    # Resolve authorized patient scope
    if user.role == "patient":
        if not user.patient_profile:
            raise HTTPException(status_code=404, detail="Patient profile not found.")
        patient = user.patient_profile
        if payload.patient_health_id and payload.patient_health_id.strip().upper() != patient.health_id:
            raise HTTPException(status_code=403, detail="Patients cannot query AI about another patient.")
    else:
        if not payload.patient_health_id:
            raise HTTPException(status_code=400, detail="patient_health_id is required for clinical AI tasks.")
        patient, _ = find_patient_by_identifier(db, health_id=payload.patient_health_id)

    # Step 2b: Consent / emergency grant verification
    ensure_patient_access(
        db,
        user=user,
        patient=patient,
        audit_cross_hospital=False,
        target_type=f"ai:{payload.task_mode}",
    )

    encounter: Optional[Encounter] = None
    if payload.encounter_id:
        encounter = (
            db.query(Encounter)
            .filter(Encounter.id == payload.encounter_id, Encounter.patient_id == patient.id)
            .first()
        )
        if not encounter:
            raise HTTPException(status_code=404, detail="Encounter not found for this patient.")

    document: Optional[Document] = None
    if payload.document_id:
        document = (
            db.query(Document)
            .filter(Document.id == payload.document_id, Document.patient_id == patient.id)
            .first()
        )
        if not document:
            raise HTTPException(status_code=404, detail="Document not found for this patient.")

    # Step 3 & 4: Build strictly authorized minimal snippets
    snippets = _build_authorized_snippets(
        db,
        patient=patient,
        task_mode=payload.task_mode,
        encounter=encounter,
        document=document,
    )

    extra_context = dict(payload.draft_context or {})
    if document:
        extra_context.setdefault("document_id", document.id)
    if encounter:
        extra_context.setdefault("encounter_id", encounter.id)
        extra_context.setdefault("chief_complaint", encounter.chief_complaint)
        extra_context.setdefault("triage_level", encounter.triage_level)
        extra_context.setdefault("triage_vitals", json.loads(encounter.triage_vitals_json or "{}"))
        extra_context.setdefault("initial_assessment", encounter.initial_assessment)
        extra_context.setdefault("protocol_actions", json.loads(encounter.protocol_actions_json or "[]"))

    if payload.task_mode == "doc_availability" and user.hospital_id:
        hosp = db.query(Hospital).filter(Hospital.id == user.hospital_id).first()
        if hosp:
            extra_context.setdefault("checklist", json.loads(hosp.required_doc_checklist_json or "[]"))

    # Emergency red-flag check for patient AI assistant (never gates emergency care!)
    q_text = (payload.question or "").strip()
    emergency_triggered = False
    emergency_banner = None
    if payload.task_mode == "patient_explain" and q_text:
        q_low = q_text.lower()
        if any(kw in q_low for kw in URGENT_SYMPTOM_KEYWORDS):
            emergency_triggered = True
            emergency_banner = (
                "URGENT CARE NOTICE: If this is happening now, do not wait for this AI assistant. "
                "Call your local emergency number or go to the nearest emergency department immediately."
            )

    # Step 5: Invoke provider adapter & build verified citations
    try:
        provider = get_ai_provider(payload.task_mode)
        res = provider.run_task(
            task_mode=payload.task_mode,
            snippets=snippets,
            question=q_text,
            extra_context=extra_context,
        )
    except AIProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    snippet_map = {s.source_id: s for s in snippets}
    citations: list[AICitation] = []
    for sid in res.cited_source_ids:
        s = snippet_map.get(sid)
        if not s:
            continue
        citations.append(
            AICitation(
                source_type=s.source_type,
                source_id=s.source_id,
                title=s.title,
                hospital_name=s.hospital_name,
                date=s.date,
                section=s.section,
                excerpt=s.excerpt[:260],
                author=s.author,
                record_status=s.record_status,
            )
        )

    elapsed_ms = int((time.perf_counter() - started) * 1000)

    # Step 6: Log metadata + verified citation IDs without storing raw sensitive text
    ai_log = AIRequestLog(
        user_id=user.id,
        user_role=user.role,
        hospital_id=user.hospital_id,
        patient_id=patient.id,
        encounter_id=encounter.id if encounter else None,
        task_mode=payload.task_mode,
        provider_mode=res.provider_mode,
        model_name=res.model_name,
        status=res.status,
        authorized_record_count=len(snippets),
        citations_json=json.dumps([c.source_id for c in citations]),
        latency_ms=elapsed_ms,
    )
    db.add(ai_log)
    db.flush()

    log_audit_event(
        db,
        actor=user,
        action_type="AI_TASK_EXECUTED",
        target_type="ai_request",
        target_id=ai_log.id,
        patient_id=patient.id,
        encounter_id=encounter.id if encounter else None,
        hospital_context=user.hospital.name if user.hospital else "Patient Portal",
        details={
            "task_mode": payload.task_mode,
            "provider_mode": res.provider_mode,
            "status": res.status,
            "citation_count": len(citations),
        },
    )
    db.commit()

    return AIResponseOut(
        ai_request_id=ai_log.id,
        task_mode=payload.task_mode,
        provider_mode=res.provider_mode,
        model_name=res.model_name,
        is_demo_mode=res.is_demo_mode,
        status=res.status,
        answer_or_draft=res.answer_or_draft,
        structured_items=res.structured_items,
        citations=citations,
        emergency_escalation_triggered=emergency_triggered,
        emergency_banner=emergency_banner,
        disclaimer=DISCLAIMERS[payload.task_mode],
        authorized_record_count=len(snippets),
        created_at=datetime.now(timezone.utc),
    )
