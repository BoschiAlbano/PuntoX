import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { evaluarCompartible } from "@/lib/comprobantes/compartible";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { handleError } from "@/lib/errors/handler";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { avisarFactura } from "@/lib/pedidos/facturarPedido";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import {
  liberarReservaVencida,
  seleccionarPorVencerHoy,
  seleccionarVencidas,
} from "@/lib/pedidos/vencimiento";
import { fechaArgentina } from "@/lib/utils/rangoFechas";

/** Tipo de la notificación "hoy vencen reservas", para no repetirla el mismo día. */
const ENTIDAD_TIPO_VENCEN_HOY = "RESERVAS_VENCEN_HOY";

/** Transacciones cortas, una por pedido. */
const OPCIONES_TX = { timeout: 15_000, maxWait: 10_000 } as const;

/**
 * GET /api/cron/reservas-pedidos
 *
 * Tarea diaria de los pedidos B2B (SPEC-PROV-006, D10 a D12, R5):
 * 1. Libera la reserva de los pedidos `PENDIENTE` vencidos (una transacción por pedido) y
 *    avisa al proveedor y a la tienda DESPUÉS del commit. El pedido sigue `PENDIENTE`.
 * 2. Avisa a cada proveedor cuántas reservas vencen hoy (una notificación por proveedor y
 *    día; si el cron corre de nuevo el mismo día, no se repite).
 * 3. Manda los avisos de factura que quedaron pendientes porque la factura todavía no tenía
 *    CAE, ahora que ARCA la autorizó.
 *
 * Es idempotente: `liberarReservaVencida()` marca con una actualización condicional y
 * `avisarFactura()` apaga `AvisoFacturaPendiente` de la misma forma. Un pedido que falla se
 * loguea y no corta a los demás.
 *
 * Llamado por Vercel Cron una vez por día (ver vercel.json).
 * Seguridad: header Authorization: Bearer CRON_SECRET (mismo patrón que
 * cron/suscripciones); sin CRON_SECRET solo se permite desde localhost.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (cronSecret) {
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
  } else {
    const host = req.headers.get("host") || "";
    const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
    if (!isLocal) {
      return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 401 });
    }
  }

  try {
    const ahora = new Date();
    let liberadas = 0;
    let avisosVencenHoy = 0;
    let avisosFactura = 0;
    let errores = 0;

    // 1. Reservas vencidas: se liberan y se avisa después del commit
    try {
      const vencidas = await seleccionarVencidas(prisma, ahora);
      for (const pedido of vencidas) {
        try {
          const resultado = await prisma.$transaction(async (tx) => {
            await configurarTimeoutLocks(tx);
            return liberarReservaVencida(tx, pedido.Id, ahora);
          }, OPCIONES_TX);
          // Otra corrida (o un cambio del pedido) ya lo resolvió: no se avisa de nuevo
          if (!resultado.liberado) continue;
          liberadas++;

          await notificarAdministradores(resultado.proveedorTenantId, {
            tipo: "WARNING",
            titulo: `Reserva vencida: ${resultado.numeroTexto}`,
            mensaje: `La reserva del pedido ${resultado.numeroTexto} venció y se liberó el stock`,
            accionUrl: `/portal-proveedor/pedidos/${resultado.pedidoId}`,
            entidadTipo: "PEDIDO_B2B",
            entidadId: String(resultado.pedidoId),
          });
          if (resultado.tiendaTenantId !== null) {
            await notificarAdministradores(resultado.tiendaTenantId, {
              tipo: "INFO",
              titulo: `Reserva vencida: ${resultado.numeroTexto}`,
              mensaje: `La reserva de tu pedido ${resultado.numeroTexto} venció`,
              accionUrl: `/compras/marketplace/pedidos/${resultado.pedidoId}`,
              entidadTipo: "PEDIDO_B2B",
              entidadId: String(resultado.pedidoId),
            });
          }
        } catch (error) {
          errores++;
          console.error(
            `[cron reservas-pedidos] No se pudo liberar la reserva del pedido ${formatearNumeroPedido(pedido.NumeroPedido)}:`,
            error,
          );
        }
      }
    } catch (error) {
      errores++;
      console.error("[cron reservas-pedidos] No se pudieron buscar las reservas vencidas:", error);
    }

    // 2. Reservas que vencen hoy: un aviso por proveedor y día
    try {
      const porVencer = await seleccionarPorVencerHoy(prisma, ahora);
      const porProveedor = new Map<bigint, number>();
      for (const pedido of porVencer) {
        porProveedor.set(pedido.ProveedorTenantId, (porProveedor.get(pedido.ProveedorTenantId) ?? 0) + 1);
      }
      const hoy = fechaArgentina(ahora);
      for (const [proveedorTenantId, cantidad] of porProveedor) {
        try {
          // Una vez por día: si el cron corre de nuevo, no se repite
          const existente = await prisma.notificacion.findFirst({
            where: { TenantId: proveedorTenantId, EntidadTipo: ENTIDAD_TIPO_VENCEN_HOY, EntidadId: hoy },
            select: { Id: true },
          });
          if (existente) continue;

          await notificarAdministradores(proveedorTenantId, {
            tipo: "WARNING",
            titulo: "Reservas que vencen hoy",
            mensaje:
              cantidad === 1
                ? "Hoy vence 1 reserva de pedidos"
                : `Hoy vencen ${cantidad} reservas de pedidos`,
            accionUrl: "/portal-proveedor/pedidos",
            entidadTipo: ENTIDAD_TIPO_VENCEN_HOY,
            entidadId: hoy,
          });
          avisosVencenHoy++;
        } catch (error) {
          errores++;
          console.error(
            `[cron reservas-pedidos] No se pudo avisar las reservas que vencen hoy al proveedor ${proveedorTenantId}:`,
            error,
          );
        }
      }
    } catch (error) {
      errores++;
      console.error("[cron reservas-pedidos] No se pudieron buscar las reservas que vencen hoy:", error);
    }

    // 3. Avisos de factura pendientes: solo los que ya tienen CAE (o no pasan por ARCA)
    try {
      const pendientes = await prisma.pedidoB2B.findMany({
        where: { Estado: "FACTURADO", AvisoFacturaPendiente: true, ComprobanteVentaId: { not: null } },
        select: {
          Id: true,
          ProveedorTenantId: true,
          ComprobanteVenta: {
            select: {
              TipoComprobante: true,
              FacturaElectronica: {
                select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true },
              },
            },
          },
        },
        orderBy: { Id: "asc" },
      });
      const usaArca = new Map<bigint, boolean>();
      for (const pedido of pendientes) {
        try {
          const comprobante = pedido.ComprobanteVenta;
          if (!comprobante) continue;
          const fe = comprobante.FacturaElectronica;
          let requiereArca = !!fe;
          if (!fe && requiereAutorizacionAfip(comprobante.TipoComprobante)) {
            // Sin registro de ARCA: falta autorizarla solo si el proveedor usa ARCA
            const proveedor = pedido.ProveedorTenantId;
            if (!usaArca.has(proveedor)) {
              usaArca.set(proveedor, await isFacturacionElectronicaHabilitada(proveedor));
            }
            requiereArca = usaArca.get(proveedor)!;
          }
          const { compartible } = evaluarCompartible({
            tipoComprobante: comprobante.TipoComprobante,
            facturaElectronica: fe,
            estadoVisible: estadoVisibleDe(fe, { requiereArca }),
          });
          // Sin CAE todavía: sigue pendiente para la corrida de mañana
          if (!compartible) continue;

          // `usuarioId: null`: se usa el que facturó el pedido; el origen del link sale de
          // NEXT_PUBLIC_SITE_URL (no hay request de un usuario). Nunca lanza.
          const resultado = await avisarFactura(prisma, {
            pedidoId: pedido.Id,
            tenantId: pedido.ProveedorTenantId,
            usuarioId: null,
            autorizado: true,
          });
          if (resultado.avisado) avisosFactura++;
          else if (resultado.motivo === "ERROR") errores++;
        } catch (error) {
          errores++;
          console.error(`[cron reservas-pedidos] No se pudo avisar la factura del pedido ${pedido.Id}:`, error);
        }
      }
    } catch (error) {
      errores++;
      console.error("[cron reservas-pedidos] No se pudieron buscar los avisos de factura pendientes:", error);
    }

    return NextResponse.json({ liberadas, avisosVencenHoy, avisosFactura, errores });
  } catch (error) {
    return handleError(error);
  }
}
