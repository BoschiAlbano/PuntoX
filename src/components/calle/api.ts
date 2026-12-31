"use client";

/** Datos de las pantallas de `/calle` (SPEC-CALLE-002). El comercio y el usuario salen de la sesión. */
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ArticuloCalle } from "@/lib/calle/articulos";
import type { MiCarga as CargaDelPreventista } from "@/lib/calle/cargaPreventista";
import type { MiCarga as HojaCarga, FilaMiCarga } from "@/lib/calle/cargas";
import type { CuentaParaCobrar } from "@/lib/calle/cobro";
import type { FichaCliente } from "@/lib/calle/ficha";
import type { MiParada } from "@/lib/calle/parada";
import type { MiPedido, PedidoCalle } from "@/lib/calle/pedido";
import type { MiRendicion } from "@/lib/calle/rendicion";
import type { ClienteBuscado, RutaDeHoy } from "@/lib/calle/ruta";
import { useUserStore } from "@/store/useUserStore";

/** Cómo llega un tipo del servidor: las fechas son texto. */
export type EnJson<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? EnJson<U>[]
    : T extends object
      ? { [K in keyof T]: EnJson<T[K]> }
      : T;

export type Ruta = EnJson<RutaDeHoy>;
export type ClienteDeCartera = EnJson<ClienteBuscado>;
export type Ficha = EnJson<FichaCliente>;
export type Pedido = EnJson<PedidoCalle>;
export type FilaPedido = EnJson<MiPedido>;
export type Articulo = EnJson<ArticuloCalle>;
export type FilaCarga = EnJson<FilaMiCarga>;
export type Carga = EnJson<HojaCarga>;
export type Parada = EnJson<MiParada>;
export type Cuenta = EnJson<CuentaParaCobrar>;
export type Rendicion = EnJson<MiRendicion>;

/** Error de la API con lo que la pantalla necesita para decidir. `status` 0: no hubo respuesta. */
export class ErrorCalle extends Error {
  constructor(
    mensaje: string,
    readonly status: number,
    readonly code?: string,
    readonly motivo?: string,
    readonly detalles?: Record<string, unknown>,
  ) {
    super(mensaje);
  }
}

/** Con mala señal, un pedido puede quedar colgado: después de esto se da por cortado. */
const ESPERA_MAXIMA = 30_000;

