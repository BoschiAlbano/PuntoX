"use client";

/**
 * Hooks y tipos de la pantalla "Tiendas vinculadas" del proveedor (SPEC-PROV-003, T07).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";

export type EstadoVinculo =
  | "PENDIENTE"
  | "APROBADO"
  | "RECHAZADO"
  | "SUSPENDIDO"
  | "BLOQUEADO"
  | "CANCELADO";

export type OrigenVinculo = "SOLICITUD" | "INVITACION";
export type CanalInvitacion = "WHATSAPP" | "EMAIL" | "LINK";
export type EstadoInvitacion = "VIGENTE" | "USADA" | "VENCIDA" | "REVOCADA";

export interface TiendaResumen {
  nombre: string;
  razonSocial: string;
  cuit: string;
  localidad: string | null;
  sucursalEntrega: { id: number; nombre: string; direccion: string | null };
}

export interface ClienteResumen {
  id: number;
  nombre: string;
}

/** Fila del listado de vínculos (`GET /api/portal-proveedor/vinculos`). */
export interface VinculoFila {
  id: number;
  estado: EstadoVinculo;
  origen: OrigenVinculo;
  mensajeSolicitud: string | null;
  motivoEstado: string | null;
  fechaSolicitud: string;
  fechaEstado: string;
  tienda: TiendaResumen | null;
  cliente: ClienteResumen | null;
}

/** Vínculo con los datos completos de la tienda (`?Id=`, D10). */
export interface VinculoDetalle extends Omit<VinculoFila, "tienda"> {
  tienda:
    | (TiendaResumen & {
        tenantId: number;
        nombreFantasia: string | null;
        direccion: string;
        condicionIva: string | null;
        telefono: string | null;
        email: string | null;
      })
    | null;
  clientesSugeridos: { id: number; nombre: string; mail: string }[];
}

/** Fila del listado de invitaciones. */
export interface InvitacionFila {
  id: number;
  cliente: ClienteResumen;
  canal: CanalInvitacion;
  estado: EstadoInvitacion;
  venceEn: string;
  fechaCreacion: string;
  usadaEn: string | null;
  url: string | null;
}

/** Respuesta de crear una invitación (`POST /api/portal-proveedor/invitaciones`). */
export interface InvitacionCreada {
  id: number;
  token: string;
  url: string;
  venceEn: string;
  canal: CanalInvitacion;
  whatsapp?: { telefono: string | null; texto: string };
  emailEnviado?: boolean;
}

export type AccionVinculo =
  | "APROBAR"
  | "RECHAZAR"
  | "SUSPENDER"
  | "BLOQUEAR"
  | "REACTIVAR";

/** Condiciones comerciales del cliente al aprobar (D8). */
export interface CondicionesAprobacion {
  listaPrecioId?: number | null;
  activarCtaCte?: boolean;
  tieneLimiteCompra?: boolean;
  montoMaximoCtaCte?: number;
  diasPlazoPago?: number | null;
}

/** Datos que completa el proveedor al crear el cliente desde la tienda (D13). */
export interface DatosCompletados {
  mail?: string;
  localidadId?: number;
  condicionIvaId?: number;
}

export type ClienteAprobacion =
  | { personaClienteId: number }
  | { crear: DatosCompletados | true };

export interface CambioVinculo {
  id: number;
  accion: AccionVinculo;
  motivo?: string;
  cliente?: ClienteAprobacion;
  condiciones?: CondicionesAprobacion;
}

/** Error de la API con los `details` que mandó (p. ej. `faltan` al crear el cliente). */
export class ErrorApiVinculos extends Error {
  status: number;
  details: unknown;
  constructor(mensaje: string, status: number, details?: unknown) {
    super(mensaje);
    this.name = "ErrorApiVinculos";
    this.status = status;
    this.details = details;
  }

