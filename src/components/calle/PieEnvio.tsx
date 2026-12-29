"use client";

/** El error y el botón de un envío; sin respuesta, solo ofrece reintentar lo mismo. */
import { Button } from "@heroui/react";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { PRINCIPAL } from "./Piezas";
import type { useEnvio } from "./useEnvio";

type Envio = Pick<
  ReturnType<typeof useEnvio<never, unknown>>,
  "error" | "sinConfirmar" | "enviando" | "reintentar"
>;

export function PieEnvio({
  envio,
  texto,
  error,
  isDisabled,
  onEnviar,
}: {
  envio: Envio;
  texto: string;
  /** Lo que falta corregir en la pantalla */
  error?: string | null;
  isDisabled?: boolean;
  onEnviar: () => void;
}) {
  const mensaje = error ?? envio.error?.message;
  return (
    <div className="flex flex-col gap-3">
      {mensaje && <MensajeError>{mensaje}</MensajeError>}
      {envio.sinConfirmar && (
        <p className="text-sm text-slate-700">
          No sabemos si llegó a guardarse. Reintentá: si ya estaba, no se repite.
        </p>
      )}
      <Button
        className={PRINCIPAL}
        isDisabled={isDisabled && !envio.sinConfirmar}
        isLoading={envio.enviando}
        onPress={envio.sinConfirmar ? envio.reintentar : onEnviar}
      >
        {envio.sinConfirmar ? "Reintentar" : texto}
      </Button>
    </div>
  );
}
