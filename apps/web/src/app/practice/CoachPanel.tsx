"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import TierBadge from "@/features/scouting/components/TierBadge";
import { api, type ChatRequest, type ChatResponse, type ScoutingConfidenceTier } from "@/services/api";

import LoadError from "./LoadError";
import Panel from "./Panel";
import { buildChatRequest, type DraftContext, type Move } from "./practice-state";
import { errorMessage } from "./practice-utils";
import { EMPTY_BOX, GOLD_LABEL, PRIMARY_BUTTON, TEAL_LABEL } from "./styles";

const QUICK_PROMPTS = [
  "Which champions does this opponent pick most often?",
  "What should I watch for in their bans?",
  "What does the scouting sample say about this opponent?",
];

const TIERS: Record<ScoutingConfidenceTier, { label: string; tone: "teal" | "gold" | "red" | "slate" }> = {
  high: { label: "High", tone: "teal" },
  medium: { label: "Medium", tone: "gold" },
  low: { label: "Low", tone: "red" },
  insufficient_data: { label: "Too few games", tone: "slate" },
};

type ChatState = {
  request: ChatRequest | null;
  response: ChatResponse | null;
  error: string | null;
  loading: boolean;
};

const INITIAL_STATE: ChatState = { request: null, response: null, error: null, loading: false };

