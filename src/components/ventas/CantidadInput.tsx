"use client";

import React, { useImperativeHandle, useLayoutEffect, useRef } from "react";
import { Input } from "@heroui/react";
import { X } from "lucide-react";
import { leerCantidad, redondearCentavos } from "@/lib/ventas/cantidadPos";
import { calcularPrecio } from "@/store/ventaStore";
import type { ArticuloEnEspera, EsperaPos } from "./useArticuloEnEspera";

interface CantidadInputProps {
  /** Lo que devuelve `useArticuloEnEspera`. */
  espera: EsperaPos;
  listaPrecios: number | null;
  ref?: React.Ref<HTMLInputElement>;
}

const pesos = (n: number) =>
  `$${n.toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/** "$precio[ / kg] · Total $…", con el mismo cálculo que la grilla (PD8). */
function detallePrecio(
  { producto, precioOverride }: ArticuloEnEspera,
  texto: string,
  listaPrecios: number | null,
) {
  const lectura = leerCantidad(texto, producto.TipoVenta);
  const cantidad = lectura.tipo === "cantidad" ? lectura.valor : null;
  const precio =
    precioOverride ?? calcularPrecio(producto, cantidad ?? 1, listaPrecios).precioFinal;

  return {
    precio: `${pesos(precio)}${producto.TipoVenta === "PESO" ? " / kg" : ""}`,
    total: cantidad === null ? "—" : pesos(redondearCentavos(precio * cantidad)),
  };
}

/** Campo Cantidad / Peso del POS con el resumen del artículo en espera (spec §6). */
export default function CantidadInput({ espera, listaPrecios, ref }: CantidadInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement, []);

  const { fase, articulo, texto, foco } = espera;
  const enEspera = fase === "en_espera" ? articulo : null;
  const esPeso = enEspera?.producto.TipoVenta === "PESO";
  const etiqueta = esPeso ? "Peso (kg)" : "Cantidad";
  const detalle = enEspera && detallePrecio(enEspera, texto, listaPrecios);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || foco.n === 0 || fase === "vacio") return;
    input.focus();
    const fin = input.value.length;
    input.setSelectionRange(foco.seleccionar ? 0 : fin, fin);
    // Solo cuando se pide el foco: escribir no tiene que volver a seleccionar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco.n]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!["Enter", "Escape", "F2", "F10"].includes(e.key)) return;
    e.preventDefault();
    // Una tecla mantenida no tiene que repetir la acción.
    if (e.repeat) return;

    if (e.key === "Enter") espera.confirmar();
    else if (e.key === "F10") espera.avisarPendiente();
    else espera.descartar();
  };

  // `contents`: en la barra, el campo y el resumen se acomodan por separado
  return (
    <div className="contents">
      <div className="relative w-full sm:w-36 shrink-0">
        <Input
          ref={inputRef}
          id="product-quantity-input"
          type="text"
          inputMode={enEspera && !esPeso ? "numeric" : "decimal"}
          aria-label={etiqueta}
          autoComplete="off"
          size="sm"
          isReadOnly={fase === "vacio"}
          value={texto}
          onValueChange={espera.setTexto}
          onKeyDown={handleKeyDown}
          classNames={{
            base: "w-full h-10",
            mainWrapper: "h-full",
            input: "text-sm font-semibold text-right tabular-nums",
            inputWrapper: `h-10 min-h-[40px] rounded-lg border border-[#CBD5E1] shadow-none transition-colors hover:border-[#0066ff] focus-within:border-[#0066ff] focus-within:ring-2 focus-within:ring-[#0066ff]/15 ${
              fase === "vacio"
                ? "bg-slate-50 data-[hover=true]:bg-slate-50 group-data-[focus=true]:bg-slate-50"
                : "bg-white data-[hover=true]:bg-white group-data-[focus=true]:bg-white"
            }`,
          }}
          startContent={
            <span
              aria-hidden="true"
              className="text-[11px] font-semibold text-slate-400 whitespace-nowrap"
            >
              {etiqueta}
            </span>
          }
        />

        {fase === "buscando" && (
          <p role="status" className="text-[11px] text-slate-400 sm:absolute sm:top-full sm:right-0">
            Buscando…
          </p>
        )}
      </div>

      {/* Ocupa su renglón (debajo de la barra en escritorio) para no tapar la grilla. */}
      {enEspera && detalle && (
        <div
          data-testid="articulo-en-espera"
          className="flex items-center gap-2 rounded-lg border border-[#0066ff]/30 bg-[#f1f4f8] px-3 py-1.5 text-xs text-slate-700 sm:order-last sm:basis-full"
        >
          <p className="flex-1 min-w-0 flex flex-wrap items-center gap-x-1">
            <span className="font-semibold truncate max-w-full">
              {enEspera.producto.Descripcion}
            </span>
            <span className="whitespace-nowrap">· {detalle.precio}</span>
            <span className="whitespace-nowrap font-bold text-[#0050cb]">
              · Total {detalle.total}
            </span>
          </p>
          <button
            type="button"
            aria-label="Descartar el artículo en espera"
            onClick={espera.descartar}
            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-[#0066ff]"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
