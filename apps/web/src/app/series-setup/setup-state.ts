import type {
  GameType,
  MapElement,
  MapPoint,
  MapRole,
  MapScenario,
  ScenarioStep,
  ScenarioStyle,
  SeriesSetup,
  TeamId,
} from "@/services/api";

export const MAP_ROLES: MapRole[] = ["top", "jungle", "mid", "bot", "support"];
export const MAX_WARDS_PER_TEAM = 10;
export const MAX_WAYPOINTS = 50;
export const MAX_FIGHTS = 10;
export const MAX_DRAWINGS = 20;
export const MAX_NOTE_PINS = 15;
export const NOTE_PIN_MAX_LENGTH = 200;
export const MAX_STEPS = 8;
export const MAX_STEP_SECONDS = 60 * 60;

export const GAME_TYPE_OPTIONS: { value: GameType; label: string }[] = [
  { value: "early_game", label: "Early game" },
  { value: "mid_game", label: "Mid game" },
  { value: "late_game", label: "Late game" },
];

export const ROLE_SHORT: Record<MapRole, string> = {
  top: "TOP",
  jungle: "JG",
  mid: "MID",
  bot: "BOT",
  support: "SUP",
};

export const STYLE_OPTIONS: { value: ScenarioStyle; label: string }[] = [
  { value: "balanced", label: "Balanced" },
  { value: "early_aggression", label: "Early aggression" },
  { value: "scaling", label: "Scaling" },
  { value: "objective_control", label: "Objective control" },
  { value: "teamfight", label: "Teamfight" },
  { value: "split_push", label: "Split push" },
  { value: "vision_control", label: "Vision control" },
];

export function styleLabel(style: ScenarioStyle): string {
  return STYLE_OPTIONS.find((option) => option.value === style)?.label ?? style;
}

export const TEAM_COLORS: Record<TeamId, { fill: string; stroke: string; text: string }> = {
  team_a: { fill: "#2563eb", stroke: "#93c5fd", text: "text-sky-300" },
  team_b: { fill: "#dc2626", stroke: "#fca5a5", text: "text-rose-300" },
};

/** Colour for things without a team: fight markers and neutral drawings. */
export const NEUTRAL_COLOR = { fill: "#b45309", stroke: "#fcd34d", text: "text-amber-200" };

export function colorsFor(team: TeamId | null) {
  return team ? TEAM_COLORS[team] : NEUTRAL_COLOR;
}

export function teamName(series: SeriesSetup, team: TeamId): string {
  return team === "team_a" ? series.blue_team : series.red_team;
}

/** Tools for the map editor. */
export type EditorTool =
  | { kind: "move" }
  | { kind: "pan" }
  | { kind: "path" }
  | { kind: "draw"; team: TeamId | null }
  | { kind: "fight" }
  | { kind: "note" }
  | { kind: "place-champion"; team: TeamId; role: MapRole }
  | { kind: "place-ward"; team: TeamId };

export function clampPoint(point: MapPoint): MapPoint {
  const clamp = (value: number) => Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
  return { x: clamp(point.x), y: clamp(point.y) };
}

export function championId(team: TeamId, role: MapRole): string {
  return `${team === "team_a" ? "a" : "b"}-${role}`;
}

export function findChampion(elements: MapElement[], team: TeamId, role: MapRole): MapElement | undefined {
  return elements.find((element) => element.kind === "champion" && element.team === team && element.role === role);
}

export function nextWardId(elements: MapElement[], team: TeamId): string | null {
  const prefix = `${team === "team_a" ? "a" : "b"}-ward-`;
  const wards = elements.filter((element) => element.kind === "ward" && element.team === team);
  if (wards.length >= MAX_WARDS_PER_TEAM) return null;
  for (let n = 1; n <= MAX_WARDS_PER_TEAM * 2; n += 1) {
    const id = `${prefix}${n}`;
    if (!elements.some((element) => element.id === id)) return id;
  }
  return null;
}

