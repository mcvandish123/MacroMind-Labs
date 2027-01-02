"use client";

import { useEffect, useRef, useState, type FocusEvent } from "react";

export type PlannerFeedback = { kind: "success" | "error"; message: string };

export default function DraftFeedbackToast({
  feedback,
  onDismiss,
}: {
  feedback: PlannerFeedback | null;
  onDismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remainingTime = useRef(6000);
  const timerStartedAt = useRef<number | null>(null);
  const paused = hovered || focused;

  useEffect(() => {
    remainingTime.current = 6000;
  }, [feedback]);

  useEffect(() => {
    if (!feedback || feedback.kind === "error" || paused) return;

    timerStartedAt.current = Date.now();
    const timer = window.setTimeout(onDismiss, remainingTime.current);
    return () => {
      window.clearTimeout(timer);
      if (timerStartedAt.current !== null) {
        remainingTime.current = Math.max(0, remainingTime.current - (Date.now() - timerStartedAt.current));
        timerStartedAt.current = null;
      }
    };
  }, [feedback, onDismiss, paused]);

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
  }

  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-4 z-[60] mx-auto max-w-xl"
    >
      {feedback ? (
        <div
          className={`pointer-events-auto flex items-start gap-3 rounded border px-4 py-3 text-sm shadow-[0_8px_32px_rgba(200,170,110,0.22)] transition-[opacity,transform] duration-200 starting:-translate-y-2 starting:opacity-0 ${
            feedback.kind === "success"
              ? "border-teal-300/40 bg-teal-950/95 text-teal-100"
              : "border-rose-400/40 bg-rose-950/95 text-rose-100"
          }`}
          onBlurCapture={handleBlur}
          onFocusCapture={() => setFocused(true)}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          <p className="min-w-0 flex-1 leading-5">{feedback.message}</p>
          <button
            aria-label="Dismiss notification"
            className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded text-lg leading-none text-current/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8AA6E]"
            onClick={onDismiss}
            type="button"
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}