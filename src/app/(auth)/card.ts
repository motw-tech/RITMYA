/**
 * Tarjeta de las pantallas de acceso. En móvil el fondo es opaco para que las tarjetas flotantes
 * no se transparenten detrás de los textos; desde sm, el mismo cristal oscuro de siempre.
 * En la web clara (.vz-auth-paper, auth-theme.css) `au-sheet` la convierte en una columna sin tarjeta sobre el fondo Papel.
 */
export const CARD = "vz-auth-card au-sheet w-full max-w-sm rounded-2xl border border-white/10 bg-[#141416] p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)] sm:bg-[#141416]/95 sm:p-7 sm:backdrop-blur";
