import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import AIRequestLog, AuditEvent, ConsentGrant, Hospital, Patient, User
from app.schemas import AdminChecklistUpdate, UserAvailabilityUpdate
from app.security import require_roles
from app.serializers import (
    serialize_audit_event,
    serialize_consent,
    serialize_hospital,
    serialize_user,
)
from app.services.audit import log_audit_event

router = APIRouter(prefix="/api/admin", tags=["Administration & Audit"])


@router.get("/hospitals")
def list_hospitals(
    current_user: User = Depends(require_roles("admin", "junior_doctor", "senior_doctor", "patient")),
    db: Session = Depends(get_db),
):
    hospitals = db.query(Hospital).order_by(Hospital.code.asc()).all()
    return [serialize_hospital(h) for h in hospitals]


@router.patch("/hospitals/{hospital_id}/checklist")
def update_hospital_checklist(
    hospital_id: str,
    payload: AdminChecklistUpdate,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    hosp = db.query(Hospital).filter(Hospital.id == hospital_id).first()
    if not hosp:
        raise HTTPException(status_code=404, detail="Hospital not found.")
    if current_user.hospital_id != hosp.id:
        raise HTTPException(status_code=403, detail="Admins may only update protocols for their assigned hospital.")

    hosp.required_doc_checklist_json = json.dumps(payload.required_doc_checklist)
    if payload.emergency_protocol_summary is not None:
        hosp.emergency_protocol_summary = payload.emergency_protocol_summary.strip()
    if payload.on_call_policy is not None:
        hosp.on_call_policy = payload.on_call_policy.strip()

    log_audit_event(
        db,
        actor=current_user,
        action_type="HOSPITAL_PROTOCOL_UPDATED",
        target_type="hospital",
        target_id=hosp.id,
        hospital_context=hosp.name,
        details={"checklist_count": len(payload.required_doc_checklist)},
    )
    db.commit()
    db.refresh(hosp)
    return serialize_hospital(hosp)


@router.get("/users")
def list_users_for_admin(
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    users = db.query(User).order_by(User.role.asc(), User.full_name.asc()).all()
    return [serialize_user(u) for u in users]


@router.patch("/users/{user_id}/availability")
def admin_update_staff_availability(
    user_id: str,
    payload: UserAvailabilityUpdate,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Staff user not found.")
    if target.hospital_id != current_user.hospital_id:
        raise HTTPException(status_code=403, detail="Admins may only manage staff within their assigned hospital.")

    target.is_available = payload.is_available
    if payload.is_on_call is not None:
        target.is_on_call = payload.is_on_call

    log_audit_event(
        db,
        actor=current_user,
        action_type="ADMIN_STAFF_AVAILABILITY_CHANGED",
        target_type="user",
        target_id=target.id,
        hospital_context=current_user.hospital.name if current_user.hospital else None,
        details={"staff_name": target.full_name, "is_available": target.is_available, "is_on_call": target.is_on_call},
    )
    db.commit()
    db.refresh(target)
    return serialize_user(target)


@router.get("/consents")
def list_consent_grants(
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    grants = db.query(ConsentGrant).order_by(ConsentGrant.created_at.desc()).limit(100).all()
    results = []
    for g in grants:
        out = serialize_consent(g).model_dump()
        out["patient_health_id"] = g.patient.health_id
        out["patient_name"] = g.patient.full_name
        results.append(out)
    return results


@router.get("/audit-logs")
def list_audit_logs(
    emergency_only: bool = Query(default=False),
    action_type: Optional[str] = Query(default=None),
    patient_health_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
    current_user: User = Depends(require_roles("admin", "senior_doctor")),
    db: Session = Depends(get_db),
):
    q = db.query(AuditEvent)
    if emergency_only:
        q = q.filter(AuditEvent.is_emergency_override.is_(True))
    if action_type:
        q = q.filter(AuditEvent.action_type == action_type)
    if patient_health_id:
        p = db.query(Patient).filter(Patient.health_id == patient_health_id.strip().upper()).first()
        if not p:
            return []
        q = q.filter(AuditEvent.patient_id == p.id)

    events = q.order_by(AuditEvent.created_at.desc()).limit(limit).all()
    return [serialize_audit_event(db, ev) for ev in events]


@router.get("/ai-logs")
def list_ai_request_logs(
    current_user: User = Depends(require_roles("admin", "senior_doctor")),
    db: Session = Depends(get_db),
):
    logs = db.query(AIRequestLog).order_by(AIRequestLog.created_at.desc()).limit(100).all()
    out = []
    for row in logs:
        citations = []
        try:
            citations = json.loads(row.citations_json or "[]")
        except json.JSONDecodeError:
            pass
        out.append({
            "id": row.id,
            "user_id": row.user_id,
            "user_role": row.user_role,
            "hospital_id": row.hospital_id,
            "patient_id": row.patient_id,
            "encounter_id": row.encounter_id,
            "task_mode": row.task_mode,
            "provider_mode": row.provider_mode,
            "model_name": row.model_name,
            "status": row.status,
            "authorized_record_count": row.authorized_record_count,
            "citation_count": len(citations),
            "latency_ms": row.latency_ms,
            "created_at": row.created_at,
        })
    return out
