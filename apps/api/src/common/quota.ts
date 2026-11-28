import { LIMITS } from "@helpo/shared";
import type { PrismaService } from "../prisma/prisma.service";
import { startOfDay, startOfMonth } from "./time";

/** The pre-configured demo accounts: a public demo link must not be able to burn the AI budget. */
export const DEMO_EMAILS: readonly string[] = ["demo@helpo.test", "admin@helpo.test"];

export const isDemoEmail = (email: string | null | undefined): boolean => Boolean(email) && DEMO_EMAILS.includes((email as string).toLowerCase());

export type PlanName = "FREE" | "PRO";
export const asPlan = (plan: string | null | undefined): PlanName => (plan === "PRO" ? "PRO" : "FREE");

/**
 * Lessons per month: DEMO_LESSON_QUOTA (default 30) for demo accounts, PRO_MONTHLY_LESSON_QUOTA (default 300) for the
 * PRO plan, MONTHLY_LESSON_QUOTA (default 100) for everyone else (FREE).
 */
export function lessonQuotaLimit(email: string | null | undefined, env: NodeJS.ProcessEnv = process.env, plan: string | null | undefined = "FREE"): number {
  if (isDemoEmail(email)) return Number(env.DEMO_LESSON_QUOTA) || 30;
  if (asPlan(plan) === "PRO") return Number(env.PRO_MONTHLY_LESSON_QUOTA) || 300;
  return Number(env.MONTHLY_LESSON_QUOTA) || LIMITS.monthlyLessonQuota;
}

export const DEFAULT_FREE_DAILY_QUOTA = 5;

/** Lessons per UTC day for the FREE plan (FREE_DAILY_LESSON_QUOTA, default 5). PRO and demo accounts have no daily limit (null). */
export function dailyLessonLimit(email: string | null | undefined, plan: string | null | undefined, env: NodeJS.ProcessEnv = process.env): number | null {
  if (isDemoEmail(email) || asPlan(plan) === "PRO") return null;
  return Number(env.FREE_DAILY_LESSON_QUOTA) || DEFAULT_FREE_DAILY_QUOTA;
}

export const dailyLimitMessage = (limit: number): string => `Free plan: ${limit} lesson kits per day. Try again tomorrow, or ask your admin for Pro.`;

export interface QuotaView {
  used: number;
  limit: number;
  plan: PlanName;
  dailyUsed: number | null;
  dailyLimit: number | null;
}

/** Month and (FREE plan) day counters for one teacher. */
export async function lessonQuota(prisma: PrismaService, teacherId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<QuotaView> {
  const user = await prisma.user.findUnique({ where: { id: teacherId }, select: { email: true, plan: true } });
  const plan = asPlan(user?.plan);
  const dailyLimit = dailyLessonLimit(user?.email, plan, env);
  const [used, dailyUsed] = await Promise.all([
    prisma.lesson.count({ where: { teacherId, createdAt: { gte: startOfMonth(now) } } }),
    dailyLimit === null ? Promise.resolve(null) : prisma.lesson.count({ where: { teacherId, createdAt: { gte: startOfDay(now) } } }),
  ]);
  return { used, limit: lessonQuotaLimit(user?.email, env, plan), plan, dailyUsed, dailyLimit };
}

/** Fixed sliding-hour counter per key (per user), in memory and best effort. */
export class HourlyLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly message: string,
  ) {}

  /** Returns false when the key has used its quota in the last hour. */
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    this.hits.set(key, [...recent, now]);
    return true;
  }

  get reason(): string {
    return this.message;
  }
}
