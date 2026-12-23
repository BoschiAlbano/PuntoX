"use client";

/**
 * Hooks de la pantalla de recepción de la tienda (SPEC-PROV-009): la pantalla y sus acciones
 * (contar, confirmar, marcar como recibido), la búsqueda de artículos de la tienda y el alta de
 * "Crear artículo". Todo con TanStack Query, invalidando las keys de los pedidos de la tienda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, PEDIDOS_TIENDA_QUERY_KEY } from "@/hooks/useMarketplace";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { useUserStore } from "@/store/useUserStore";
import type {
  AccionRecepcion,
  ArticuloElegido,
  RenglonParaEnviar,
  RespuestaRecepcionDto,
} from "./tipos";

/** La key de la pantalla de recepción de un pedido (cuelga de las de los pedidos de la tienda). */
export const recepcionQueryKey = (id: number) => [...PEDIDOS_TIENDA_QUERY_KEY, "recepcion", id] as const;

/** Lee la respuesta y, si falló, lanza un `ErrorApi` con el mensaje que devolvió la API. */
export async function leerRespuesta<T>(res: Response, porDefecto: string): Promise<T> {
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (payload as { error?: { code?: string; details?: unknown } } | null)?.error;
    throw new ErrorApi(
      extractErrorMessage(payload, porDefecto),
      res.status,
      typeof error === "object" ? error?.code : undefined,
      typeof error === "object" ? error?.details : undefined,
    );
  }
  return payload as T;
}

const enviarJson = (url: string, method: string, body: unknown) =>
  fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/** `GET /api/marketplace/pedidos/[id]/recepcion`. Uno ajeno o inexistente responde 404. */
