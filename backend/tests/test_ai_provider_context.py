import json

from app.services.ai.provider import _prepare_model_context, _select_model_context
from app.services.ai.types import RecordSnippet


def _document(source_id: str, title: str, date: str) -> RecordSnippet:
    return RecordSnippet(
        source_type="document",
        source_id=source_id,
        title=title,
        hospital_name="Patient Upload",
        date=date,
        section="Document (lab_report, text_extracted)",
        excerpt="Example extracted report content.",
        author="Patient",
        record_status="confirmed",
    )


def test_selected_document_is_prioritized_for_patient_explanation():
    older = _document("older", "Older report", "2025-01-01")
    selected = _document("selected", "Selected report", "2024-01-01")

    context = _select_model_context(
        [older, selected],
        "patient_explain",
        "Can you explain this?",
        preferred_document_id="selected",
    )

    assert context[0] == selected


def test_general_document_question_includes_most_recent_upload():
    profile = RecordSnippet(
        source_type="patient_profile",
        source_id="profile:demo",
        title="Patient Profile",
        hospital_name=None,
        date="2025-01-01",
        section="Profile",
        excerpt="No profile details.",
        author="Patient Profile",
        record_status="confirmed",
    )
    older = _document("older", "Older report", "2024-01-01")
    latest = _document("latest", "Latest report", "2025-02-01")

    context = _select_model_context(
        [profile, older, latest],
        "patient_explain",
        "Please explain my uploaded document",
    )

    assert latest in context


def test_selected_document_context_keeps_text_beyond_short_preview():
    long_text = ("Report details. " * 120) + "Later page result: 7.4 units."
    document = _document("long-report", "Long report", "2025-02-01")
    document.excerpt = long_text

    _, _, context_json = _prepare_model_context(
        [document],
        "patient_explain",
        "Explain this upload",
        preferred_document_id="long-report",
    )

    assert "Later page result: 7.4 units." in json.loads(context_json)[0]["excerpt"]
