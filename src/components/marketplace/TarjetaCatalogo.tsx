"use client";

/**
 * Tarjeta de un artículo publicado, como la ve la tienda (SPEC-PROV-004, §5.4).
 * No pide datos: con `onAgregar` suma la cantidad (de a múltiplo, desde el mínimo) y el
 * botón "Agregar" al carrito (SPEC-PROV-005, D3, D4); sin `onAgregar` es de solo lectura,
 * como la usa la vista previa del proveedor al editar una publicación.
 */
import { useState } from "react";
import { Button } from "@heroui/react";
import { Package, ShoppingCart } from "lucide-react";
import type { ItemCatalogoDto, TipoStockCatalogo } from "@/hooks/useMarketplace";
import { precioPorUnidad, precioSinIva } from "@/lib/marketplace/importes";
import { pluralUnidad } from "@/lib/marketplace/stock";
import { textoCantidad } from "@/lib/stock/cantidad";
import { BotonAvisame } from "./BotonAvisame";
import { AvisoCambioPrecio } from "./CambioPrecio";
import { ControlCantidad, cantidadValida } from "./carrito/ControlCantidad";
import { cantidadAjustada } from "./pedidos/repetirPedido";
import { MarcaPromo, PrecioTachado, RotuloPrecioPromo, textoHasta, textoPromoCantidad } from "./PrecioPromocion";

/** Lo que necesita la tarjeta de un `ItemCatalogoDto` (la vista previa puede no tener todo). */
export type ItemTarjetaCatalogo = Pick<
  ItemCatalogoDto,
  | "descripcion"
  | "foto"
  | "marca"
  | "unidadVenta"
  | "cantidadMinima"
  | "multiploVenta"
  | "precio"
  | "precioPorUnidad"
  | "precioSinIva"
  | "stock"
> &
  Partial<Pick<ItemCatalogoDto, "publicacionId" | "alicuotaIva" | "promocion" | "promoCantidad" | "cambioPrecio">> & {
    proveedor?: ItemCatalogoDto["proveedor"] | null;
  };

interface Props {
  item: ItemTarjetaCatalogo;
  /** Muestra el nombre del proveedor (por defecto sí; se oculta en la página del proveedor). */
  mostrarProveedor?: boolean;
  /** Agrega esa cantidad al carrito. Sin esto, la tarjeta no tiene cantidad ni botón. */
  onAgregar?: (cantidad: number) => void;
  /** Cuánto de este artículo hay ya en el carrito (en unidades de venta). */
  enCarrito?: number;
}

/** "$14.400" (sin decimales si el importe es entero, con dos si no). */
export function formatearPrecio(valor: number): string {
  const entero = Number.isInteger(valor);
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: entero ? 0 : 2,
    maximumFractionDigits: entero ? 0 : 2,
  })
    .format(valor)
    .replace(/\s/g, "");
}

/** "Caja x 12"; con una sola unidad, solo el nombre ("Unidad"). */
export function nombreUnidadVenta(unidadVenta: { nombre: string; unidades: number }): string {
  return unidadVenta.unidades > 1
    ? `${unidadVenta.nombre} x ${unidadVenta.unidades}`
    : unidadVenta.nombre;
}

const COLOR_STOCK: Record<TipoStockCatalogo, string> = {
  DISPONIBLE: "text-emerald-600",
  POCAS: "text-amber-600",
  SIN_STOCK: "text-rose-600",
};

