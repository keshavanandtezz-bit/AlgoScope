
"""Evidence-based video performance diagnosis for AlgoScope.

This module interprets normalized signals (0.0 to 1.0).
It does not claim to reproduce YouTube's private recommendation algorithm.
"""

from __future__ import annotations

import math
from typing import Any


# A signal below this value is treated as a potential weakness.
WEAK_THRESHOLD = 0.35

# A signal above this value is treated as a relative strength.
STRONG_THRESHOLD = 0.75


SIGNAL_RULES = {
    "ctr": {
        "name": "Click-through rate",
        "weak_title": "Packaging may not be attracting clicks",
        "weak_explanation": (
            "The CTR signal is relatively low. The title or thumbnail may not "
            "be communicating the video's value clearly enough to viewers."
        ),
        "recommendation": (
            "Review the title and thumbnail together. Make the video's main "
            "benefit clear and ensure the thumbnail supports the title."
        ),
        "strong_title": "Video packaging is a relative strength",
        "strong_explanation": (
            "The CTR signal is strong compared with the benchmark used by "
            "AlgoScope."
        ),
    },
    "avd": {
        "name": "Average view duration",
        "weak_title": "Viewers may not be watching for long",
        "weak_explanation": (
            "The average-view-duration signal is relatively low. The video "
            "may not be maintaining attention throughout its length."
        ),
        "recommendation": (
            "Remove unnecessary pauses, improve pacing, and deliver the "
            "promised value earlier in the video."
        ),
        "strong_title": "Watch duration is a relative strength",
        "strong_explanation": (
            "The average-view-duration signal is strong compared with the "
            "benchmark used by AlgoScope."
        ),
    },
    "hook": {
        "name": "Opening hook",
        "weak_title": "The opening may be losing viewers",
        "weak_explanation": (
            "The hook signal is relatively low. Viewers may not be getting "
            "a compelling reason to continue watching in the opening."
        ),
        "recommendation": (
            "Start with the key question, result, conflict, or payoff. "
            "Avoid a long introduction before the video becomes useful."
        ),
        "strong_title": "The opening hook is a relative strength",
        "strong_explanation": (
            "The hook signal suggests the opening is doing a good job of "
            "holding viewers' initial attention."
        ),
    },
    "engagement": {
        "name": "Engagement",
        "weak_title": "Viewer interaction may be limited",
        "weak_explanation": (
            "The engagement signal is relatively low. Viewers may be watching "
            "without taking many measurable interaction actions."
        ),
        "recommendation": (
            "Give viewers a natural reason to respond, such as a specific "
            "question or a useful point worth discussing."
        ),
        "strong_title": "Engagement is a relative strength",
        "strong_explanation": (
            "The engagement signal is strong compared with the benchmark "
            "used by AlgoScope."
        ),
    },
    "freshness": {
        "name": "Freshness",
        "weak_title": "The video may be past its initial freshness window",
        "weak_explanation": (
            "The freshness signal is relatively low. This can happen as a "
            "video ages, depending on the freshness model and content type."
        ),
        "recommendation": (
            "If the topic is still relevant, consider updating related "
            "content or creating a new video with a timely angle."
        ),
        "strong_title": "The video has a strong freshness signal",
        "strong_explanation": (
            "The freshness signal is high according to AlgoScope's configured "
            "freshness model."
        ),
    },
    "audience_match": {
        "name": "Audience match",
        "weak_title": "The video may not match its intended audience",
        "weak_explanation": (
            "The audience-match signal is relatively low. The topic, title, "
            "or content may not align closely with the viewers being reached."
        ),
        "recommendation": (
            "Make the intended audience and topic more specific. Check that "
            "the title, thumbnail, and actual video content are consistent."
        ),
        "strong_title": "Audience match is a relative strength",
        "strong_explanation": (
            "The audience-match signal suggests the content aligns well with "
            "its intended audience."
        ),
    },
    "velocity": {
        "name": "View velocity",
        "weak_title": "Early view growth may be slow",
        "weak_explanation": (
            "The view-velocity signal is relatively low compared with the "
            "configured benchmark."
        ),
        "recommendation": (
            "Review how the video is being introduced to its intended "
            "audience. Share it where it is genuinely relevant, rather than "
            "using unrelated or misleading promotion."
        ),
        "strong_title": "View velocity is a relative strength",
        "strong_explanation": (
            "The view-velocity signal is strong compared with the benchmark "
            "used by AlgoScope."
        ),
    },
}


def _to_dict(value: Any) -> dict[str, Any]:
    """Convert a Pydantic model or mapping into a dictionary."""
    if isinstance(value, dict):
        return value

    if hasattr(value, "model_dump"):
        return value.model_dump()

    if hasattr(value, "dict"):
        return value.dict()

    raise TypeError("Expected a dictionary or a model with model_dump().")


