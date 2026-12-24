"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

export interface OportunidadAutorizacion {
  ofrecer: boolean;
  valorInicial: boolean;
  /** `AAAA-MM-DD`: último día en que ARCA acepta una nota con la fecha de hoy. */
  plazoReferencia: string | null;
}

/**
 * Control "Solicitar autorización en ARCA" de una nota (SPEC-FISC-005).
 *
 * `solicitarArca` es `undefined` si no se ofrece: el servidor autoriza como siempre. Lo mismo
 * si la consulta falla. Mientras carga, el modal no deja confirmar: si no, se podría autorizar
 * una nota que la sucursal deja para después.
 */
export function usePoliticaAutorizacion(
  operacion: "nota-credito" | "nota-debito",
  facturaId: number,
  activo: boolean,
) {
  const [elegido, setElegido] = useState<boolean | null>(null);
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["politica-autorizacion", operacion, facturaId],
    queryFn: async (): Promise<OportunidadAutorizacion> => {
      const res = await fetch(
        `/api/facturacion/politica-autorizacion?operacion=${operacion}&facturaId=${facturaId}`,
      );
      if (!res.ok) throw new Error("No se pudo consultar la política de autorización");
      return res.json();
    },
    enabled: activo,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const ofrecer = data?.ofrecer === true;
  return {
    cargando: activo && isLoading,
    ofrecer,
    solicitarArca: ofrecer ? (elegido ?? data.valorInicial) : undefined,
    plazoReferencia: data?.plazoReferencia ?? null,
    elegir: setElegido,
    /** Después de un error al confirmar: la política pudo haber cambiado. */
    actualizar: () => {
      if (activo) void refetch();
    },
    limpiar: () => setElegido(null),
  };
}
