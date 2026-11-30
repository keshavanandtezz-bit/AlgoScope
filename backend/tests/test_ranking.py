import math
import pytest

from app.config import RANKING_WEIGHTS
from app.models import SignalResult, SignalSet
from app.engine.ranking import (
    calculate_ranking,
    validate_ranking_config,
)


SIGNAL_NAMES = set(SignalSet.model_fields.keys())


def make_signal(value=0.5, reliability=1.0, status="ok"):
    return SignalResult(
        value=value,
        reliability=reliability,
        status=status,
    )


def make_signals(value=0.5, reliability=1.0):
    signal = make_signal(value=value, reliability=reliability)

    return SignalSet(
        ctr=signal,
        avd=signal,
        hook=signal,
        engagement=signal,
        freshness=signal,
        audience_match=signal,
        velocity=signal,
    )


def make_missing_signal():
    return make_signal(
        value=None,
        reliability=0.0,
        status="missing",
    )


def test_ranking_config_weights_are_valid():
    total = validate_ranking_config(
        RANKING_WEIGHTS,
        SIGNAL_NAMES,
    )
    assert total == pytest.approx(1.0)


def test_ranking_config_rejects_missing_weight():
    weights = dict(RANKING_WEIGHTS)
    weights.pop("ctr")

    with pytest.raises(ValueError):
        validate_ranking_config(weights, SIGNAL_NAMES)


def test_ranking_config_rejects_extra_weight():
    weights = dict(RANKING_WEIGHTS)
    weights["unknown_signal"] = 0.1

    with pytest.raises(ValueError):
        validate_ranking_config(weights, SIGNAL_NAMES)


@pytest.mark.parametrize(
    "invalid_weight",
    [0, -1, float("nan"), float("inf"), True, "0.2"],
)
def test_ranking_config_rejects_invalid_weights(invalid_weight):
    weights = dict(RANKING_WEIGHTS)
    weights["ctr"] = invalid_weight

    with pytest.raises(ValueError):
        validate_ranking_config(weights, SIGNAL_NAMES)


def test_neutral_signals_produce_neutral_score():
    result = calculate_ranking(make_signals(0.5))
    assert result["score"] == pytest.approx(50.0)


def test_zero_signals_produce_zero_score():
    result = calculate_ranking(make_signals(0.0))
    assert result["score"] == pytest.approx(0.0)


def test_maximum_signals_produce_maximum_score():
    result = calculate_ranking(make_signals(1.0))
    assert result["score"] == pytest.approx(100.0)


@pytest.mark.parametrize("value", [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0])
def test_score_stays_within_bounds(value):
    result = calculate_ranking(make_signals(value))

    if result["score"] is not None:
        assert 0.0 <= result["score"] <= 100.0


def test_contributions_sum_to_score_adjustment():
    result = calculate_ranking(make_signals(0.7))

    contribution_sum = math.fsum(
        result["contributions"].values()
    )

    assert contribution_sum == pytest.approx(
        result["score"] - 50.0
    )


def test_neutral_signals_have_zero_contribution():
    result = calculate_ranking(make_signals(0.5))

    for contribution in result["contributions"].values():
        assert contribution == pytest.approx(0.0)


def test_higher_signal_value_does_not_lower_score():
    lower = calculate_ranking(make_signals(0.3))
    higher = calculate_ranking(make_signals(0.8))

    assert higher["score"] >= lower["score"]


def test_missing_signals_reduce_coverage():
    signals = make_signals(0.7)

    signals.hook = make_missing_signal()
    signals.engagement = make_missing_signal()
    signals.freshness = make_missing_signal()
    signals.audience_match = make_missing_signal()
    signals.velocity = make_missing_signal()

    result = calculate_ranking(signals)
    assert result["coverage"] < 1.0


def test_missing_ctr_and_avd_withhold_score():
    signals = make_signals(0.7)

    signals.ctr = make_missing_signal()
    signals.avd = make_missing_signal()

    result = calculate_ranking(signals)
    assert result["score"] is None


def test_all_missing_signals_withhold_score():
    missing = make_missing_signal()

    signals = SignalSet(
        ctr=missing,
        avd=missing,
        hook=missing,
        engagement=missing,
        freshness=missing,
        audience_match=missing,
        velocity=missing,
    )

    result = calculate_ranking(signals)
    assert result["score"] is None


def test_critical_weak_signal_is_flagged():
    signals = make_signals(0.5)
    signals.ctr = make_signal(value=0.1, reliability=1.0)

    result = calculate_ranking(signals)
    assert "ctr" in result["critical_weak"]


def test_input_signals_are_not_modified():
    signals = make_signals(0.65)
    before = signals.model_dump()

    calculate_ranking(signals)

    assert signals.model_dump() == before


def test_signal_order_does_not_change_score():
    signals = make_signals(0.65)
    first = calculate_ranking(signals)

    reversed_signals = SignalSet(
        velocity=signals.velocity,
        audience_match=signals.audience_match,
        freshness=signals.freshness,
        engagement=signals.engagement,
        hook=signals.hook,
        avd=signals.avd,
        ctr=signals.ctr,
    )

    second = calculate_ranking(reversed_signals)

    assert first["score"] == pytest.approx(second["score"])
