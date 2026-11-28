import { registerMessages, tn, translate, type TFunction } from "../messages";

describe("one catalog per page", () => {
  it("loads a catalog on demand the first time, then serves it from memory", async () => {
    let fresh: typeof import("../messages") | undefined;
    jest.isolateModules(() => {
      fresh = jest.requireActual<typeof import("../messages")>("../messages");
    });
    const m = fresh!;
    expect(m.translate("ar", "common.close")).toBe("common.close"); // nothing registered yet in this fresh module
    const ar = await m.loadMessages("ar");
    expect(ar["common.close"]).toBeTruthy();
    expect(m.translate("ar", "common.close")).toBe(ar["common.close"]);
    expect(await m.loadMessages("ar")).toBe(ar); // cached
    const en = await m.loadMessages("en");
    expect(m.translate("en", "common.close")).toBe(en["common.close"]);
  });

  it("falls back to English, then to the key, and fills placeholders", () => {
    registerMessages("en", { ...(jest.requireActual("../../../messages/en.json") as Record<string, string>), "x.only.en": "Hi {name}" });
    expect(translate("ar", "x.only.en", { name: "Sara" })).toBe("Hi Sara");
    expect(translate("en", "x.missing")).toBe("x.missing");
  });

  it("tn uses the .one form only when the catalog has one", () => {
    const dict: Record<string, string> = { "k.n": "{n} items", "k.n.one": "one item", "j.n": "{n} things" };
    const t = ((key: string, vars?: Record<string, string | number>) =>
      (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, v: string) => String(vars?.[v] ?? `{${v}}`))) as TFunction;
    expect(tn(t, "k.n", 1)).toBe("one item");
    expect(tn(t, "k.n", 3)).toBe("3 items");
    expect(tn(t, "j.n", 1)).toBe("1 things");
  });
});
