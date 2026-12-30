/**
 * Remito de entrega (SPEC-CALLE-002 D14, `COMP-4`): deja constancia de lo entregado y nada más. No
 * es una venta: no lleva formas de pago, no toca caja, stock ni cuenta corriente, y no admite NC ni
 * devolución. Es del núcleo: no sabe de pedidos ni de la calle.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { tomarFotoComprobante } from "./datosImpresion";

const REMITO_ENTREGA = TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA;

export async function crearRemitoEntrega(
  tx: Prisma.TransactionClient,
  p: {
    tenantId: bigint;
    usuarioId: bigint;
    empleadoId: bigint;
    sucursalId: bigint;
    clienteId: bigint;
    renglones: { articuloId: bigint; cantidad: number; precioUnitario: number }[];
  },
): Promise<{ comprobanteId: bigint; numero: number; total: number }> {
  const renglones = p.renglones
    .map((r) => ({ ...r, cantidad: redondearCantidad(r.cantidad) }))
    .filter((r) => r.cantidad > 0);
  if (renglones.length === 0) throw createError.validation("El remito no tiene nada entregado");

  const [cliente, articulos] = await Promise.all([
    tx.persona.count({ where: { Id: p.clienteId, TenantId: p.tenantId, Persona_Cliente: { isNot: null } } }),
    tx.articulo.findMany({
      where: { Id: { in: renglones.map((r) => r.articuloId) }, TenantId: p.tenantId },
      select: { Id: true, Codigo: true, Descripcion: true, Iva: { select: { Porcentaje: true } } },
    }),
  ]);
  if (cliente === 0) throw createError.notFound("Cliente no encontrado");
  const porId = new Map(articulos.map((a) => [a.Id, a]));

  const detalles = renglones.map((r) => {
    const articulo = porId.get(r.articuloId);
    if (!articulo) throw createError.notFound("Uno o más productos no fueron encontrados");
    return {
      TenantId: p.tenantId,
      ArticuloId: articulo.Id,
      Codigo: String(articulo.Codigo),
      Descripcion: articulo.Descripcion,
      Cantidad: r.cantidad,
      Iva: articulo.Iva.Porcentaje,
      Precio: r.precioUnitario,
      SubTotal: redondear2(r.cantidad * r.precioUnitario),
      EstaEliminado: false,
    };
  });
  const total = redondear2(detalles.reduce((suma, d) => suma + d.SubTotal, 0));

  const numero = await getNextNumeroComprobante(p.tenantId, REMITO_ENTREGA, p.sucursalId, tx);
  const comprobante = await tx.comprobante.create({
    data: {
      TenantId: p.tenantId,
      UsuarioId: p.usuarioId,
      EmpleadoId: p.empleadoId,
      SucursalId: p.sucursalId,
      Fecha: new Date(),
      Numero: numero,
      SubTotal: total,
      Descuento: 0,
      Total: total,
      Iva21: 0,
      Iva105: 0,
      TipoComprobante: REMITO_ENTREGA,
      DescontoStock: false,
      EstaEliminado: false,
    },
  });
  await tx.detalleComprobante.createMany({
    data: detalles.map((d) => ({ ...d, ComprobanteId: comprobante.Id })),
  });
  await tx.comprobante_Remito.create({ data: { Id: comprobante.Id, ClienteId: p.clienteId } });
  await tomarFotoComprobante(tx, comprobante.Id, p.tenantId);
  return { comprobanteId: comprobante.Id, numero, total };
}

/**
 * Anula el remito: deja de figurar y su link público no está más disponible. El número no se
 * reutiliza.
 */
export async function anularRemitoEntrega(
  tx: Prisma.TransactionClient,
  p: { tenantId: bigint; comprobanteId: bigint },
): Promise<void> {
  const { count } = await tx.comprobante.updateMany({
    where: {
      Id: p.comprobanteId,
      TenantId: p.tenantId,
      TipoComprobante: REMITO_ENTREGA,
      EstaEliminado: false,
    },
    data: { EstaEliminado: true },
  });
  if (count === 0) throw createError.conflict("El remito de entrega ya estaba anulado");
}
