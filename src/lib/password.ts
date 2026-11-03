/** Política de contraseñas: mínimo 8, una mayúscula, un número y un símbolo. Cliente y servidor. */
export const PASSWORD_RULES = [
  { key: "len", label: "Mínimo 8 caracteres", test: (p: string) => p.length >= 8 },
  { key: "upper", label: "Una mayúscula", test: (p: string) => /[A-ZÁÉÍÓÚÑ]/.test(p) },
  { key: "digit", label: "Un número", test: (p: string) => /\d/.test(p) },
  { key: "symbol", label: "Un símbolo (!, @, #, …)", test: (p: string) => /[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ]/.test(p) },
];
export const passwordOk = (p: string) => PASSWORD_RULES.every((r) => r.test(p));
export const passwordError = (p: string) => PASSWORD_RULES.filter((r) => !r.test(p)).map((r) => r.label).join(", ");
