from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from api.schemas.planner import CompletedGame

ScoutingSide = Literal["blue", "red"]
DraftKind = Literal["pick", "ban"]
DraftCoverage = Literal["complete", "partial", "missing"]
ScoutingDataStatus = Literal["available", "partial", "unavailable", "empty"]
ScoutingConfidenceTier = Literal["insufficient_data", "low", "medium", "high"]
RecentChangesStatus = Literal["available", "insufficient_data", "unavailable"]


class ScoutingTeam(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_id: str = Field(min_length=1)
    name: str | None = None
    side: ScoutingSide | None = None


class ScoutingTeamOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_id: str = Field(min_length=1)
    name: str | None = None
    series_count: int = Field(ge=1)


class ScoutingTeamsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ScoutingDataStatus
    teams: list[ScoutingTeamOption] = Field(default_factory=list)
    indexed_series: int = Field(ge=0)
    series_with_valid_sessions: int = Field(ge=0)
    partial_series: int = Field(ge=0)
    unavailable_series: int = Field(ge=0)
    warnings: list[str] = Field(default_factory=list)
    message: str | None = None


class ScoutingDraftAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action_id: str = Field(min_length=1)
    sequence_number: int = Field(ge=1)
    kind: DraftKind
    team_id: str = Field(min_length=1)
    champion_id: str = Field(min_length=1)
    champion_name: str | None = None


class ScoutingGame(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series_id: str = Field(min_length=1)
    session_number: int = Field(ge=1)
    game_id: str = Field(min_length=1)
    game_number: int = Field(ge=1)
    started_at: datetime | None = None
    winner_team_id: str | None = None
    teams: list[ScoutingTeam] = Field(min_length=2, max_length=2)
    draft_actions: list[ScoutingDraftAction] = Field(default_factory=list)
    draft_coverage: DraftCoverage

    @model_validator(mode="after")
    def game_references_known_teams(self) -> ScoutingGame:
        team_ids = {team.team_id for team in self.teams}
        if len(team_ids) != len(self.teams):
            raise ValueError("a game must have two distinct team identifiers")
        if self.winner_team_id is not None and self.winner_team_id not in team_ids:
            raise ValueError("winner_team_id must identify a team in the game")
        if any(action.team_id not in team_ids for action in self.draft_actions):
            raise ValueError("draft actions must identify a team in the game")
        return self


class ScoutingSeriesData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series_id: str = Field(min_length=1)
    status: ScoutingDataStatus
    error_code: str | None = None
    message: str | None = None
    event: str | None = None
    stage: str | None = None
    scheduled_start: datetime | None = None
    listed_teams: str | None = None
    metadata_available: bool
    session_count: int = Field(ge=0)
    valid_session_count: int = Field(ge=0)
    games: list[ScoutingGame] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ScoutingReportFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")

    side: ScoutingSide | None = None
    game_number: int | None = Field(default=None, ge=1)
    score_before: str | None = None


class ScoutingConfidence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: ScoutingConfidenceTier
    sample_size: int = Field(ge=0)
    methodology: str


class ChampionObservation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    champion_id: str = Field(min_length=1)
    champion_name: str | None = None
    count: int = Field(ge=0)
    denominator: int = Field(ge=0)
    rate: float = Field(ge=0, le=1)
    rate_low: float = Field(default=0, ge=0, le=1)
    rate_high: float = Field(default=0, ge=0, le=1)
    sample_size: int = Field(ge=0)
    confidence: ScoutingConfidenceTier


class MatchupTeamSlice(BaseModel):
    model_config = ConfigDict(extra="forbid")

    picks: list[ChampionObservation] = Field(default_factory=list)
    bans: list[ChampionObservation] = Field(default_factory=list)
    confidence: ScoutingConfidence
    filter_matched_team_games: int = Field(ge=0)


class MatchupTeamInsights(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_id: str = Field(min_length=1)
    team_name: str | None = None
    side: ScoutingSide | None = None
    context: MatchupTeamSlice
    overall: MatchupTeamSlice
    recent_confidence: ScoutingConfidence
    context_fallback: bool


class HeadToHead(BaseModel):
    model_config = ConfigDict(extra="forbid")

    games: int = Field(ge=0)
    team_a_wins: int = Field(ge=0)
    team_b_wins: int = Field(ge=0)
    confidence: ScoutingConfidence


class ScoutingMatchup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ScoutingDataStatus
    game_number: int | None = Field(default=None, ge=1)
    team_a: MatchupTeamInsights
    team_b: MatchupTeamInsights
    head_to_head: HeadToHead
    matchup_confidence: ScoutingConfidence
    warnings: list[str] = Field(default_factory=list)
    methodology: list[str] = Field(default_factory=list)


class ScoutingSampleCounts(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_games_considered: int = Field(ge=0)
    filter_matched_team_games: int = Field(ge=0)
    pick_denominator: int = Field(ge=0)
    ban_denominator: int = Field(ge=0)


class ScoutingCoverage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    indexed_series: int = Field(ge=0)
    series_with_valid_sessions: int = Field(ge=0)
    unavailable_series: int = Field(ge=0)
    partial_series: int = Field(ge=0)
    complete_draft_games: int = Field(ge=0)
    partial_draft_games: int = Field(ge=0)
    missing_draft_games: int = Field(ge=0)
    games_without_dates: int = Field(ge=0)
    games_without_side: int = Field(ge=0)
    games_without_pre_game_score: int = Field(ge=0)


class RecentChampionChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: DraftKind
    champion_id: str = Field(min_length=1)
    champion_name: str | None = None
    recent_count: int = Field(ge=0)
    previous_count: int = Field(ge=0)
    recent_games: int = Field(ge=0)
    previous_games: int = Field(ge=0)
    recent_rate: float = Field(ge=0, le=1)
    previous_rate: float = Field(ge=0, le=1)
    rate_delta: float = Field(ge=-1, le=1)


class RecentChanges(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: RecentChangesStatus
    recent_games: int = Field(ge=0)
    previous_games: int = Field(ge=0)
    recent_start: datetime | None = None
    recent_end: datetime | None = None
    previous_start: datetime | None = None
    previous_end: datetime | None = None
    items: list[RecentChampionChange] = Field(default_factory=list)
    message: str | None = None


class FearlessFallbackAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["unsupported"] = "unsupported"
    message: str


class ScoutingReport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ScoutingDataStatus
    team_id: str = Field(min_length=1)
    team_name: str | None = None
    filters: ScoutingReportFilters
    picks: list[ChampionObservation] = Field(default_factory=list)
    bans: list[ChampionObservation] = Field(default_factory=list)
    samples: ScoutingSampleCounts
    coverage: ScoutingCoverage
    pick_confidence: ScoutingConfidence
    ban_confidence: ScoutingConfidence
    recent_changes: RecentChanges
    fearless_fallback: FearlessFallbackAnalysis
    unsupported_fields: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    methodology: list[str] = Field(default_factory=list)


SituationDimension = Literal["side", "game_number", "series_standing"]


class SituationSlice(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=1)
    label: str = Field(min_length=1)
    filter_matched_team_games: int = Field(ge=0)
    complete_draft_games: int = Field(ge=0)
    picks: list[ChampionObservation] = Field(default_factory=list)
    bans: list[ChampionObservation] = Field(default_factory=list)
    confidence: ScoutingConfidence


class SituationGroup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dimension: SituationDimension
    slices: list[SituationSlice] = Field(default_factory=list)
    unknown_games: int = Field(ge=0)


class ScoutingSituations(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ScoutingDataStatus
    team_id: str = Field(min_length=1)
    team_name: str | None = None
    overall: SituationSlice
    by_side: SituationGroup
    by_game_number: SituationGroup
    by_series_standing: SituationGroup
    warnings: list[str] = Field(default_factory=list)
    methodology: list[str] = Field(default_factory=list)


class ScoutingSummaryScore(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_a: int = Field(ge=0)
    team_b: int = Field(ge=0)


class ScoutingSummaryNormalizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series_id: int = Field(gt=0)
    branch: Literal["main"]
    completed_game: CompletedGame
    score: ScoutingSummaryScore
    confidence: ScoutingConfidence

    @model_validator(mode="after")
    def completion_data_is_consistent(self) -> ScoutingSummaryNormalizeRequest:
        game = self.completed_game
        if self.score.team_a + self.score.team_b != game.game_number:
            raise ValueError("post-game score total must match the completed game number")

        counts = {
            (kind, team_id): sum(
                action.kind == kind and action.team_id == team_id for action in game.actions
            )
            for kind in ("pick", "ban")
            for team_id in ("team_a", "team_b")
        }
        if len(game.actions) != 20 or any(count != 5 for count in counts.values()):
            raise ValueError("a summary requires a complete game with five picks and bans per team")

        if not self.confidence.methodology.strip():
            raise ValueError("confidence methodology must not be blank")
        sample_size = self.confidence.sample_size
        expected_tier = (
            "insufficient_data"
            if sample_size < 5
            else "low"
            if sample_size < 20
            else "medium"
            if sample_size < 50
            else "high"
        )
        if self.confidence.tier != expected_tier:
            raise ValueError("confidence tier must match the documented sample-size thresholds")
        return self


class ScoutingGameSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series_id: int = Field(gt=0)
    game_number: int = Field(ge=1)
    completed_game: CompletedGame
    score: ScoutingSummaryScore
    confidence: ScoutingConfidence