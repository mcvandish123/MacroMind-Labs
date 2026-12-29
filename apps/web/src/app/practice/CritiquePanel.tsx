"use client";

import { useState } from "react";

import TierBadge from "@/features/scouting/components/TierBadge";
import { api, type CritiqueItem, type CritiqueRequest, type CritiqueResult, type ScoutingConfidenceTier } from "@/services/api";

import LoadError from "./LoadError";
import Panel from "./Panel";
import { errorMessage } from "./practice-utils";
import { GOLD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, TEAL_LABEL } from "./styles";

const TIERS: Record<ScoutingConfidenceTier, { label: string; tone: "teal" | "gold" | "red" | "slate" }> = {
  high: { label: "High", tone: "teal" },
  medium: { label: "Medium", tone: "gold" },
  low: { label: "Low", tone: "red" },
  insufficient_data: { label: "Too few games", tone: "slate" },
};

/** Give this a `key` that changes with the draft, so an old critique never shows for a new draft. */
export default function CritiquePanel({ request }: { request: CritiqueRequest | null }) {
  const [state, setState] = useState<{ loading: boolean; result: CritiqueResult | null; error: string | null }>({
    loading: false,
    result: null,
    error: null,
  });

  // Only runs on a click: each critique uses one of the team's limited AI requests.
  async function getCritique() {
    if (!request) return;
    setState({ loading: true, result: null, error: null });
    try {
      setState({ loading: false, result: await api.critiqueDraft(request), error: null });
    } catch (error) {
      setState({ loading: false, result: null, error: errorMessage(error) });
    }
  }

  const { loading, result, error } = state;
  return (
    <Panel aside={<span className={GOLD_LABEL}>After the draft</span>} title="Post-draft critique">
      <div aria-live="polite" className="text-sm leading-6 text-slate-400">
        {!request ? (
          <p>Finish the draft and set every role to get a critique.</p>
        ) : loading ? (
          <p role="status">The AI coach is reviewing your draft…</p>
        ) : error ? (
          <LoadError message={error} onRetry={getCritique} />
        ) : !result ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>Your draft is complete.</p>
            <button className={PRIMARY_BUTTON} onClick={getCritique} type="button">
              Get critique
            </button>
          </div>
        ) : result.status === "ok" ? (
          <div className="space-y-5">
            {result.message ? <p>{result.message}</p> : null}
            <CritiqueList items={result.strengths} title="Strengths" />
            <CritiqueList items={result.problems} title="Problems" />
            {result.takeaway ? (
              <p className="border-l-2 border-[#c8aa6e] pl-3 text-slate-200">
                <span className={`block ${GOLD_LABEL}`}>Takeaway</span>
                {result.takeaway}
              </p>
            ) : null}
            <p className="text-xs">
              Written by Groq, with plain facts added where needed. Check the evidence before you use it.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-60">{result.message ?? "There is no critique for this draft."}</p>
              {result.status === "unavailable" ? (
                <button className={SECONDARY_BUTTON} onClick={getCritique} type="button">
                  Try again
                </button>
              ) : null}
            </div>
            {/* Without an AI answer these are facts written by code, so nothing here says AI wrote them. */}
            <CritiqueList items={result.strengths} title="Strengths" />
            <CritiqueList items={result.problems} title="Problems" />
          </div>
        )}
      </div>
    </Panel>
  );
}

function CritiqueList({ items, title }: { items: CritiqueItem[]; title: string }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className={TEAL_LABEL}>{title}</h3>
      <ul className="mt-2 space-y-3">
        {items.map((item, index) => (
          <li className="rounded bg-[#050b15] p-3" key={index}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-slate-100">{item.point}</p>
              <TierBadge label={TIERS[item.confidence].label} size="sm" tone={TIERS[item.confidence].tone} />
            </div>
            <ul aria-label="Evidence" className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5">
              {item.evidence.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
