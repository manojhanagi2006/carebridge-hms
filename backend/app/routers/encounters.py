import json
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import (
    AuditEvent,
    ClinicalNote,
    Encounter,
    Hospital,
    MedicationReminder,
    Patient,
    Prescription,
    TreatmentPlan,
    User,
)
from app.schemas import (
    ClinicalNoteOut,
    EncounterCreateRequest,
    EncounterOut,
    EncounterUpdateRequest,
    NoteSaveRequest,
    RequestMoreInfoRequest,
    SignTreatmentPlanRequest,
    SubmitForReviewRequest,
    UserAvailabilityUpdate,
)
from app.security import require_roles
from app.serializers import (
    serialize_audit_event,
    serialize_encounter,
    serialize_hospital,
    serialize_note,
    serialize_user,
)
from app.services.access_control import ensure_patient_access, find_patient_by_identifier
from app.services.audit import log_audit_event

router = APIRouter(prefix="/api/encounters", tags=["Encounters & Clinical Workflow"])


def _get_hospital_encounter(db: Session, encounter_id: str, user: User) -> Encounter:
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    if enc.hospital_id != user.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff may only modify encounters created at their own hospital. Prior external hospital records remain read-only.",
        )
    ensure_patient_access(
        db,
        user=user,
        patient=enc.patient,
        audit_cross_hospital=False,
        target_type="encounter",
        target_id=enc.id,
    )
    return enc


@router.get("/hospital-context")
def get_my_hospital_context(
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor", "admin")),
    db: Session = Depends(get_db),
):
    hospital = db.query(Hospital).filter(Hospital.id == current_user.hospital_id).first()
    if not hospital:
        raise HTTPException(status_code=404, detail="Assigned hospital not found.")
    seniors = (
        db.query(User)
        .filter(User.hospital_id == hospital.id, User.role == "senior_doctor", User.is_active.is_(True))
        .all()
    )
    available_seniors = [s for s in seniors if s.is_available]
    on_call_seniors = [s for s in seniors if s.is_on_call]
    return {
        "hospital": serialize_hospital(hospital),
        "seniors": [serialize_user(s) for s in seniors],
        "any_senior_available": len(available_seniors) > 0,
        "on_call_seniors": [serialize_user(s) for s in on_call_seniors],
    }


@router.patch("/me/availability")
def toggle_my_senior_availability(
    payload: UserAvailabilityUpdate,
    current_user: User = Depends(require_roles("senior_doctor")),
    db: Session = Depends(get_db),
):
    current_user.is_available = payload.is_available
    if payload.is_on_call is not None:
        current_user.is_on_call = payload.is_on_call
    log_audit_event(
        db,
        actor=current_user,
        action_type="SENIOR_AVAILABILITY_UPDATED",
        target_type="user",
        target_id=current_user.id,
        hospital_context=current_user.hospital.name if current_user.hospital else None,
        details={"is_available": current_user.is_available, "is_on_call": current_user.is_on_call},
    )
    db.commit()
    db.refresh(current_user)
    return serialize_user(current_user)