def _get_signal_value(signal: Any) -> float | None:
    """Return a valid normalized signal value, or None if unavailable."""
    if signal is None:
        return None

    if isinstance(signal, dict):
        value = signal.get("value")
        status = signal.get("status")
    else:
        value = getattr(signal, "value", None)
        status = getattr(signal, "status", None)

    if value is None:
        return None

    if status in {"missing", "not_applicable", "insufficient_data"}:
        return None

    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None

    if not math.isfinite(value):
        return None

    return max(0.0, min(1.0, float(value)))


def _get_reliability(signal: Any) -> float:
    """Return the signal's reliability as a value between 0 and 1."""
    if isinstance(signal, dict):
        reliability = signal.get("reliability", 0.0)
    else:
        reliability = getattr(signal, "reliability", 0.0)

    if (
        isinstance(reliability, bool)
        or not isinstance(reliability, (int, float))
        or not math.isfinite(reliability)
    ):
        return 0.0

    return max(0.0, min(1.0, float(reliability)))


def _get_signal_notes(signal: Any) -> list[str]:
    """Return any notes attached to a signal."""
    if isinstance(signal, dict):
        notes = signal.get("notes", [])
    else:
        notes = getattr(signal, "notes", [])

    if isinstance(notes, str):
        return [notes] if notes else []

    if isinstance(notes, (list, tuple)):
        return [str(note) for note in notes if note]

    return []


def diagnose_video(
    signals: Any,
    ranking: dict[str, Any],
) -> dict[str, Any]:
    """Generate transparent findings and recommendations.

    Args:
        signals: SignalSet model or dictionary containing signal results.
        ranking: Output dictionary from calculate_ranking().

    Returns:
        A dictionary containing the diagnosis summary, findings,
        strengths, data quality, and recommended next actions.
    """
    signal_data = _to_dict(signals)

    findings: list[dict[str, Any]] = []
    strengths: list[dict[str, Any]] = []
    unavailable_signals: list[str] = []
    available_count = 0

    for signal_name, rule in SIGNAL_RULES.items():
        signal = signal_data.get(signal_name)
        value = _get_signal_value(signal)

        if value is None:
            unavailable_signals.append(signal_name)
            continue

        available_count += 1
        reliability = _get_reliability(signal)
        notes = _get_signal_notes(signal)

        if value < WEAK_THRESHOLD:
            findings.append(
                {
                    "signal": signal_name,
                    "name": rule["name"],
                    "severity": "high" if value < 0.20 else "medium",
                    "value": round(value, 4),
                    "reliability": round(reliability, 4),
                    "title": rule["weak_title"],
                    "explanation": rule["weak_explanation"],
                    "recommendation": rule["recommendation"],
                    "evidence_notes": notes,
                }
            )

        elif value >= STRONG_THRESHOLD:
            strengths.append(
                {
                    "signal": signal_name,
                    "name": rule["name"],
                    "value": round(value, 4),
                    "reliability": round(reliability, 4),
                    "title": rule["strong_title"],
                    "explanation": rule["strong_explanation"],
                    "evidence_notes": notes,
                }
            )

    # Prioritize findings with the lowest signal values first.
    findings.sort(key=lambda item: item["value"])

    score = ranking.get("score")
    coverage = ranking.get("coverage", 0.0)
    ranking_reason = ranking.get("reason")

    if not findings and available_count == 0:
        summary = (
            "There is not enough valid signal data to produce a diagnosis."
        )
    elif not findings:
        summary = (
            "No major weak signals were detected using AlgoScope's current "
            "diagnostic thresholds."
        )
    else:
        top_finding = findings[0]
        summary = (
            f"The strongest potential issue is {top_finding['name'].lower()}: "
            f"{top_finding['title'].lower()}."
        )

    next_actions = []
    for finding in findings[:3]:
        next_actions.append(
            {
                "signal": finding["signal"],
                "action": finding["recommendation"],
            }
        )

    return {
        "summary": summary,
        "ranking_score": score,
        "coverage": coverage,
        "findings": findings,
        "strengths": strengths,
        "data_quality": {
            "available_signal_count": available_count,
            "total_signal_count": len(SIGNAL_RULES),
            "unavailable_signals": unavailable_signals,
            "ranking_reason": ranking_reason,
        },
        "next_actions": next_actions,
        "disclaimer": (
            "This diagnosis is based on the supplied metrics and "
            "AlgoScope's configured benchmarks. It provides hypotheses, "
            "not confirmed causes, and does not reproduce YouTube's "
            "private recommendation algorithm."
        ),
    }
