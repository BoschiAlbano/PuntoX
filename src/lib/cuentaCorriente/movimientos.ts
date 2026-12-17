// Lectura única de los movimientos de cuenta corriente de clientes (SPEC-CTA-001, D3).
// Es la regla de la pantalla de cuentas corrientes (`api/CtaCteCliente`): ninguna otra
// ruta suma `FormaPago` de cuenta corriente por su cuenta.
import type { Prisma } from "../../../prisma/generated/prisma";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
  TIPOS_CREDITO_VENTA,
} from "@/lib/constants/comprobantes";
import { fechaArgentina, fechaDbAString } from "@/lib/utils/rangoFechas";
import {
  estadoCuentaCorriente,
  type EstadoCtaCte,
  type MovimientoCtaCte,
} from "./estado";

/** Cliente de Prisma o transacción: la lectura sirve para los dos. */
export type DbCtaCte = Pick<Prisma.TransactionClient, "comprobante">;

/** Comprobantes cuya parte en cuenta corriente suma al DEBE (D3). */
export const TIPOS_DEBE_CTA_CTE: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
];

/** "Hoy" como AAAA-MM-DD en hora Argentina (el servidor corre en UTC). */
export function hoyArgentina(ahora: Date = new Date()): string {
  return fechaArgentina(ahora);
}

/** Suma dos importes redondeando a centavos. */
function sumarCentavos(a: number, b: number): number {
  return Math.round((a + b) * 100) / 100;
}

/**
 * Lee los movimientos de cuenta corriente de varios clientes de un comercio con la regla de D3.
 *
 * - DEBE: la parte en cuenta corriente de facturas A/B/C, presupuestos, remitos y Notas de Débito
 *   (varias formas de pago en cuenta corriente del mismo comprobante se suman en un movimiento).
 * - HABER: los cobros (tipo 7, por su `Total`) y la parte en cuenta corriente de las Notas de Crédito
 *   (con `origenId` = la factura que acreditan).
 *
 * Filtra siempre por `TenantId` (R7) y no mira `ActivarCtaCte` (R14). Hace dos consultas
 * sin importar cuántos clientes lleguen (PD2). La clave del mapa es `clienteId.toString()`;
 * los clientes sin movimientos no figuran.
 */
export async function leerMovimientosCtaCte(
  db: DbCtaCte,
  tenantId: bigint,
  clienteIds: bigint[],
): Promise<Map<string, MovimientoCtaCte[]>> {
  const resultado = new Map<string, MovimientoCtaCte[]>();
  const ids = [...new Set(clienteIds)];
  if (ids.length === 0) return resultado;

  const agregar = (clienteId: bigint, movimiento: MovimientoCtaCte) => {
    const clave = clienteId.toString();
    const lista = resultado.get(clave);
    if (lista) lista.push(movimiento);
    else resultado.set(clave, [movimiento]);
  };

  const filtroFormaPago = {
    TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
    FormaPago_CtaCte: { ClienteId: { in: ids } },
  };

  const [conPartePlazo, cobros] = await Promise.all([
    // Ventas, ND, NC y devoluciones con una parte en cuenta corriente de estos clientes
    db.comprobante.findMany({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: { in: [...TIPOS_DEBE_CTA_CTE, ...TIPOS_CREDITO_VENTA] },
        FormaPago: { some: filtroFormaPago },
      },
      select: {
        Id: true,
        Fecha: true,
        TipoComprobante: true,
        FechaVencimientoPago: true,
        FormaPago: {
          where: filtroFormaPago,
          select: { Monto: true, FormaPago_CtaCte: { select: { ClienteId: true } } },
        },
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
          select: { ComprobanteId: true },
        },
        Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
          select: { ComprobanteId: true },
        },
      },
    }),
    // Cobros de cuenta corriente (tipo 7)
    db.comprobante.findMany({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
        Comprobante_CuentaCorriente: { ClienteId: { in: ids } },
      },
      select: {
        Id: true,
        Fecha: true,
        Total: true,
        Comprobante_CuentaCorriente: {
          select: { ClienteId: true, FacturaImputadaId: true, EsperaFactura: true },
        },
      },
    }),
  ]);

  for (const c of conPartePlazo) {
    // Nota de Crédito y Devolución: HABER imputado primero a su origen (CTA-3)
    const esCredito = TIPOS_CREDITO_VENTA.includes(c.TipoComprobante);

    // Un movimiento por comprobante y cliente (el cálculo indexa un DEBE por comprobante)
    const porCliente = new Map<string, { clienteId: bigint; monto: number }>();
    for (const fp of c.FormaPago) {
      const clienteId = fp.FormaPago_CtaCte?.ClienteId;
      if (clienteId === undefined) continue;
      const clave = clienteId.toString();
      const previo = porCliente.get(clave);
      porCliente.set(clave, {
        clienteId,
        monto: sumarCentavos(previo?.monto ?? 0, Number(fp.Monto)),
      });
    }

    const origen =
      c.TipoComprobante === TIPO_COMPROBANTE_VENTA.DEVOLUCION
        ? c.Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante
        : c.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante;
    for (const { clienteId, monto } of porCliente.values()) {
      if (esCredito) {
        agregar(clienteId, {
          comprobanteId: Number(c.Id),
          fecha: c.Fecha,
          tipo: "HABER",
          monto,
          vencimiento: null,
          origenId: origen ? Number(origen.ComprobanteId) : null,
        });
      } else {
        agregar(clienteId, {
          comprobanteId: Number(c.Id),
          fecha: c.Fecha,
          tipo: "DEBE",
          monto,
          // @db.Date: se lee con fechaDbAString, nunca con fechaArgentina (PD3)
          vencimiento: c.FechaVencimientoPago ? fechaDbAString(c.FechaVencimientoPago) : null,
        });
      }
    }
  }

  for (const p of cobros) {
    const cc = p.Comprobante_CuentaCorriente;
    if (!cc) continue;
    agregar(cc.ClienteId, {
      comprobanteId: Number(p.Id),
      fecha: p.Fecha,
      tipo: "HABER",
      monto: Number(p.Total),
      vencimiento: null,
      facturaImputadaId: cc.FacturaImputadaId !== null ? Number(cc.FacturaImputadaId) : null,
      esperaFactura: cc.EsperaFactura,
    });
  }

  return resultado;
}

/**
 * Estado de la cuenta corriente de varios clientes (saldo, vencido, días de atraso…).
 * Los clientes sin movimientos devuelven el estado vacío, con saldo 0.
 * `hoy` es un AAAA-MM-DD en hora Argentina (ver `hoyArgentina()`).
 */
export async function estadoDeClientes(
  db: DbCtaCte,
  tenantId: bigint,
  clienteIds: bigint[],
  hoy: string,
): Promise<Map<string, EstadoCtaCte>> {
  const movimientos = await leerMovimientosCtaCte(db, tenantId, clienteIds);
  const estados = new Map<string, EstadoCtaCte>();
  for (const clienteId of new Set(clienteIds)) {
    const clave = clienteId.toString();
    estados.set(clave, estadoCuentaCorriente(movimientos.get(clave) ?? [], hoy));
  }
  return estados;
}
