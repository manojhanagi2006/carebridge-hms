import json
from types import SimpleNamespace

import httpx
import pytest

import app.services.ai.provider as ai_provider
from app.services.ai.provider import (
    AIProviderUnavailableError,
    GeminiProvider,
    _prepare_model_context,
    _select_model_context,
)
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


def test_patient_summary_is_included_for_general_health_questions():
    profile = RecordSnippet(
        source_type="patient_profile",
        source_id="profile:demo",
        title="Patient Profile",
        hospital_name=None,
        date="2025-01-01",
        section="Profile",
        excerpt="Allergies: None recorded. Chronic conditions: asthma.",
        author="Patient Profile",
        record_status="confirmed",
    )
    document = _document("report", "Blood test report", "2025-02-01")

    context = _select_model_context(
        [document, profile],
        "patient_explain",
        "What can trigger seasonal allergies?",
    )

    assert context[0] == profile


def test_patient_explain_requires_gemini_even_when_demo_mode_is_selected(monkeypatch):
    monkeypatch.setattr(
        ai_provider,
        "get_settings",
        lambda: SimpleNamespace(ai_provider="demo", gemini_api_key=" "),
    )

    with pytest.raises(AIProviderUnavailableError, match="No demo answer was generated"):
        ai_provider.get_ai_provider("patient_explain")


def test_patient_explain_uses_gemini_when_general_ai_mode_is_demo(monkeypatch):
    monkeypatch.setattr(
        ai_provider,
        "get_settings",
        lambda: SimpleNamespace(
            ai_provider="demo",
            gemini_api_key="configured-key",
            gemini_model="gemini-test",
            gemini_fallback_model="gemini-test-fallback",
        ),
    )

    provider = ai_provider.get_ai_provider("patient_explain")

    assert isinstance(provider, GeminiProvider)


def test_gemini_failure_does_not_return_a_demo_answer(monkeypatch):
    class FailedResponse:
        def raise_for_status(self):
            request = httpx.Request("POST", "https://example.test")
            response = httpx.Response(500, request=request)
            raise httpx.HTTPStatusError("provider failure", request=request, response=response)

    class FailedClient:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, *_args, **_kwargs):
            return FailedResponse()

    monkeypatch.setattr(ai_provider.httpx, "Client", lambda **_kwargs: FailedClient())
    provider = GeminiProvider("test-key", "test-model", "test-fallback")

    with pytest.raises(AIProviderUnavailableError, match="Gemini API returned HTTP 500"):
        provider.run_task(
            task_mode="patient_explain",
            snippets=[],
            question="What can I do for a mild sore throat?",
            extra_context={},
        )


def test_gemini_tries_fallback_model_when_primary_returns_not_found(monkeypatch):
    class Response:
        def __init__(self, status_code):
            self.status_code = status_code

        def raise_for_status(self):
            if self.status_code == 404:
                request = httpx.Request("POST", "https://example.test")
                response = httpx.Response(404, request=request)
                raise httpx.HTTPStatusError("model not found", request=request, response=response)

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {"answer_or_draft": "Gemini answer", "cited_source_ids": []}
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

    class Client:
        def __init__(self):
            self.calls = 0

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, *_args, **_kwargs):
            self.calls += 1
            return Response(404 if self.calls == 1 else 200)

    client = Client()
    client_options = {}

    def create_client(**kwargs):
        client_options.update(kwargs)
        return client

    monkeypatch.setattr(ai_provider.httpx, "Client", create_client)
    provider = GeminiProvider("test-key", "missing-model", "working-model")

    result = provider.run_task(
        task_mode="patient_explain",
        snippets=[],
        question="What can I do for a mild sore throat?",
        extra_context={},
    )

    assert result.model_name == "working-model"
    assert result.answer_or_draft == "Gemini answer"
    assert client_options["timeout"].read == 60.0
    assert client_options["timeout"].connect == 10.0


