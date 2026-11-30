
from copy import deepcopy

import pytest

from app.engine.diagnosis import diagnose_video


def make_signal(value, reliability=0.9, status="valid", notes=None):
    """Create a simple signal dictionary for testing."""
    return {
        "value": value,
        "reliability": reliability,
        "status": status,
        "notes": notes or [],
    }


def make_signals(
    ctr=0.5,
    avd=0.5,
    hook=0.5,
    engagement=0.5,
    freshness=0.5,
    audience_match=0.5,
    velocity=0.5,
):
    """Create all seven signals with neutral values by default."""
    return {
        "ctr": make_signal(ctr),
        "avd": make_signal(avd),
        "hook": make_signal(hook),
        "engagement": make_signal(engagement),
        "freshness": make_signal(freshness),
        "audience_match": make_signal(audience_match),
        "velocity": make_signal(velocity),
    }


def make_ranking(score=50.0, coverage=1.0, reason=None):
    """Create a minimal ranking result for diagnosis tests."""
    return {
        "score": score,
        "coverage": coverage,
        "reason": reason,
    }


def test_neutral_signals_produce_no_weak_findings():
    signals = make_signals()

    result = diagnose_video(signals, make_ranking())

    assert result["findings"] == []
    assert result["strengths"] == []
    assert result["data_quality"]["available_signal_count"] == 7
    assert "No major weak signals" in result["summary"]


def test_low_ctr_produces_a_ctr_finding():
    signals = make_signals(ctr=0.2)

    result = diagnose_video(signals, make_ranking())

    ctr_findings = [
        finding for finding in result["findings"]
        if finding["signal"] == "ctr"
    ]

    assert len(ctr_findings) == 1
    assert ctr_findings[0]["severity"] == "medium"
    assert ctr_findings[0]["recommendation"]
    assert "title" in ctr_findings[0]


def test_very_low_signal_is_marked_high_severity():
    signals = make_signals(hook=0.1)

    result = diagnose_video(signals, make_ranking())

    hook_finding = next(
        finding for finding in result["findings"]
        if finding["signal"] == "hook"
    )

    assert hook_finding["severity"] == "high"


def test_high_signals_are_reported_as_strengths():
    signals = make_signals(ctr=0.9, avd=0.8)

    result = diagnose_video(signals, make_ranking())

    strength_names = {
        strength["signal"] for strength in result["strengths"]
    }

    assert "ctr" in strength_names
    assert "avd" in strength_names
    assert result["findings"] == []


def test_missing_signal_is_not_reported_as_finding_or_strength():
    signals = make_signals()
    signals["ctr"] = make_signal(
        value=None,
        status="missing",
    )

    result = diagnose_video(signals, make_ranking())

    assert "ctr" in result["data_quality"]["unavailable_signals"]
    assert "ctr" not in {
        finding["signal"] for finding in result["findings"]
    }
    assert "ctr" not in {
        strength["signal"] for strength in result["strengths"]
    }
    assert result["data_quality"]["available_signal_count"] == 6


def test_multiple_weak_signals_are_sorted_weakest_first():
    signals = make_signals(ctr=0.3, hook=0.1, avd=0.2)

    result = diagnose_video(signals, make_ranking())

    weak_values = [finding["value"] for finding in result["findings"]]

    assert weak_values == sorted(weak_values)
    assert result["findings"][0]["signal"] == "hook"


def test_next_actions_are_based_on_top_findings():
    signals = make_signals(ctr=0.1, hook=0.2, avd=0.3)

    result = diagnose_video(signals, make_ranking())

    assert len(result["next_actions"]) == 3
    assert result["next_actions"][0]["signal"] == "ctr"
    assert result["next_actions"][0]["action"]


def test_no_available_signals_returns_insufficient_data_summary():
    signals = {
        name: make_signal(None, status="missing")
        for name in (
            "ctr",
            "avd",
            "hook",
            "engagement",
            "freshness",
            "audience_match",
            "velocity",
        )
    }

    result = diagnose_video(
        signals,
        make_ranking(score=None, coverage=0.0, reason="Insufficient data"),
    )

    assert result["findings"] == []
    assert result["strengths"] == []
    assert "not enough valid signal data" in result["summary"].lower()


def test_ranking_information_is_included():
    signals = make_signals()

    result = diagnose_video(
        signals,
        make_ranking(score=72.5, coverage=0.85, reason="Some signals missing"),
    )

    assert result["ranking_score"] == 72.5
    assert result["coverage"] == 0.85
    assert result["data_quality"]["ranking_reason"] == "Some signals missing"


def test_diagnosis_does_not_modify_input_signals():
    signals = make_signals(ctr=0.2, hook=0.1)
    original = deepcopy(signals)

    diagnose_video(signals, make_ranking())

    assert signals == original


def test_diagnosis_contains_algorithm_disclaimer():
    result = diagnose_video(make_signals(), make_ranking())

    assert "does not reproduce YouTube's private recommendation algorithm" in (
        result["disclaimer"]
    )


def test_invalid_non_finite_signal_is_ignored():
    signals = make_signals(ctr=float("nan"))

    result = diagnose_video(signals, make_ranking())

    assert "ctr" in result["data_quality"]["unavailable_signals"]
