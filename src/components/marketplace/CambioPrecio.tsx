/**
 * Aviso de un cambio de precio programado (SPEC-PREC-001, D11, C11), igual en el catálogo y el
 * carrito. Las fechas "AAAA-MM-DD" son días de Argentina: no se interpretan con la zona del navegador.
 */
import { TrendingDown, TrendingUp } from "lucide-react";
import type { CambioPrecioDto } from "@/hooks/useMarketplace";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";

/** "2026-12-07" → "07/12". */
export const diaYMes = (fecha: string) => formatearDia(fecha).slice(0, 5);

/** "Sube el 07/12 a $10.800"; con una promoción aplicada, "El precio de lista sube el…". */
export function textoCambioPrecio({ fecha, precio, sube }: CambioPrecioDto, conPromocion = false): string {
  const verbo = sube ? "sube" : "baja";
  const inicio = conPromocion ? `El precio de lista ${verbo}` : verbo[0].toUpperCase() + verbo.slice(1);
  return `${inicio} el ${diaYMes(fecha)} a ${formatearPesos(precio)}`;
}

export function AvisoCambioPrecio({ cambio, conPromocion }: { cambio: CambioPrecioDto; conPromocion: boolean }) {
  const Icono = cambio.sube ? TrendingUp : TrendingDown;
  return (
    <p
      data-testid="aviso-cambio-precio"
      className={`mt-0.5 flex items-start gap-1 text-xs font-bold ${cambio.sube ? "text-amber-700" : "text-emerald-700"}`}
    >
      <Icono size={14} className="mt-px shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{textoCambioPrecio(cambio, conPromocion)}</span>
    </p>
  );
}
