"use client";

/**
 * Control de cantidad de un artículo del Marketplace (SPEC-PROV-005, D4): se mueve de a
 * múltiplo y no baja del mínimo. Lo usan la tarjeta del catálogo y el carrito. El texto se
 * puede escribir libre; la cantidad solo se informa cuando es un entero válido.
 */
import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { CANTIDAD_MAXIMA_CARRITO } from "@/store/useCarritoB2BStore";

interface Props {
  valor: number;
  /** Mínimo de la publicación (1 si no tiene). */
  minimo?: number;
  /** Múltiplo de venta (1 si no tiene): el paso de los botones. */
  multiplo?: number;
  onChange: (cantidad: number) => void;
  /** Nombre del artículo, para los textos accesibles. */
  etiqueta: string;
  disabled?: boolean;
}

/** `true` si la cantidad cumple el mínimo y el múltiplo. */
export function cantidadValida(cantidad: number, minimo = 1, multiplo = 1): boolean {
  return (
    Number.isInteger(cantidad) &&
    cantidad >= Math.max(minimo, 1) &&
    cantidad <= CANTIDAD_MAXIMA_CARRITO &&
    (multiplo <= 1 || cantidad % multiplo === 0)
  );
}

export function ControlCantidad({
  valor,
  minimo = 1,
  multiplo = 1,
  onChange,
  etiqueta,
  disabled = false,
}: Props) {
  const paso = Math.max(multiplo, 1);
  const [texto, setTexto] = useState(String(valor));

  // Si la cantidad cambia desde afuera (por ejemplo, al repetir un pedido), el texto la sigue
  useEffect(() => setTexto(String(valor)), [valor]);

  const bajar = valor - paso;
  const puedeBajar = !disabled && bajar >= Math.max(minimo, 1);
  const puedeSubir = !disabled && valor + paso <= CANTIDAD_MAXIMA_CARRITO;

  const botonClase =
    "flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent";

  return (
    <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        className={botonClase}
        disabled={!puedeBajar}
        aria-label={`${etiqueta}: una menos`}
        onClick={() => onChange(bajar)}
      >
        <Minus size={14} aria-hidden />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={Math.max(minimo, 1)}
        step={paso}
        value={texto}
        disabled={disabled}
        aria-label={`Cantidad de ${etiqueta}`}
        className="h-8 w-14 bg-transparent text-center text-sm font-bold text-slate-800 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        onChange={(e) => {
          setTexto(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isInteger(n) && n >= 1) onChange(n);
        }}
        onBlur={() => setTexto(String(valor))}
      />
      <button
        type="button"
        className={botonClase}
        disabled={!puedeSubir}
        aria-label={`${etiqueta}: una más`}
        onClick={() => onChange(valor + paso)}
      >
        <Plus size={14} aria-hidden />
      </button>
    </div>
  );
}
