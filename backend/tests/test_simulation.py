
from copy import deepcopy

import pytest

from app.engine.simulation import (
    simulate_changes,
    simulate_signal_change,
)
from app.models import SignalResult, SignalSet


SIGNAL_NAMES = (
    "ctr",
    "avd",
    "hook",
    "engagement",
    "freshness",
    "audience_match",
    "velocity",
)


def make_signal(value=0.5):
    """Build a signal fixture for simulation tests."""
    return SignalResult.model_construct(
        value=value,
        reliability=1.0,
        status="valid",
        notes=[],
    )


def make_signals(value=0.5):
    """Build a SignalSet with all seven signals."""
    return SignalSet.model_construct(
        **{
            name: make_signal(value)
            for name in SIGNAL_NAMES
        }
    )


def test_simulating_neutral_change_keeps_score_same():
    signals = make_signals()

    result = simulate_signal_change(signals, "ctr", 0.5)

    assert result["baseline_score"] == result["simulated_score"]
    assert result["score_delta"] == 0.0


def test_improving_ctr_increases_ranking_score():
    signals = make_signals()

    result = simulate_signal_change(signals, "ctr", 1.0)

    assert result["simulated_score"] > result["baseline_score"]
    assert result["score_delta"] > 0


def test_reducing_ctr_decreases_ranking_score():
    signals = make_signals()

    result = simulate_signal_change(signals, "ctr", 0.0)

    assert result["simulated_score"] < result["baseline_score"]
    assert result["score_delta"] < 0


def test_multiple_signal_changes_are_applied():
    signals = make_signals()

    result = simulate_changes(
        signals,
        {
            "ctr": 0.9,
            "hook": 0.8,
        },
    )

    assert len(result["changes"]) == 2
    assert result["simulated_score"] > result["baseline_score"]


def test_change_details_include_original_and_new_values():
    signals = make_signals()

    result = simulate_signal_change(signals, "ctr", 0.8)

    change = result["changes"][0]

    assert change["signal"] == "ctr"
    assert change["original_value"] == 0.5
    assert change["new_value"] == 0.8


def test_original_signals_are_not_modified():
    signals = make_signals()
    original = deepcopy(signals.model_dump())

    simulate_changes(
        signals,
        {
            "ctr": 0.9,
            "hook": 0.2,
        },
    )

    assert signals.model_dump() == original


def test_unknown_signal_is_rejected():
    signals = make_signals()

    with pytest.raises(ValueError, match="Unknown signal"):
        simulate_changes(signals, {"unknown_signal": 0.8})


@pytest.mark.parametrize(
    "invalid_value",
    [
        -0.1,
        1.1,
        float("nan"),
        float("inf"),
        float("-inf"),
        True,
        "0.8",
    ],
)
def test_invalid_signal_value_is_rejected(invalid_value):
    signals = make_signals()

    with pytest.raises(ValueError):
        simulate_signal_change(signals, "ctr", invalid_value)


def test_empty_changes_are_rejected():
    signals = make_signals()

    with pytest.raises(ValueError, match="at least one"):
        simulate_changes(signals, {})


def test_change_input_must_be_mapping():
    signals = make_signals()

    with pytest.raises(TypeError, match="mapping"):
        simulate_changes(signals, [("ctr", 0.8)])


def test_missing_signal_cannot_be_simulated():
    signals = make_signals()
    signals = signals.model_copy(update={"ctr": None})

    with pytest.raises(ValueError, match="unavailable"):
        simulate_signal_change(signals, "ctr", 0.8)


def test_simulation_includes_interpretation():
    signals = make_signals()

    result = simulate_signal_change(signals, "ctr", 0.8)

    assert "not a prediction" in result["interpretation"].lower()
