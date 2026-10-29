import type { Metadata } from "next";
import { Container, Hero } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Legal",
  description: "Aviso legal, privacidad, cookies y términos de Viralizamos.",
};

/*
  TEXTOS PROVISIONALES. Antes de lanzar, sustituir [corchetes] por los datos reales
  y revisar con un asesor. Las secciones tienen ancla (#privacidad, #cookies, #terminos).
*/
export default function LegalPage() {
  return (
    <>
      <Hero eyebrow="Legal" title="Aviso legal, privacidad y términos." />
      <Container className="prose-sm max-w-3xl py-12 text-muted [&_h2]:mt-10 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
        <h2 id="aviso">Aviso legal</h2>
        <p>Titular del sitio: [razón social], NIF [NIF], domicilio en [dirección], Barcelona. Email: hola@viralizamos.es. Inscrita en el Registro Mercantil de [ciudad], tomo [ ], folio [ ], hoja [ ].</p>

        <h2 id="privacidad">Política de privacidad</h2>
        <p>Responsable: [razón social]. Finalidades: gestionar tu cuenta y tu participación en campañas, calcular tu precio sugerido a partir de métricas públicas de tus perfiles, procesar pagos y responder a tus consultas. Base jurídica: ejecución del contrato y, para comunicaciones comerciales, tu consentimiento.</p>
        <p>Destinatarios: proveedores de alojamiento y base de datos (Supabase, UE), lectura de métricas públicas (Apify), envío de email y entidades de pago, todos con datos en la UE o con cláusulas tipo. Conservación: mientras tengas cuenta y, después, los plazos legales. Derechos: acceso, rectificación, supresión, oposición, limitación y portabilidad escribiendo a hola@viralizamos.es; también puedes reclamar ante la AEPD.</p>
        <p>Métricas públicas: para sugerirte un precio leemos datos públicos de tu perfil (seguidores, views de tus vídeos recientes). Puedes pedir que dejemos de hacerlo en cualquier momento desde Ajustes.</p>

        <h2 id="cookies">Política de cookies</h2>
        <p>Usamos cookies técnicas imprescindibles para mantener tu sesión. Solo si lo aceptas en el banner, usamos analítica anónima sin identificarte. Puedes cambiar tu elección borrando las cookies del navegador.</p>

        <h2 id="terminos">Términos para creadores</h2>
        <ul>
          <li>Fijas tu precio por vídeo y cobras ese precio cuando el vídeo publicado queda verificado; el pago se emite en 48 horas laborables.</li>
          <li>Subes un borrador antes de publicar. El artista puede pedir una ronda de cambios. Si el borrador cumple el brief y aun así se rechaza, cobras el 50 %.</li>
          <li>El vídeo debe seguir publicado 30 días. Si lo retiras antes, pierdes el bonus y podemos suspender tu cuenta.</li>
          <li>El bonus se calcula el día 30 según tu objetivo, fijado al confirmar la campaña.</li>
          <li>Eres responsable de tus obligaciones fiscales; la plataforma genera la documentación de cada pago.</li>
        </ul>

        <h2 id="terminos-artistas">Términos para artistas y sellos</h2>
        <ul>
          <li>El presupuesto se abona al publicar la campaña. Viralizamos retiene su comisión y reparte el resto en precios fijos y bolsa de bonus.</li>
          <li>Confirmar a un creador en la shortlist compromete el pago de su precio. Dispones de 48 horas para aprobar cada borrador; si no respondes, se da por aprobado.</li>
          <li>Cancelación antes de la shortlist: devolución menos 50 € de gestión. Después de confirmar creadores: se abona el 50 % de cada confirmado.</li>
          <li>El bonus no utilizado queda como saldo en tu cuenta para futuras campañas.</li>
          <li>Garantizas que tienes los derechos de la canción que promocionas.</li>
        </ul>
      </Container>
    </>
  );
}
