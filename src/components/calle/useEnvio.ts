"use client";

/**
 * Un envío que no se repite (SPEC-CALLE-003 D17): lleva siempre la misma clave. Si no llegó la
 * respuesta no se sabe si se guardó, así que lo escrito queda fijo y solo se puede reintentar.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { claveNueva } from "@/store/useBorradorCalle";
import { ErrorCalle, useRefrescarCalle } from "./api";

export function useEnvio<Datos, Respuesta>(
  mandar: (datos: Datos, clave: string) => Promise<Respuesta>,
  onHecho: (respuesta: Respuesta, datos: Datos) => void,
) {
  const [clave] = useState(claveNueva);
  const refrescar = useRefrescarCalle();
  const envio = useMutation({
    networkMode: "always",
    // Reintentar lo decide la persona
    retry: false,
    mutationFn: (datos: Datos) => mandar(datos, clave),
    onSuccess: (respuesta, datos) => {
      onHecho(respuesta, datos);
      void refrescar();
    },
  });
  const { error } = envio;
  const sinConfirmar =
    error !== null && (!(error instanceof ErrorCalle) || error.status === 0 || error.status >= 500);
  return {
    enviar: envio.mutate,
    /** Lo mismo que se mandó, sin volver a mirar el formulario. */
    reintentar: () => envio.variables !== undefined && envio.mutate(envio.variables),
    enviando: envio.isPending,
    error,
    sinConfirmar,
    fijo: envio.isPending || sinConfirmar,
  };
}
