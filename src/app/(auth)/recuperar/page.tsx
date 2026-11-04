import type { Metadata } from "next";
import { RecoverForm } from "./RecoverForm";

export const metadata: Metadata = { title: "Recuperar contraseña" };

/** "¿Has olvidado tu contraseña?": pide el email y envía un enlace para crear una nueva. */
export default function RecuperarPage() {
  return <RecoverForm />;
}
