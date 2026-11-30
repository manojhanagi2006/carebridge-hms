from datetime import datetime, timezone
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.models import ConsentGrant, Hospital, Patient, User
from app.services.audit import log_audit_event


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def find_patient_by_identifier(
    db: Session,
    *,
    health_id: Optional[str] = None,
    qr_token: Optional[str] = None,
) -> tuple[Patient, str]:
    """Locate a patient strictly via Health ID or opaque QR token (never raw DB ID)."""
    clean_hid = (health_id or "").strip().upper()
    clean_qr = (qr_token or "").strip()

    if clean_qr:
        patient = db.query(Patient).filter(Patient.qr_token == clean_qr).first()
        if patient:
            return patient, "qr_token"
    if clean_hid:
        patient = db.query(Patient).filter(Patient.health_id == clean_hid).first()
        if patient:
            return patient, "health_id"

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No patient matched that Health ID or secure QR token.",
    )


def get_active_hospital_grant(
    db: Session,
    *,
    patient_id: str,
    hospital_id: str,
) -> Optional[ConsentGrant]:
    now = _utcnow()
    grants = (
        db.query(ConsentGrant)
        .filter(
            ConsentGrant.patient_id == patient_id,
            ConsentGrant.hospital_id == hospital_id,
            ConsentGrant.status == "active",
        )
        .order_by(ConsentGrant.created_at.desc())
        .all()
    )
    for grant in grants:
        exp = _as_utc(grant.expires_at)
        if exp is not None and exp <= now:
            grant.status = "expired"
            db.add(grant)
            continue
        return grant
    db.flush()
    return None


def ensure_patient_access(
    db: Session,
    *,
    user: User,
    patient: Patient,
    audit_cross_hospital: bool = True,
    target_type: str = "patient_record",
    target_id: Optional[str] = None,
) -> Optional[ConsentGrant]:
    """
    Enforce patient record access in backend code.
    - Patient may access only their own record.
    - Junior/Senior doctors must belong to a hospital with an active consent or emergency override grant.
    - Admin is blocked from viewing raw clinical records via clinical endpoints.
    """
    if user.role == "patient":
        if not user.patient_profile or user.patient_profile.id != patient.id:
            log_audit_event(
                db,
                actor=user,
                action_type="UNAUTHORIZED_RECORD_ACCESS_BLOCKED",
                target_type=target_type,
                target_id=target_id or patient.health_id,
                patient_id=patient.id,
                reason="Patient attempted to access another patient's record.",
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Patients can only access their own records.",
            )
        return None

    if user.role not in ("junior_doctor", "senior_doctor"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the patient or authorized clinical doctors may read clinical records.",
        )

    if not user.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Clinical staff user is not assigned to a hospital.",
        )

    grant = get_active_hospital_grant(db, patient_id=patient.id, hospital_id=user.hospital_id)
    if not grant:
        hospital = db.query(Hospital).filter(Hospital.id == user.hospital_id).first()
        hosp_name = hospital.name if hospital else "this hospital"
        log_audit_event(
            db,
            actor=user,
            action_type="CONSENT_BLOCKED_ACCESS",
            target_type=target_type,
            target_id=target_id or patient.health_id,
            patient_id=patient.id,
            hospital_context=hosp_name,
            reason="No active consent or emergency access grant for staff hospital.",
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": f"Access denied: patient has not granted consent to {hosp_name}, and no emergency override is active.",
            },
        )

    if audit_cross_hospital and patient.primary_hospital_id and patient.primary_hospital_id != user.hospital_id:
        hospital = db.query(Hospital).filter(Hospital.id == user.hospital_id).first()
        log_audit_event(
            db,
            actor=user,
            action_type="CROSS_HOSPITAL_RECORD_VIEWED",
            target_type=target_type,
            target_id=target_id or patient.health_id,
            patient_id=patient.id,
            hospital_context=hospital.name if hospital else None,
            is_emergency_override=(grant.grant_type == "emergency_override"),
            reason=f"Authorized via {grant.grant_type}",
        )

    return grant
