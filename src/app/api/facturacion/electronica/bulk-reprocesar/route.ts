import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import {
  getArcaConfig,
  getUltimoComprobanteAutorizado,
} from "@/lib/services/arca.service";
import {
  ESTADO_FACTURA_ELECTRONICA,
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
} from "@/lib/constants/afip";
import { parseArcaObservations } from "@/lib/constants/arca-errors";
import { planIncluyeAFIP } from "@/lib/planes/features";

/**
 * Parsea una fecha en formato YYYY-MM-DD a un objeto Date en UTC
 * Esto evita problemas de timezone al interpretar "2026-06-23" como medianoche UTC
 */
function parseDateFromString(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, sucursalId: sucursalHeaderId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VENTAS,
    });
    if (!tenantId) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    await assertDentroDelLimite(LIMITES_API.arcaLoteComercio, String(tenantId), "Demasiados reprocesos en lote");

    const tenantIdBigInt = BigInt(tenantId);

    const body = await req.json();
    const { comprobantesIds, fecha, tipoComprobante } = body;

    if (!Array.isArray(comprobantesIds) || comprobantesIds.length === 0) {
      return NextResponse.json(
        { error: "Debe proporcionar una lista de IDs de comprobantes" },
        { status: 400 },
      );
    }

    let fechaUniforme: Date | null = null;
    if (fecha) {
      try {
        fechaUniforme = parseDateFromString(fecha);
        if (isNaN(fechaUniforme.getTime())) {
          return NextResponse.json(
            { error: "Fecha inválida" },
            { status: 400 },
          );
        }
      } catch (error) {
        return NextResponse.json(
          { error: `Fecha inválida: ${fecha}. Debe ser en formato YYYY-MM-DD` },
          { status: 400 },
        );
      }
    }

    // Verificar primero si el plan incluye AFIP (mensaje distinto de "faltan
    // certificados" para no confundir a un tenant cuyo plan simplemente no
    // lo incluye).
    const incluyeAFIP = await planIncluyeAFIP(Number(tenantId));
    if (!incluyeAFIP) {
      return NextResponse.json(
        {
          error:
            "Tu plan no incluye Facturación Electrónica. Actualizá tu plan para emitir comprobantes AFIP.",
        },
        { status: 403 },
      );
    }

    const arcaHabilitada =
      await isFacturacionElectronicaHabilitada(tenantIdBigInt);
    if (!arcaHabilitada) {
      return NextResponse.json(
        {
          error:
            "La facturación electrónica no está habilitada o faltan certificados",
        },
        { status: 400 },
      );
    }

    const resultados: any[] = [];
    let exitosos = 0;
    let fallidos = 0;
    const comprobantesFallidos: {
      comprobanteId: bigint;
      sucursalId: bigint;
      errorMessage: string;
    }[] = [];

    for (const id of comprobantesIds) {
      const comprobanteId = BigInt(id);

      const comprobante = await prisma.comprobante.findUnique({
        where: {
          Id: comprobanteId,
          TenantId: tenantIdBigInt,
        },
        include: {
          FacturaElectronica: true,
        },
      });

      if (!comprobante) {
        resultados.push({
          id,
          status: "error",
          message: "Comprobante no encontrado",
        });
        fallidos++;
        continue;
      }

      if (
        comprobante.FacturaElectronica?.Estado ===
        ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
      ) {
        resultados.push({ id, status: "skipped", message: "Ya autorizado" });
        continue;
      }

      // Sucursal del comprobante; si es viejo y no la tiene, la del header
      // (0 = no vino el header)
      const sucursalId =
        comprobante.SucursalId ??
        (sucursalHeaderId ? BigInt(sucursalHeaderId) : null);

      if (!sucursalId) {
        resultados.push({
          id,
          status: "error",
          message: "Sin sucursal asignada",
        });
        fallidos++;
        continue;
      }

      // Con una autorización pendiente no se cambia fecha ni tipo: cambiarlos
      // dejaría la FE guardada distinta del comprobante.
      if (
        comprobante.FacturaElectronica?.Estado ===
          ESTADO_FACTURA_ELECTRONICA.PENDIENTE &&
        (fechaUniforme || tipoComprobante)
      ) {
        resultados.push({
          id,
          status: "error",
          message:
            "Tiene una autorización pendiente de verificar: reprocesalo primero sin cambiar fecha ni tipo",
        });
        fallidos++;
        continue;
      }

      if (fechaUniforme) {
        await prisma.comprobante.update({
          where: { Id: comprobanteId },
          data: { Fecha: fechaUniforme },
        });
      }

      // El cambio de tipo es solo entre Factura A/B/C: una Nota de Crédito o
      // de Débito toma su letra de la factura asociada.
      const FACTURAS = [1, 2, 3];
      if (
        tipoComprobante &&
        FACTURAS.includes(comprobante.TipoComprobante) &&
        FACTURAS.includes(Number(tipoComprobante))
      ) {
        await prisma.comprobante.update({
          where: { Id: comprobanteId },
          data: { TipoComprobante: tipoComprobante },
        });
        comprobante.TipoComprobante = tipoComprobante;
      }

      // La FE previa (PENDIENTE o RECHAZADA) no se borra acá: la recupera o la
      // limpia autorizarComprobante después de consultar a ARCA.
      let result;
      try {
        result = await autorizarComprobante(
          comprobanteId,
          tenantIdBigInt,
          sucursalId,
        );
      } catch (err: any) {
        // Un P2002 (o cualquier excepción) es error de este ítem: no se borran
        // FE de otros comprobantes y el lote sigue.
        console.error(
          `[bulk-reprocesar] Error en comprobante ${id}:`,
          err.message,
        );
        const errorMsg =
          err.code === "P2002"
            ? "Conflicto de número de comprobante. Ya existe un comprobante con ese número en ARCA."
            : `Error inesperado: ${err.message}`;
        comprobantesFallidos.push({
          comprobanteId,
          sucursalId,
          errorMessage: errorMsg,
        });
        resultados.push({ id, status: "error", message: errorMsg });
        fallidos++;
        continue;
      }

      if (result.success) {
        resultados.push({ id, status: "success", cae: result.cae });
        exitosos++;
      } else {
        const errorMsg = parseArcaObservations(
          result.errores || result.observaciones || "Rechazado por ARCA",
        );
        if (result.facturaElectronicaId) {
          // Una FE PENDIENTE (resultado incierto ante ARCA) no se toca: se
          // verifica en el próximo reproceso. Solo se limpia la rechazada.
          const feActual = await prisma.facturaElectronica.findUnique({
            where: { Id: result.facturaElectronicaId },
            select: { Estado: true },
          });
          if (feActual?.Estado !== ESTADO_FACTURA_ELECTRONICA.PENDIENTE) {
            await prisma.facturaElectronicaIva.deleteMany({
              where: { FacturaElectronicaId: result.facturaElectronicaId },
            });
            await prisma.facturaElectronica.delete({
              where: { Id: result.facturaElectronicaId },
            });
          }
        }
        comprobantesFallidos.push({
          comprobanteId,
          sucursalId: BigInt(sucursalId),
          errorMessage: errorMsg,
        });
        resultados.push({
          id,
          status: "error",
          message: errorMsg,
        });
        fallidos++;
      }
    }

    for (const fallido of comprobantesFallidos) {
      const yaTieneFe = await prisma.facturaElectronica.findUnique({
        where: { ComprobanteId: fallido.comprobanteId },
      });
      if (!yaTieneFe) {
        const comp = await prisma.comprobante.findUnique({
          where: { Id: fallido.comprobanteId },
        });
        if (comp) {
          const cbteTipoAfip =
            TIPO_COMPROBANTE_LOCAL_A_AFIP[comp.TipoComprobante];
          if (cbteTipoAfip) {
            let puntoVenta = 1;
            const config = await prisma.configuracion.findFirst({
              where: { TenantId: tenantIdBigInt },
            });
            if (config?.PuntoVenta) {
              puntoVenta = Number(config.PuntoVenta);
            }
            let ultimoNumero = 0;
            try {
              const arcaConfig = await getArcaConfig(tenantIdBigInt);
              if (arcaConfig) {
                ultimoNumero = await getUltimoComprobanteAutorizado(
                  arcaConfig,
                  puntoVenta,
                  cbteTipoAfip,
                );
              }
            } catch {}

            // Buscar el máximo CbteNumero ya usado para este tipo/PDV en FE sintéticas
            const maxExistente = await prisma.facturaElectronica.aggregate({
              where: {
                TenantId: tenantIdBigInt,
                PuntoVenta: puntoVenta,
                CbteTipo: cbteTipoAfip,
              },
              _max: { CbteNumero: true },
            });
            const baseNumero = Math.max(
              ultimoNumero,
              maxExistente._max.CbteNumero || 0,
            );

            await prisma.facturaElectronica.create({
              data: {
                TenantId: tenantIdBigInt,
                ComprobanteId: fallido.comprobanteId,
                SucursalId: fallido.sucursalId,
                CbteTipo: cbteTipoAfip,
                CbteNumero: baseNumero + 1,
                PuntoVenta: puntoVenta,
                Concepto: 1,
                DocTipo: 99,
                DocNro: "0",
                ImpTotal: Number(comp.Total),
                ImpNeto: Number(comp.Total),
                ImpIva: 0,
                ImpTrib: 0,
                ImpOpEx: 0,
                ImpTotConc: 0,
                MonId: "PES",
                MonCotiz: 1,
                Estado: "RECHAZADO",
                Observaciones: fallido.errorMessage,
              },
            });
          }
        }
      }
    }

    return NextResponse.json(
      {
        message: "Proceso completado",
        resumen: { exitosos, fallidos, total: comprobantesIds.length },
        resultados,
      },
      { status: 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}
