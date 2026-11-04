/** Límites del formulario de contacto: los mismos en el navegador (minLength/maxLength) y en el servidor (zod). */
export const CONTACT_LIMITS = { name: [2, 120], email: [3, 200], message: [10, 3000] } as const;
