
"""
AlgoScope signal extraction engine.

These signals are illustrative diagnostics and simulations.
They do not reproduce YouTube's private recommendation algorithm.
"""

import math

from app.config import (
    CTR_BENCHMARKS,
    AVD_BENCHMARKS,
    AVD_SHORT_MAX_SECONDS,
    AVD_MEDIUM_MAX_SECONDS,
    HOOK_BENCHMARK,
    HOOK_MIN_VIDEO_LENGTH_SECONDS,
    ENGAGEMENT_BENCHMARK,
    FRESHNESS_HALF_LIFE_HOURS,
    CTR_M,
    AVD_M,
    HOOK_M,
    ENGAGEMENT_M,
    MIN_CTR_IMPRESSIONS,
    MIN_AVD_VIEWS,
    MIN_HOOK_VIEWS,
    MIN_ENGAGEMENT_VIEWS,
)

from app.models import (
    SignalResult,
    SignalSet,
    VideoStats,
)


# ==================================================
# Shared mathematical functions
# ==================================================

def ratio_saturation(
    x: float,
    benchmark: float,
    k: float = 1.0,
) -> float:
    """
    Normalize a non-negative rate.

    x = 0          -> 0
    x = benchmark  -> 0.5
    x increases    -> score increases
    """

    if x < 0:
        raise ValueError("Rate cannot be negative")

    if benchmark <= 0:
        raise ValueError("Benchmark must be positive")

    if k <= 0:
        raise ValueError("Steepness must be positive")

    if x == 0:
        return 0.0

    # Stable form avoids unnecessary overflow.
    ratio = x / benchmark

    if ratio >= 1:
        return 1.0 / (1.0 + ratio ** (-k))

    powered = ratio ** k

    return powered / (1.0 + powered)


def odds_saturation(
    r: float,
    benchmark: float,
    k: float = 1.0,
) -> float:
    """
    Normalize a fraction in [0, 1] using odds.

    r = benchmark -> 0.5
    r = 0         -> 0
    r = 1         -> 1
    """

    if not 0 <= r <= 1:
        raise ValueError(
            "Fraction must be between 0 and 1"
        )

    if not 0 < benchmark < 1:
        raise ValueError(
            "Benchmark must be between 0 and 1"
        )

    if k <= 0:
        raise ValueError("Steepness must be positive")

    if r == 0:
        return 0.0

    if r == 1:
        return 1.0

    odds = r / (1.0 - r)
    benchmark_odds = benchmark / (1.0 - benchmark)

    ratio = odds / benchmark_odds

    if ratio >= 1:
        return 1.0 / (1.0 + ratio ** (-k))

    powered = ratio ** k

    return powered / (1.0 + powered)


def smooth_rate(
    events: float,
    trials: float,
    benchmark: float,
    m: float,
) -> tuple[float, float]:
    """
    Smooth a measured rate toward its benchmark.

    Returns:
        smoothed_rate, reliability
    """

    if events < 0 or trials < 0:
        raise ValueError("Counts cannot be negative")

    if benchmark < 0:
        raise ValueError("Benchmark cannot be negative")

    if m <= 0:
        raise ValueError(
            "Smoothing parameter must be positive"
        )

    smoothed = (
        events + m * benchmark
    ) / (
        trials + m
    )

    reliability = trials / (trials + m)

    return smoothed, reliability


def missing_signal(
    status: str = "missing",
    benchmark: float | None = None,
    notes: list[str] | None = None,
) -> SignalResult:
    """Create a consistent missing/not-applicable result."""

    return SignalResult(
        value=None,
        raw=None,
        benchmark_used=benchmark,
        reliability=0.0,
        status=status,
        notes=notes or [],
    )


# ==================================================
# Signal 1: CTR
# ==================================================

def extract_ctr(stats: VideoStats) -> SignalResult:
    """CTR = clicks / impressions."""

    if stats.clicks > stats.impressions:
        raise ValueError(
            "Clicks cannot exceed impressions"
        )

    if stats.impressions == 0:
        return missing_signal()

    benchmark = CTR_BENCHMARKS.get(
        stats.niche.lower(),
        CTR_BENCHMARKS["default"],
    )

    raw_ctr = stats.clicks / stats.impressions

    smoothed, reliability = smooth_rate(
        events=stats.clicks,
        trials=stats.impressions,
        benchmark=benchmark,
        m=CTR_M,
    )

    value = ratio_saturation(
        smoothed,
        benchmark,
    )

    status = (
        "ok"
        if stats.impressions >= MIN_CTR_IMPRESSIONS
        else "low_sample"
    )

    return SignalResult(
        value=value,
        raw=raw_ctr,
        benchmark_used=benchmark,
        reliability=reliability,
        status=status,
    )


