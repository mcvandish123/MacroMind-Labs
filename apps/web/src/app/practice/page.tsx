import type { Metadata } from "next";

import PracticeBoard from "./PracticeBoard";

export const metadata: Metadata = {
  title: "AI Rival Coach | MacroMind",
  description: "Practice a draft against an AI opponent.",
};

export default function PracticePage() {
  return <PracticeBoard />;
}
