# Scout Report API contract

## Team choices

`GET /scouting/teams` lists distinct GRID team IDs and feed-provided names for the comparison controls. `series_count` is the number of indexed valid series containing the team. If one ID has conflicting equally common names, `name` is null and clients should display the ID instead of guessing. The response includes source coverage and warnings; partial or unavailable data must be shown as such rather than hidden.

## Historical report

`GET /scouting/report` returns historical observations for one GRID team identifier. The identifier is a source `team_id`, not a display name; callers can request a report for each side of a comparison independently.

```text
GET /scouting/report?team_id=<grid-team-id>&side=blue&game_number=2&score_before=1-0
```

Supported query parameters:

- `team_id` (required): non-empty GRID team ID.
- `side` (optional): `blue` or `red` from the selected team's perspective.
- `game_number` (optional): positive game number.
- `score_before` (optional): team wins–opponent wins before the game, formatted `n-n` (for example `1-0`).

Invalid filter values return HTTP 422. A requested side or pre-game score that cannot be established from the feed is excluded from that filter's sample and named in `unsupported_fields`; unknown historical values are never inferred.

The response contains:

- `status`: `available`, `partial`, `unavailable`, or `empty`.
- `filters`: the applied filter values.
- `picks` and `bans`: champion IDs, optional feed-provided names, count, denominator, rate, sample size, and confidence tier. Results are ordered by count descending.
- `samples`: team-games considered, filter-matched team-games, and pick/ban denominators.
- `coverage`: indexed and valid series, unavailable/partial series, complete/partial/missing drafts, and missing date/side/pre-game-score counts.
- `pick_confidence` and `ban_confidence`: sample-size tiers plus methodology text.
- `recent_changes`: comparison status, both period sizes/date ranges, and per-champion count/rate differences when supported.
- `fearless_fallback`: explicitly `unsupported` unless GRID evidence can establish lock scope, availability, and comparable role/player context.
- `unsupported_fields`, `warnings`, and `methodology`: limitations and calculation definitions.

A pick or team-issued ban count is the number of distinct qualifying team-games containing that champion. Its rate is `count / denominator`, where the denominator includes only filter-matched team-games with complete draft coverage; partial and missing drafts are excluded. Pick and ban denominators are returned separately even though the current provider's draft-coverage signal applies to the whole draft.

Confidence tiers describe sample size, not calibrated statistical certainty: fewer than 5 eligible games is `insufficient_data`; 5–19 is `low`; 20–49 is `medium`; 50 or more is `high`. The tier and underlying sample size are both included.

Pre-game scores are calculated only from earlier numbered games in the same series with known results. If an earlier result is unavailable, the current score is unknown and is not included in a `score_before` match.

Recent comparisons use the latest 10 dated, complete, filter-matched team-games and the immediately preceding 10. Both period sizes are returned; champion changes are withheld unless each period contains at least 5 eligible games. A missing date makes that game ineligible for this comparison.

## Official completed-game summaries

The Planner sends a summary to `POST /scouting/summaries/normalize` only after the backend accepts `POST /planner/complete-game` and only for the `main` branch. The request contains `series_id`, `branch`, `completed_game`, the post-game `score`, and `confidence`. The endpoint is stateless: it validates a positive series ID, a complete draft (five picks and five bans per team), a score total matching the game number, and confidence tiers matching the documented sample thresholds, then returns a normalized summary. Non-main branches and invalid completion data receive HTTP 422.

The Planner upserts accepted summaries in browser `localStorage` under `macromind.scouting.game-summaries.v1`, keyed by `(series_id, game_number)`. Repeated completions replace the same summary without losing coach notes; notes are editable up to 5,000 characters. Cards are collapsed by default and ordered by series ID and game number. If the normalizer is unavailable, the Planner falls back to the already validated official completion response and shows that fallback in its status message. What-If drafts never enter this path.

Confidence on a completion summary uses the smallest pick or ban sample across both Planner teams, matched to GRID teams only when each name resolves uniquely. Ambiguous, unmatched, empty, unavailable, or failed historical reports produce `insufficient_data` with sample size zero; these labels describe sample sizes, not calibrated certainty.

This temporary store is browser-local: it survives reloads on the same browser and origin, but is neither server-durable nor shared across devices. The current backend has no configured Supabase connection or compatible persistence service, so no database schema or migration was added. Replace the storage adapter when an approved shared persistence integration is available.

## Data and integration boundary

The API reads the configured local GRID data through the replaceable provider and caches normalized series results in memory. It does not write GRID-derived data to disk or use Supabase. Call the provider's `invalidate()` method after changing feed files so the next report reloads them.

The report contract can be consumed by the Scout Report and Series Planner without Planner-specific transformations: request one report per GRID team ID and use the returned filters, observations, coverage, confidence, and methodology together. The Planner integration uses its successful main-branch completion response and never sends What-If drafts to the summary normalizer.

## Visual reference status

The supplied desktop frames show paired team comparisons and a Game Summaries right-side state. The report places the summary panel beside the two scouting panels at wide viewports and stacks it in document flow on narrow screens. Each summary is a keyboard-operable collapsed disclosure with an editable notes field. No browser-based viewport or interaction run was performed for this milestone.
