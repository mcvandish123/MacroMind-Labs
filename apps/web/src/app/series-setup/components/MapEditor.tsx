"use client";

import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import type { MapElement, MapLayout, MapPoint, RunEvent, RunFrame, SeriesSetup } from "@/services/api";

import {
  addWaypoint,
  clampPoint,
  elementLabel,
  type EditorTool,
  moveElement,
  placeChampion,
  placeWard,
  TEAM_COLORS,
  teamName,
} from "../setup-state";
import { MAP_IMAGE, MAP_SCALE, PLAYABLE_OUTLINE, projectedCircle, toImage, toMap } from "../map-projection";

type MapEditorProps = {
  series: SeriesSetup;
  layout: MapLayout | null;
  elements: MapElement[];
  editable: boolean;
  tool: EditorTool;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (elements: MapElement[]) => void;
  /** While a run is playing back, icons are drawn at this frame's positions. */
  frame: RunFrame | null;
  events: RunEvent[];
};

const FALLBACK_OBJECTIVES: MapLayout["objectives"] = [
  { name: "baron", position: { x: 32, y: 30 }, points: 3 },
  { name: "dragon", position: { x: 68, y: 70 }, points: 2 },
];

function pathPoints(element: MapElement): string {
  return [element.position, ...element.path]
    .map((point) => {
      const p = toImage(point);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
}

/** SVG transform that puts a shape drawn in map units at a map point on the picture. */
function placeAt(point: MapPoint): string {
  const p = toImage(point);
  return `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${MAP_SCALE})`;
}

export default function MapEditor({
  series,
  layout,
  elements,
  editable,
  tool,
  selectedId,
  onSelect,
  onChange,
  frame,
  events,
}: MapEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const objectives = layout?.objectives ?? FALLBACK_OBJECTIVES;
  const wardRadius = layout?.ward_radius ?? 15;
  const playing = frame !== null;
  const framePositions = new Map(frame?.positions.map((p) => [p.element_id, p]) ?? []);

  function toMapPoint(event: ReactPointerEvent): MapPoint | null {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    return clampPoint(
      toMap({
        x: ((event.clientX - rect.left) / rect.width) * MAP_IMAGE.width,
        y: ((event.clientY - rect.top) / rect.height) * MAP_IMAGE.height,
      }),
    );
  }

  function handleBackgroundPointerDown(event: ReactPointerEvent<SVGPolygonElement>) {
    if (!editable || playing) return;
    const point = toMapPoint(event);
    if (!point) return;
    if (tool.kind === "place-champion") {
      onChange(placeChampion(elements, tool.team, tool.role, point));
      onSelect(`${tool.team === "team_a" ? "a" : "b"}-${tool.role}`);
    } else if (tool.kind === "place-ward") {
      onChange(placeWard(elements, tool.team, point));
    } else if (tool.kind === "path" && selectedId) {
      onChange(addWaypoint(elements, selectedId, point));
    } else {
      onSelect(null);
    }
  }

  function handleElementPointerDown(event: ReactPointerEvent<SVGGElement>, element: MapElement) {
    if (!editable || playing) return;
    event.stopPropagation();
    if (tool.kind === "path" && selectedId && selectedId !== element.id) {
      // In path mode, clicking another icon adds a waypoint at that spot.
      const point = toMapPoint(event);
      if (point) onChange(addWaypoint(elements, selectedId, point));
      return;
    }
    onSelect(element.id);
    if (tool.kind === "move") {
      svgRef.current?.setPointerCapture(event.pointerId);
      setDraggingId(element.id);
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draggingId) return;
    const point = toMapPoint(event);
    if (point) onChange(moveElement(elements, draggingId, point));
  }

  function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draggingId) return;
    if (svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    setDraggingId(null);
  }

  const cursor = !editable || playing ? "default" : tool.kind === "move" ? (draggingId ? "grabbing" : "default") : "crosshair";

  return (
    <svg
      aria-label={`Map plan for ${series.blue_team} versus ${series.red_team}`}
      className="block aspect-square w-full touch-none select-none rounded-md bg-[#0a1424]"
      onPointerCancel={endDrag}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      ref={svgRef}
      role="img"
      style={{ cursor }}
      viewBox={`0 0 ${MAP_IMAGE.width} ${MAP_IMAGE.height}`}
    >
      {/* Terrain: clicks off the playable area only clear the selection. */}
      <image
        height={MAP_IMAGE.height}
        href={MAP_IMAGE.src}
        onPointerDown={() => editable && !playing && onSelect(null)}
        preserveAspectRatio="xMidYMid slice"
        width={MAP_IMAGE.width}
      />
      <polygon fill="transparent" onPointerDown={handleBackgroundPointerDown} points={PLAYABLE_OUTLINE} />

      <g fontWeight="700" pointerEvents="none" style={{ paintOrder: "stroke" }}>
        {/* Team labels beside each base */}
        <text fill="#bfdbfe" fontSize="26" stroke="#020617" strokeWidth="6" {...toImage({ x: 3, y: 71 })}>
          {teamName(series, "team_a")}
        </text>
        <text fill="#fecaca" fontSize="26" stroke="#020617" strokeWidth="6" textAnchor="end" {...toImage({ x: 97, y: 31 })}>
          {teamName(series, "team_b")}
        </text>

        {/* Objectives: a light ring over the pit in the art */}
        {objectives.map((objective) => {
          const p = toImage(objective.position);
          return (
            <g key={objective.name}>
              <polygon fill="#fbbf24" fillOpacity="0.08" points={projectedCircle(objective.position, 4)} stroke="#fbbf24" strokeOpacity="0.8" strokeWidth="2.5" />
              <text fill="#fde68a" fontSize="15" stroke="#020617" strokeWidth="4" textAnchor="middle" x={p.x} y={p.y - 4.5 * MAP_SCALE}>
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
              fill={TEAM_COLORS[element.team].fill}
              fillOpacity="0.14"
              key={`${element.id}-vision`}
              points={projectedCircle(element.position, wardRadius)}
              stroke={TEAM_COLORS[element.team].stroke}
              strokeDasharray="7 7"
              strokeOpacity="0.6"
              strokeWidth="2"
            />
          ))}
      </g>

      {/* Planned paths */}
      {!playing ? (
        <g pointerEvents="none">
          {elements
            .filter((element) => element.kind === "champion" && element.path.length > 0)
            .map((element) => (
              <g key={`${element.id}-path`} opacity={selectedId && selectedId !== element.id ? 0.45 : 0.95}>
                <polyline
                  fill="none"
                  points={pathPoints(element)}
                  stroke={TEAM_COLORS[element.team].stroke}
                  strokeDasharray="9 6"
                  strokeLinejoin="round"
                  strokeWidth="3.5"
                />
                {element.path.map((point, index) => (
                  <circle fill={TEAM_COLORS[element.team].stroke} key={index} r="0.7" transform={placeAt(point)} />
                ))}
              </g>
            ))}
        </g>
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

      {/* Icons */}
      {elements.map((element) => {
        const live = framePositions.get(element.id);
        const x = live?.x ?? element.position.x;
        const y = live?.y ?? element.position.y;
        const alive = live?.alive ?? true;
        const colors = TEAM_COLORS[element.team];
        const selected = element.id === selectedId;
        return (
          <g
            key={element.id}
            onPointerDown={(event) => handleElementPointerDown(event, element)}
            opacity={alive ? 1 : 0.3}
            style={{ cursor: editable && !playing ? (tool.kind === "move" ? "grab" : "pointer") : "default" }}
            transform={placeAt({ x, y })}
          >
            {element.kind === "ward" ? (
              <path d="M0 -2 L1.7 0 L0 2 L-1.7 0 Z" fill={colors.fill} stroke={selected ? "#fde68a" : colors.stroke} strokeWidth={selected ? 0.6 : 0.3} />
            ) : (
              <>
                <circle fill={colors.fill} r="3" stroke={selected ? "#fde68a" : colors.stroke} strokeWidth={selected ? 0.8 : 0.35} />
                <text fill="#fff" fontSize="1.8" fontWeight="700" pointerEvents="none" textAnchor="middle" y="0.65">
                  {elementLabel(element)}
                </text>
                {!alive ? <path d="M-2 -2 L2 2 M2 -2 L-2 2" stroke="#f8fafc" strokeWidth="0.5" /> : null}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
