/**
 * "Avisar a mis clientes" de un cambio de precios programado: su comunicado `CAMBIO_PRECIO`
 * (SPEC-PREC-001: PD9, D10, C2 a C6). Sale enseguida y cuenta para el cupo de hoy.
 *
 * El comunicado nunca nombra el costo, la regla ni la descripción interna.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import type { AuthContext } from "@/lib/auth/getAuthUser";
import { resolverAudiencia } from "@/lib/comunicados/audiencia";
import type { AvisoGuardado } from "@/lib/comunicados/aviso";
import { validarRefsAudiencia } from "@/lib/comunicados/comunicados";
import { bloquearComunicados } from "@/lib/comunicados/envio";
import { cupoDelDia } from "@/lib/comunicados/limite";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { clavesDeTipo } from "@/lib/tenant/modulos";
import { fechaArgentina, fechaStringADb } from "@/lib/utils/rangoFechas";
import {
  ARTICULOS_COMUNICADO_MAX,
  type AudienciaElegida,
} from "@/lib/validations/comunicados.schema";
import type { ReglaCambioPrecio, RenglonCambioPrecio } from "./cambioPrecio";

type Tx = Prisma.TransactionClient;

export const MENSAJE_SIN_PUBLICADOS =
  "No se puede avisar: ninguno de los artículos que cambian de precio está publicado. Sacá el aviso para guardar el cambio";

/* -------------------------------- Permiso -------------------------------- */

type Sesion = Pick<
  AuthContext,
  "tipoComercio" | "isAdministrador" | "isSuperAdmin" | "permissions"
>;

/** El módulo Comunicados es solo del proveedor (R8). */
const tieneComunicados = (s: Sesion) =>
  clavesDeTipo(s.tipoComercio).includes(SET_PERMISSIONS.COMUNICADOS);

/** Proveedor con `comunicados:set` (C3). */
export function puedeAvisar(s: Sesion): boolean {
  return (
    tieneComunicados(s) &&
    (s.isAdministrador ||
      s.isSuperAdmin ||
      s.permissions.includes("*") ||
      s.permissions.includes(SET_PERMISSIONS.COMUNICADOS))
  );
}

/** 400 si el comercio no tiene comunicados; 403 si falta el permiso. */
export function exigirPuedeAvisar(s: Sesion): void {
  if (!tieneComunicados(s)) {
    throw createError.validation("Solo un proveedor puede avisar a sus clientes");
  }
  if (!puedeAvisar(s)) {
    throw createError.forbidden(
      `Permiso denegado: ${SET_PERMISSIONS.COMUNICADOS} (para avisar a los clientes)`,
    );
  }
}

/* ------------------------------- Contenido ------------------------------- */

/** Artículos publicados que cambian de precio en alguna lista; no cuenta los que solo cambian costo o margen. */
export async function articulosParaAvisar(
  db: Pick<Tx, "publicacionArticulo">,
  TenantId: bigint,
  renglones: RenglonCambioPrecio<bigint>[],
): Promise<bigint[]> {
  const ids = new Set(
    renglones
      .filter((r) => r.listaPrecioId !== null && r.precioNuevo !== r.precioAnterior)
      .map((r) => r.articuloId),
  );
  if (ids.size === 0) return [];
  const publicados = await db.publicacionArticulo.findMany({
    where: {
      TenantId,
      ArticuloId: { in: [...ids] },
      EstaEliminado: false,
      Visibilidad: { not: "PAUSADA" },
      Articulo: { EstaEliminado: false },
    },
    orderBy: { ArticuloId: "asc" },
    select: { ArticuloId: true },
  });
  return publicados.map((p) => p.ArticuloId);
}

/** Este aviso sale en el momento: no se puede dejar para otro día, como en Comunicados. */
function mensajeSinCupo(limite: number): string {
  if (limite <= 0) return "Tu plan no incluye comunicados. Podés guardar el cambio sin avisar";
  const cantidad = `${limite} ${limite === 1 ? "comunicado" : "comunicados"}`;
  return `Ya enviaste ${cantidad} hoy. Guardá el cambio sin avisar y mandá el comunicado otro día`;
}

