/**
 * Página pública de un comprobante compartido: /c/[token] (SPEC-COMP-002, D6).
 *
 * Es un componente de servidor, sin sesión y sin el menú de PuntoX. Pensada
 * primero para el celular. Muestra solo lo que ya está en el comprobante y un
 * botón para bajar el PDF. El comercio sale del link (R1); un link que no se
 * puede usar muestra siempre lo mismo (R3, `not-found.tsx`); cada apertura
 * suma un acceso (R6) y el límite por IP es el mismo que el del PDF (R5).
 */
import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { AppErrorClass } from "@/lib/errors/types";
import {
  LIMITES_PUBLICO,
  consumirLimite,
  ipDelCliente,
} from "@/lib/rateLimit";
import {
  buscarEnlacePorToken,
  registrarAcceso,
} from "@/lib/comprobantes/enlaces";
import {
  armarRepresentacion,
  type RepresentacionComprobante,
} from "@/lib/comprobantes/representacion";

// La página lee headers y la base: nunca se cachea ni se genera de antemano
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Props = { params: Promise<{ token: string }> };

/** Lo que resuelve un pedido: se comparte entre la metadata y la página. */
type Carga =
  | { estado: "limitado" }
  | { estado: "noDisponible" }
  | {
      estado: "ok";
      enlaceId: bigint;
      representacion: RepresentacionComprobante;
    };

/** "FACTURA" → "Factura", "NOTA DE CRÉDITO" → "Nota de crédito". */
function capitalizar(texto: string): string {
  const minuscula = texto.toLowerCase();
  return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
}

/** "Factura B", "Nota de crédito A", "Presupuesto". */
function tipoYLetra(r: Pick<RepresentacionComprobante, "tipo" | "letra">): string {
  return [capitalizar(r.tipo), r.letra].filter(Boolean).join(" ");
}

/** Nombre de fantasía o, si no hay, razón social (de la foto del comprobante). */
function nombreComercio(r: RepresentacionComprobante): string {
  const { nombreFantasia, razonSocial } = r.datos.emisor;
  return nombreFantasia?.trim() || razonSocial;
}

/** "Consumidor Final" si no hay receptor o no tiene nombre. */
function nombreCliente(r: RepresentacionComprobante): string {
  const receptor = r.datos.receptor;
  const nombre = receptor
    ? `${receptor.nombre} ${receptor.apellido}`.trim()
    : "";
  return nombre || "Consumidor Final";
}

/** "2026-12-03" → "03/12/2026". */
function formatearFecha(dia: string): string {
  const [anio, mes, d] = dia.split("-");
  return anio && mes && d ? `${d}/${mes}/${anio}` : dia;
}

