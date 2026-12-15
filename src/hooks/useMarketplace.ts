"use client";

/**
 * Hooks de la tienda en el Marketplace (SPEC-PROV-003): mis vínculos con
 * proveedores, búsqueda por CUIT, solicitud, cancelación, cambio de sucursal
 * y aceptación de una invitación. El comercio sale siempre de la sesión.
 */
import {
  keepPreviousData,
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
const CATALOGO_QUERY_KEY = ["marketplace", "catalogo"] as const;
const PERFIL_PROVEEDOR_QUERY_KEY = ["marketplace", "proveedor"] as const;

/** Refresca la lista de vínculos y la última búsqueda. */
function refrescar(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: VINCULOS_TIENDA_QUERY_KEY });
  void queryClient.invalidateQueries({ queryKey: BUSQUEDA_QUERY_KEY });
  // Un vínculo nuevo o cancelado cambia lo que se ve en el catálogo
  void queryClient.invalidateQueries({ queryKey: CATALOGO_QUERY_KEY });
  void queryClient.invalidateQueries({ queryKey: PERFIL_PROVEEDOR_QUERY_KEY });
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

// ---------------------------------------------------------------------------
// Catálogo de la tienda (SPEC-PROV-004, D10, D14, D17)
// ---------------------------------------------------------------------------

export type TipoStockCatalogo = "DISPONIBLE" | "POCAS" | "SIN_STOCK";

/** Un artículo publicado por un proveedor, como lo ve la tienda (`ItemCatalogo` de la API). */
export interface ItemCatalogoDto {
  publicacionId: number;
  proveedor: { id: number; nombre: string };
  descripcion: string;
  descripcionLarga: string | null;
  foto: string | null;
  codigoBarra: string;
  marca: string;
  rubro: string;
  alicuotaIva: number;
  unidadVenta: { nombre: string; unidades: number };
  cantidadMinima: number;
  multiploVenta: number;
  /** Precio de la unidad de venta (la caja), con IVA. */
  precio: number;
  precioPorUnidad: number;
  /** Solo si la tienda es Responsable Inscripta. */
  precioSinIva: number | null;
  stock: { tipo: TipoStockCatalogo; cantidad?: number; texto: string };
}

export interface OpcionFiltroCatalogoDto {
  id: number;
  nombre: string;
}

export interface FiltrosCatalogoDto {
  proveedores: Array<OpcionFiltroCatalogoDto & { disponible: boolean }>;
  marcas: OpcionFiltroCatalogoDto[];
  rubros: OpcionFiltroCatalogoDto[];
}

export interface RespuestaCatalogo {
  data: ItemCatalogoDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  filtros: FiltrosCatalogoDto;
  sinProveedores: boolean;
}

/** Lo que se le pide al catálogo (todo opcional). */
export interface ConsultaCatalogo {
  q?: string;
  proveedorId?: number;
  marcaId?: number;
  rubroId?: number;
  orden?: "az" | "nuevos";
  page?: number;
  limit?: number;
}

/** Catálogo de los proveedores vinculados; mantiene la página anterior mientras carga la nueva. */
export function useCatalogo(consulta: ConsultaCatalogo) {
  return useQuery<RespuestaCatalogo, ErrorApi>({
    queryKey: [...CATALOGO_QUERY_KEY, consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      const q = consulta.q?.trim();
      if (q) params.set("q", q);
      if (consulta.proveedorId) params.set("proveedorId", String(consulta.proveedorId));
      if (consulta.marcaId) params.set("marcaId", String(consulta.marcaId));
      if (consulta.rubroId) params.set("rubroId", String(consulta.rubroId));
      if (consulta.orden) params.set("orden", consulta.orden);
      params.set("page", String(consulta.page ?? 1));
      params.set("limit", String(consulta.limit ?? 12));
      const res = await fetch(`/api/marketplace/catalogo?${params.toString()}`, {
        credentials: "include",
      });
      return leer<RespuestaCatalogo>(res, "No se pudo cargar el catálogo");
    },
  });
}

/** Perfil de un proveedor vinculado y estado del vínculo. */
export interface PerfilProveedorMarketplaceDto {
  id: number;
  nombre: string;
  perfil: {
    logo: string | null;
    razonSocial: string;
    nombreFantasia: string | null;
    localidad: string | null;
    descripcion: string | null;
  } | null;
  estadoVinculo: "APROBADO" | "SUSPENDIDO";
  motivoEstado: string | null;
  /** `false` si el proveedor no puede mostrar su catálogo (Q6). */
  disponible: boolean;
}

/** Perfil del proveedor para su página; sin vínculo visible la API responde 404 (`ErrorApi.status`). */
export function usePerfilProveedorMarketplace(id: number) {
  return useQuery<PerfilProveedorMarketplaceDto, ErrorApi>({
    queryKey: [...PERFIL_PROVEEDOR_QUERY_KEY, id],
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/proveedores/${id}`, { credentials: "include" });
      return leer<PerfilProveedorMarketplaceDto>(res, "No se pudo cargar el proveedor");
    },
  });
}
