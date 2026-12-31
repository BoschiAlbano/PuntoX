"use client";

/** Paso 3 de "Vender": cómo paga y confirmar (SPEC-CALLE-004 D7, R3, R4). */
import { useState } from "react";
import { Checkbox } from "@heroui/react";
import { armarCobro } from "@/components/portal-proveedor/entregas/cuerpoEntrega";
import { aCentavos } from "@/components/portal-proveedor/entregas/tipos";
import type { CobroEnviado } from "@/components/portal-proveedor/entregas/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";
import { textoCantidad } from "@/lib/stock/cantidad";
import type { RenglonVenta } from "@/store/useVentaCalle";
import { CamposCobro, useCobro } from "./Cobro";
import { TARJETA } from "./Piezas";
import type { Validacion } from "./useVender";

type Condicion = "CONTADO" | "CTA_CTE";

/** Lo elegido en este paso, o lo que falta corregir. */
export type Pago =
  | { ok: true; condicion: Condicion; cobro?: CobroEnviado; quierePapeles: boolean }
  | { ok: false; error: string };

export function usePago(v: Validacion | undefined) {
  const total = v?.total ?? 0;
  const [elegida, setElegida] = useState<Condicion | null>(null);
  const [cobraParte, setCobraParte] = useState(false);
  const [quierePapeles, setPapeles] = useState(false);
  const contado = useCobro(total);
  // Una parte: no se sabe cuánto va a pagar, no se sugiere nada
  const parte = useCobro(null);

  const { contado: admiteContado = false, ctaCte = false } = v?.condiciones ?? {};
  const permitida = (c: Condicion) => (c === "CONTADO" ? admiteContado : ctaCte);
  const condicion: Condicion | null =
    elegida && permitida(elegida) ? elegida : admiteContado ? "CONTADO" : ctaCte ? "CTA_CTE" : null;
  const cobrando = condicion === "CONTADO" ? contado : cobraParte && admiteContado ? parte : null;

  const armar = (): Pago => {
    if (!condicion) return { ok: false, error: v?.condiciones.motivo ?? "No se le puede vender" };
    // Todo bonificado: no hay nada que cobrar
    if (!cobrando || (total === 0 && cobrando.total === 0)) return { ok: true, condicion, quierePapeles };
    const armado = armarCobro(cobrando.medios);
    if (!armado.ok) return armado;
    const falta = aCentavos(total) - aCentavos(cobrando.total);
    if (condicion === "CONTADO" && falta > 0) {
      return { ok: false, error: `Faltan ${formatearPesos(falta / 100)} para el total` };
    }
    return { ok: true, condicion, cobro: armado.cobro, quierePapeles };
  };

  return { condicion, setElegida, permitida, admiteContado, cobraParte, setCobraParte, cobrando, quierePapeles, setPapeles, armar };
}

const TEXTOS: Record<Condicion, string> = { CONTADO: "Contado", CTA_CTE: "Cuenta corriente" };

export function VenderCobro({
  renglones,
  validacion: v,
  pago,
}: {
  renglones: RenglonVenta[];
  validacion: Validacion;
  pago: ReturnType<typeof usePago>;
}) {
  const { motivo, credito } = v.condiciones;
  const subtotal = new Map(v.renglones.map((r) => [r.articuloId, r.subtotal]));
  return (
    <>
      <section className={TARJETA} aria-label="Resumen">
        <ul className="divide-y divide-slate-100">
          {renglones.map((r) => (
            <li key={r.articuloId} className="flex justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 wrap-anywhere">
                {textoCantidad(r.cantidad)} × {r.descripcion}
              </span>
              <span className="shrink-0 font-semibold">{formatearPesos(subtotal.get(r.articuloId) ?? 0)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className={`${TARJETA} flex flex-col gap-3`} aria-label="Pago">
        <div role="radiogroup" aria-label="¿Cómo paga?" className="flex flex-col gap-2">
          <p className="font-semibold text-slate-900">¿Cómo paga?</p>
          {(["CONTADO", "CTA_CTE"] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={pago.condicion === c}
              disabled={!pago.permitida(c)}
              onClick={() => pago.setElegida(c)}
              className={`min-h-12 rounded-xl border-2 px-4 text-left text-base font-semibold disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500 ${
                pago.condicion === c ? "border-[#0066FF] bg-blue-50 text-[#0050cb]" : "border-slate-200 text-slate-800"
              }`}
            >
              {TEXTOS[c]}
            </button>
          ))}
          {motivo ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{motivo}</p>
          ) : (
            credito !== null && (
              <p className="text-sm text-slate-600">Crédito disponible: {formatearPesos(credito)}</p>
            )
          )}
        </div>
        {pago.condicion === "CTA_CTE" && (
          <>
            {pago.admiteContado && (
              <Checkbox size="lg" className="min-h-11" isSelected={pago.cobraParte} onValueChange={pago.setCobraParte}>
                Me paga una parte ahora
              </Checkbox>
            )}
            <p className="text-sm text-slate-600">El resto queda en su cuenta corriente cuando se facture.</p>
          </>
        )}
        {pago.cobrando && (
          <CamposCobro
            key={pago.condicion}
            cobro={pago.condicion === "CTA_CTE" ? { ...pago.cobrando, debe: v.total } : pago.cobrando}
            queDebe="Por esta venta se cobran"
          />
        )}
      </section>
      <Checkbox size="lg" className="min-h-11" isSelected={pago.quierePapeles} onValueChange={pago.setPapeles}>
        El cliente quiere los papeles impresos
      </Checkbox>
    </>
  );
}
