/** Última fecha autorizada de la serie fiscal de cada comprobante (SPEC-FISC-005, PD10). */
import prisma from "@/DB/prisma";
import {
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
  getCbteTipoNotaCredito,
  getCbteTipoNotaDebito,
} from "@/lib/constants/afip";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { fechaDbAString } from "@/lib/utils/rangoFechas";

export interface ComprobanteDeSerie {
  Id: bigint;
  SucursalId: bigint | null;
  /** Tipo con el que se va a emitir (en un lote puede no ser el guardado). */
  TipoComprobante: number;
}

const ES_NOTA: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
];

/** Las notas toman la letra de la factura que corrigen: `Id` de la nota → tipo de esa factura. */
async function facturasDeNotas(tenantId: bigint, ids: bigint[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const notas = await prisma.comprobante.findMany({
    where: { Id: { in: ids }, TenantId: tenantId },
    select: {
      Id: true,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        select: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            select: { TipoComprobante: true },
          },
        },
      },
      Comprobante_NotaDebito: { select: { FacturaAsociada: { select: { TipoComprobante: true } } } },
    },
  });
  const tipos = new Map<string, number>();
  for (const n of notas) {
    const tipo =
      n.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
        ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante?.TipoComprobante ??
      n.Comprobante_NotaDebito?.FacturaAsociada?.TipoComprobante;
    if (tipo != null) tipos.set(n.Id.toString(), tipo);
  }
  return tipos;
}

/**
 * `Id` del comprobante → última fecha (`AAAA-MM-DD`) autorizada en su serie. Sin entrada si
 * no se conoce (serie nueva, sin CUIT o sin punto de venta): ahí decide ARCA.
 *
 * La serie es por CUIT y no por comercio (FIS-D08), porque así ordena ARCA. De ella sale solo
 * una fecha: nunca comprobantes ni datos de otro comercio.
 */
export async function ultimasFechasDeSerie(
  tenantId: bigint,
  comprobantes: ComprobanteDeSerie[],
): Promise<Map<string, string>> {
  const resultado = new Map<string, string>();
  const conSucursal = comprobantes.filter((c) => c.SucursalId != null);
  if (conSucursal.length === 0) return resultado;

  const [config, sucursales, facturas] = await Promise.all([
    prisma.configuracion.findFirst({
      where: { TenantId: tenantId, EstaEliminado: false },
      select: { Cuit: true, AfipEntornoProduccion: true },
    }),
    prisma.sucursal.findMany({
      where: { TenantId: tenantId, Id: { in: [...new Set(conSucursal.map((c) => c.SucursalId!))] } },
      select: { Id: true, PuntoVentaAfip: true },
    }),
    facturasDeNotas(
      tenantId,
      conSucursal.filter((c) => ES_NOTA.includes(c.TipoComprobante)).map((c) => c.Id),
    ),
  ]);
  const cuit = (config?.Cuit ?? "").replace(/\D/g, "");
  if (!config || cuit.length !== 11) return resultado;
  const puntoVenta = new Map(sucursales.map((s) => [s.Id.toString(), s.PuntoVentaAfip]));

  const claves = new Map<string, { PuntoVenta: number; CbteTipo: number }>();
  const claveDe = new Map<string, string>();
  for (const c of conSucursal) {
    const pv = puntoVenta.get(c.SucursalId!.toString());
    const factura = facturas.get(c.Id.toString());
    const tipo =
      c.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO
        ? factura && getCbteTipoNotaCredito(factura)
        : c.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO
          ? factura && getCbteTipoNotaDebito(factura)
          : TIPO_COMPROBANTE_LOCAL_A_AFIP[c.TipoComprobante];
    if (!pv || !tipo) continue;
    const clave = `${pv}-${tipo}`;
    claves.set(clave, { PuntoVenta: pv, CbteTipo: tipo });
    claveDe.set(c.Id.toString(), clave);
  }
  if (claves.size === 0) return resultado;

  const series = await prisma.serieFiscal.findMany({
    where: {
      CuitEmisor: cuit,
      EntornoProduccion: config.AfipEntornoProduccion,
      OR: [...claves.values()],
    },
    select: { PuntoVenta: true, CbteTipo: true, UltimaFechaCbte: true },
  });
  const fechas = new Map(
    series
      .filter((s) => s.UltimaFechaCbte)
      .map((s) => [`${s.PuntoVenta}-${s.CbteTipo}`, fechaDbAString(s.UltimaFechaCbte!)]),
  );
  for (const [id, clave] of claveDe) {
    const fecha = fechas.get(clave);
    if (fecha) resultado.set(id, fecha);
  }
  return resultado;
}