def test_patient_summary_includes_prescriptions_plans_and_encounters_for_remedy_questions():
    profile = RecordSnippet(
        source_type="patient_profile",
        source_id="profile:demo",
        title="Patient Profile",
        hospital_name=None,
        date="2025-01-01",
        section="Profile",
        excerpt="Age/DOB: 42 yrs. Chronic conditions: Essential Hypertension.",
        author="Patient Profile",
        record_status="confirmed",
    )
    rx = RecordSnippet(
        source_type="prescription",
        source_id="rx-1",
        title="Prescription: Amlodipine 5 mg",
        hospital_name="Northstar General",
        date="2025-02-10",
        section="Once daily",
        excerpt="Amlodipine 5 mg once daily.",
        author="Dr. Rao",
        record_status="signed_by_senior",
    )
    plan = RecordSnippet(
        source_type="treatment_plan",
        source_id="tp-1",
        title="Signed Senior Treatment Plan",
        hospital_name="Northstar General",
        date="2025-02-10",
        section="Plan",
        excerpt="Low-sodium diet counseling and twice-daily home BP log.",
        author="Dr. Rao",
        record_status="signed_by_senior",
    )
    encounter = RecordSnippet(
        source_type="encounter",
        source_id="enc-1",
        title="Emergency Encounter",
        hospital_name="Northstar General",
        date="2025-02-11",
        section="Vitals",
        excerpt="Brief lightheadedness upon standing.",
        author="Dr. Verma",
        record_status="more_info_requested",
    )

    context = _select_model_context(
        [encounter, rx, plan, profile],
        "patient_explain",
        "What precautions and home remedies help with a mild cold?",
    )

    assert context[0] == profile
    assert rx in context
    assert plan in context
    assert encounter in context


def test_gemini_tries_fallback_model_when_primary_times_out(monkeypatch):
    class OkResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {"answer_or_draft": "Fallback Gemini answer", "cited_source_ids": []}
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

    class Client:
        def __init__(self):
            self.calls = 0

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, *_args, **_kwargs):
            self.calls += 1
            if self.calls == 1:
                raise httpx.ReadTimeout("timed out")
            return OkResponse()

    client = Client()
    monkeypatch.setattr(ai_provider.httpx, "Client", lambda **_kwargs: client)
    provider = GeminiProvider("test-key", "slow-model", "fast-fallback")

    result = provider.run_task(
        task_mode="patient_explain",
        snippets=[],
        question="What home remedies help with mild acidity?",
        extra_context={},
    )

    assert result.model_name == "fast-fallback"
    assert result.is_demo_mode is False
    assert result.answer_or_draft == "Fallback Gemini answer"


def test_gemini_patient_explain_extracts_structured_sections(monkeypatch):
    class OkResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "answer_or_draft": "A mild **fever** often improves with rest and **hydration** [R1].",
                                            "cited_source_ids": [],
                                            "keywords": ["Mild Fever", "Paracetamol", "Hydration"],
                                            "symptoms": ["Body ache", "Warm skin"],
                                            "precautions": ["Avoid **NSAIDs** due to hypertension"],
                                            "home_remedies": ["Drink plenty of **water** or clear fluids"],
                                            "tablets": [
                                                {
                                                    "name": "Paracetamol",
                                                    "purpose": "Mild fever relief",
                                                    "note": "Confirm dose with a pharmacist.",
                                                }
                                            ],
                                            "summary_suggestions": ["Monitor blood pressure while unwell"],
                                            "when_to_seek_care": ["Fever above 103 F or breathing trouble"],
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            }

    class Client:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, *_args, **_kwargs):
            return OkResponse()

    monkeypatch.setattr(ai_provider.httpx, "Client", lambda **_kwargs: Client())
    provider = GeminiProvider("test-key", "gemini-3.5-flash-lite", "gemini-flash-lite-latest")

    result = provider.run_task(
        task_mode="patient_explain",
        snippets=[],
        question="Home remedies and tablets for mild fever",
        extra_context={},
    )

    assert "[R1]" not in result.answer_or_draft
    section_types = [item["section_type"] for item in result.structured_items]
    assert section_types == [
        "keywords",
        "symptoms",
        "precautions",
        "home_remedies",
        "tablets",
        "summary_suggestions",
        "when_to_seek_care",
    ]
    tablets_section = next(item for item in result.structured_items if item["section_type"] == "tablets")
    assert tablets_section["items"][0]["name"] == "Paracetamol"
