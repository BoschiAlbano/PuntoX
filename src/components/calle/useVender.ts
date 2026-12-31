"use client";

/** Clientes, artículos de la carga, precios y envío de una autoventa (SPEC-CALLE-004 D4 a D7, R7). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/useDebounce";
import type {
  articulosDeAutoventa,
  AutoventaRegistrada,
  ClienteParaVender,
  ValidacionAutoventa,
} from "@/lib/calle/autoventa";
import type { AutoventaInput } from "@/lib/validations/calle.schema";
import type { RenglonVenta, useVentaCalle } from "@/store/useVentaCalle";
import { ErrorCalle, pedirCalle, useLista, useRefrescarCalle, type EnJson } from "./api";

export type Validacion = EnJson<ValidacionAutoventa>;
export type VentaHecha = EnJson<AutoventaRegistrada>;
type Articulos = EnJson<Awaited<ReturnType<typeof articulosDeAutoventa>>>;
export type ArticuloVenta = Articulos["articulos"][number];

const FRESCO = { networkMode: "always", staleTime: 0, refetchOnMount: true, retryOnMount: true, retry: false } as const;

export const useClientesParaVender = (q: string) =>
  useLista<ClienteParaVender>(["autoventa-clientes", q], `autoventa/clientes?q=${encodeURIComponent(q)}&`, q !== "");

const urlArticulos = (clienteId: number, q: string) =>
  `autoventa?clienteId=${clienteId}&q=${encodeURIComponent(q)}`;

export const useArticulosDeLaCarga = (clienteId: number, q: string) =>
  useQuery({
    ...FRESCO,
    queryKey: ["calle", "autoventa-articulos", clienteId, q],
    placeholderData: (anterior: Articulos | undefined) => anterior,
    queryFn: () => pedirCalle<Articulos>(urlArticulos(clienteId, q)),
  });

export const buscarCodigoDeVenta = (clienteId: number, codigo: string) =>
  pedirCalle<Articulos>(urlArticulos(clienteId, codigo));

/** Solo artículo y cantidad: el teléfono no manda precios. */
export const paraEnviar = (renglones: readonly RenglonVenta[]) =>
  renglones.map(({ articuloId, cantidad }) => ({ articuloId, cantidad }));

/** Precios, total y condiciones de lo que está en pantalla. */
export function useValidarVenta(clienteId: number, renglones: readonly RenglonVenta[]) {
  const actual = JSON.stringify(paraEnviar(renglones));
  const consultado = useDebounce(actual, 350);
  const hay = renglones.length > 0;
  const consulta = useQuery({
    ...FRESCO,
    enabled: hay && consultado !== "[]",
    queryKey: ["calle", "autoventa-validar", clienteId, consultado],
    // Mientras se recalcula se ven los precios anteriores, pero no se puede seguir
    placeholderData: (anterior: Validacion | undefined) => anterior,
    queryFn: () =>
      pedirCalle<Validacion>("autoventa?validar=true", {
        metodo: "POST",
        cuerpo: { clienteId, renglones: JSON.parse(consultado) },
      }),
  });
  const calculando = hay && (actual !== consultado || consulta.isFetching);
  return {
    datos: hay ? consulta.data : undefined,
    vigente: hay && !calculando && !consulta.isPlaceholderData && !consulta.error,
    calculando,
    error: consulta.isFetching ? null : consulta.error,
    reintentar: consulta.refetch,
  };
}

/** Estas respuestas no dicen si un envío anterior, sin respuesta, se guardó. */
const noAclara = (e: ErrorCalle) => [401, 403, 408, 429].includes(e.status) || e.motivo === "CONCURRENCIA";

/** Registra la venta. Sin respuesta, lo enviado queda en el teléfono y solo se puede reintentar. */
export function useRegistrarVenta(
  { marcarEnviada, borrar }: Pick<ReturnType<typeof useVentaCalle>, "marcarEnviada" | "borrar">,
  onHecha: (venta: VentaHecha) => void,
) {
  const refrescar = useRefrescarCalle();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    // Reintentar lo decide la persona
    retry: false,
    mutationFn: (p: { datos: AutoventaInput; esReintento: boolean }) => {
      // Antes de salir, por si se cierra la pantalla sin saber si llegó
      marcarEnviada(p.datos);
      return pedirCalle<VentaHecha>("autoventa", { metodo: "POST", cuerpo: p.datos });
    },
    onSuccess: (venta) => {
      onHecha(venta);
      borrar();
      void refrescar();
    },
    onError: (e, { esReintento }) => {
      const sinRespuesta = !(e instanceof ErrorCalle) || e.status === 0 || e.status >= 500;
      if (sinRespuesta || (esReintento && noAclara(e))) return;
      // El servidor contestó que no: no se guardó y se puede corregir
      marcarEnviada(null);
      void queryClient.invalidateQueries({ queryKey: ["calle"] });
    },
  });
}
