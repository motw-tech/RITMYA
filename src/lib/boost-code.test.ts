import { describe, expect, it } from "vitest";
import { boostRequestProblem, boostState, cleanBoostCode } from "./boost-code";

describe("boost code", () => {
  it("estado según lo pedido y lo enviado", () => {
    expect(boostState({})).toBe("none");
    expect(boostState({ boost_requested_at: "2026-11-24T10:00:00Z" })).toBe("requested");
    expect(boostState({ boost_requested_at: "2026-11-24T10:00:00Z", boost_code: "#abc123" })).toBe("sent");
  });

  it("solo se pide en vídeos aprobados y una vez", () => {
    expect(boostRequestProblem({ status: "approved" })).toBeNull();
    expect(boostRequestProblem({ status: "submitted" })).toMatch(/aprobado/);
    expect(boostRequestProblem({ status: "approved", boost_requested_at: "x" })).toMatch(/Ya/);
  });

  it("limpia el código pegado", () => {
    expect(cleanBoostCode("  #zP3kAbC9xY==  ")).toEqual({ code: "#zP3kAbC9xY==" });
    expect(cleanBoostCode("Usa este código: #zP3kAbC9xY en TikTok")).toEqual({ code: "#zP3kAbC9xY" });
    expect(cleanBoostCode("abcd1234")).toEqual({ code: "abcd1234" });
    expect(cleanBoostCode("")).toHaveProperty("error");
    expect(cleanBoostCode("ab")).toHaveProperty("error");
    expect(cleanBoostCode("hola que tal")).toHaveProperty("error");
  });
});
