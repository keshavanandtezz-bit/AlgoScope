from typing import Literal

from pydantic import BaseModel, Field, model_validator


SignalStatus = Literal[
    "ok",
    "low_sample",
    "missing",
    "not_applicable",
]


class SignalResult(BaseModel):
    value: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
    )
    raw: float | None = None
    benchmark_used: float | None = None
    reliability: float = Field(
        default=1.0,
        ge=0.0,
        le=1.0,
    )
    status: SignalStatus = "ok"
    notes: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_value_status(self):
        value_is_missing = self.value is None
        status_is_missing = self.status in {
            "missing",
            "not_applicable",
        }

        if value_is_missing != status_is_missing:
            raise ValueError(
                "Signal value must be None exactly when status "
                "is 'missing' or 'not_applicable'."
            )

        return self


class VideoStats(BaseModel):
    video_id: str
    niche: str = "default"
    video_length_sec: float = Field(gt=0)

    impressions: int = Field(default=0, ge=0)
    clicks: int = Field(default=0, ge=0)
    views: int = Field(default=0, ge=0)

    avg_view_duration_sec: float = Field(default=0.0, ge=0)

    viewers_at_30s: int | None = Field(default=None, ge=0)
    views_started: int | None = Field(default=None, ge=0)

    likes: int | None = Field(default=None, ge=0)
    comments: int | None = Field(default=None, ge=0)
    shares: int | None = Field(default=None, ge=0)

    views_last_24h: float = Field(default=0.0, ge=0)
    baseline_daily_views: float = Field(default=0.0, ge=0)
    age_hours: float = 0.0

    content_type: Literal[
        "regular",
        "evergreen",
    ] = "regular"

    video_topic_vec: list[float] | None = None
    audience_vec: list[float] | None = None

    @model_validator(mode="after")
    def validate_counts(self):
        if self.clicks > self.impressions:
            raise ValueError(
                "Clicks cannot exceed impressions."
            )

        if (
            self.views_started is not None
            and self.viewers_at_30s is not None
            and self.viewers_at_30s > self.views_started
        ):
            raise ValueError(
                "30-second viewers cannot exceed views started."
            )

        if (
            self.video_topic_vec is not None
            and self.audience_vec is not None
            and len(self.video_topic_vec)
            != len(self.audience_vec)
        ):
            raise ValueError(
                "Topic vectors must have equal dimensions."
            )

        for vector in (
            self.video_topic_vec,
            self.audience_vec,
        ):
            if vector is not None and any(
                value < 0 for value in vector
            ):
                raise ValueError(
                    "Topic weights cannot be negative."
                )

        return self
class SignalSet(BaseModel):
    ctr: SignalResult
    avd: SignalResult
    hook: SignalResult
    engagement: SignalResult
    freshness: SignalResult
    audience_match: SignalResult
    velocity: SignalResult