/** Place a champion, or move it if that team already has one in this role. */
export function placeChampion(elements: MapElement[], team: TeamId, role: MapRole, point: MapPoint): MapElement[] {
  const id = championId(team, role);
  const existing = elements.find((element) => element.id === id);
  if (existing) {
    return elements.map((element) => (element.id === id ? { ...element, position: point } : element));
  }
  return [...elements, { id, kind: "champion", team, role, position: point, path: [] }];
}

export function placeWard(elements: MapElement[], team: TeamId, point: MapPoint): MapElement[] {
  const id = nextWardId(elements, team);
  if (!id) return elements;
  return [...elements, { id, kind: "ward", team, role: null, position: point, path: [] }];
}

export function moveElement(elements: MapElement[], id: string, point: MapPoint): MapElement[] {
  return elements.map((element) => (element.id === id ? { ...element, position: point } : element));
}

export function addWaypoint(elements: MapElement[], id: string, point: MapPoint): MapElement[] {
  return elements.map((element) =>
    element.id === id && element.kind === "champion" && element.path.length < MAX_WAYPOINTS
      ? { ...element, path: [...element.path, point] }
      : element,
  );
}

export function clearPath(elements: MapElement[], id: string): MapElement[] {
  return elements.map((element) => (element.id === id ? { ...element, path: [] } : element));
}

/** Replace a champion's path, e.g. with an arrow the coach dragged out from it. */
export function setPath(elements: MapElement[], id: string, path: MapPoint[]): MapElement[] {
  return elements.map((element) =>
    element.id === id && element.kind === "champion" ? { ...element, path: path.slice(0, MAX_WAYPOINTS) } : element,
  );
}

function nextId(elements: MapElement[], prefix: string, limit: number): string | null {
  for (let n = 1; n <= limit * 3; n += 1) {
    const id = `${prefix}${n}`;
    if (!elements.some((element) => element.id === id)) return id;
  }
  return null;
}

export function addFight(elements: MapElement[], point: MapPoint): MapElement[] {
  if (elements.filter((element) => element.kind === "fight").length >= MAX_FIGHTS) return elements;
  const id = nextId(elements, "fight-", MAX_FIGHTS);
  if (!id) return elements;
  return [...elements, { id, kind: "fight", team: null, role: null, label: "", position: point, path: [] }];
}

/** Add a freehand drawing; `points` must already be simplified (see simplifyStroke). */
export function addDrawing(elements: MapElement[], team: TeamId | null, points: MapPoint[]): MapElement[] {
  if (points.length < 2) return elements;
  if (elements.filter((element) => element.kind === "drawing").length >= MAX_DRAWINGS) return elements;
  const id = nextId(elements, "draw-", MAX_DRAWINGS);
  if (!id) return elements;
  const [first, ...rest] = points;
  return [...elements, { id, kind: "drawing", team, role: null, label: null, position: first, path: rest }];
}

/**
 * Turn a raw pointer stroke into at most `maxPoints` points: drop points closer than
 * `minStep` map units, then keep evenly spaced ones. The last point is always kept so
 * an arrow ends where the coach let go.
 */
export function simplifyStroke(points: MapPoint[], maxPoints = MAX_WAYPOINTS + 1, minStep = 1.2): MapPoint[] {
  const spaced: MapPoint[] = [];
  for (const point of points) {
    const last = spaced[spaced.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= minStep) spaced.push(point);
  }
  const end = points[points.length - 1];
  const tail = spaced[spaced.length - 1];
  if (end && tail && (end.x !== tail.x || end.y !== tail.y)) spaced.push(end);
  if (spaced.length <= maxPoints) return spaced.map(clampPoint);
  const step = (spaced.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, index) => clampPoint(spaced[Math.round(index * step)]));
}

