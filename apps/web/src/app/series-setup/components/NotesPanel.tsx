"use client";

import { useEffect, useRef, useState } from "react";

import PlannerDialog from "../../series-planner/components/PlannerDialog";
import { appendBlock, checklistProgress, diffLines, NOTES_MAX, PLAYER_TAGS, searchNotes } from "../notes-utils";
import { BUTTON_GOLD, FIELD, HEADING, INSET, LINK } from "../theme";

export type NotesStatus = "idle" | "saving" | "saved" | "error";

/** A saved version of any notes (scenario, series or game). */
export type NotesVersion = { id: number; notes: string; label?: string | null; saved_at: string };

/** The notes shown in the editor right now. */
export type NotesDoc = {
  value: string;
  dirty: boolean;
  status: NotesStatus;
  disabled: boolean;
  placeholder: string;
  /** Saved versions, newest first; null while not loaded. */
  history: NotesVersion[] | null;
  onChange: (value: string) => void;
  onSave: () => void;
  onLabelVersion: (versionId: number, label: string | null) => Promise<void>;
};

export type NotesTab = { key: string; label: string; dirty: boolean };

/** Notes the search box looks through, and how to open each one. */
export type NotesSource = { key: string; title: string; notes: string; onOpen: () => void };

/** Section headings a coach can drop into the notes to structure a game plan. */
const NOTE_TEMPLATES: { label: string; text: string }[] = [
  { label: "Win condition", text: "WIN CONDITION\n- " },
  { label: "Early game", text: "EARLY GAME (0–14 min)\n- Lane priority: \n- Jungle path: \n- First objective: " },
  { label: "Objectives", text: "OBJECTIVES\n- Dragon: \n- Herald / Grubs: \n- Baron: " },
  { label: "Vision", text: "VISION\n- Wards before objectives: \n- Areas to deny: " },
  { label: "Teamfights", text: "TEAMFIGHTS\n- Engage: \n- Focus target: \n- Avoid: " },
  { label: "If behind", text: "IF BEHIND\n- " },
];

/** What the Insert menu offers, in groups. `block` items go on their own lines; the rest go at the cursor. */
const INSERT_GROUPS: { title: string; items: { label: string; text: string; block?: boolean }[] }[] = [
  { title: "Sections", items: NOTE_TEMPLATES.map((template) => ({ ...template, block: true })) },
  {
    title: "Checklist",
    items: [
      { label: "Checklist section", text: "CHECKLIST\n- [ ] ", block: true },
      { label: "☐ Checklist item", text: "\n- [ ] " },
    ],
  },
  { title: "Player tags", items: PLAYER_TAGS.map((tag) => ({ label: tag, text: `${tag} ` })) },
];

function formatSavedAt(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}


