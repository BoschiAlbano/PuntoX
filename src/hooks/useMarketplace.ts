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
import { useDebounce } from "@/hooks/useDebounce";
import type { PagoFactura } from "@/lib/pedidos/estadoPago";
import { useCarritoB2B, useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { useUserStore } from "@/store/useUserStore";
import { ajustarRepeticion, mezclarRenglones, renglonesParaRepetir } from "@/components/marketplace/pedidos/repetirPedido";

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
  /** El proveedor tiene hoy la verificación de PuntoX. */
  verificado?: boolean;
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
export async function leer<T>(res: Response, porDefecto: string): Promise<T> {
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

/** Pedido con cuerpo JSON y la sesión (cookies). */
export const enviar = (url: string, method: string, body: unknown) =>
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

/** Promoción que baja el precio de un artículo (SPEC-PROV-013, D12). */
export interface PromocionItemDto {
  nombre: string;
  /** Precio final de la unidad de venta, con IVA. */
  precio: number;
  /** `null` con precio especial. */
  porcentaje: number | null;
  /** Último día, incluido: "AAAA-MM-DD". */
  fechaHasta: string;
  /** `null` = sin máximo por pedido. */
  maximoPorPedido: number | null;
}

/** Próximo cambio del precio de lista de la tienda (SPEC-PREC-001, D11). */
export interface CambioPrecioDto {
  /** Desde qué día rige: "AAAA-MM-DD". */
  fecha: string;
  /** Precio de lista nuevo de la unidad de venta, con IVA. */
  precio: number;
  /** `false` = baja. */
  sube: boolean;
}

/** Un artículo publicado por un proveedor, como lo ve la tienda (`ItemCatalogo` de la API). */
export interface ItemCatalogoDto {
  publicacionId: number;
  /** Id del artículo del proveedor: es lo que va al carrito (SPEC-PROV-005, D3). */
  articuloId: number;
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
  /** Precio de lista de la unidad de venta (la caja), con IVA. */
  precio: number;
  precioPorUnidad: number;
  /** Solo si la tienda es Responsable Inscripta. */
  precioSinIva: number | null;
  /** `null` si ninguna promoción baja el precio. */
  promocion: PromocionItemDto | null;
  /** Promociones por cantidad, de menor a mayor. */
  promoCantidad: { cantidad: number; porcentaje: number }[];
  /** SPEC-PREC-001: `null` si su precio de lista no tiene un cambio programado. */
  cambioPrecio: CambioPrecioDto | null;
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

/** Una promoción vigente de un proveedor de la tienda (SPEC-PROV-013, D12). */
export interface PromocionTiendaDto {
  id: number;
  proveedor: { id: number; nombre: string };
  nombre: string;
  tipo: "PORCENTAJE" | "PRECIO_ESPECIAL";
  porcentaje: number | null;
  /** Último día, incluido: "AAAA-MM-DD". */
  fechaHasta: string;
  cantidadArticulos: number;
  /** Hasta 4 de muestra. */
  articulos: {
    publicacionId: number;
    articuloId: number;
    descripcion: string;
    foto: string | null;
    unidadVenta: { nombre: string; unidades: number };
    /** De lista, con IVA. */
    precio: number;
    precioPromocion: number;
  }[];
}

export interface RespuestaPromocionesTienda {
  data: PromocionTiendaDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

/** Promociones de los proveedores de la tienda. Con la clave del catálogo, un cambio de vínculo la refresca. */
export function usePromocionesTienda({ page, limit }: { page: number; limit: number }) {
  return useQuery<RespuestaPromocionesTienda, ErrorApi>({
    queryKey: [...CATALOGO_QUERY_KEY, "promociones", page, limit],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/promociones?page=${page}&limit=${limit}`, {
        credentials: "include",
      });
      return leer<RespuestaPromocionesTienda>(res, "No se pudieron cargar las promociones");
    },
  });
}

/** Perfil de un proveedor vinculado y estado del vínculo. */
export interface PerfilProveedorMarketplaceDto {
  id: number;
  nombre: string;
  verificado?: boolean;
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
  /**
   * SPEC-PROV-007 (D14): "Reparte en tu zona: martes y viernes · Corte 18 h", o que la localidad
   * de la tienda está fuera de sus zonas. `null` si el proveedor no cargó zonas.
   */
  repartoEnTuZona?: string | null;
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

// ---------------------------------------------------------------------------
// Carrito y pedidos de la tienda (SPEC-PROV-005, D3, D13, D17, D19, D21 a D23)
// ---------------------------------------------------------------------------

export type CondicionPagoDto = "CTA_CTE" | "CONTRA_ENTREGA" | "ANTICIPADO";
export type FormaEntregaDto = "REPARTO" | "RETIRO";
export type EstadoPedidoDto =
  | "EN_REVISION"
  | "PENDIENTE"
  | "FACTURADO"
  | "CANCELADO"
  | "RECHAZADO"
  | "EN_REPARTO"
  | "ENTREGADO"
  | "ENTREGADO_PARCIAL"
  | "NO_ENTREGADO"
  | "ANULADO";

const CARRITO_QUERY_KEY = ["marketplace", "carrito"] as const;
export const PEDIDOS_TIENDA_QUERY_KEY = ["marketplace", "pedidos"] as const;

/** Cuánto se espera sin cambios para pedir la validación del carrito (D3). */
export const DEBOUNCE_CARRITO_MS = 400;

/** Parte de un renglón con un mismo precio (`TramoValidado` de la API, SPEC-PROV-013). */
export interface TramoCarritoDto {
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  /** Nombre de la promoción; `null` a precio de lista o con la promoción por cantidad. */
  promocion: string | null;
  /** `null` a precio de lista o con precio especial; sin `promocion`, es la promoción por cantidad. */
  porcentaje: number | null;
}

/** Renglón del carrito validado por el servidor (`RenglonValidado` de la API). */
export interface RenglonCarritoValidadoDto {
  articuloId: number;
  descripcion: string;
  foto: string | null;
  cantidad: number;
  unidadVenta: { nombre: string; unidades: number } | null;
  cantidadMinima: number;
  multiploVenta: number;
  /** El del primer tramo. */
  precioUnitario: number | null;
  /** SPEC-PROV-013: precio de la lista de la tienda (el tachado). */
  precioLista?: number | null;
  /** SPEC-PROV-013: dos si lo pedido pasa el tope de la promoción. */
  tramos?: TramoCarritoDto[];
  /** SPEC-PROV-013: `hasta` es "AAAA-MM-DD". */
  promocion?: { nombre: string; hasta: string; topePorPedido: number | null } | null;
  /** SPEC-PROV-013: lo que ahorra en este renglón frente a la lista. */
  ahorro?: number;
  /** SPEC-PREC-001: próximo cambio de `precioLista`; `null` si no hay. */
  cambioPrecio?: CambioPrecioDto | null;
  subtotal: number;
  /** Solo si la publicación muestra el stock exacto (D23). */
  disponible: number | null;
  aReponer: boolean;
  cantidadAReponer: number | null;
  error: { codigo: string; texto: string } | null;
}

/** Cómo queda la entrega de un carrito o de un pedido (SPEC-PROV-007, D7, D11). */
export type TipoEntregaCarritoDto = "ZONA" | "FUERA_DE_ZONA" | "SIN_FECHA" | "RETIRO" | "SIN_ZONAS";

/** Fecha estimada de entrega del carrito (SPEC-PROV-007, D7); `texto` es `null` si no hay nada que mostrar. */
export interface EntregaCarritoDto {
  /** "AAAA-MM-DD" o `null`. */
  fecha: string | null;
  tipo: TipoEntregaCarritoDto;
  texto: string | null;
  zonaNombre: string | null;
}

/** Fecha estimada de entrega de un pedido (SPEC-PROV-007); todo `null` si no hay fecha. */
export interface EntregaPedidoDto {
  fecha: string | null;
  zonaId: number | null;
  zonaNombre: string | null;
  /** "Entrega estimada: viernes 11/12", "Para retirar desde el martes 15/12". */
  texto: string | null;
}

/** Respuesta de `POST /api/marketplace/carrito/validar` (`ResultadoCarrito`). */
export interface CarritoValidadoDto {
  proveedor: { id: number; nombre: string };
  renglones: RenglonCarritoValidadoDto[];
  /** Con IVA y sin percepciones (D5, D22). */
  total: number;
  /** SPEC-PROV-013: lo que ahorra frente a la lista. */
  ahorroTotal?: number;
  percepcionEstimada: null;
  montoMinimo: number;
  faltante: number;
  puedeEnviar: boolean;
  motivoNoEnviar: string | null;
  /** D13: la cuenta de la tienda con este proveedor, "Según {proveedor}". */
  deuda: {
    etiqueta: string;
    saldo: number;
    vencido: number;
    diasAtraso: number;
    aCuentaDePedidos: number;
  };
  condicionesPago: CondicionPagoDto[];
  ofreceRetiro: boolean;
  deposito: { id: number; nombre: string; direccion: string | null } | null;
  sucursalEntregaId: number | null;
  /** SPEC-PROV-007 (D7): cuándo le llega (o cuándo retira) según la sucursal y la forma elegidas. */
  entrega?: EntregaCarritoDto;
}

/** Lo que la tienda tiene elegido en el carrito y cambia la fecha de entrega (SPEC-PROV-007, D7, D11). */
export interface OpcionesEntregaCarrito {
  /** Solo si la tienda eligió una sucursal; sin ella el servidor usa la del vínculo. */
  sucursalEntregaId?: number | null;
  /** Solo se manda `RETIRO`: sin forma el servidor calcula el reparto. */
  formaEntrega?: FormaEntregaDto;
}

/** Pide la validación del carrito de un proveedor (no guarda nada). */
async function validarEnServidor(
  proveedorId: number,
  renglones: ReadonlyArray<{ articuloId: number; cantidad: number }>,
  opciones: OpcionesEntregaCarrito = {},
): Promise<CarritoValidadoDto> {
  const res = await enviar("/api/marketplace/carrito/validar", "POST", {
    proveedorId,
    renglones: renglones.map((r) => ({ articuloId: r.articuloId, cantidad: r.cantidad })),
    ...(opciones.sucursalEntregaId ? { sucursalEntregaId: opciones.sucursalEntregaId } : {}),
    ...(opciones.formaEntrega === "RETIRO" ? { formaEntrega: "RETIRO" } : {}),
  });
  return leer<CarritoValidadoDto>(res, "No se pudo validar el carrito");
}

/**
 * Valida en el servidor el carrito de un proveedor, con debounce en cada cambio (D3).
 * `validando` es verdadero mientras hay un cambio sin validar o una consulta en curso: la
 * pantalla no deja enviar hasta que el servidor confirme lo que se ve. La sucursal de entrega y
 * la forma de entrega elegidas van en la clave: al cambiarlas se recalcula la fecha (SPEC-PROV-007).
 */
export function useValidarCarrito(
  proveedorId: number,
  renglones: ReadonlyArray<{ articuloId: number; cantidad: number }>,
  opciones: OpcionesEntregaCarrito = {},
) {
  const clave = JSON.stringify(renglones.map((r) => [r.articuloId, r.cantidad]));
  const claveEstable = useDebounce(clave, DEBOUNCE_CARRITO_MS);
  const sucursalEntregaId = opciones.sucursalEntregaId ?? null;
  const formaEntrega = opciones.formaEntrega === "RETIRO" ? "RETIRO" : "REPARTO";

  const consulta = useQuery<CarritoValidadoDto, ErrorApi>({
    queryKey: [...CARRITO_QUERY_KEY, proveedorId, claveEstable, sucursalEntregaId, formaEntrega],
    enabled: renglones.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
    queryFn: () => {
      const pares = JSON.parse(claveEstable) as Array<[number, number]>;
      return validarEnServidor(
        proveedorId,
        pares.map(([articuloId, cantidad]) => ({ articuloId, cantidad })),
        { sucursalEntregaId, formaEntrega },
      );
    },
  });

  return {
    ...consulta,
    // Sin conexión la consulta queda en pausa (`isFetching` falso) con los datos del carrito anterior
    validando: clave !== claveEstable || consulta.isFetching || consulta.isPlaceholderData,
  };
}

/** Lo que manda la tienda al enviar el pedido (el servidor calcula todo lo demás, R2). */
export interface EnvioPedido {
  proveedorId: number;
  renglones: Array<{ articuloId: number; cantidad: number }>;
  condicionPago: CondicionPagoDto;
  sucursalEntregaId: number;
  notas?: string;
  formaEntrega?: FormaEntregaDto;
  /** Total que muestra el carrito: si el del servidor es mayor, responde 409 (SPEC-PROV-013, D7). */
  totalVisto?: number;
}

/** Pedido recién creado (`PedidoCreado` de la API). */
export interface PedidoCreadoDto {
  id: number;
  numero: number;
  numeroTexto: string;
  estado: EstadoPedidoDto;
  enRevision: boolean;
  motivoRevision: string | null;
  detalleRevision: string | null;
  total: number;
  montoMinimo: number;
  hayAReponer: boolean;
}

/** Envía el pedido de un proveedor (D4 a D7). */
export function useEnviarPedido() {
  const queryClient = useQueryClient();
  return useMutation<{ pedido: PedidoCreadoDto }, ErrorApi, EnvioPedido>({
    mutationFn: async (datos) => {
      const res = await enviar("/api/marketplace/pedidos", "POST", datos);
      return leer(res, "No se pudo enviar el pedido");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PEDIDOS_TIENDA_QUERY_KEY });
      // La reserva baja lo que se ve disponible en el catálogo
      void queryClient.invalidateQueries({ queryKey: CATALOGO_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: CARRITO_QUERY_KEY });
    },
  });
}

/** Estado de la diferencia que informó la tienda al recibir (SPEC-PROV-009, D10, D11). */
export type EstadoDiferenciaDto = "INFORMADA" | "ACEPTADA" | "RECHAZADA";

/** Resumen de los tres estados del pedido (D20). */
export interface ResumenPedidoDto {
  mercaderia: { estado: EstadoPedidoDto; texto: string };
  pago: { codigo: string; texto: string };
  rendicion: { codigo: string; texto: string } | null;
  texto: string;
}

/** Fila de "Mis pedidos". */
export interface PedidoTiendaDto {
  id: number;
  numero: number;
  numeroTexto: string;
  proveedor: { id: number; nombre: string };
  origen: "MARKETPLACE" | "INTERNO" | "PREVENTISTA" | "AUTOVENTA";
  estado: EstadoPedidoDto;
  estadoTexto: string;
  resumen: ResumenPedidoDto;
  motivoRechazo: string | null;
  condicionPago: CondicionPagoDto;
  formaEntrega: FormaEntregaDto;
  total: number;
  cantidadRenglones: number;
  hayAReponer: boolean;
  /** La reserva venció y se liberó: el proveedor puede volver a reservar (D11). */
  reservaVencida: boolean;
  fechaCreacion: string;
  /** SPEC-PROV-007: fecha estimada de entrega o de retiro; todo `null` si no hay. */
  entrega?: EntregaPedidoDto;
  /** SPEC-PROV-009: la tienda ya confirmó la recepción (solo en la lista). */
  recepcionConfirmada?: boolean;
  /** SPEC-PROV-009: estado de la diferencia informada por la tienda (solo en la lista). */
  estadoDiferencia?: EstadoDiferenciaDto | null;
}

/** Un artículo que pasó el tope de su promoción viene en dos renglones: la clave es `id`. */
export interface RenglonPedidoTiendaDto {
  id: number;
  articuloId: number;
  codigo: string;
  descripcion: string;
  unidadVenta: { nombre: string; unidades: number };
  cantidad: number;
  reservada: number;
  aReponer: number;
  precioUnitario: number;
  /** SPEC-PROV-013: `null` en los pedidos anteriores a las promociones. */
  precioLista?: number | null;
  promocion?: { nombre: string } | null;
  porcentaje?: number | null;
  subtotal: number;
  /** Lo que salió en la factura (0 si se quitó; solo cuenta con el pedido facturado). */
  cantidadFacturada: number;
  /** Lo sumó el proveedor al facturar: la cantidad pedida es 0 (D10). */
  agregadoAlFacturar: boolean;
}

/** La factura del pedido (D10); `link` es `null` si todavía no hay o se está corrigiendo. */
export interface FacturaPedidoTiendaDto {
  numero: string;
  tipo: string;
  total: number;
  fecha: string;
  link: string | null;
  corrigiendo: boolean;
  /** Estado de pago de la factura (SPEC-PROV-008, D10); `null` o ausente si el servidor no lo calcula. */
  pago?: PagoFactura | null;
}

export interface EventoPedidoTiendaDto {
  id: number;
  fecha: string;
  accion: string;
  texto: string;
  estadoNuevo: EstadoPedidoDto | null;
  estadoNuevoTexto: string | null;
  detalle: string | null;
}

/** Detalle de un pedido (`GET /api/marketplace/pedidos?Id=`). */
export interface PedidoTiendaDetalleDto
  extends Omit<PedidoTiendaDto, "cantidadRenglones"> {
  montoMinimo: number;
  notas: string | null;
  fechaAceptacion: string | null;
  /** `null` mientras el pedido no esté facturado. */
  factura: FacturaPedidoTiendaDto | null;
  sucursalEntrega: { id: number; nombre: string; direccion: string | null } | null;
  depositoRetiro: { id: number; nombre: string; direccion: string | null } | null;
  renglones: RenglonPedidoTiendaDto[];
  lineaDeTiempo: EventoPedidoTiendaDto[];
}

export interface ConsultaPedidosTienda {
  estado?: EstadoPedidoDto[];
  proveedorId?: number;
  page?: number;
  limit?: number;
}

export interface RespuestaPedidosTienda {
  data: PedidoTiendaDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  /** SPEC-PROV-009 (D12): pedidos entregados sin confirmar de toda la tienda (el número del menú). */
  sinConfirmar?: number;
}

/** Mis pedidos, paginados y filtrados en el servidor; mantiene la página anterior mientras carga. */
export function useMisPedidos(consulta: ConsultaPedidosTienda) {
  return useQuery<RespuestaPedidosTienda, ErrorApi>({
    queryKey: [...PEDIDOS_TIENDA_QUERY_KEY, "lista", consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (consulta.estado && consulta.estado.length > 0) params.set("estado", consulta.estado.join(","));
      if (consulta.proveedorId) params.set("proveedorId", String(consulta.proveedorId));
      params.set("page", String(consulta.page ?? 1));
      params.set("limit", String(consulta.limit ?? 10));
      const res = await fetch(`/api/marketplace/pedidos?${params.toString()}`, {
        credentials: "include",
      });
      return leer<RespuestaPedidosTienda>(res, "No se pudieron cargar tus pedidos");
    },
  });
}

/** Detalle de un pedido de la tienda; uno ajeno o inexistente responde 404. */
export function usePedidoTienda(id: number) {
  return useQuery<PedidoTiendaDetalleDto, ErrorApi>({
    queryKey: [...PEDIDOS_TIENDA_QUERY_KEY, "detalle", id],
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/pedidos?Id=${id}`, { credentials: "include" });
      return leer<PedidoTiendaDetalleDto>(res, "No se pudo cargar el pedido");
    },
  });
}

/** Cancela un pedido `EN_REVISION` o `PENDIENTE` y libera lo reservado (D9). */
export function useCancelarPedidoTienda() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ErrorApi, number>({
    mutationFn: async (id) => {
      const res = await enviar("/api/marketplace/pedidos", "PATCH", { id, accion: "CANCELAR" });
      return leer(res, "No se pudo cancelar el pedido");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PEDIDOS_TIENDA_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: CATALOGO_QUERY_KEY });
    },
  });
}

