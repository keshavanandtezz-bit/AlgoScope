
"""
AlgoScope configuration.

All values are illustrative simulation settings.
They are NOT YouTube's actual ranking weights or formulas.
"""

# CTR benchmark by niche
CTR_BENCHMARKS = {
    "gaming": 0.05,
    "education": 0.06,
    "sports": 0.05,
    "entertainment": 0.07,
    "technology": 0.06,
    "default": 0.05,
}

# AVD ratio benchmark by video length
AVD_BENCHMARKS = {
    "short": 0.50,
    "medium": 0.40,
    "long": 0.30,
}

AVD_SHORT_MAX_SECONDS = 300
AVD_MEDIUM_MAX_SECONDS = 1200

# Hook retention benchmark
HOOK_BENCHMARK = 0.60
HOOK_MIN_VIDEO_LENGTH_SECONDS = 60

# Engagement benchmark
ENGAGEMENT_BENCHMARK = 0.05

# Freshness half-life, in hours
FRESHNESS_HALF_LIFE_HOURS = {
    "regular": 72,
    "evergreen": 720,
}

# Ranking weights (illustrative)
RANKING_WEIGHTS = {
    "ctr": 0.20,
    "avd": 0.20,
    "hook": 0.15,
    "engagement": 0.10,
    "freshness": 0.10,
    "audience_match": 0.15,
    "velocity": 0.10,
}
MIN_COVERAGE = 0.50
# Small-sample smoothing
CTR_M = 200
AVD_M = 100
HOOK_M = 100
ENGAGEMENT_M = 200

# Minimum sample thresholds
MIN_CTR_IMPRESSIONS = 200
MIN_AVD_VIEWS = 100
MIN_HOOK_VIEWS = 100
MIN_ENGAGEMENT_VIEWS = 100
