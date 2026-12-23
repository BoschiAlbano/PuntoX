// Cálculo puro de la cuenta corriente de un cliente (SPEC-CTA-001, D3 y D4).
// Sin base de datos: recibe los movimientos ya leídos y "hoy" como AAAA-MM-DD en hora Argentina.

/** Un movimiento de la cuenta corriente de un cliente (parte en cuenta corriente del comprobante). */
export interface MovimientoCtaCte {
  comprobanteId: number;
  fecha: Date;
  tipo: "DEBE" | "HABER";
  /** Parte en cuenta corriente. */
  monto: number;
  /** "AAAA-MM-DD". */
  vencimiento: string | null;
  /** Solo cobros: la factura a la que se aplican (D8). */
  facturaImputadaId?: number | null;
  /** NC y devoluciones: el comprobante que acreditan (D4). */
  origenId?: number | null;
  /** Cobros que esperan la factura de un pedido (D10). */
  esperaFactura?: boolean;
}

export interface PendienteCtaCte {
  comprobanteId: number;
  pendiente: number;
  vencimiento: string | null;
  vencida: boolean;
}

export interface EstadoPagoCtaCte {
  comprobanteId: number;
  total: number;
  pendiente: number;
  estado: "PAGADA" | "PARCIAL" | "PENDIENTE";
}

export interface EstadoCtaCte {
  /** Debe menos haber (incluye los cobros en espera). Negativo = a favor del cliente. */
  saldo: number;
  vencido: number;
  /** 0 si no hay nada vencido. */
  diasAtraso: number;
  pendientes: PendienteCtaCte[];
  /** Estado de pago de cada comprobante del debe (D8). */
  estadosPago: EstadoPagoCtaCte[];
  /** Suma de los cobros que esperan su factura (D10): ya están en el saldo. */
  enEspera: number;
}

/** Pasa un importe a centavos enteros (evita errores de coma flotante). */
const aCentavos = (monto: number): number => Math.round(Number(monto) * 100);
const deCentavos = (centavos: number): number => centavos / 100;

/** Días enteros entre dos fechas "AAAA-MM-DD" (hasta − desde). */
function diasEntre(desde: string, hasta: string): number {
  const [a1, m1, d1] = desde.split("-").map(Number);
  const [a2, m2, d2] = hasta.split("-").map(Number);
  const ms = Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1);
  return Math.round(ms / 86_400_000);
}

/**
 * Calcula saldo, vencido, días de atraso y estado de pago de una cuenta corriente.
 *
 * Imputación (D4), en este orden:
 * 1. cada cobro con factura elegida, a esa factura hasta su pendiente;
 * 2. cada haber con origen (NC, devolución), a su comprobante de origen hasta su pendiente;
 * 3. los cobros que esperan su factura no se imputan (suman al saldo y a `enEspera`);
 * 4. lo que sobra de (1) y (2) y los demás haberes, del comprobante más viejo al más nuevo.
 *
 * Si la factura o el origen no está entre los DEBE del cliente, todo el monto va a (4).
 */
export function estadoCuentaCorriente(movimientos: MovimientoCtaCte[], hoy: string): EstadoCtaCte {
  // DEBE del más viejo al más nuevo (fecha, desempate por id de comprobante)
  const debes = movimientos
    .filter((m) => m.tipo === "DEBE")
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.comprobanteId - b.comprobanteId);
  const haberes = movimientos.filter((m) => m.tipo === "HABER");

  const totales = debes.map((d) => aCentavos(d.monto));
  const pendientesC = [...totales];
  const indicePorId = new Map<number, number>();
  debes.forEach((d, i) => {
    if (!indicePorId.has(d.comprobanteId)) indicePorId.set(d.comprobanteId, i);
  });

  /** Aplica `monto` (centavos) al DEBE `indice` hasta su pendiente y devuelve lo que sobra. */
  const aplicar = (indice: number, monto: number): number => {
    const aplicado = Math.min(monto, Math.max(pendientesC[indice], 0));
    pendientesC[indice] -= aplicado;
    return monto - aplicado;
  };

  let totalDebeC = 0;
  for (const t of totales) totalDebeC += t;
  let totalHaberC = 0;
  let enEsperaC = 0;
  let sobranteC = 0;

  const conFactura: { indice: number; monto: number }[] = [];
  const conOrigen: { indice: number; monto: number }[] = [];

  for (const h of haberes) {
    const monto = aCentavos(h.monto);
    totalHaberC += monto;

    // (3) el cobro que espera cuenta en el saldo pero no se imputa
    if (h.esperaFactura) {
      enEsperaC += monto;
      continue;
    }

    const indiceFactura =
      h.facturaImputadaId != null ? indicePorId.get(h.facturaImputadaId) : undefined;
    if (indiceFactura !== undefined) {
      conFactura.push({ indice: indiceFactura, monto });
      continue;
    }

    const indiceOrigen =
      h.facturaImputadaId == null && h.origenId != null
        ? indicePorId.get(h.origenId)
        : undefined;
    if (indiceOrigen !== undefined) {
      conOrigen.push({ indice: indiceOrigen, monto });
      continue;
    }

    sobranteC += monto;
  }

  // (1) cobros a su factura y (2) NC/devoluciones a su origen; el resto va al pozo
  for (const { indice, monto } of conFactura) sobranteC += aplicar(indice, monto);
  for (const { indice, monto } of conOrigen) sobranteC += aplicar(indice, monto);

  // (4) lo que queda, del más viejo al más nuevo
  for (let i = 0; i < debes.length && sobranteC > 0; i++) {
    sobranteC = aplicar(i, sobranteC);
  }

  const pendientes: PendienteCtaCte[] = [];
  const estadosPago: EstadoPagoCtaCte[] = [];
  let vencidoC = 0;
  let vencimientoMasViejo: string | null = null;

  debes.forEach((d, i) => {
    const pendienteC = pendientesC[i];
    estadosPago.push({
      comprobanteId: d.comprobanteId,
      total: deCentavos(totales[i]),
      pendiente: deCentavos(pendienteC),
      estado: pendienteC <= 0 ? "PAGADA" : pendienteC >= totales[i] ? "PENDIENTE" : "PARCIAL",
    });
    if (pendienteC <= 0) return;

    // Vencido es estricto (R3): un comprobante que vence hoy todavía no lo está
    const vencida = d.vencimiento != null && d.vencimiento < hoy;
    pendientes.push({
      comprobanteId: d.comprobanteId,
      pendiente: deCentavos(pendienteC),
      vencimiento: d.vencimiento,
      vencida,
    });
    if (vencida && d.vencimiento != null) {
      vencidoC += pendienteC;
      if (vencimientoMasViejo === null || d.vencimiento < vencimientoMasViejo) {
        vencimientoMasViejo = d.vencimiento;
      }
    }
  });

  return {
    saldo: deCentavos(totalDebeC - totalHaberC),
    vencido: deCentavos(vencidoC),
    diasAtraso: vencimientoMasViejo ? diasEntre(vencimientoMasViejo, hoy) : 0,
    pendientes,
    estadosPago,
    enEspera: deCentavos(enEsperaC),
  };
}
