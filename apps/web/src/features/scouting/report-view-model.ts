import type {
  ChampionObservation,
  CompletedGame,
  RecentChampionChange,
  ScoutingConfidence,
  ScoutingConfidenceTier,
  SeriesScore,
  SituationGroup,
} from "@/services/api";

/** Presentation-only classes for the Recent Changes cards. */
export type RecentChangeClass = "new" | "shift" | "dropped";

export type DraftKind = "pick" | "ban";

export type Tone = "teal" | "gold" | "red" | "slate";

export type SituationSegment = {
  key: string;
  label: string;
  rate: number;
  count: number;
  denominator: number;
  /** Share of the bar: this slice's rate divided by the sum of slice rates, 0–100. */
  widthPct: number;
};

export const RECENT_CHANGE_CLASSES: RecentChangeClass[] = ["new", "shift", "dropped"];

/** New: absent before and seen now. Dropped: seen before and absent now. Shift: any other rate change. */
export function recentChangeClass(change: RecentChampionChange): RecentChangeClass {
  if (change.previous_count === 0 && change.recent_count > 0) return "new";
  if (change.recent_count === 0 && change.previous_count > 0) return "dropped";
  return "shift";
}

/** Picks the largest absolute rate change in each class; classes without data are null. */
export function classifyRecentChanges(
  items: RecentChampionChange[],
): Record<RecentChangeClass, RecentChampionChange | null> {
  const result: Record<RecentChangeClass, RecentChampionChange | null> = { new: null, shift: null, dropped: null };
  for (const item of items) {
    const changeClass = recentChangeClass(item);
    const current = result[changeClass];
    if (!current || Math.abs(item.rate_delta) > Math.abs(current.rate_delta)) {
      result[changeClass] = item;
    }
  }
  return result;
}

function championLabel(change: { champion_id: string; champion_name: string | null }): string {
  return change.champion_name ?? change.champion_id;
}

/** Card title and supporting sentence built only from the backend counts. */
export function describeRecentChange(
  changeClass: RecentChangeClass,
  change: RecentChampionChange,
): { title: string; description: string } {
  const verb = change.kind === "pick" ? "picked" : "banned";
  const name = championLabel(change);
  if (changeClass === "new") {
    return {
      title: name,
      description: `${capitalize(verb)} in ${change.recent_count} of the last ${change.recent_games} games; none in the previous ${change.previous_games}.`,
    };
  }
  if (changeClass === "dropped") {
    return {
      title: name,
      description: `Not ${verb} in the last ${change.recent_games} games; ${change.previous_count} of the previous ${change.previous_games}.`,
    };
  }
  const points = Math.round(change.rate_delta * 100);
  return {
    title: `${change.kind === "pick" ? "Picks" : "Bans"} ${name} ${points > 0 ? "more" : "less"}`,
    description: `${change.recent_count} of the last ${change.recent_games} games vs ${change.previous_count} of the previous ${change.previous_games} (${points > 0 ? "+" : ""}${points} pp).`,
  };
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Segments for one champion across a situation group. Widths are proportional to each slice's rate,
 * so slices with more games do not dominate the bar; exact counts stay on each segment.
 */
export function situationSegments(championId: string, kind: DraftKind, group: SituationGroup): SituationSegment[] {
  const segments = group.slices.map((slice) => {
    const observations = kind === "pick" ? slice.picks : slice.bans;
    const observation = observations.find((item) => item.champion_id === championId);
    return {
      key: slice.key,
      label: slice.label,
      rate: observation?.rate ?? 0,
      count: observation?.count ?? 0,
      denominator: observation?.denominator ?? slice.complete_draft_games,
    };
  });
  const totalRate = segments.reduce((sum, segment) => sum + segment.rate, 0);
  return segments.map((segment) => ({
    ...segment,
    widthPct: totalRate > 0 ? (segment.rate / totalRate) * 100 : 0,
  }));
}

export function seriesScore(games: CompletedGame[]): SeriesScore {
  return games.reduce(
    (score, game) => ({ ...score, [game.winner]: score[game.winner] + 1 }),
    { team_a: 0, team_b: 0 } as SeriesScore,
  );
}

export function gamesNewestFirst(games: CompletedGame[]): CompletedGame[] {
  return [...games].sort((left, right) => right.game_number - left.game_number);
}

export function tierTone(tier: ScoutingConfidenceTier): Tone {
  switch (tier) {
    case "high":
      return "teal";
    case "medium":
      return "gold";
    case "low":
      return "red";
    default:
      return "slate";
  }
}

export function tierLabel(tier: ScoutingConfidenceTier): string {
  switch (tier) {
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    default:
      return "Insufficient";
  }
}

/** Badge text such as "High · 12 games"; the count is the backend sample size. */
export function confidenceBadgeText(confidence: Pick<ScoutingConfidence, "tier" | "sample_size">): string {
  return `${tierLabel(confidence.tier)} · ${confidence.sample_size} ${confidence.sample_size === 1 ? "game" : "games"}`;
}

export function observationName(observation: Pick<ChampionObservation, "champion_id" | "champion_name">): string {
  return championLabel(observation);
}