export function usePantallaRecepcion(id: number) {
  return useQuery<RespuestaRecepcionDto, ErrorApi>({
    queryKey: recepcionQueryKey(id),
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/pedidos/${id}/recepcion`, { credentials: "include" });
      return leerRespuesta<RespuestaRecepcionDto>(res, "No se pudo cargar la recepción");
    },
  });
}

export interface PedidoDeAccion {
  accion: AccionRecepcion;
  renglones?: RenglonParaEnviar[];
  formasPago?: { tipoPago: number; monto: number }[];
}

/** `POST …/recepcion`: guarda el conteo, confirma o marca como recibido. */
export function useAccionRecepcion(id: number) {
  const queryClient = useQueryClient();
  return useMutation<{ accion: AccionRecepcion }, ErrorApi, PedidoDeAccion>({
    mutationFn: async (datos) => {
      const res = await enviarJson(`/api/marketplace/pedidos/${id}/recepcion`, "POST", datos);
      return leerRespuesta(res, "No se pudo guardar la recepción");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PEDIDOS_TIENDA_QUERY_KEY });
    },
  });
}

/** `true` si el usuario puede crear artículos (`productos:set`; el administrador siempre). */
export function usePuedeCrearArticulos(): boolean {
  const { permissions, roles } = useUserStore();
  return (
    roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
    permissions.includes("productos:set")
  );
}

interface ProductoDeCompras {
  Id: number;
  Codigo: number;
  CodigoBarra: string;
  Descripcion: string;
  PrecioCosto: number;
  PreciosLista?: {
    ListaPrecioId: number;
    PorcentajeGanancia: number;
    PrecioFinal: number;
    ListaPrecio?: { Nombre: string };
  }[];
}

/** El artículo tal como lo devuelve la búsqueda de compras, en la forma que usa la pantalla. */
export function articuloDeCompras(p: ProductoDeCompras): ArticuloElegido {
  return {
    id: Number(p.Id),
    codigo: p.Codigo,
    descripcion: p.Descripcion,
    codigoBarra: p.CodigoBarra,
    precioCosto: Number(p.PrecioCosto ?? 0),
    precios: (p.PreciosLista ?? []).map((l) => ({
      listaPrecioId: Number(l.ListaPrecioId),
      lista: l.ListaPrecio?.Nombre ?? "Lista",
      porcentajeGanancia: Number(l.PorcentajeGanancia),
      precioActual: Number(l.PrecioFinal),
    })),
  };
}

/** Busca artículos de la tienda por código o nombre (el mismo buscador de compras). */
export function useBuscarArticulos(texto: string) {
  const q = texto.trim();
  return useQuery<ArticuloElegido[], Error>({
    queryKey: ["marketplace", "recepcion", "buscar-articulos", q],
    enabled: q.length >= 2,
    staleTime: 10_000,
    queryFn: async () => {
      const params = new URLSearchParams({ q, page: "1", limit: "8" });
      const res = await fetch(`/api/compras/productos?${params.toString()}`, { credentials: "include" });
      const cuerpo = await leerRespuesta<{ data?: ProductoDeCompras[] }>(res, "No se pudo buscar");
      return (cuerpo.data ?? []).map(articuloDeCompras);
    },
  });
}

export interface OpcionCatalogo {
  id: number;
  texto: string;
  porcentaje?: number;
}

async function leerCatalogo(url: string, texto: (x: Record<string, unknown>) => string): Promise<OpcionCatalogo[]> {
  const res = await fetch(url, { credentials: "include" });
  const cuerpo = await leerRespuesta<{ data?: Record<string, unknown>[] }>(res, "No se pudo cargar la lista");
  return (cuerpo.data ?? []).map((x) => ({
    id: Number(x.Id),
    texto: texto(x),
    porcentaje: x.Porcentaje === undefined ? undefined : Number(x.Porcentaje),
  }));
}

/** Rubros, marcas, unidades de medida, IVA, listas de precios y próximo código, para "Crear artículo". */
export function useCatalogosArticulo(habilitado: boolean) {
  const base = { enabled: habilitado, staleTime: 60_000, retry: false } as const;
  const rubros = useQuery({
    ...base,
    queryKey: ["marketplace", "recepcion", "rubros"],
    queryFn: () => leerCatalogo("/api/rubros", (x) => String(x.Descripcion)),
  });
  const marcas = useQuery({
    ...base,
    queryKey: ["marketplace", "recepcion", "marcas"],
    queryFn: () => leerCatalogo("/api/marcas", (x) => String(x.Descripcion)),
  });
  const unidades = useQuery({
    ...base,
    queryKey: ["marketplace", "recepcion", "unidades"],
    queryFn: () => leerCatalogo("/api/unidades-medidas", (x) => String(x.Descripcion)),
  });
  const ivas = useQuery({
    ...base,
    queryKey: ["marketplace", "recepcion", "ivas"],
    queryFn: () => leerCatalogo("/api/ivas", (x) => String(x.Descripcion)),
  });
  const listas = useQuery({
    ...base,
    queryKey: ["marketplace", "recepcion", "listas"],
    queryFn: () => leerCatalogo("/api/listas-precios", (x) => String(x.Nombre)),
  });
  const codigo = useQuery({
    ...base,
    staleTime: 0,
    queryKey: ["marketplace", "recepcion", "ultimo-codigo"],
    queryFn: async () => {
      const res = await fetch("/api/productos/ultimo-codigo", { credentials: "include" });
      const cuerpo = await leerRespuesta<{ ultimoCodigo: number }>(res, "No se pudo pedir el código");
      return Number(cuerpo.ultimoCodigo);
    },
  });
  return {
    rubros,
    marcas,
    unidades,
    ivas,
    listas,
    codigo,
    cargando: [rubros, marcas, unidades, ivas, listas, codigo].some((q) => q.isLoading),
    error: [rubros, marcas, unidades, ivas, listas, codigo].find((q) => q.isError)?.error ?? null,
  };
}

export interface DatosArticuloNuevo {
  MarcaId: number;
  RubroId: number;
  UnidadMedidaId: number;
  IvaId: number;
  Codigo: number;
  CodigoBarra: string;
  CodigoBarraGenerado: boolean;
  Descripcion: string;
  PrecioCosto: number;
  PreciosLista: { ListaPrecioId: number; PorcentajeGanancia: number; PrecioFinal: number }[];
}

/** Alta de siempre: `POST /api/productos` (pide `productos:set`). Devuelve el id del artículo creado. */
export function useCrearArticulo() {
  const queryClient = useQueryClient();
  return useMutation<{ id: number }, ErrorApi, DatosArticuloNuevo>({
    mutationFn: async (datos) => {
      const res = await enviarJson("/api/productos", "POST", datos);
      const cuerpo = await leerRespuesta<{ producto: { Id: number | string } }>(res, "No se pudo crear el artículo");
      return { id: Number(cuerpo.producto.Id) };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["productos"] });
      void queryClient.invalidateQueries({ queryKey: ["marketplace", "recepcion", "ultimo-codigo"] });
    },
  });
}
