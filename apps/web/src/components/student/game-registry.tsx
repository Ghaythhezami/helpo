"use client";
import type { ComponentType } from "react";
import type { GameKind } from "@helpo/shared";
import { EquationGame, MatchGame, MemoryGame, OddOneOutGame, SortGame, TrueFalseGame } from "./games";
import { FillBlankGame, LettersGame, SentenceBuilderGame, StoryTrailGame } from "./games-words";
import { ListenGame, QuizBloomGame, RevealGame, RushGame } from "./games-quick";
import type { GameProps } from "./game-bits";

/** Every playable template, one component each. Practice, Preview as student and the live challenge all render through this. */
export const GAME_COMPONENTS: Record<GameKind, ComponentType<GameProps>> = {
  SORT: SortGame,
  EQUATION: EquationGame,
  ODD_ONE_OUT: OddOneOutGame,
  FILL_BLANK: FillBlankGame,
  SENTENCE_BUILDER: SentenceBuilderGame,
  STORY_TRAIL: StoryTrailGame,
  QUIZ_BLOOM: QuizBloomGame,
  MATCH: MatchGame,
  TRUE_FALSE: TrueFalseGame,
  RUSH: RushGame,
  REVEAL: RevealGame,
  LETTERS: LettersGame,
  LISTEN: ListenGame,
  MEMORY: MemoryGame,
};

export function GameStage({ kind, ...props }: GameProps & { kind: GameKind }) {
  const Component = GAME_COMPONENTS[kind];
  return <Component {...props} />;
}