# ==================================================
# Signal 2: Average view duration
# ==================================================

def extract_avd(stats: VideoStats) -> SignalResult:
    """
    AVD ratio = average view duration / video length.
    """

    length = stats.video_length_sec

    if length <= 0:
        raise ValueError(
            "Video length must be positive"
        )

    if length <= AVD_SHORT_MAX_SECONDS:
        benchmark = AVD_BENCHMARKS["short"]

    elif length <= AVD_MEDIUM_MAX_SECONDS:
        benchmark = AVD_BENCHMARKS["medium"]

    else:
        benchmark = AVD_BENCHMARKS["long"]

    if stats.views == 0:
        return missing_signal(
            benchmark=benchmark,
        )

    raw_ratio = (
        stats.avg_view_duration_sec / length
    )

    capped_ratio = min(raw_ratio, 1.0)

    smoothed, reliability = smooth_rate(
        events=capped_ratio * stats.views,
        trials=stats.views,
        benchmark=benchmark,
        m=AVD_M,
    )

    value = odds_saturation(
        smoothed,
        benchmark,
    )

    notes = []

    if raw_ratio > 1.0:
        notes.append("capped_at_1")

    status = (
        "ok"
        if stats.views >= MIN_AVD_VIEWS
        else "low_sample"
    )

    return SignalResult(
        value=value,
        raw=raw_ratio,
        benchmark_used=benchmark,
        reliability=reliability,
        status=status,
        notes=notes,
    )


# ==================================================
# Signal 3: 30-second hook retention
# ==================================================

def extract_hook(stats: VideoStats) -> SignalResult:
    """
    Hook retention = viewers at 30 seconds / views started.
    """

    if (
        stats.video_length_sec
        <= HOOK_MIN_VIDEO_LENGTH_SECONDS
    ):
        return missing_signal(
            status="not_applicable",
            benchmark=HOOK_BENCHMARK,
        )

    if (
        stats.views_started is None
        or stats.viewers_at_30s is None
    ):
        return missing_signal(
            benchmark=HOOK_BENCHMARK,
        )

    if stats.views_started == 0:
        return missing_signal(
            benchmark=HOOK_BENCHMARK,
        )

    if stats.viewers_at_30s > stats.views_started:
        raise ValueError(
            "30-second viewers cannot exceed views started"
        )

    raw_retention = (
        stats.viewers_at_30s
        / stats.views_started
    )

    smoothed, reliability = smooth_rate(
        events=stats.viewers_at_30s,
        trials=stats.views_started,
        benchmark=HOOK_BENCHMARK,
        m=HOOK_M,
    )

    value = odds_saturation(
        smoothed,
        HOOK_BENCHMARK,
    )

    status = (
        "ok"
        if stats.views_started >= MIN_HOOK_VIEWS
        else "low_sample"
    )

    return SignalResult(
        value=value,
        raw=raw_retention,
        benchmark_used=HOOK_BENCHMARK,
        reliability=reliability,
        status=status,
    )


# ==================================================
# Signal 4: Engagement
# ==================================================

def extract_engagement(
    stats: VideoStats,
) -> SignalResult:
    """
    Engagement rate =
    reported likes + comments + shares / views.

    Missing engagement fields are not treated as zero.
    """

    if stats.views == 0:
        return missing_signal(
            benchmark=ENGAGEMENT_BENCHMARK,
        )

    available_events = [
        stats.likes,
        stats.comments,
        stats.shares,
    ]

    reported_events = [
        event
        for event in available_events
        if event is not None
    ]

    if not reported_events:
        return missing_signal(
            benchmark=ENGAGEMENT_BENCHMARK,
        )

    events = sum(reported_events)

    raw_rate = events / stats.views

    smoothed, reliability = smooth_rate(
        events=events,
        trials=stats.views,
        benchmark=ENGAGEMENT_BENCHMARK,
        m=ENGAGEMENT_M,
    )

    value = ratio_saturation(
        smoothed,
        ENGAGEMENT_BENCHMARK,
    )

    notes = []

    if len(reported_events) < 3:
        notes.append("partial_engagement_data")

        # Reduce confidence when fields are missing.
        reliability *= (
            len(reported_events) / 3.0
        )

    status = (
        "ok"
        if stats.views >= MIN_ENGAGEMENT_VIEWS
        else "low_sample"
    )

    return SignalResult(
        value=value,
        raw=raw_rate,
        benchmark_used=ENGAGEMENT_BENCHMARK,
        reliability=reliability,
        status=status,
        notes=notes,
    )


