"use client";

/**
 * Hooks de la tienda en el Marketplace (SPEC-PROV-003): mis vínculos con
 * proveedores, búsqueda por CUIT, solicitud, cancelación, cambio de sucursal
 * y aceptación de una invitación. El comercio sale siempre de la sesión.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";

export type EstadoVinculo =
  | "PENDIENTE"
  | "APROBADO"
  | "RECHAZADO"
  | "SUSPENDIDO"
  | "BLOQUEADO"
  | "CANCELADO";

/** Perfil público del proveedor (D6, D10). */
export interface PerfilProveedorDto {
  tenantId: number;
  razonSocial: string;
  nombreFantasia: string | null;
  logo: string | null;
  localidad: string | null;
  descripcion: string | null;
}

/** Un proveedor de la tienda con el mismo CUIT que el del comercio (D7). */
export interface ProveedorLocalSugeridoDto {
  id: number;
  razonSocial: string;
  cuit: string;
  mail: string;
  proveedorTenantId: number | null;
}

/** Fila de "Mis proveedores". */
export interface VinculoTiendaDto {
  id: number;
  estado: EstadoVinculo;
  origen: "SOLICITUD" | "INVITACION";
  motivoEstado: string | null;
  mensajeSolicitud: string | null;
  fechaSolicitud: string;
  fechaEstado: string;
  proveedor: PerfilProveedorDto | null;
  sucursalEntrega: { id: number; nombre: string };
  proveedorLocal: { id: number; razonSocial: string } | null;
}

export interface RespuestaBusquedaProveedor {
  proveedor: PerfilProveedorDto | null;
  vinculo?: { id: number; estado: EstadoVinculo; motivoEstado: string | null } | null;
  proveedoresLocalesSugeridos?: ProveedorLocalSugeridoDto[];
}

export type RespuestaInvitacion =
  | { valida: false; mensaje: string }
  | {
      valida: true;
      proveedor: PerfilProveedorDto;
      venceEn: string;
      vinculo: { estado: EstadoVinculo } | null;
      proveedoresLocalesSugeridos: ProveedorLocalSugeridoDto[];
    };

/** Datos que completa la tienda al crear el proveedor local (D7, D13). */
export interface DatosProveedorLocalNuevo {
  mail?: string;
  localidadId?: number;
  condicionIvaId?: number;
}

/** Lo que elige la tienda: un proveedor suyo o uno nuevo (D7). */
export type EleccionProveedorLocalDto =
  | { proveedorId: number }
  | { crear: DatosProveedorLocalNuevo };

/** Error de la API con su estado HTTP, código y detalles (por ejemplo `faltan`). */
export class ErrorApi extends Error {
  constructor(
    mensaje: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(mensaje);
    this.name = "ErrorApi";
  }

  /** Campos que le faltan al proveedor para crear el proveedor local (400, D13). */
  get faltan(): string[] {
    const faltan = (this.details as { faltan?: unknown } | undefined)?.faltan;
    return Array.isArray(faltan) ? faltan.filter((f): f is string => typeof f === "string") : [];
  }
}

/** Lee la respuesta y, si falló, lanza un `ErrorApi` con el mensaje de la API. */
async function leer<T>(res: Response, porDefecto: string): Promise<T> {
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

const enviar = (url: string, method: string, body: unknown) =>
  fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const VINCULOS_TIENDA_QUERY_KEY = ["marketplace", "vinculos"] as const;
const BUSQUEDA_QUERY_KEY = ["marketplace", "busqueda"] as const;
const INVITACION_QUERY_KEY = ["marketplace", "invitacion"] as const;

/** Refresca la lista de vínculos y la última búsqueda. */
function refrescar(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: VINCULOS_TIENDA_QUERY_KEY });
  void queryClient.invalidateQueries({ queryKey: BUSQUEDA_QUERY_KEY });
}

/** Mis vínculos con proveedores (hasta 100: son pocos por tienda). */
export function useMisVinculos() {
  return useQuery<VinculoTiendaDto[], ErrorApi>({
    queryKey: VINCULOS_TIENDA_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/marketplace/vinculos?page=1&limit=100", {
        credentials: "include",
      });
      const cuerpo = await leer<{ data: VinculoTiendaDto[] }>(
        res,
        "No se pudieron cargar tus proveedores",
      );
      return cuerpo.data ?? [];
    },
  });
}

/** Sucursal de la tienda que puede recibir (activa). */
export interface SucursalEntregaDto {
  id: number;
  nombre: string;
  direccion: string | null;
}

/** Sucursales activas para elegir la de entrega, con el permiso de marketplace. */
export function useSucursalesEntrega() {
  return useQuery<SucursalEntregaDto[], ErrorApi>({
    queryKey: ["marketplace", "sucursales"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch("/api/marketplace/sucursales", { credentials: "include" });
      const cuerpo = await leer<{ data: SucursalEntregaDto[] }>(
        res,
        "No se pudieron cargar las sucursales",
      );
      return cuerpo.data ?? [];
    },
  });
}

