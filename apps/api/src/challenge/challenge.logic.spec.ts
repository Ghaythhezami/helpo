import { challengeModeAllowed, challengeRoundPoints } from "@helpo/shared";
import {
  LATE_GRACE_MS,
  TEAM_META,
  assignTeams,
  duelEntries,
  individualEntries,
  isMode,
  nextTeam,
  pairUp,
  rankOf,
  secondsLeftOf,
  teamEntries,
  teamName,
  transition,
  withinGrace,
  type ChallengeStatus,
  type Member,
} from "./challenge.logic";

const state = (challengeStatus: ChallengeStatus, currentRound = -1, roundCount = 3) => ({ challengeStatus, currentRound, roundCount });
const m = (id: string, over: Partial<Member> = {}): Member => ({ id, name: id, team: null, points: 0, roundsDone: 0, doneCurrent: false, ...over });

describe("teams", () => {
  it("has six botanical teams named like the mini-game's list, in both languages", () => {
    expect(TEAM_META.map((t) => t.en)).toEqual(["Suns", "Leaves", "Blooms", "Spores", "Seeds", "Petals"]);
    expect(teamName(0, "en")).toBe("Suns");
    expect(teamName(1, "ar")).toBe("الأوراق");
    expect(teamName(6, "en")).toBe("Suns"); // wraps rather than failing
  });
});

describe("state machine", () => {
  it("runs LOBBY, ROUND 0, BETWEEN, ROUND 1, ... and FINISHED", () => {
    let s = transition(state("LOBBY"), "start");
    expect(s).toMatchObject({ challengeStatus: "ROUND", currentRound: 0 });
    s = transition(s, "endRound");
    expect(s.challengeStatus).toBe("BETWEEN");
    s = transition(s, "nextRound");
    expect(s).toMatchObject({ challengeStatus: "ROUND", currentRound: 1 });
    s = transition(transition(s, "endRound"), "finish");
    expect(s.challengeStatus).toBe("FINISHED");
  });

  it("refuses actions that do not fit, with a 409", () => {
    const err = (st: ReturnType<typeof state>, a: Parameters<typeof transition>[1]) => {
      try {
        transition(st, a);
        return null;
      } catch (e) {
        return e as { getStatus(): number; detail?: string };
      }
    };
    expect(err(state("ROUND", 0), "start")?.getStatus()).toBe(409);
    expect(err(state("BETWEEN", 0), "start")?.getStatus()).toBe(409);
    expect(err(state("LOBBY"), "nextRound")?.detail).toMatch(/Start the challenge first/);
    expect(err(state("ROUND", 0), "nextRound")?.detail).toMatch(/End this round/);
    expect(err(state("BETWEEN", 2), "nextRound")?.detail).toMatch(/last round/);
    expect(err(state("LOBBY"), "endRound")?.getStatus()).toBe(409);
    expect(err(state("LOBBY"), "finish")?.getStatus()).toBe(409);
    expect(err(state("ROUND", 1), "reshuffleTeams")?.detail).toMatch(/lobby or between rounds/);
    for (const a of ["start", "nextRound", "endRound", "finish", "reshuffleTeams"] as const) expect(err(state("FINISHED", 2), a)?.detail).toMatch(/has finished/);
  });

  it("finish works from a running round (the teacher stops early), endRound twice is a no-op, reshuffle fits the lobby and between rounds", () => {
    expect(transition(state("ROUND", 0), "finish").challengeStatus).toBe("FINISHED");
    expect(transition(state("BETWEEN", 0), "endRound").challengeStatus).toBe("BETWEEN");
    expect(transition(state("LOBBY"), "reshuffleTeams")).toEqual(state("LOBBY"));
    expect(transition(state("BETWEEN", 0), "reshuffleTeams").currentRound).toBe(0);
  });
});

describe("server clock", () => {
  const now = new Date("2026-11-28T10:00:00Z");
  const ends = (s: number) => new Date(now.getTime() + s * 1000);

  it("seconds left come from the deadline, are whole and stay within 0..roundSeconds", () => {
    expect(secondsLeftOf(ends(90), now, 120)).toBe(90);
    expect(secondsLeftOf(ends(90.9), now, 120)).toBe(90);
    expect(secondsLeftOf(ends(500), now, 120)).toBe(120);
    expect(secondsLeftOf(ends(-5), now, 120)).toBe(0);
    expect(secondsLeftOf(null, now, 120)).toBe(0);
  });

  it("a submission is welcome until the deadline plus 3 seconds", () => {
    expect(LATE_GRACE_MS).toBe(3000);
    expect(withinGrace(ends(10), now)).toBe(true);
    expect(withinGrace(ends(-2.9), now)).toBe(true);
    expect(withinGrace(ends(-3), now)).toBe(true);
    expect(withinGrace(ends(-3.001), now)).toBe(false);
    expect(withinGrace(null, now)).toBe(false);
  });
});

