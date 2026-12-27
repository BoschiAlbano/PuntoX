/**
 * Cómo se muestra una promoción en la tienda (SPEC-PROV-013, D12), igual en las tarjetas, las novedades
 * y la página de promociones. El lector de pantalla no anuncia el tachado: los dos precios llevan su
 * nombre en un texto oculto.
 */
import type { ReactNode } from "react";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import { textoCantidad } from "@/lib/stock/cantidad";

/** "Hasta el 13/12". "AAAA-MM-DD" es un día de Argentina: no pasa por `Date`. */
export const textoHasta = (fechaHasta: string) => `Hasta el ${formatearDia(fechaHasta).slice(0, 5)}`;

/** "Llevando 6: -10 %". */
export const textoPromoCantidad = (promo: { cantidad: number; porcentaje: number }) =>
  `Llevando ${textoCantidad(promo.cantidad)}: -${textoCantidad(promo.porcentaje)} %`;

/** "-20 %"; sin porcentaje (precio especial), "Promo". */
export function MarcaPromo({ porcentaje, texto = "Promo" }: { porcentaje?: number | null; texto?: string }) {
  return (
    <span
      data-testid="marca-promo"
      className="inline-block whitespace-nowrap rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-xs font-extrabold text-orange-700"
    >
      {porcentaje ? (
        <>
          <span className="sr-only">Promo </span>-{textoCantidad(porcentaje)} %
        </>
      ) : (
        texto
      )}
    </span>
  );
}

/** El precio de lista tachado. */
export function PrecioTachado({ children }: { children: ReactNode }) {
  return (
    <span className="relative text-xs font-normal text-slate-500">
      <span className="sr-only">Precio de lista: </span>
      <del>{children}</del>
    </span>
  );
}

/** Nombre oculto del precio que se paga; va delante del importe. */
export const RotuloPrecioPromo = () => <span className="sr-only">Precio con promoción: </span>;