/** Busca un proveedor por CUIT; solo corre cuando hay un CUIT para buscar. */
export function useBuscarProveedor(cuit: string | null) {
  return useQuery<RespuestaBusquedaProveedor, ErrorApi>({
    queryKey: [...BUSQUEDA_QUERY_KEY, cuit],
    enabled: !!cuit,
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const res = await fetch(
        `/api/marketplace/proveedores/buscar?cuit=${encodeURIComponent(cuit ?? "")}`,
        { credentials: "include" },
      );
      return leer<RespuestaBusquedaProveedor>(res, "No se pudo buscar el proveedor");
    },
  });
}

export interface SolicitudVinculo {
  proveedorTenantId: number;
  sucursalEntregaId: number;
  mensaje?: string;
  proveedorLocal: EleccionProveedorLocalDto;
}

/** Solicita ser cliente de un proveedor (D6). */
export function useSolicitarVinculo() {
  const queryClient = useQueryClient();
  return useMutation<{ vinculo: { id: number; estado: EstadoVinculo } }, ErrorApi, SolicitudVinculo>({
    mutationFn: async (datos) => {
      const res = await enviar("/api/marketplace/vinculos", "POST", datos);
      return leer(res, "No se pudo enviar la solicitud");
    },
    onSuccess: () => refrescar(queryClient),
  });
}

export type CambioVinculo =
  | { id: number; accion: "CANCELAR"; motivo?: string }
  | { id: number; accion: "CAMBIAR_SUCURSAL"; sucursalEntregaId: number };

/** Cancela un vínculo o cambia su sucursal de entrega. */
export function useModificarVinculo() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ErrorApi, CambioVinculo>({
    mutationFn: async (cambio) => {
      const res = await enviar("/api/marketplace/vinculos", "PATCH", cambio);
      return leer(res, "No se pudo modificar el vínculo");
    },
    onSuccess: () => refrescar(queryClient),
  });
}

/** Ve una invitación sin usarla (D4). Una inválida llega como `valida: false`. */
export function useInvitacion(token: string) {
  return useQuery<RespuestaInvitacion, ErrorApi>({
    queryKey: [...INVITACION_QUERY_KEY, token],
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/invitaciones/${encodeURIComponent(token)}`, {
        credentials: "include",
      });
      return leer<RespuestaInvitacion>(res, "No se pudo cargar la invitación");
    },
  });
}

export interface AceptacionInvitacion {
  sucursalEntregaId: number;
  proveedorLocal: EleccionProveedorLocalDto;
}

/** Acepta la invitación (D4): queda `APROBADO` o `PENDIENTE`. */
export function useAceptarInvitacion(token: string) {
  const queryClient = useQueryClient();
  return useMutation<
    { vinculo: { id: number; estado: "APROBADO" | "PENDIENTE" } },
    ErrorApi,
    AceptacionInvitacion
  >({
    mutationFn: async (datos) => {
      const res = await enviar(
        `/api/marketplace/invitaciones/${encodeURIComponent(token)}`,
        "POST",
        datos,
      );
      return leer(res, "No se pudo aceptar la invitación");
    },
    onSuccess: () => {
      refrescar(queryClient);
      void queryClient.invalidateQueries({ queryKey: INVITACION_QUERY_KEY });
    },
  });
}

/** Localidad como la devuelve GET /api/localidades. */
export interface LocalidadOpcion {
  Id: number | string;
  Descripcion: string;
  Departamento?: { Descripcion: string; Provincia?: { Descripcion: string } };
}

/** Busca localidades por nombre (mínimo 2 letras). */
export function useBuscarLocalidades(texto: string) {
  const q = texto.trim();
  return useQuery<LocalidadOpcion[]>({
    queryKey: ["marketplace", "localidades", q],
    enabled: q.length >= 2,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(`/api/localidades?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error("No se pudieron cargar las localidades");
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });
}

/** Condición IVA como la devuelve GET /api/condiciones-iva. */
export interface CondicionIvaOpcion {
  id: number | string;
  descripcion: string;
}

/** Condiciones frente al IVA (la ruta devuelve `Id`/`Descripcion` o `id`/`descripcion`). */
export function useCondicionesIva(habilitado = true) {
  return useQuery<CondicionIvaOpcion[]>({
    queryKey: ["marketplace", "condiciones-iva"],
    enabled: habilitado,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch("/api/condiciones-iva");
      if (!res.ok) throw new Error("No se pudieron cargar las condiciones de IVA");
      const data = await res.json();
      const lista: Array<Record<string, unknown>> = Array.isArray(data)
        ? data
        : (data?.condicionesIva ?? []);
      return lista.map((c) => ({
        id: (c.id ?? c.Id) as number | string,
        descripcion: String(c.descripcion ?? c.Descripcion ?? ""),
      }));
    },
  });
}
