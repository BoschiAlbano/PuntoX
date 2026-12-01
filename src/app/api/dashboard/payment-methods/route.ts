import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { TIPOS_VENTA_NETA } from "@/lib/analiticas/ventas";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { parseFechaDesde, rangoDiaArgentina } from "@/lib/utils/rangoFechas";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
    });

    if (!sucursalId) {
      return NextResponse.json(
        { error: "Sucursal no especificada" },
        { status: 400 },
      );
    }

    const tenantIdBigInt = BigInt(tenantId);
    const sucursalIdBigInt = BigInt(sucursalId);

    const searchParams = req.nextUrl.searchParams;

    // Día en hora Argentina ("YYYY-MM-DD" o hoy). Antes "?date=" se corría
    // al día anterior y "hoy" dependía de la zona del servidor (UTC).
    const queryDate = searchParams.get("date");
    const dia = rangoDiaArgentina(
      queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)
        ? parseFechaDesde(queryDate)
        : new Date(),
    );
    const fechaInicioGte = dia.desde;
    const fechaFinLt = dia.hasta;

    // Cobros de ventas (y Notas de Débito); lo devuelto con Notas de Crédito
    // resta del medio de pago. Ver lib/analiticas/ventas.ts
    const pagosDe = (tipos: number[]) =>
      prisma.formaPago.groupBy({
        by: ["TipoPago"],
        where: {
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          ComprobanteId: { not: null },
          Comprobante: {
            SucursalId: sucursalIdBigInt,
            Fecha: { gte: fechaInicioGte, lt: fechaFinLt },
            EstaEliminado: false,
            TipoComprobante: { in: tipos },
          },
        },
        _count: { Id: true },
        _sum: { Monto: true },
      });
    const [cobros, devoluciones] = await Promise.all([
      pagosDe(TIPOS_VENTA_NETA.filter((t) => t !== TIPO_COMPROBANTE_VENTA.NOTA_CREDITO)),
      pagosDe([TIPO_COMPROBANTE_VENTA.NOTA_CREDITO]),
    ]);
    const devuelto = new Map(
      devoluciones.map((d) => [d.TipoPago, Number(d._sum.Monto || 0)]),
    );
    const pagosAgrupados = cobros.map((c) => ({
      TipoPago: c.TipoPago,
      _count: c._count,
      _sum: { Monto: Number(c._sum.Monto || 0) - (devuelto.get(c.TipoPago) ?? 0) },
    }));
    const totalPagos = pagosAgrupados.reduce((s, p) => s + p._count.Id, 0);

    const mapTipoPago = Object.entries(TIPO_PAGO).reduce(
      (acc, [key, value]) => {
        acc[value] = key.replace("_", " ");
        return acc;
      },
      {} as Record<number, string>,
    );

    const paymentMethods = Object.keys(mapTipoPago).map((key) => ({
      TipoPago: Number(key),
      name: mapTipoPago[Number(key)],
      pct: 0,
      money: 0,
      count: 0,
    }));

    if (totalPagos > 0) {
      pagosAgrupados.forEach((item) => {
        const transacciones = item._count.Id;
        const pct = (transacciones / totalPagos) * 100;

        const index = paymentMethods.findIndex(
          (p) => p.TipoPago === item.TipoPago,
        );
        if (index !== -1) {
          paymentMethods[index].pct = Number(pct.toFixed(1));
          paymentMethods[index].money = Number(item._sum.Monto || 0);
          paymentMethods[index].count = transacciones;
        } else {
          paymentMethods.push({
            TipoPago: item.TipoPago,
            name: "OTROS",
            pct: Number(pct.toFixed(1)),
            money: Number(item._sum.Monto || 0),
            count: transacciones,
          });
        }
      });
    }

    paymentMethods.sort((a, b) => b.count - a.count);

    return NextResponse.json({
      totalTransacciones: totalPagos,
      paymentMethods: paymentMethods.map(({ TipoPago, ...rest }) => rest),
    });
  } catch (error) {
    return handleError(error);
  }
}
