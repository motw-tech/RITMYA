"use client";
import { useState } from "react";
import { PASSWORD_RULES, passwordTooLong } from "@/lib/password";

/** Piezas comunes de las tarjetas de acceso (mismo aspecto que /entrar y /registro). La clase de la tarjeta está en ./card. */

/** Error (role="alert": se anuncia en el acto) o aviso (role="status") para lectores de pantalla. */
export function FormMessage({ id, error, info }: { id?: string; error?: string; info?: string }) {
  return (
    <>
      {error && (
        <p id={id} role="alert" className="au-msg-err rounded-lg bg-[#ff5a36]/15 px-3 py-2 text-sm text-[#ff9a86]">
          {error}
        </p>
      )}
      {info && (
        <p role="status" className="au-msg-info rounded-lg bg-[#9be37a]/10 px-3 py-2 text-sm text-[#b5ee9b]">
          {info}
        </p>
      )}
    </>
  );
}

/** Campo de contraseña con botón de mostrar/ocultar. */
export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete,
  describedBy,
  invalid,
  autoFocus,
  inputRef,
  placeholder,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: "current-password" | "new-password";
  describedBy?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          className="vz-auth-input !pr-20"
          id={id}
          name={name}
          type={show ? "text" : "password"}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoFocus={autoFocus}
          maxLength={200}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="au-pw-toggle absolute inset-y-0 right-1.5 my-auto h-9 rounded-md px-2 text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white"
          aria-pressed={show}
          aria-controls={id}
          onClick={() => setShow((v) => !v)}
        >
          {show ? "Ocultar" : "Mostrar"}
        </button>
      </div>
    </div>
  );
}

/** Reglas de la contraseña marcadas en vivo (con texto para lectores de pantalla, no solo ✓/○). */
export function PasswordRulesList({ id, value }: { id: string; value: string }) {
  const tooLong = passwordTooLong(value);
  return (
    <ul id={id} className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.key} className={ok ? "au-ok text-[#9be37a]" : "au-muted text-white/65"}>
            <span aria-hidden>{ok ? "✓" : "○"}</span> {r.label}
            <span className="sr-only">{ok ? " (cumplido)" : " (pendiente)"}</span>
          </li>
        );
      })}
      {tooLong && <li className="au-err col-span-2 text-[#ff9a86]">Máximo 72 caracteres</li>}
    </ul>
  );
}
