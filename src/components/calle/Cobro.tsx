"use client";

/** Con qué paga el cliente: efectivo, transferencia y cheque (SPEC-CALLE-003 D3). */
import { useState } from "react";
import { Input } from "@heroui/react";
import {
  totalCobrado,
  type MediosEscritos,
} from "@/components/portal-proveedor/entregas/cuerpoEntrega";
import {
  aCentavos,
  aNumero,
  avisoCobroMayor,
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
  TIPO_PAGO_TRANSFERENCIA,
} from "@/components/portal-proveedor/entregas/tipos";
import { useMediosPago } from "@/hooks/useMediosPago";
import { formatearPesos } from "@/lib/pedidos/numero";

const MEDIOS = [
  { clave: "efectivo", tipo: TIPO_PAGO_EFECTIVO, label: "Efectivo" },
  { clave: "transferencia", tipo: TIPO_PAGO_TRANSFERENCIA, label: "Transferencia" },
  { clave: "cheque", tipo: TIPO_PAGO_CHEQUE, label: "Cheque" },
] as const;

/**
 * Lo escrito en cada medio. Mientras no se toque el efectivo, vale lo que falta para llegar a lo
 * que debe. Un medio que el comercio no usa no cuenta.
 */
export function useCobro(debe: number | null) {
  const { habilitados } = useMediosPago();
  const [escrito, setEscrito] = useState<Partial<MediosEscritos>>({});
  const valor = (clave: keyof MediosEscritos, tipo: number) =>
    habilitados.includes(tipo) ? (escrito[clave] ?? "") : "";
  const transferencia = valor("transferencia", TIPO_PAGO_TRANSFERENCIA);
  const cheque = valor("cheque", TIPO_PAGO_CHEQUE);
  const falta =
    aCentavos(debe ?? 0) - aCentavos(aNumero(transferencia) ?? 0) - aCentavos(aNumero(cheque) ?? 0);
  const efectivo =
    escrito.efectivo === undefined && habilitados.includes(TIPO_PAGO_EFECTIVO) && falta > 0
      ? String(falta / 100).replace(".", ",")
      : valor("efectivo", TIPO_PAGO_EFECTIVO);
  const medios: MediosEscritos = { efectivo, transferencia, cheque };
  return {
    medios,
    habilitados,
    debe,
    total: totalCobrado(medios),
    cambiar: (clave: keyof MediosEscritos, texto: string) =>
      setEscrito((antes) => ({ ...antes, [clave]: texto })),
    /** El efectivo todavía es el sugerido */
    sugerido: escrito.efectivo === undefined,
  };
}

export function CamposCobro({
  cobro,
  queDebe,
}: {
  cobro: ReturnType<typeof useCobro>;
  /** Cómo empieza el aviso si cobra de más */
  queDebe?: string;
}) {
  const aviso = cobro.debe === null ? null : avisoCobroMayor(cobro.debe, cobro.total, queDebe);
  return (
    <div className="flex flex-col gap-3">
      {MEDIOS.filter((m) => cobro.habilitados.includes(m.tipo)).map((m) => (
        <Input
          key={m.clave}
          label={m.label}
          size="lg"
          inputMode="decimal"
          autoComplete="off"
          startContent={<span className="text-slate-500">$</span>}
          value={cobro.medios[m.clave]}
          onValueChange={(texto) => cobro.cambiar(m.clave, texto)}
        />
      ))}
      <p className="flex justify-between gap-3 text-lg font-bold text-slate-900">
        <span>Cobrás</span>
        <span data-testid="total-cobro">{formatearPesos(cobro.total)}</span>
      </p>
      {aviso && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">
          {aviso}
        </p>
      )}
    </div>
  );
}
