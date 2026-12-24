import Image from "next/image";
import type { ReactNode } from "react";

import { getChampionArt } from "@/features/champion-assets/champion-assets";

export type PortraitFrame = "gold" | "teal" | "gray";

const FRAMES: Record<PortraitFrame, string> = {
  gold: "linear-gradient(122.74deg, #C8AA6E 0%, #785A28 55%, #C8AA6E 100%)",
  teal: "linear-gradient(122.74deg, #0AC8B9 0%, #0397AB 55%, #0AC8B9 100%)",
  gray: "linear-gradient(122.74deg, #F0E6D2 0%, #5B5A56 55%, #F0E6D2 100%)",
};

function initials(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?";
}

/**
 * Square champion art inside a gradient Figma frame. The champion name is rendered next to it by the
 * caller, so the image is decorative; missing art falls back to initials, and a null name to `placeholder`.
 */
export default function ChampionPortrait({
  name,
  size = 40,
  frame = "gold",
  placeholder,
}: {
  name: string | null;
  size?: number;
  frame?: PortraitFrame;
  placeholder?: ReactNode;
}) {
  const art = getChampionArt(name);
  return (
    <span
      className="relative inline-flex shrink-0 p-[2px]"
      style={{ width: size, height: size, backgroundImage: FRAMES[frame] }}
      title={name ?? undefined}
    >
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#091428]">
        {art ? (
          <Image alt="" className="object-cover" fill sizes={`${size}px`} src={art.square} />
        ) : name ? (
          <span aria-hidden="true" className="text-[10px] font-bold leading-none text-[#A09B8C]">
            {initials(name)}
          </span>
        ) : (
          placeholder
        )}
      </span>
    </span>
  );
}
