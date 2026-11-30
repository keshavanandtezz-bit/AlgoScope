
"""Transparent what-if simulations for AlgoScope ranking scores."""

from __future__ import annotations

import math
from typing import Any, Mapping

from app.engine.ranking import calculate_ranking
from app.models import SignalResult, SignalSet


VALID_SIGNALS = {
    "ctr",
    "avd",
    "hook",
    "engagement",
    "freshness",
    "audience_match",
    "velocity",
}


def _validate_value(value: Any, signal_name: str) -> float:
    """Validate a hypothetical normalized signal value."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(
            f"New value for '{signal_name}' must be a number from 0 to 1."
        )

    if not math.isfinite(value) or not 0.0 <= value <= 1.0:
        raise ValueError(
            f"New value for '{signal_name}' must be between 0 and 1."
        )

    return float(value)


def _to_signal_set(signals: Any) -> SignalSet:
    """Convert a SignalSet or dictionary into a SignalSet model."""
    if isinstance(signals, SignalSet):
        return signals

    if isinstance(signals, dict):
        converted = {}

        for name, signal in signals.items():
            if isinstance(signal, SignalResult):
                converted[name] = signal
            elif isinstance(signal, dict):
                converted[name] = SignalResult(**signal)
            else:
                converted[name] = signal

        return SignalSet(**converted)

    if hasattr(signals, "model_dump"):
        return SignalSet(**signals.model_dump())

    raise TypeError("signals must be a SignalSet or dictionary.")


def simulate_changes(
    signals: Any,
    changes: Mapping[str, float],
) -> dict[str, Any]:
    """Simulate one or more signal changes and compare ranking scores.

    Args:
        signals: Original SignalSet model or dictionary.
        changes: Mapping of signal names to hypothetical values.
                 Values must be normalized between 0.0 and 1.0.

    Returns:
        Baseline ranking, simulated ranking, score difference,
        and a summary of the changes.
    """
    if not isinstance(changes, Mapping):
        raise TypeError("changes must be a mapping of signal names to values.")

    if not changes:
        raise ValueError("Provide at least one signal change.")

    original_signals = _to_signal_set(signals)

    for signal_name in changes:
        if signal_name not in VALID_SIGNALS:
            raise ValueError(f"Unknown signal: '{signal_name}'.")

    validated_changes = {
        name: _validate_value(value, name)
        for name, value in changes.items()
    }

    # Calculate the original score before making any changes.
    baseline_ranking = calculate_ranking(original_signals)

    # Create a new model. The original signals are not modified.
    updated_signals = original_signals

    change_details = []

    for signal_name, new_value in validated_changes.items():
        old_signal = getattr(updated_signals, signal_name)

        if old_signal is None:
            raise ValueError(
                f"Cannot simulate '{signal_name}' because its signal data "
                "is unavailable."
            )

        old_value = getattr(old_signal, "value", None)

        updated_signal = old_signal.model_copy(
            update={"value": new_value}
        )

        updated_signals = updated_signals.model_copy(
            update={signal_name: updated_signal}
        )

        change_details.append(
            {
                "signal": signal_name,
                "original_value": old_value,
                "new_value": new_value,
            }
        )

    simulated_ranking = calculate_ranking(updated_signals)

    baseline_score = baseline_ranking.get("score")
    simulated_score = simulated_ranking.get("score")

    if baseline_score is None or simulated_score is None:
        score_delta = None
    else:
        score_delta = round(simulated_score - baseline_score, 4)

    return {
        "baseline_score": baseline_score,
        "simulated_score": simulated_score,
        "score_delta": score_delta,
        "changes": change_details,
        "baseline_ranking": baseline_ranking,
        "simulated_ranking": simulated_ranking,
        "interpretation": (
            "This is a hypothetical ranking calculation using "
            "AlgoScope's configured weights. It is not a prediction "
            "of actual YouTube views, reach, or recommendation behavior."
        ),
    }


def simulate_signal_change(
    signals: Any,
    signal_name: str,
    new_value: float,
) -> dict[str, Any]:
    """Convenience function for simulating a single signal change."""
    return simulate_changes(
        signals=signals,
        changes={signal_name: new_value},
    )