export default function NotesPanel({
  tabs,
  activeTab,
  onTabChange,
  doc,
  sources,
}: {
  tabs: NotesTab[];
  activeTab: string;
  onTabChange: (key: string) => void;
  doc: NotesDoc;
  sources: NotesSource[];
}) {
  const [insertOpen, setInsertOpen] = useState(false);
  const insertRef = useRef<HTMLDivElement | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const historyButtonRef = useRef<HTMLButtonElement | null>(null);
  const [compareId, setCompareId] = useState<number | null>(null);
  const [naming, setNaming] = useState<{ id: number; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const progress = checklistProgress(doc.value);

  // Close the Insert menu on an outside click or Escape.
  useEffect(() => {
    if (!insertOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!insertRef.current?.contains(event.target as Node)) setInsertOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInsertOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [insertOpen]);
  const compareVersion = doc.history?.find((version) => version.id === compareId) ?? null;
  const results = query.trim()
    ? sources
        .map((source) => ({ source, hits: searchNotes(source.notes, query) }))
        .filter((result) => result.hits.length > 0)
    : [];

  /** Insert text at the cursor (or the end), keeping the cursor after it. */
  function insertAtCursor(text: string) {
    const area = textareaRef.current;
    if (!area) {
      doc.onChange(appendBlock(doc.value, text));
      return;
    }
    const start = area.selectionStart ?? doc.value.length;
    const end = area.selectionEnd ?? start;
    const next = (doc.value.slice(0, start) + text + doc.value.slice(end)).slice(0, NOTES_MAX);
    doc.onChange(next);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(start + text.length, start + text.length);
    });
  }

  async function saveName() {
    if (!naming) return;
    await doc.onLabelVersion(naming.id, naming.text.trim() || null);
    setNaming(null);
  }

  const activeLabel = tabs.find((tab) => tab.key === activeTab)?.label ?? "";

  return (
    <section className="flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 className={HEADING}>
          <label htmlFor="coach-notes">Coach notes</label>
        </h2>
        <span className={`text-[11px] ${doc.status === "error" ? "text-rose-300" : "text-[#A09B8C]"}`} role="status">
          {doc.status === "saving"
            ? "Saving…"
            : doc.status === "error"
              ? "Not saved"
              : doc.dirty
                ? "Unsaved changes"
                : doc.status === "saved"
                  ? "Saved"
                  : ""}
        </span>
      </div>

      {/* Search every note in the series */}
      <div className="relative mt-3">
        <label className="sr-only" htmlFor="notes-search">Search all notes</label>
        <input
          className={FIELD}
          id="notes-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search all notes in this series…"
          type="search"
          value={query}
        />
        {query.trim() ? (
          <div className={`${INSET} mt-1 max-h-56 overflow-y-auto p-2 text-[11px]`}>
            {results.length === 0 ? (
              <p className="text-[#A09B8C]">No notes match “{query.trim()}”.</p>
            ) : (
              <ul className="space-y-2">
                {results.map(({ source, hits }) => (
                  <li key={source.key}>
                    <button
                      className="w-full text-left"
                      onClick={() => {
                        source.onOpen();
                        setQuery("");
                      }}
                      type="button"
                    >
                      <span className="font-semibold text-[#C8AA6E] hover:underline">{source.title}</span>
                      {hits.map((hit) => (
                        <span className="mt-0.5 block truncate text-[#F0E6D2]/80" key={hit.lineNumber}>
                          <span className="mr-1 font-mono text-[#A09B8C]">L{hit.lineNumber}</span>
                          {hit.line}
                        </span>
                      ))}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* Which notes, and what to insert */}
      <div className="mt-3 flex items-end gap-2">
        <label className="min-w-0 flex-1 text-[11px] font-bold text-[#A09B8C]">
          <span className="mb-1 block">Notes for</span>
          <select className={FIELD} onChange={(event) => onTabChange(event.target.value)} value={activeTab}>
            {tabs.map((tab) => (
              <option key={tab.key} value={tab.key}>
                {tab.label}
                {tab.dirty ? " •" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="relative" ref={insertRef}>
          <button
            aria-expanded={insertOpen}
            aria-haspopup="menu"
            className="flex h-[38px] items-center gap-1.5 rounded-md border border-[#785A28] bg-[#010A13] px-3 text-xs font-semibold text-[#F0E6D2] transition hover:border-[#C8AA6E] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#C8AA6E]"
            disabled={doc.disabled}
            onClick={() => setInsertOpen((open) => !open)}
            type="button"
          >
            Insert
            <svg aria-hidden="true" className={`transition-transform ${insertOpen ? "rotate-180" : ""}`} fill="none" height="14" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="14">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {insertOpen ? (
            <div
              aria-label={`Insert into ${activeLabel} notes`}
              className="absolute right-0 z-20 mt-1 max-h-80 w-56 overflow-y-auto rounded-md border border-[#C8AA6E] bg-[#091428] py-1 shadow-[0_16px_40px_rgba(0,0,0,0.6)]"
              role="menu"
            >
              {INSERT_GROUPS.map((group) => (
                <div className="py-1" key={group.title} role="group" aria-label={group.title}>
                  <p className="px-3 pb-1 pt-1.5 font-display text-[10px] font-bold uppercase tracking-[1.6px] text-[#C8AA6E]">{group.title}</p>
                  {group.items.map((item) => (
                    <button
                      className="block w-full px-3 py-1.5 text-left text-xs text-[#F0E6D2] hover:bg-[#785A28]/40 focus-visible:bg-[#785A28]/40 focus-visible:outline-none"
                      key={item.label}
                      onClick={() => {
                        if (item.block) doc.onChange(appendBlock(doc.value, item.text));
                        else insertAtCursor(item.text);
                        setInsertOpen(false);
                      }}
                      role="menuitem"
                      type="button"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <textarea
        className="mt-2 min-h-64 flex-1 resize-none rounded-md border border-[#785A28] bg-[#F0E6D2] p-3 text-sm leading-6 text-[#1a1405] outline-none placeholder:text-[#5B5A56] focus:border-[#C8AA6E] focus:ring-2 focus:ring-[#C8AA6E]/40 disabled:opacity-60"
        disabled={doc.disabled}
        id="coach-notes"
        maxLength={NOTES_MAX}
        onChange={(event) => doc.onChange(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            doc.onSave();
          }
        }}
        placeholder={doc.placeholder}
        ref={textareaRef}
        value={doc.value}
      />

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] tabular-nums text-[#A09B8C]">
          {doc.value.length}/{NOTES_MAX}
          {progress.total ? <span className="ml-2 text-[#0AC8B9]">✓ {progress.done}/{progress.total} done</span> : null}
        </span>
        <div className="flex items-center gap-3">
          <button
            aria-haspopup="dialog"
            className={`text-[11px] ${LINK}`}
            disabled={doc.disabled}
            onClick={() => setShowHistory(true)}
            ref={historyButtonRef}
            type="button"
          >
            History{doc.history ? ` (${doc.history.length})` : ""}
          </button>
          <button
            className={`${BUTTON_GOLD} !px-3 !py-1.5 text-[11px]`}
            disabled={doc.disabled || !doc.dirty || doc.status === "saving"}
            onClick={doc.onSave}
            title="Save notes (Ctrl/⌘ + S)"
            type="button"
          >
            {doc.status === "saving" ? "Saving…" : "Save notes"}
          </button>
        </div>
      </div>

      <PlannerDialog
        className="max-w-3xl"
        onClose={() => {
          setShowHistory(false);
          setNaming(null);
        }}
        open={showHistory && !doc.disabled}
        returnFocusRef={historyButtonRef}
        title={`Notes history · ${activeLabel}`}
        titleId="notes-history-title"
      >
        <div className="px-5 pb-6 sm:px-8">
          <p className="mb-3 text-xs text-[#A09B8C]">Each save adds a version. Restoring puts that version in the editor; save to keep it.</p>
          {doc.history === null ? (
            <p className="px-1 py-2 text-[11px] text-[#A09B8C]">Loading…</p>
          ) : doc.history.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-[#A09B8C]">No saved versions yet. Each save adds one here.</p>
          ) : (
            <ol className="max-h-[calc(100dvh-14rem)] space-y-2 overflow-y-auto pr-1">
              {doc.history.map((version, index) => {
                const current = version.notes === doc.value;
                return (
                  <li className={`${INSET} p-3`} key={version.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[#A09B8C]">
                        {version.label ? <span className="mr-1 font-semibold text-[#F0E6D2]">{version.label} ·</span> : null}
                        {formatSavedAt(version.saved_at)}
                        {index === 0 ? <span className="ml-1 text-[#0AC8B9]">· latest</span> : null}
                      </span>
                      <span className="flex gap-3 text-xs font-semibold">
                        <button className="text-[#F0E6D2]/80 hover:underline" onClick={() => setNaming({ id: version.id, text: version.label ?? "" })} type="button">
                          {version.label ? "Rename" : "Name"}
                        </button>
                        <button
                          className="text-[#0AC8B9] hover:underline disabled:opacity-40"
                          disabled={current}
                          onClick={() => setCompareId(compareId === version.id ? null : version.id)}
                          type="button"
                        >
                          {compareId === version.id ? "Hide changes" : "Changes"}
                        </button>
                        <button className="text-[#C8AA6E] hover:underline disabled:opacity-40" disabled={current} onClick={() => {
                            doc.onChange(version.notes);
                            setShowHistory(false);
                          }} type="button">
                          {current ? "Current" : "Restore"}
                        </button>
                      </span>
                    </div>
                    {naming?.id === version.id ? (
                      <form
                        className="mt-1 flex gap-1"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveName();
                        }}
                      >
                        <input
                          aria-label="Version name"
                          autoFocus
                          className="min-w-0 flex-1 rounded border border-[#785A28] bg-[#010A13] px-2 py-1 text-xs text-[#F0E6D2] outline-none focus:border-[#C8AA6E]"
                          maxLength={60}
                          onChange={(event) => setNaming({ id: version.id, text: event.target.value })}
                          placeholder="e.g. Before scrim"
                          value={naming.text}
                        />
                        <button className="rounded bg-[#785A28]/50 px-2 text-[10px] text-[#F0E6D2]" type="submit">
                          Save
                        </button>
                        <button className="px-1 text-[10px] text-[#A09B8C]" onClick={() => setNaming(null)} type="button">
                          Cancel
                        </button>
                      </form>
                    ) : null}
                    {compareVersion?.id === version.id ? (
                      <div className="mt-2 max-h-80 overflow-y-auto rounded-sm border border-[#785A28]/50 bg-black/30 p-2 font-mono text-[11px] leading-5">
                        <p className="mb-1 font-sans text-[#A09B8C]">From this version to what is in the editor now:</p>
                        {diffLines(version.notes, doc.value).map((line, lineIndex) => (
                          <p
                            className={`whitespace-pre-wrap ${
                              line.kind === "added" ? "bg-teal-900/40 text-[#0AC8B9]" : line.kind === "removed" ? "bg-rose-900/40 text-rose-200 line-through" : "text-[#A09B8C]"
                            }`}
                            key={lineIndex}
                          >
                            {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
                            {line.text || " "}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 line-clamp-4 whitespace-pre-line text-xs leading-5 text-[#F0E6D2]/80">
                        {version.notes || <em className="text-[#A09B8C]">Empty</em>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </PlannerDialog>
    </section>
  );
}
