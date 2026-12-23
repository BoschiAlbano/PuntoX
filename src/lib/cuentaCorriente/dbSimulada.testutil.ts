// Prisma simulado para los tests de la cuenta corriente (SPEC-CTA-001): una "tabla" de
// comprobantes en memoria con un `findMany` que entiende solo los filtros que usa el código.
// Solo para tests: no se importa desde producción.

export interface FormaPagoSim {
  TipoPago: number;
  Monto: number | string;
  ClienteId?: bigint; // si es de cuenta corriente: el cliente
}

export interface ComprobanteSim {
  Id: bigint;
  TenantId: bigint;
  EstaEliminado?: boolean;
  TipoComprobante: number;
  Fecha: Date;
  Numero?: number;
  Total?: number | string;
  /** Día calendario guardado como `@db.Date` (medianoche UTC). */
  FechaVencimientoPago?: Date | null;
  FormaPago?: FormaPagoSim[];
  /** Solo cobros (tipo 7). */
  cobro?: { ClienteId: bigint; FacturaImputadaId?: bigint | null; EsperaFactura?: boolean };
  /** Solo NC y devoluciones: el comprobante que acreditan. */
  origenId?: bigint | null;
}

type Cond = bigint | number | boolean | { in: Array<bigint | number> };

const coincide = (valor: unknown, cond: Cond | undefined): boolean => {
  if (cond === undefined) return true;
  if (typeof cond === "object") return (cond.in as unknown[]).includes(valor);
  return valor === cond;
};

type Obj = Record<string, any>;

/** Registro tal como lo devuelve Prisma, con las relaciones armadas. */
function aRegistro(c: ComprobanteSim): Obj {
  return {
    Id: c.Id,
    TenantId: c.TenantId,
    EstaEliminado: c.EstaEliminado ?? false,
    TipoComprobante: c.TipoComprobante,
    Fecha: c.Fecha,
    Numero: c.Numero ?? Number(c.Id),
    Total: c.Total ?? 0,
    FechaVencimientoPago: c.FechaVencimientoPago ?? null,
    Movimiento: [],
    FormaPago: (c.FormaPago ?? []).map((fp) => ({
      TipoPago: fp.TipoPago,
      Monto: fp.Monto,
      FormaPago_CtaCte: fp.ClienteId !== undefined ? { ClienteId: fp.ClienteId } : null,
    })),
    Comprobante_CuentaCorriente: c.cobro
      ? {
          ClienteId: c.cobro.ClienteId,
          FacturaImputadaId: c.cobro.FacturaImputadaId ?? null,
          EsperaFactura: c.cobro.EsperaFactura ?? false,
        }
      : null,
    Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante:
      c.TipoComprobante !== 11 && c.origenId !== undefined && c.origenId !== null
        ? { ComprobanteId: c.origenId }
        : null,
    // Devolución no fiscal (tipo 11, SPEC-COMP-003)
    Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante:
      c.TipoComprobante === 11 && c.origenId !== undefined && c.origenId !== null
        ? { ComprobanteId: c.origenId }
        : null,
  };
}

const formaPagoCoincide = (fp: Obj, where: Obj | undefined): boolean => {
  if (!where) return true;
  if (where.TipoPago !== undefined && fp.TipoPago !== where.TipoPago) return false;
  if (where.FormaPago_CtaCte) {
    if (!fp.FormaPago_CtaCte) return false;
    if (!coincide(fp.FormaPago_CtaCte.ClienteId, where.FormaPago_CtaCte.ClienteId)) return false;
  }
  return true;
};

function cumpleWhere(r: Obj, where: Obj): boolean {
  if (!coincide(r.TenantId, where.TenantId)) return false;
  if (!coincide(r.EstaEliminado, where.EstaEliminado)) return false;
  if (!coincide(r.TipoComprobante, where.TipoComprobante)) return false;
  if (where.FormaPago?.some && !r.FormaPago.some((fp: Obj) => formaPagoCoincide(fp, where.FormaPago.some))) {
    return false;
  }
  if (where.Comprobante_CuentaCorriente) {
    if (!r.Comprobante_CuentaCorriente) return false;
    if (!coincide(r.Comprobante_CuentaCorriente.ClienteId, where.Comprobante_CuentaCorriente.ClienteId)) {
      return false;
    }
  }
  return true;
}

/** Aplica `select` o `include` de primer nivel (con el `where` de FormaPago). */
function proyectar(r: Obj, args: Obj): Obj {
  const origen = args.select ?? args.include;
  const base: Obj = args.select ? {} : { ...r };
  for (const [clave, valor] of Object.entries(origen ?? {})) {
    if (valor === false) continue;
    if (clave === "FormaPago" && typeof valor === "object") {
      const filtradas = r.FormaPago.filter((fp: Obj) => formaPagoCoincide(fp, (valor as Obj).where));
      const sel = (valor as Obj).select;
      base.FormaPago = sel
        ? filtradas.map((fp: Obj) => Object.fromEntries(Object.keys(sel).map((k) => [k, fp[k]])))
        : filtradas;
    } else {
      base[clave] = r[clave];
    }
  }
  return base;
}

/**
 * Crea un `comprobante.findMany` simulado sobre los comprobantes dados.
 * `llamadas` guarda los argumentos de cada consulta (para verificar el `TenantId`, etc.).
 */
export function crearComprobanteSimulado(comprobantes: ComprobanteSim[]) {
  const registros = comprobantes.map(aRegistro);
  const llamadas: Obj[] = [];
  const findMany = async (args: Obj) => {
    llamadas.push(args);
    return registros.filter((r) => cumpleWhere(r, args.where)).map((r) => proyectar(r, args));
  };
  return { findMany, llamadas };
}
