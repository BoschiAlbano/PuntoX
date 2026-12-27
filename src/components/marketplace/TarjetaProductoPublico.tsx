"use client";

/**
 * Tarjeta de un producto de un proveedor del que la tienda todavía no es cliente (SPEC-PROV-011,
 * D12, R3). Es de solo lectura: sin cantidad ni carrito. Nunca muestra un precio propio: solo el
 * "Precio de referencia" si el proveedor lo publica. Si oculta sus precios, "Pedí ser cliente para ver
 * precios"; si los muestra pero no cargó el de este producto, "Precio no disponible" (D7).
 * SPEC-PROV-013 (D2): "En promoción" y, solo junto al de referencia, el precio con la promoción.
 */
import Link from "next/link";
import { Button } from "@heroui/react";
import { Package, UserPlus } from "lucide-react";
import { BotonAvisame } from "./BotonAvisame";
import { MarcaPromo, PrecioTachado, RotuloPrecioPromo } from "./PrecioPromocion";
import { formatearPrecio, nombreUnidadVenta } from "./TarjetaCatalogo";
import type { ItemGeneralNoClienteDto } from "./useCatalogoGeneral";

interface Props {
  item: ItemGeneralNoClienteDto;
  /**
   * Sin definir: la acción lleva a la página del proveedor (catálogo general). En esa página se pasa
   * la función que abre la solicitud, o `null` para no ofrecerla.
   */
  onSolicitar?: (() => void) | null;
}

export function TarjetaProductoPublico({ item, onSolicitar }: Props) {
  const disponible = item.stock.tipo === "DISPONIBLE";
  return (
    <article
      data-testid="tarjeta-producto-publico"
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex aspect-[4/3] w-full items-center justify-center bg-slate-50">
        {item.foto ? (
          // La URL es de Supabase Storage: un <img> común alcanza
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.foto}
            alt={item.descripcion}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        ) : (
          <Package size={40} className="text-slate-300" aria-label="Sin foto" role="img" />
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <h3 className="line-clamp-2 break-words text-sm font-extrabold text-slate-800">
            {item.descripcion}
          </h3>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {item.marca}
            {item.marca ? " · " : ""}
            {item.proveedor.nombre}
          </p>
          {item.categoria && (
            <p className="truncate text-xs text-slate-400">{item.categoria.nombre}</p>
          )}
        </div>

        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {nombreUnidadVenta(item.unidadVenta)}
        </p>

        {item.enPromocion && (
          <p>
            <MarcaPromo texto="En promoción" />
          </p>
        )}

        {item.precioReferencia !== undefined ? (
          <div data-testid="precio-referencia">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Precio de referencia
            </p>
            {item.precioPromocion !== undefined && (
              <p>
                <PrecioTachado>{formatearPrecio(item.precioReferencia)}</PrecioTachado>
              </p>
            )}
            <p className="relative text-base font-extrabold text-slate-700">
              {item.precioPromocion !== undefined && <RotuloPrecioPromo />}
              {formatearPrecio(item.precioPromocion ?? item.precioReferencia)}
            </p>
          </div>
        ) : (
          <p data-testid="sin-precio" className="text-xs font-medium text-slate-600">
            {item.motivoSinReferencia === "OCULTOS"
              ? "Pedí ser cliente para ver precios"
              : "Precio no disponible"}
          </p>
        )}

        <p
          data-testid="stock-producto-publico"
          className={`mt-auto pt-1 text-xs font-bold ${disponible ? "text-emerald-600" : "text-rose-600"}`}
        >
          {disponible ? "Disponible" : "Sin stock"}
        </p>
        {!disponible && <BotonAvisame publicacionId={item.publicacionId} descripcion={item.descripcion} />}

        {onSolicitar !== null && (
        <Button
          {...(onSolicitar
            ? { onPress: onSolicitar }
            : { as: Link, href: `/compras/marketplace/proveedores/${item.proveedor.id}?desde=catalogo` })}
          size="sm"
          color="primary"
          variant="flat"
          startContent={<UserPlus size={14} aria-hidden />}
          aria-label={`Solicitar ser cliente de ${item.proveedor.nombre}`}
        >
          Solicitar ser cliente
        </Button>
        )}
      </div>
    </article>
  );
}
