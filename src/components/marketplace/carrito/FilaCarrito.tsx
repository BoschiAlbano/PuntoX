"use client";

/**
 * Un renglón del carrito (SPEC-PROV-005, D3, D4, D23): la cantidad se edita al instante y
 * el precio, el subtotal y el error vienen del servidor en cada validación. Con promoción
 * (SPEC-PROV-013, D4, D7) muestra el precio de lista tachado, el nombre, hasta cuándo vale y el
 * máximo por pedido; si se pasa el máximo, los dos precios con sus cantidades. Si su precio de lista
 * tiene un cambio programado, lo avisa (SPEC-PREC-001, D11).
 */
import { Button } from "@heroui/react";
import { Package, Trash2 } from "lucide-react";
import type { RenglonCarritoValidadoDto } from "@/hooks/useMarketplace";
import { formatearPesos } from "@/lib/pedidos/numero";
import { AvisoCambioPrecio } from "../CambioPrecio";
import { textoHasta } from "../PrecioPromocion";
import { nombreUnidadVenta } from "../TarjetaCatalogo";
import { PrecioConLista } from "../pedidos/PrecioConLista";
import { textoPromocion } from "../pedidos/presentacion";
import { ControlCantidad } from "./ControlCantidad";

interface Props {
  articuloId: number;
  /** Cantidad que hay en el carrito (la que se ve al instante). */
  cantidad: number;
  /** Lo que respondió el servidor; `undefined` hasta la primera validación. */
  validado?: RenglonCarritoValidadoDto;
  onCantidad: (cantidad: number) => void;
  onQuitar: () => void;
}

export function FilaCarrito({ articuloId, cantidad, validado, onCantidad, onQuitar }: Props) {
  const descripcion = validado?.descripcion ?? `Artículo ${articuloId}`;
  const error = validado?.error ?? null;
  const tramos = validado?.tramos ?? [];
  const dosPrecios = tramos.length > 1;
  const textoTramoUnico = dosPrecios
    ? null
    : textoPromocion(tramos[0]?.promocion, tramos[0]?.porcentaje);
  const promocion = validado?.promocion ?? null;
  // También con la promoción por cantidad, que no trae nombre
  const conPromocion = promocion !== null || dosPrecios || textoTramoUnico !== null;

  return (
    <li
      data-testid={`fila-carrito-${articuloId}`}
      className="flex flex-col gap-2 border-b border-slate-100 py-3 last:border-b-0"
    >
      {/* En celular la cantidad y el subtotal van abajo: al costado dejan al texto sin lugar */}
      <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50">
          {validado?.foto ? (
            // La URL es de Supabase Storage: un <img> común alcanza
            // eslint-disable-next-line @next/next/no-img-element
            <img src={validado.foto} alt="" className="h-full w-full object-contain" />
          ) : (
            <Package size={20} className="text-slate-300" aria-hidden />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-extrabold text-slate-800">{descripcion}</p>
          {validado ? (
            <p className="text-xs text-slate-500">
              {validado.unidadVenta ? nombreUnidadVenta(validado.unidadVenta) : "—"}
              {validado.precioUnitario !== null && !dosPrecios && (
                <>
                  {" · "}
                  <PrecioConLista
                    precio={validado.precioUnitario}
                    precioLista={validado.precioLista}
                  />
                  {" c/u"}
                </>
              )}
            </p>
          ) : (
            <p className="text-xs text-slate-400">Calculando el precio...</p>
          )}
          {dosPrecios && (
            <ul aria-label={`Precios de ${descripcion}`} className="mt-0.5 text-xs text-slate-600">
              {tramos.map((t, i) => (
                <li key={i} className="break-words">
                  {t.cantidad} a{" "}
                  <PrecioConLista precio={t.precioUnitario} precioLista={validado?.precioLista} />
                  {" c/u · "}
                  {textoPromocion(t.promocion, t.porcentaje) ?? "Sin promoción"}
                </li>
              ))}
            </ul>
          )}
          {textoTramoUnico && (
            <p className="break-words text-xs font-bold text-emerald-700">{textoTramoUnico}</p>
          )}
          {promocion && (
            <p className="text-xs text-slate-500">
              {textoHasta(promocion.hasta)}
              {promocion.topePorPedido !== null && ` · Máximo ${promocion.topePorPedido} por pedido`}
            </p>
          )}
          {validado?.cambioPrecio && (
            <AvisoCambioPrecio cambio={validado.cambioPrecio} conPromocion={conPromocion} />
          )}
          {validado && (validado.cantidadMinima > 1 || validado.multiploVenta > 1) && (
            <p className="text-xs text-slate-400">
              {validado.cantidadMinima > 1 && `Mínimo ${validado.cantidadMinima}`}
              {validado.cantidadMinima > 1 && validado.multiploVenta > 1 && " · "}
              {validado.multiploVenta > 1 && `De a ${validado.multiploVenta}`}
            </p>
          )}
        </div>

        <div className="order-last flex w-full items-center justify-between gap-1.5 sm:order-none sm:w-auto sm:flex-col sm:items-end sm:justify-start">
          <ControlCantidad
            valor={cantidad}
            minimo={validado?.cantidadMinima ?? 1}
            multiplo={validado?.multiploVenta ?? 1}
            onChange={onCantidad}
            etiqueta={descripcion}
          />
          <p className="text-sm font-extrabold text-slate-800" data-testid={`subtotal-${articuloId}`}>
            {validado && validado.precioUnitario !== null ? formatearPesos(validado.subtotal) : "—"}
          </p>
        </div>

        <Button
          isIconOnly
          size="sm"
          variant="light"
          aria-label={`Quitar ${descripcion} del carrito`}
          onPress={onQuitar}
        >
          <Trash2 size={16} className="text-slate-400" />
        </Button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700">
          {error.texto}
        </p>
      )}
      {!error && validado?.aReponer && (
        <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
          {validado.cantidadAReponer
            ? `${validado.cantidadAReponer} van a quedar sin reserva (a reponer)`
            : "Una parte va a quedar sin reserva (a reponer)"}
        </p>
      )}
    </li>
  );
}
