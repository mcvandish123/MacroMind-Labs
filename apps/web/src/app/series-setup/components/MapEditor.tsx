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
  return [element.position, ...element.path].map((p) => `${p.x},${p.y}`).join(" ");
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
    return clampPoint({
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    });
  }

  function handleBackgroundPointerDown(event: ReactPointerEvent<SVGRectElement>) {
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
      className="block aspect-square w-full touch-none select-none rounded-md"
      onPointerCancel={endDrag}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      ref={svgRef}
      role="img"
      style={{ cursor }}
      viewBox="0 0 100 100"
    >
      <defs>
        <pattern height="5" id="jungle-grid" patternUnits="userSpaceOnUse" width="5">
          <path d="M5 0H0V5" fill="none" stroke="#2c4a33" strokeWidth="0.15" />
        </pattern>
        <radialGradient cx="50%" cy="50%" id="map-glow" r="70%">
          <stop offset="0%" stopColor="#1d3526" />
          <stop offset="100%" stopColor="#0f1d15" />
        </radialGradient>
      </defs>

      {/* Terrain */}
      <rect fill="url(#map-glow)" height="100" onPointerDown={handleBackgroundPointerDown} width="100" />
      <rect fill="url(#jungle-grid)" height="100" pointerEvents="none" width="100" />

      <g pointerEvents="none">
        {/* River */}
        <path d="M2 2 L98 98" stroke="#1f3d5c" strokeLinecap="round" strokeOpacity="0.85" strokeWidth="7" />
        {/* Lanes */}
        <g fill="none" stroke="#5b5a45" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.85" strokeWidth="3.2">
          <polyline points="7,80 7,7 80,7" />
          <polyline points="20,93 93,93 93,20" />
          <path d="M16 84 L84 16" />
        </g>
        {/* Bases */}
        <path d="M0 100 L0 74 A26 26 0 0 1 26 100 Z" fill="#1e3a8a" fillOpacity="0.55" stroke="#60a5fa" strokeOpacity="0.5" strokeWidth="0.4" />
        <path d="M100 0 L100 26 A26 26 0 0 1 74 0 Z" fill="#7f1d1d" fillOpacity="0.55" stroke="#f87171" strokeOpacity="0.5" strokeWidth="0.4" />
        <text fill="#bfdbfe" fontSize="2.6" fontWeight="700" x="2" y="72">{teamName(series, "team_a")}</text>
        <text fill="#fecaca" fontSize="2.6" fontWeight="700" textAnchor="end" x="98" y="30.5">{teamName(series, "team_b")}</text>

        {/* Objectives */}
        {objectives.map((objective) => (
          <g key={objective.name}>
            <circle cx={objective.position.x} cy={objective.position.y} fill="#3b2f0b" fillOpacity="0.7" r="4" stroke="#fbbf24" strokeOpacity="0.7" strokeWidth="0.35" />
            <text fill="#fde68a" fontSize="2" textAnchor="middle" x={objective.position.x} y={objective.position.y + 0.7}>
              {objective.name === "baron" ? "BARON" : "DRAGON"}
            </text>
          </g>
        ))}
      </g>

      {/* Ward vision */}
      <g pointerEvents="none">
        {elements
          .filter((element) => element.kind === "ward")
          .map((element) => (
            <circle
              cx={element.position.x}
              cy={element.position.y}
              fill={TEAM_COLORS[element.team].fill}
              fillOpacity="0.08"
              key={`${element.id}-vision`}
              r={wardRadius}
              stroke={TEAM_COLORS[element.team].stroke}
              strokeDasharray="1 1"
              strokeOpacity="0.35"
              strokeWidth="0.25"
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
                  strokeDasharray="1.2 0.8"
                  strokeLinejoin="round"
                  strokeWidth="0.45"
                />
                {element.path.map((point, index) => (
                  <circle cx={point.x} cy={point.y} fill={TEAM_COLORS[element.team].stroke} key={index} r="0.7" />
                ))}
              </g>
            ))}
        </g>
      ) : null}

      {/* Run events */}
      <g pointerEvents="none">
        {events.map((event, index) => (
          <g key={`${event.tick}-${index}`}>
            <circle
              cx={event.position.x}
              cy={event.position.y}
              fill="none"
              r={event.type === "objective" ? 5 : 3.5}
              stroke={event.winner ? TEAM_COLORS[event.winner].stroke : "#e5e7eb"}
              strokeDasharray={event.type === "standoff" ? "0.8 0.8" : undefined}
              strokeWidth="0.5"
            />
            <text fill="#f8fafc" fontSize="2.2" textAnchor="middle" x={event.position.x} y={event.position.y - 4.2}>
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
            transform={`translate(${x} ${y})`}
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
