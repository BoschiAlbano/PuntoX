"use client";

/**
 * Artículos de la promoción (SPEC-PROV-013, D1 y D3): buscador entre lo publicado y, con precio
 * especial, un importe por artículo al lado del precio de la lista por defecto.
 */
import { Button, Input } from "@heroui/react";
import { X } from "lucide-react";
import { BuscadorAsync } from "@/components/portal-proveedor/pedidos/BuscadorAsync";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import type { PublicacionFila } from "@/components/portal-proveedor/publicaciones/usePublicaciones";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { ARTICULOS_PROMOCION_MAX } from "@/lib/validations/promociones.schema";
import { numeroONull } from "./formulario";
import type { TipoPromocion } from "./tipos";
import { buscarPublicados } from "./usePromociones";

/** El precio de la lista por defecto, por unidad de venta. */
export type PrecioDeLista = Pick<PublicacionFila, "precio" | "lista" | "nombreUnidadVenta">;

export interface ArticuloElegido {
  id: number;
  descripcion: string;
  /** Como se escribe; se conserva al cambiar de tipo. */
  precioEspecial: string;
  /** `null`: ya no está publicado. */
  lista: PrecioDeLista | null;
}

interface Props {
  tipo: TipoPromocion;
  articulos: ArticuloElegido[];
  /** Por id de artículo. */
  errores: Record<number, string>;
  isDisabled: boolean;
  onAgregar: (a: ArticuloElegido) => void;
  onQuitar: (id: number) => void;
  onPrecio: (id: number, precio: string) => void;
}

export function ArticulosPromocion(p: Props) {
  const currency = useCurrency();

  const textoLista = ({ lista }: ArticuloElegido): string => {
    if (lista === null) return "Ya no está publicado";
    if (lista.precio === null) return lista.lista ? `Sin precio en la lista ${lista.lista.nombre}` : "Sin lista de precios";
    return `Lista ${lista.lista?.nombre ?? ""}: ${formatCurrency(lista.precio, currency)} por ${lista.nombreUnidadVenta}`;
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-slate-700">
        Artículos ({p.articulos.length} de {ARTICULOS_PROMOCION_MAX})
      </p>
      {!p.isDisabled && (
        <BuscadorAsync<PublicacionFila>
          etiqueta="Buscar artículo publicado"
          placeholder="Buscar por nombre o código de barras"
          queryKey="promociones-buscar-publicaciones"
          buscar={buscarPublicados}
          idDe={(x) => x.articulo.id}
          excluirIds={p.articulos.map((a) => a.id)}
          isDisabled={p.articulos.length >= ARTICULOS_PROMOCION_MAX}
          renderOpcion={(x) => (
            <span className="flex flex-col">
              <span className="font-semibold text-slate-800">{x.articulo.descripcion}</span>
              <span className="text-[11px] text-slate-500">
                {x.precio === null ? "Sin precio de lista" : formatCurrency(x.precio, currency)}
              </span>
            </span>
          )}
          onElegir={(x) =>
            p.onAgregar({ id: x.articulo.id, descripcion: x.articulo.descripcion, precioEspecial: "", lista: x })
          }
        />
      )}
      {p.tipo === "PRECIO_ESPECIAL" && (
        <p className="text-xs text-slate-500">El precio especial es con IVA y por unidad de venta.</p>
      )}
      {p.articulos.length > 0 && (
        <ul
          aria-label="Artículos elegidos"
          className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200"
        >
          {p.articulos.map((a) => {
            const precio = numeroONull(a.precioEspecial);
            const noBaja = !!a.lista && a.lista.precio !== null && precio !== null && precio >= a.lista.precio;
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="break-words text-sm font-semibold text-slate-800">{a.descripcion}</p>
                  <p className={`text-xs ${a.lista === null ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                    {textoLista(a)}
                  </p>
                  {p.tipo === "PRECIO_ESPECIAL" && noBaja && (
                    <p className="text-xs text-amber-700">No baja el precio de lista: esos clientes pagan la lista.</p>
                  )}
                </div>
                {p.tipo === "PRECIO_ESPECIAL" && (
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    size="sm"
                    label="Precio especial"
                    aria-label={`Precio especial de ${a.descripcion}`}
                    value={a.precioEspecial}
                    onValueChange={(v) => p.onPrecio(a.id, v)}
                    startContent={<span className="text-sm text-slate-400">$</span>}
                    isInvalid={!!p.errores[a.id]}
                    errorMessage={p.errores[a.id]}
                    isDisabled={p.isDisabled}
                    className="w-40"
                    classNames={inputClassNames}
                  />
                )}
                {!p.isDisabled && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label={`Quitar ${a.descripcion}`}
                    onPress={() => p.onQuitar(a.id)}
                  >
                    <X size={16} aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
