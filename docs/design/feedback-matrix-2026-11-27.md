# Meeting feedback (27 Nov 2026) → what the app does now

Source: the "Educator Helper MiniGames" meeting notes and transcript (2,120 lines). Every Nibras request was extracted
(Taskman, Cinematch, business and tooling talk ignored) and checked against the code and the live app on 28 Nov 2026.
Line numbers point into the transcript. Status: **Done** (live), **Partial** (works, with the limit noted), **Decision**
(left as discussed in the meeting).

| # | Request (who, line) | Status | Where / how |
|---|---|---|---|
| 1 | Teacher sees who joined the lobby live (Ghayth, 161) | Done | Live challenge projector lobby: names or teams appear over Socket.IO (`/app/challenge/:id`) |
| 2 | Modes: solo vs computer with live ranking, random 1v1, random teams (Ghayth, 161/279) | Done | Solo arena (`/play/arena/:lessonId`), Live challenge modes Individual / Duel / Teams |
| 3 | Teams combine points; teacher chooses the grouping (Ghayth, 179-197) | Done | Share > Live challenge > Teams (2-6 teams), reshuffle between rounds; team score = sum of members |
| 4 | A team can share one PC (Ghayth, 197) | Done | One member joins and plays for the team; points go to the team |
| 5 | Solo: the student sees their own rank move (Ghayth, 225) | Done | Solo arena ranking vs computer players, live |
| 6 | 1v1: students see the live class ranking (Ghayth, 225) | Done | Standings after each round (rank, top 5, your opponent) |
| 7 | Scoreboard shows rank, points **and completion time** (Ghayth, 243-249) | Done (28 Nov) | Each leaderboard row shows a `m:ss` "finished in" pill (projector and students) |
| 8 | Minus points for wrong tries, about 5 for a hint (Ghayth, 945) | Done | −1 per wrong try, −5 per hint, floor 0 (`gamePoints`) |
| 9 | Timed record mode: matched pairs are replaced, top-score board (Raed, 948) | Done | "Pair rush": a board of 4 refills as pairs are matched; arena ranking |
| 10 | Difficulty rises stage by stage (Raed, 942) | Done | Match plays in growing rounds; word games have Easy / Normal / Hard |
| 11 | Distinct wrong-answer feedback in match (Kenule, 927) | Done | Shake + halo, a low tone with sound on, a message read to screen readers |
| 12 | Memory flip UI must update (Kenule, 978) | Done | Memory cards tested (flip, match, keyboard) |
| 13 | Thinking games first; memory has little learning value (Ghayth, 1023) | Done | Order everywhere: Sort, Sequence, Odd one out, word games, Quiz bloom, then Match, True/false, Rush, Reveal, Letters, Listen, Memory; "Thinking game" tag on the Game tab |
| 14 | Raed likes memory flip (963) | Done | Memory kept, listed last |
| 15 | Sorting: tappable baskets, hints, no penalty for wrong guesses (Kenule, 996) | Done | Sort it (a wrong try costs 1 point in scored play, per item 8) |
| 16 | Story steps: put a process in order, swapping allowed (Kenule, 1008) | Done | "Build the sequence": drag or tap, a filled slot swaps |
| 17 | Templates reusable, very good design (Ghayth/Kenule, 1032-1041) | Done | 14 templates in one registry (`game-registry.tsx`), used by practice, preview, arena and live challenge |
| 18 | Integrate the good templates, possibly all (Ghayth, 924) | Done | All archive games integrated except image labelling (needs diagrams) |
| 19 | Word games: fill the gap, sentence builder, letter bloom (Kenule, 1044-1056) | Done | Word tiles, Sentence builder, Letter bloom |
| 20 | Sentence builder: hard mode is the best (1068-1080) | Done | Studio band plays Hard (all distractors plus a borrowed word); Normal for grades 6-8 |
| 21 | Picture reveal (Kenule, 1134) | Done (28 Nov) | "Clue reveal" is a picture reveal: an emoji picture of the term under a 3x3 / 4x4 tile grid that uncovers step by step, with the text clues as a second channel; the AI supplies the emoji as data, no image generation |
| 22 | A whole lesson as a game (Raed, 1098) | Done (28 Nov) | Lesson quest (`/play/quest/:lessonId`): a map of up to 4 game stops (thinking first) and a quiz finale, 100 points shared, stars per stop and a final recap; on every lesson card in Practice |
| 23 | Improve the games using Kenule's work (Mohamed, 1779) | Done | Archive templates reused and upgraded (v10) |
| 24 | Teacher picks which games to publish before the QR/link (Ghayth, 1149/1173) | Done | Share dialog: game selection; students get only those |
| 25 | Students enter only their name (Ghayth, 333) | Done | Join with code or QR, then first name |
| 26 | Points redistributed automatically (Ghayth, 1155) | Done | 100 points split over the chosen games (`splitGamePoints`) |
| 27 | Quiz shared by QR and link (Ghayth, 315) | Done | Share dialog shows link, code and QR |
| 28 | Quiz generated last, with the games (Ghayth, 1965-1971) | Decision | Order follows the final instruction (1965): slides, worksheet, quiz, cards, games |
| 29 | Upload a document or write a prompt (Ghayth, 279/297) | Done | Create page: file or prompt |
| 30 | AI button improves the prompt before "generate" (Ghayth, 297) | Done | "Refine with AI" with Undo |
| 31 | One click makes the whole kit (Ghayth, 1188) | Done | "Make lesson kit" |
| 32 | Curriculum selector: Egyptian, Tunisian, American, British (Raed/Kenule/Ghayth, 306-315) | Done | Plus General; steers vocabulary and examples |
| 33 | Difficulty by school stage (Ghayth, 1089-1095) | Done | Bands from the class grade (Explorer 2-5, Navigator 6-8, Studio 9-12). A grade named in the prompt now wins for the content (28 Nov) |
| 34 | AI supplies data only, not mechanics or design (Ghayth, 333) | Done | Claude returns JSON content; games and design are code |
| 35 | Hosted model, not local (Ghayth, 333) | Done | Claude API |
| 36 | Sequential async jobs, each with its own loading state (Ghayth/Raed, 1101-1104) | Done | One step at a time, per-resource progress over Socket.IO |
| 37 | Free one by one, paid plans in parallel (Raed/Ghayth, 1110-1119) | Done (28 Nov) | Plans: Free generates the five resources one by one, Pro all at once (faster); admins switch a teacher's plan; the demo teacher is Pro |
| 38 | Free limits, Lovable-style daily limits (Ghayth, 1125) | Done (28 Nov) | Free: 5 kits per day plus the monthly quota, shown on the making screen; Pro: 300 a month. Prices and payment are a business step, not built |
| 39 | Full-screen loading that blocks other actions (Ghayth, 1866-1884) | Done | Generation focus mode: the rest of the app is inert until the kit opens |
| 40 | Exactly five steps: slides, worksheet, quiz, cards, games (Ghayth, 1965-1971) | Done | 7 Claude calls per kit: analysis, 5 generators, review |
| 41 | Is there a request per slide? (Mohamed/Ghayth, 1980-1995) | Done | No: one call writes all slides |
| 42 | Refine prompt turned cybersecurity into chemistry/plants (Raed/Ghayth, 1845-1899) | Done | Root cause: the topic was dropped from the context and a demo fallback answered. Fixed and checked live with real Claude (report sent) |
| 43 | Keep student preview, whiteboard, live slide writing (Mohamed, 1815-1821) | Done | Preview as student, Whiteboard, Draw |
| 44 | Example slides and whiteboard visuals were liked (Ghayth, 1995) | Done | Slides v2 layouts |
| 45 | Presentation with a great UI (NotebookLM as reference) (1200-1230) | Done | Slides v2: teaching arc, 12 layouts, branded PPTX and PDF |
| 46 | Teacher can edit slides, worksheet, quiz (Ghayth, 315) | Done | Edit panel, item menu, Ask Nibras rewrites, versions with undo |
| 47 | Present full screen from the slides view (Ghayth, 2013) | Done | "Present" button |
| 48 | Everything exportable (Ghayth, 1650-1656) | Done | Download menu: PPTX/PDF slides, PDF worksheet and quiz, cards PDF, summary card print-to-PDF |
| 49 | **Summary card: one simple card about the lesson** (Ghayth, 339, 1785-1787) | Done (28 Nov) | Cards tab opens on a one-page Summary card (big idea, key ideas, words, steps, watch out, "I can"), built from the kit with no extra AI call, prints on one A4 page; the flash-card deck stays as a second view |
| 50 | Rebuild from scratch, keep the design (Mohamed, 1722/1806) | Done | This app |
| 51 | Onboarding: school and how much they teach (Ghayth, 1500/1665) | Done (28 Nov) | After sign-up, one screen asks subjects, grades taught, number of classes and students (skippable), then Create |
| 52 | No separate onboarding prototype (Ghayth, 1494-1500) | Done | Uses the mock-up |
| 53 | Platform for teachers; students only play (Raed, 1185-1188) | Done | Student UI is join, then play |
| 54 | Work split (Ghayth, 1644-1656) | Decision | Team process |
| 55 | Avoid duplicated navigation (Ghayth/Mohamed, 2001-2010) | Done | One top bar; the side rail was removed |
| 56 | "My lessons" and "Create new" in the top bar, use full width (Ghayth, 2013) | Done | Top bar: New lesson, My lessons, Classes; full-width workspace |
| 57 | Easy access to sharing, checks and results without a sidebar (Mohamed, 2028) | Done | Lesson header: Download, Preview as student, Results, Share with class; checks in the side panel |
| 58 | Nothing repeated in two navigation places (Ghayth, 2031) | Done | Covered by a browser test ("never repeats the lesson's own actions") |

Rejected in the meeting and not built: auto-shuffling 10 of 20 games (Ghayth: the teacher chooses), a local LLM.

## UI audit fixes from the same pass (28 Nov)

- **Game tab:** was a text dump of the game data plus one match sample. It is now a gallery of every template the kit can play, thinking games first. Each card shows what it trains, its size, a Thinking or Timed tag and "Try it", which opens that game in Preview as student. Templates the kit lacks content for are named. The raw data sits under "Game data".
- **Items rail:** titles clamp to two lines. A 10-question quiz used to show 4 items, because each title wrapped to 6-7 lines.
- **Worksheet:** multiple-choice options are a lettered list, no longer one dense paragraph in parentheses.
- **Toolbar:** "Draw on slide" is now "Draw", since it also appears on the Cards, Quiz and Worksheet tabs.
