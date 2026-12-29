"use client";

/** Rendiciones de la calle en la caja (SPEC-CALLE-003). El comercio y la sucursal salen de la sesión. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CajaApiError } from "@/hooks/useCaja";
import type { ListaRendiciones } from "@/lib/calle/recibir";
import { useUserStore } from "@/store/useUserStore";
import { RENDICIONES_QUERY_KEY } from "./useCantidadRendiciones";

/** Las fechas llegan como texto. */
type EnJson<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? EnJson<U>[]
    : T extends object
      ? { [K in keyof T]: EnJson<T[K]> }
      : T;

export type DatosRendiciones = EnJson<ListaRendiciones>;
export type Rendicion = DatosRendiciones["data"][number];
export type CajaDeRendiciones = DatosRendiciones["caja"];

/** Lo que falta recibir: lo que entregaron y lo que todavía está en la calle. */
export const SIN_RECIBIR = "ENTREGADA,ABIERTA";

async function pedir<T>(ruta: string, envio?: { metodo: "POST" | "PATCH"; cuerpo: unknown }): Promise<T> {
  const res = await fetch(`/api/rendiciones${ruta}`, {
    credentials: "include",
    ...(envio && {
      method: envio.metodo,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envio.cuerpo),
    }),
  });
  const cuerpo = await res.json().catch(() => null);
  if (!res.ok) {
    const error = cuerpo?.error;
    throw new CajaApiError(error?.message ?? "Algo salió mal. Probá de nuevo", res.status, error?.code, error?.details);
  }
  return cuerpo;
}

const useSucursalId = () => useUserStore().currentBranch?.Id;

export function useRendiciones(estado: string, page = 1, limit = 20, enabled = true) {
  const sucursal = useSucursalId();
  return useQuery<DatosRendiciones>({
    queryKey: [RENDICIONES_QUERY_KEY, sucursal, estado, page, limit],
    queryFn: () => pedir(`?estado=${estado}&page=${page}&limit=${limit}`),
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    placeholderData: (anterior) => anterior,
  });
}

/** Recibir, anular un cobro o dar cambio mueven la caja, la rendición y la deuda. */
function useRefrescar() {
  const cliente = useQueryClient();
  return () => {
    for (const clave of [RENDICIONES_QUERY_KEY, "caja", "cajas"]) {
      void cliente.invalidateQueries({ queryKey: [clave] });
    }
  };
}

export interface CuerpoRecibir {
  id: number;
  efectivoRecibido: number;
  efectivoEsperado: number;
  medios: { formaPagoId: number; confirmado: boolean }[];
  observacion?: string;
  motivoSinRendir?: string;
}

export function useRecibirRendicion() {
  // También si falla: pudo cambiar mientras se miraba, o haberse guardado sin que llegara la respuesta
  return useMutation<{ numero: number; diferencia: number }, Error, CuerpoRecibir>({
    mutationFn: (datos) => pedir("", { metodo: "PATCH", cuerpo: { accion: "RECIBIR", ...datos } }),
    onSettled: useRefrescar(),
  });
}

export function useAnularCobro() {
  return useMutation<unknown, Error, { id: number; motivo: string }>({
    mutationFn: ({ id, motivo }) =>
      pedir(`/cobros/${id}`, { metodo: "PATCH", cuerpo: { accion: "ANULAR", motivo } }),
    onSettled: useRefrescar(),
  });
}

export function usePersonasDeLaCalle() {
  return useQuery<{ data: { id: number; nombre: string }[] }>({
    queryKey: [RENDICIONES_QUERY_KEY, "personas"],
    queryFn: () => pedir("/cambio"),
  });
}

export function useDarCambio() {
  return useMutation<{ persona: string; monto: number }, Error, { usuarioId: number; monto: number }>({
    mutationFn: (datos) => pedir("/cambio", { metodo: "POST", cuerpo: datos }),
    onSettled: useRefrescar(),
  });
}
