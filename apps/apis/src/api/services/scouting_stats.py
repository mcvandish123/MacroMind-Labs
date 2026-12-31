from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from threading import Lock

from api.schemas.scouting import (
    ChampionObservation,
    DraftKind,
    FearlessFallbackAnalysis,
    HeadToHead,
    MatchupTeamInsights,
    MatchupTeamSlice,
    RecentChampionChange,
    RecentChanges,
    ScoutingConfidence,
    ScoutingCoverage,
    ScoutingGame,
    ScoutingMatchup,
    ScoutingReport,
    ScoutingReportFilters,
    ScoutingSampleCounts,
    ScoutingSeriesData,
    ScoutingSituations,
    ScoutingTeam,
    ScoutingTeamOption,
    ScoutingTeamsResponse,
    SituationGroup,
    SituationSlice,
)
from api.services.data_loader import ScoutingDataProvider

MINIMUM_CONFIDENCE_SAMPLE = 5
MEDIUM_CONFIDENCE_SAMPLE = 20
HIGH_CONFIDENCE_SAMPLE = 50
RECENT_PERIOD_SIZE = 10
MINIMUM_COMPARISON_SAMPLE = 5
RECENT_WINDOW_DAYS = 180

METHODOLOGY = [
    "A champion count is the number of distinct qualifying team-games containing that pick or team-issued ban.",
    "Pick and ban rates use only filtered team-games with complete draft coverage; partial and missing drafts are excluded.",
    "Rates are proportions from 0 to 1; each observation includes its numerator, denominator, and eligible-game sample size.",
    "Confidence tiers describe eligible sample size, not calibrated statistical certainty: fewer than 5 is insufficient, 5–19 Low, 20–49 Medium, and 50+ High.",
    "Each pick and ban rate includes a 95% Wilson score interval calculated from complete team-games.",
    "Matchup context uses the requested game number and side; if fewer than 5 complete drafts match, the overall slice is shown instead.",
    "Recent confidence counts complete team-games within 180 days of the latest dated game in the indexed GRID dataset.",
    "Head-to-head confidence describes the number of games between the two teams with known winners.",
    "Pre-game scores count only earlier numbered games in the same series with known results; unknown score histories are not guessed.",
    "Recent changes compare the latest 10 dated eligible games with the immediately preceding 10; changes are suppressed unless both periods contain at least 5 games.",
]

SITUATION_METHODOLOGY = [
    "Situation slices use the same counts and complete-draft denominators as the report; each slice rate divides by complete team-games in that slice.",
    "Each slice lists the team's overall most frequent picks or bans, including slices where that champion has zero occurrences.",
    "Series standing uses the selected team's pre-game score in the same series: Leading has more wins than the opponent, Tied equal wins, Trailing fewer wins.",
    "Games with an unknown side or pre-game score are excluded from that breakdown and reported as unknown games; they are not guessed.",
    "Confidence tiers describe each slice's complete-draft sample size: fewer than 5 is insufficient, 5–19 Low, 20–49 Medium, and 50+ High.",
]

SIDE_LABELS = {"blue": "Blue side", "red": "Red side"}
STANDING_LABELS = {"leading": "Leading", "tied": "Tied", "trailing": "Trailing"}


@dataclass(frozen=True)
class _TeamGame:
    series_id: str
    game: ScoutingGame
    team: ScoutingTeam
    opponent: ScoutingTeam
    score_before: tuple[int, int] | None


