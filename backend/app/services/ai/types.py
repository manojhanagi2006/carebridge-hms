from dataclasses import dataclass, field
from typing import Any, Literal, Optional


@dataclass
class RecordSnippet:
    source_type: Literal[
        "document",
        "encounter",
        "treatment_plan",
        "prescription",
        "patient_profile",
        "general_help",
    ]
    source_id: str
    title: str
    hospital_name: Optional[str]
    date: str
    section: str
    excerpt: str
    author: Optional[str]
    record_status: str
    category: Optional[str] = None
    checklist_match_tags: list[str] = field(default_factory=list)


@dataclass
class ProviderResult:
    provider_mode: str
    model_name: str
    is_demo_mode: bool
    status: str
    answer_or_draft: str
    structured_items: list[dict[str, Any]]
    cited_source_ids: list[str]
