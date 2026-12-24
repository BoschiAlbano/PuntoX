/**
 * Política de autorización fiscal contra la base (SPEC-FISC-005). Solo servidor.
 *
 * `resolverOportunidad()` alimenta la pantalla y `exigirOportunidad()` la confirmación: las
 * dos releen todo (política, permiso, factura) y pasan por el mismo evaluador.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import {
  evaluarElegibilidadAutorizacion,
  plazoDeReferencia,
  resolverPoliticaEfectiva,
  type ElegibilidadAutorizacion,
  type PoliticaEfectiva,
} from "@/lib/facturacion/politicaAutorizacion";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { fechaStringADb } from "@/lib/utils/rangoFechas";

const SIN_PERMISO = "No tenés permiso para elegir la oportunidad de autorización fiscal";

type Db = Pick<Prisma.TransactionClient, "configuracion" | "sucursal">;

/** Política que rige en una sucursal del comercio. */
export async function obtenerPoliticaSucursal(
  db: Db,
  tenantId: bigint,
  sucursalId: bigint,
): Promise<PoliticaEfectiva> {
  const select = { PoliticaAutorizacion: true, SolicitarArcaAlConfirmar: true } as const;
  const [comercio, sucursal] = await Promise.all([
    db.configuracion.findFirst({
      where: { TenantId: tenantId, EstaEliminado: false },
      select,
      orderBy: { Id: "desc" },
    }),
    db.sucursal.findFirst({ where: { Id: sucursalId, TenantId: tenantId }, select }),
  ]);
  return resolverPoliticaEfectiva(sucursal, comercio);
}

export interface ContextoOportunidad {
  tenantId: bigint;
  usuarioId: bigint;
  /** Sucursal donde se emite la nota. */
  sucursalId: bigint;
  operacion: "nota-credito" | "nota-debito";
  facturaId: bigint;
}

export interface Oportunidad extends ElegibilidadAutorizacion {
  politica: PoliticaEfectiva;
  tienePermiso: boolean;
}

/** Lo que hay que saber para ofrecer el control en una nota. No escribe nada. */
export async function resolverOportunidad(ctx: ContextoOportunidad): Promise<Oportunidad> {
  const { tenantId, usuarioId, sucursalId } = ctx;
  const [politica, autorizacion, arcaHabilitada, factura] = await Promise.all([
    obtenerPoliticaSucursal(prisma, tenantId, sucursalId),
    resolverAutorizacionFiscal(prisma, { tenantId, usuarioId, sucursalId }),
    isFacturacionElectronicaHabilitada(tenantId),
    prisma.comprobante.findFirst({
      where: {
        Id: ctx.facturaId,
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: {
          in: [
            TIPO_COMPROBANTE_VENTA.FACTURA_A,
            TIPO_COMPROBANTE_VENTA.FACTURA_B,
            TIPO_COMPROBANTE_VENTA.FACTURA_C,
          ],
        },
      },
      select: { FacturaElectronica: { select: { Estado: true, CAE: true } } },
    }),
  ]);
  const fe = factura?.FacturaElectronica;
  const tienePermiso = autorizacion.elegirOportunidad;
  return {
    ...evaluarElegibilidadAutorizacion({
      operacion: ctx.operacion,
      politica,
      arcaHabilitada,
      tienePermiso,
      facturaAutorizada: fe?.Estado === "AUTORIZADO" && !!fe.CAE,
    }),
    politica,
    tienePermiso,
  };
}

/** Decisión ya validada, lista para guardarse junto con la nota. */
export interface DecisionValidada {
  tenantId: bigint;
  usuarioId: bigint;
  sucursalId: bigint;
  politica: PoliticaEfectiva;
  regla: string;
  decision: "SOLICITAR" | "DELEGAR";
}

/**
 * Controla lo que eligió el operador, antes de abrir la transacción (PD5).
 *
 * - `undefined`: no se le ofreció el control; se autoriza como siempre y no se lee nada.
 * - `false`: 403 sin permiso; 400 si la operación no lo admite.
 * - `true` sin haber podido elegir: se autoriza y no hay decisión que guardar.
 */
export async function exigirOportunidad(
  ctx: ContextoOportunidad,
  solicitarArca: boolean | undefined,
): Promise<DecisionValidada | null> {
  if (solicitarArca === undefined) return null;
  const o = await resolverOportunidad(ctx);
  if (!solicitarArca) {
    if (!o.tienePermiso) throw createError.forbidden(SIN_PERMISO);
    if (!o.elegible) throw createError.validation(o.motivo ?? undefined);
  }
  if (!o.ofrecer || !o.regla) return null;
  return {
    tenantId: ctx.tenantId,
    usuarioId: ctx.usuarioId,
    sucursalId: ctx.sucursalId,
    politica: o.politica,
    regla: o.regla,
    decision: solicitarArca ? "SOLICITAR" : "DELEGAR",
  };
}

/** Guarda la decisión en la transacción de la nota: si falla, no queda ninguna de las dos (PD7). */
export async function registrarDecision(
  tx: Prisma.TransactionClient,
  d: DecisionValidada,
  nota: { Id: bigint; Fecha: Date },
): Promise<void> {
  const dia = diaComprobante(nota.Fecha);
  await tx.decisionAutorizacionFiscal.create({
    data: {
      TenantId: d.tenantId,
      SucursalId: d.sucursalId,
      ComprobanteId: nota.Id,
      UsuarioId: d.usuarioId,
      Politica: d.politica.modalidad,
      PoliticaHeredada: d.politica.heredada,
      Regla: d.regla,
      Decision: d.decision,
      FechaComprobante: fechaStringADb(dia),
      PlazoReferencia: fechaStringADb(plazoDeReferencia(dia)),
    },
    select: { Id: true },
  });
}

/**
 * Venta y cobro nunca se autorizan después (PD1, PD6): si el pedido trae
 * `solicitarArca: false` se rechaza antes de tocar nada, en lugar de ignorarlo.
 */
export async function rechazarPostergacion(
  ctx: { tenantId: bigint; usuarioId: bigint; sucursalId: bigint },
  body: unknown,
): Promise<void> {
  const valor = (body as { solicitarArca?: unknown } | null)?.solicitarArca;
  if (valor === undefined || valor === true) return;
  if (valor !== false) throw createError.validation("solicitarArca tiene que ser verdadero o falso");
  const { elegirOportunidad } = await resolverAutorizacionFiscal(prisma, ctx);
  if (!elegirOportunidad) throw createError.forbidden(SIN_PERMISO);
  throw createError.validation(
    "Esta operación requiere autorización fiscal inmediata: no se puede dejar para después.",
  );
}