class ScoutingStatsService:
    def __init__(self, provider: ScoutingDataProvider):
        self.provider = provider
        self._full_load_lock = Lock()

    def _load_all_series(self) -> tuple[list[str], list[ScoutingSeriesData]]:
        with self._full_load_lock:
            series_ids = self.provider.list_series_ids()
            loaded = [self.provider.load_series(series_id) for series_id in series_ids]
            return series_ids, loaded

    def warm_up(self) -> None:
        self._load_all_series()

    def get_teams(self) -> ScoutingTeamsResponse:
        series_ids, loaded = self._load_all_series()
        valid_series = [series for series in loaded if series.valid_session_count > 0]
        partial_series = sum(series.status == "partial" for series in loaded)
        unavailable_series = sum(series.status == "unavailable" for series in loaded)
        warnings = list(dict.fromkeys(warning for series in loaded for warning in series.warnings))[:20]

        if not series_ids or not valid_series:
            message = "No complete, valid GRID series data is available for team selection."
            return ScoutingTeamsResponse(
                status="unavailable",
                indexed_series=len(series_ids),
                series_with_valid_sessions=len(valid_series),
                partial_series=partial_series,
                unavailable_series=unavailable_series,
                warnings=[*warnings, message],
                message=message,
            )

        names_by_team: dict[str, Counter[str]] = defaultdict(Counter)
        series_by_team: dict[str, set[str]] = defaultdict(set)
        for series in valid_series:
            for game in series.games:
                for team in game.teams:
                    series_by_team[team.team_id].add(series.series_id)
                    if team.name:
                        names_by_team[team.team_id][team.name] += 1

        teams = []
        for team_id, series_set in series_by_team.items():
            name_counts = names_by_team[team_id]
            if name_counts:
                top_count = name_counts.most_common(1)[0][1]
                top_names = [name for name, count in name_counts.items() if count == top_count]
                name = top_names[0] if len(top_names) == 1 else None
            else:
                name = None
            teams.append(
                ScoutingTeamOption(
                    team_id=team_id,
                    name=name,
                    series_count=len(series_set),
                )
            )
        teams.sort(key=lambda team: ((team.name or team.team_id).casefold(), team.team_id))

        if not teams:
            status = "empty"
            message = "No team identifiers are available in valid GRID game records."
        elif partial_series or unavailable_series:
            status = "partial"
            message = "Some indexed series are incomplete; team options use only valid GRID sessions."
        else:
            status = "available"
            message = None

        return ScoutingTeamsResponse(
            status=status,
            teams=teams,
            indexed_series=len(series_ids),
            series_with_valid_sessions=len(valid_series),
            partial_series=partial_series,
            unavailable_series=unavailable_series,
            warnings=warnings,
            message=message,
        )

    def _load_series_data(
        self,
    ) -> tuple[list[str], list[ScoutingSeriesData], list[ScoutingSeriesData], list[str]]:
        series_ids, loaded = self._load_all_series()
        valid_series = [series for series in loaded if series.valid_session_count > 0]
        warnings = list(dict.fromkeys(warning for series in loaded for warning in series.warnings))[:20]
        return series_ids, loaded, valid_series, warnings

    def _load_team_games(
        self,
        team_id: str,
        valid_series: list[ScoutingSeriesData],
    ) -> tuple[str | None, list[_TeamGame]]:
        games_by_series: dict[str, dict[str, ScoutingGame]] = defaultdict(dict)
        team_name: str | None = None
        for series in valid_series:
            for game in series.games:
                team = next((candidate for candidate in game.teams if candidate.team_id == team_id), None)
                if team is None:
                    continue
                team_name = team_name or team.name
                existing = games_by_series[series.series_id].get(game.game_id)
                if existing is None or game.session_number > existing.session_number:
                    games_by_series[series.series_id][game.game_id] = game
        return team_name, self._with_pre_game_scores(team_id, games_by_series)

    @staticmethod
    def _slice(
        entries: list[_TeamGame],
        side: str | None,
        game_number: int | None,
        score_before: str | None,
    ) -> tuple[list[_TeamGame], list[_TeamGame], list[str]]:
        eligible_by_filter = [
            entry
            for entry in entries
            if game_number is None or entry.game.game_number == game_number
        ]
        unsupported_fields = ["fearless_fallback"]
        if side is not None and any(entry.team.side is None for entry in eligible_by_filter):
            unsupported_fields.append("side")
        side_filtered = [
            entry
            for entry in eligible_by_filter
            if side is None or entry.team.side == side
        ]
        if score_before is not None and any(entry.score_before is None for entry in side_filtered):
            unsupported_fields.append("score_before")
        filtered_games = [
            entry
            for entry in side_filtered
            if score_before is None or ScoutingStatsService._format_score(entry.score_before) == score_before
        ]
        complete_games = [
            entry for entry in filtered_games if entry.game.draft_coverage == "complete"
        ]
        return filtered_games, complete_games, unsupported_fields

    def get_report(
        self,
        team_id: str,
        *,
        side: str | None = None,
        game_number: int | None = None,
        score_before: str | None = None,
    ) -> ScoutingReport:
        team_id = team_id.strip()
        filters = ScoutingReportFilters(
            side=side,
            game_number=game_number,
            score_before=score_before,
        )
        series_ids, loaded, valid_series, warnings = self._load_series_data()
        if not series_ids or not valid_series:
            return self._empty_report(
                team_id,
                filters,
                status="unavailable",
                series_count=len(series_ids),
                warnings=warnings,
                message="No complete, valid GRID series data is available for scouting.",
            )

        team_name, team_games = self._load_team_games(team_id, valid_series)
        filtered_games, complete_games, unsupported_fields = self._slice(
            team_games,
            side,
            game_number,
            score_before,
        )
        side_unknown = sum(entry.team.side is None for entry in team_games)
        score_unknown = sum(entry.score_before is None for entry in team_games)
        coverage = ScoutingCoverage(
            indexed_series=len(series_ids),
            series_with_valid_sessions=len(valid_series),
            unavailable_series=sum(series.status == "unavailable" for series in loaded),
            partial_series=sum(series.status == "partial" for series in loaded),
            complete_draft_games=sum(entry.game.draft_coverage == "complete" for entry in team_games),
            partial_draft_games=sum(entry.game.draft_coverage == "partial" for entry in team_games),
            missing_draft_games=sum(entry.game.draft_coverage == "missing" for entry in team_games),
            games_without_dates=sum(entry.game.started_at is None for entry in team_games),
            games_without_side=side_unknown,
            games_without_pre_game_score=score_unknown,
        )
        samples = ScoutingSampleCounts(
            team_games_considered=len(team_games),
            filter_matched_team_games=len(filtered_games),
            pick_denominator=len(complete_games),
            ban_denominator=len(complete_games),
        )
        picks = self._observations(complete_games, "pick")
        bans = self._observations(complete_games, "ban")
        pick_confidence = self._confidence(len(complete_games))
        ban_confidence = self._confidence(len(complete_games))
        recent_changes = self._recent_changes(complete_games)

        has_partial_data = self._has_partial_team_data(team_games, valid_series)
        if not team_games or (not filtered_games and not unsupported_fields[1:]):
            status = "empty"
        elif has_partial_data or unsupported_fields[1:] or len(complete_games) != len(filtered_games):
            status = "partial"
        else:
            status = "available"

        return ScoutingReport(
            status=status,
            team_id=team_id,
            team_name=team_name,
            filters=filters,
            picks=picks,
            bans=bans,
            samples=samples,
            coverage=coverage,
            pick_confidence=pick_confidence,
            ban_confidence=ban_confidence,
            recent_changes=recent_changes,
            fearless_fallback=FearlessFallbackAnalysis(
                message=(
                    "GRID feeds do not establish Fearless lock scope, champion availability, "
                    "and comparable role or player context; no fallback is inferred."
                )
            ),
            unsupported_fields=unsupported_fields,
            warnings=warnings,
            methodology=METHODOLOGY,
        )

    def get_situations(self, team_id: str, *, limit: int = 5) -> ScoutingSituations:
        team_id = team_id.strip()
        series_ids, _, valid_series, warnings = self._load_series_data()
        if not series_ids or not valid_series:
            message = "No complete, valid GRID series data is available for scouting."
            empty_slice = self._situation_slice("overall", "All games", [], {})
            return ScoutingSituations(
                status="unavailable",
                team_id=team_id,
                overall=empty_slice,
                by_side=SituationGroup(dimension="side", unknown_games=0),
                by_game_number=SituationGroup(dimension="game_number", unknown_games=0),
                by_series_standing=SituationGroup(dimension="series_standing", unknown_games=0),
                warnings=[*warnings, message],
                methodology=SITUATION_METHODOLOGY,
            )

        team_name, team_games = self._load_team_games(team_id, valid_series)
        overall_complete = [entry for entry in team_games if entry.game.draft_coverage == "complete"]
        focus = {
            kind: self._observations(overall_complete, kind)[:limit]
            for kind in ("pick", "ban")
        }
        overall = self._situation_slice("overall", "All games", team_games, focus)

        by_side = SituationGroup(
            dimension="side",
            slices=[
                self._situation_slice(
                    side,
                    label,
                    [entry for entry in team_games if entry.team.side == side],
                    focus,
                )
                for side, label in SIDE_LABELS.items()
            ],
            unknown_games=sum(entry.team.side is None for entry in team_games),
        )
        game_numbers = sorted({entry.game.game_number for entry in team_games})
        by_game_number = SituationGroup(
            dimension="game_number",
            slices=[
                self._situation_slice(
                    str(number),
                    f"Game {number}",
                    [entry for entry in team_games if entry.game.game_number == number],
                    focus,
                )
                for number in game_numbers
            ],
            unknown_games=0,
        )
        by_series_standing = SituationGroup(
            dimension="series_standing",
            slices=[
                self._situation_slice(
                    standing,
                    label,
                    [
                        entry
                        for entry in team_games
                        if self._series_standing(entry.score_before) == standing
                    ],
                    focus,
                )
                for standing, label in STANDING_LABELS.items()
            ],
            unknown_games=sum(entry.score_before is None for entry in team_games),
        )

        has_partial_data = self._has_partial_team_data(team_games, valid_series)
        if not team_games:
            status = "empty"
        elif (
            has_partial_data
            or len(overall_complete) != len(team_games)
            or by_side.unknown_games
            or by_series_standing.unknown_games
        ):
            status = "partial"
        else:
            status = "available"

        return ScoutingSituations(
            status=status,
            team_id=team_id,
            team_name=team_name,
            overall=overall,
            by_side=by_side,
            by_game_number=by_game_number,
            by_series_standing=by_series_standing,
            warnings=warnings,
            methodology=SITUATION_METHODOLOGY,
        )

    def _situation_slice(
        self,
        key: str,
        label: str,
        entries: list[_TeamGame],
        focus: dict[DraftKind, list[ChampionObservation]],
    ) -> SituationSlice:
        complete_games = [entry for entry in entries if entry.game.draft_coverage == "complete"]
        return SituationSlice(
            key=key,
            label=label,
            filter_matched_team_games=len(entries),
            complete_draft_games=len(complete_games),
            picks=self._observations_for(complete_games, "pick", focus.get("pick", [])),
            bans=self._observations_for(complete_games, "ban", focus.get("ban", [])),
            confidence=self._confidence(len(complete_games)),
        )

    @classmethod
    def _observations_for(
        cls,
        games: list[_TeamGame],
        kind: DraftKind,
        champions: list[ChampionObservation],
    ) -> list[ChampionObservation]:
        observed = {item.champion_id: item for item in cls._observations(games, kind)}
        denominator = len(games)
        tier = cls._confidence(denominator).tier
        rate_low, rate_high = cls._wilson(0, denominator)
        return [
            observed.get(champion.champion_id)
            or ChampionObservation(
                champion_id=champion.champion_id,
                champion_name=champion.champion_name,
                count=0,
                denominator=denominator,
                rate=0,
                rate_low=rate_low,
                rate_high=rate_high,
                sample_size=denominator,
                confidence=tier,
            )
            for champion in champions
        ]

    @staticmethod
    def _series_standing(score: tuple[int, int] | None) -> str | None:
        if score is None:
            return None
        if score[0] > score[1]:
            return "leading"
        if score[0] < score[1]:
            return "trailing"
        return "tied"

    def get_matchup(
        self,
        team_a_id: str,
        team_b_id: str,
        *,
        game_number: int | None = None,
        team_a_side: str | None = None,
    ) -> ScoutingMatchup:
        team_a_id = team_a_id.strip()
        team_b_id = team_b_id.strip()
        series_ids, _, valid_series, warnings = self._load_series_data()
        team_a_name, team_a_games = self._load_team_games(team_a_id, valid_series)
        team_b_name, team_b_games = self._load_team_games(team_b_id, valid_series)
        latest_date = max(
            (
                self._as_utc(game.started_at)
                for series in valid_series
                for game in series.games
                if game.started_at is not None
            ),
            default=None,
        )
        team_b_side = {"blue": "red", "red": "blue"}.get(team_a_side)
        team_a = self._matchup_team(
            team_a_id,
            team_a_name,
            team_a_games,
            side=team_a_side,
            game_number=game_number,
            latest_date=latest_date,
        )
        team_b = self._matchup_team(
            team_b_id,
            team_b_name,
            team_b_games,
            side=team_b_side,
            game_number=game_number,
            latest_date=latest_date,
        )
        head_to_head_games = [
            entry
            for entry in team_a_games
            if entry.opponent.team_id == team_b_id
            and entry.game.winner_team_id in {team_a_id, team_b_id}
        ]
        head_to_head = HeadToHead(
            games=len(head_to_head_games),
            team_a_wins=sum(entry.game.winner_team_id == team_a_id for entry in head_to_head_games),
            team_b_wins=sum(entry.game.winner_team_id == team_b_id for entry in head_to_head_games),
            confidence=self._confidence(len(head_to_head_games)),
        )
        shown_a = team_a.overall if team_a.context_fallback else team_a.context
        shown_b = team_b.overall if team_b.context_fallback else team_b.context

        if not series_ids or not valid_series:
            status = "unavailable"
            warnings.append("No complete, valid GRID series data is available for scouting.")
        elif not team_a_games or not team_b_games:
            status = "empty"
            warnings.append("One or both GRID team identifiers have no matching game history.")
        elif self._has_partial_team_data([*team_a_games, *team_b_games], valid_series):
            status = "partial"
        else:
            status = "available"

        return ScoutingMatchup(
            status=status,
            game_number=game_number,
            team_a=team_a,
            team_b=team_b,
            head_to_head=head_to_head,
            matchup_confidence=self._confidence(
                min(shown_a.confidence.sample_size, shown_b.confidence.sample_size)
            ),
            warnings=list(dict.fromkeys(warnings))[:20],
            methodology=METHODOLOGY,
        )

    def _matchup_team(
        self,
        team_id: str,
        team_name: str | None,
        entries: list[_TeamGame],
        *,
        side: str | None,
        game_number: int | None,
        latest_date: datetime | None,
    ) -> MatchupTeamInsights:
        context_filtered, context_games, _ = self._slice(entries, side, game_number, None)
        overall_filtered, overall_games, _ = self._slice(entries, None, None, None)
        context = self._matchup_slice(context_games, context_filtered)
        overall = self._matchup_slice(overall_games, overall_filtered)
        recent_start = latest_date - timedelta(days=RECENT_WINDOW_DAYS) if latest_date else None
        recent_games = [
            entry
            for entry in entries
            if entry.game.draft_coverage == "complete"
            and entry.game.started_at is not None
            and recent_start is not None
            and self._as_utc(entry.game.started_at) >= recent_start
        ]
        return MatchupTeamInsights(
            team_id=team_id,
            team_name=team_name,
            side=side,
            context=context,
            overall=overall,
            recent_confidence=self._confidence(len(recent_games)),
            context_fallback=context.confidence.sample_size < MINIMUM_CONFIDENCE_SAMPLE,
        )

    @staticmethod
    def _has_partial_team_data(
        entries: list[_TeamGame], valid_series: list[ScoutingSeriesData]
    ) -> bool:
        games_by_series: dict[str, set[tuple[str, int]]] = defaultdict(set)
        for entry in entries:
            games_by_series[entry.series_id].add(
                (entry.game.game_id, entry.game.session_number)
            )
        for series in valid_series:
            team_game_ids = games_by_series.get(series.series_id)
            if not team_game_ids:
                continue
            if series.status != "available" or any(
                (game.game_id, game.session_number) in team_game_ids
                and game.draft_coverage != "complete"
                for game in series.games
            ):
                return True
        return False

    def _matchup_slice(
        self,
        complete_games: list[_TeamGame],
        filtered_games: list[_TeamGame],
    ) -> MatchupTeamSlice:
        return MatchupTeamSlice(
            picks=self._observations(complete_games, "pick")[:10],
            bans=self._observations(complete_games, "ban")[:10],
            confidence=self._confidence(len(complete_games)),
            filter_matched_team_games=len(filtered_games),
        )

    @staticmethod
    def _as_utc(value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)

    @staticmethod
    def _with_pre_game_scores(
        team_id: str,
        games_by_series: dict[str, dict[str, ScoutingGame]],
    ) -> list[_TeamGame]:
        result: list[_TeamGame] = []
        for series_id, unique_games in games_by_series.items():
            by_number: dict[int, list[ScoutingGame]] = defaultdict(list)
            for game in unique_games.values():
                by_number[game.game_number].append(game)
            wins: Counter[str] = Counter()
            score_known = True
            expected_game_number = 1
            for number in sorted(by_number):
                numbered_games = by_number[number]
                if number != expected_game_number or len(numbered_games) != 1:
                    score_known = False
                for game in numbered_games:
                    team = next(candidate for candidate in game.teams if candidate.team_id == team_id)
                    opponent = next(candidate for candidate in game.teams if candidate.team_id != team_id)
                    score = (wins[team_id], wins[opponent.team_id]) if score_known else None
                    result.append(_TeamGame(series_id, game, team, opponent, score))
                    if game.winner_team_id is None or len(numbered_games) != 1:
                        score_known = False
                    else:
                        wins[game.winner_team_id] += 1
                expected_game_number = number + 1
        return result

    @classmethod
    def _observations(
        cls,
        games: list[_TeamGame],
        kind: DraftKind,
    ) -> list[ChampionObservation]:
        counts: Counter[str] = Counter()
        names: dict[str, str] = {}
        for entry in games:
            champions: set[str] = set()
            for action in entry.game.draft_actions:
                if action.team_id == entry.team.team_id and action.kind == kind:
                    champions.add(action.champion_id)
                    if action.champion_name:
                        names.setdefault(action.champion_id, action.champion_name)
            counts.update(champions)
        denominator = len(games)
        confidence = cls._confidence(denominator).tier
        return [
            ChampionObservation(
                champion_id=champion_id,
                champion_name=names.get(champion_id),
                count=count,
                denominator=denominator,
                rate=count / denominator if denominator else 0,
                rate_low=cls._wilson(count, denominator)[0],
                rate_high=cls._wilson(count, denominator)[1],
                sample_size=denominator,
                confidence=confidence,
            )
            for champion_id, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
        ]

    @staticmethod
    def _wilson(count: int, denominator: int, z: float = 1.96) -> tuple[float, float]:
        if denominator <= 0:
            return 0.0, 0.0
        rate = count / denominator
        z_squared = z * z
        divisor = 1 + z_squared / denominator
        center = (rate + z_squared / (2 * denominator)) / divisor
        margin = z * (
            rate * (1 - rate) / denominator + z_squared / (4 * denominator * denominator)
        ) ** 0.5 / divisor
        return max(0.0, center - margin), min(1.0, center + margin)

    @staticmethod
    def _confidence(sample_size: int) -> ScoutingConfidence:
        if sample_size < MINIMUM_CONFIDENCE_SAMPLE:
            tier = "insufficient_data"
        elif sample_size < MEDIUM_CONFIDENCE_SAMPLE:
            tier = "low"
        elif sample_size < HIGH_CONFIDENCE_SAMPLE:
            tier = "medium"
        else:
            tier = "high"
        return ScoutingConfidence(
            tier=tier,
            sample_size=sample_size,
            methodology=(
                "Sample-size descriptor only; not a calibrated probability or statistical certainty."
            ),
        )

    @classmethod
    def _recent_changes(cls, games: list[_TeamGame]) -> RecentChanges:
        dated_games = sorted(
            (entry for entry in games if entry.game.started_at is not None),
            key=lambda entry: (
                entry.game.started_at,
                entry.series_id,
                entry.game.game_number,
                entry.game.game_id,
            ),
        )
        recent = dated_games[-RECENT_PERIOD_SIZE:]
        previous = dated_games[-2 * RECENT_PERIOD_SIZE : -RECENT_PERIOD_SIZE]
        if not dated_games:
            return RecentChanges(
                status="unavailable",
                recent_games=0,
                previous_games=0,
                message="No dated eligible team-games are available for comparison.",
            )
        if len(recent) < MINIMUM_COMPARISON_SAMPLE or len(previous) < MINIMUM_COMPARISON_SAMPLE:
            return RecentChanges(
                status="insufficient_data",
                recent_games=len(recent),
                previous_games=len(previous),
                recent_start=recent[0].game.started_at,
                recent_end=recent[-1].game.started_at,
                previous_start=previous[0].game.started_at if previous else None,
                previous_end=previous[-1].game.started_at if previous else None,
                message="At least 5 dated eligible games in each comparison period are required.",
            )

        changes: list[RecentChampionChange] = []
        for kind in ("pick", "ban"):
            recent_counts, recent_names = cls._counts_by_champion(recent, kind)
            previous_counts, previous_names = cls._counts_by_champion(previous, kind)
            for champion_id in sorted(recent_counts.keys() | previous_counts.keys()):
                recent_count = recent_counts[champion_id]
                previous_count = previous_counts[champion_id]
                recent_rate = recent_count / len(recent)
                previous_rate = previous_count / len(previous)
                delta = recent_rate - previous_rate
                if delta == 0:
                    continue
                changes.append(
                    RecentChampionChange(
                        kind=kind,
                        champion_id=champion_id,
                        champion_name=recent_names.get(champion_id)
                        or previous_names.get(champion_id),
                        recent_count=recent_count,
                        previous_count=previous_count,
                        recent_games=len(recent),
                        previous_games=len(previous),
                        recent_rate=recent_rate,
                        previous_rate=previous_rate,
                        rate_delta=delta,
                    )
                )
        changes.sort(key=lambda item: (-abs(item.rate_delta), item.kind, item.champion_id))
        return RecentChanges(
            status="available",
            recent_games=len(recent),
            previous_games=len(previous),
            recent_start=recent[0].game.started_at,
            recent_end=recent[-1].game.started_at,
            previous_start=previous[0].game.started_at,
            previous_end=previous[-1].game.started_at,
            items=changes,
        )

    @staticmethod
    def _counts_by_champion(
        games: list[_TeamGame],
        kind: DraftKind,
    ) -> tuple[Counter[str], dict[str, str]]:
        counts: Counter[str] = Counter()
        names: dict[str, str] = {}
        for entry in games:
            champions = {
                action.champion_id
                for action in entry.game.draft_actions
                if action.team_id == entry.team.team_id and action.kind == kind
            }
            counts.update(champions)
            for action in entry.game.draft_actions:
                if action.team_id == entry.team.team_id and action.kind == kind and action.champion_name:
                    names.setdefault(action.champion_id, action.champion_name)
        return counts, names

    @staticmethod
    def _format_score(score: tuple[int, int] | None) -> str | None:
        return f"{score[0]}-{score[1]}" if score is not None else None

    @classmethod
    def _empty_report(
        cls,
        team_id: str,
        filters: ScoutingReportFilters,
        *,
        status: str,
        series_count: int,
        warnings: list[str],
        message: str,
    ) -> ScoutingReport:
        confidence = cls._confidence(0)
        return ScoutingReport(
            status=status,
            team_id=team_id,
            filters=filters,
            samples=ScoutingSampleCounts(
                team_games_considered=0,
                filter_matched_team_games=0,
                pick_denominator=0,
                ban_denominator=0,
            ),
            coverage=ScoutingCoverage(
                indexed_series=series_count,
                series_with_valid_sessions=0,
                unavailable_series=series_count,
                partial_series=0,
                complete_draft_games=0,
                partial_draft_games=0,
                missing_draft_games=0,
                games_without_dates=0,
                games_without_side=0,
                games_without_pre_game_score=0,
            ),
            pick_confidence=confidence,
            ban_confidence=confidence,
            recent_changes=RecentChanges(
                status="unavailable",
                recent_games=0,
                previous_games=0,
                message=message,
            ),
            fearless_fallback=FearlessFallbackAnalysis(
                message="GRID does not provide evidence to determine Fearless fallback behavior."
            ),
            unsupported_fields=["fearless_fallback"],
            warnings=[*warnings, message],
            methodology=METHODOLOGY,
        )