export function addNotePin(elements: MapElement[], point: MapPoint, text = "Note"): { elements: MapElement[]; id: string | null } {
  if (elements.filter((element) => element.kind === "note").length >= MAX_NOTE_PINS) return { elements, id: null };
  const id = nextId(elements, "note-", MAX_NOTE_PINS);
  if (!id) return { elements, id: null };
  return { elements: [...elements, { id, kind: "note", team: null, role: null, label: text, position: point, path: [] }], id };
}

export function setLabel(elements: MapElement[], id: string, label: string): MapElement[] {
  return elements.map((element) => (element.id === id ? { ...element, label } : element));
}

/** Show a champion's art on a champion icon; null goes back to the role label. */
export function setChampion(elements: MapElement[], id: string, champion: string | null): MapElement[] {
  return elements.map((element) => {
    if (element.id !== id || element.kind !== "champion") return element;
    const next = { ...element };
    if (champion) next.champion = champion;
    else delete next.champion;
    return next;
  });
}

export function removeElement(elements: MapElement[], id: string): MapElement[] {
  return elements.filter((element) => element.id !== id);
}

export function elementLabel(element: MapElement): string {
  if (element.kind === "ward") return "W";
  if (element.kind === "fight") return "⚔";
  if (element.kind === "drawing") return "✎";
  if (element.kind === "note") return "✉";
  return ROLE_SHORT[element.role ?? "mid"];
}

export function sameElements(a: MapElement[], b: MapElement[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isDirty(
  scenario: MapScenario,
  elements: MapElement[],
  name: string,
  gameType: GameType,
  steps: ScenarioStep[] = [],
): boolean {
  return (
    scenario.saved_at === null ||
    scenario.name !== name ||
    scenario.game_type !== gameType ||
    !sameElements(scenario.elements, elements) ||
    JSON.stringify(scenario.steps ?? []) !== JSON.stringify(steps)
  );
}

// --- timeline -------------------------------------------------------------------

/** 375 → "6:15". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "6:15", "6" or "6.5" (minutes) → seconds; null when it isn't a time. */
export function parseClock(text: string): number | null {
  const value = text.trim();
  const clock = value.match(/^(\d{1,2}):([0-5]\d)$/);
  const seconds = clock ? Number(clock[1]) * 60 + Number(clock[2]) : /^\d{1,2}(\.\d+)?$/.test(value) ? Math.round(Number(value) * 60) : null;
  return seconds !== null && seconds <= MAX_STEP_SECONDS ? seconds : null;
}

export function sortSteps(steps: ScenarioStep[]): ScenarioStep[] {
  return [...steps].sort((a, b) => a.time - b.time);
}

export function newStepId(steps: ScenarioStep[]): string {
  for (let n = 1; ; n += 1) {
    const id = `step-${n}`;
    if (!steps.some((step) => step.id === id)) return id;
  }
}

export type ObjectiveTimer = { name: string; spawn: number };

/**
 * First spawn times shown next to the timeline. Baron at 20:00 matches the 2026 season
 * (Atakhan was removed); the rest are editable defaults because Riot moves them between patches.
 */
export const DEFAULT_OBJECTIVE_TIMERS: ObjectiveTimer[] = [
  { name: "Dragon", spawn: 5 * 60 },
  { name: "Voidgrubs", spawn: 8 * 60 },
  { name: "Rift Herald", spawn: 15 * 60 },
  { name: "Baron", spawn: 20 * 60 },
];

export function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  // The API client throws "API <status>: <body>"; surface FastAPI's detail when present.
  const match = error.message.match(/^API (\d+): ([\s\S]*)$/);
  if (!match) return error.message;
  try {
    const body = JSON.parse(match[2]) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((item) => (typeof item === "object" && item && "msg" in item ? String(item.msg) : String(item)))
        .join("; ");
    }
  } catch {
    // Not JSON; fall through.
  }
  return `${fallback} (HTTP ${match[1]})`;
}
