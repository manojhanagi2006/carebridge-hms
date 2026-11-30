from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import (
    ConsentGrant,
    Document,
    Encounter,
    Hospital,
    MedicationReminder,
    Patient,
    Prescription,
    User,
)
from app.schemas import (
    ConsentCodeVerifyRequest,
    ConsentGrantCreateRequest,
    ConsentGrantOut,
    EmergencyOverrideRequest,
    MedicationReminderOut,
    PatientProfileOut,
    ReminderActionRequest,
    StaffLookupResponse,
)
from app.security import generate_qr_token, require_roles
from app.serializers import (
    serialize_consent,
    serialize_document,
    serialize_encounter,
    serialize_hospital,
    serialize_patient,
    serialize_prescription,
    serialize_reminder,
)
from app.services.access_control import (
    ensure_patient_access,
    find_patient_by_identifier,
    get_active_hospital_grant,
)
from app.services.audit import log_audit_event

router = APIRouter(prefix="/api/patients", tags=["Patients & Cross-Hospital Sharing"])


def _get_patient_for_user(db: Session, current_user: User) -> Patient:
    if not current_user.patient_profile:
        raise HTTPException(status_code=404, detail="Patient profile not found.")
    return current_user.patient_profile


@router.get("/me/dashboard")
def get_my_patient_dashboard(
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = _get_patient_for_user(db, current_user)
    grants = (
        db.query(ConsentGrant)
        .filter(ConsentGrant.patient_id == patient.id)
        .order_by(ConsentGrant.created_at.desc())
        .all()
    )
    docs = (
        db.query(Document)
        .filter(Document.patient_id == patient.id, Document.is_superseded.is_(False))
        .order_by(Document.uploaded_at.desc())
        .all()
    )
    encounters = (
        db.query(Encounter)
        .filter(Encounter.patient_id == patient.id)
        .order_by(Encounter.arrival_at.desc())
        .all()
    )
    prescriptions = (
        db.query(Prescription)
        .filter(Prescription.patient_id == patient.id)
        .order_by(Prescription.signed_at.desc())
        .all()
    )
    reminders = (
        db.query(MedicationReminder)
        .filter(MedicationReminder.patient_id == patient.id)
        .order_by(MedicationReminder.schedule_time_label.asc())
        .all()
    )
    hospitals = db.query(Hospital).order_by(Hospital.code.asc()).all()

    return {
        "profile": serialize_patient(patient),
        "consent_grants": [serialize_consent(g) for g in grants],
        "documents": [serialize_document(d) for d in docs],
        "encounters": [serialize_encounter(db, e) for e in encounters],
        "prescriptions": [serialize_prescription(r) for r in prescriptions],
        "reminders": [serialize_reminder(rem) for rem in reminders],
        "hospitals": [serialize_hospital(h) for h in hospitals],
    }


@router.post("/me/rotate-qr", response_model=PatientProfileOut)
def rotate_my_qr_token(
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = _get_patient_for_user(db, current_user)
    patient.qr_token = generate_qr_token()
    log_audit_event(
        db,
        actor=current_user,
        action_type="PATIENT_QR_ROTATED",
        target_type="patient",
        target_id=patient.health_id,
        patient_id=patient.id,
        reason="Patient rotated opaque QR lookup token.",
    )
    db.commit()
    db.refresh(patient)
    return serialize_patient(patient)


@router.post("/me/consents", response_model=ConsentGrantOut, status_code=status.HTTP_201_CREATED)
def grant_hospital_consent(
    payload: ConsentGrantCreateRequest,
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = _get_patient_for_user(db, current_user)
    hospital = db.query(Hospital).filter(Hospital.code == payload.hospital_code).first()
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    existing = get_active_hospital_grant(db, patient_id=patient.id, hospital_id=hospital.id)
    if existing and existing.grant_type != "emergency_override":
        return serialize_consent(existing)

    grant_type = (
        "standard_consent"
        if patient.primary_hospital_id == hospital.id
        else "cross_hospital_consent"
    )
    grant = ConsentGrant(
        patient_id=patient.id,
        hospital_id=hospital.id,
        granted_by_user_id=current_user.id,
        grant_type=grant_type,
        status="active",
        reason=payload.reason,
        authorized_by_role="patient",
    )
    db.add(grant)
    db.flush()

    log_audit_event(
        db,
        actor=current_user,
        action_type="PATIENT_CONSENT_GRANTED",
        target_type="consent_grant",
        target_id=grant.id,
        patient_id=patient.id,
        hospital_context=hospital.name,
        reason=payload.reason,
        details={"hospital_code": hospital.code, "grant_type": grant_type},
    )
    db.commit()
    db.refresh(grant)
    return serialize_consent(grant)


@router.post("/me/consents/{grant_id}/revoke", response_model=ConsentGrantOut)
def revoke_hospital_consent(
    grant_id: str,
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = _get_patient_for_user(db, current_user)
    grant = (
        db.query(ConsentGrant)
        .filter(ConsentGrant.id == grant_id, ConsentGrant.patient_id == patient.id)
        .first()
    )
    if not grant:
        raise HTTPException(status_code=404, detail="Consent grant not found.")
    grant.status = "revoked"
    grant.revoked_at = datetime.now(timezone.utc)
    log_audit_event(
        db,
        actor=current_user,
        action_type="PATIENT_CONSENT_REVOKED",
        target_type="consent_grant",
        target_id=grant.id,
        patient_id=patient.id,
        hospital_context=grant.hospital.name,
        reason="Patient revoked hospital access consent.",
    )
    db.commit()
    db.refresh(grant)
    return serialize_consent(grant)


@router.post("/me/reminders/{reminder_id}/acknowledge", response_model=MedicationReminderOut)
def acknowledge_medication_reminder(
    reminder_id: str,
    payload: ReminderActionRequest,
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = _get_patient_for_user(db, current_user)
    rem = (
        db.query(MedicationReminder)
        .filter(MedicationReminder.id == reminder_id, MedicationReminder.patient_id == patient.id)
        .first()
    )
    if not rem:
        raise HTTPException(status_code=404, detail="Medication reminder not found.")

    rem.status = payload.status
    rem.last_acknowledged_at = datetime.now(timezone.utc)
    rem.patient_note = payload.patient_note
    db.commit()
    db.refresh(rem)
    return serialize_reminder(rem)


@router.get("/lookup", response_model=StaffLookupResponse)
def staff_lookup_patient(
    health_id: Optional[str] = Query(default=None),
    qr_token: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor", "admin")),
    db: Session = Depends(get_db),
):
    """
    Staff patient identification by Health ID or secure QR token.
    Returns identity card & consent status only — NEVER leaks clinical records without active authorization.
    """
    if not health_id and not qr_token:
        raise HTTPException(status_code=400, detail="Provide either health_id or qr_token.")

    patient, method = find_patient_by_identifier(db, health_id=health_id, qr_token=qr_token)
    grant = (
        get_active_hospital_grant(db, patient_id=patient.id, hospital_id=current_user.hospital_id)
        if current_user.hospital_id
        else None
    )
    hospital = (
        db.query(Hospital).filter(Hospital.id == current_user.hospital_id).first()
        if current_user.hospital_id
        else None
    )
    hosp_name = hospital.name if hospital else "Assigned Hospital"

    log_audit_event(
        db,
        actor=current_user,
        action_type="STAFF_PATIENT_LOOKUP",
        target_type="patient",
        target_id=patient.health_id,
        patient_id=patient.id,
        hospital_context=hosp_name,
        details={"lookup_method": method, "access_authorized": grant is not None},
    )
    db.commit()

    import json
    allergies = json.loads(patient.allergies_json or "[]") if grant else []
    return StaffLookupResponse(
        lookup_method=method,
        health_id=patient.health_id,
        full_name=patient.full_name,
        date_of_birth=patient.date_of_birth,
        sex=patient.sex,
        blood_group=patient.blood_group,
        identity_verified=patient.identity_verified,
        primary_hospital_name=patient.primary_hospital.name if patient.primary_hospital else None,
        access_authorized=grant is not None and current_user.role in ("junior_doctor", "senior_doctor"),
        active_grant_type=grant.grant_type if grant else None,
        active_grant_expires_at=grant.expires_at if grant else None,
        emergency_override_allowed=current_user.role in ("junior_doctor", "senior_doctor"),
        consent_message=(
            f"Access authorized at {hosp_name} via {grant.grant_type}."
            if grant
            else f"Consent required for {hosp_name}. Ask patient for consent passcode or trigger emergency override if patient cannot consent."
        ),
        allergies_preview=allergies,
    )


@router.post("/consent-passcode-grant", response_model=ConsentGrantOut)
def staff_verify_patient_consent_passcode(
    payload: ConsentCodeVerifyRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """Allow staff at the care desk to record patient-authorized consent when patient shares their consent passcode."""
    patient, _ = find_patient_by_identifier(db, health_id=payload.health_id)
    if payload.consent_passcode.strip() != patient.consent_passcode:
        log_audit_event(
            db,
            actor=current_user,
            action_type="CONSENT_PASSCODE_FAILED",
            target_type="patient",
            target_id=patient.health_id,
            patient_id=patient.id,
            hospital_context=current_user.hospital.name if current_user.hospital else None,
            reason="Invalid patient consent passcode entered.",
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Invalid patient consent passcode.")

    existing = get_active_hospital_grant(db, patient_id=patient.id, hospital_id=current_user.hospital_id)
    if existing:
        return serialize_consent(existing)

    grant_type = (
        "standard_consent"
        if patient.primary_hospital_id == current_user.hospital_id
        else "cross_hospital_consent"
    )
    grant = ConsentGrant(
        patient_id=patient.id,
        hospital_id=current_user.hospital_id,
        granted_by_user_id=current_user.id,
        grant_type=grant_type,
        status="active",
        reason=payload.reason,
        authorized_by_role="patient_passcode_verified",
    )
    db.add(grant)
    db.flush()

    log_audit_event(
        db,
        actor=current_user,
        action_type="CROSS_HOSPITAL_CONSENT_GRANTED",
        target_type="consent_grant",
        target_id=grant.id,
        patient_id=patient.id,
        hospital_context=current_user.hospital.name if current_user.hospital else None,
        reason=payload.reason,
        details={"verification": "patient_consent_passcode"},
    )
    db.commit()
    db.refresh(grant)
    return serialize_consent(grant)


@router.post("/emergency-override", response_model=ConsentGrantOut, status_code=status.HTTP_201_CREATED)
def trigger_emergency_override(
    payload: EmergencyOverrideRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """
    Break-glass emergency access workflow:
    Only authorized clinical roles (junior_doctor / senior_doctor) may invoke it,
    requires a documented reason when patient cannot consent, creates a 24h grant, and logs an audited override event.
    """
    if not payload.confirm_patient_cannot_consent:
        raise HTTPException(
            status_code=400,
            detail="Confirm that the patient cannot provide consent before invoking emergency access override.",
        )

    patient, _ = find_patient_by_identifier(db, health_id=payload.health_id)
    existing = get_active_hospital_grant(db, patient_id=patient.id, hospital_id=current_user.hospital_id)
    if existing:
        return serialize_consent(existing)

    grant = ConsentGrant(
        patient_id=patient.id,
        hospital_id=current_user.hospital_id,
        granted_by_user_id=current_user.id,
        grant_type="emergency_override",
        status="active",
        reason=payload.reason.strip(),
        authorized_by_role=current_user.role,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
    )
    db.add(grant)
    db.flush()

    hosp_name = current_user.hospital.name if current_user.hospital else "Assigned Hospital"
    log_audit_event(
        db,
        actor=current_user,
        action_type="EMERGENCY_ACCESS_GRANTED",
        target_type="consent_grant",
        target_id=grant.id,
        patient_id=patient.id,
        hospital_context=hosp_name,
        is_emergency_override=True,
        reason=payload.reason.strip(),
        details={
            "expires_hours": 24,
            "patient_health_id": patient.health_id,
            "staff_badge": current_user.staff_badge_id,
        },
    )
    db.commit()
    db.refresh(grant)
    return serialize_consent(grant)


@router.get("/{health_id}/record")
def get_authorized_patient_record(
    health_id: str,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """Retrieve permitted longitudinal history, documents, and signed treatment plans for clinical staff."""
    patient, _ = find_patient_by_identifier(db, health_id=health_id)
    grant = ensure_patient_access(
        db,
        user=current_user,
        patient=patient,
        audit_cross_hospital=True,
        target_type="longitudinal_record",
        target_id=patient.health_id,
    )

    docs = (
        db.query(Document)
        .filter(Document.patient_id == patient.id, Document.is_superseded.is_(False))
        .order_by(Document.uploaded_at.desc())
        .all()
    )
    encounters = (
        db.query(Encounter)
        .filter(Encounter.patient_id == patient.id)
        .order_by(Encounter.arrival_at.desc())
        .all()
    )
    prescriptions = (
        db.query(Prescription)
        .filter(Prescription.patient_id == patient.id)
        .order_by(Prescription.signed_at.desc())
        .all()
    )
    db.commit()

    return {
        "patient": serialize_patient(patient),
        "active_grant": serialize_consent(grant) if grant else None,
        "encounters": [serialize_encounter(db, e) for e in encounters],
        "documents": [serialize_document(d) for d in docs],
        "prescriptions": [serialize_prescription(r) for r in prescriptions],
    }
