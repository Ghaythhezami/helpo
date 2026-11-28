const queues: any[] = [];
const workers: any[] = [];

jest.mock("bullmq", () => ({
  Queue: jest.fn().mockImplementation((name: string) => {
    const q: any = { name, jobs: new Map<string, any>(), add: jest.fn(async (_n: string, data: unknown, opts: { jobId: string }) => q.jobs.set(opts.jobId, { data, opts, remove: jest.fn(async () => q.jobs.delete(opts.jobId)) })), getJob: jest.fn(async (id: string) => q.jobs.get(id)), close: jest.fn(async () => undefined) };
    queues.push(q);
    return q;
  }),
  FlowProducer: jest.fn().mockImplementation(() => ({ close: jest.fn(async () => undefined) })),
  Worker: jest.fn().mockImplementation((name: string, processor: (job: unknown) => Promise<void>) => {
    const w: any = { name, processor, on: jest.fn(), close: jest.fn(async () => undefined) };
    workers.push(w);
    return w;
  }),
}));
jest.mock("ioredis", () => jest.fn().mockImplementation(() => ({ disconnect: jest.fn() })));

import { BullMqJobQueue, TIMER_QUEUE } from "./bullmq.queue";
import { InlineJobQueue } from "./job-queue";

describe("InlineJobQueue timers", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("fires the registered handler once after the delay", async () => {
    const q = new InlineJobQueue();
    const seen: string[] = [];
    q.registerTimer((key) => void seen.push(key));
    await q.scheduleTimer("SE1__r0", 5000);
    await jest.advanceTimersByTimeAsync(4999);
    expect(seen).toEqual([]);
    await jest.advanceTimersByTimeAsync(2);
    expect(seen).toEqual(["SE1__r0"]);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(seen).toEqual(["SE1__r0"]);
  });

  it("scheduling a key again replaces the old timer, and cancel stops it", async () => {
    const q = new InlineJobQueue();
    const seen: string[] = [];
    q.registerTimer((key) => void seen.push(key));
    await q.scheduleTimer("a", 1000);
    await q.scheduleTimer("a", 3000);
    await q.scheduleTimer("b", 1000);
    await q.cancelTimer("b");
    await q.cancelTimer("never-set");
    await jest.advanceTimersByTimeAsync(1500);
    expect(seen).toEqual([]);
    await jest.advanceTimersByTimeAsync(2000);
    expect(seen).toEqual(["a"]);
  });

  it("a negative delay fires at once, and no handler is fine", async () => {
    const q = new InlineJobQueue();
    await q.scheduleTimer("x", -5); // no handler registered: nothing to call, nothing thrown
    await jest.advanceTimersByTimeAsync(1);
    const seen: string[] = [];
    q.registerTimer((key) => void seen.push(key));
    await q.scheduleTimer("y", -5);
    await jest.advanceTimersByTimeAsync(1);
    expect(seen).toEqual(["y"]);
  });
});

describe("BullMqJobQueue timers", () => {
  beforeEach(() => {
    queues.length = 0;
    workers.length = 0;
    delete process.env.WORKER_ENABLED;
  });

  it("runs timers as delayed jobs on their own queue, with the key as the job id, and a worker that calls the handler", async () => {
    const q = new BullMqJobQueue("redis://x");
    const seen: string[] = [];
    q.registerTimer((key) => void seen.push(key));
    const timerQueue = queues.find((x) => x.name === TIMER_QUEUE);
    expect(timerQueue).toBeDefined();
    await q.scheduleTimer("SE1__r0", 120_000);
    expect(timerQueue.add).toHaveBeenCalledWith("timer", { key: "SE1__r0" }, expect.objectContaining({ jobId: "SE1__r0", delay: 120_000, removeOnComplete: true }));
    await workers.find((w) => w.name === TIMER_QUEUE).processor({ data: { key: "SE1__r0" } });
    expect(seen).toEqual(["SE1__r0"]);
    await q.scheduleTimer("SE1__r0", -1); // re-scheduled: the old job is removed first, and the delay never goes negative
    expect(timerQueue.add.mock.calls[1][2].delay).toBe(0);
    await q.cancelTimer("SE1__r0");
    expect(timerQueue.jobs.has("SE1__r0")).toBe(false);
    await q.cancelTimer("unknown");
    await q.onModuleDestroy();
    expect(workers.find((w) => w.name === TIMER_QUEUE).close).toHaveBeenCalled();
  });

  it("an enqueue-only instance (WORKER_ENABLED=false) schedules but runs no timer worker; scheduling before registering still works", async () => {
    process.env.WORKER_ENABLED = "false";
    const q = new BullMqJobQueue("redis://x");
    await q.scheduleTimer("k", 1000); // creates the queue lazily
    q.registerTimer(() => undefined);
    expect(workers.filter((w) => w.name === TIMER_QUEUE)).toHaveLength(0);
    expect(queues.filter((x) => x.name === TIMER_QUEUE)).toHaveLength(1);
    await q.cancelTimer("k");
    q.registerTimer(() => undefined);
    delete process.env.WORKER_ENABLED;
    q.registerTimer(() => undefined); // now a worker, once
    q.registerTimer(() => undefined);
    expect(workers.filter((w) => w.name === TIMER_QUEUE)).toHaveLength(1);
    workers[0].on.mock.calls[0]?.[1]?.({ id: "j" }, new Error("boom")); // the failure logger
  });
});
