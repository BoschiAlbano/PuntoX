import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { parseFechaDesde, parseFechaHasta } from "@/lib/utils/rangoFechas";
import { handleError } from "@/lib/errors/handler";
import { TIPO_COMPROBANTE_VENTA, GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { sucursalDeAnaliticas } from "@/lib/analiticas/filtroSucursal";
import { resumenVentas } from "@/lib/analiticas/ventas";

// Solo comprobantes de venta: los renglones de compras, notas de crédito y cobros de cuenta corriente
// no son ventas y distorsionan margen, unidades vendidas y rankings.
const TIPOS_VENTA_ANALITICA = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
];

/**
 * GET /api/analiticas/kpis
 *
 * Retorna KPIs del dashboard de analíticas
 * Query params:
 * - fechaDesde: ISO string (opcional, default: 30 días atrás)
 * - fechaHasta: ISO string (opcional, default: hoy)
 * - periodo: "semanal" | "mensual" (opcional, default: "mensual")
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.ANALITICAS, // Mismo permiso que productos por coherencia
    });
    const { tenantId } = ctx;
    // Filtro de sucursal de la pantalla (no la sucursal activa del header)
    const sucursalId = await sucursalDeAnaliticas(req, ctx);
    /** Para comprobantes, cajas, gastos y movimientos (todos tienen SucursalId). */
    const porSucursal = sucursalId !== undefined ? { SucursalId: sucursalId } : {};

    const searchParams = req.nextUrl.searchParams;

    // Parsear fechas
    const fechaHasta = searchParams.get("fechaHasta")
      ? parseFechaHasta(searchParams.get("fechaHasta")!)
      : new Date();

    const periodo = searchParams.get("periodo") || "mensual";
    const diasAtras = periodo === "semanal" ? 7 : 30;
    const fechaDesde = searchParams.get("fechaDesde")
      ? parseFechaDesde(searchParams.get("fechaDesde")!)
      : new Date(Date.now() - diasAtras * 24 * 60 * 60 * 1000);

    // Período anterior para comparación
    const diasPeriodo = Math.ceil(
      (fechaHasta.getTime() - fechaDesde.getTime()) / (24 * 60 * 60 * 1000),
    );
    const fechaDesdeAnterior = new Date(
      fechaDesde.getTime() - diasPeriodo * 24 * 60 * 60 * 1000,
    );
    const fechaHastaAnterior = new Date(fechaDesde.getTime() - 1);

    const tenantIdBigInt = BigInt(tenantId);

    // 1-4. Ventas netas del período y del anterior (ventas + ND − NC; el
    // Total ya trae el descuento). Ver src/lib/analiticas/ventas.ts
    const [actual, anterior] = await Promise.all([
      resumenVentas({
        tenantId: tenantIdBigInt,
        sucursalId,
        fecha: { gte: fechaDesde, lte: fechaHasta },
      }),
      resumenVentas({
        tenantId: tenantIdBigInt,
        sucursalId,
        fecha: { gte: fechaDesdeAnterior, lte: fechaHastaAnterior },
      }),
    ]);
    const variacion = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : 0);

    const ingresosNetosActual = actual.ingresos;
    const ingresosNetosAnterior = anterior.ingresos;
    const variacionIngresos = variacion(ingresosNetosActual, ingresosNetosAnterior);

    const descuentosActual = actual.descuentos;
    const descuentosAnterior = anterior.descuentos;
    const variacionDescuentos = variacion(descuentosActual, descuentosAnterior);

    const ivaTotalActual = actual.iva;
    const ivaTotalAnterior = anterior.iva;
    const variacionIva = variacion(ivaTotalActual, ivaTotalAnterior);

    const ticketsActual = actual.tickets;
    const ticketsAnterior = anterior.tickets;
    const notasCreditoActual = actual.notasCredito;
    const notasCreditoAnterior = anterior.notasCredito;
    const variacionTickets = variacion(ticketsActual, ticketsAnterior);

    // 5. Estado de caja (última caja abierta/cerrada)
    const ultimaCaja = await prisma.caja.findFirst({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
        ...porSucursal,
      },
      orderBy: {
        FechaApertura: "desc",
      },
      select: {
        Id: true,
        FechaApertura: true,
        FechaCierre: true,
        TotalEntradaEfectivo: true,
        TotalSalidaEfectivo: true,
        MontoInicial: true,
        MontoCierre: true,
      },
    });

    const estadoCaja = ultimaCaja
      ? {
          estaAbierta: !ultimaCaja.FechaCierre,
          fechaApertura: ultimaCaja.FechaApertura,
          fechaCierre: ultimaCaja.FechaCierre,
          totalEntrada: Number(ultimaCaja.TotalEntradaEfectivo),
          totalSalida: Number(ultimaCaja.TotalSalidaEfectivo),
          montoInicial: Number(ultimaCaja.MontoInicial),
          montoCierre: ultimaCaja.MontoCierre
            ? Number(ultimaCaja.MontoCierre)
            : null,
        }
      : null;

    // 6. Margen de ganancia: ingresos netos − costo de lo vendido (menos lo
    // devuelto con Notas de Crédito). Incluye el descuento de los comprobantes.
    const margenGananciaActual = actual.margen;
    const margenGananciaAnterior = anterior.margen;
    const variacionMargen = variacion(margenGananciaActual, margenGananciaAnterior);

    // 7. Ticket promedio
    const ticketPromedioActual =
      ticketsActual > 0 ? ingresosNetosActual / ticketsActual : 0;
    const ticketPromedioAnterior =
      ticketsAnterior > 0 ? ingresosNetosAnterior / ticketsAnterior : 0;
    const variacionTicketPromedio =
      ticketPromedioAnterior > 0
        ? ((ticketPromedioActual - ticketPromedioAnterior) /
            ticketPromedioAnterior) *
          100
        : 0;

    // 8. Productos vendidos (cantidad total)
    const productosVendidosActual = await prisma.detalleComprobante.aggregate({
      where: {
        TenantId: tenantIdBigInt,
        EstaEliminado: false,
        Comprobante: {
          TipoComprobante: { in: TIPOS_VENTA_ANALITICA },
          ...porSucursal,
          Fecha: {
            gte: fechaDesde,
            lte: fechaHasta,
          },
          EstaEliminado: false,
        },
      },
      _sum: {
        Cantidad: true,
      },
    });

    const productosVendidosAnterior = await prisma.detalleComprobante.aggregate(
      {
        where: {
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          Comprobante: {
            TipoComprobante: { in: TIPOS_VENTA_ANALITICA },
            ...porSucursal,
            Fecha: {
              gte: fechaDesdeAnterior,
              lte: fechaHastaAnterior,
            },
            EstaEliminado: false,
          },
        },
        _sum: {
          Cantidad: true,
        },
      },
    );

    const cantidadVendidaActual = Number(
      productosVendidosActual._sum.Cantidad || 0,
    );
    const cantidadVendidaAnterior = Number(
      productosVendidosAnterior._sum.Cantidad || 0,
    );
    const variacionCantidad =
      cantidadVendidaAnterior > 0
        ? ((cantidadVendidaActual - cantidadVendidaAnterior) /
            cantidadVendidaAnterior) *
          100
        : 0;

    // 9. Clientes activos (distinct ClienteId en Comprobante_Factura)
    const clientesActivosActual = await prisma.comprobante_Factura.groupBy({
      by: ["ClienteId"],
      where: {
        Comprobante: {
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          ...porSucursal,
          Fecha: {
            gte: fechaDesde,
            lte: fechaHasta,
          },
        },
      },
    });

    const clientesActivosAnterior = await prisma.comprobante_Factura.groupBy({
      by: ["ClienteId"],
      where: {
        Comprobante: {
          TenantId: tenantIdBigInt,
          EstaEliminado: false,
          ...porSucursal,
          Fecha: {
            gte: fechaDesdeAnterior,
            lte: fechaHastaAnterior,
          },
        },
      },
    });

    const variacionClientes =
      clientesActivosAnterior.length > 0
        ? ((clientesActivosActual.length - clientesActivosAnterior.length) /
            clientesActivosAnterior.length) *
          100
        : 0;

    return NextResponse.json({
      periodo: {
        desde: fechaDesde.toISOString(),
        hasta: fechaHasta.toISOString(),
        tipo: periodo,
      },
      kpis: {
        ingresosNetos: {
          valor: ingresosNetosActual,
          variacion: variacionIngresos,
          periodoAnterior: ingresosNetosAnterior,
        },
        descuentos: {
          valor: descuentosActual,
          variacion: variacionDescuentos,
          periodoAnterior: descuentosAnterior,
        },
        ivaFacturado: {
          valor: ivaTotalActual,
          variacion: variacionIva,
          periodoAnterior: ivaTotalAnterior,
        },
        tickets: {
          valor: ticketsActual,
          variacion: variacionTickets,
          periodoAnterior: ticketsAnterior,
        },
        notasCredito: {
          valor: notasCreditoActual,
          periodoAnterior: notasCreditoAnterior,
        },
        margenGanancia: {
          valor: margenGananciaActual,
          variacion: variacionMargen,
          periodoAnterior: margenGananciaAnterior,
        },
        ticketPromedio: {
          valor: ticketPromedioActual,
          variacion: variacionTicketPromedio,
          periodoAnterior: ticketPromedioAnterior,
        },
        productosVendidos: {
          valor: cantidadVendidaActual,
          variacion: variacionCantidad,
          periodoAnterior: cantidadVendidaAnterior,
        },
        clientesActivos: {
          valor: clientesActivosActual.length,
          variacion: variacionClientes,
          periodoAnterior: clientesActivosAnterior.length,
        },
        estadoCaja,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
