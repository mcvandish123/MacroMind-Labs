"use client";

import type { ReactNode } from "react";

import type { MapElement, MapRole, SeriesSetup, TeamId } from "@/services/api";

import {
  type EditorTool,
  findChampion,
  MAP_ROLES,
  MAX_DRAWINGS,
  MAX_FIGHTS,
  MAX_NOTE_PINS,
  MAX_WARDS_PER_TEAM,
  ROLE_SHORT,
  TEAM_COLORS,
  teamName,
} from "../setup-state";

const ICONS: Record<string, ReactNode> = {
  pan: <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-6.5v-1a1.5 1.5 0 0 1 3 0V12m0-6a1.5 1.5 0 0 1 3 0V13m0-4.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.6 15a1.6 1.6 0 0 1 2.6-1.9L8 14" />,
  move: <path d="M12 3v18M3 12h18M12 3l-3 3m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3" />,
  zoomOut: <path d="M5 12h14" />,
  zoomIn: <path d="M12 5v14M5 12h14" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9l-5-5m11 5 5-5M9 15l-5 5m11-5 5 5" />,
  champion: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" />,
  path: <path d="M4 18c4 0 4-8 8-8s4-4 8-4m0 0-3-2m3 2-2 3" />,
  draw: <path d="M4 20l1-4L16 5l3 3L8 19l-4 1Zm10-13 3 3" />,
  fight: <path d="M4 4l10 10m-2 2 2 2 2-2-2-2M20 4 10 14m2 2-2 2-2-2 2-2M4 4h3v3M20 4h-3v3" />,
  ward: <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  note: <path d="M6 21V4m0 0h11l-2.5 4L17 12H6" />,
  overlay: <path d="M12 3 3 8l9 5 9-5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  plan: <path d="M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6m-6 4h6" />,
  undo: <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  redo: <path d="m15 14 5-5-5-5m5 5H9a5 5 0 0 0 0 10h3" />,
  replay: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  fullscreen: <path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5" />,
};

function ToolButton({
  icon,
  label,
  active = false,
  disabled = false,
  onClick,
}: {
  icon: keyof typeof ICONS;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={`flex h-9 w-8 items-center justify-center rounded-md transition focus-visible:outline-2 focus-visible:outline-[#C8AA6E] disabled:cursor-not-allowed disabled:opacity-35 ${
        active ? "border border-[#0AC8B9] bg-[#0AC8B9] text-[#04202a]" : "border border-[#785A28]/70 bg-[#091428] text-[#F0E6D2] hover:border-[#C8AA6E] hover:bg-[#785A28]/30"
      }`}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      <svg aria-hidden="true" fill="none" height="18" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" width="18">
        {ICONS[icon]}
      </svg>
    </button>
  );
}