/** 1234.5 → "$ 1.234,50" (siempre con punto de miles, también en 4 cifras). */
function formatearImporte(valor: number): string {
  const [entero, decimal] = Math.abs(valor).toFixed(2).split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${valor < 0 ? "-" : ""}$ ${miles},${decimal}`;
}

/** Los prefetch (de Next o del navegador) no cuentan como apertura (R6). */
function esPrefetch(h: Headers): boolean {
  return (
    h.get("next-router-prefetch") !== null ||
    /prefetch/i.test(h.get("purpose") ?? "") ||
    /prefetch/i.test(h.get("sec-purpose") ?? "")
  );
}

/**
 * Límite por IP, resolución del link y armado de la representación. Con
 * `cache` corre una sola vez por pedido aunque la usen `generateMetadata` y la
 * página: así el límite consume un solo cupo y no se lee la base dos veces.
 */
const cargar = cache(async (token: string): Promise<Carga> => {
  const h = await headers();
  // `ipDelCliente` solo lee los headers: se reutiliza la misma regla que el PDF
  const ip = ipDelCliente({ headers: h } as unknown as NextRequest);
  const limite = await consumirLimite(LIMITES_PUBLICO.comprobante, ip);
  if (!limite.ok) return { estado: "limitado" };

  const enlace = await buscarEnlacePorToken(token);
  if (!enlace) return { estado: "noDisponible" };

  // El comercio es el del link, nunca otro (R1)
  try {
    const representacion = await armarRepresentacion(
      enlace.comprobanteId,
      enlace.tenantId,
    );
    return { estado: "ok", enlaceId: enlace.enlaceId, representacion };
  } catch (error) {
    // Un comprobante que ya no se puede representar tampoco se distingue (R3)
    if (error instanceof AppErrorClass && error.statusCode === 404) {
      return { estado: "noDisponible" };
    }
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const carga = await cargar(token);
  const robots = { index: false, follow: false };

  if (carga.estado !== "ok") {
    return { title: { absolute: "Comprobante — Punto X" }, robots };
  }
  const r = carga.representacion;
  return {
    title: {
      absolute: `${tipoYLetra(r)} ${r.numeroCompleto} — ${nombreComercio(r)}`,
    },
    robots,
  };
}

export default async function PaginaComprobante({ params }: Props) {
  const { token } = await params;
  const carga = await cargar(token);

  if (carga.estado === "noDisponible") notFound();
  if (carga.estado === "limitado") return <PantallaLimite />;

  // Solo cuenta al renderizar la página, no en prefetch; si falla, no se rompe (R6)
  if (!esPrefetch(await headers())) {
    try {
      await registrarAcceso(carga.enlaceId);
    } catch (error) {
      console.error("No se pudo registrar el acceso al link del comprobante", error);
    }
  }

  const r = carga.representacion;
  const comercio = nombreComercio(r);

  return (
    <main className="landing-page flex min-h-dvh flex-col items-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-md flex-1 flex-col gap-5">
        <header className="flex flex-col items-center gap-3 pt-2 text-center">
          {r.logo && (
            // La URL es de Supabase Storage: un <img> común alcanza
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={r.logo}
              alt={`Logo de ${comercio}`}
              className="h-20 w-20 rounded-2xl bg-landing-surface-lowest object-contain p-1"
            />
          )}
          <h1 className="text-2xl font-bold leading-8 tracking-tight text-landing-on-surface">
            {comercio}
          </h1>
        </header>

        <section
          aria-label="Comprobante"
          className="rounded-2xl border border-landing-outline-variant bg-landing-surface-lowest p-5 shadow-sm"
        >
          <p className="text-sm font-semibold uppercase tracking-wide text-landing-primary">
            {tipoYLetra(r)}
          </p>
          <p className="tabular-nums mt-1 text-2xl font-bold tracking-tight text-landing-on-surface">
            {r.numeroCompleto}
          </p>
          {r.referencia && (
            // Devolución: qué comprobante corrige. Recibo: qué paga
            <p className="mt-1 text-sm text-landing-on-surface-variant">
              {r.referencia}
            </p>
          )}

          <dl className="mt-5 flex flex-col gap-3 text-base">
            <Dato etiqueta="Fecha" valor={formatearFecha(r.fecha)} />
            <Dato etiqueta="Cliente" valor={nombreCliente(r)} />
            {r.medios?.map((m, i) => (
              <Dato key={i} etiqueta={m.medio} valor={formatearImporte(m.monto)} />
            ))}
          </dl>

          <div className="mt-5 flex items-baseline justify-between gap-3 border-t border-landing-outline-variant pt-4">
            <span className="text-base text-landing-on-surface-variant">Total</span>
            <span className="tabular-nums text-3xl font-extrabold tracking-tight text-landing-on-surface">
              {formatearImporte(r.totales.total)}
            </span>
          </div>

          <EstadoArca representacion={r} />
        </section>

        <a
          href={`/api/publico/comprobantes/${encodeURIComponent(token)}/pdf`}
          className="flex min-h-14 w-full items-center justify-center rounded-xl bg-landing-primary-container px-6 text-lg font-bold text-landing-on-primary shadow-sm transition-colors hover:bg-landing-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-landing-primary"
        >
          Descargar PDF
        </a>
      </div>

      <footer className="pt-8 text-sm text-landing-outline">
        Hecho con PuntoX
      </footer>
    </main>
  );
}

/** Una fila "Etiqueta — valor". */
function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-landing-on-surface-variant">{etiqueta}</dt>
      <dd className="text-right font-medium text-landing-on-surface">{valor}</dd>
    </div>
  );
}

/** Estado fiscal: autorizada por ARCA con su CAE, o la leyenda de "no válido". */
function EstadoArca({ representacion }: { representacion: RepresentacionComprobante }) {
  const { arca, leyendaNoValida } = representacion;

  if (arca) {
    return (
      <p className="mt-4 rounded-xl bg-landing-success-container px-3 py-2 text-sm font-medium text-landing-success">
        Autorizada por ARCA · CAE {arca.cae}
      </p>
    );
  }
  if (leyendaNoValida) {
    return (
      <p className="mt-4 rounded-xl bg-orange-50 px-3 py-2 text-sm font-medium text-landing-warning">
        {leyendaNoValida}
      </p>
    );
  }
  return null;
}

/** Pasado el límite por IP (R5). Una página no puede fijar el estado 429. */
function PantallaLimite() {
  return (
    <main className="landing-page flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
      <h1 className="text-2xl font-bold text-landing-on-surface">
        Demasiados pedidos
      </h1>
      <p className="text-base text-landing-on-surface-variant">
        Probá en un minuto.
      </p>
    </main>
  );
}
