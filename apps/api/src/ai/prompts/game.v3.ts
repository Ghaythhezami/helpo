export const version = "game.v3";

/**
 * Mini-game JSON spec, filled completely so every template can play it. v2 added the odd-one-out rounds; v3 adds the
 * fill-in-the-blank, sentence-builder, story-trail and letter-bloom content. The listen, reveal and rush games reuse
 * `pairs`, and the quiz-bloom game reuses the lesson's quiz, so they need nothing extra.
 */
export const instructions = (suggested: string): string =>
  `Create the game content. type is "${suggested}" (the template to play first). Fill EVERY field so all templates can use it, built only from the blueprint's key concepts, vocabulary and objectives (never outside facts), in the lesson language, at the class reading level: ` +
  "pairs (6 to 8 term/meaning pairs, for matching and memory; each pair also has an emoji: ONE single emoji that pictures the LEFT term concretely so a child could guess the term from it, or null when no emoji fits; never a flag, never text),gridSize (number of memory cards, e.g. 12), sortBaskets (two categories) with sortItems (6 to 10 items, a mix of belongsInYes true and false), " +
  "equationTiles (4 to 8 steps of the main process in the correct order), statements (6 to 10 true/false statements with isTrue and a short explanation), " +
  "oddOneOut (4 to 6 rounds; each round has EXACTLY 4 short, distinct items, oddIndex = the 0-based position (0 to 3) of the one item that does not belong, and a one-sentence explanation of why it is the odd one out; " +
  "put the odd item at different positions across rounds), " +
  "fillBlanks (4 to 6 true lesson sentences, each with EXACTLY ONE ___ where a key word was removed; answer = that word; options = 3 or 4 distinct words INCLUDING the answer, the others plausible but wrong), " +
  "sentenceBuilds (3 to 5 short TRUE lesson sentences, each split into 4 to 8 word tiles in the correct order in words, plus 1 or 2 distractors: single words that are NOT in the sentence and would make it wrong), " +
  "story (4 to 6 short pages of 2 or 3 simple sentences each that teach the lesson through one character; every other page has a checkpoint question with EXACTLY 3 options and answerIndex = the 0-based correct option; pages without a checkpoint have question, options and answerIndex all null), " +
  "spellWords (4 to 6 key SINGLE words of 3 to 12 letters, no spaces, each with a one-line hint that does not contain the word), " +
  "a title, short child-friendly instructions and timeLimitSec (null for younger classes).";