describe("speed bonus (shared scoring the challenge relies on)", () => {
  it("finishing early earns up to 20 % of the round's weight on top of the base points", () => {
    const p = (secondsLeft: number, basePoints = 25) => challengeRoundPoints({ basePoints, weight: 25, secondsLeft, roundSeconds: 100 });
    expect(p(0)).toBe(25);
    expect(p(100)).toBe(30); // 25 + 0.2 * 25
    expect(p(50)).toBe(28); // 25 + 2.5, rounded
    expect(p(100, 0)).toBe(0); // no correct answers, no bonus
    expect(p(100, 10)).toBe(12); // the bonus scales with the share of the base points earned
    expect(challengeModeAllowed("INDIVIDUAL", "EXPLORER")).toBe("TEAMS");
    expect(challengeModeAllowed("DUEL", "EXPLORER")).toBe("TEAMS");
    expect(challengeModeAllowed("TEAMS", "EXPLORER")).toBe("TEAMS");
    expect(challengeModeAllowed("INDIVIDUAL", "NAVIGATOR")).toBe("INDIVIDUAL");
    expect(challengeModeAllowed("DUEL", "STUDIO")).toBe("DUEL");
  });
});

describe("team and pair assignment", () => {
  it("joiners fill the teams round-robin: always the smallest team, the lowest index on ties", () => {
    const counts = new Map<number, number>();
    const seats: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t = nextTeam(counts, 4);
      seats.push(t);
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    expect(seats).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0]);
    expect(nextTeam(new Map([[0, 3], [1, 1], [2, 2]]), 3)).toBe(1);
  });

  it("assignTeams spreads a shuffled roster evenly; pairUp makes pairs with a bye for an odd student", () => {
    const teams = assignTeams(["a", "b", "c", "d", "e"], 2);
    expect([...teams.values()]).toEqual([0, 1, 0, 1, 0]);
    const pairs = pairUp(["a", "b", "c", "d", "e"]);
    expect([...pairs.values()]).toEqual([0, 0, 1, 1, 2]);
    expect(pairUp([]).size).toBe(0);
  });
});

describe("leaderboards", () => {
  const members = [
    m("Sara A.", { team: 0, points: 40, roundsDone: 2, doneCurrent: true }),
    m("Omar B.", { team: 1, points: 55, roundsDone: 2, doneCurrent: true }),
    m("Lina C.", { team: 0, points: 25, roundsDone: 1, doneCurrent: false }),
    m("Yusuf D.", { team: 1, points: 10, roundsDone: 2, doneCurrent: true }),
    m("Hana E.", { team: 2, points: 65, roundsDone: 2, doneCurrent: true }),
  ];

  it("individual entries are sorted by points then name and carry no emoji", () => {
    const e = individualEntries([...members, m("Aya F.", { points: 40 })]);
    expect(e.map((x) => x.name)).toEqual(["Hana E.", "Omar B.", "Aya F.", "Sara A.", "Lina C.", "Yusuf D."]);
    expect(e[0]).toEqual({ id: "Hana E.", name: "Hana E.", emoji: null, points: 65, roundsDone: 2, finishedCurrentRound: true, lastTimeSec: null });
  });

  it("teams add their members' points up, name themselves and finish a round only when everyone has", () => {
    const e = teamEntries(members, "en");
    expect(e.map((x) => [x.name, x.points])).toEqual([["Blooms", 65], ["Leaves", 65], ["Suns", 65]]); // a three-way tie falls back to the name
    const suns = e.find((x) => x.id === "0");
    expect(suns).toMatchObject({ name: "Suns", emoji: "🌻", points: 65, roundsDone: 2, finishedCurrentRound: false });
    expect(e.find((x) => x.id === "1")).toMatchObject({ name: "Leaves", points: 65, finishedCurrentRound: true });
    expect(teamEntries([...members, m("Zed", { team: null, points: 999 })], "ar").map((x) => x.name)).not.toContain(undefined); // students without a team are not a team
    expect(teamEntries([m("x", { team: 0, points: 5 })], "ar")[0].name).toBe("الشموس");
    expect(teamEntries([m("solo")], "en")).toEqual([]);
  });

  it("duels list only complete pairs, the leader of each pair first, the hottest pair first", () => {
    const duel = duelEntries([
      m("A", { team: 0, points: 10 }), m("B", { team: 0, points: 30 }),
      m("C", { team: 1, points: 50 }), m("D", { team: 1, points: 40 }),
      m("E", { team: 2, points: 99 }), // a bye: no opponent yet
    ]);
    expect(duel.map((d) => [d.a.name, d.b.name])).toEqual([["C", "D"], ["B", "A"]]);
  });

  it("ranks are competition ranks: ties share a rank", () => {
    expect(rankOf(65, [65, 65, 40, 10])).toBe(1);
    expect(rankOf(40, [65, 65, 40, 10])).toBe(3);
    expect(rankOf(0, [])).toBe(1);
  });

  it("recognises the three modes", () => {
    expect(["INDIVIDUAL", "TEAMS", "DUEL"].every(isMode)).toBe(true);
    expect(isMode("SOLO")).toBe(false);
  });
});
