import { describe, expect, it } from "vitest";
import { deliverableEmail, hello, lowerStart, upperStart } from "@/lib/notify-text";

describe("avisos: saludo y mayúsculas", () => {
  it("nunca «Hola ,»", () => {
    expect(hello("Ana López", "la campaña ha terminado.")).toBe("Hola Ana, la campaña ha terminado.");
    expect(hello("", "la campaña ha terminado.")).toBe("Hola, la campaña ha terminado.");
    expect(hello(null, "x")).toBe("Hola, x");
  });
  it("tras el saludo, minúscula en palabras corrientes y nombres propios intactos", () => {
    expect(lowerStart("La bolsa de «X» se ha agotado.")).toBe("la bolsa de «X» se ha agotado.");
    expect(lowerStart("Ya se ha gastado el 80 %")).toBe("ya se ha gastado el 80 %");
    expect(lowerStart("Un creador ha aceptado")).toBe("un creador ha aceptado");
    expect(lowerStart("Viralizamos ha aprobado")).toBe("Viralizamos ha aprobado");
    expect(lowerStart("Lucía ha subido un vídeo")).toBe("Lucía ha subido un vídeo");
    expect(lowerStart("hemos preparado")).toBe("hemos preparado");
  });
  it("en el panel, primera letra en mayúscula", () => {
    expect(upperStart("hemos pausado la campaña")).toBe("Hemos pausado la campaña");
    expect(upperStart("")).toBe("");
  });
});

describe("deliverableEmail", () => {
  it("no escribe a cuentas anonimizadas ni vacías", () => {
    expect(deliverableEmail("baja-1@usuarios.viralizamos.invalid")).toBeNull();
    expect(deliverableEmail("BAJA-1@USUARIOS.VIRALIZAMOS.INVALID")).toBeNull();
    expect(deliverableEmail(null)).toBeNull();
    expect(deliverableEmail(" ")).toBeNull();
    expect(deliverableEmail("ana@test.es")).toBe("ana@test.es");
  });
});
