import { describe, expect, it } from "vitest";
import { deciderName, deciderOf } from "./decided-by";

const ctx = { creatorId: "c", me: "me", members: new Map<string, string | null>([["me", "Ana"], ["m2", "Luis"], ["m3", null]]) };

describe("deciderOf", () => {
  it("distingue al creador, a uno mismo, al equipo y a Ritmya", () => {
    expect(deciderOf(null, ctx)).toBeNull();
    expect(deciderOf("c", ctx)).toEqual({ kind: "creator" });
    expect(deciderOf("me", ctx)).toEqual({ kind: "me" });
    expect(deciderOf("m2", ctx)).toEqual({ kind: "member", name: "Luis" });
    expect(deciderOf("m3", ctx)).toEqual({ kind: "member", name: "alguien de tu equipo" });
    expect(deciderOf("admin", ctx)).toEqual({ kind: "ritmya" });
  });

  it("da el nombre para «por …»", () => {
    expect(deciderName(deciderOf("me", ctx))).toBe("ti");
    expect(deciderName(deciderOf("m2", ctx))).toBe("Luis");
    expect(deciderName(deciderOf("admin", ctx))).toBe("Ritmya");
    expect(deciderName(deciderOf("c", ctx))).toBeNull();
  });
});
