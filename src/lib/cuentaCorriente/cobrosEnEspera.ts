// Cobros que esperan la factura de un pedido (SPEC-CTA-001, D10 y R12).
import type { Prisma } from "../../../prisma/generated/prisma";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { TIPOS_DEBE_CTA_CTE } from "./movimientos";

export interface ResolverCobrosEnEsperaArgs {
  tenantId: bigint;
  cobroIds: bigint[];
  /** La factura a la que se aplican; `null` si el pedido se anuló sin facturar. */
  facturaId: bigint | null;
}

/**
 * Resuelve cobros que esperaban su factura (se resuelve una sola vez, R12).
 *
 * - Con `facturaId`: el cobro se aplica a esa factura (D8) y deja de esperar. La factura tiene
 *   que ser del mismo comercio y del mismo cliente que cada cobro.
 * - Con `facturaId: null`: solo deja de esperar; pasa a imputarse a lo más viejo.
 *
 * Errores: cobro inexistente o de otro comercio (404); cobro que no espera, o que otro
 * flujo resolvió en el medio (409); factura ajena o de otro cliente (400).
 */
export async function resolverCobrosEnEspera(
  tx: Pick<Prisma.TransactionClient, "comprobante" | "comprobante_CuentaCorriente">,
  { tenantId, cobroIds, facturaId }: ResolverCobrosEnEsperaArgs,
): Promise<void> {
  const ids = [...new Set(cobroIds)];
  if (ids.length === 0) return;

  const cobros = await tx.comprobante.findMany({
    where: {
      Id: { in: ids },
      TenantId: tenantId,
      EstaEliminado: false,
      TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
    },
    select: {
      Id: true,
      Comprobante_CuentaCorriente: { select: { ClienteId: true, EsperaFactura: true } },
    },
  });

  const cobrosCC = cobros.filter((c) => c.Comprobante_CuentaCorriente);
  if (cobrosCC.length !== ids.length) {
    throw createError.notFound("Algún cobro no existe en este comercio");
  }
  if (cobrosCC.some((c) => !c.Comprobante_CuentaCorriente?.EsperaFactura)) {
    throw createError.conflict("El cobro ya está resuelto: no espera una factura");
  }

  if (facturaId !== null) {
    const factura = await tx.comprobante.findFirst({
      where: {
        Id: facturaId,
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: { in: TIPOS_DEBE_CTA_CTE },
      },
      select: {
        FormaPago: {
          where: { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE },
          select: { FormaPago_CtaCte: { select: { ClienteId: true } } },
        },
      },
    });
    if (!factura) {
      throw createError.validation("La factura no existe en este comercio");
    }
    const clientesDeLaFactura = new Set(
      factura.FormaPago.map((fp) => fp.FormaPago_CtaCte?.ClienteId?.toString()),
    );
    const esDeOtroCliente = cobrosCC.some(
      (c) => !clientesDeLaFactura.has(c.Comprobante_CuentaCorriente?.ClienteId.toString()),
    );
    if (esDeOtroCliente) {
      throw createError.validation("La factura no es del mismo cliente que el cobro");
    }
  }

  // El where repite la espera: si otro flujo resolvió un cobro en el medio, no se pisa
  const { count } = await tx.comprobante_CuentaCorriente.updateMany({
    where: { Id: { in: ids }, EsperaFactura: true, Comprobante: { TenantId: tenantId } },
    data: { EsperaFactura: false, ...(facturaId !== null ? { FacturaImputadaId: facturaId } : {}) },
  });
  if (count !== ids.length) {
    throw createError.conflict("El cobro ya está resuelto: no espera una factura");
  }
}

/**
 * Lo que se cobró al entregar en el momento y esperaba la factura del pedido (SPEC-CALLE-003 D14,
 * R9): al facturarlo va a esa factura; con `facturaId: null` (cancelado o rechazado), a lo más
 * viejo. Va en la transacción que cambia el pedido. Sin cobros en espera no hace nada.
 */
export async function resolverCobrosDelPedido(
  tx: Pick<Prisma.TransactionClient, "comprobante" | "comprobante_CuentaCorriente">,
  p: { tenantId: bigint; pedidoId: bigint; facturaId: bigint | null },
): Promise<void> {
  const enEspera = await tx.comprobante_CuentaCorriente.findMany({
    where: {
      PedidoB2BId: p.pedidoId,
      EsperaFactura: true,
      Comprobante: { TenantId: p.tenantId, EstaEliminado: false },
    },
    select: { Id: true },
  });
  await resolverCobrosEnEspera(tx, {
    tenantId: p.tenantId,
    cobroIds: enEspera.map((c) => c.Id),
    facturaId: p.facturaId,
  });
}

/** Lo ya cobrado por un pedido y que espera su factura: no se cobra dos veces (SPEC-CALLE-002 D19). */
export async function cobradoDelPedido(
  db: Pick<Prisma.TransactionClient, "comprobante">,
  p: { tenantId: bigint; pedidoId: bigint },
): Promise<number> {
  const { _sum } = await db.comprobante.aggregate({
    where: {
      TenantId: p.tenantId,
      EstaEliminado: false,
      Comprobante_CuentaCorriente: { PedidoB2BId: p.pedidoId, EsperaFactura: true },
    },
    _sum: { Total: true },
  });
  return Number(_sum.Total ?? 0);
}
