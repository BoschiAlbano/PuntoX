import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  GET_PERMISSIONS,
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";
import { crearDevolucion } from "@/lib/comprobantes/crearDevolucion";
import { SELECT_DEVUELTO, devueltoDe } from "@/lib/comprobantes/devolucion.db";
import { SELECT_LINEA, aLineaFactura } from "@/lib/comprobantes/notaCredito.db";
import { disponiblesPorLinea } from "@/lib/comprobantes/notaCredito";
import {
  consultaDevolucionSchema,
  crearDevolucionSchema,
} from "@/lib/validations/devolucion.schema";

/**
 * POST: devuelve renglones de un presupuesto o remito de venta con un
 * comprobante no fiscal (SPEC-COMP-003). No va a ARCA.
 *
 * La ruta es fina (D10): sesión, validación y sucursal. Los controles del
 * origen, la caja, los locks, el stock y la cuenta corriente están en
 * `crearDevolucion()`, que corre todo en una transacción.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.VENTAS });
    const tenantId = BigInt(ctx.tenantId);
    const datos = crearDevolucionSchema.parse(await req.json());

    const usuario = await prisma.usuario.findFirst({
      where: { Id: BigInt(ctx.usuarioId), TenantId: tenantId, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
      },
    });
    if (!usuario) throw createError.unauthorized("Usuario no encontrado");

    // La mercadería vuelve a la sucursal donde se hace la devolución
    const sucursalId = ctx.sucursalId
      ? BigInt(ctx.sucursalId)
      : usuario.Sucursales[0]?.SucursalId;
    if (!sucursalId) throw createError.validation("No tenés una sucursal asignada");

    const devolucion = await crearDevolucion({
      tenantId,
      usuarioId: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      sucursalId,
      comprobanteOrigenId: BigInt(datos.comprobanteId),
      renglones: datos.items,
      formaDevolucion: datos.tipoPago,
      tipoTarjeta: datos.tipoTarjeta,
    });

    return NextResponse.json(
      {
        comprobante: {
          id: Number(devolucion.Id),
          numero: devolucion.Numero,
          total: Number(devolucion.Total),
          fecha: devolucion.Fecha.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/**
 * GET `?comprobanteId=`: por renglón de un presupuesto o remito, lo vendido, lo
 * ya devuelto y lo que queda por devolver (para el modal). Lo devuelto se
 * cuenta por artículo, como en la Nota de Crédito.
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: GET_PERMISSIONS.VENTAS });
    const tenantId = BigInt(ctx.tenantId);
    const { comprobanteId } = consultaDevolucionSchema.parse({
      comprobanteId: req.nextUrl.searchParams.get("comprobanteId"),
    });

    const origen = await prisma.comprobante.findFirst({
      where: { Id: BigInt(comprobanteId), TenantId: tenantId, EstaEliminado: false },
      select: {
        Id: true,
        TipoComprobante: true,
        Numero: true,
        DetalleComprobante: { where: { EstaEliminado: false }, select: SELECT_LINEA },
        Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: {
          where: { Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false } },
          select: SELECT_DEVUELTO,
        },
      },
    });
    if (!origen) throw createError.notFound("Comprobante no encontrado");

    // D15: las facturas van con Nota de Crédito; solo presupuestos y remitos se devuelven
    if (
      origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.FACTURA_A ||
      origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.FACTURA_B ||
      origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.FACTURA_C
    ) {
      throw createError.validation("Las facturas se corrigen con una Nota de Crédito");
    }
    if (
      origen.TipoComprobante !== TIPO_COMPROBANTE_VENTA.PRESUPUESTO &&
      origen.TipoComprobante !== TIPO_COMPROBANTE_VENTA.REMITO
    ) {
      throw createError.validation("La devolución es solo para presupuestos y remitos de venta");
    }

    const lineas = origen.DetalleComprobante.map(aLineaFactura);
    const devuelto = devueltoDe(
      origen.Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante,
    );
    const disponibles = disponiblesPorLinea(lineas, devuelto);

    return NextResponse.json({
      comprobanteId: Number(origen.Id),
      tipoComprobante: origen.TipoComprobante,
      numero: origen.Numero,
      renglones: lineas.map((l) => {
        const disponible = disponibles.get(l.detalleId) ?? 0;
        return {
          detalleId: l.detalleId,
          articuloId: l.articuloId,
          codigo: l.codigo,
          descripcion: l.descripcion,
          vendido: l.cantidad,
          // Lo devuelto sale de lo disponible, ya repartido por artículo
          devuelto: Math.round((l.cantidad - disponible + Number.EPSILON) * 1000) / 1000,
          disponible,
          precio: l.precio,
        };
      }),
    });
  } catch (error) {
    return handleError(error);
  }
}