export type ModoRepetir = "SUMAR" | "REEMPLAZAR";

export interface ResultadoRepetir {
  proveedorId: number;
  proveedorNombre: string;
  /** Renglones que quedaron en el carrito del proveedor. */
  renglones: number;
  ajustes: string[];
  noDisponibles: string[];
}

/**
 * "Repetir pedido" (D21): arma el carrito del proveedor con lo pedido en un pedido anterior.
 * No copia precios: valida con el servidor (valen precio, disponible, mínimo y múltiplo de
 * hoy), sube a la cantidad válida lo que ya no cumple y saca lo que no está disponible. No
 * envía nada. Con un vínculo que ya no deja pedir, el servidor responde 409 y no se toca el carrito.
 */
export function useRepetirPedido() {
  const carrito = useCarritoB2B();
  const { de, reemplazarProveedor, cuenta } = carrito;

  return useMutation<ResultadoRepetir, ErrorApi, { pedidoId: number; modo: ModoRepetir }>({
    mutationFn: async ({ pedidoId, modo }) => {
      if (!cuenta) throw new ErrorApi("No pudimos identificar tu sesión", 401);

      const res = await fetch(`/api/marketplace/pedidos?Id=${pedidoId}`, { credentials: "include" });
      const pedido = await leer<PedidoTiendaDetalleDto>(res, "No se pudo cargar el pedido");
      const proveedorId = pedido.proveedor.id;
      const delPedido = renglonesParaRepetir(pedido.renglones);

      const base = modo === "SUMAR" ? de(proveedorId) : [];
      const propuesta = mezclarRenglones(base, delPedido);
      const validado = await validarEnServidor(proveedorId, propuesta);

      const { renglones, ajustes, noDisponibles } = ajustarRepeticion(
        validado.renglones,
        new Set(delPedido.map((r) => r.articuloId)),
      );

      // Si nada del pedido se puede volver a pedir, no se pisa el carrito
      const idsDelPedido = new Set(delPedido.map((r) => r.articuloId));
      if (!renglones.some((r) => idsDelPedido.has(r.articuloId))) {
        throw new ErrorApi(
          `Ningún artículo de este pedido se puede volver a pedir: ${noDisponibles.join(", ")}`,
          409,
          "SIN_ARTICULOS",
        );
      }

      reemplazarProveedor(proveedorId, renglones);
      useCarritoB2BStore.getState().setAvisosRepetir({ cuenta, proveedorId, ajustes, noDisponibles });
      return {
        proveedorId,
        proveedorNombre: pedido.proveedor.nombre,
        renglones: renglones.length,
        ajustes,
        noDisponibles,
      };
    },
  });
}

/** `true` si el usuario puede enviar y cancelar pedidos (`marketplace:set`; el administrador siempre). */
export function usePuedeEscribirMarketplace(): boolean {
  const { permissions, roles } = useUserStore();
  return (
    roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
    permissions.includes("marketplace:set")
  );
}
