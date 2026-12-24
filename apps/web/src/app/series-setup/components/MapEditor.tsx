"use client";

import { useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

import type { MapElement, MapLayout, MapPoint, RunEvent, RunFrame, SeriesSetup, TeamId } from "@/services/api";
import { getChampionArt } from "@/features/champion-assets/champion-assets";

import {
  addDrawing,
  addFight,
  addNotePin,
  addWaypoint,
  clampPoint,
  colorsFor,
  elementLabel,
  type EditorTool,
  moveElement,
  NEUTRAL_COLOR,
  placeChampion,
  placeWard,
  setPath,
  simplifyStroke,
  TEAM_COLORS,
  teamName,
} from "../setup-state";
import { MAP_IMAGE, MAP_SCALE, PLAYABLE_OUTLINE, projectedCircle, toImage, toMap } from "../map-projection";

/** Zoom level and the map point at the centre of the view. */
export type MapView = { zoom: number; center: MapPoint };

export const DEFAULT_VIEW: MapView = { zoom: 1, center: { x: 50, y: 50 } };
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

type MapEditorProps = {
  series: SeriesSetup;
  layout: MapLayout | null;
  elements: MapElement[];
  editable: boolean;
  tool: EditorTool;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (elements: MapElement[]) => void;
  view: MapView;
  onViewChange: (view: MapView) => void;
  /** While a run is playing back, icons are drawn at this frame's positions. */
  frame: RunFrame | null;
  events: RunEvent[];
  svgRef: RefObject<SVGSVGElement | null>;
  /** Read-only labels drawn over the map, e.g. the opponent's lane tendencies. */
  overlay?: MapOverlayLabel[] | null;
  /** Accessible name; defaults to the series match-up. */
  label?: string;
};

/** A read-only box on the map (opponent overlay). */
export type MapOverlayLabel = { id: string; team: TeamId; position: MapPoint; title: string; lines: string[] };

const FALLBACK_OBJECTIVES: MapLayout["objectives"] = [
  { name: "baron", position: { x: 32, y: 30 }, points: 3 },
  { name: "dragon", position: { x: 68, y: 70 }, points: 2 },
];

const MARKER_COLORS: Record<TeamId | "neutral", string> = {
  team_a: TEAM_COLORS.team_a.stroke,
  team_b: TEAM_COLORS.team_b.stroke,
  neutral: NEUTRAL_COLOR.stroke,
};

function markerId(team: TeamId | null) {
  return `arrow-${team ?? "neutral"}`;
}

function linePoints(points: MapPoint[]): string {
  return points
    .map((point) => {
      const p = toImage(point);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
}

/** SVG transform that puts a shape drawn in map units at a map point. */
function placeAt(point: MapPoint): string {
  const p = toImage(point);
  return `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${MAP_SCALE})`;
}

/** Keeps the view inside the map at the given zoom. */
export function clampView(view: MapView): MapView {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom));
  const half = 50 / zoom;
  const clampAxis = (value: number) => Math.min(100 - half, Math.max(half, value));
  return { zoom, center: { x: clampAxis(view.center.x), y: clampAxis(view.center.y) } };
}

type Gesture =
  | { kind: "drag"; id: string }
  | { kind: "pan"; from: MapPoint; startCenter: MapPoint }
  | { kind: "arrow"; id: string; points: MapPoint[] }
  | { kind: "draw"; points: MapPoint[] };

export default function MapEditor({
  series,
  layout,
  elements,
  editable,
  tool,
  selectedId,
  onSelect,
  onChange,
  view,
  onViewChange,
  frame,
  events,
  svgRef,
  overlay = null,
  label,
}: MapEditorProps) {
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const objectives = layout?.objectives ?? FALLBACK_OBJECTIVES;
  const wardRadius = layout?.ward_radius ?? 15;
  const playing = frame !== null;
  const interactive = editable && !playing;
  const framePositions = new Map(frame?.positions.map((p) => [p.element_id, p]) ?? []);

  const { zoom, center } = clampView(view);
  const viewWidth = MAP_IMAGE.width / zoom;
  const viewHeight = MAP_IMAGE.height / zoom;
  const viewBox = `${toImage(center).x - viewWidth / 2} ${toImage(center).y - viewHeight / 2} ${viewWidth} ${viewHeight}`;

  /** Pointer position as a map point (0–100), accounting for zoom and pan. */
  function toMapPoint(event: ReactPointerEvent, clamp = true): MapPoint | null {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const mapPoint = toMap({ x: point.x, y: point.y });
    return clamp ? clampPoint(mapPoint) : mapPoint;
  }

  function capture(event: ReactPointerEvent) {
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone (e.g. released mid-press); the gesture still ends on pointerup.
    }
  }

  function handleBackgroundPointerDown(event: ReactPointerEvent) {
    if (tool.kind === "pan") {
      const from = toMapPoint(event, false);
      if (from) {
        capture(event);
        setGesture({ kind: "pan", from, startCenter: center });
      }
      return;
    }
    if (!interactive) return;
    const point = toMapPoint(event);
    if (!point) return;
    switch (tool.kind) {
      case "place-champion":
        onChange(placeChampion(elements, tool.team, tool.role, point));
        onSelect(`${tool.team === "team_a" ? "a" : "b"}-${tool.role}`);
        break;
      case "place-ward":
        onChange(placeWard(elements, tool.team, point));
        break;
      case "fight":
        onChange(addFight(elements, point));
        break;
      case "note": {
        const added = addNotePin(elements, point);
        if (added.id) {
          onChange(added.elements);
          onSelect(added.id);
        }
        break;
      }
      case "draw":
        capture(event);
        setGesture({ kind: "draw", points: [point] });
        break;
      case "path":
        if (selectedId) onChange(addWaypoint(elements, selectedId, point));
        break;
      default:
        onSelect(null);
    }
  }

  function handleElementPointerDown(event: ReactPointerEvent<SVGGElement>, element: MapElement) {
    event.stopPropagation();
    if (tool.kind === "pan") {
      handleBackgroundPointerDown(event);
      return;
    }
    if (!interactive) return;
    const point = toMapPoint(event);
    if (tool.kind === "draw") {
      if (point) {
        capture(event);
        setGesture({ kind: "draw", points: [point] });
      }
      return;
    }
    if (tool.kind === "path") {
      if (element.kind === "champion") {
        // Drag out from a champion to draw the arrow it will follow.
        onSelect(element.id);
        capture(event);
        setGesture({ kind: "arrow", id: element.id, points: [element.position] });
      } else if (selectedId && point) {
        onChange(addWaypoint(elements, selectedId, point));
      }
      return;
    }
    onSelect(element.id);
    if (tool.kind === "move" && element.kind !== "drawing") {
      capture(event);
      setGesture({ kind: "drag", id: element.id });
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!gesture) return;
    if (gesture.kind === "pan") {
      const now = toMapPoint(event, false);
      if (!now) return;
      // The view moves with the pointer, so the point under it stays put.
      const shifted = clampView({
        zoom,
        center: { x: center.x - (now.x - gesture.from.x), y: center.y - (now.y - gesture.from.y) },
      });
      onViewChange(shifted);
      return;
    }
    const point = toMapPoint(event);
    if (!point) return;
    if (gesture.kind === "drag") {
      onChange(moveElement(elements, gesture.id, point));
    } else {
      setGesture({ ...gesture, points: [...gesture.points, point] });
    }
  }

  function endGesture(event: ReactPointerEvent<SVGSVGElement>) {
    if (!gesture) return;
    if (svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    if (gesture.kind === "arrow") {
      const stroke = simplifyStroke(gesture.points);
      // A plain click on a champion keeps its path; a drag replaces it.
      if (stroke.length >= 2) onChange(setPath(elements, gesture.id, stroke.slice(1)));
    } else if (gesture.kind === "draw" && tool.kind === "draw") {
      const stroke = simplifyStroke(gesture.points);
      if (stroke.length >= 2) onChange(addDrawing(elements, tool.team, stroke));
    }
    setGesture(null);
  }

  const cursor =
    tool.kind === "pan"
      ? gesture?.kind === "pan"
        ? "grabbing"
        : "grab"
      : !interactive
        ? "default"
        : tool.kind === "move"
          ? gesture?.kind === "drag"
            ? "grabbing"
            : "default"
          : "crosshair";

  const strokePreview =
    gesture && (gesture.kind === "arrow" || gesture.kind === "draw") && gesture.points.length > 1 ? gesture : null;
  const previewTeam =
    strokePreview?.kind === "arrow"
      ? (elements.find((element) => element.id === strokePreview.id)?.team ?? null)
      : tool.kind === "draw"
        ? tool.team
        : null;

  return (
    <svg
      aria-label={label ?? `Map plan for ${series.blue_team} versus ${series.red_team}`}
      className="block aspect-square w-full touch-none select-none rounded-md bg-[#0a1424]"
      onPointerCancel={endGesture}
      onPointerMove={handlePointerMove}
      onPointerUp={endGesture}
      ref={svgRef}
      role="img"
      style={{ cursor }}
      viewBox={viewBox}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {(Object.keys(MARKER_COLORS) as (TeamId | "neutral")[]).map((key) => (
          <marker
            id={`arrow-${key}`}
            key={key}
            markerHeight="5"
            markerUnits="strokeWidth"
            markerWidth="5"
            orient="auto-start-reverse"
            refX="3"
            refY="2.5"
            viewBox="0 0 5 5"
          >
            <path d="M0 0 L5 2.5 L0 5 Z" fill={MARKER_COLORS[key]} />
          </marker>
        ))}
        <clipPath clipPathUnits="objectBoundingBox" id="champion-clip">
          <circle cx="0.5" cy="0.5" r="0.5" />
        </clipPath>
      </defs>

      {/* Terrain: clicks anywhere on the map go to the active tool. */}
      <image height={MAP_IMAGE.height} href={MAP_IMAGE.src} preserveAspectRatio="xMidYMid slice" width={MAP_IMAGE.width} />
      <polygon fill="transparent" onPointerDown={handleBackgroundPointerDown} points={PLAYABLE_OUTLINE} />

      <g fontWeight="700" pointerEvents="none" style={{ paintOrder: "stroke" }}>
        <text fill="#bfdbfe" fontSize="30" stroke="#020617" strokeWidth="7" {...toImage({ x: 3, y: 71 })}>
          {teamName(series, "team_a")}
        </text>
        <text fill="#fecaca" fontSize="30" stroke="#020617" strokeWidth="7" textAnchor="end" {...toImage({ x: 97, y: 31 })}>
          {teamName(series, "team_b")}
        </text>
        {objectives.map((objective) => {
          const p = toImage(objective.position);
          return (
            <g key={objective.name}>
              <polygon fill="#fbbf24" fillOpacity="0.08" points={projectedCircle(objective.position, 4)} stroke="#fbbf24" strokeOpacity="0.8" strokeWidth="3" />
              <text fill="#fde68a" fontSize="20" stroke="#020617" strokeWidth="5" textAnchor="middle" x={p.x} y={p.y - 4.8 * MAP_SCALE}>
                {objective.name === "baron" ? "BARON" : "DRAGON"}
              </text>
            </g>
          );
        })}
      </g>

      {/* Ward vision */}
      <g pointerEvents="none">
        {elements
          .filter((element) => element.kind === "ward")
          .map((element) => (
            <polygon
              fill={colorsFor(element.team).fill}
              fillOpacity="0.14"
              key={`${element.id}-vision`}
              points={projectedCircle(element.position, wardRadius)}
              stroke={colorsFor(element.team).stroke}
              strokeDasharray="10 10"
              strokeOpacity="0.6"
              strokeWidth="3"
            />
          ))}
      </g>

      {/* Coach drawings: selectable in Move mode so they can be removed. */}
      <g>
        {elements
          .filter((element) => element.kind === "drawing")
          .map((element) => (
            <g key={element.id} onPointerDown={(event) => handleElementPointerDown(event, element)}>
              {/* Wide invisible line makes thin strokes easy to click. */}
              <polyline fill="none" points={linePoints([element.position, ...element.path])} stroke="transparent" strokeWidth="24" />
              <polyline
                fill="none"
                markerEnd={`url(#${markerId(element.team)})`}
                opacity={selectedId && selectedId !== element.id ? 0.7 : 1}
                points={linePoints([element.position, ...element.path])}
                stroke={element.id === selectedId ? "#fef3c7" : colorsFor(element.team).stroke}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="6"
              />
            </g>
          ))}
      </g>

      {/* Planned champion paths */}
      {!playing ? (
        <g pointerEvents="none">
          {elements
            .filter((element) => element.kind === "champion" && element.path.length > 0)
            .map((element) => (
              <polyline
                fill="none"
                key={`${element.id}-path`}
                markerEnd={`url(#${markerId(element.team)})`}
                opacity={selectedId && selectedId !== element.id ? 0.5 : 0.95}
                points={linePoints([element.position, ...element.path])}
                stroke={colorsFor(element.team).stroke}
                strokeDasharray="14 9"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="5"
              />
            ))}
        </g>
      ) : null}

      {/* Stroke being drawn right now */}
      {strokePreview ? (
        <polyline
          fill="none"
          markerEnd={`url(#${markerId(previewTeam)})`}
          pointerEvents="none"
          points={linePoints(strokePreview.points)}
          stroke={colorsFor(previewTeam).stroke}
          strokeDasharray={strokePreview.kind === "arrow" ? "14 9" : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={strokePreview.kind === "arrow" ? 5 : 6}
        />
      ) : null}

      {/* Run events */}
      <g pointerEvents="none">
        {events.map((event, index) => (
          <g key={`${event.tick}-${index}`} transform={placeAt(event.position)}>
            <circle
              fill="none"
              r={event.type === "objective" ? 5 : 3.5}
              stroke={event.winner ? TEAM_COLORS[event.winner].stroke : "#e5e7eb"}
              strokeDasharray={event.type === "standoff" ? "0.8 0.8" : undefined}
              strokeWidth="0.5"
            />
            <text fill="#f8fafc" fontSize="2.2" textAnchor="middle" y={-4.2}>
              {event.type === "fight" ? "⚔" : event.type === "objective" ? "★" : "…"}
            </text>
          </g>
        ))}
      </g>

      {/* Icons: champions, wards and fight markers */}
      {elements
        .filter((element) => element.kind !== "drawing" && element.kind !== "note")
        .map((element) => {
          const live = framePositions.get(element.id);
          const x = live?.x ?? element.position.x;
          const y = live?.y ?? element.position.y;
          const alive = live?.alive ?? true;
          const colors = colorsFor(element.team);
          const selected = element.id === selectedId;
          return (
            <g
              key={element.id}
              onPointerDown={(event) => handleElementPointerDown(event, element)}
              opacity={alive ? 1 : 0.3}
              style={{ cursor: interactive && tool.kind !== "pan" ? (tool.kind === "move" ? "grab" : "pointer") : undefined }}
              transform={placeAt({ x, y })}
            >
              {element.kind === "ward" ? (
                <path d="M0 -2 L1.7 0 L0 2 L-1.7 0 Z" fill={colors.fill} stroke={selected ? "#fde68a" : colors.stroke} strokeWidth={selected ? 0.6 : 0.3} />
              ) : element.kind === "fight" ? (
                <>
                  <circle fill="#451a03" fillOpacity="0.85" r="2.8" stroke={selected ? "#fef3c7" : NEUTRAL_COLOR.stroke} strokeWidth={selected ? 0.6 : 0.35} />
                  <text fill="#fde68a" fontSize="2.6" pointerEvents="none" textAnchor="middle" y="0.9">
                    {elementLabel(element)}
                  </text>
                </>
              ) : (
                <ChampionIcon element={element} fill={colors.fill} ring={selected ? "#fde68a" : colors.stroke} selected={selected} alive={alive} />
              )}
            </g>
          );
        })}

      {/* Note pins: a flag with the note beside it. */}
      {!playing
        ? elements
            .filter((element) => element.kind === "note")
            .map((element) => {
              const selected = element.id === selectedId;
              const text = (element.label ?? "").trim();
              const shown = text.length > 34 ? `${text.slice(0, 33)}…` : text;
              return (
                <g
                  key={element.id}
                  onPointerDown={(event) => handleElementPointerDown(event, element)}
                  style={{ cursor: interactive && tool.kind !== "pan" ? (tool.kind === "move" ? "grab" : "pointer") : undefined }}
                  transform={placeAt(element.position)}
                >
                  <title>{text}</title>
                  <path d="M0 0 L0 -4.2" stroke="#fde68a" strokeWidth="0.35" />
                  <path d="M0 -4.2 L2.4 -3.5 L0 -2.8 Z" fill="#f59e0b" stroke={selected ? "#fff" : "#78350f"} strokeWidth="0.2" />
                  <circle fill="#f59e0b" r="0.6" />
                  <g transform="translate(2.9 -4.6)">
                    <rect
                      fill="#fef3c7"
                      fillOpacity="0.95"
                      height="2.3"
                      rx="0.4"
                      stroke={selected ? "#f59e0b" : "#78350f"}
                      strokeWidth={selected ? 0.3 : 0.12}
                      width={Math.max(4, shown.length * 0.82 + 1)}
                    />
                    <text fill="#1c1917" fontSize="1.45" x="0.5" y="1.65">
                      {shown}
                    </text>
                  </g>
                </g>
              );
            })
        : null}

      {/* Opponent overlay: read-only tendency boxes. */}
      {overlay?.length ? (
        <g pointerEvents="none">
          {overlay.map((box) => {
            const colors = colorsFor(box.team);
            const width = Math.max(box.title.length, ...box.lines.map((line) => line.length)) * 0.78 + 1.6;
            const height = 2.4 + box.lines.length * 1.9;
            // Keep the whole box on the map.
            const inside = (value: number, half: number) => Math.min(100 - half - 0.5, Math.max(half + 0.5, value));
            const at = { x: inside(box.position.x, width / 2), y: inside(box.position.y, height / 2) };
            return (
              <g key={box.id} transform={placeAt(at)}>
                <rect fill="#020617" fillOpacity="0.72" height={height} rx="0.6" stroke={colors.stroke} strokeWidth="0.2" width={width} x={-width / 2} y={-height / 2} />
                <text fill={colors.stroke} fontSize="1.5" fontWeight="700" textAnchor="middle" y={-height / 2 + 1.9}>
                  {box.title}
                </text>
                {box.lines.map((line, index) => (
                  <text fill="#e2e8f0" fontSize="1.3" key={index} textAnchor="middle" y={-height / 2 + 3.8 + index * 1.9}>
                    {line}
                  </text>
                ))}
              </g>
            );
          })}
        </g>
      ) : null}
    </svg>
  );
}

/** Champion icon: the champion's tile in a team ring when one is chosen, else the role. */
function ChampionIcon({
  element,
  fill,
  ring,
  selected,
  alive,
}: {
  element: MapElement;
  fill: string;
  ring: string;
  selected: boolean;
  alive: boolean;
}) {
  const art = element.champion ? getChampionArt(element.champion) : null;
  return (
    <>
      <circle fill={fill} r="3" />
      {art ? (
        <>
          <image clipPath="url(#champion-clip)" height="5.6" href={art.tile} preserveAspectRatio="xMidYMid slice" width="5.6" x="-2.8" y="-2.8">
            <title>{art.displayName}</title>
          </image>
          <circle fill="none" r="2.9" stroke={ring} strokeWidth={selected ? 0.8 : 0.45} />
          <rect fill={fill} height="1.5" rx="0.4" stroke={ring} strokeWidth="0.15" width="3.6" x="-1.8" y="2.2" />
          <text fill="#fff" fontSize="1.1" fontWeight="700" pointerEvents="none" textAnchor="middle" y="3.3">
            {elementLabel(element)}
          </text>
        </>
      ) : (
        <>
          <circle fill="none" r="3" stroke={ring} strokeWidth={selected ? 0.8 : 0.35} />
          <text fill="#fff" fontSize="1.8" fontWeight="700" pointerEvents="none" textAnchor="middle" y="0.65">
            {elementLabel(element)}
          </text>
        </>
      )}
      {!alive ? <path d="M-2 -2 L2 2 M2 -2 L-2 2" stroke="#f8fafc" strokeWidth="0.5" /> : null}
    </>
  );
}