# ==================================================
# Signal 5: Freshness
# ==================================================

def extract_freshness(
    stats: VideoStats,
) -> SignalResult:
    """
    Freshness decays exponentially by half-life.

    freshness = 0.5 ** (age / half_life)
    """

    half_life = FRESHNESS_HALF_LIFE_HOURS[
        stats.content_type
    ]

    age = max(stats.age_hours, 0.0)

    value = 0.5 ** (age / half_life)

    notes = []

    if stats.age_hours < 0:
        notes.append("negative_age_clamped")

    return SignalResult(
        value=value,
        raw=age,
        benchmark_used=half_life,
        reliability=1.0,
        status="ok",
        notes=notes,
    )


# ==================================================
# Signal 6: Audience match
# ==================================================

def extract_audience_match(
    stats: VideoStats,
) -> SignalResult:
    """
    Cosine similarity between video topic and audience vectors.

    Both vectors must use the same topic taxonomy.
    """

    video_vec = stats.video_topic_vec
    audience_vec = stats.audience_vec

    if video_vec is None or audience_vec is None:
        return missing_signal()

    if len(video_vec) != len(audience_vec):
        raise ValueError(
            "Topic vectors must have equal dimensions"
        )

    if len(video_vec) == 0:
        return missing_signal()

    dot_product = sum(
        v * a
        for v, a in zip(video_vec, audience_vec)
    )

    video_norm = math.sqrt(
        sum(v * v for v in video_vec)
    )

    audience_norm = math.sqrt(
        sum(a * a for a in audience_vec)
    )

    if video_norm == 0 or audience_norm == 0:
        return missing_signal(
            notes=["zero_topic_vector"],
        )

    similarity = (
        dot_product
        / (video_norm * audience_norm)
    )

    # Protect against tiny floating-point drift.
    similarity = max(
        0.0,
        min(similarity, 1.0),
    )

    return SignalResult(
        value=similarity,
        raw=similarity,
        benchmark_used=None,
        reliability=1.0,
        status="ok",
    )


# ==================================================
# Signal 7: Recent view velocity
# ==================================================

def extract_velocity(
    stats: VideoStats,
) -> SignalResult:
    """
    Recent daily view rate relative to channel baseline.

    For videos younger than 24 hours, estimate a
    daily rate using their actual age.
    """

    baseline = stats.baseline_daily_views

    if baseline <= 0:
        return missing_signal(
            notes=["missing_channel_baseline"],
        )

    if stats.age_hours <= 0:
        return missing_signal(
            notes=["missing_video_age"],
        )

    if stats.age_hours < 24:
        daily_views = (
            stats.views_last_24h
            / stats.age_hours
            * 24.0
        )

        notes = ["scaled_to_daily_rate"]

    else:
        daily_views = stats.views_last_24h
        notes = []

    ratio = daily_views / baseline

    value = ratio_saturation(
        ratio,
        benchmark=1.0,
    )

    return SignalResult(
        value=value,
        raw=ratio,
        benchmark_used=1.0,
        reliability=1.0,
        status="ok",
        notes=notes,
    )


# ==================================================
# Combined signal extraction
# ==================================================

def extract_signals(
    stats: VideoStats,
) -> SignalSet:
    """
    Extract all seven signals from one VideoStats object.
    """

    return SignalSet(
        ctr=extract_ctr(stats),
        avd=extract_avd(stats),
        hook=extract_hook(stats),
        engagement=extract_engagement(stats),
        freshness=extract_freshness(stats),
        audience_match=extract_audience_match(stats),
        velocity=extract_velocity(stats),
    )
