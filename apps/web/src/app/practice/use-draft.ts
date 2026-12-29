import { useEffect, useState } from "react";

import { api } from "@/services/api";

import { buildOpponentRequest, toRivalMove, type DraftContext, type Move } from "./practice-state";
import { errorMessage } from "./practice-utils";

/** Why the rival did not move. A rejected request gets the same answer again, so it can't be retried. */
type Failure = { moves: Move[]; message: string; canRetry: boolean };

/** The draft being played. Whenever it is the rival's turn, asks the backend for its move. */
export function useDraft(context: DraftContext | null) {
  const [moves, setMoves] = useState<Move[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    const request = context ? buildOpponentRequest(moves, context) : null;
    if (!request) return;
    // Undo, restart or another match makes this reply out of date.
    let ignore = false;
    api.getOpponentAction(request).then(
      (response) => {
        if (ignore) return;
        const move = toRivalMove(response, request.kind);
        if (move) setMoves([...moves, move]);
        else setFailure({ moves, message: response.message ?? "The AI rival has no move.", canRetry: false });
      },
      (error: unknown) => {
        if (!ignore) setFailure({ moves, message: errorMessage(error), canRetry: true });
      },
    );
    return () => {
      ignore = true;
    };
  }, [attempt, context, moves]);

  return {
    moves,
    setMoves,
    failure: failure?.moves === moves ? failure : null,
    retry: () => {
      setFailure(null);
      setAttempt((value) => value + 1);
    },
  };
}

export type Draft = ReturnType<typeof useDraft>;
