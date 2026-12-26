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
- `picks` and `bans`: champion IDs, optional feed-provided names, count, denominator, rate, 95% Wilson `rate_low`/`rate_high`, sample size, and confidence tier. Results are ordered by count descending.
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

## Matchup confidence

`GET /scouting/matchup` returns both teams' pick/ban observations and sample confidence for the Planner and series-aware Scout Report.

```text
GET /scouting/matchup?team_a_id=<grid-team-id>&team_b_id=<grid-team-id>&game_number=3&team_a_side=red
```

- Both GRID team IDs are required and must be non-empty. `game_number` and `team_a_side` are optional; Team B is filtered to the opposite side when a side is provided.
- Each team includes a `context` slice filtered by game number and side, an `overall` slice, `recent_confidence`, and `context_fallback`. A context sample with fewer than 5 complete drafts falls back to the overall slice in the UI.
- Each slice returns its matched team-game count and up to 10 pick and ban observations. Each observation has `count`, `denominator`, `rate`, and `rate_low`/`rate_high` for a 95% Wilson score interval.
- Recent confidence counts complete, dated drafts within 180 days of the latest dated game in the indexed valid GRID dataset.
- `head_to_head` includes games between the two IDs with known winners and the win counts; its confidence tier describes that game count.
- `matchup_confidence` is the lower sample-size tier of the slices actually shown, using overall for a team whose context falls back.

Confidence thresholds are unchanged: fewer than 5 eligible complete drafts is `insufficient_data`, 5–19 is `low`, 20–49 is `medium`, and 50+ is `high`. These are sample-size labels, not probabilities or calibrated statistical certainty. A champion rate is the number of complete team-games containing that champion divided by the complete team-game denominator; the Wilson interval represents uncertainty around that observed rate, not match outcome.

## Situational breakdowns

`GET /scouting/situations` returns one team's most frequent picks and bans split by side, game number and series standing. It powers the "Picks and bans by situation" section; `/scouting/report` and `/scouting/matchup` are unchanged.

```text
GET /scouting/situations?team_id=<grid-team-id>&limit=5
```

- `team_id` (required): non-empty GRID team ID, validated like `/scouting/report`. `limit` (optional, 1–10, default 5) sets how many top champions are returned. Invalid values return HTTP 422.
- `overall` is the team's whole history. Its `picks` and `bans` are the top `limit` champions by count, using the same counts, complete-draft denominators, Wilson intervals and confidence tiers as the report.
- `by_side`, `by_game_number` and `by_series_standing` each contain `slices`. Every slice lists the same overall top champions, with zero counts where a champion did not appear, so bars can be compared across slices.
  - Side slices are `blue` and `red` from the selected team's perspective.
  - Game-number slices are the game numbers observed for the team (`"1"` to `"5"`).
  - Standing slices are `leading`, `tied` and `trailing`, from the selected team's pre-game score in the same series (its wins vs the opponent's wins before that game). They use the same pre-game score as the report's `score_before` filter.
- Each slice returns `filter_matched_team_games`, `complete_draft_games` and its own confidence tier. Rates divide by `complete_draft_games`; partial and missing drafts are counted as matched but excluded from rates.
- `unknown_games` counts games left out of a breakdown because the side or pre-game score is unknown. They are never guessed. Game numbers are always known, so that group reports 0.
- `status` follows the report's rules. A group with unknown games also makes the response `partial`.

Situational breakdowns use the team's whole GRID history. The Scout Report's side, game-number and score filters apply only to the comparison cards, Fearless and Recent Changes. The UI scales each segment by that slice's rate, so slices with more games do not dominate the bar. The exact `count of denominator` for every slice is in each bar's label and tooltip.

## Shared series teams

Each series may store `team_a_grid_id` and `team_b_grid_id`, set with `PUT /series/{id}/grid-teams`. Planner pools and Scout Report use those same IDs. If a side has no saved ID, the Planner matches the setup name with `matchGridTeam` and saves the match; changing that side's team name clears its saved ID. The two IDs must differ. Deployments must apply the idempotent column additions in `apps/apis/sql/002_app_schema.sql`; without them, the Planner can continue with local name matching but cannot persist the selection.

## Official completed-game summaries

The Scout Report reads official summaries from `GET /series/{id}/draft` → `main.completed_games`. What-If scenarios are intentionally excluded. The Game Summaries panel shows:

- the current series score;
- one card per game, newest first, with the latest tagged "Newest";
- for each game, the game number, matchup, winner and running score, and situational confidence from `/scouting/matchup` for that game's number and Team A side;
- both teams' picks and bans in each card's "Draft and coach notes" disclosure.

The Refresh button and window-focus refresh reload the saved draft so teammates can see new completions. The panel shows no generated summary text.

Coach notes remain browser-local under a notes-only storage key, `macromind.scouting.summary-notes.v1`, keyed by `(series_id, game_number)` and limited to 5,000 characters. The existing `POST /scouting/summaries/normalize` endpoint remains for compatibility, but the Planner no longer calls it or stores summary cards in localStorage.

## Data and integration boundary

The scouting API reads the configured local GRID data through the replaceable provider and caches normalized series results in memory. It does not write GRID-derived data to disk or send it to third parties. Call the provider's `invalidate()` method after changing feed files so the next report reloads them. The file-based source is not deployed with the Vercel app, so scouting endpoints and the Planner panel may report unavailable there; moving the source to Supabase GRID tables is a follow-up.

The Planner reads/writes main and scenario drafts through `GET`/`PUT /series/{id}/draft`. Only accepted main-branch completions become official summary cards; summaries are not stored separately. A series-aware Scout Report opened with `?seriesId=<id>` loads the shared GRID IDs and draft, while manual selection remains available when the series is absent or cannot be loaded.

## Visual reference status

The page follows the Figma frames `4. Scout Report` and `4. Scout Report-1` (1440px wide). Sizes, colours and typography come from the exported Figma CSS:

- `#010A13` background with four blue radial glows;
- Cinzel headings and Lato body text (Lato is loaded only on this page);
- `#091428` panels with `#785A28` borders;
- teal, gold and red accents.

Layout and components:

- **Navigation:** the shared `NavBar` takes an optional `links` prop. Only this page passes Home / Prep Day / AI Rival Coach; every other page keeps the default five links. `PrepDayTabs` (Series Setup / Series Planner / Scout Report) keeps `?seriesId=`.
- **Controls:** the team toggle chooses the team shown in the lower three sections. The existing team selectors and filters are in a collapsible Report settings panel: open by default without a series, collapsed when a series loads.
- **Report sections:** `TeamComparisonCard` (×2), `SituationBreakdown`, `FearlessFallbacks` and `RecentChangesSection`. Pure display helpers are in `report-view-model.ts` and covered by `report-view-model.test.mjs`.
- **Recent Changes classes:**
  - New: absent in the previous period.
  - Dropped: absent in the recent period.
  - Shift: any other change.
  - Each card shows the largest rate change in its class.
- **Fearless Fallbacks:** shows the Figma slot layout with the backend's `unsupported` message and never names champions.
- **Game Summaries:** an overlay anchored to the top right of the comparison cards; on screens narrower than 1024px it is a sheet inside the viewport. It opens and closes with the message icon, closes with the close button or Escape, and moves focus into the panel and back to the icon.

Known differences from the mockup:

- Badges use the backend tiers (12 games is Low, not High).
- The Figma "Bans Orianna first" card needs ban order, which the API does not provide, so Shift uses rate change.
- Fearless shows no champions.
- The shared NavBar keeps its own type size.
- Report settings, coverage notes and data-quality messages are additions not in the Figma frames.
