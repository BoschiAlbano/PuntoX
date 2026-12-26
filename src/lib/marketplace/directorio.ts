/**
 * Directorio de proveedores del Marketplace (SPEC-PROV-011: R1, D2, D4, D9 a D11, F2, A3).
 *
 * Es el ÚNICO lugar de la regla de visibilidad R1 y de lo que la tienda ve del perfil de otro
 * comercio (junto con `catalogo.ts` para los artículos). Todo es puro: no toca la base. Las
 * rutas leen los datos y se los pasan; el `where` de Prisma es un objeto que se arma acá.
 *
 * No se re-exporta desde `index.ts`.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { DIAS_GRACIA, estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { cuitValido } from "@/lib/vinculos/cuit";
import { textoDiasReparto, type ZonaEntrada } from "@/lib/reparto/fechaEntrega";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";

// ─── R1: quién es visible ────────────────────────────────────────────────────

/** Datos que necesita R1 de un proveedor, ya leídos. */
export interface DatosVisibilidad {
  proveedorTenantId: number | bigint;
  tipo: string;
  estaActivo: boolean;
  estaEliminado: boolean;
  fechaVencimiento: Date | null;
  estadoVerificacion: string;
  mostrarEnDirectorio: boolean;
  /** La tienda que mira (la sesión). */
  tiendaTenantId: number | bigint;
  /** El proveedor bloqueó a esa tienda (F2). */
  bloqueoALaTienda: boolean;
}

/**
 * R1 + F2: un proveedor es visible para una tienda sin vínculo si es `PROVEEDOR` activo y no
 * eliminado, está `VERIFICADO`, eligió aparecer, su suscripción no está bloqueada, no es la
 * propia tienda y no la bloqueó. Se evalúa en cada lectura, sin caché (R5).
 */
export function esVisibleEnDirectorio(d: DatosVisibilidad, ahora: Date = new Date()): boolean {
  if (BigInt(d.proveedorTenantId) === BigInt(d.tiendaTenantId)) return false;
  if (d.tipo !== "PROVEEDOR" || d.estaEliminado) return false;
  if (d.estadoVerificacion !== "VERIFICADO" || !d.mostrarEnDirectorio) return false;
  if (d.bloqueoALaTienda) return false;
  return !suscripcionBloqueada(
    estadoSuscripcion({ EstaActivo: d.estaActivo, FechaVencimiento: d.fechaVencimiento }, ahora),
  );
}

/**
 * Misma regla que `esVisibleEnDirectorio`, como `where` de `Tenant` para filtrar en SQL antes
 * de paginar. La suscripción: activo y sin vencimiento, o vencido hace no más que los días de
 * gracia (día calendario de Argentina, UTC-3 sin horario de verano).
 */
export function whereProveedoresDelDirectorio(params: {
  tiendaTenantId: number | bigint;
  ahora?: Date;
}): Prisma.TenantWhereInput {
  const tienda = BigInt(params.tiendaTenantId);
  const primerDiaVigente = sumarDias(fechaArgentina(params.ahora ?? new Date()), -DIAS_GRACIA);
  const desde = new Date(`${primerDiaVigente}T03:00:00.000Z`);
  return {
    Id: { not: tienda },
    Tipo: "PROVEEDOR",
    EstaActivo: true,
    EstaEliminado: false,
    OR: [{ FechaVencimiento: null }, { FechaVencimiento: { gte: desde } }],
    PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
    VinculosComoProveedor: { none: { TiendaTenantId: tienda, Estado: "BLOQUEADO" } },
  };
}

// ─── D2: qué falta para pedir la verificación ────────────────────────────────

export type CodigoFaltante =
  | "PERFIL"
  | "RAZON_SOCIAL"
  | "CUIT"
  | "DIRECCION"
  | "TELEFONO"
  | "LOGO"
  | "DESCRIPCION"
  | "ZONA_O_FUERA_DE_ZONA"
  | "PUBLICACION";

export interface Faltante {
  codigo: CodigoFaltante;
  /** Texto para mostrar: "Falta: …". */
  texto: string;
}

