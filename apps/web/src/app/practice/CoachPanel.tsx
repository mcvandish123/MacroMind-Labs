"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import TierBadge from "@/features/scouting/components/TierBadge";
import { api, type ChatRequest, type ChatResponse, type ScoutingConfidenceTier } from "@/services/api";

import LoadError from "./LoadError";
import Panel from "./Panel";
import styles from "./CoachPanel.module.css";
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

type ChatExchange = {
  id: number;
  request: ChatRequest;
  response: ChatResponse | null;
  error: string | null;
  loading: boolean;
};

const SCROLL_BOTTOM_THRESHOLD = 48;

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
  const [exchanges, setExchanges] = useState<ChatExchange[]>([]);
  const chatHistoryRef = useRef<HTMLDivElement>(null);
  const inFlightRef = useRef(false);
  const shouldScrollToChatRef = useRef(false);
  const nextExchangeIdRef = useRef(0);
  const request = buildChatRequest(question, moves, context, opponentTeamId);
  const currentDraft = buildChatRequest("Current draft", moves, context, opponentTeamId)?.current_draft ?? [];
  const isLoading = exchanges.some((exchange) => exchange.loading);

  useEffect(() => {
    if (!shouldScrollToChatRef.current) return;

    const chatHistory = chatHistoryRef.current;
    if (chatHistory) {
      chatHistory.scrollIntoView({ behavior: "smooth", block: "nearest" });
      chatHistory.scrollTop = chatHistory.scrollHeight;
    }
    shouldScrollToChatRef.current = false;
  }, [exchanges]);

  async function sendChatRequest(body: ChatRequest, exchangeId: number, isNewSubmission = false) {
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    shouldScrollToChatRef.current =
      isNewSubmission || isNearChatHistoryBottom(chatHistoryRef.current);
    setExchanges((previous) => {
      const existing = previous.some((exchange) => exchange.id === exchangeId);
      const updated = previous.map((exchange) =>
        exchange.id === exchangeId
          ? { ...exchange, request: body, response: null, error: null, loading: true }
          : exchange,
      );

      return existing
        ? updated
        : [...updated, { id: exchangeId, request: body, response: null, error: null, loading: true }];
    });
    try {
      const response = await api.chatWithOpponent(body);
      shouldScrollToChatRef.current = isNearChatHistoryBottom(chatHistoryRef.current);
      setExchanges((previous) =>
        previous.map((exchange) =>
          exchange.id === exchangeId ? { ...exchange, response, error: null, loading: false } : exchange,
        ),
      );
    } catch (error) {
      shouldScrollToChatRef.current = isNearChatHistoryBottom(chatHistoryRef.current);
      setExchanges((previous) =>
        previous.map((exchange) =>
          exchange.id === exchangeId
            ? { ...exchange, response: null, error: errorMessage(error), loading: false }
            : exchange,
        ),
      );
    } finally {
      inFlightRef.current = false;
    }
  }

  function retryChatRequest(exchange: ChatExchange) {
    void sendChatRequest(exchange.request, exchange.id);
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request || inFlightRef.current) return;

    setQuestion("");
    void sendChatRequest(request, nextExchangeIdRef.current++, true);
  }

  return (
    <Panel className={styles.panel} title="AI Coach">
      <p className={TEAL_LABEL}>Opponent-aware practice</p>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        Ask independent questions about the selected opponent. The current draft is included as context when available.
      </p>

      {opponentTeamId && !context ? (
        <p className="mt-4 text-xs leading-5 text-slate-400" role="status">
          Draft context is unavailable, but you can still ask about this opponent without it.
        </p>
      ) : null}

      <div
        aria-label="Chat history"
        aria-live="polite"
        className={`${styles.history} mt-5 space-y-4 pr-2`}
        ref={chatHistoryRef}
        role="log"
        tabIndex={0}
      >
        {!opponentTeamId ? (
          <p className={EMPTY_BOX} role="status">
            Choose a match and team to ask about the opponent.
          </p>
        ) : exchanges.length > 0 ? (
          exchanges.map((exchange) => (
            <div className="space-y-3 border-b border-slate-700/70 pb-4 last:border-b-0" key={exchange.id}>
              <SubmittedQuestion question={exchange.request.question} />
              {exchange.loading ? (
                <p className={EMPTY_BOX} role="status">
                  The AI coach is checking the scouting evidence…
                </p>
              ) : exchange.error ? (
                <LoadError message={exchange.error} onRetry={() => retryChatRequest(exchange)} />
              ) : exchange.response?.status === "ok" ? (
                <ChatAnswer
                  draftChanged={
                    JSON.stringify(exchange.request.current_draft) !== JSON.stringify(currentDraft)
                  }
                  response={exchange.response}
                />
              ) : exchange.response ? (
                <div className="space-y-3" role="status">
                  <p className={EMPTY_BOX}>
                    {exchange.response.message ?? "The coach could not answer this question."}
                  </p>
                  {exchange.response.status === "unavailable" ? (
                    <button
                      className="rounded border border-[#c8aa6e]/70 px-3 py-2 text-xs text-slate-200 transition hover:bg-[#c8aa6e]/10"
                      onClick={() => retryChatRequest(exchange)}
                      type="button"
                    >
                      Try again
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        ) : (
          <p className={EMPTY_BOX}>No answer yet. Choose a prompt or ask your own question.</p>
        )}
      </div>

      <div className="mt-6">
        <h3 className={GOLD_LABEL}>Try asking</h3>
        <ul className="mt-3 space-y-2">
          {QUICK_PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                className="w-full border border-[#785A28] px-3 py-2.5 text-left text-sm text-slate-300 transition hover:bg-[#c8aa6e]/10 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!opponentTeamId || isLoading}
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
            disabled={!opponentTeamId || isLoading}
            id="coach-question"
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Ask about this opponent…"
            required
            rows={3}
            value={question}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500" id="coach-question-count">
              {question.length}/500
            </span>
            <button className={`${PRIMARY_BUTTON} px-4 py-1.5`} disabled={!request || isLoading} type="submit">
              {isLoading ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
        <p className="mt-3 text-xs leading-5 text-slate-500" id="coach-chat-help">
          Press Enter to send, or Shift+Enter for a new line. Previous questions stay in this panel for this session only;
          they are not sent as chat history. Your question, draft snapshot, and
          selected scouting facts go to the configured AI provider (Groq by default). Scouting may include games played
          after the selected game. Only share information you are permitted to send to that provider.
        </p>
      </div>
    </Panel>
  );
}

function ChatAnswer({
  response,
  draftChanged,
}: {
  response: ChatResponse;
  draftChanged: boolean;
}) {
  return (
    <div className="space-y-4">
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

function isNearChatHistoryBottom(chatHistory: HTMLDivElement | null) {
  return (
    !chatHistory ||
    chatHistory.scrollHeight - chatHistory.scrollTop - chatHistory.clientHeight <= SCROLL_BOTTOM_THRESHOLD
  );
}