"use client";

import { useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import type { RenglonBorrador } from "@/store/useBorradorCalle";
import { TARJETA } from "./Piezas";
import { textoDisponible } from "./PedidoBuscador";
import type { Validacion } from "./usePedidoCalle";

const BOTON_CANTIDAD =
  "flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-800 disabled:opacity-40";

/** Restar, escribir o sumar, entre `minimo` y `maximo`. */
export function Cantidad({
  descripcion,
  cantidad,
  paso = 1,
  minimo = paso,
  maximo = Infinity,
  onCambiar,
}: {
  descripcion: string;
  cantidad: number;
  paso?: number;
  minimo?: number;
  maximo?: number;
  onCambiar: (n: number) => void;
}) {
  /** Lo que se está escribiendo: se puede dejar vacío un momento para poner otro número. */
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={`Restar ${descripcion}`}
        disabled={cantidad <= minimo}
        onClick={() => onCambiar(Math.max(cantidad - paso, minimo))}
        className={BOTON_CANTIDAD}
      >
        <Minus size={18} aria-hidden />
      </button>
      <input
        inputMode="numeric"
        aria-label={`Cantidad de ${descripcion}`}
        value={texto ?? String(cantidad)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const limpio = e.target.value.replace(/\D/g, "").slice(0, 6);
          setTexto(limpio);
          if (Number(limpio) > 0 || (limpio && minimo === 0)) onCambiar(Math.min(Number(limpio), maximo));
        }}
        onBlur={() => setTexto(null)}
        className="h-11 w-16 rounded-xl border border-slate-300 bg-white text-center text-base font-bold"
      />
      <button
        type="button"
        aria-label={`Sumar ${descripcion}`}
        disabled={cantidad >= maximo}
        onClick={() => onCambiar(Math.min(cantidad + paso, maximo))}
        className={BOTON_CANTIDAD}
      >
        <Plus size={18} aria-hidden />
      </button>
    </div>
  );
}

export function PedidoRenglon({
  renglon: r,
  validado: v,
  onCambiar,
  onQuitar,
}: {
  renglon: RenglonBorrador;
  validado: Validacion["renglones"][number] | undefined;
  onCambiar: (cantidad: number) => void;
  onQuitar: () => void;
}) {
  const moneda = useCurrency();
  const pesos = (n: number) => formatCurrency(n, moneda);
  const conPromo = v?.tramos.filter((t) => t.promocion) ?? [];
  const disponible = v ? textoDisponible(v.disponible) : null;
  return (
    <li className={`${TARJETA} flex flex-col gap-2`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold wrap-anywhere text-slate-900">{r.descripcion}</p>
          {r.unidad && <p className="text-sm text-slate-600">{r.unidad}</p>}
          <p className="text-sm text-slate-600">
            {v?.precioUnitario != null && (
              <>
                <strong>{pesos(v.precioUnitario)}</strong>{" "}
                {conPromo.length > 0 && v.precioLista !== null && v.precioLista !== v.precioUnitario && (
                  <s aria-label={`Antes ${pesos(v.precioLista)}`}>{pesos(v.precioLista)}</s>
                )}
              </>
            )}
            {disponible && ` · ${disponible}`}
            {!!v?.enTuCarga && ` · En tu carga: ${textoCantidad(v.enTuCarga)}`}
          </p>
          {conPromo.map((t) => (
            <p key={t.promocion} className="text-sm font-semibold text-emerald-700">
              {t.promocion}
              {/* La promoción puede alcanzar para una parte: el resto va a precio de lista */}
              {t.cantidad < r.cantidad && ` en ${textoCantidad(t.cantidad)}`}
            </p>
          ))}
        </div>
        <button
          type="button"
          aria-label={`Quitar ${r.descripcion}`}
          onClick={onQuitar}
          className="-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-slate-500"
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Cantidad descripcion={r.descripcion} cantidad={r.cantidad} paso={r.paso} onCambiar={onCambiar} />
        {v && !v.error && <strong className="text-right wrap-anywhere">{pesos(v.subtotal)}</strong>}
      </div>
      {v?.error ? (
        <p role="alert" className="text-sm font-semibold text-rose-700">
          {v.error}
        </p>
      ) : (
        !!v?.aReponer && (
          <p className="text-sm font-medium text-amber-800">
            {v.enTuCarga
              ? `${textoCantidad(v.aReponer)} salen de tu carga: si no los entregás ahora, quedan a reponer`
              : `${textoCantidad(v.aReponer)} sin stock: quedan a reponer`}
          </p>
        )
      )}
    </li>
  );
}
