"""Local customer-intelligence service.

The Node API already computes RFM segments and a labeled heuristic churn score.
This service is the Python path for the same heuristic, and it loads a
scikit-learn model only when a trained file is present. It does not invent
accuracy numbers.
"""

from pathlib import Path

import numpy as np
from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="LoyaltyAI intelligence", version="0.1.0")
MODEL_PATH = Path(__file__).with_name("churn_model.joblib")


class ChurnRequest(BaseModel):
    recency_days: float = Field(ge=0)
    tenure_days: float = Field(ge=0)
    frequency: int = Field(ge=0)
    monetary_cents: int = Field(ge=0)
    median_interval_days: float | None = None


def heuristic(body: ChurnRequest) -> dict:
    interval = body.median_interval_days or 14
    ratio = body.recency_days / max(interval, 1)
    score = min(0.95, max(0.05, 0.15 + ratio * 0.2))
    if body.frequency == 0 and body.tenure_days > 30:
        score = max(score, 0.7)
    category = "low" if score < 0.35 else "medium" if score < 0.65 else "high"
    return {
        "churn_probability": round(score, 2),
        "risk_category": category,
        "is_heuristic": True,
        "model_version": "heuristic-v1",
        "factors": [
            {"label": "days since last visit", "value": body.recency_days},
            {"label": "completed purchases", "value": body.frequency},
        ],
    }


@app.get("/health")
def health() -> dict:
    return {"ok": True, "model_loaded": MODEL_PATH.exists()}


@app.post("/v1/churn")
def churn(body: ChurnRequest) -> dict:
    if not MODEL_PATH.exists():
        return heuristic(body)
    import joblib

    model = joblib.load(MODEL_PATH)
    features = np.array([[body.recency_days, body.tenure_days, body.frequency, body.monetary_cents, body.median_interval_days or 14]])
    probability = float(model.predict_proba(features)[0][1])
    category = "low" if probability < 0.35 else "medium" if probability < 0.65 else "high"
    return {
        "churn_probability": round(probability, 2),
        "risk_category": category,
        "is_heuristic": False,
        "model_version": "sklearn-file",
        "factors": [{"label": "trained model file", "value": MODEL_PATH.name}],
        "note": "This score is from a local model file. It is not a published accuracy claim.",
    }
