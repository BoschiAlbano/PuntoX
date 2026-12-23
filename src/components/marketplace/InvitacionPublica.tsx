/**
 * Contenido de la página pública de una invitación (SPEC-PROV-003, D5, D15, R9).
 * Sin sesión y sin datos del cliente invitado: solo el nombre y el logo del
 * proveedor. Componente de presentación, sin hooks (lo usa un server component).
 */

export type DatosInvitacionPublica =
  | {
      estado: "vigente";
      nombre: string;
      logo: string | null;
      /** Link del login que vuelve a la aceptación. */
      urlEntrar: string;
      /** Link de WhatsApp al número comercial; `null` si no hay número (D15). */
      urlWhatsapp: string | null;
    }
  | { estado: "vencida" }
  | { estado: "limitado" };

const botonPrimario =
  "flex min-h-14 w-full items-center justify-center rounded-xl bg-landing-primary-container px-6 text-lg font-bold text-landing-on-primary shadow-sm transition-colors hover:bg-landing-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-landing-primary";
const botonSecundario =
  "flex min-h-14 w-full items-center justify-center rounded-xl border border-landing-outline-variant bg-landing-surface-lowest px-6 text-lg font-bold text-landing-on-surface shadow-sm transition-colors hover:bg-landing-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-landing-primary";

export function InvitacionPublica({ datos }: { datos: DatosInvitacionPublica }) {
  if (datos.estado === "limitado") {
    return (
      <main className="landing-page flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-2xl font-bold text-landing-on-surface">Demasiados pedidos</h1>
        <p className="text-base text-landing-on-surface-variant">Probá en un minuto.</p>
      </main>
    );
  }

  if (datos.estado === "vencida") {
    return (
      <main className="landing-page flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="text-2xl font-bold text-landing-on-surface">Invitación no disponible</h1>
        <p className="text-base text-landing-on-surface-variant">
          La invitación venció. Pedile una nueva a tu proveedor.
        </p>
      </main>
    );
  }

  return (
    <main className="landing-page flex min-h-dvh flex-col items-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-md flex-1 flex-col gap-6">
        <header className="flex flex-col items-center gap-3 pt-2 text-center">
          {datos.logo && (
            // La URL es de Supabase Storage: un <img> común alcanza
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={datos.logo}
              alt={`Logo de ${datos.nombre}`}
              className="h-20 w-20 rounded-2xl bg-landing-surface-lowest object-contain p-1"
            />
          )}
          <h1 className="text-2xl font-bold leading-8 tracking-tight text-landing-on-surface">
            {datos.nombre} te invita a comprarle por PuntoX
          </h1>
          <p className="text-base text-landing-on-surface-variant">
            Pedile a tu proveedor desde un solo lugar, con tus precios y tu cuenta corriente.
          </p>
        </header>

        <section aria-label="Cómo seguir" className="flex flex-col gap-3">
          <a href={datos.urlEntrar} className={botonPrimario}>
            Ya uso PuntoX: entrar
          </a>

          {datos.urlWhatsapp ? (
            <a
              href={datos.urlWhatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={botonSecundario}
            >
              Todavía no uso PuntoX
            </a>
          ) : (
            <p className="rounded-xl border border-landing-outline-variant bg-landing-surface-lowest px-4 py-3 text-center text-base text-landing-on-surface-variant">
              Pedile a tu proveedor que te ayude a darte de alta en PuntoX
            </p>
          )}
        </section>
      </div>

      <footer className="pt-8 text-sm text-landing-outline">Hecho con PuntoX</footer>
    </main>
  );
}
