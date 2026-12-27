"use client";

/**
 * Tipos y mutaciones de la pantalla de publicaciones del proveedor (SPEC-PROV-004, T07).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { tipoComercioDe } from "@/lib/tenant/modulos";

/** PUBLICA: además de las tiendas vinculadas, se ve en Explorar proveedores (PROV-011). */
export type VisibilidadPublicacion = "PUBLICA" | "SOLO_CLIENTES" | "PAUSADA";
export type ModoMostrarStock = "EXACTO" | "RANGO";

/** Dónde se completa la categoría del rubro (aviso SIN_CATEGORIA y errores 400). */
export const RUTA_CATEGORIAS = "/portal-proveedor/categorias";

export interface AvisoPublicacionDto {
  tipo: "SIN_PRECIO" | "DADO_DE_BAJA" | "NO_PUBLICABLE" | "SIN_LISTAS" | "SIN_CATEGORIA";
  texto: string;
  listaId?: number;
}

/** Fila de `GET /api/portal-proveedor/publicaciones`. */
export interface PublicacionFila {
  id: number;
  articulo: {
    id: number;
    codigo: number | string | null;
    codigoBarra: string | null;
    descripcion: string;
    foto: string | null;
    marca: string | null;
    rubro: string | null;
    descuentaStock: boolean;
    dadoDeBaja: boolean;
  };
  visibilidad: VisibilidadPublicacion;
  nombreUnidadVenta: string;
  unidadesPorBulto: number;
  cantidadMinima: number;
  multiploVenta: number;
  mostrarStock: ModoMostrarStock;
  permitePedirSinStock: boolean;
  descripcionLarga: string | null;
  quitada: boolean;
  fechaPublicacion: string;
  /** Stock del depósito de pedidos (`null` si el proveedor no tiene perfil). */
  disponible: number | null;
  /** Precio de la lista por defecto (`null` sin precio o sin lista). */
  precio: number | null;
  lista: { id: number; nombre: string } | null;
  avisos: AvisoPublicacionDto[];
}

/** Fila para `GenericCrud`, que pide un `Id`. */
export type PublicacionRow = PublicacionFila & { Id: number };

/** Cuerpo de la configuración común (`POST` de alta), con los valores ya numéricos. */
export interface ConfiguracionPublicacionApi {
  visibilidad: VisibilidadPublicacion;
  nombreUnidadVenta: string;
  unidadesPorBulto: number;
  cantidadMinima: number;
  multiploVenta: number;
  mostrarStock: ModoMostrarStock;
  permitePedirSinStock: boolean;
  descripcionLarga?: string | null;
}

export interface ResultadoAlta {
  publicadas: number;
  republicadas: number;
  yaPublicadas: number;
  rechazadas: { articuloId: number; descripcion: string | null; motivo: string }[];
}

/** El `cambios` de la acción masiva: exactamente un grupo (PD6). */
export type CambiosMasivos =
  | { visibilidad: VisibilidadPublicacion }
  | { cantidadMinima: number; multiploVenta: number }
  | { nombreUnidadVenta: string; unidadesPorBulto: number }
  | { quitar: true };

const URL_PUBLICACIONES = "/api/portal-proveedor/publicaciones";

/** Clave de TanStack Query de la tabla (las mutaciones la invalidan). */
export const PUBLICACIONES_QUERY_KEY = "publicaciones-generic";

/** Arma el error con el mensaje de la API; en un 400 de Zod, el de la primera validación. */
export async function errorDeRespuesta(res: Response, porDefecto: string): Promise<Error> {
  const payload = await res.json().catch(() => null);
  const error = payload && typeof payload === "object" ? payload.error : null;
  const detalle = error?.details?.issues?.[0]?.message;
  const mensaje =
    (typeof detalle === "string" && detalle) ||
    (typeof error?.message === "string" && error.message) ||
    (typeof error === "string" && error) ||
    porDefecto;
  return new Error(mensaje);
}

async function enviar<T>(
  metodo: "POST" | "PATCH",
  cuerpo: unknown,
  mensajeError: string,
): Promise<T> {
  const res = await fetch(URL_PUBLICACIONES, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  if (!res.ok) throw await errorDeRespuesta(res, mensajeError);
  return (await res.json()) as T;
}

/** Refresca la tabla de publicaciones. */
function useRefrescar() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [PUBLICACIONES_QUERY_KEY] });
}

/** POST: publica varios artículos con una configuración común. */
export function usePublicarArticulos() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: {
      articuloIds: number[];
      configuracion: ConfiguracionPublicacionApi;
      avisarSeguidores?: boolean;
    }) =>
      enviar<ResultadoAlta>("POST", datos, "No se pudieron publicar los artículos"),
    onSuccess: refrescar,
  });
}

/** PATCH `{ id, ...campos }`: edita una publicación. */
export function useEditarPublicacion() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: { id: number } & Partial<ConfiguracionPublicacionApi>) =>
      enviar<PublicacionFila>("PATCH", datos, "No se pudo guardar la publicación"),
    onSuccess: refrescar,
  });
}

/** PATCH `{ ids, cambios }`: acción masiva (pausar, reanudar, cantidades, unidad, quitar). */
export function useAccionMasiva() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: { ids: number[]; cambios: CambiosMasivos }) =>
      enviar<{ actualizadas: number }>("PATCH", datos, "No se pudo aplicar el cambio"),
    onSuccess: refrescar,
  });
}

/** DELETE `?Id=`: alterna quitar y volver a publicar. */
export function useAlternarPublicacion() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`${URL_PUBLICACIONES}?Id=${id}`, { method: "DELETE" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cambiar la publicación");
      return (await res.json()) as { success: boolean; id: number; quitada: boolean };
    },
    onSuccess: refrescar,
  });
}

/**
 * Qué puede hacer el usuario con las publicaciones: `esProveedor` según el tipo de
 * comercio y `puedePublicar` si es administrador o tiene `publicaciones:set`.
 */
export function usePermisoPublicar() {
  const esProveedor = useUserStore((s) => tipoComercioDe(s.tenant?.Tipo) === "PROVEEDOR");
  const puedePublicar = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("publicaciones:set"),
  );
  return { esProveedor, puedePublicar };
}