export async function pedirCalle<T>(
  ruta: string,
  envio?: { metodo: "POST" | "PUT" | "PATCH"; cuerpo: unknown },
): Promise<T> {
  const esFormulario = envio?.cuerpo instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api/calle/${ruta}`, {
      credentials: "include",
      signal: AbortSignal.timeout?.(ESPERA_MAXIMA),
      ...(envio && {
        method: envio.metodo,
        ...(!esFormulario && { headers: { "Content-Type": "application/json" } }),
        body: esFormulario ? (envio.cuerpo as FormData) : JSON.stringify(envio.cuerpo),
      }),
    });
  } catch {
    throw new ErrorCalle("No hay conexión. Revisá la señal y probá de nuevo", 0);
  }
  if (!res.ok) {
    const error = (await res.json().catch(() => null))?.error;
    throw new ErrorCalle(
      error?.message ?? "Algo salió mal. Probá de nuevo",
      res.status,
      error?.code,
      error?.details?.motivo,
      error?.details,
    );
  }
  return res.json();
}

/** JSON, o un formulario con el mismo JSON en `datos` si hay foto. */
export function conFoto(datos: object, foto: File | null): unknown {
  if (!foto) return datos;
  const form = new FormData();
  form.set("datos", JSON.stringify(datos));
  form.set("foto", foto);
  return form;
}

/**
 * Sin señal, `networkMode: "always"` hace fallar la consulta en vez de dejarla en pausa, así la
 * pantalla lo dice. Siempre se vuelve a pedir al abrir: entre pantalla y pantalla cambian los estados.
 */
const OPCIONES = {
  networkMode: "always",
  staleTime: 0,
  refetchOnMount: true,
  retryOnMount: true,
  placeholderData: undefined,
} as const;

/** Un error que el servidor ya decidió no cambia por insistir. */
const retry = (veces: number, error: Error) =>
  veces < 1 && error instanceof ErrorCalle && error.status >= 500;

export const useRutaDeHoy = () =>
  useQuery({
    ...OPCIONES,
    retry,
    refetchOnWindowFocus: true,
    queryKey: ["calle", "ruta"],
    queryFn: () => pedirCalle<Ruta>("ruta"),
  });

export const useFicha = (id: number) =>
  useQuery({
    ...OPCIONES,
    retry,
    queryKey: ["calle", "ficha", id],
    queryFn: () => pedirCalle<Ficha>(`clientes/${id}`),
  });

export const usePedidoCalle = (id: number | null) =>
  useQuery({
    ...OPCIONES,
    retry,
    enabled: id !== null,
    queryKey: ["calle", "pedido", id],
    queryFn: () => pedirCalle<Pedido>(`pedidos/${id}`),
  });

/** Una lectura simple de `/api/calle/<ruta>`, con la ruta como clave. */
const useLectura = <T>(ruta: string, enabled = true) =>
  useQuery({
    ...OPCIONES,
    retry,
    enabled,
    queryKey: ["calle", ruta],
    queryFn: () => pedirCalle<T>(ruta),
  });

export const useMisCargas = () => useLectura<{ data: FilaCarga[] }>("cargas");
export const useMiCarga = (id: number | null) => useLectura<Carga>(`cargas/${id}`, id !== null);
export const useMiParada = (id: number) => useLectura<Parada>(`paradas/${id}`);
/** La mercadería que lleva para entregar en el momento o vender (SPEC-CALLE-002 D16, SPEC-CALLE-004). */
export const useCargaPropia = (habilitada = true) =>
  useLectura<EnJson<CargaDelPreventista>>("carga", habilitada);
export const useMiRendicion = () => useLectura<Rendicion>("rendicion");
export const useCuenta = (clienteId: number) => useLectura<Cuenta>(`cobros?clienteId=${clienteId}`);
export const useConceptosGasto = () => useLectura<{ data: { id: number; nombre: string }[] }>("gastos");

interface Pagina<T> {
  data: T[];
  pagination: { total: number; page: number; totalPages: number };
}

/** Lista con "Ver más". */
export function useLista<T>(clave: unknown[], url: string, habilitada = true) {
  const consulta = useInfiniteQuery({
    ...OPCIONES,
    retry,
    enabled: habilitada,
    queryKey: ["calle", ...clave],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => pedirCalle<Pagina<T>>(`${url}page=${pageParam}`),
    getNextPageParam: ({ pagination: p }) => (p.page < p.totalPages ? p.page + 1 : undefined),
  });
  return {
    consulta,
    filas: consulta.data?.pages.flatMap((p) => p.data) ?? [],
    total: consulta.data?.pages[0].pagination.total ?? 0,
  };
}

export const useMiCartera = (q: string, habilitada = true) =>
  useLista<ClienteDeCartera>(["cartera", q], `clientes?q=${encodeURIComponent(q)}&`, habilitada);

export const useMisPedidos = () => useLista<FilaPedido>(["mis-pedidos"], "pedidos?");

/** Una visita o un pedido cambia la ruta, la ficha y las listas. */
export function useRefrescarCalle() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["calle"] });
}

export function usePermisoCalle() {
  const administra = useUserStore((s) =>
    s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN"),
  );
  const permisos = useUserStore((s) => s.permissions);
  const tiene = (permiso: string) => administra || permisos.includes(permiso);
  return {
    esPreventista: tiene("calle_preventa:get"),
    esRepartidor: tiene("calle_reparto:get"),
    /** Vende lo que lleva en el vehículo (SPEC-CALLE-004) */
    esVendedor: tiene("calle_autoventa:get"),
    puedeEscribir: tiene("calle_preventa:set"),
    puedeRepartir: tiene("calle_reparto:set"),
    puedeVender: tiene("calle_autoventa:set"),
    puedeInvitar: tiene("vinculos:set"),
  };
}
