import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { resumenVentas } from "@/lib/analiticas/ventas";
import {
  rangoDiaArgentina,
  rangoMesArgentina,
} from "@/lib/utils/rangoFechas";
import { getAuthContext } from "@/lib/auth/getAuthUser";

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

    // Días y meses en hora Argentina (el servidor está en UTC)
    const hoy = rangoDiaArgentina();
    const ayer = rangoDiaArgentina(new Date(), -1);
    const mes = rangoMesArgentina();
    const mesAnterior = rangoMesArgentina(new Date(), -1);
    const hoyInicio = hoy.desde;
    const hoyFin = hoy.hasta;
    const ayerInicio = ayer.desde;

    // Ventas netas (ventas + Notas de Débito − Notas de Crédito) de la sucursal
    const ventasDe = (desde: Date, hasta: Date) =>
      resumenVentas({
        tenantId: tenantIdBigInt,
        sucursalId: sucursalIdBigInt,
        fecha: { gte: desde, lt: hasta },
      });

    // ---- PROMESA 3: Stock Bajo ----
    // Un artículo solo se considera en alerta cuando el mínimo es positivo y el stock actual
    // está por debajo o igual al mínimo. Esto debe coincidir con la lista de productos.
    const stockBajoRawPromise = prisma.$queryRaw`
      SELECT COUNT(*) as "count"
      FROM "ArticuloStock" ast
      JOIN "Articulo" a ON a."Id" = ast."ArticuloId"
      WHERE ast."TenantId" = ${tenantIdBigInt}
        AND ast."SucursalId" = ${sucursalIdBigInt}
        AND a."EstaEliminado" = false
        AND COALESCE(ast."StockMinimo", a."StockMinimo", 0) > 0
        AND ast."Stock" <= COALESCE(ast."StockMinimo", a."StockMinimo", 0)
    `;

    // ---- PROMESA 6 & 7: Clientes del Día (Distinct IDs) ----
    const clientesHoyPromise = prisma.comprobante_Factura.groupBy({
      by: ["ClienteId"],
      where: {
        Comprobante: {
          TenantId: tenantIdBigInt,
          SucursalId: sucursalIdBigInt,
          EstaEliminado: false,
          Fecha: { gte: hoyInicio, lt: hoyFin },
        },
      },
    });

    const clientesAyerPromise = prisma.comprobante_Factura.groupBy({
      by: ["ClienteId"],
      where: {
        Comprobante: {
          TenantId: tenantIdBigInt,
          SucursalId: sucursalIdBigInt,
          EstaEliminado: false,
          Fecha: { gte: ayerInicio, lt: hoyInicio },
        },
      },
    });

    // Ejecutamos en paralelo
    const [
      ventasHoy,
      ventasAyer,
      ventasMes,
      ventasMesAnterior,
      stockBajoResult,
      clientesHoy,
      clientesAyer,
      gastosHoy,
    ] = await Promise.all([
      ventasDe(hoy.desde, hoy.hasta),
      ventasDe(ayer.desde, ayer.hasta),
      ventasDe(mes.desde, mes.hasta),
      ventasDe(mesAnterior.desde, mesAnterior.hasta),
      stockBajoRawPromise,
      clientesHoyPromise,
      clientesAyerPromise,
      // Gastos del día de la sucursal, de todas sus cajas (no solo la abierta)
      prisma.gasto.aggregate({
        where: {
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          Caja: { SucursalId: sucursalIdBigInt },
          Fecha: { gte: hoy.desde, lt: hoy.hasta },
        },
        _sum: { Monto: true },
        _count: true,
      }),
    ]);

    // Procesar resultados

    const variacion = (a: number, b: number) =>
      b > 0 ? Number((((a - b) / b) * 100).toFixed(2)) : 0;

    // 1. Ventas Hoy
    const ventasHoyMonto = ventasHoy.ingresos;
    const ventasHoyCount = ventasHoy.tickets;
    const percepcionVentas = variacion(ventasHoyMonto, ventasAyer.ingresos);

    // 2. Stock Bajo
    const stockBajoArray = stockBajoResult as any[];
    const stockBajoCount =
      stockBajoArray.length > 0 ? Number(stockBajoArray[0].count) : 0;

    // 4. Clientes del Día
    const clientesHoyCount = clientesHoy.length;
    const clientesAyerCount = clientesAyer.length;
    let percepcionClientes = 0;
    if (clientesAyerCount > 0) {
      percepcionClientes =
        ((clientesHoyCount - clientesAyerCount) / clientesAyerCount) * 100;
    }

    return NextResponse.json({
      todaySales: {
        amount: ventasHoyMonto,
        transactions: ventasHoyCount,
        percentage: percepcionVentas,
      },
      lowStock: {
        count: stockBajoCount,
      },
      todayExpenses: {
        amount: Number(gastosHoy._sum.Monto ?? 0),
        count: gastosHoy._count,
      },
      todayRevenue: {
        amount: ventasHoyMonto,
        percentage: percepcionVentas,
      },
      monthRevenue: {
        amount: ventasMes.ingresos,
        percentage: variacion(ventasMes.ingresos, ventasMesAnterior.ingresos),
      },
      todayClients: {
        count: clientesHoyCount,
        percentage: Number(percepcionClientes.toFixed(2)),
      },
      activeClients: {
        count: clientesHoyCount,
        percentage: Number(percepcionClientes.toFixed(2)),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
