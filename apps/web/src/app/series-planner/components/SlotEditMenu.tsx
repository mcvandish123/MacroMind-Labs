"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type MenuPosition = { left: number; top: number };

export default function SlotEditMenu({
  anchor,
  championName,
  canReplace,
  onClose,
  onReplace,
  onRemove,
}: {
  anchor: HTMLElement;
  championName: string;
  canReplace: boolean;
  onClose: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const [position, setPosition] = useState<MenuPosition>({ left: 12, top: 12 });

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const updatePosition = () => {
      const rect = anchor.getBoundingClientRect();
      const width = menuRef.current?.offsetWidth ?? 200;
      const height = menuRef.current?.offsetHeight ?? 96;
      const margin = 8;
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      const top = Math.max(margin, Math.min(rect.bottom + 8, window.innerHeight - height - margin));
      setPosition({ left, top });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !menuRef.current?.contains(target) &&
        !anchor.contains(target)
      ) {
        closeRef.current();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRef.current();
        anchor.focus();
      }
    };

    updatePosition();
    menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anchor]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      aria-label={`${championName} slot options`}
      className="fixed z-[80] min-w-48 rounded-md border border-[#C8AA6E] bg-[#091428] p-1.5 text-[#F0E6D2] shadow-[0_16px_50px_rgba(0,0,0,0.65)]"
      ref={menuRef}
      role="menu"
      style={{ left: position.left, top: position.top }}
    >
      <button
        className="block w-full rounded px-3 py-2 text-left text-xs font-semibold transition hover:bg-[#785A28]/35 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
        disabled={!canReplace}
        onClick={onReplace}
        role="menuitem"
        type="button"
      >
        Replace Champion
      </button>
      <button
        className="block w-full rounded px-3 py-2 text-left text-xs font-semibold text-rose-200 transition hover:bg-rose-950/50 focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
        onClick={onRemove}
        role="menuitem"
        type="button"
      >
        Remove Champion
      </button>
    </div>,
    document.body,
  );
}