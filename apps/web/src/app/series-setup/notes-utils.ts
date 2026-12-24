// Helpers for coach notes: checklists, @role tags, version diffs and search.

export const NOTES_MAX = 5000;

/** Tags a coach can put in notes to address a player, e.g. "@Mid ward raptors at 3:15". */
export const PLAYER_TAGS = ["@Top", "@Jungle", "@Mid", "@Bot", "@Support", "@Team"] as const;
export type PlayerTag = (typeof PLAYER_TAGS)[number];

const CHECKLIST = /^(\s*)- \[( |x|X)\] (.*)$/;
const TAG = /@(Top|Jungle|Mid|Bot|Support|Team)\b/gi;

export type NoteLine =
  | { kind: "check"; index: number; done: boolean; text: string }
  | { kind: "text"; index: number; text: string };

export function parseLines(notes: string): NoteLine[] {
  return notes.split("\n").map((line, index) => {
    const match = line.match(CHECKLIST);
    return match
      ? { kind: "check", index, done: match[2].toLowerCase() === "x", text: match[3] }
      : { kind: "text", index, text: line };
  });
}

/** Tick or untick the checklist item on line `index`. */
export function toggleChecklistLine(notes: string, index: number): string {
  const lines = notes.split("\n");
  const match = lines[index]?.match(CHECKLIST);
  if (!match) return notes;
  lines[index] = `${match[1]}- [${match[2] === " " ? "x" : " "}] ${match[3]}`;
  return lines.join("\n");
}

export function checklistProgress(notes: string): { done: number; total: number } {
  const items = parseLines(notes).filter((line) => line.kind === "check");
  return { done: items.filter((line) => line.kind === "check" && line.done).length, total: items.length };
}

/** How many lines mention each tag. */
export function tagCounts(notes: string): Map<PlayerTag, number> {
  const counts = new Map<PlayerTag, number>();
  for (const line of notes.split("\n")) {
    const seen = new Set<PlayerTag>();
    for (const match of line.matchAll(TAG)) {
      const tag = PLAYER_TAGS.find((t) => t.toLowerCase() === match[0].toLowerCase());
      if (tag) seen.add(tag);
    }
    for (const tag of seen) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return counts;
}

export function lineHasTag(line: string, tag: PlayerTag): boolean {
  return new RegExp(`${tag}\\b`, "i").test(line);
}

/** Splits text into plain parts and @tags, for highlighting. */
export function splitTags(text: string): { text: string; tag: boolean }[] {
  const parts: { text: string; tag: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(TAG)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), tag: false });
    parts.push({ text: match[0], tag: true });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), tag: false });
  return parts;
}

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** Line diff from `before` to `after` (longest common subsequence; notes are short). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: "removed", text: a[i] });
      i += 1;
    } else {
      out.push({ kind: "added", text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) out.push({ kind: "removed", text: a[i++] });
  while (j < b.length) out.push({ kind: "added", text: b[j++] });
  return out;
}

export type SearchHit = { line: string; lineNumber: number };

/** Lines of `notes` that contain every word of `query` (case-insensitive). */
export function searchNotes(notes: string, query: string, limit = 3): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: SearchHit[] = [];
  notes.split("\n").forEach((line, index) => {
    const lower = line.toLowerCase();
    if (hits.length < limit && words.every((word) => lower.includes(word))) {
      hits.push({ line: line.trim(), lineNumber: index + 1 });
    }
  });
  return hits;
}

/** Appends a block to the notes with a blank line between, within the limit. */
export function appendBlock(notes: string, block: string): string {
  const joined = notes.trim() ? `${notes.replace(/\s+$/, "")}\n\n${block}` : block;
  return joined.slice(0, NOTES_MAX);
}
