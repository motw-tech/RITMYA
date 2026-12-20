import { describe, expect, it } from "vitest";
import { signupCodeOf } from "@/lib/signup-codes";

describe("códigos de tipo de alta (bloque 6a)", () => {
  it("RitmyaMacro y RitmyaMusica, sin importar mayúsculas ni espacios", () => {
    expect(signupCodeOf("RitmyaMacro")).toBe("macro");
    expect(signupCodeOf(" ritmyamusica ")).toBe("music");
  });
  it("cualquier otro código es de invitación", () => {
    expect(signupCodeOf("ana2026")).toBeNull();
    expect(signupCodeOf("")).toBeNull();
    expect(signupCodeOf(null)).toBeNull();
  });
});
