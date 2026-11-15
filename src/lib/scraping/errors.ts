/** Error controlado de la lectura de perfiles y vídeos (Apify o Chartex), con un código para elegir el mensaje. */
export class ScrapeError extends Error {
  constructor(message: string, public readonly code: "no_token" | "actor_failed" | "no_data" | "bad_handle" | "unsupported" | "pending") {
    super(message);
  }
}
