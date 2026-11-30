import hashlib
import shutil
from pathlib import Path
from typing import Any
from pypdf import PdfReader
from PIL import Image
import pytesseract
from app.config import get_settings


CATEGORY_RULES: list[tuple[str, list[str], str]] = [
    (
        "lab_report",
        ["hemoglobin", "wbc", "platelet", "lipid", "cholesterol", "ldl", "hdl", "glucose", "creatinine", "troponin", "lab", "reference range", "cbc", "panel"],
        "Matched laboratory analytes, reference ranges, or hematology panel terms.",
    ),
    (
        "prescription",
        ["rx", "tab.", "tablet", "capsule", "mg", "twice daily", "once daily", "dosage", "sig:", "prescribed", "refill", "amlodipine", "atorvastatin", "salbutamol"],
        "Matched medication dosage, frequency, or prescription signature terms.",
    ),
    (
        "discharge_summary",
        ["discharge summary", "admission date", "discharge date", "hospital course", "condition at discharge", "follow-up", "final diagnosis", "summary of care"],
        "Matched inpatient/emergency discharge summary and hospital course headers.",
    ),
    (
        "imaging_report",
        ["x-ray", "chest radiograph", "ct scan", "mri", "ultrasound", "ecg", "ekg", "echocardiogram", "impression:", "findings:", "radiology"],
        "Matched diagnostic imaging or ECG interpretation terminology.",
    ),
    (
        "referral",
        ["referring physician", "referral", "consultation request", "reason for transfer", "transferred from"],
        "Matched clinical referral or inter-facility transfer terminology.",
    ),
]


def _resolve_tesseract_binary() -> str | None:
    settings = get_settings()
    if settings.tesseract_cmd and Path(settings.tesseract_cmd).exists():
        return settings.tesseract_cmd
    return shutil.which("tesseract")


def extract_document_content(file_path: Path, mime_type: str, filename: str) -> dict[str, Any]:
    """
    Extract text honestly without fabricating OCR results.
    - PDFs: uses pypdf to read embedded text layer.
    - Plain text: reads UTF-8 text.
    - Images: runs pytesseract ONLY if Tesseract binary is installed; otherwise flags ocr_unavailable_manual_required.
    """
    ext = Path(filename).suffix.lower()

    if mime_type == "text/plain" or ext in (".txt", ".md", ".csv"):
        text = file_path.read_text(encoding="utf-8", errors="replace").strip()
        if text:
            return {
                "ocr_status": "text_extracted",
                "ocr_confidence": 0.99,
                "ocr_provider": "plain_text_reader",
                "extracted_text": text,
                "extracted_fields": infer_structured_fields(text),
            }
        return {
            "ocr_status": "ocr_unavailable_manual_required",
            "ocr_confidence": None,
            "ocr_provider": "plain_text_reader_empty",
            "extracted_text": "",
            "extracted_fields": {},
        }

    if mime_type == "application/pdf" or ext == ".pdf":
        try:
            reader = PdfReader(str(file_path))
            pages_text: list[str] = []
            for idx, page in enumerate(reader.pages, start=1):
                page_txt = (page.extract_text() or "").strip()
                if page_txt:
                    pages_text.append(f"[Page {idx}]\n{page_txt}")
            combined = "\n\n".join(pages_text).strip()
            if len(combined) >= 15:
                return {
                    "ocr_status": "text_extracted",
                    "ocr_confidence": 0.94,
                    "ocr_provider": "pypdf_text_extractor",
                    "extracted_text": combined,
                    "extracted_fields": infer_structured_fields(combined),
                }
            return {
                "ocr_status": "ocr_unavailable_manual_required",
                "ocr_confidence": None,
                "ocr_provider": "pypdf_no_embedded_text_ocr_unavailable",
                "extracted_text": "",
                "extracted_fields": {},
            }
        except Exception:
            return {
                "ocr_status": "failed",
                "ocr_confidence": None,
                "ocr_provider": "pypdf_error",
                "extracted_text": "",
                "extracted_fields": {},
            }

    if mime_type.startswith("image/") or ext in (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff"):
        tesseract_bin = _resolve_tesseract_binary()
        if not tesseract_bin:
            return {
                "ocr_status": "ocr_unavailable_manual_required",
                "ocr_confidence": None,
                "ocr_provider": "none_tesseract_not_installed",
                "extracted_text": "",
                "extracted_fields": {},
            }
        try:
            pytesseract.pytesseract.tesseract_cmd = tesseract_bin
            with Image.open(file_path) as img:
                text = pytesseract.image_to_string(img).strip()
            if len(text) >= 10:
                return {
                    "ocr_status": "ocr_completed",
                    "ocr_confidence": 0.82,
                    "ocr_provider": "tesseract_ocr",
                    "extracted_text": text,
                    "extracted_fields": infer_structured_fields(text),
                }
            return {
                "ocr_status": "ocr_unavailable_manual_required",
                "ocr_confidence": 0.25,
                "ocr_provider": "tesseract_ocr_low_yield",
                "extracted_text": text,
                "extracted_fields": infer_structured_fields(text) if text else {},
            }
        except Exception:
            return {
                "ocr_status": "ocr_unavailable_manual_required",
                "ocr_confidence": None,
                "ocr_provider": "tesseract_ocr_error",
                "extracted_text": "",
                "extracted_fields": {},
            }

    return {
        "ocr_status": "ocr_unavailable_manual_required",
        "ocr_confidence": None,
        "ocr_provider": "unsupported_format_manual_entry",
        "extracted_text": "",
        "extracted_fields": {},
    }


def infer_structured_fields(text: str) -> dict[str, Any]:
    fields: dict[str, Any] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if ":" in line and len(line) <= 160:
            key, val = line.split(":", 1)
            k_clean = key.strip()
            v_clean = val.strip()
            if 2 <= len(k_clean) <= 40 and v_clean and not k_clean.startswith("[Page"):
                fields[k_clean] = v_clean
                if len(fields) >= 12:
                    break
    return fields


def propose_document_classification(text: str, filename: str) -> dict[str, Any]:
    haystack = f"{filename} {text}".lower()
    best_cat = "other"
    best_hits = 0
    best_rationale = "No strong clinical document keywords detected; classified as 'other' for human review."

    for category, keywords, rationale in CATEGORY_RULES:
        hits = sum(1 for kw in keywords if kw in haystack)
        if hits > best_hits:
            best_hits = hits
            best_cat = category
            best_rationale = rationale

    if best_hits == 0:
        confidence = 0.35 if text.strip() else 0.2
    else:
        confidence = round(min(0.95, 0.55 + best_hits * 0.1), 2)

    return {
        "proposed_category": best_cat,
        "confidence": confidence,
        "rationale": best_rationale,
    }


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
