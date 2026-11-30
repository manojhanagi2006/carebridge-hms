import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database import get_db
from app.models import Document, Encounter, Patient, ReportClassification, User
from app.schemas import ClassificationReviewRequest, DocumentConfirmRequest, DocumentOut
from app.security import require_roles
from app.serializers import serialize_document
from app.services.access_control import ensure_patient_access, find_patient_by_identifier
from app.services.audit import log_audit_event
from app.services.document_processor import (
    extract_document_content,
    infer_structured_fields,
    propose_document_classification,
    sha256_bytes,
)

router = APIRouter(prefix="/api/documents", tags=["Documents & OCR"])

ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".csv"}
MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB


def _safe_filename(name: str) -> str:
    clean = Path(name or "document").name
    return "".join(ch if ch.isalnum() or ch in ("-", "_", ".") else "_" for ch in clean) or "document.bin"


@router.post("/upload", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    title: str = Form(...),
    patient_health_id: Optional[str] = Form(default=None),
    encounter_id: Optional[str] = Form(default=None),
    replace_document_id: Optional[str] = Form(default=None),
    manual_text_note: Optional[str] = Form(default=None),
    current_user: User = Depends(require_roles("patient", "junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """
    Store uploaded document privately on the backend (never in public static directories).
    Runs text extraction / OCR when available; never claims OCR succeeded when unavailable.
    """
    settings = get_settings()

    if current_user.role == "patient":
        if not current_user.patient_profile:
            raise HTTPException(status_code=404, detail="Patient profile not found.")
        patient = current_user.patient_profile
        if patient_health_id and patient_health_id.strip().upper() != patient.health_id:
            raise HTTPException(status_code=403, detail="Patients may only upload documents to their own profile.")
        source_origin = "patient_upload"
        hosp_id = None
    else:
        if not patient_health_id:
            raise HTTPException(status_code=400, detail="patient_health_id is required for staff uploads.")
        patient, _ = find_patient_by_identifier(db, health_id=patient_health_id)
        ensure_patient_access(
            db,
            user=current_user,
            patient=patient,
            audit_cross_hospital=False,
            target_type="document_upload",
        )
        source_origin = "staff_upload"
        hosp_id = current_user.hospital_id

    if encounter_id:
        enc = db.query(Encounter).filter(Encounter.id == encounter_id, Encounter.patient_id == patient.id).first()
        if not enc:
            raise HTTPException(status_code=404, detail="Encounter not found for this patient.")

    raw_name = _safe_filename(file.filename or "upload.bin")
    ext = Path(raw_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}.",
        )

    content_bytes = await file.read()
    if not content_bytes or len(content_bytes) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="File is empty or exceeds 10 MB limit.")

    doc_uuid = str(uuid.uuid4())
    rel_path = f"{patient.id}/{doc_uuid}_{raw_name}"
    abs_path = settings.upload_path / rel_path
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    abs_path.write_bytes(content_bytes)

    extraction = extract_document_content(abs_path, file.content_type or "application/octet-stream", raw_name)
    extracted_text = extraction["extracted_text"]
    extracted_fields = extraction["extracted_fields"]
    ocr_status = extraction["ocr_status"]
    ocr_confidence = extraction["ocr_confidence"]
    ocr_provider = extraction["ocr_provider"]

    if not extracted_text and manual_text_note and manual_text_note.strip():
        extracted_text = manual_text_note.strip()
        extracted_fields = infer_structured_fields(extracted_text)
        ocr_status = "manually_entered"
        ocr_confidence = None
        ocr_provider = "manual_entry_ocr_unavailable"

    if replace_document_id:
        old_doc = (
            db.query(Document)
            .filter(Document.id == replace_document_id, Document.patient_id == patient.id)
            .first()
        )
        if old_doc:
            old_doc.is_superseded = True

    doc = Document(
        id=doc_uuid,
        patient_id=patient.id,
        encounter_id=encounter_id,
        hospital_id=hosp_id,
        uploaded_by_user_id=current_user.id,
        source_origin=source_origin,
        title=title.strip(),
        original_filename=raw_name,
        stored_rel_path=rel_path,
        mime_type=file.content_type or "application/octet-stream",
        file_size=len(content_bytes),
        sha256_hash=sha256_bytes(content_bytes),
        ocr_status=ocr_status,
        ocr_confidence=ocr_confidence,
        ocr_provider=ocr_provider,
        extracted_text=extracted_text,
        extracted_fields_json=json.dumps(extracted_fields),
        patient_confirmation_status="confirmed" if source_origin == "staff_upload" else "needs_review",
        confirmed_at=datetime.now(timezone.utc) if source_origin == "staff_upload" else None,
    )
    db.add(doc)
    db.flush()

    cls_proposal = propose_document_classification(extracted_text or title, raw_name)
    classification = ReportClassification(
        document_id=doc.id,
        proposed_category=cls_proposal["proposed_category"],
        confidence=cls_proposal["confidence"],
        rationale=cls_proposal["rationale"],
        status="ai_proposed",
    )
    db.add(classification)

    log_audit_event(
        db,
        actor=current_user,
        action_type="DOCUMENT_UPLOADED",
        target_type="document",
        target_id=doc.id,
        patient_id=patient.id,
        encounter_id=encounter_id,
        document_id=doc.id,
        hospital_context=current_user.hospital.name if current_user.hospital else "Patient Portal",
        details={
            "filename": raw_name,
            "ocr_status": ocr_status,
            "proposed_category": cls_proposal["proposed_category"],
        },
    )
    db.commit()
    db.refresh(doc)
    return serialize_document(doc)


@router.post("/{document_id}/confirm", response_model=DocumentOut)
def patient_confirm_or_correct_document(
    document_id: str,
    payload: DocumentConfirmRequest,
    current_user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Require the patient to review/correct extracted or manual details before marking as confirmed record data."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    ensure_patient_access(db, user=current_user, patient=patient, target_type="document", target_id=doc.id)

    doc.extracted_text = payload.extracted_text.strip()
    fields = payload.extracted_fields or infer_structured_fields(doc.extracted_text)
    doc.extracted_fields_json = json.dumps(fields)
    if doc.ocr_status == "ocr_unavailable_manual_required" and doc.extracted_text:
        doc.ocr_status = "manually_entered"
        doc.ocr_provider = "manual_entry_ocr_unavailable"

    doc.patient_confirmation_status = payload.confirmation_status
    doc.confirmed_at = datetime.now(timezone.utc) if payload.confirmation_status == "confirmed" else None

    if payload.confirmed_category and doc.classification:
        doc.classification.confirmed_category = payload.confirmed_category
        doc.classification.status = (
            "confirmed"
            if payload.confirmed_category == doc.classification.proposed_category
            else "corrected"
        )
        doc.classification.reviewed_by_user_id = current_user.id
        doc.classification.reviewed_at = datetime.now(timezone.utc)

    log_audit_event(
        db,
        actor=current_user,
        action_type="PATIENT_DOCUMENT_REVIEWED",
        target_type="document",
        target_id=doc.id,
        patient_id=patient.id,
        document_id=doc.id,
        details={"confirmation_status": payload.confirmation_status, "ocr_status": doc.ocr_status},
    )
    db.commit()
    db.refresh(doc)
    return serialize_document(doc)


@router.post("/{document_id}/classify", response_model=DocumentOut)
def doctor_review_classification(
    document_id: str,
    payload: ClassificationReviewRequest,
    current_user: User = Depends(require_roles("junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """Junior or senior doctor confirms or corrects the AI-proposed report category."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    ensure_patient_access(db, user=current_user, patient=patient, target_type="document", target_id=doc.id)

    if not doc.classification:
        doc.classification = ReportClassification(
            document_id=doc.id,
            proposed_category=payload.confirmed_category,
            confidence=1.0,
            rationale="Clinician classified directly.",
            status="confirmed",
        )
        db.add(doc.classification)

    doc.classification.confirmed_category = payload.confirmed_category
    doc.classification.status = (
        "confirmed" if payload.confirmed_category == doc.classification.proposed_category else "corrected"
    )
    doc.classification.reviewed_by_user_id = current_user.id
    doc.classification.reviewed_at = datetime.now(timezone.utc)

    log_audit_event(
        db,
        actor=current_user,
        action_type="REPORT_CLASSIFICATION_REVIEWED",
        target_type="document",
        target_id=doc.id,
        patient_id=patient.id,
        document_id=doc.id,
        hospital_context=current_user.hospital.name if current_user.hospital else None,
        details={"confirmed_category": payload.confirmed_category, "status": doc.classification.status},
    )
    db.commit()
    db.refresh(doc)
    return serialize_document(doc)


@router.get("/{document_id}/file")
def download_private_document_file(
    document_id: str,
    current_user: User = Depends(require_roles("patient", "junior_doctor", "senior_doctor")),
    db: Session = Depends(get_db),
):
    """Serve stored document bytes ONLY after role + hospital consent verification."""
    settings = get_settings()
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    ensure_patient_access(
        db,
        user=current_user,
        patient=patient,
        audit_cross_hospital=True,
        target_type="document_file",
        target_id=doc.id,
    )

    abs_path = (settings.upload_path / doc.stored_rel_path).resolve()
    upload_root = settings.upload_path.resolve()
    if not str(abs_path).startswith(str(upload_root)) or not abs_path.exists():
        raise HTTPException(status_code=404, detail="Stored document file missing on server.")

    log_audit_event(
        db,
        actor=current_user,
        action_type="DOCUMENT_FILE_ACCESSED",
        target_type="document",
        target_id=doc.id,
        patient_id=patient.id,
        document_id=doc.id,
        hospital_context=current_user.hospital.name if current_user.hospital else "Patient Portal",
    )
    db.commit()

    return FileResponse(
        path=str(abs_path),
        media_type=doc.mime_type,
        filename=doc.original_filename,
        headers={"Content-Disposition": f'inline; filename="{doc.original_filename}"'},
    )
