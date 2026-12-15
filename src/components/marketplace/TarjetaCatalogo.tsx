/**
 * Tarjeta de un artículo publicado, como la ve la tienda (SPEC-PROV-004, §5.4).
 * Presentacional y pura: no pide datos ni tiene botón de pedido. La reutiliza la
 * vista previa del proveedor al editar una publicación.
 */
import { Package } from "lucide-react";
import type { ItemCatalogoDto, TipoStockCatalogo } from "@/hooks/useMarketplace";
import { pluralUnidad } from "@/lib/marketplace/stock";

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
> & { proveedor?: ItemCatalogoDto["proveedor"] | null; publicacionId?: number };

interface Props {
  item: ItemTarjetaCatalogo;
  /** Muestra el nombre del proveedor (por defecto sí; se oculta en la página del proveedor). */
  mostrarProveedor?: boolean;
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

export function TarjetaCatalogo({ item, mostrarProveedor = true }: Props) {
  const { unidadVenta } = item;
  const nombreCaja = unidadVenta.nombre.trim().toLowerCase();
  const porUnidad = unidadVenta.unidades > 1;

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
          <p className="text-lg font-extrabold text-[#0066FF]">
            {formatearPrecio(item.precio)} la {nombreCaja}
          </p>
          {porUnidad && (
            <p className="text-xs text-slate-500">
              ({formatearPrecio(item.precioPorUnidad)} por unidad)
            </p>
          )}
          {item.precioSinIva !== null && item.precioSinIva !== undefined && (
            <p className="text-xs font-medium text-slate-600">
              Sin IVA: {formatearPrecio(item.precioSinIva)}
            </p>
          )}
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
      </div>
    </article>
  );
}
