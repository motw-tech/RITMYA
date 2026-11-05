"use client";
import { startTransition, type FormEvent } from "react";

/**
 * React 19 vacía un formulario no controlado cada vez que se envía con `action={fn}`, aunque la acción devuelva un
 * error: quien escribió un brief largo lo pierde por una fecha mal puesta. Con este `onSubmit` el formulario se
 * envía igual (misma acción de useActionState, mismo `pending`) pero sin el reinicio: lo escrito se queda.
 * Incluye el botón pulsado (name/value) en los datos, como el envío nativo.
 */
export function keepOnSubmit(action: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const fd = new FormData(e.currentTarget, submitter ?? undefined);
    startTransition(() => action(fd));
  };
}
