
"""AlgoScope FastAPI application."""
from __future__ import annotations

import os
import json
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from fastapi.middleware.cors import CORSMiddleware

from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.models import VideoStats
from app.engine.scoring import extract_signals
from app.engine.ranking import calculate_ranking
from app.engine.diagnosis import diagnose_video
from app.engine.simulation import simulate_changes


app = FastAPI(
    title="AlgoScope API",
    description=(
        "Transparent video-performance diagnostics and "
        "what-if ranking simulations."
    ),
    version="0.1.0",
)
allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
frontend_origin = os.getenv("FRONTEND_ORIGIN", "").strip().rstrip("/")
if frontend_origin:
    allowed_origins.append(frontend_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class SimulationRequest(BaseModel):
    """Request body for a video performance simulation."""

    model_config = ConfigDict(extra="forbid")

    stats: VideoStats
    changes: dict[str, Any]


class InvestigatorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stats: VideoStats
    question: str
    analysis: dict[str, Any] | None = None
    history: list[dict[str, str]] = Field(default_factory=list)


@app.get("/health")
def health_check() -> dict[str, str]:
    """Simple endpoint to confirm that the API is running."""
    return {
        "status": "ok",
        "service": "AlgoScope API",
    }


@app.post("/api/analyze")
def analyze_video(stats: VideoStats) -> dict[str, Any]:
    """Analyze video statistics and return signals, ranking, and diagnosis."""
    try:
        signals = extract_signals(stats)
        ranking = calculate_ranking(signals)
        diagnosis = diagnose_video(signals, ranking)

        return {
            "video_id": stats.video_id,
            "signals": signals.model_dump(),
            "ranking": ranking,
            "diagnosis": diagnosis,
        }

    except (ValueError, TypeError) as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc


@app.post("/api/simulate")
def simulate_video(request: SimulationRequest) -> dict[str, Any]:
    """Analyze a video and simulate hypothetical signal changes."""
    try:
        signals = extract_signals(request.stats)

        ranking = calculate_ranking(signals)
        diagnosis = diagnose_video(signals, ranking)

        simulation = simulate_changes(
            signals=signals,
            changes=request.changes,
        )

        return {
            "video_id": request.stats.video_id,
            "signals": signals.model_dump(),
            "ranking": ranking,
            "diagnosis": diagnosis,
            "simulation": simulation,
        }

    except (ValueError, TypeError) as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc


@app.post("/api/investigate")
def investigate_case(request: InvestigatorRequest) -> dict[str, Any]:
    """Answer a question grounded in the selected video evidence."""
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="Groq is not configured. Set GROQ_API_KEY in the backend environment and restart FastAPI.")
    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="Question cannot be empty.")
    if len(question) > 2000:
        raise HTTPException(status_code=422, detail="Question is too long (maximum 2,000 characters).")
    try:
        signals = extract_signals(request.stats)
        ranking = calculate_ranking(signals)
        diagnosis = diagnose_video(signals, ranking)
        evidence = {
    "signal_definitions": {
    "avd.raw": (
        "avg_view_duration_sec / video_length_sec; "
        "unitless proportion of video length watched on average. "
        "For example, 0.30 means 30% of the video length watched "
        "on average, not 0.30 seconds."
    ),
    "hook.raw": (
        "viewers_at_30s / views_started; "
        "fraction of views started reaching 30 seconds"
    ),
    "hook.value": (
        "smoothed retention transformed using odds saturation; "
        "not a viewer percentage"
    ),
},
    "video_stats": request.stats.model_dump(),
    "computed_signals": signals.model_dump(),
    "illustrative_ranking": ranking,
    "diagnosis": diagnosis,
    "latest_frontend_analysis": request.analysis,
}
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

 
    system_prompt = (
        "You are AlgoScope's AI Case Investigator, a careful analytics assistant. "
        "Answer the user's question using only the evidence JSON provided in this request. "
        "The evidence JSON is the sole source of video-specific facts.\n\n"

        "STRICT EVIDENCE RULES:\n"
        "1. Never invent, estimate, or assume a metric, count, percentage, benchmark, "
        "reliability value, retention point, diagnosis quote, or ranking contribution.\n"
        "2. Only report a value if it appears explicitly in the supplied evidence. "
        "If a value is missing, say it is unavailable.\n"
        "3. Do not invent retention counts or retention percentages. Only discuss "
        "retention if the evidence contains actual retention data.\n"
        "4. Do not create quotes and attribute them to AlgoScope's diagnosis. "
        "Only quote text that appears verbatim in the evidence.\n"
        "5. Distinguish raw video metrics from normalized signal scores. "
        "A normalized score such as 0.619 is not a raw CTR percentage. "
        "Use the raw CTR from video_stats when discussing actual CTR. "
        "If the meaning or scale of a value is unclear, explain that uncertainty.\n"
        "6. Treat ranking scores and signal contributions as outputs of AlgoScope's "
        "illustrative model, not YouTube's actual recommendation system.\n"
        "7. Do not claim a signal caused low performance. Use wording such as "
        "'suggests', 'may indicate', or 'is the strongest lead to investigate'.\n"
        "8. Do not claim high reliability, complete data, or a sufficient sample "
        "unless the evidence explicitly supports that claim.\n"
        "9. Do not claim to know YouTube's private recommendation algorithm. "
        "Never promise views, reach, or viral performance.\n\n"

        "RESPONSE FORMAT:\n"
        "Keep the answer concise and useful. Prefer these sections when relevant:\n"
        "**Priority:** The first thing to investigate.\n"
        "**Evidence:** Exact supported values and where they came from.\n"
        "**Interpretation:** What the evidence suggests, clearly labeled as inference.\n"
        "**Next experiment:** One practical test and what to measure.\n"
        "**Uncertainty:** Important missing data or limitations.\n\n"

        "Use a short table only when it improves clarity. Do not produce a large "
        "table for a simple question. If evidence is insufficient, do not guess; "
        "explain what data is needed next."

        "10. Preserve metric units exactly. Never append a percent sign to a "
        "decimal or normalized score unless the evidence defines it as a percentage. "
        "If a ratio is explicitly defined as a proportion, convert it correctly "
        "when useful (0.4167 = approximately 41.67%).\n"
        "11. Never derive viewer counts from a signal score. A count such as "
        "viewers_at_30s may only be reported if the exact count is present "
        "in the supplied evidence.\n"
        "12. Do not describe a raw signal as a percentage unless its definition "
        "and unit in the evidence support that interpretation.\n"
        "13. Recommend experiments that are feasible with the available platform "
        "features. Do not claim that an existing video's opening can be directly "
        "A/B-tested in place. If comparing separate uploads, clearly state that "
        "the results may be affected by differences in audience and distribution.\n"

        "14. Do not interpret a raw signal value as a percentage, viewer count, "
        "retention rate, or duration unless its definition in the supplied evidence "
        "explicitly establishes that unit and meaning.\n"
        "15. If a signal's definition is not included in the evidence, report its "
        "numeric value and describe it only as a signal score. Do not explain what "
        "the raw value represents.\n"
        "16. A benchmark comparison may identify a signal as below or above the "
        "model benchmark, but it does not prove a real-world cause.\n"
        "17. Reliability is a model confidence or reliability indicator only if "
        "the evidence defines it. Never describe it as proof that a diagnosis is true.\n"
        "18. An experiment result can support or weaken a hypothesis, but do not "
        "say it confirms causation unless the experiment design justifies that claim.\n"
        "19. Do not repeat the same metric in multiple sections unless needed. "
        "Avoid excessive precision; round scores to 3 decimal places and "
        "contributions to 2 decimal places when presenting them.\n"
        "Do not claim a signal is the lowest-scoring metric unless you "
        "compare it with all available normalized signals. Describe the "
        "largest negative contribution as the strongest potential issue "
        "within this illustrative model, not a proven cause of performance. "
        "Treat separate-upload comparisons as observational, because audience "
        "and distribution may differ.\n"
        "Compare raw rates with their raw-rate benchmarks. Do not compare "
        "normalized scores directly with raw-rate benchmarks. Only describe "
        "other signals as near or above benchmark when their values and "
        "benchmarks are explicitly present in the evidence.\n"
    )

    messages = [{"role":"system","content":system_prompt}]
    for item in request.history[-8:]:
        role = item.get("role")
        content = str(item.get("content", "")).strip()
        # Keep only the user's earlier questions for conversational context.
        # Never feed previous AI answers back as factual evidence.
        if role == "user" and content:
            messages.append({
                "role": "user",
                "content": content[:1500]
            })
    messages.append({"role":"user","content":"Video evidence JSON:\\n"+json.dumps(evidence,ensure_ascii=False,default=str)+"\\n\\nQuestion: "+question})
    model=os.getenv("GROQ_MODEL","openai/gpt-oss-120b").strip()
    payload=json.dumps({"model":model,"messages":messages,"temperature":0.25,"max_tokens":900}).encode()
    url = "https://api.groq.com/openai/v1/chat/completions"
    req = Request(
    url,
    data=payload,
    headers={
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": "AlgoScope/0.1",
    },
    method="POST",
)
    try:
        with urlopen(req,timeout=35) as response:
            result=json.loads(response.read().decode())
        answer=result["choices"][0]["message"]["content"].strip()
        if not answer: raise ValueError("Empty Groq response")
        return {"answer":answer,"model":model}
    except HTTPError as exc:
        detail=exc.read().decode(errors="replace")[:1000]
        raise HTTPException(status_code=502,detail=f"Groq API error ({exc.code}): {detail}") from exc
    except (URLError,TimeoutError) as exc:
        raise HTTPException(status_code=502,detail="Could not reach Groq. Check your connection and retry.") from exc
    except (KeyError,IndexError,ValueError,json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502,detail="Groq returned an unexpected response. Please retry.") from exc
