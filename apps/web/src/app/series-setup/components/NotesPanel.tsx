"use client";

import { useRef, useState } from "react";

import {
  appendBlock,
  checklistProgress,
  diffLines,
  lineHasTag,
  NOTES_MAX,
  parseLines,
  PLAYER_TAGS,
  type PlayerTag,
  searchNotes,
  splitTags,
  tagCounts,
  toggleChecklistLine,
} from "../notes-utils";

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
  { label: "Checklist", text: "CHECKLIST\n- [ ] " },
];

function formatSavedAt(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const panelHeading = "font-display text-sm font-bold uppercase tracking-[0.18em] text-amber-100";
const chip =
  "rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 transition hover:border-amber-300/60 hover:text-amber-100 disabled:opacity-40";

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
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [tagFilter, setTagFilter] = useState<PlayerTag | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [compareId, setCompareId] = useState<number | null>(null);
  const [naming, setNaming] = useState<{ id: number; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const progress = checklistProgress(doc.value);
  const tags = tagCounts(doc.value);
  const compareVersion = doc.history?.find((version) => version.id === compareId) ?? null;
  const results = query.trim()
    ? sources
        .map((source) => ({ source, hits: searchNotes(source.notes, query) }))
        .filter((result) => result.hits.length > 0)
    : [];

  /** Insert text at the cursor (or the end), keeping the cursor after it. */
  function insertAtCursor(text: string) {
    const area = textareaRef.current;
    if (!area || mode === "preview") {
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

  return (
    <section className="flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-2">
        <h2 className={panelHeading}>
          <label htmlFor="coach-notes">Coach notes</label>
        </h2>
        <span className={`text-[10px] ${doc.status === "error" ? "text-rose-300" : "text-slate-500"}`} role="status">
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
          className="w-full rounded-md border border-slate-700 bg-[#050d19] px-3 py-1.5 text-xs text-white outline-none placeholder:text-slate-500 focus:border-amber-300"
          id="notes-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search all notes in this series…"
          type="search"
          value={query}
        />
        {query.trim() ? (
          <div className="mt-1 max-h-56 overflow-y-auto rounded-md border border-slate-700 bg-[#071122] p-2 text-[11px]">
            {results.length === 0 ? (
              <p className="text-slate-500">No notes match “{query.trim()}”.</p>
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
                      <span className="font-semibold text-amber-200 hover:underline">{source.title}</span>
                      {hits.map((hit) => (
                        <span className="mt-0.5 block truncate text-slate-300" key={hit.lineNumber}>
                          <span className="mr-1 font-mono text-slate-500">L{hit.lineNumber}</span>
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

      {/* Which notes: scenario, whole series, or one game */}
      <div aria-label="Notes for" className="mt-3 flex flex-wrap gap-1" role="tablist">
        {tabs.map((tab) => (
          <button
            aria-selected={tab.key === activeTab}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
              tab.key === activeTab
                ? "border-amber-300 bg-amber-300/15 text-amber-100"
                : "border-slate-700 text-slate-300 hover:border-slate-500"
            }`}
            key={tab.key}
            onClick={() => onTabChange(tab.key)}
            role="tab"
            type="button"
          >
            {tab.label}
            {tab.dirty ? <span className="ml-1 text-amber-300">•</span> : null}
          </button>
        ))}
      </div>

      <div aria-label="Insert a section" className="mt-3 flex flex-wrap gap-1" role="group">
        {NOTE_TEMPLATES.map((template) => (
          <button
            className={chip}
            disabled={doc.disabled}
            key={template.label}
            onClick={() => doc.onChange(appendBlock(doc.value, template.text))}
            title={`Add a "${template.label}" section`}
            type="button"
          >
            + {template.label}
          </button>
        ))}
      </div>
      <div aria-label="Tag a player" className="mt-1 flex flex-wrap items-center gap-1" role="group">
        <button className={chip} disabled={doc.disabled} onClick={() => insertAtCursor("\n- [ ] ")} title="Add a checklist item" type="button">
          ☐ Item
        </button>
        {PLAYER_TAGS.map((tag) => (
          <button className={`${chip} text-teal-200`} disabled={doc.disabled} key={tag} onClick={() => insertAtCursor(`${tag} `)} type="button">
            {tag}
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center gap-2 text-[11px]">
        {(["write", "preview"] as const).map((value) => (
          <button
            aria-pressed={mode === value}
            className={`rounded px-2 py-0.5 ${mode === value ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"}`}
            key={value}
            onClick={() => setMode(value)}
            type="button"
          >
            {value === "write" ? "Write" : "Checklist view"}
          </button>
        ))}
        {progress.total ? (
          <span className="ml-auto text-slate-400">
            ✓ {progress.done}/{progress.total} done
          </span>
        ) : null}
      </div>

      {mode === "write" ? (
        <textarea
          className="mt-2 min-h-64 flex-1 resize-none rounded-md bg-[#ece3cf] p-3 text-sm text-slate-900 outline-none placeholder:text-slate-600 focus:ring-2 focus:ring-amber-300 disabled:opacity-60"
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
      ) : (
        <div className="mt-2 min-h-64 flex-1 overflow-y-auto rounded-md bg-[#ece3cf] p-3 text-sm text-slate-900">
          {tags.size ? (
            <div className="mb-2 flex flex-wrap gap-1 text-[11px]">
              <span className="text-slate-600">Show:</span>
              <button
                className={`rounded px-1.5 ${tagFilter === null ? "bg-slate-800 text-white" : "text-slate-700 hover:underline"}`}
                onClick={() => setTagFilter(null)}
                type="button"
              >
                All
              </button>
              {[...tags].map(([tag, count]) => (
                <button
                  className={`rounded px-1.5 ${tagFilter === tag ? "bg-teal-700 text-white" : "text-teal-800 hover:underline"}`}
                  key={tag}
                  onClick={() => setTagFilter(tag)}
                  type="button"
                >
                  {tag} ({count})
                </button>
              ))}
            </div>
          ) : null}
          {doc.value.trim() ? (
            <ul className="space-y-0.5">
              {parseLines(doc.value)
                .filter((line) => !tagFilter || lineHasTag(line.text, tagFilter))
                .map((line) => (
                  <li className="min-h-5 whitespace-pre-wrap" key={line.index}>
                    {line.kind === "check" ? (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          checked={line.done}
                          className="mt-1 accent-teal-700"
                          disabled={doc.disabled}
                          onChange={() => doc.onChange(toggleChecklistLine(doc.value, line.index))}
                          type="checkbox"
                        />
                        <span className={line.done ? "text-slate-500 line-through" : ""}>
                          <TaggedText text={line.text} />
                        </span>
                      </label>
                    ) : (
                      <TaggedText text={line.text} />
                    )}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="text-slate-600">Nothing written yet.</p>
          )}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[10px] tabular-nums text-slate-500">
          {doc.value.length}/{NOTES_MAX}
        </span>
        <div className="flex items-center gap-2">
          <button
            aria-expanded={showHistory}
            className="text-[11px] text-slate-300 underline-offset-4 hover:text-white hover:underline disabled:opacity-40"
            disabled={doc.disabled}
            onClick={() => setShowHistory((open) => !open)}
            type="button"
          >
            History{doc.history ? ` (${doc.history.length})` : ""}
          </button>
          <button
            className="rounded-md bg-[#c9a961] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1a1405] transition hover:bg-[#d8bb78] disabled:opacity-40"
            disabled={doc.disabled || !doc.dirty || doc.status === "saving"}
            onClick={doc.onSave}
            title="Save notes (Ctrl/⌘ + S)"
            type="button"
          >
            {doc.status === "saving" ? "Saving…" : "Save notes"}
          </button>
        </div>
      </div>

      {showHistory && !doc.disabled ? (
        <div className="mt-3 rounded-md border border-slate-700 bg-[#071122] p-2">
          <p className="px-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Saved versions</p>
          {doc.history === null ? (
            <p className="px-1 py-2 text-[11px] text-slate-500">Loading…</p>
          ) : doc.history.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-slate-500">No saved versions yet. Each save adds one here.</p>
          ) : (
            <ol className="mt-1 max-h-72 space-y-1 overflow-y-auto pr-1">
              {doc.history.map((version, index) => {
                const current = version.notes === doc.value;
                return (
                  <li className="rounded border border-slate-800 bg-[#0a1528] p-2" key={version.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400">
                        {version.label ? <span className="mr-1 font-semibold text-amber-100">{version.label} ·</span> : null}
                        {formatSavedAt(version.saved_at)}
                        {index === 0 ? <span className="ml-1 text-teal-300">· latest</span> : null}
                      </span>
                      <span className="flex gap-2 text-[10px] font-semibold">
                        <button className="text-slate-300 hover:underline" onClick={() => setNaming({ id: version.id, text: version.label ?? "" })} type="button">
                          {version.label ? "Rename" : "Name"}
                        </button>
                        <button
                          className="text-teal-200 hover:underline disabled:opacity-40"
                          disabled={current}
                          onClick={() => setCompareId(compareId === version.id ? null : version.id)}
                          type="button"
                        >
                          {compareId === version.id ? "Hide changes" : "Changes"}
                        </button>
                        <button className="text-amber-200 hover:underline disabled:opacity-40" disabled={current} onClick={() => doc.onChange(version.notes)} type="button">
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
                          className="min-w-0 flex-1 rounded border border-slate-600 bg-[#050d19] px-2 py-0.5 text-[11px] text-white outline-none focus:border-amber-300"
                          maxLength={60}
                          onChange={(event) => setNaming({ id: version.id, text: event.target.value })}
                          placeholder="e.g. Before scrim"
                          value={naming.text}
                        />
                        <button className="rounded bg-amber-300/20 px-2 text-[10px] text-amber-100" type="submit">
                          Save
                        </button>
                        <button className="px-1 text-[10px] text-slate-400" onClick={() => setNaming(null)} type="button">
                          Cancel
                        </button>
                      </form>
                    ) : null}
                    {compareVersion?.id === version.id ? (
                      <div className="mt-1 max-h-48 overflow-y-auto rounded bg-black/30 p-1 font-mono text-[10px] leading-4">
                        <p className="mb-1 font-sans text-slate-500">From this version to what is in the editor now:</p>
                        {diffLines(version.notes, doc.value).map((line, lineIndex) => (
                          <p
                            className={`whitespace-pre-wrap ${
                              line.kind === "added" ? "bg-teal-900/40 text-teal-200" : line.kind === "removed" ? "bg-rose-900/40 text-rose-200 line-through" : "text-slate-400"
                            }`}
                            key={lineIndex}
                          >
                            {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
                            {line.text || " "}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 line-clamp-3 whitespace-pre-line text-[11px] leading-4 text-slate-300">
                        {version.notes || <em className="text-slate-500">Empty</em>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mt-1 px-1 text-[10px] text-slate-500">Restoring puts that version in the editor; save to keep it.</p>
        </div>
      ) : null}
    </section>
  );
}

function TaggedText({ text }: { text: string }) {
  return (
    <>
      {splitTags(text).map((part, index) =>
        part.tag ? (
          <span className="rounded bg-teal-800/80 px-1 font-semibold text-teal-50" key={index}>
            {part.text}
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
      {text ? null : " "}
    </>
  );
}