export function TarjetaCatalogo({ item, mostrarProveedor = true, onAgregar, enCarrito = 0 }: Props) {
  const { unidadVenta, promocion, promoCantidad = [] } = item;
  // Con promoción, el precio por unidad y sin IVA son los del precio que se paga, no los de lista
  const porUnidadFinal = promocion ? precioPorUnidad(promocion.precio, unidadVenta.unidades) : item.precioPorUnidad;
  const sinIvaFinal =
    promocion && item.precioSinIva != null
      ? item.alicuotaIva === undefined
        ? null
        : precioSinIva(promocion.precio, item.alicuotaIva)
      : item.precioSinIva;
  const nombreCaja = unidadVenta.nombre.trim().toLowerCase();
  const porUnidad = unidadVenta.unidades > 1;

  // Solo en la tienda (con `onAgregar`): la vista previa del proveedor no pide avisos
  const avisable = onAgregar && item.stock.tipo === "SIN_STOCK" ? item.publicacionId : undefined;

  // La cantidad arranca en la primera válida: el mínimo, ajustado al múltiplo
  const [cantidad, setCantidad] = useState(() =>
    cantidadAjustada(1, item.cantidadMinima, item.multiploVenta),
  );
  const valida = cantidadValida(cantidad, item.cantidadMinima, item.multiploVenta);

  return (
    <article
      data-testid="tarjeta-catalogo"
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
          {(item.marca || (mostrarProveedor && item.proveedor)) && (
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {item.marca}
              {item.marca && mostrarProveedor && item.proveedor ? " · " : ""}
              {mostrarProveedor && item.proveedor ? item.proveedor.nombre : ""}
            </p>
          )}
        </div>

        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
          {nombreUnidadVenta(unidadVenta)}
        </p>

        <div>
          {promocion && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <PrecioTachado>{formatearPrecio(item.precio)}</PrecioTachado>
              <MarcaPromo porcentaje={promocion.porcentaje} />
            </p>
          )}
          <p className="relative text-lg font-extrabold text-[#0066FF]">
            {promocion && <RotuloPrecioPromo />}
            {formatearPrecio(promocion?.precio ?? item.precio)} la {nombreCaja}
          </p>
          {porUnidad && (
            <p className="text-xs text-slate-500">
              ({formatearPrecio(porUnidadFinal)} por unidad)
            </p>
          )}
          {sinIvaFinal !== null && sinIvaFinal !== undefined && (
            <p className="text-xs font-medium text-slate-600">
              Sin IVA: {formatearPrecio(sinIvaFinal)}
            </p>
          )}
          {promocion && (
            <p data-testid="vigencia-promo" className="text-xs font-medium text-slate-600">
              {textoHasta(promocion.fechaHasta)}
              {promocion.maximoPorPedido !== null &&
                ` · Máx. ${textoCantidad(promocion.maximoPorPedido)} por pedido`}
            </p>
          )}
          {promoCantidad.map((p) => (
            <p key={p.cantidad} data-testid="promo-cantidad" className="text-xs font-bold text-orange-700">
              {textoPromoCantidad(p)}
            </p>
          ))}
          {item.cambioPrecio && <AvisoCambioPrecio cambio={item.cambioPrecio} conPromocion={!!promocion} />}
        </div>

        {(item.cantidadMinima > 1 || item.multiploVenta > 1) && (
          <p className="text-xs text-slate-500">
            {item.cantidadMinima > 1 &&
              `Mínimo ${item.cantidadMinima} ${pluralUnidad(unidadVenta.nombre)}`}
            {item.cantidadMinima > 1 && item.multiploVenta > 1 && " · "}
            {item.multiploVenta > 1 && `De a ${item.multiploVenta}`}
          </p>
        )}

        <p
          data-testid="stock-catalogo"
          className={`mt-auto pt-1 text-xs font-bold ${COLOR_STOCK[item.stock.tipo]}`}
        >
          {item.stock.texto}
        </p>
        {avisable !== undefined && <BotonAvisame publicacionId={avisable} descripcion={item.descripcion} />}

        {onAgregar && (
          <div className="flex flex-col gap-2 border-t border-slate-100 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ControlCantidad
                valor={cantidad}
                minimo={item.cantidadMinima}
                multiplo={item.multiploVenta}
                onChange={setCantidad}
                etiqueta={item.descripcion}
              />
              <Button
                size="sm"
                color="primary"
                className="grow"
                isDisabled={!valida}
                startContent={<ShoppingCart size={14} aria-hidden />}
                aria-label={`Agregar ${item.descripcion} al carrito`}
                onPress={() => onAgregar(cantidad)}
              >
                Agregar
              </Button>
            </div>
            {!valida && (
              <p role="alert" className="text-xs text-rose-600">
                {cantidad < item.cantidadMinima
                  ? `El mínimo es de ${item.cantidadMinima}`
                  : `Tiene que ser de a ${item.multiploVenta}`}
              </p>
            )}
            {enCarrito > 0 && (
              <p data-testid="en-carrito" className="text-xs font-bold text-[#0066FF]">
                En tu carrito: {enCarrito}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
