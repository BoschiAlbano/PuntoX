"use client";

/**
 * El cambio de precio que avisa una novedad (SPEC-PREC-001: D10, Q9, C5): desde cuándo rige, o que se
 * canceló, y la tabla con el precio de antes y el nuevo en la lista de la tienda.
 */
import Link from "next/link";
import { Pagination } from "@heroui/react";
import { CalendarClock, CircleCheck, Package, TrendingDown, TrendingUp } from "lucide-react";
import { textoDia } from "@/components/portal-proveedor/comunicados/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";
import { diaYMes } from "./CambioPrecio";
import { AvisoError } from "./estados";
import { nombreUnidadVenta } from "./TarjetaCatalogo";
import type { DetalleNovedadDto } from "./useNovedades";

type CambioNovedad = NonNullable<DetalleNovedadDto["cambioPrecio"]>;
type Articulos = NonNullable<CambioNovedad["articulos"]>;

export function EstadoCambioPrecio({ cambio }: { cambio: CambioNovedad }) {
  if (cambio.estado === "CANCELADO") {
    return (
      <AvisoError>
        <strong>Este cambio se canceló</strong>
      </AvisoError>
    );
  }
  const aplicado = cambio.estado === "APLICADO";
  const Icono = aplicado ? CircleCheck : CalendarClock;
  return (
    <p
      data-testid="estado-cambio-precio"
      className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-sm font-bold text-slate-800"
    >
      <Icono size={16} className="shrink-0 text-[#0066FF]" aria-hidden />
      {aplicado ? `Ya rige desde el ${diaYMes(cambio.fecha)}` : `Desde el ${textoDia(cambio.fecha)}`}
    </p>
  );
}

function PrecioNuevo({ precio, sube, cancelado }: { precio: number; sube: boolean; cancelado: boolean }) {
  if (cancelado) return <del className="text-slate-500">{formatearPesos(precio)}</del>;
  const Icono = sube ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="font-extrabold text-slate-800">{formatearPesos(precio)}</span>
      <span
        className={`inline-flex items-center gap-1 text-xs font-bold ${sube ? "text-amber-700" : "text-emerald-700"}`}
      >
        <Icono size={12} aria-hidden />
        {sube ? "Sube" : "Baja"}
      </span>
    </span>
  );
}

/** Nombre de la columna dentro de la tarjeta, en celular; en la tabla lo da el encabezado. */
const Rotulo = ({ children }: { children: string }) => (
  <span aria-hidden className="text-xs text-slate-500 sm:hidden">
    {children}
  </span>
);

const celdaPrecio =
  "flex items-start justify-between gap-3 pt-2 sm:table-cell sm:whitespace-nowrap sm:py-2 sm:pl-3 sm:text-right sm:align-middle";

interface PropsTabla {
  articulos: Articulos;
  cancelado: boolean;
  /** Se está pidiendo otra página. */
  cargando: boolean;
  urlArticulo: (descripcion: string) => string;
  onVer: () => void;
  onPagina: (pagina: number) => void;
}

/** Los `role` conservan la tabla para el lector de pantalla cuando en celular se ve como tarjetas. */
export function TablaCambioPrecio({ articulos, cancelado, cargando, urlArticulo, onVer, onPagina }: PropsTabla) {
  const { data, pagination } = articulos;
  if (pagination.total === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
        Ninguno de los productos que ves de este proveedor cambia de precio en tu lista.
      </p>
    );
  }
  const columnaNuevo = cancelado ? "Precio cancelado" : "Precio nuevo";
  return (
    <div className="flex flex-col gap-3">
      <table
        role="table"
        aria-label="Cambios de precio"
        aria-busy={cargando}
        className={`block w-full text-left text-sm sm:table ${cargando ? "opacity-60" : ""}`}
      >
        <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
          <tr role="row" className="border-b border-slate-200 text-xs text-slate-500">
            <th role="columnheader" scope="col" className="py-2 font-bold">
              Producto
            </th>
            <th role="columnheader" scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-bold">
              Precio de antes
            </th>
            <th role="columnheader" scope="col" className="whitespace-nowrap py-2 pl-3 text-right font-bold">
              {columnaNuevo}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="flex flex-col gap-2 sm:table-row-group">
          {data.map((a) => (
            <tr
              key={a.publicacionId}
              role="row"
              data-testid="fila-cambio-precio"
              className="block rounded-xl border border-slate-200 p-3 sm:table-row sm:rounded-none sm:border-0 sm:border-b sm:border-slate-100 sm:p-0"
            >
              <td role="cell" className="block sm:table-cell sm:py-2 sm:align-middle">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50">
                    {a.foto ? (
                      // La URL es de Supabase Storage: un <img> común alcanza
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.foto} alt="" loading="lazy" className="h-full w-full object-contain" />
                    ) : (
                      <Package size={18} className="text-slate-300" aria-hidden />
                    )}
                  </div>
                  <div className="min-w-0">
                    <Link
                      href={urlArticulo(a.descripcion)}
                      onClick={onVer}
                      aria-label={`Ver ${a.descripcion}`}
                      className="line-clamp-2 break-words font-bold text-slate-800 hover:text-[#0066FF] hover:underline"
                    >
                      {a.descripcion}
                    </Link>
                    <p className="text-xs text-slate-500">{nombreUnidadVenta(a.unidadVenta)}</p>
                  </div>
                </div>
              </td>
              <td role="cell" className={celdaPrecio}>
                <Rotulo>Precio de antes</Rotulo>
                <span className="text-slate-600">{formatearPesos(a.precioAnterior)}</span>
              </td>
              <td role="cell" className={celdaPrecio}>
                <Rotulo>{columnaNuevo}</Rotulo>
                <PrecioNuevo precio={a.precioNuevo} sube={a.sube} cancelado={cancelado} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pagination.totalPages > 1 && (
        <div className="flex justify-center">
          <Pagination
            showControls
            size="sm"
            page={pagination.page}
            total={pagination.totalPages}
            onChange={onPagina}
            aria-label="Páginas de productos que cambian de precio"
          />
        </div>
      )}
    </div>
  );
}
