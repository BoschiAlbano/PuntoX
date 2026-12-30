"use client";

/** Hooks de Preventa › Cargas (SPEC-CALLE-002 D16, D17, D19). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PEDIDO_DETALLE_QUERY_KEY,
  PEDIDOS_QUERY_KEY,
} from "@/components/portal-proveedor/pedidos/claves";
import type {
  CargaPreventistaDetalle,
  CargaPreventistaFila,
  registrarSalida,
  registrarVuelta,
} from "@/lib/calle/cargaPreventista";
import type { deshacerEntrega } from "@/lib/calle/entrega";
import { pedir } from "./usePreventa";

const URL = "/api/portal-proveedor/preventa/cargas";
export const CARGAS_POR_PAGINA = 20;

/** Las fechas llegan como texto. */
export type Carga = Omit<CargaPreventistaFila, "fechaSalida" | "fechaVuelta"> & {
  fechaSalida: string;
  fechaVuelta: string | null;
};
export type EntregaDeLaCarga = Omit<CargaPreventistaDetalle["pedidos"][number], "fecha"> & {
  fecha: string | null;
};
export type CargaConEntregas = Carga & { pedidos: EntregaDeLaCarga[] };
export type EstadoCarga = Carga["estado"];

export const useCargas = (f: { estado: EstadoCarga | null; preventistaId: number | null; page: number }) =>
  useQuery({
    queryKey: ["preventa-cargas", f.estado, f.preventistaId, f.page],
    // Lo que se entrega en la calle cambia lo que queda en la carga
    refetchOnMount: true,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(f.page), limit: String(CARGAS_POR_PAGINA) });
      if (f.estado) params.set("estado", f.estado);
      if (f.preventistaId) params.set("preventistaId", String(f.preventistaId));
      return pedir<{ data: Carga[]; pagination: { total: number; totalPages: number } }>(
        `${URL}?${params}`,
        "No se pudieron cargar las cargas",
      );
    },
  });

export const useCarga = (id: number) =>
  useQuery({
    queryKey: ["preventa-cargas", "detalle", id],
    refetchOnMount: true,
    queryFn: () => pedir<CargaConEntregas>(`${URL}?Id=${id}`, "No se pudo cargar la carga"),
  });

/** Un cambio en una carga refresca la preventa y los pedidos. */
function useCambioDeCarga<Entrada, Salida>(hacer: (entrada: Entrada) => Promise<Salida>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: hacer,
    onSuccess: () =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey: [clave] }) =>
          String(clave).startsWith("preventa-") ||
          clave === PEDIDOS_QUERY_KEY ||
          clave === PEDIDO_DETALLE_QUERY_KEY,
      }),
  });
}

export const useRegistrarSalida = () =>
  useCambioDeCarga(
    (cuerpo: {
      clave: string;
      preventistaUsuarioId: number;
      renglones: { articuloId: number; cantidad: number }[];
    }) =>
      pedir<Awaited<ReturnType<typeof registrarSalida>>>(URL, "No se pudo registrar la salida", cuerpo, "POST"),
  );

export const useRegistrarVuelta = () =>
  useCambioDeCarga(
    (cuerpo: {
      id: number;
      renglones: { articuloId: number; cantidadVuelta: number }[];
      observacion?: string;
      confirmarDeMas?: boolean;
    }) =>
      pedir<Awaited<ReturnType<typeof registrarVuelta>>>(URL, "No se pudo registrar la vuelta", {
        ...cuerpo,
        accion: "VUELTA",
      }),
  );

export const useDeshacerEntrega = () =>
  useCambioDeCarga((cuerpo: { id: number; pedidoId: number }) =>
    pedir<Awaited<ReturnType<typeof deshacerEntrega>>>(URL, "No se pudo deshacer la entrega", {
      ...cuerpo,
      accion: "DESHACER_ENTREGA",
    }),
  );