const divider = <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-[#785A28]" />;

type MapToolbarProps = {
  series: SeriesSetup;
  elements: MapElement[];
  tool: EditorTool;
  onToolChange: (tool: EditorTool) => void;
  /** No scenario open, or a run is playing: only view tools work. */
  editingLocked: boolean;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canReplay: boolean;
  onReplay: () => void;
  onDownload: () => void;
  onFullscreen: () => void;
  onExportPlan: () => void;
  /** Opponent overlay: shown, and whether there is data for it. */
  overlayOn: boolean;
  onToggleOverlay: () => void;
  /** Team and role the champion and ward tools use. */
  activeTeam: TeamId;
  onActiveTeamChange: (team: TeamId) => void;
  activeRole: MapRole;
  onActiveRoleChange: (role: MapRole) => void;
};

export default function MapToolbar({
  series,
  elements,
  tool,
  onToolChange,
  editingLocked,
  zoom,
  onZoomIn,
  onZoomOut,
  onFit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canReplay,
  onReplay,
  onDownload,
  onFullscreen,
  onExportPlan,
  overlayOn,
  onToggleOverlay,
  activeTeam,
  onActiveTeamChange,
  activeRole,
  onActiveRoleChange,
}: MapToolbarProps) {
  const wardCount = elements.filter((element) => element.kind === "ward" && element.team === activeTeam).length;
  const fightCount = elements.filter((element) => element.kind === "fight").length;
  const drawingCount = elements.filter((element) => element.kind === "drawing").length;
  const pinCount = elements.filter((element) => element.kind === "note").length;
  const showTeamPicker = tool.kind === "place-champion" || tool.kind === "place-ward" || tool.kind === "draw";

  const hint =
    tool.kind === "pan"
      ? "Drag the map to look around. Zoom in first to pan."
      : tool.kind === "place-champion"
        ? `Click the map to place ${teamName(series, tool.team)} ${ROLE_SHORT[tool.role]}. Placing again moves it.`
        : tool.kind === "place-ward"
          ? `Click the map to place a ${teamName(series, tool.team)} ward (${wardCount}/${MAX_WARDS_PER_TEAM}).`
          : tool.kind === "path"
            ? "Drag from a champion to draw the arrow it will follow when you run the scenario."
            : tool.kind === "draw"
              ? `Draw freely on the map (${drawingCount}/${MAX_DRAWINGS}). Drawings are notes only and don't change runs.`
              : tool.kind === "fight"
                ? `Click where you expect a fight (${fightCount}/${MAX_FIGHTS}).`
                : tool.kind === "note"
                  ? `Click the map to pin a note there (${pinCount}/${MAX_NOTE_PINS}), then type it under the toolbar.`
                : "Drag icons to move them. Click an icon or drawing to select it.";

  return (
    <div className="mt-3 space-y-2">
      <div aria-label="Map tools" className="flex flex-wrap items-center gap-1 rounded-md border border-[#785A28] bg-[#010A13] p-2" role="toolbar">
        <ToolButton active={tool.kind === "pan"} icon="pan" label="Pan" onClick={() => onToolChange({ kind: "pan" })} />
        <ToolButton active={tool.kind === "move"} disabled={editingLocked} icon="move" label="Move and select" onClick={() => onToolChange({ kind: "move" })} />
        <ToolButton disabled={zoom <= 1} icon="zoomOut" label="Zoom out" onClick={onZoomOut} />
        <span className="w-10 text-center text-[11px] tabular-nums text-[#A09B8C]">{Math.round(zoom * 100)}%</span>
        <ToolButton disabled={zoom >= 3} icon="zoomIn" label="Zoom in" onClick={onZoomIn} />
        <ToolButton disabled={zoom === 1} icon="fit" label="Fit map" onClick={onFit} />
        {divider}
        <ToolButton
          active={tool.kind === "place-champion"}
          disabled={editingLocked}
          icon="champion"
          label="Place champion"
          onClick={() => onToolChange({ kind: "place-champion", team: activeTeam, role: activeRole })}
        />
        <ToolButton active={tool.kind === "path"} disabled={editingLocked} icon="path" label="Draw movement arrow" onClick={() => onToolChange({ kind: "path" })} />
        <ToolButton
          active={tool.kind === "draw"}
          disabled={editingLocked}
          icon="draw"
          label="Draw on map"
          onClick={() => onToolChange({ kind: "draw", team: activeTeam })}
        />
        <ToolButton active={tool.kind === "fight"} disabled={editingLocked} icon="fight" label="Mark a fight" onClick={() => onToolChange({ kind: "fight" })} />
        <ToolButton
          active={tool.kind === "place-ward"}
          disabled={editingLocked}
          icon="ward"
          label="Place ward"
          onClick={() => onToolChange({ kind: "place-ward", team: activeTeam })}
        />
        <ToolButton active={tool.kind === "note"} disabled={editingLocked} icon="note" label="Pin a note" onClick={() => onToolChange({ kind: "note" })} />
        <ToolButton active={overlayOn} icon="overlay" label="Opponent overlay" onClick={onToggleOverlay} />
        {divider}
        <ToolButton disabled={editingLocked || !canUndo} icon="undo" label="Undo" onClick={onUndo} />
        <ToolButton disabled={editingLocked || !canRedo} icon="redo" label="Redo" onClick={onRedo} />
        <ToolButton disabled={!canReplay} icon="replay" label="Replay last run" onClick={onReplay} />
        <ToolButton icon="download" label="Download map as PNG" onClick={onDownload} />
        <ToolButton icon="plan" label="Export game plan (PDF)" onClick={onExportPlan} />
        <ToolButton icon="fullscreen" label="Full screen" onClick={onFullscreen} />
      </div>

      {showTeamPicker && !editingLocked ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-[#A09B8C]">Team</span>
          {(["team_a", "team_b"] as TeamId[]).map((team) => (
            <button
              aria-pressed={activeTeam === team}
              className={`rounded-sm border px-3 py-1 font-semibold transition ${
                activeTeam === team ? "border-[#C8AA6E] bg-[#785A28]/40 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#F0E6D2]/85 hover:border-[#C8AA6E]"
              }`}
              key={team}
              onClick={() => {
                onActiveTeamChange(team);
                if (tool.kind === "place-champion") onToolChange({ ...tool, team });
                if (tool.kind === "place-ward") onToolChange({ kind: "place-ward", team });
                if (tool.kind === "draw") onToolChange({ kind: "draw", team });
              }}
              type="button"
            >
              <span className={TEAM_COLORS[team].text}>{teamName(series, team)}</span>
            </button>
          ))}
          {tool.kind === "draw" ? (
            <button
              aria-pressed={tool.team === null}
              className={`rounded-sm border px-3 py-1 font-semibold transition ${
                tool.team === null ? "border-[#C8AA6E] bg-[#785A28]/40 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#C8AA6E] hover:border-[#C8AA6E]"
              }`}
              onClick={() => onToolChange({ kind: "draw", team: null })}
              type="button"
            >
              Neutral
            </button>
          ) : null}
          {tool.kind === "place-champion" ? (
            <>
              <span className="ml-2 text-[#A09B8C]">Role</span>
              {MAP_ROLES.map((role) => {
                const placed = Boolean(findChampion(elements, tool.team, role));
                return (
                  <button
                    aria-label={`${placed ? "Move" : "Place"} ${teamName(series, tool.team)} ${role}`}
                    aria-pressed={tool.role === role}
                    className={`rounded border px-2 py-1 font-semibold transition ${
                      tool.role === role ? "border-[#0AC8B9] bg-[#0AC8B9]/15 text-[#F0E6D2]" : "border-[#785A28]/70 text-[#F0E6D2]/85 hover:border-[#C8AA6E]"
                    } ${placed && tool.role !== role ? "opacity-60" : ""}`}
                    key={role}
                    onClick={() => {
                      onActiveRoleChange(role);
                      onToolChange({ kind: "place-champion", team: tool.team, role });
                    }}
                    type="button"
                  >
                    {ROLE_SHORT[role]}
                    {placed ? " ✓" : ""}
                  </button>
                );
              })}
            </>
          ) : null}
        </div>
      ) : null}

      <p className="text-[11px] text-[#A09B8C]">{hint}</p>
    </div>
  );
}
