"use client";
import { useId, useState, useTransition } from "react";
import { saveBirthDate } from "./actions";

/** Último día de nacimiento con 18 años cumplidos: el selector no ofrece fechas de menores (el servidor lo comprueba). */
const MAX_BIRTH = (() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 18);
  return d.toISOString().slice(0, 10);
})();

export function BirthDateForm() {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-5 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveBirthDate(value);
          // Navegación completa: el panel vuelve a leer la ficha con la fecha ya guardada.
          if (r.ok) window.location.replace("/app/creador");
          else setError(r.error ?? "No se ha podido guardar.");
        });
      }}
    >
      <div>
        <label className="mb-1.5 block text-sm font-semibold" htmlFor={`${id}-birth`}>Fecha de nacimiento</label>
        <input id={`${id}-birth`} type="date" className="vz-auth-input" value={value} onChange={(e) => setValue(e.target.value)} min="1900-01-01" max={MAX_BIRTH} autoComplete="bday" required aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
      </div>
      {error && (
        <p id={`${id}-err`} role="alert" className="text-sm text-[#ff9a86]">
          {error}
        </p>
      )}
      <button className="vz-auth-primary" disabled={pending || !value}>
        {pending ? "Guardando…" : "Guardar y continuar"}
      </button>
    </form>
  );
}