export default function CoachPanel({
  context,
  moves,
  opponentTeamId,
}: {
  context: DraftContext | null;
  moves: Move[];
  opponentTeamId: string | null;
}) {
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<ChatState>(INITIAL_STATE);
  const chatOutputRef = useRef<HTMLDivElement>(null);
  const inFlightRef = useRef(false);
  const shouldScrollToChatRef = useRef(false);
  const request = buildChatRequest(question, moves, context, opponentTeamId);
  const currentDraft = buildChatRequest("Current draft", moves, context, opponentTeamId)?.current_draft ?? [];
  const draftChanged =
    state.request !== null && JSON.stringify(state.request.current_draft) !== JSON.stringify(currentDraft);

  useEffect(() => {
    if (!shouldScrollToChatRef.current) return;

    chatOutputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    shouldScrollToChatRef.current = false;
  }, [state.error, state.loading, state.request, state.response]);

  async function sendChatRequest(body: ChatRequest) {
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    shouldScrollToChatRef.current = true;
    setState({ request: body, response: null, error: null, loading: true });
    try {
      const response = await api.chatWithOpponent(body);
      shouldScrollToChatRef.current = true;
      setState({ request: body, response, error: null, loading: false });
    } catch (error) {
      shouldScrollToChatRef.current = true;
      setState({ request: body, response: null, error: errorMessage(error), loading: false });
    } finally {
      inFlightRef.current = false;
    }
  }

  function retryChatRequest() {
    if (state.request) void sendChatRequest(state.request);
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || inFlightRef.current) return;

    setQuestion("");
    void sendChatRequest(request);
  }

  return (
    <Panel className="flex flex-col" title="AI Coach">
      <p className={TEAL_LABEL}>Opponent-aware practice</p>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        Ask one question about the selected opponent. The current draft is included as context when available.
      </p>

      {opponentTeamId && !context ? (
        <p className="mt-4 text-xs leading-5 text-slate-400" role="status">
          Draft context is unavailable, but you can still ask about this opponent without it.
        </p>
      ) : null}

      <div aria-live="polite" className="mt-5 space-y-4" ref={chatOutputRef}>
        {!opponentTeamId ? (
          <p className={EMPTY_BOX} role="status">
            Choose a match and team to ask about the opponent.
          </p>
        ) : state.loading ? (
          <div className={`${EMPTY_BOX} space-y-3`} role="status">
            <SubmittedQuestion question={state.request?.question ?? ""} />
            <p>The AI coach is checking the scouting evidence…</p>
          </div>
        ) : state.error && state.request ? (
          <div className="space-y-3">
            <SubmittedQuestion question={state.request.question} />
            <LoadError message={state.error} onRetry={retryChatRequest} />
          </div>
        ) : state.response?.status === "ok" ? (
          <ChatAnswer
            draftChanged={draftChanged}
            question={state.request?.question ?? ""}
            response={state.response}
          />
        ) : state.response ? (
          <div className="space-y-3" role="status">
            <SubmittedQuestion question={state.request?.question ?? ""} />
            <p className={EMPTY_BOX}>{state.response.message ?? "The coach could not answer this question."}</p>
            {state.response.status === "unavailable" && state.request ? (
              <button
                className="rounded border border-[#c8aa6e]/70 px-3 py-2 text-xs text-slate-200 transition hover:bg-[#c8aa6e]/10"
                onClick={retryChatRequest}
                type="button"
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : (
          <p className={EMPTY_BOX}>No answer yet. Choose a prompt or ask your own question.</p>
        )}
      </div>

      <div className="mt-8 lg:mt-auto lg:pt-8">
        <h3 className={GOLD_LABEL}>Try asking</h3>
        <ul className="mt-3 space-y-2">
          {QUICK_PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                className="w-full border border-[#785A28] px-3 py-2.5 text-left text-sm text-slate-300 transition hover:bg-[#c8aa6e]/10 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!opponentTeamId || state.loading}
                onClick={() => setQuestion(prompt)}
                type="button"
              >
                {prompt}
              </button>
            </li>
          ))}
        </ul>

        <form className="mt-3 border border-teal-400/70 bg-[#050b15] p-3" onSubmit={submitQuestion}>
          {!opponentTeamId ? (
            <p className="mb-3 text-xs leading-5 text-slate-400" role="status">
              Choose a match and the team you coach above to enable chat. Draft context is optional.
            </p>
          ) : null}
          <label className="sr-only" htmlFor="coach-question">
            Ask about this opponent
          </label>
          <textarea
            aria-describedby="coach-chat-help coach-question-count"
            className="block w-full resize-y bg-transparent text-sm text-slate-200 placeholder:text-slate-400 disabled:cursor-not-allowed"
            disabled={!opponentTeamId || state.loading}
            id="coach-question"
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about this opponent…"
            required
            rows={3}
            value={question}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500" id="coach-question-count">
              {question.length}/500
            </span>
            <button className={`${PRIMARY_BUTTON} px-4 py-1.5`} disabled={!request || state.loading} type="submit">
              {state.loading ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
        <p className="mt-3 text-xs leading-5 text-slate-500" id="coach-chat-help">
          Each question is independent; previous questions are not sent as chat history. Your question, draft snapshot, and
          selected scouting facts go to the configured AI provider (Groq by default). Scouting may include games played
          after the selected game. Only share information you are permitted to send to that provider.
        </p>
      </div>
    </Panel>
  );
}

function ChatAnswer({
  response,
  question,
  draftChanged,
}: {
  response: ChatResponse;
  question: string;
  draftChanged: boolean;
}) {
  return (
    <div className="space-y-4">
      <SubmittedQuestion question={question} />
      <p className="rounded border border-teal-400/30 bg-[#050b15] px-3 py-3 text-sm leading-6 text-slate-100">
        {response.answer}
      </p>
      {draftChanged ? (
        <p className="text-xs leading-5 text-amber-200">
          The draft changed after this answer. It refers to the draft snapshot submitted with the question.
        </p>
      ) : null}
      {response.evidence.length > 0 ? (
        <section aria-label="Scouting evidence">
          <h3 className={GOLD_LABEL}>Cited scouting evidence</h3>
          <ul className="mt-2 space-y-2">
            {response.evidence.map((fact) => (
              <li className="rounded bg-[#050b15] p-3" key={fact.id}>
                <p className="text-sm leading-5 text-slate-200">{fact.statement}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <TierBadge label={TIERS[fact.confidence].label} size="sm" tone={TIERS[fact.confidence].tone} />
                  <span className="text-xs text-slate-400">Sample size: {fact.sample_size}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs leading-5 text-slate-500">Check the evidence; citations do not guarantee that every claim is correct.</p>
    </div>
  );
}

function SubmittedQuestion({ question }: { question: string }) {
  return (
    <p className="text-xs text-slate-400">
      <span className={GOLD_LABEL}>Question: </span>
      {question}
    </p>
  );
}