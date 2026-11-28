import "reflect-metadata";
import { OnboardingBody } from "@helpo/shared";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { TeacherGuard } from "../auth/teacher.guard";
import { MeController } from "./me.controller";
import { mockPrisma } from "../testing/mock-prisma";
import { MeService } from "./me.service";

const user = (over: Record<string, unknown> = {}) => ({ id: "T1", name: "Alex Green", email: "alex@x.test", locale: "en", school: null, ...over });

function setup() {
  const db = mockPrisma();
  return { db, service: new MeService(db) };
}

describe("MeService", () => {
  it("returns the signed-in teacher with the school and a valid locale", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ locale: "ar", school: { id: "SC1", name: "Riverside Middle School", slug: "riverside-middle-school", createdAt: new Date() } }));
    expect(await service.get("T1")).toEqual({
      plan: "FREE",
      subjects: [],
      gradesTaught: [],
      classesTaught: null,
      studentsTaught: null,
      onboarded: false,
      id: "T1",
      name: "Alex Green",
      email: "alex@x.test",
      locale: "ar",
      role: "TEACHER",
      school: { id: "SC1", name: "Riverside Middle School", slug: "riverside-middle-school" },
    });
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { id: "T1" }, include: { school: true } });
  });

  it("a teacher without a school has school null; an unknown stored locale falls back to English", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ locale: "fr" }));
    expect(await service.get("T1")).toMatchObject({ school: null, locale: "en" });
  });

  it("exposes the role: ADMIN for admins, TEACHER for everyone else (including unknown stored values)", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ role: "ADMIN" }));
    expect((await service.get("T1")).role).toBe("ADMIN");
    db.user.findUnique.mockResolvedValue(user({ role: "SUPERUSER" }));
    expect((await service.get("T1")).role).toBe("TEACHER");
    db.user.findUnique.mockResolvedValue(user());
    expect((await service.get("T1")).role).toBe("TEACHER");
  });

  it("an account that no longer exists is a 404", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(null);
    await expect(service.get("T1")).rejects.toMatchObject({ status: 404 });
  });

  it("setSchool creates the school by slug, or joins the existing one, then links the teacher", async () => {
    const { db, service } = setup();
    db.school.upsert.mockResolvedValue({ id: "SC1" });
    db.user.findUnique.mockResolvedValue(user({ school: { id: "SC1", name: "Riverside Middle School", slug: "riverside-middle-school" } }));
    const me = await service.setSchool("T1", "Riverside Middle School");
    expect(db.school.upsert).toHaveBeenCalledWith({
      where: { slug: "riverside-middle-school" },
      create: { name: "Riverside Middle School", slug: "riverside-middle-school" },
      update: {}, // joining keeps the existing school untouched
    });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "T1" }, data: { schoolId: "SC1" } });
    expect(me.school).toMatchObject({ slug: "riverside-middle-school" });
    await service.setSchool("T2", "  RIVERSIDE   middle school!! ");
    expect(db.school.upsert.mock.calls[1][0].where).toEqual({ slug: "riverside-middle-school" });
  });

  it("setLocale stores the preferred language and returns the updated profile", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ locale: "ar" }));
    const me = await service.setLocale("T1", "ar");
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "T1" }, data: { locale: "ar" } });
    expect(me.locale).toBe("ar");
  });
  it("exposes plan and the onboarding profile; onboarded follows onboardedAt", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ plan: "PRO", subjects: ["Science"], gradesTaught: [7, 8], classesTaught: 4, studentsTaught: 120, onboardedAt: new Date() }));
    expect(await service.get("T1")).toMatchObject({ plan: "PRO", subjects: ["Science"], gradesTaught: [7, 8], classesTaught: 4, studentsTaught: 120, onboarded: true });
  });

  it("setOnboarding stores the profile (grades sorted) and sets onboardedAt", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ onboardedAt: new Date() }));
    await service.setOnboarding("T1", OnboardingBody.parse({ subjects: ["Science"], gradesTaught: [8, 7], classesTaught: 3, studentsTaught: 90 }));
    const arg = db.user.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "T1" });
    expect(arg.data).toMatchObject({ subjects: ["Science"], gradesTaught: [7, 8], classesTaught: 3, studentsTaught: 90 });
    expect(arg.data.onboardedAt).toBeInstanceOf(Date);
  });

  it("an empty body (skip) still sets onboardedAt", async () => {
    const { db, service } = setup();
    db.user.findUnique.mockResolvedValue(user({ onboardedAt: new Date() }));
    const me = await service.setOnboarding("T1", OnboardingBody.parse({}));
    expect(db.user.update.mock.calls[0][0].data).toMatchObject({ subjects: [], gradesTaught: [], classesTaught: null, studentsTaught: null });
    expect(db.user.update.mock.calls[0][0].data.onboardedAt).toBeInstanceOf(Date);
    expect(me.onboarded).toBe(true);
  });
});

describe("OnboardingBody", () => {
  it("trims subjects and accepts the full shape", () => {
    expect(OnboardingBody.parse({ subjects: ["  Math "], gradesTaught: [1, 12], classesTaught: 0, studentsTaught: 2000 }).subjects).toEqual(["Math"]);
  });
  it.each([
    ["more than 8 subjects", { subjects: Array.from({ length: 9 }, (_, i) => `s${i}`) }],
    ["an empty subject", { subjects: ["   "] }],
    ["a 41 character subject", { subjects: ["x".repeat(41)] }],
    ["grade 0", { gradesTaught: [0] }],
    ["grade 13", { gradesTaught: [13] }],
    ["duplicate grades", { gradesTaught: [7, 7] }],
    ["51 classes", { classesTaught: 51 }],
    ["negative students", { studentsTaught: -1 }],
    ["2001 students", { studentsTaught: 2001 }],
    ["a fractional count", { classesTaught: 2.5 }],
  ])("rejects %s", (_name, body) => {
    expect(OnboardingBody.safeParse(body).success).toBe(false);
  });
  it("PUT /me/onboarding is behind the teacher guard", () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, MeController) as unknown[];
    expect(guards).toContain(TeacherGuard);
  });
});
