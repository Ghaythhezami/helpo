/** The arena pieces with motion switched ON (IS_TEST off, reduced motion off), plus their static variants. */
import { act, render, screen, within } from "@testing-library/react";
import type { ChallengeEntry } from "@helpo/shared";
import { CountdownOverlay, DuelBars, LeaderboardList, Podium, TimerRing } from "@/components/challenge/arena-bits";
import { MEDALS } from "@/lib/challenge";
import { renderWithProviders } from "@/test/utils";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => "/app",
  useSearchParams: () => new URLSearchParams(),
}));
const animateMock = jest.fn();
jest.mock("@/lib/motion", () => ({ ...jest.requireActual("@/lib/motion"), IS_TEST: false }));
jest.mock("motion/react", () => ({ ...jest.requireActual("@/test/motion"), animate: (...args: unknown[]) => animateMock(...args) }));

const entry = (id: string, points: number, over: Partial<ChallengeEntry> = {}): ChallengeEntry => ({ id, name: id.toUpperCase(), emoji: null, points, roundsDone: 0, finishedCurrentRound: false, lastTimeSec: null, ...over });
const motion = (on: boolean) => ((globalThis as { __reduceMotion?: boolean }).__reduceMotion = !on);
beforeEach(() => animateMock.mockReset().mockImplementation(() => ({ stop: jest.fn() })));
afterEach(() => {
  (globalThis as { __reduceMotion?: boolean }).__reduceMotion = undefined;
  jest.useRealTimers();
});

