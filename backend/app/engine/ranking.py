
"""
AlgoScope transparent ranking engine.

This is an illustrative simulation, not YouTube's actual
recommendation or ranking algorithm.

Signal extraction performs statistical smoothing.
Ranking does not shrink signals a second time.
"""

import math
from collections.abc import Mapping

from app.config import MIN_COVERAGE, RANKING_WEIGHTS
from app.models import SignalSet


# At least one primary outcome signal must be available.
REQUIRED_ANY = {"ctr", "avd"}

# A signal below this value may be flagged as critically weak.
CRITICAL_WEAK_THRESHOLD = 0.20
CRITICAL_WEAK_MIN_RELIABILITY = 0.50

COVERAGE_TOLERANCE = 1e-9


def validate_ranking_config(
    weights: Mapping,
    expected_signals: set[str],
) -> float:
    """
    Validate ranking weights.

    Returns the total weight if configuration is valid.
    """

    configured_signals = set(weights.keys())

    if configured_signals != expected_signals:
        missing = expected_signals - configured_signals
        extra = configured_signals - expected_signals

        raise ValueError(
            "RANKING_WEIGHTS keys must match SignalSet fields. "
            f"Missing: {sorted(missing)}; "
            f"Extra: {sorted(extra)}"
        )

    validated_weights = []

    for name, weight in weights.items():
        if isinstance(weight, bool) or not isinstance(
            weight, (int, float)
        ):
            raise ValueError(
                f"Weight for '{name}' must be numeric."
            )

        if not math.isfinite(weight) or weight <= 0:
            raise ValueError(
                f"Weight for '{name}' must be finite "
                "and greater than zero."
            )

        validated_weights.append(float(weight))

    total_weight = math.fsum(validated_weights)

    if not math.isfinite(total_weight) or total_weight <= 0:
        raise ValueError(
            "Total ranking weight must be finite "
            "and greater than zero."
        )

    return total_weight


EXPECTED_SIGNALS = set(SignalSet.model_fields.keys())

TOTAL_WEIGHT = validate_ranking_config(
    RANKING_WEIGHTS,
    EXPECTED_SIGNALS,
)

if not math.isfinite(MIN_COVERAGE):
    raise ValueError("MIN_COVERAGE must be finite.")

if not 0.0 <= MIN_COVERAGE <= 1.0:
    raise ValueError(
        "MIN_COVERAGE must be between 0 and 1."
    )


def calculate_ranking(signals: SignalSet) -> dict:
    """
    Calculate an illustrative feed-readiness score.

    Missing and not-applicable signals are excluded.
    Available signal weights are renormalized.

    Score interpretation:
        0   = lowest simulated feed-readiness
        50  = neutral baseline
        100 = highest simulated feed-readiness

    This score is not a probability, percentile,
    prediction, or measure of video quality.
    """

    signal_data = signals.model_dump()

    included = {}
    included_weights = []
    reliability_weights = []
    critical_weak = []

    for name, weight in RANKING_WEIGHTS.items():
        signal = signal_data[name]

        # Skip signals that are completely unavailable.
        if signal is None:
            continue

        value = signal.get("value")
        reliability = signal.get("reliability", 1.0)
        status = signal.get("status", "ok")

        # Exclude unavailable signals.
        if (
            value is None
            or status in {"missing", "not_applicable"}
        ):
            continue

        try:
            value = float(value)
            reliability = float(reliability)
        except (TypeError, ValueError):
            continue

        # Do not allow invalid values to affect ranking.
        if not math.isfinite(value):
            continue

        if not math.isfinite(reliability):
            reliability = 0.0

        # Keep values within their expected bounds.
        value = min(1.0, max(0.0, value))
        reliability = min(
            1.0,
            max(0.0, reliability),
        )

        included[name] = {
            "value": value,
            "reliability": reliability,
            "weight": float(weight),
        }

        included_weights.append(float(weight))
        reliability_weights.append(
            float(weight) * reliability
        )

        if (
            value < CRITICAL_WEAK_THRESHOLD
            and reliability >= CRITICAL_WEAK_MIN_RELIABILITY
        ):
            critical_weak.append(name)

    available_weight = math.fsum(included_weights)

    coverage = (
        available_weight / TOTAL_WEIGHT
        if TOTAL_WEIGHT > 0
        else 0.0
    )

    evidence_coverage = (
        math.fsum(reliability_weights) / TOTAL_WEIGHT
        if TOTAL_WEIGHT > 0
        else 0.0
    )

    coverage = min(1.0, max(0.0, coverage))
    evidence_coverage = min(
        1.0,
        max(0.0, evidence_coverage),
    )

    # A score requires at least one primary outcome signal.
    has_outcome_signal = any(
        name in included
        for name in REQUIRED_ANY
    )

    # No available signals means no calculable score.
    if not included:
        return {
            "score": None,
            "raw_score": None,
            "coverage": coverage,
            "evidence_coverage": evidence_coverage,
            "included_signals": [],
            "contributions": {},
            "details": {},
            "critical_weak": [],
            "reason": "no_signals",
        }

    # Renormalize the weights of the included signals.
    normalized_weights = {
        name: item["weight"] / available_weight
        for name, item in included.items()
    }

    # Score is centered at 50.
    # A signal value of 0.5 contributes zero.
    contribution_terms = {}

    for name, item in included.items():
        normalized_weight = normalized_weights[name]
        value = item["value"]

        contribution_terms[name] = (
            normalized_weight
            * (value - 0.5)
            * 100.0
        )

    contributions = {
        name: contribution_terms[name]
        for name in sorted(contribution_terms)
    }

    raw_score = 50.0 + math.fsum(
        contribution_terms.values()
    )

    # Clamp once, and use this same score consistently.
    raw_score = min(100.0, max(0.0, raw_score))

    # Explain why a score may be withheld.
    reason = None

    if not has_outcome_signal:
        reason = "no_outcome_signal"
    elif coverage + COVERAGE_TOLERANCE < MIN_COVERAGE:
        reason = "low_coverage"

    score = None if reason is not None else raw_score

    details = {}

    for name in sorted(included):
        item = included[name]

        details[name] = {
            "value": item["value"],
            "reliability": item["reliability"],
            "original_weight": item["weight"],
            "normalized_weight": normalized_weights[name],
            "contribution": contributions[name],
        }

    return {
        "score": score,
        "raw_score": raw_score,
        "coverage": coverage,
        "evidence_coverage": evidence_coverage,
        "included_signals": sorted(included),
        "contributions": contributions,
        "details": details,
        "critical_weak": sorted(critical_weak),
        "reason": reason,
    }