/** Datos del perfil para evaluar D2, ya leídos. */
export interface DatosParaVerificar {
  /** Existe la fila de `PerfilProveedor`. */
  perfilGuardado: boolean;
  razonSocial?: string | null;
  cuit?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  celular?: string | null;
  logo?: string | null;
  descripcion?: string | null;
  /** Zonas de reparto no eliminadas. */
  cantidadZonas: number;
  diasEntregaFueraZona?: number | null;
  publicaciones: {
    /** `PublicacionArticulo.EstaEliminado`. */
    quitada: boolean;
    /** `Articulo.EstaEliminado`. */
    articuloDadoDeBaja: boolean;
    visibilidad: string;
  }[];
}

const hay = (v: string | null | undefined) => !!v?.trim();

/** A3: publicación que acredita un catálogo (no quitada, de artículo vigente, no pausada). */
export function publicacionCuenta(p: DatosParaVerificar["publicaciones"][number]): boolean {
  return !p.quitada && !p.articuloDadoDeBaja && p.visibilidad !== "PAUSADA";
}

/**
 * D2 y A3: lo que falta para pedir la verificación; vacío si se puede pedir. Sin fila de perfil
 * solo informa "guardar el perfil".
 */
export function faltaParaVerificar(d: DatosParaVerificar): Faltante[] {
  if (!d.perfilGuardado) return [{ codigo: "PERFIL", texto: "Falta: guardar el perfil" }];

  const faltan: Faltante[] = [];
  const falta = (codigo: CodigoFaltante, texto: string) => faltan.push({ codigo, texto: `Falta: ${texto}` });

  if (!hay(d.razonSocial)) falta("RAZON_SOCIAL", "la razón social");
  if (!cuitValido(d.cuit)) falta("CUIT", "un CUIT válido");
  if (!hay(d.direccion)) falta("DIRECCION", "la dirección");
  if (!hay(d.telefono) && !hay(d.celular)) falta("TELEFONO", "un teléfono");
  if (!hay(d.logo)) falta("LOGO", "el logo");
  if (!hay(d.descripcion)) falta("DESCRIPCION", "la descripción");
  const fueraDeZona = d.diasEntregaFueraZona !== null && d.diasEntregaFueraZona !== undefined;
  if (d.cantidadZonas < 1 && !fueraDeZona) {
    falta("ZONA_O_FUERA_DE_ZONA", "indicar la entrega fuera de zona (en el día o un plazo) o cargar una zona de reparto");
  }
  if (!d.publicaciones.some(publicacionCuenta)) falta("PUBLICACION", "al menos un artículo publicado");
  return faltan;
}

// ─── Transiciones de verificación ────────────────────────────────────────────

export type EstadoVerif = "SIN_SOLICITAR" | "PENDIENTE" | "VERIFICADO" | "RECHAZADO";
export type AccionVerificacion = "PEDIR" | "VERIFICAR" | "RECHAZAR" | "QUITAR";

/** Estados de origen válidos y de destino de cada acción (el `updateMany` condicional usa `desde`). */
export const TRANSICIONES_VERIFICACION: Record<
  AccionVerificacion,
  { desde: readonly EstadoVerif[]; hasta: EstadoVerif; exigeMotivo: boolean }
> = {
  PEDIR: { desde: ["SIN_SOLICITAR", "RECHAZADO"], hasta: "PENDIENTE", exigeMotivo: false },
  VERIFICAR: { desde: ["PENDIENTE"], hasta: "VERIFICADO", exigeMotivo: false },
  RECHAZAR: { desde: ["PENDIENTE"], hasta: "RECHAZADO", exigeMotivo: true },
  QUITAR: { desde: ["VERIFICADO"], hasta: "SIN_SOLICITAR", exigeMotivo: true },
};

export type ResultadoTransicion =
  | { ok: true; hasta: EstadoVerif; desde: readonly EstadoVerif[] }
  | { ok: false; error: "TRANSICION_INVALIDA" | "MOTIVO_OBLIGATORIO" };

/** Valida la acción contra el estado actual y el motivo; no escribe nada. */
export function resolverTransicion(
  accion: AccionVerificacion,
  estadoActual: EstadoVerif,
  motivo?: string | null,
): ResultadoTransicion {
  const t = TRANSICIONES_VERIFICACION[accion];
  if (!t.desde.includes(estadoActual)) return { ok: false, error: "TRANSICION_INVALIDA" };
  if (t.exigeMotivo && !hay(motivo)) return { ok: false, error: "MOTIVO_OBLIGATORIO" };
  return { ok: true, hasta: t.hasta, desde: t.desde };
}

