"use client";

/**
 * Una promoción vigente de un proveedor (SPEC-PROV-013, D12), en el inicio del Marketplace y en su
 * página: marca, vigencia y algunos artículos con los dos precios. "Ver productos" abre el catálogo del
 * proveedor con el filtro "En promoción".
 */
import Link from "next/link";
import { Button } from "@heroui/react";
import { Package } from "lucide-react";
import type { PromocionTiendaDto } from "@/hooks/useMarketplace";
import { MarcaPromo, PrecioTachado, RotuloPrecioPromo, textoHasta } from "./PrecioPromocion";
import { formatearPrecio, nombreUnidadVenta } from "./TarjetaCatalogo";

interface Props {
  promocion: PromocionTiendaDto;
  /** Cuántos artículos de la muestra se ven. */
  maxArticulos?: number;
}

export function TarjetaPromocion({ promocion, maxArticulos = 4 }: Props) {
  const { proveedor, cantidadArticulos } = promocion;
  return (
    <article
      data-testid="tarjeta-promocion"
      className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-extrabold text-slate-800">{promocion.nombre}</h3>
          <p className="break-words text-xs text-slate-500">{proveedor.nombre}</p>
        </div>
        <MarcaPromo porcentaje={promocion.porcentaje} />
      </div>

      <p className="text-xs font-medium text-slate-600">
        {textoHasta(promocion.fechaHasta)} · {cantidadArticulos}{" "}
        {cantidadArticulos === 1 ? "producto" : "productos"}
      </p>

      <ul aria-label={`Productos de ${promocion.nombre}`} className="flex flex-col gap-2">
        {promocion.articulos.slice(0, maxArticulos).map((a) => (
          <li key={a.publicacionId} className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50">
              {a.foto ? (
                // La URL es de Supabase Storage: un <img> común alcanza
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.foto} alt="" loading="lazy" className="h-full w-full object-contain" />
              ) : (
                <Package size={20} className="text-slate-300" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 break-words text-xs font-bold text-slate-800">{a.descripcion}</p>
              <p className="text-xs text-slate-500">{nombreUnidadVenta(a.unidadVenta)}</p>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <PrecioTachado>{formatearPrecio(a.precio)}</PrecioTachado>
                <span className="relative text-sm font-extrabold text-[#0066FF]">
                  <RotuloPrecioPromo />
                  {formatearPrecio(a.precioPromocion)}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ul>

      <Button
        as={Link}
        href={`/compras/marketplace/productos?proveedor=${proveedor.id}&enPromocion=true`}
        size="sm"
        variant="flat"
        color="primary"
        className="mt-auto"
        aria-label={`Ver productos en promoción de ${proveedor.nombre}`}
      >
        Ver productos
      </Button>
    </article>
  );
}
