export const SCOUTING_SUMMARY_NOTES_STORAGE_KEY = "macromind.scouting.summary-notes.v1";
const LEGACY_SUMMARIES_STORAGE_KEY = "macromind.scouting.game-summaries.v1";
export const MAX_SUMMARY_NOTES_LENGTH = 5000;

export type SummaryStorage = Pick<Storage, "getItem" | "setItem">;
type SummaryNotes = Record<string, string>;

function getStorage(storage?: SummaryStorage): SummaryStorage {
  if (storage) return storage;
  if (typeof window === "undefined") {
    throw new Error("Coach notes are only available in a browser.");
  }
  try {
    return window.localStorage;
  } catch {
    throw new Error("Browser storage is unavailable for coach notes.");
  }
}

function noteKey(seriesId: number, gameNumber: number): string {
  return `${seriesId}-${gameNumber}`;
}

function readLegacyNotes(storage: SummaryStorage): SummaryNotes {
  const raw = storage.getItem(LEGACY_SUMMARIES_STORAGE_KEY);
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return {};
    return Object.fromEntries(
      parsed.flatMap((item) => {
        if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
        const summary = item as Record<string, unknown>;
        if (
          !Number.isSafeInteger(summary.series_id) ||
          !Number.isSafeInteger(summary.game_number) ||
          typeof summary.notes !== "string"
        ) {
          return [];
        }
        return [[noteKey(Number(summary.series_id), Number(summary.game_number)), summary.notes]];
      }),
    );
  } catch {
    return {};
  }
}

function readNotes(storage: SummaryStorage): SummaryNotes {
  const raw = storage.getItem(SCOUTING_SUMMARY_NOTES_STORAGE_KEY);
  if (raw === null) {
    const migrated = readLegacyNotes(storage);
    if (Object.keys(migrated).length > 0) {
      storage.setItem(SCOUTING_SUMMARY_NOTES_STORAGE_KEY, JSON.stringify(migrated));
    }
    return migrated;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Saved coach notes could not be decoded.");
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.values(parsed).some((value) => typeof value !== "string")
  ) {
    throw new Error("Saved coach notes contain invalid records.");
  }
  return parsed as SummaryNotes;
}

export function readSummaryNotes(
  seriesId: number,
  gameNumber: number,
  storage?: SummaryStorage,
): string {
  return readNotes(getStorage(storage))[noteKey(seriesId, gameNumber)] ?? "";
}

export function writeSummaryNote(
  seriesId: number,
  gameNumber: number,
  notes: string,
  storage?: SummaryStorage,
): void {
  if (!Number.isSafeInteger(seriesId) || seriesId < 1 || !Number.isSafeInteger(gameNumber) || gameNumber < 1) {
    throw new Error("Coach notes require a valid series and game number.");
  }
  if (notes.length > MAX_SUMMARY_NOTES_LENGTH) {
    throw new Error(`Coach notes must be ${MAX_SUMMARY_NOTES_LENGTH} characters or fewer.`);
  }
  const targetStorage = getStorage(storage);
  const allNotes = readNotes(targetStorage);
  allNotes[noteKey(seriesId, gameNumber)] = notes;
  targetStorage.setItem(SCOUTING_SUMMARY_NOTES_STORAGE_KEY, JSON.stringify(allNotes));
}
