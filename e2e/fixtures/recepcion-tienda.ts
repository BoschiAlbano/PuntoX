/**
 * Lo que las fases del portal leen y limpian por Prisma en la tienda E2E después de una recepción: la
 * compra que carga "Confirmar recepción" no se puede borrar desde la app. Usa el mismo artículo que la
 * fase 14 (`asegurarArticuloRec`) y lo deja igual que ella. Solo toca la tienda E2E.
 */
import { existsSync } from "node:fs";
import { expect } from "@playwright/test";
import { E2E_TENANT } from "./e2e-tenant";

/** Lo crea la fase 14 y queda entre corridas: costo $1.000, lista $1.500 y sin stock. */
export const REC_ARTICULO = {
  descripcion: "E2E Rec Galletitas unidad",
  barras: "E2EREC0001",
  costo: 1000,
  ganancia: 50,
  precio: 1500,
} as const;

type PrismaE2E = InstanceType<(typeof import("../../prisma/generated/prisma/index.js"))["PrismaClient"]>;

async function conPrisma<T>(fn: (prisma: PrismaE2E) => Promise<T>): Promise<T> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { PrismaClient } = await import("../../prisma/generated/prisma/index.js");
  const prisma = new PrismaClient();
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

async function buscar(prisma: PrismaE2E) {
  const tenant = await prisma.tenant.findFirst({
    where: { Nombre: E2E_TENANT.tenantName, Tipo: "TIENDA" },
    select: { Id: true },
  });
  expect(tenant, "falta la tienda E2E").not.toBeNull();
  const articulo = await prisma.articulo.findFirst({
    where: { TenantId: tenant!.Id, CodigoBarra: REC_ARTICULO.barras },
    select: { Id: true, PrecioCosto: true, ArticuloStock: { select: { Stock: true } } },
  });
  expect(articulo, `falta "${REC_ARTICULO.descripcion}": lo crea la fase 14`).not.toBeNull();
  return { tenantId: tenant!.Id, articulo: articulo! };
}

/** Stock total y costo del artículo de la recepción. */
export const articuloDeLaRecepcion = () =>
  conPrisma(async (prisma) => {
    const { articulo } = await buscar(prisma);
    return {
      stock: articulo.ArticuloStock.reduce((suma, s) => suma + Number(s.Stock), 0),
      costo: Number(articulo.PrecioCosto),
    };
  });

/**
 * Borra las compras de esos pedidos (y las que haya dejado una corrida cortada con este artículo), sus
 * asociaciones, y deja el artículo como estaba. No devuelve plata a la caja: es para compras a cuenta
 * corriente, y falla sin tocar nada si alguna se pagó de otra forma.
 */
export const limpiarRecepcion = (pedidos: number[]) =>
  conPrisma(async (prisma) => {
    const { tenantId, articulo } = await buscar(prisma);
    const compras = await prisma.comprobante.findMany({
      where: {
        TenantId: tenantId,
        Comprobante_Compra: { PedidoB2BId: { not: null } },
        OR: [
          { Comprobante_Compra: { PedidoB2BId: { in: pedidos.map(BigInt) } } },
          { DetalleComprobante: { some: { ArticuloId: articulo.Id } } },
        ],
      },
      select: {
        Id: true,
        FormaPago: { where: { EstaEliminado: false }, select: { TipoPago: true } },
        Movimiento: { select: { Id: true } },
      },
    });
    const CUENTA_CORRIENTE = 4;
    expect(
      compras.flatMap((c) => c.FormaPago).filter((f) => f.TipoPago !== CUENTA_CORRIENTE),
      "compras pagadas con plata de la caja: las limpia la fase 14",
    ).toEqual([]);
    const ids = compras.map((c) => c.Id);
    const movimientos = compras.flatMap((c) => c.Movimiento.map((m) => m.Id));

    await prisma.$transaction(
      async (tx) => {
        // El pedido apunta a la compra (Restrict): se suelta antes de borrarla
        await tx.pedidoB2B.updateMany({
          where: { TiendaTenantId: tenantId, ComprobanteCompraId: { in: ids } },
          data: { ComprobanteCompraId: null },
        });
        await tx.movimiento_CuentaCorrienteProveedor.deleteMany({ where: { Id: { in: movimientos } } });
        await tx.formaPago.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.movimiento.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.detalleComprobante.deleteMany({ where: { ComprobanteId: { in: ids }, TenantId: tenantId } });
        await tx.comprobante_Compra.deleteMany({ where: { Id: { in: ids } } });
        await tx.comprobante_CtaCteProveedor.deleteMany({ where: { Id: { in: ids } } });
        await tx.comprobante.deleteMany({ where: { Id: { in: ids }, TenantId: tenantId } });
        await tx.asociacionArticuloProveedor.deleteMany({
          where: { TenantId: tenantId, ArticuloId: articulo.Id },
        });
        await tx.articulo.update({ where: { Id: articulo.Id }, data: { PrecioCosto: REC_ARTICULO.costo } });
        await tx.articuloStock.updateMany({ where: { ArticuloId: articulo.Id }, data: { Stock: 0 } });
        await tx.precioLista.updateMany({
          where: { ArticuloId: articulo.Id },
          data: { PrecioFinal: REC_ARTICULO.precio, PorcentajeGanancia: REC_ARTICULO.ganancia },
        });
      },
      { timeout: 60_000 },
    );
  });