  /** Datos que la API pidió completar (`details.faltan`), si los hay. */
  get faltan(): string[] {
    const faltan = (this.details as { faltan?: unknown } | null | undefined)?.faltan;
    return Array.isArray(faltan) ? faltan.filter((f): f is string => typeof f === "string") : [];
  }
}

/** Lee el cuerpo de una respuesta fallida y arma el error con el mensaje de la API. */
export async function errorDeRespuesta(
  res: Response,
  porDefecto: string,
): Promise<ErrorApiVinculos> {
  const payload = await res.json().catch(() => null);
  const details =
    payload && typeof payload === "object" && payload.error && typeof payload.error === "object"
      ? (payload.error as { details?: unknown }).details
      : undefined;
  return new ErrorApiVinculos(extractErrorMessage(payload, porDefecto), res.status, details);
}

const URL_VINCULOS = "/api/portal-proveedor/vinculos";
const URL_INVITACIONES = "/api/portal-proveedor/invitaciones";

/** Claves de TanStack Query de la pantalla (cada pestaña usa la suya). */
export const VINCULOS_QUERY_KEYS = {
  solicitudes: "vinculos-solicitudes",
  vinculadas: "vinculos-vinculadas",
  invitaciones: "vinculos-invitaciones",
  detalle: "vinculo-detalle",
  vinculoDelCliente: "vinculo-del-cliente",
} as const;

/** Detalle de un vínculo (`?Id=`): datos de la tienda y clientes sugeridos. */
export function useVinculoDetalle(id: number | null) {
  return useQuery<VinculoDetalle>({
    queryKey: [VINCULOS_QUERY_KEYS.detalle, id],
    queryFn: async () => {
      const res = await fetch(`${URL_VINCULOS}?Id=${id}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cargar la solicitud");
      return res.json();
    },
    enabled: id !== null,
  });
}

/** Refresca las tres pestañas y el listado de clientes. */
function useRefrescarTodo() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      VINCULOS_QUERY_KEYS.solicitudes,
      VINCULOS_QUERY_KEYS.vinculadas,
      VINCULOS_QUERY_KEYS.invitaciones,
      VINCULOS_QUERY_KEYS.detalle,
      "clientes-generic",
      "cliente",
    ]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

/** PATCH de un vínculo: aprobar, rechazar, suspender, bloquear o reactivar. */
export function useCambiarVinculo() {
  const refrescar = useRefrescarTodo();
  return useMutation({
    mutationFn: async (cambio: CambioVinculo) => {
      const res = await fetch(URL_VINCULOS, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambio),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo actualizar el vínculo");
      return (await res.json()) as {
        id: number;
        estado: EstadoVinculo;
        cliente: ClienteResumen | null;
        clienteCreado: boolean;
      };
    },
    onSuccess: refrescar,
  });
}

/** POST de una invitación para un cliente por el canal elegido. */
export function useCrearInvitacion() {
  const refrescar = useRefrescarTodo();
  return useMutation({
    mutationFn: async (datos: { personaClienteId: number; canal: CanalInvitacion }) => {
      const res = await fetch(URL_INVITACIONES, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo crear la invitación");
      return (await res.json()) as InvitacionCreada;
    },
    onSuccess: refrescar,
  });
}

/** DELETE de una invitación vigente (la revoca). */
export function useRevocarInvitacion() {
  const refrescar = useRefrescarTodo();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`${URL_INVITACIONES}?Id=${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo revocar la invitación");
      return res.json();
    },
    onSuccess: refrescar,
  });
}

/**
 * Copia un texto al portapapeles. Devuelve `false` si el navegador no deja
 * (sin permiso o sin HTTPS).
 */
export async function copiarAlPortapapeles(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** `https://wa.me/{telefono}?text=…`; sin teléfono, `wa.me` sin número y se elige el contacto. */
export function urlWhatsapp(telefono: string | null, texto: string): string {
  return `https://wa.me/${telefono ?? ""}?text=${encodeURIComponent(texto)}`;
}
