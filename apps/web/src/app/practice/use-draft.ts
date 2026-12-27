import { useEffect, useState } from "react";

import { api } from "@/services/api";

import { buildOpponentRequest, toRivalMove, type DraftContext, type Move } from "./practice-state";
import { errorMessage } from "./practice-utils";

/** The draft being played. Whenever it is the rival's turn, asks the backend for its move. */
export function useDraft(context: DraftContext | null) {
  const [moves, setMoves] = useState<Move[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ moves: Move[]; message: string } | null>(null);

  useEffect(() => {
    const request = context ? buildOpponentRequest(moves, context) : null;
    if (!request) return;
    // Undo, restart or another match makes this reply out of date.
    let ignore = false;
    api
      .getOpponentAction(request)
      .then((response) => toRivalMove(response, request.kind))
      .then(
        (move) => {
          if (!ignore) setMoves([...moves, move]);
        },
        (error: unknown) => {
          if (!ignore) setFailure({ moves, message: errorMessage(error) });
        },
      );
    return () => {
      ignore = true;
    };
  }, [attempt, context, moves]);

  return {
    moves,
    setMoves,
    error: failure?.moves === moves ? failure.message : null,
    retry: () => {
      setFailure(null);
      setAttempt((value) => value + 1);
    },
  };
}