@router.get("", response_model=list[EncounterOut])
def list_hospital_encounters(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    q = db.query(Encounter).filter(Encounter.hospital_id == current_user.hospital_id)
    if status_filter:
        q = q.filter(Encounter.status == status_filter)
    encounters = q.order_by(Encounter.updated_at.desc()).all()

    results: list[EncounterOut] = []
    term = (search or "").strip().lower()
    for enc in encounters:
        if term:
            hay = f"{enc.patient.full_name} {enc.patient.health_id} {enc.chief_complaint} {enc.status}".lower()
            if term not in hay:
                continue
        results.append(serialize_encounter(db, enc))
    return results


@router.post("", response_model=EncounterOut, status_code=status.HTTP_201_CREATED)
def create_encounter(
    payload: EncounterCreateRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    patient, _ = find_patient_by_identifier(db, health_id=payload.health_id)
    ensure_patient_access(
        db,
        user=current_user,
        patient=patient,
        audit_cross_hospital=True,
        target_type="encounter_create",
    )

    enc = Encounter(
        patient_id=patient.id,
        hospital_id=current_user.hospital_id,
        created_by_junior_id=current_user.id,
        encounter_type=payload.encounter_type,
        status="triage_in_progress",
        triage_level=payload.triage_level,
        chief_complaint=payload.chief_complaint.strip(),
        triage_vitals_json=json.dumps(payload.triage_vitals),
        initial_assessment=payload.initial_assessment.strip(),
        protocol_actions_json=json.dumps(payload.protocol_actions),
    )
    db.add(enc)
    db.flush()

    log_audit_event(
        db,
        actor=current_user,
        action_type="ENCOUNTER_CREATED",
        target_type="encounter",
        target_id=enc.id,
        patient_id=patient.id,
        encounter_id=enc.id,
        hospital_context=current_user.hospital.name if current_user.hospital else None,
        details={
            "triage_level": enc.triage_level,
            "is_cross_hospital": patient.primary_hospital_id != current_user.hospital_id,
        },
    )
    db.commit()
    db.refresh(enc)
    return serialize_encounter(db, enc)


@router.get("/{encounter_id}", response_model=EncounterOut)
def get_encounter_detail(
    encounter_id: str,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    ensure_patient_access(
        db,
        user=current_user,
        patient=enc.patient,
        audit_cross_hospital=True,
        target_type="encounter",
        target_id=enc.id,
    )
    return serialize_encounter(db, enc)


@router.patch("/{encounter_id}", response_model=EncounterOut)
def update_encounter(
    encounter_id: str,
    payload: EncounterUpdateRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if enc.status in ("approved", "completed") and payload.junior_execution_notes is None:
        raise HTTPException(
            status_code=409,
            detail="Signed/approved encounter clinical assessment is locked. You may only record execution notes.",
        )

    if payload.triage_level is not None:
        enc.triage_level = payload.triage_level
    if payload.chief_complaint is not None:
        enc.chief_complaint = payload.chief_complaint.strip()
    if payload.triage_vitals is not None:
        enc.triage_vitals_json = json.dumps(payload.triage_vitals)
    if payload.initial_assessment is not None:
        enc.initial_assessment = payload.initial_assessment.strip()
    if payload.protocol_actions is not None:
        enc.protocol_actions_json = json.dumps(payload.protocol_actions)
    if payload.junior_execution_notes is not None:
        enc.junior_execution_notes = payload.junior_execution_notes.strip()

    log_audit_event(
        db,
        actor=current_user,
        action_type="ENCOUNTER_UPDATED",
        target_type="encounter",
        target_id=enc.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
    )
    db.commit()
    db.refresh(enc)
    return serialize_encounter(db, enc)


@router.post("/{encounter_id}/notes", response_model=ClinicalNoteOut, status_code=status.HTTP_201_CREATED)
def save_clinical_note(
    encounter_id: str,
    payload: NoteSaveRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if payload.status == "signed_by_senior":
        raise HTTPException(status_code=403, detail="Notes cannot be directly marked signed via this endpoint.")

    existing_count = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).count()
    note = ClinicalNote(
        encounter_id=enc.id,
        patient_id=enc.patient_id,
        hospital_id=enc.hospital_id,
        author_id=current_user.id,
        author_role=current_user.role,
        note_type=payload.note_type,
        title=payload.title.strip(),
        content=payload.content.strip(),
        is_ai_generated=payload.is_ai_generated,
        ai_provider_mode=payload.ai_provider_mode,
        status=payload.status,
        source_references_json=json.dumps(payload.source_references),
        missing_info_checklist_json=json.dumps(payload.missing_info_checklist),
        version=existing_count + 1,
    )
    db.add(note)
    db.flush()

    log_audit_event(
        db,
        actor=current_user,
        action_type="CLINICAL_NOTE_SAVED",
        target_type="clinical_note",
        target_id=note.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
        details={"status": note.status, "is_ai_generated": note.is_ai_generated, "version": note.version},
    )
    db.commit()
    db.refresh(note)
    return serialize_note(note)


@router.post("/{encounter_id}/submit-for-review")
def submit_for_senior_review(
    encounter_id: str,
    payload: SubmitForReviewRequest,
    current_user: User = Depends(require_roles("junior_doctor")),
    db: Session = Depends(get_db),
):
    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if enc.status in ("approved", "completed"):
        raise HTTPException(status_code=409, detail="Encounter already approved by senior doctor.")

    # Ensure junior has not left an unconfirmed AI draft as the only note
    notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).all()
    if any(n.status == "ai_draft" for n in notes) and not any(n.status in ("confirmed", "needs_review") for n in notes):
        raise HTTPException(
            status_code=400,
            detail="Please review and confirm the AI draft note before submitting for senior review.",
        )

    available_seniors = (
        db.query(User)
        .filter(
            User.hospital_id == enc.hospital_id,
            User.role == "senior_doctor",
            User.is_available.is_(True),
            User.is_active.is_(True),
        )
        .all()
    )

    if available_seniors:
        chosen = available_seniors[0]
        if payload.preferred_senior_id:
            for s in available_seniors:
                if s.id == payload.preferred_senior_id:
                    chosen = s
                    break
        enc.assigned_senior_id = chosen.id
        enc.status = "pending_senior_review"
        enc.submitted_at = datetime.now(timezone.utc)
        enc.escalation_reason = None
        enc.escalation_target = None

        log_audit_event(
            db,
            actor=current_user,
            action_type="ENCOUNTER_SUBMITTED_FOR_REVIEW",
            target_type="encounter",
            target_id=enc.id,
            patient_id=enc.patient_id,
            encounter_id=enc.id,
            hospital_context=enc.hospital.name,
            details={"assigned_senior": chosen.full_name},
        )
        db.commit()
        db.refresh(enc)
        return {
            "senior_available": True,
            "escalation_required": False,
            "encounter": serialize_encounter(db, enc),
        }

    # No senior doctor currently available -> activate configured hospital on-call escalation path!
    on_call = (
        db.query(User)
        .filter(
            User.hospital_id == enc.hospital_id,
            User.role == "senior_doctor",
            User.is_on_call.is_(True),
            User.is_active.is_(True),
        )
        .first()
    )
    if not payload.escalation_action:
        return {
            "senior_available": False,
            "escalation_required": True,
            "on_call_policy": enc.hospital.on_call_policy,
            "on_call_senior_name": on_call.full_name if on_call else "Regional Senior Duty Desk",
            "emergency_phone": enc.hospital.emergency_phone,
            "encounter": serialize_encounter(db, enc),
        }

    target_desc = (
        f"On-Call Senior: {on_call.full_name}"
        if payload.escalation_action == "notify_on_call" and on_call
        else f"Inter-Hospital / ED Transfer Protocol ({enc.hospital.emergency_phone})"
    )
    enc.assigned_senior_id = on_call.id if on_call else None
    enc.status = "escalated_on_call"
    enc.submitted_at = datetime.now(timezone.utc)
    enc.escalation_target = target_desc
    enc.escalation_reason = payload.escalation_reason or "On-duty senior unavailable; escalated via hospital emergency protocol."

    log_audit_event(
        db,
        actor=current_user,
        action_type="ON_CALL_ESCALATION_TRIGGERED",
        target_type="encounter",
        target_id=enc.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
        reason=enc.escalation_reason,
        details={"escalation_action": payload.escalation_action, "target": target_desc},
    )
    db.commit()
    db.refresh(enc)
    return {
        "senior_available": False,
        "escalation_required": True,
        "escalated": True,
        "encounter": serialize_encounter(db, enc),
    }


@router.post("/{encounter_id}/request-more-info", response_model=EncounterOut)
def senior_request_more_info(
    encounter_id: str,
    payload: RequestMoreInfoRequest,
    current_user: User = Depends(require_roles("senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if enc.status in ("approved", "completed"):
        raise HTTPException(status_code=409, detail="Cannot request more information after treatment plan is signed.")

    enc.status = "more_info_requested"
    enc.assigned_senior_id = current_user.id
    enc.senior_feedback = payload.feedback.strip()

    note = ClinicalNote(
        encounter_id=enc.id,
        patient_id=enc.patient_id,
        hospital_id=enc.hospital_id,
        author_id=current_user.id,
        author_role="senior_doctor",
        note_type="senior_request_more_info",
        title="Senior Review — More Information Requested",
        content=payload.feedback.strip(),
        is_ai_generated=False,
        status="confirmed",
        version=db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).count() + 1,
    )
    db.add(note)

    log_audit_event(
        db,
        actor=current_user,
        action_type="SENIOR_REQUESTED_MORE_INFO",
        target_type="encounter",
        target_id=enc.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
        reason=payload.feedback.strip(),
    )
    db.commit()
    db.refresh(enc)
    return serialize_encounter(db, enc)


@router.post("/{encounter_id}/sign-plan", response_model=EncounterOut)
def senior_sign_treatment_plan(
    encounter_id: str,
    payload: SignTreatmentPlanRequest,
    current_user: User = Depends(require_roles("senior_doctor")),
    db: Session = Depends(get_db),
):
    """
    ONLY senior doctors may approve and sign a treatment plan and issue prescriptions.
    AI drafts cannot auto-sign; junior doctors receive 403 Forbidden.
    """
    if not payload.attest_clinician_reviewed:
        raise HTTPException(status_code=400, detail="Senior clinician review attestation is required before signing.")

    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if enc.treatment_plan if hasattr(enc, "treatment_plan") else db.query(TreatmentPlan).filter(TreatmentPlan.encounter_id == enc.id).first():
        raise HTTPException(status_code=409, detail="A signed treatment plan already exists for this encounter.")

    now = datetime.now(timezone.utc)
    sig_name = f"{current_user.full_name} ({current_user.staff_badge_id or current_user.role})"

    plan = TreatmentPlan(
        encounter_id=enc.id,
        patient_id=enc.patient_id,
        hospital_id=enc.hospital_id,
        authored_by_senior_id=current_user.id,
        diagnosis_impression=payload.diagnosis_impression.strip(),
        clinical_plan=payload.clinical_plan.strip(),
        monitoring_instructions=payload.monitoring_instructions.strip(),
        follow_up_instructions=payload.follow_up_instructions.strip(),
        status="signed_by_senior",
        senior_signature_name=sig_name,
        signed_at=now,
    )
    db.add(plan)
    db.flush()

    # Promote confirmed junior notes to signed_by_senior (never promote unreviewed ai_draft automatically!)
    notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).all()
    for n in notes:
        if n.status in ("confirmed", "needs_review"):
            n.status = "signed_by_senior"

    today_str = now.strftime("%Y-%m-%d")
    for rx_in in payload.prescriptions:
        times = rx_in.schedule_times or ["08:00 AM"]
        rx = Prescription(
            encounter_id=enc.id,
            treatment_plan_id=plan.id,
            patient_id=enc.patient_id,
            hospital_id=enc.hospital_id,
            prescribed_by_senior_id=current_user.id,
            medication_name=rx_in.medication_name.strip(),
            dosage=rx_in.dosage.strip(),
            frequency=rx_in.frequency.strip(),
            route=rx_in.route.strip(),
            duration_days=rx_in.duration_days,
            instructions=rx_in.instructions.strip(),
            schedule_times_json=json.dumps(times),
            status="active_signed",
            signed_at=now,
        )
        db.add(rx)
        db.flush()
        for t_label in times:
            db.add(
                MedicationReminder(
                    prescription_id=rx.id,
                    patient_id=enc.patient_id,
                    schedule_time_label=t_label,
                    scheduled_date=today_str,
                    status="upcoming",
                )
            )

    enc.assigned_senior_id = current_user.id
    enc.status = "approved"
    enc.approved_at = now
    enc.senior_feedback = None

    log_audit_event(
        db,
        actor=current_user,
        action_type="TREATMENT_PLAN_SIGNED",
        target_type="treatment_plan",
        target_id=plan.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
        reason="Senior doctor reviewed records and signed treatment plan.",
        details={"prescriptions_count": len(payload.prescriptions), "signature": sig_name},
    )
    db.commit()
    db.refresh(enc)
    return serialize_encounter(db, enc)


@router.post("/{encounter_id}/execute", response_model=EncounterOut)
def junior_execute_approved_plan(
    encounter_id: str,
    payload: EncounterUpdateRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = _get_hospital_encounter(db, encounter_id, current_user)
    if enc.status != "approved":
        raise HTTPException(
            status_code=400,
            detail="Treatment plan must be signed by a senior doctor before marking care execution complete.",
        )
    enc.junior_execution_notes = (payload.junior_execution_notes or "Approved treatment plan carried out per hospital protocol.").strip()
    enc.status = "completed"
    log_audit_event(
        db,
        actor=current_user,
        action_type="APPROVED_PLAN_EXECUTED",
        target_type="encounter",
        target_id=enc.id,
        patient_id=enc.patient_id,
        encounter_id=enc.id,
        hospital_context=enc.hospital.name,
        reason=enc.junior_execution_notes,
    )
    db.commit()
    db.refresh(enc)
    return serialize_encounter(db, enc)


@router.get("/{encounter_id}/provenance")
def get_encounter_provenance(
    encounter_id: str,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    ensure_patient_access(db, user=current_user, patient=enc.patient, audit_cross_hospital=False)

    events = (
        db.query(AuditEvent)
        .filter(AuditEvent.encounter_id == enc.id)
        .order_by(AuditEvent.created_at.desc())
        .all()
    )
    return {
        "encounter_id": enc.id,
        "audit_events": [serialize_audit_event(db, ev) for ev in events],
    }