describe("TimerRing", () => {
  it("drains the ring with the time left, turns amber under 10 s and never red", () => {
    const { rerender, container } = renderWithProviders(<TimerRing seconds={120} total={120} label="Time left" />);
    const arc = () => container.querySelector(".ch-ring-arc") as SVGCircleElement;
    expect(Number(arc().getAttribute("stroke-dashoffset"))).toBeCloseTo(0);
    expect(container.querySelector(".ch-ring")).not.toHaveClass("is-low");
    rerender(<TimerRing seconds={60} total={120} label="Time left" />);
    expect(Number(arc().getAttribute("stroke-dashoffset"))).toBeCloseTo(Number(arc().getAttribute("stroke-dasharray")) / 2);
    rerender(<TimerRing seconds={9} total={120} />);
    expect(container.querySelector(".ch-ring")).toHaveClass("is-low");
    expect(container.innerHTML).not.toMatch(/red|#f00|#ff0000/i);
  });

  it("changes its spoken label only every 10 s and at 5, 4, 3, 2, 1", () => {
    const { rerender } = renderWithProviders(<TimerRing seconds={61} total={120} />);
    const label = () => screen.getByRole("timer").getAttribute("aria-label");
    expect(label()).toBe("Time left: 1:01");
    for (const s of [59, 58, 55, 51]) {
      rerender(<TimerRing seconds={s} total={120} />);
      expect(label()).toBe("Time left: 1:01");
    }
    rerender(<TimerRing seconds={50} total={120} />);
    expect(label()).toBe("Time left: 0:50");
    for (const s of [49, 12, 11]) {
      rerender(<TimerRing seconds={s} total={120} />);
      expect(label()).toBe("Time left: 0:50");
    }
    rerender(<TimerRing seconds={10} total={120} />);
    expect(label()).toBe("Time left: 0:10");
    rerender(<TimerRing seconds={7} total={120} />);
    expect(label()).toBe("Time left: 0:10");
    for (const s of [5, 4, 3]) {
      rerender(<TimerRing seconds={s} total={120} />);
      expect(label()).toBe(`Time left: 0:0${s}`);
    }
    rerender(<TimerRing seconds={0} total={120} />);
    expect(label()).toBe("Time is up");
  });

  it("takes a size in px or any CSS length", () => {
    const { container, rerender } = renderWithProviders(<TimerRing seconds={5} total={10} size={200} />);
    expect((container.querySelector(".ch-ring") as HTMLElement).style.getPropertyValue("--ring")).toBe("200px");
    rerender(<TimerRing seconds={5} total={10} size="30vmin" />);
    expect((container.querySelector(".ch-ring") as HTMLElement).style.getPropertyValue("--ring")).toBe("30vmin");
  });
});

describe("LeaderboardList", () => {
  const rows = () => within(screen.getByRole("list", { name: "Leaderboard" })).getAllByRole("listitem");

  it("ranks with medals for the top three, shares a rank on a tie and marks who is done", () => {
    renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 50), entry("b", 50, { finishedCurrentRound: true }), entry("c", 20), entry("d", 10), entry("e", 0)]} />);
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toHaveTextContent(MEDALS[0]);
    expect(rows()[1]).toHaveTextContent(MEDALS[0]); // tie for first
    expect(rows()[2]).toHaveTextContent(MEDALS[2]); // rank 3
    expect(rows()[3]).not.toHaveTextContent(MEDALS[0]);
    expect(within(rows()[3]).getByText("4")).toBeInTheDocument();
    expect(within(rows()[1]).getByText("finished this round")).toBeInTheDocument();
    expect(within(rows()[2]).queryByText("finished this round")).not.toBeInTheDocument();
  });

  it("gives nobody a medal while everyone is on zero", () => {
    renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 0), entry("b", 0)]} />);
    expect(rows()[0].textContent).not.toMatch(new RegExp(MEDALS.join("|")));
  });

  it("highlights your own row", () => {
    renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 50), entry("me", 20, { name: "Me" })]} you="me" />);
    expect(rows()[1]).toHaveAttribute("aria-current", "true");
    expect(rows()[1]).toHaveClass("is-you");
    expect(rows()[1]).toHaveTextContent("(you)");
    expect(rows()[0]).not.toHaveAttribute("aria-current");
  });

  it("hideRank drops the rank numbers and medals", () => {
    renderWithProviders(<LeaderboardList mode="TEAMS" hideRank entries={[entry("a", 50, { name: "Suns" }), entry("b", 20, { name: "Moons" })]} />);
    expect(screen.getByRole("list", { name: "Leaderboard" })).toHaveClass("no-rank");
    expect(rows()[0].textContent).not.toMatch(new RegExp(MEDALS.join("|")));
    expect(screen.queryByText("Rank 1")).not.toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent("Suns");
  });

  it("max caps the rows but keeps your own row at the end", () => {
    const entries = [entry("a", 90), entry("b", 80), entry("c", 70), entry("d", 60), entry("me", 10)];
    const { rerender } = renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={entries} max={2} />);
    expect(rows().map((r) => r.querySelector(".ch-name")?.textContent)).toEqual(["A", "B"]);
    rerender(<LeaderboardList mode="INDIVIDUAL" entries={entries} max={2} you="me" />);
    expect(rows().map((r) => r.querySelector(".ch-name")?.textContent)).toEqual(["A", "B", "ME (you)"]);
    expect(within(rows()[2]).getByText("5")).toBeInTheDocument();
    rerender(<LeaderboardList mode="INDIVIDUAL" entries={entries} max={2} you="ghost" />);
    expect(rows()).toHaveLength(2);
  });

  it("ticks the points up to the new value, and shows the final number at once under reduced motion", () => {
    motion(true);
    let tick: ((v: number) => void) | undefined;
    let complete: (() => void) | undefined;
    const stop = jest.fn();
    animateMock.mockImplementation((from: number, to: number, o: { onUpdate: (v: number) => void; onComplete: () => void }) => {
      expect([from, to]).toEqual([10, 40]);
      tick = o.onUpdate;
      complete = o.onComplete;
      return { stop };
    });
    const { rerender, unmount } = renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 10)]} />);
    expect(animateMock).not.toHaveBeenCalled();
    rerender(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 40)]} />);
    act(() => tick?.(23.4));
    expect(rows()[0]).toHaveTextContent("23");
    act(() => complete?.());
    expect(rows()[0]).toHaveTextContent("40");
    rerender(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 40)]} />);
    expect(animateMock).toHaveBeenCalledTimes(1); // same value: no tween
    unmount();
    expect(stop).toHaveBeenCalled();

    animateMock.mockClear();
    motion(false);
    const calm = renderWithProviders(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 10)]} />);
    calm.rerender(<LeaderboardList mode="INDIVIDUAL" entries={[entry("a", 90)]} />);
    expect(animateMock).not.toHaveBeenCalled();
    expect(rows()[0]).toHaveTextContent("90");
  });
});

