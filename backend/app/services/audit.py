import json
from typing import Any, Optional
from sqlalchemy.orm import Session
from app.models import AuditEvent, User


def log_audit_event(
    db: Session,
    *,
    actor: Optional[User],
    action_type: str,
    target_type: str,
    target_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    encounter_id: Optional[str] = None,
    document_id: Optional[str] = None,
    hospital_context: Optional[str] = None,
    is_emergency_override: bool = False,
    reason: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
    actor_role_override: Optional[str] = None,
) -> AuditEvent:
    event = AuditEvent(
        actor_user_id=actor.id if actor else None,
        actor_role=actor_role_override or (actor.role if actor else "system"),
        actor_hospital_id=actor.hospital_id if actor else None,
        patient_id=patient_id,
        encounter_id=encounter_id,
        document_id=document_id,
        action_type=action_type,
        target_type=target_type,
        target_id=target_id,
        hospital_context=hospital_context,
        is_emergency_override=is_emergency_override,
        reason=reason,
        details_json=json.dumps(details or {}),
    )
    db.add(event)
    return event
