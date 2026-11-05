import { describe, expect, it } from "vitest";
import { passwordMessage, passwordOk } from "./password";

describe("política de contraseñas = la de Supabase (solo cuentan los caracteres ASCII)", () => {
  it("acepta mayúscula, minúscula, número y símbolo ASCII", () => {
    expect(passwordOk("Abcdefg1!")).toBe(true);
    expect(passwordOk("abcdefg1\\X")).toBe(true);
  });
  it("una Ñ, una tilde o un ¿ no cuentan", () => {
    expect(passwordOk("Ñandúes1!")).toBe(false);
    expect(passwordOk("ÁRBOLES1!")).toBe(false);
    expect(passwordOk("Abcdefg1¿")).toBe(false);
    expect(passwordMessage("Abcdefg1¿")).toBe("La contraseña necesita: un símbolo (!, @, #, …).");
    expect(passwordMessage("abcdefg1!")).toBe("La contraseña necesita: una mayúscula (A-Z).");
  });
});
