from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database import get_db
from app.models import User
from app.schemas import AIRequestPayload, AIResponseOut
from app.security import get_current_user
from app.services.ai.provider import get_ai_provider
from app.services.ai.service import execute_ai_task

router = APIRouter(prefix="/api/ai", tags=["AI Service Layer"])


@router.get("/status")
def get_ai_runtime_status():
    """Expose whether AI runs in Deterministic Demo Mode or a configured server-side LLM provider."""
    provider = get_ai_provider()
    settings = get_settings()
    is_demo = provider.__class__.__name__ == "DeterministicDemoAIProvider"
    return {
        "ai_provider_setting": settings.ai_provider,
        "is_demo_mode": is_demo,
        "active_mode": "deterministic_demo" if is_demo else provider.__class__.__name__,
        "note": (
            "Running in Deterministic Demo AI Mode (no external API key configured). Outputs are clearly marked as demo mode."
            if is_demo
            else "Running with configured server-side LLM provider adapter."
        ),
    }


@router.post("/execute", response_model=AIResponseOut)
def run_ai_task(
    payload: AIRequestPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return execute_ai_task(db, user=current_user, payload=payload)