describe("Podium", () => {
  const places = () => within(screen.getByRole("list", { name: "Podium" })).getAllByRole("listitem");

  it("puts first place in the middle (order), with trophy and confetti, for three entries", () => {
    motion(true);
    const { container } = renderWithProviders(<Podium mode="INDIVIDUAL" entries={[entry("a", 90, { name: "Ann", emoji: "x" }), entry("b", 60, { name: "Bob" }), entry("c", 30, { name: "Cy" }), entry("d", 5)]} />);
    expect(places()).toHaveLength(3);
    expect(places().map((p) => p.dataset.place)).toEqual(["1", "2", "3"]);
    expect(places()[0]).toHaveClass("p1");
    expect(places()[0].querySelector(".ch-trophy")).not.toBeNull();
    expect(places()[1].querySelector(".ch-trophy")).toBeNull();
    expect(container.querySelector(".confetti-burst")).not.toBeNull();
    expect(within(places()[0]).getByText("Place 1")).toBeInTheDocument();
    expect(screen.queryByText("Team")).not.toBeInTheDocument();
  });

  it("handles one and two entries, team names and no confetti when nobody scored", () => {
    const one = renderWithProviders(<Podium mode="TEAMS" entries={[entry("t", 10, { name: "Suns" })]} />);
    expect(places()).toHaveLength(1);
    expect(within(places()[0]).getByText("Team")).toBeInTheDocument();
    one.unmount();
    const two = renderWithProviders(<Podium compact mode="DUEL" entries={[entry("a", 10), entry("b", 5)]} />);
    expect(places()).toHaveLength(2);
    expect(two.container.querySelector(".ch-podium")).toHaveClass("compact");
    two.unmount();
    const zero = renderWithProviders(<Podium mode="INDIVIDUAL" entries={[entry("a", 0), entry("b", 0)]} />);
    expect(zero.container.querySelector(".confetti-burst")).toBeNull();
    expect(places().every((p) => p.dataset.place === "1")).toBe(true); // a shared first place
    zero.unmount();
    const none = renderWithProviders(<Podium mode="INDIVIDUAL" entries={[]} />);
    expect(none.container.querySelector(".confetti-burst")).toBeNull();
  });

  it("is static under reduced motion", () => {
    motion(false);
    renderWithProviders(<Podium mode="INDIVIDUAL" entries={[entry("a", 9), entry("b", 8), entry("c", 7)]} />);
    expect(places()).toHaveLength(3);
  });
});

describe("DuelBars", () => {
  it("shows both fighters, the leader's bar in gold and both bars scaled against the higher score", () => {
    const duels = [{ a: entry("a", 30, { name: "Ann" }), b: entry("b", 60, { name: "Bob", finishedCurrentRound: true }) }];
    const { container } = renderWithProviders(<DuelBars duels={duels} />);
    const list = screen.getByRole("list", { name: "Head to head" });
    expect(within(list).getByText("Ann")).toBeInTheDocument();
    expect(within(list).getByText("Bob")).toBeInTheDocument();
    expect(container.querySelector(".ch-duel-bar.a")).toHaveAttribute("data-share", "50");
    expect(container.querySelector(".ch-duel-bar.b")).toHaveAttribute("data-share", "100");
    expect(container.querySelector(".ch-duel-bar.b")).toHaveClass("lead");
    expect(container.querySelector(".ch-duel-bar.a")).not.toHaveClass("lead");
    expect(screen.getByLabelText("finished this round")).toBeInTheDocument();
  });

  it("has no leader on a tie, and copes with two zeros and several duels", () => {
    const { container } = renderWithProviders(
      <DuelBars duels={[{ a: entry("a", 0), b: entry("b", 0, { finishedCurrentRound: true }) }, { a: entry("c", 20, { finishedCurrentRound: true }), b: entry("d", 20) }]} />,
    );
    expect(container.querySelectorAll(".ch-duel")).toHaveLength(2);
    expect(container.querySelector(".lead")).toBeNull();
    expect(container.querySelector(".ch-duel-bar.a")).toHaveAttribute("data-share", "0");
  });
});

describe("CountdownOverlay", () => {
  it("counts 3, 2, 1, Go! and calls onDone exactly once", () => {
    motion(true);
    jest.useFakeTimers();
    const onDone = jest.fn();
    renderWithProviders(<CountdownOverlay onDone={onDone} />);
    expect(screen.getByText("Round starts in 3")).toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(800));
    expect(screen.getByText("Round starts in 2")).toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(800));
    expect(screen.getByText("Round starts in 1")).toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(800));
    expect(screen.getAllByText("Go!").length).toBeGreaterThan(0);
    expect(onDone).not.toHaveBeenCalled();
    act(() => void jest.advanceTimersByTime(700));
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => void jest.advanceTimersByTime(5000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("honours `from`, swaps plainly under reduced motion and never calls onDone after unmount", () => {
    motion(false);
    jest.useFakeTimers();
    const onDone = jest.fn();
    const { unmount, container } = renderWithProviders(<CountdownOverlay from={1} onDone={onDone} />);
    expect(container.querySelector(".ch-count-n")).toHaveTextContent("1");
    act(() => void jest.advanceTimersByTime(800));
    expect(container.querySelector(".ch-count-n")).toHaveTextContent("Go!");
    unmount();
    act(() => void jest.advanceTimersByTime(5000));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("uses the latest onDone", () => {
    jest.useFakeTimers();
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = render(<CountdownOverlay from={0} onDone={first} />);
    rerender(<CountdownOverlay from={0} onDone={second} />);
    act(() => void jest.advanceTimersByTime(700));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
