"use client";

import { Switch } from "@heroui/react";
import { AlertTriangle, CreditCard } from "lucide-react";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { MEDIOS_PAGO, textoMedio } from "@/lib/pagos/medios";
import { ToggleRow } from "./VentasPrimitives";

/** Qué medios de pago acepta el comercio, en todas sus sucursales (SPEC-PAGO-001). */
export function MediosHabilitados({
  habilitados,
  porDefecto,
  onCambio,
  isDisabled,
}: {
  habilitados: readonly number[];
  /** Medios por defecto elegidos en esta misma pantalla. */
  porDefecto: { ventas: number | null; compras: number | null };
  onCambio: (medios: number[]) => void;
  isDisabled?: boolean;
}) {
  const alternar = (medio: number, activo: boolean) =>
    onCambio(MEDIOS_PAGO.filter((m) => (m === medio ? activo : habilitados.includes(m))));

  const avisos = (["ventas", "compras"] as const).flatMap((donde) => {
    const medio = porDefecto[donde];
    return medio !== null && !habilitados.includes(medio)
      ? [
          `${textoMedio(medio)} es la forma de pago por defecto en ${donde} y está deshabilitada: el medio va a arrancar vacío hasta que elijas otro.`,
        ]
      : [];
  });
  if (!habilitados.includes(TIPO_PAGO.CUENTA_CORRIENTE)) {
    avisos.push(
      "Sin Cuenta Corriente no se puede vender, comprar ni facturar pedidos a cuenta. Las deudas que ya existen se siguen cobrando.",
    );
  }

  return (
    <ToggleRow
      icon={CreditCard}
      title="Medios de pago habilitados"
      description="Lo que deshabilites deja de ofrecerse al vender, comprar, cobrar y cargar gastos. Los pagos ya registrados no cambian."
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {MEDIOS_PAGO.map((medio) => {
          const activo = habilitados.includes(medio);
          return (
            <Switch
              key={medio}
              size="sm"
              color="primary"
              isSelected={activo}
              onValueChange={(v) => alternar(medio, v)}
              isDisabled={isDisabled || (activo && habilitados.length === 1)}
              classNames={{
                base: "max-w-full",
                wrapper: "group-data-[selected=true]:bg-[#0066ff]",
                label: "text-sm text-slate-700",
              }}
            >
              {textoMedio(medio)}
            </Switch>
          );
        })}
      </div>
      {habilitados.length === 1 && (
        <p className="mt-2 text-xs text-slate-500">Tiene que quedar al menos un medio habilitado.</p>
      )}
      {avisos.length > 0 && (
        <div role="status" className="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
          {avisos.map((aviso) => (
            <p key={aviso} className="flex items-start gap-2 text-xs text-amber-800">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{aviso}</span>
            </p>
          ))}
        </div>
      )}
    </ToggleRow>
  );
}
