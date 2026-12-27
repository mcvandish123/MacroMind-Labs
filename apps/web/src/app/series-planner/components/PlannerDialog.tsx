"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

export default function PlannerDialog({
  title,
  titleId,
  open,
  onClose,
  children,
  returnFocusRef,
  className = "",
}: {
  title: string;
  titleId: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const trigger = returnFocusRef?.current;

    if (open && !dialog.open) {
      dialog.showModal();
      document.body.style.overflow = "hidden";
    } else if (!open && dialog.open) {
      dialog.close();
    }

    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      (trigger ?? previouslyFocused)?.focus();
    };
  }, [open, returnFocusRef]);

  return (
    <dialog
      aria-labelledby={titleId}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-md border border-[#C8AA6E] bg-[#091428] p-0 text-[#F0E6D2] shadow-[0_24px_80px_rgba(0,0,0,0.7)] transition-[opacity,transform] duration-200 starting:scale-95 starting:opacity-0 backdrop:bg-black/75 backdrop:backdrop-blur-[2px] ${className}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
      tabIndex={-1}
    >
      <header className="flex items-center justify-between gap-4 px-5 py-5 sm:px-8 sm:py-7">
        <h2 className="font-display text-lg font-bold uppercase tracking-[0.12em] text-[#C8AA6E] sm:text-xl" id={titleId}>
          {title}
        </h2>
        <button
          aria-label={`Close ${title}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#785A28] bg-[#010A13] text-xl leading-none text-[#F0E6D2] transition hover:border-[#C8AA6E] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}