"use client";

import { LaneIcon } from "@/features/champion-assets/ChampionArt";

import { DRAFT_ROLES, type DraftRole } from "../planner-state";

type ChampionRoleFilterProps = {
  value: DraftRole | null;
  onChange: (role: DraftRole | null) => void;
  available: boolean;
};

export default function ChampionRoleFilter({ value, onChange, available }: ChampionRoleFilterProps) {
  return (
    <div className="mt-3">
      <div aria-label="Filter champions by lane" className="flex flex-wrap gap-2" role="group">
        <button
          aria-pressed={value === null}
          className={`rounded border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] ${
            value === null
              ? "border-[#C8AA6E] bg-[#785A28]/35 text-[#F0E6D2]"
              : "border-[#785A28] text-[#A09B8C] hover:bg-[#785A28]/20"
          }`}
          onClick={() => onChange(null)}
          type="button"
        >
          All
        </button>
        {DRAFT_ROLES.map((role) => {
          const selected = value === role;
          return (
            <button
              aria-label={`Filter by ${role}`}
              aria-pressed={selected}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E] disabled:cursor-not-allowed disabled:opacity-40 ${
                selected
                  ? "border-[#C8AA6E] bg-[#785A28]/35 text-[#F0E6D2]"
                  : "border-[#785A28] text-[#A09B8C] hover:bg-[#785A28]/20"
              }`}
              disabled={!available}
              key={role}
              onClick={() => onChange(selected ? null : role)}
              type="button"
            >
              <LaneIcon role={role} size={14} />
              {role}
            </button>
          );
        })}
      </div>
      {!available ? (
        <p className="mt-2 text-xs text-[#A09B8C]">Lane filters are unavailable until champion lane data is connected.</p>
      ) : null}
    </div>
  );
}