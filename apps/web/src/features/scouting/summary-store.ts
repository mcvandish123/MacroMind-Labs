import type {
  ScoutingGameSummary,
  ScoutingConfidenceTier,
  TeamId,
} from "@/services/api";

export const SCOUTING_SUMMARIES_STORAGE_KEY = "macromind.scouting.game-summaries.v1";
export const MAX_SUMMARY_NOTES_LENGTH = 5000;

export type StoredScoutingSummary = ScoutingGameSummary & {
  team_names: Record<TeamId, string>;
  notes: string;
};

export type SummaryStorage = Pick<Storage, "getItem" | "setItem">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoredSummary(value: unknown): value is StoredScoutingSummary {
  if (!isRecord(value) || !isRecord(value.completed_game) || !isRecord(value.score)) return false;
  if (!isRecord(value.confidence) || !isRecord(value.team_names)) return false;

  const seriesId = value.series_id;
  const gameNumber = value.game_number;
  const game = value.completed_game;
  const score = value.score;
  const confidence = value.confidence;
  const actions = game.actions;
  const tier = confidence.tier as ScoutingConfidenceTier;
  const expectedTier =
    Number(confidence.sample_size) < 5
      ? "insufficient_data"
      : Number(confidence.sample_size) < 20
        ? "low"
        : Number(confidence.sample_size) < 50
          ? "medium"
          : "high";

  if (
    !Number.isSafeInteger(seriesId) ||
    Number(seriesId) < 1 ||
    !Number.isSafeInteger(gameNumber) ||
    Number(gameNumber) < 1 ||
    game.game_number !== gameNumber ||
    (game.winner !== "team_a" && game.winner !== "team_b") ||
    !Array.isArray(actions) ||
    actions.length !== 20 ||
    !Number.isSafeInteger(score.team_a) ||
    !Number.isSafeInteger(score.team_b) ||
    Number(score.team_a) < 0 ||
    Number(score.team_b) < 0 ||
    Number(score.team_a) + Number(score.team_b) !== gameNumber ||
    !["insufficient_data", "low", "medium", "high"].includes(tier) ||
    !Number.isSafeInteger(confidence.sample_size) ||
    Number(confidence.sample_size) < 0 ||
    tier !== expectedTier ||
    typeof confidence.methodology !== "string" ||
    typeof value.team_names.team_a !== "string" ||
    typeof value.team_names.team_b !== "string" ||
    typeof value.notes !== "string"
  ) {
    return false;
  }

  const actionCounts = new Map<string, number>();
  for (const action of actions) {
    if (
      !isRecord(action) ||
      (action.kind !== "pick" && action.kind !== "ban") ||
      (action.team_id !== "team_a" && action.team_id !== "team_b") ||
      typeof action.champion_id !== "string"
    ) {
      return false;
    }
    const key = `${action.kind}:${action.team_id}`;
    actionCounts.set(key, (actionCounts.get(key) ?? 0) + 1);
  }

  return ["pick:team_a", "pick:team_b", "ban:team_a", "ban:team_b"].every(
    (key) => actionCounts.get(key) === 5,
  );
}

function getStorage(storage?: SummaryStorage): SummaryStorage {
  if (storage) return storage;
  if (typeof window === "undefined") {
    throw new Error("Scout Report summaries are only available in a browser.");
  }
  try {
    return window.localStorage;
  } catch {
    throw new Error("Browser storage is unavailable for Scout Report summaries.");
  }
}

function sortSummaries(summaries: StoredScoutingSummary[]): StoredScoutingSummary[] {
  return summaries.sort(
    (left, right) => left.series_id - right.series_id || left.game_number - right.game_number,
  );
}

export function readScoutingSummaries(storage?: SummaryStorage): StoredScoutingSummary[] {
  const raw = getStorage(storage).getItem(SCOUTING_SUMMARIES_STORAGE_KEY);
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Saved Scout Report summaries could not be decoded.");
  }
  if (!Array.isArray(parsed) || !parsed.every(isStoredSummary)) {
    throw new Error("Saved Scout Report summaries contain invalid records.");
  }
  return sortSummaries(parsed);
}

export function upsertScoutingSummary(
  summary: ScoutingGameSummary,
  teamNames: Record<TeamId, string>,
  storage?: SummaryStorage,
): StoredScoutingSummary[] {
  const targetStorage = getStorage(storage);
  const previousSummaries = readScoutingSummaries(targetStorage);
  const existing = previousSummaries.find(
    (item) => item.series_id === summary.series_id && item.game_number === summary.game_number,
  );
  const record: StoredScoutingSummary = {
    ...summary,
    team_names: teamNames,
    notes: existing?.notes ?? "",
  };
  if (!isStoredSummary(record)) throw new Error("The normalized completion is not a valid Scout Report summary.");

  const next = sortSummaries([
    ...previousSummaries.filter(
      (item) => item.series_id !== summary.series_id || item.game_number !== summary.game_number,
    ),
    record,
  ]);
  targetStorage.setItem(SCOUTING_SUMMARIES_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function updateScoutingSummaryNotes(
  seriesId: number,
  gameNumber: number,
  notes: string,
  storage?: SummaryStorage,
): StoredScoutingSummary[] {
  if (notes.length > MAX_SUMMARY_NOTES_LENGTH) {
    throw new Error(`Coach notes must be ${MAX_SUMMARY_NOTES_LENGTH} characters or fewer.`);
  }
  const targetStorage = getStorage(storage);
  const summaries = readScoutingSummaries(targetStorage);
  let found = false;
  const next = summaries.map((summary) => {
    if (summary.series_id !== seriesId || summary.game_number !== gameNumber) return summary;
    found = true;
    return { ...summary, notes };
  });
  if (!found) throw new Error("The requested Scout Report summary no longer exists.");
  targetStorage.setItem(SCOUTING_SUMMARIES_STORAGE_KEY, JSON.stringify(next));
  return next;
}
