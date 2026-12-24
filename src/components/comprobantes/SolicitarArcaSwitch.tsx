"use client";

import { Switch } from "@heroui/react";

interface SolicitarArcaSwitchProps {
  valor: boolean;
  onCambio: (valor: boolean) => void;
  /** `AAAA-MM-DD` */
  plazoReferencia: string | null;
  isDisabled?: boolean;
}

/** Elegir si la nota se autoriza ahora o después (SPEC-FISC-005 §6.2). Sin motivo ni confirmación. */
export default function SolicitarArcaSwitch({
  valor,
  onCambio,
  plazoReferencia,
  isDisabled,
}: SolicitarArcaSwitchProps) {
  const [, mes, dia] = plazoReferencia?.split("-") ?? [];
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-slate-200 px-3 py-2.5">
      <Switch
        size="sm"
        color="primary"
        isSelected={valor}
        onValueChange={onCambio}
        isDisabled={isDisabled}
        classNames={{ label: "text-sm font-medium" }}
      >
        Solicitar autorización en ARCA
      </Switch>
      <p className="text-xs text-slate-500">
        {valor
          ? "Se autoriza al confirmar."
          : `Queda en “No” para autorizarla después desde Ventas › Comprobantes.${
              dia ? ` ARCA acepta la fecha de hoy hasta el ${dia}/${mes}.` : ""
            }`}
      </p>
    </div>
  );
}