// ─── Zona de la tienda (D10, F4) y orden (D9) ────────────────────────────────

export interface ZonaDeLaTienda {
  localidadId: number;
  origen: "SUCURSAL" | "COMERCIO";
}

/**
 * Localidad de la tienda: la de la sucursal activa si la tiene; si `sucursalId` es 0 (sin
 * header) o la sucursal no tiene, la del comercio; si tampoco, `null` (F4: se puede explorar,
 * pero no filtrar por zona).
 */
export function zonaDeLaTienda(params: {
  sucursalId: number | bigint;
  localidadSucursal?: number | bigint | null;
  localidadComercio?: number | bigint | null;
}): ZonaDeLaTienda | null {
  const sucursal = params.localidadSucursal;
  if (Number(params.sucursalId) !== 0 && sucursal !== null && sucursal !== undefined) {
    return { localidadId: Number(sucursal), origen: "SUCURSAL" };
  }
  const comercio = params.localidadComercio;
  if (comercio !== null && comercio !== undefined) {
    return { localidadId: Number(comercio), origen: "COMERCIO" };
  }
  return null;
}

/** Zona del proveedor que cubre la localidad, o `null` (no usa `fechaParaPedido`). */
export function zonaQueCubre(zonas: ZonaEntrada[], localidadId: number | null): ZonaEntrada | null {
  if (localidadId === null) return null;
  return zonas.find((z) => z.localidadIds.includes(localidadId)) ?? null;
}

/**
 * Orden del directorio (D9): primero los que reparten en la zona de la tienda, después por
 * nombre. Sin posiciones pagas. No muta la entrada.
 */
export function ordenarProveedores<T extends { nombre: string; repartoEnTuZona: boolean }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    if (a.repartoEnTuZona !== b.repartoEnTuZona) return a.repartoEnTuZona ? -1 : 1;
    return a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
  });
}

// ─── D11: condiciones que ve quien no es cliente ─────────────────────────────

/** Lista cerrada de condiciones de la página del proveedor (D11): sin campos internos. */
export interface CondicionesProveedor {
  montoMinimo: number;
  aceptaContraEntrega: boolean;
  aceptaAnticipado: boolean;
  diasEntregaFueraZona: number | null;
  /** `false` si la tienda no tiene localidad (F4). */
  zonaDisponible: boolean;
  /** `null` si no hay zona disponible. */
  repartoEnTuZona: boolean | null;
  /** Días de reparto en la zona de la tienda, en texto; `null` si no reparte ahí. */
  diasReparto: string | null;
  preciosPublicos: "OCULTOS" | "LISTA_POR_DEFECTO";
}

/** Arma el DTO de D11 copiando campo a campo (nada más pasa a la respuesta). */
export function condicionesDelProveedor(params: {
  perfil: {
    montoMinimoPedido: number | string | { toString(): string };
    aceptaContraEntrega: boolean;
    aceptaAnticipado: boolean;
    diasEntregaFueraZona: number | null;
    preciosPublicos: "OCULTOS" | "LISTA_POR_DEFECTO";
  };
  zonas: ZonaEntrada[];
  zonaTienda: ZonaDeLaTienda | null;
}): CondicionesProveedor {
  const { perfil, zonas, zonaTienda } = params;
  const zona = zonaTienda ? zonaQueCubre(zonas, zonaTienda.localidadId) : null;
  return {
    montoMinimo: Number(perfil.montoMinimoPedido),
    aceptaContraEntrega: perfil.aceptaContraEntrega,
    aceptaAnticipado: perfil.aceptaAnticipado,
    diasEntregaFueraZona: perfil.diasEntregaFueraZona,
    zonaDisponible: zonaTienda !== null,
    repartoEnTuZona: zonaTienda ? zona !== null : null,
    diasReparto: zona ? textoDiasReparto(zona.diasReparto) : null,
    preciosPublicos: perfil.preciosPublicos,
  };
}