/** `vigenteDesde`: "AAAA-MM-DD". */
export function contenidoAviso(vigenteDesde: string, articuloIds: bigint[]) {
  const [, mes, dia] = vigenteDesde.split("-");
  const diaSemana = new Date(`${vigenteDesde}T00:00:00Z`).toLocaleDateString("es-AR", {
    weekday: "long",
    timeZone: "UTC",
  });
  const total = articuloIds.length;
  return {
    Tipo: "CAMBIO_PRECIO" as const,
    Titulo: `Cambio de precios desde el ${diaSemana} ${dia}/${mes}`,
    Mensaje:
      total === 1
        ? "Actualizamos el precio de 1 artículo."
        : `Actualizamos los precios de ${total.toLocaleString("es-AR")} artículos.`,
    ArticuloIds: articuloIds.slice(0, ARTICULOS_COMUNICADO_MAX),
  };
}

/* --------------------------------- Alta ---------------------------------- */

/**
 * Crea el comunicado y lo deja programado para hoy; `completarAviso()` lo manda al confirmar.
 * Toma el lock de comunicados, así que va antes de bloquear la fila del comercio o la del cambio.
 * 400 sin artículos publicados o con una audiencia ajena; 429 sin cupo.
 */
export async function crearAviso(
  tx: Tx,
  p: {
    tenantId: bigint;
    usuarioId: bigint;
    vigenteDesde: string;
    renglones: RenglonCambioPrecio<bigint>[];
    audiencia: AudienciaElegida;
  },
): Promise<AvisoGuardado> {
  const TenantId = p.tenantId;
  const { audiencia } = p.audiencia;
  const refIds = p.audiencia.audienciaRefIds.map(BigInt);
  await validarRefsAudiencia(tx, { proveedorTenantId: TenantId, audiencia, refIds });
  const articuloIds = await articulosParaAvisar(tx, TenantId, p.renglones);
  if (articuloIds.length === 0) throw createError.validation(MENSAJE_SIN_PUBLICADOS);

  await bloquearComunicados(tx, TenantId);
  const hoy = fechaArgentina(new Date());
  const cupo = await cupoDelDia(tx, { proveedorTenantId: TenantId, dia: hoy });
  // Sin Retry-After: se puede guardar ya, sin avisar
  if (cupo.quedan <= 0) throw createError.tooManyRequests(mensajeSinCupo(cupo.limite), 0);
  const { Id } = await tx.comunicadoProveedor.create({
    data: {
      ...contenidoAviso(p.vigenteDesde, articuloIds),
      Audiencia: audiencia,
      AudienciaRefIds: refIds,
      TenantId,
      UsuarioCreadorId: p.usuarioId,
      Estado: "PROGRAMADO",
      FechaProgramada: fechaStringADb(hoy),
    },
    select: { Id: true },
  });
  return { comunicadoId: Number(Id), estado: "PROGRAMADO", fecha: hoy, enviarAhora: true };
}

/* ------------------------------ Vista previa ------------------------------ */

export interface VistaPreviaAviso {
  /** "Le llega a N tiendas", con la audiencia del pedido o, si no vino, la sugerida. */
  tiendas: number;
  /** Los que cuenta el mensaje. En 0 no se puede avisar. */
  articulosPublicados: number;
  audienciaSugerida: { audiencia: "CLIENTES" | "LISTA_PRECIO"; audienciaRefIds: number[] };
}

/** Si el cambio es de una sola lista, los clientes de esa lista (C4). */
export function audienciaSugerida(regla: ReglaCambioPrecio): VistaPreviaAviso["audienciaSugerida"] {
  return regla.objetivo === "lista_especifica" && regla.listaPrecioId != null
    ? { audiencia: "LISTA_PRECIO", audienciaRefIds: [regla.listaPrecioId] }
    : { audiencia: "CLIENTES", audienciaRefIds: [] };
}

export async function vistaPreviaAviso(
  db: Tx,
  p: {
    tenantId: bigint;
    regla: ReglaCambioPrecio;
    renglones: RenglonCambioPrecio<bigint>[];
    audiencia?: AudienciaElegida;
  },
): Promise<VistaPreviaAviso> {
  const sugerida = audienciaSugerida(p.regla);
  const elegida = p.audiencia ?? sugerida;
  const audiencia = {
    proveedorTenantId: p.tenantId,
    audiencia: elegida.audiencia,
    refIds: elegida.audienciaRefIds.map((id) => BigInt(id)),
  };
  if (p.audiencia) await validarRefsAudiencia(db, audiencia);
  const [tiendas, articulos] = await Promise.all([
    resolverAudiencia(db, { ...audiencia, tipo: "CAMBIO_PRECIO" }),
    articulosParaAvisar(db, p.tenantId, p.renglones),
  ]);
  return {
    tiendas: tiendas.length,
    articulosPublicados: articulos.length,
    audienciaSugerida: sugerida,
  };
}
