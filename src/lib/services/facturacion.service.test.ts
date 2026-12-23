/**
 * Tests unitarios de lib/services/facturacion.service:
 *  - isFacturacionElectronicaHabilitada: configuración AFIP del tenant + gating de plan.
 *  - autorizarComprobante por fases (SPEC-FISC-003 T06, §9.1 de la spec): Prisma, el
 *    coordinador de series (`serieFiscal`) y ARCA van mockeados; el SQL del coordinador
 *    se prueba en `serieFiscal.test.ts` y, con PostgreSQL real, en T14.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
  recuperarAutorizacion,
} from "./facturacion.service";
import {
  getArcaConfig,
  getPuntoVentaSucursal,
  getUltimoComprobanteAutorizado,
  autorizarVoucher,
  consultarComprobanteCrudo,
} from "./arca.service";
import {
  adquirirLease,
  renovarLease,
  reservarNumero,
  consolidar,
  liberarLease,
  marcarInconsistente,
  liberarReservaConEvidencia,
  LeasePerdidoError,
  NumeroOcupadoError,
  SerieConReservaActivaError,
  SerieOcupadaError,
  ComprobanteConIntentoVivoError,
} from "@/lib/facturacion/serieFiscal";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import { armarUrlQrArca } from "@/lib/comprobantes/qrArca";
import {
  ArcaPrevalidacionError,
  ArcaTransporteError,
} from "./wsfev1.client";
import type { VoucherData } from "./arca.service";

vi.mock("@/DB/prisma", () => {
  const prismaMock: Record<string, any> = {
    configuracion: { findFirst: vi.fn() },
    tenant: { findUnique: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    facturaElectronica: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    facturaElectronicaIva: { deleteMany: vi.fn(), delete: vi.fn() },
    eventoIntentoFiscal: { create: vi.fn(), findMany: vi.fn() },
    intentoFacturaElectronica: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  // Las transacciones cortas (registro de prevalidación) corren con el mismo mock
  prismaMock.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock));
  return { default: prismaMock };
});
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue({}),
}));

// Errores y utilidades reales del coordinador; las operaciones con SQL, mockeadas
vi.mock("@/lib/facturacion/serieFiscal", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/facturacion/serieFiscal")>();
  return {
    ...real,
    adquirirLease: vi.fn(),
    renovarLease: vi.fn(),
    reservarNumero: vi.fn(),
    consolidar: vi.fn(),
    liberarLease: vi.fn(),
    marcarInconsistente: vi.fn(),
    liberarReservaConEvidencia: vi.fn(),
  };
});

vi.mock("./arca.service", async () => {
  // Las clases de error son las reales: el servicio las distingue con `instanceof`
  const cliente = await vi.importActual<typeof import("./wsfev1.client")>("./wsfev1.client");
  return {
    getArcaConfig: vi.fn(),
    getPuntoVentaSucursal: vi.fn(),
    getUltimoComprobanteAutorizado: vi.fn(),
    autorizarVoucher: vi.fn(),
    consultarComprobanteCrudo: vi.fn(),
    interpretarErrorArca: vi.fn((mensaje: string) => mensaje),
    ArcaPrevalidacionError: cliente.ArcaPrevalidacionError,
    ArcaRespuestaError: cliente.ArcaRespuestaError,
    ArcaTransporteError: cliente.ArcaTransporteError,
  };
});

/** Ids que devuelven los mocks del coordinador. */
const SERIE_ID = 10n;
const FENCE = 3n;
const INTENTO_ID = 500n;
const FE_ID = 70n;

/**
 * Valores por defecto del coordinador y de Prisma para el camino feliz: serie libre, número
 * reservado el pedido, consolidación aplicada según el tipo de resultado. Cada test pisa lo
 * que necesita. `vi.clearAllMocks()` no restablece implementaciones, por eso va en un
 * `beforeEach` global (corre antes que el de cada `describe`).
 */
function prepararMocksFiscales() {
  vi.mocked(adquirirLease).mockResolvedValue({ serieId: SERIE_ID, fence: FENCE });
  vi.mocked(renovarLease).mockResolvedValue(undefined);
  vi.mocked(reservarNumero).mockImplementation((async (_db: unknown, p: any) => ({
    intentoId: INTENTO_ID,
    intentoUuid: "11111111-1111-1111-1111-111111111111",
    intentoNumero: 1,
    facturaElectronicaId: FE_ID,
    cbteNumero: p.numero,
  })) as any);
  vi.mocked(consolidar).mockImplementation((async (_db: unknown, p: any) => ({
    tardia: false,
    tipo: p.resultado.tipo,
    intentoId: p.intentoId,
    tenantId: 1n,
    comprobanteId: 1n,
    facturaElectronicaId: FE_ID,
    cbteNumero: vi.mocked(reservarNumero).mock.calls.at(-1)?.[1].numero ?? null,
    estadoIntento:
      p.resultado.tipo === "AUTORIZADO"
        ? "AUTORIZADO"
        : p.resultado.tipo === "RECHAZO_CONFIRMADO"
          ? "RECHAZO_ARCA_CONFIRMADO"
          : "RESULTADO_INCIERTO",
  })) as any);
  vi.mocked(liberarReservaConEvidencia).mockResolvedValue({
    intentoId: INTENTO_ID,
    comprobanteId: 1n,
  });
  vi.mocked(liberarLease).mockResolvedValue(true);
  vi.mocked(marcarInconsistente).mockImplementation((async (_db: unknown, p: any) => ({
    intentoId: p.intentoId,
    comprobanteId: 1n,
    facturaElectronicaId: FE_ID,
  })) as any);
  vi.mocked(prisma.eventoIntentoFiscal.create).mockResolvedValue({ Id: 801n } as any);
  vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.intentoFacturaElectronica.aggregate).mockResolvedValue({
    _max: { IntentoNumero: 0 },
  } as any);
  vi.mocked(prisma.intentoFacturaElectronica.create).mockResolvedValue({ Id: 900n } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  prepararMocksFiscales();
});

/** Resultado de `autorizarVoucher` que ARCA devuelve cuando autoriza. */
const arcaAutoriza = (extra: Record<string, unknown> = {}) =>
  ({
    Resultado: "A",
    clasificacion: "AUTORIZADO",
    CAE: "75123456789012",
    CAEFchVto: "20261210",
    ...extra,
  }) as any;

/** Resultado de `autorizarVoucher` ante un rechazo explícito (`R`). */
const arcaRechaza = (extra: Record<string, unknown> = {}) =>
  ({
    Resultado: "R",
    clasificacion: "RECHAZO_CONFIRMADO",
    CAE: "",
    CAEFchVto: "",
    ...extra,
  }) as any;

/** Guardas contra el borrado de evidencia fiscal: nada se borra jamás. */
const nadaSeBorro = () => {
  expect(prisma.facturaElectronica.delete).not.toHaveBeenCalled();
  expect(prisma.facturaElectronica.deleteMany).not.toHaveBeenCalled();
  expect(prisma.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
  expect(prisma.facturaElectronicaIva.delete).not.toHaveBeenCalled();
  expect(prisma.intentoFacturaElectronica.delete).not.toHaveBeenCalled();
  expect(prisma.intentoFacturaElectronica.deleteMany).not.toHaveBeenCalled();
};

const configCompleta = {
  AfipHabilitado: true,
  AfipCertificado: "cert",
  AfipClavePrivada: "key",
};


// ---------------------------------------------------------------------------
// Fixtures de Recuperar (SPEC-FISC-003 T07)
// ---------------------------------------------------------------------------

/** Payload congelado de una Factura B de $1210 a Consumidor Final: lo que reservó el intento 500 con el número 5. */
const PAYLOAD_B: VoucherData = {
  CantReg: 1,
  PtoVta: 1,
  CbteTipo: 6,
  Concepto: 1,
  DocTipo: 99,
  DocNro: 0,
  CbteDesde: 5,
  CbteHasta: 5,
  CbteFch: "20261130",
  ImpTotal: 1210,
  ImpTotConc: 0,
  ImpNeto: 1000,
  ImpOpEx: 0,
  ImpIVA: 210,
  ImpTrib: 0,
  MonId: "PES",
  MonCotiz: 1,
  CondicionIVAReceptorId: 5,
  Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
};

/** Intento vivo del comprobante 1: la solicitud 500 quedó sin resultado definitivo. */
const intentoIncierto = (extra: Record<string, unknown> = {}) => ({
  Id: INTENTO_ID,
  FacturaElectronicaId: FE_ID,
  SerieFiscalId: SERIE_ID,
  EstadoIntento: "RESULTADO_INCIERTO",
  CuitEmisor: "20123456786",
  EntornoProduccion: false,
  PuntoVenta: 1,
  CbteTipo: 6,
  CbteNumero: 5,
  CbteFch: new Date("2026-11-30T00:00:00Z"),
  PayloadNormalizado: PAYLOAD_B,
  SerieFiscal: { LeaseExpiraEn: null },
  ...extra,
});

const feIncierta = (extra: Record<string, unknown> = {}) => ({
  Id: FE_ID,
  Estado: "PENDIENTE",
  EstadoTecnico: "RESULTADO_INCIERTO",
  CAE: null,
  CAEFchVto: null,
  CbteNumero: 5,
  ...extra,
});

/** `ResultGet` crudo de `FECompConsultar` (PascalCase, como lo deja `soap`) igual al payload. */
const resultGetIgual = (extra: Record<string, unknown> = {}) => ({
  Concepto: 1,
  DocTipo: 99,
  DocNro: 0,
  CbteDesde: 5,
  CbteHasta: 5,
  CbteFch: "20261130",
  ImpTotal: 1210,
  ImpTotConc: 0,
  ImpNeto: 1000,
  ImpOpEx: 0,
  ImpTrib: 0,
  ImpIVA: 210,
  FchServDesde: "",
  FchServHasta: "",
  FchVtoPago: "",
  MonId: "PES",
  MonCotiz: 1,
  Resultado: "A",
  CodAutorizacion: "75123456789012",
  EmisionTipo: "CAE",
  FchVto: "20261210",
  FchProceso: "20261201101500",
  Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }] },
  ...extra,
});

const consultaEncontrada = (resultGet: Record<string, unknown>) =>
  ({ existe: true, resultGet, errores: [], eventos: [], respuesta: { ResultGet: resultGet } }) as any;

const consultaInexistente = () =>
  ({
    existe: false,
    resultGet: null,
    errores: [{ Code: 602, Msg: "No existen datos en nuestros registros" }],
    eventos: [],
    respuesta: { Errors: { Err: { Code: 602 } } },
  }) as any;

/** Deja el escenario de Recuperar: FE e intento inciertos, credenciales del mismo CUIT/entorno y ARCA que responde `consulta`. */
function prepararRecuperacion(consulta: unknown, intento = intentoIncierto(), fe: unknown = feIncierta()) {
  vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(fe as any);
  vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue(intento as any);
  vi.mocked(getArcaConfig).mockResolvedValue({
    cuit: 20123456786,
    cert: "cert",
    key: "key",
    production: false,
  } as any);
  vi.mocked(consultarComprobanteCrudo).mockResolvedValue(consulta as any);
  vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
}

describe("isFacturacionElectronicaHabilitada", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna true cuando el plan incluye AFIP y la configuración está completa", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configCompleta as any,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":true}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(true);
  });

  it("retorna false cuando el plan NO incluye AFIP, aunque la configuración esté completa", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configCompleta as any,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":false}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(false);
  });

  it("retorna false cuando el plan incluye AFIP pero falta configuración/certificados", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      AfipHabilitado: false,
      AfipCertificado: null,
      AfipClavePrivada: null,
    } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":true}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(false);
  });
});

describe("autorizarComprobante — Nota de Crédito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456789,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
  });

  const baseComprobanteNC = {
    Id: 5n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 6, // NOTA_CREDITO
    Numero: 1,
    Fecha: new Date("2026-01-01"),
    SubTotal: 100,
    Descuento: 0,
    Total: 100,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: null,
    DetalleComprobante: [],
  };

  it("retorna error si la Nota de Crédito no tiene factura asociada registrada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...baseComprobanteNC,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
    } as any);

    const result = await autorizarComprobante(5n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no tiene una factura asociada");
  });

  it("retorna error si la factura asociada no fue autorizada por AFIP", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...baseComprobanteNC,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        ComprobanteId: 3n,
        Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
          TipoComprobante: 2, // FACTURA_B
          Comprobante_Factura: null,
          FacturaElectronica: { Estado: "PENDIENTE" },
        },
      },
    } as any);

    const result = await autorizarComprobante(5n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no fue autorizada por AFIP");
  });
});

describe("autorizarComprobante — Nota de Débito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456789,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(3);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 70n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 70n,
      CbteNumero: 5,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ CAE: "75123456789012", CAEFchVto: "20261210" }));
  });

  /** ND con un renglón sin artículo (el concepto) al 21%. */
  const notaDebito = (facturaAsociada: unknown) => ({
    Id: 8n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 10, // NOTA_DEBITO
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 1210,
    Descuento: 0,
    Total: 1210,
    Iva21: 210,
    Iva105: 0,
    Comprobante_Factura: null,
    Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
    Comprobante_NotaDebito: facturaAsociada
      ? { ComprobanteId: 3n, FacturaAsociada: facturaAsociada }
      : null,
    DetalleComprobante: [
      { Cantidad: 1, Precio: 1210, SubTotal: 1210, Iva: 21, Articulo: null },
    ],
  });

  it("retorna error si no tiene factura asociada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(notaDebito(null) as any);
    const result = await autorizarComprobante(8n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("Nota de Débito no tiene una factura asociada");
  });

  it("retorna error si la factura asociada no está autorizada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      notaDebito({
        TipoComprobante: 2,
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "RECHAZADO", PuntoVenta: 3, CbteNumero: 12 },
      }) as any,
    );
    const result = await autorizarComprobante(8n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no fue autorizada por AFIP");
    expect(autorizarVoucher).not.toHaveBeenCalled();
  });

  it("envía una ND B (7) asociada a la Factura B, con el IVA del concepto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      notaDebito({
        TipoComprobante: 2, // FACTURA_B
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
      }) as any,
    );

    const result = await autorizarComprobante(8n, 1n, 1n);

    expect(result.success).toBe(true);
    expect(getUltimoComprobanteAutorizado).toHaveBeenCalledWith(expect.anything(), 3, 7);
    const voucher = vi.mocked(autorizarVoucher).mock.calls[0][1];
    expect(voucher).toMatchObject({
      CbteTipo: 7,
      CbteDesde: 5,
      ImpTotal: 1210,
      ImpNeto: 1000,
      ImpIVA: 210,
      Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
      CbtesAsoc: [{ Tipo: 6, PtoVta: 3, Nro: 12, Cuit: "20123456789" }],
    });
  });

  it.each([
    // 22:30 en Argentina (01:30 UTC del día siguiente): sigue siendo el mismo día
    ["2026-12-02T01:30:00.000Z", "20261201"],
    // Mediodía de Argentina (como guarda el PATCH)
    ["2026-12-01T15:00:00.000Z", "20261201"],
    // 00:00 UTC todavía es el día anterior en Argentina
    ["2026-12-02T00:00:00.000Z", "20261201"],
    // 03:00 UTC ya es medianoche de Argentina: día nuevo
    ["2026-12-02T03:00:00.000Z", "20261202"],
  ])("informa a ARCA el día en hora Argentina: %s -> CbteFch %s (E11)", async (fecha, esperado) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...notaDebito({
        TipoComprobante: 2,
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
      }),
      Fecha: new Date(fecha),
    } as any);

    await autorizarComprobante(8n, 1n, 1n);

    expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteFch).toBe(esperado);
  });

  it("una ND C (12) no discrimina IVA", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...notaDebito({
        TipoComprobante: 3, // FACTURA_C
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 40 },
      }),
      Iva21: 0,
      DetalleComprobante: [
        { Cantidad: 1, Precio: 1210, SubTotal: 1210, Iva: 0, Articulo: null },
      ],
    } as any);

    await autorizarComprobante(8n, 1n, 1n);

    const voucher = vi.mocked(autorizarVoucher).mock.calls[0][1];
    expect(voucher).toMatchObject({
      CbteTipo: 12,
      ImpNeto: 1210,
      ImpIVA: 0,
      CbtesAsoc: [{ Tipo: 11, PtoVta: 3, Nro: 40 }],
    });
    expect(voucher.Iva).toBeUndefined();
  });
});

describe("autorizarComprobante — descuento del comprobante y CUIT", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456786,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(0);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ CAE: "1" }));
  });

  const renglon = (subtotal: number, porcentaje: number) => ({
    Cantidad: 1,
    Precio: subtotal,
    SubTotal: subtotal,
    Iva: porcentaje,
    Articulo: { Iva: { Porcentaje: porcentaje } },
  });

  const factura = (
    tipo: number,
    total: number,
    detalles: unknown[],
    dni: string | null = "20123456786",
    condicion = "Responsable Inscripto",
  ) => ({
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: tipo,
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 0,
    Descuento: 0,
    Total: total,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: {
      ClienteId: 5n,
      Persona_Cliente: {
        CondicionIvaId: 1n,
        CondicionIva: { Descripcion: condicion },
        Persona: { Dni: dni },
      },
    },
    DetalleComprobante: detalles,
  });

  const enviado = () => vi.mocked(autorizarVoucher).mock.calls[0][1];
  const centavos = (v: number) => Math.round(v * 100);

  it("aplica el descuento: neto + IVA es igual al total", async () => {
    // $1210 + $1105 con 10% de descuento
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, 2083.5, [renglon(1210, 21), renglon(1105, 10.5)]) as any,
    );
    await autorizarComprobante(1n, 1n, 1n);
    expect(enviado()).toMatchObject({
      ImpTotal: 2083.5,
      ImpNeto: 1800,
      ImpIVA: 283.5,
      Iva: [
        { Id: 5, BaseImp: 900, Importe: 189 },
        { Id: 4, BaseImp: 900, Importe: 94.5 },
      ],
    });
  });

  it("con importes que redondean, la suma sigue cerrando al centavo", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(
        2,
        90.01,
        [renglon(33.33, 21), renglon(33.33, 10.5), renglon(33.35, 21)],
        null,
        "Consumidor Final",
      ) as any,
    );
    await autorizarComprobante(1n, 1n, 1n);
    const v = enviado();
    expect(centavos(v.ImpNeto) + centavos(v.ImpIVA)).toBe(centavos(90.01));
  });

  it("un comprobante A sin CUIT no se envía", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, 1210, [renglon(1210, 21)], "12345678") as any,
    );
    const r = await autorizarComprobante(1n, 1n, 1n);
    expect(r.success).toBe(false);
    expect(r.errores).toContain("requieren el CUIT");
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
  });

  describe("condición IVA del receptor (RG 5616) y letra (RG 5003)", () => {
    it("informa a ARCA los códigos de su tabla: RI 1, monotributo 6, consumidor final 5, exento 4", async () => {
      const casos: [number, string, string | null, number][] = [
        [1, "Responsable Inscripto", "20123456786", 1],
        [1, "Monotributista", "20123456786", 6],
        [2, "Consumidor Final", null, 5],
        [2, "Exento", "20123456786", 4],
      ];
      for (const [tipo, condicion, dni, esperado] of casos) {
        vi.mocked(autorizarVoucher).mockClear();
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          factura(tipo, 1210, [renglon(1210, 21)], dni, condicion) as any,
        );
        const r = await autorizarComprobante(1n, 1n, 1n);
        expect(r.success, condicion).toBe(true);
        expect(enviado().CondicionIVAReceptorId, condicion).toBe(esperado);
      }
    });

    it("una Factura A a un monotributista se envía (RG 5003)", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(1, 1210, [renglon(1210, 21)], "20123456786", "Monotributista") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(true);
      expect(enviado()).toMatchObject({ CbteTipo: 1, DocTipo: 80 });
    });

    it("una Factura B a un monotributista no se envía y explica que corresponde la A", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(2, 1210, [renglon(1210, 21)], "20123456786", "Monotributista") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(false);
      expect(r.errores).toContain("monotributista le corresponde un comprobante A");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("una Factura A a un consumidor final no se envía", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(1, 1210, [renglon(1210, 21)], "20123456786", "Consumidor Final") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(false);
      expect(r.errores).toContain("solo para clientes Responsables Inscriptos o monotributistas");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("una Factura C admite cualquier condición del receptor", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(3, 1210, [renglon(1210, 0)], "20123456786", "Responsable Inscripto") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(true);
    });
  });
});


describe("autorizarComprobante — foto de impresión al autorizar (SPEC-COMP-001 R2, R3, R9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456786,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(0);
    vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza());
    vi.mocked(tomarFotoComprobante).mockResolvedValue({} as any);
  });

  const renglon = {
    Cantidad: 1,
    Precio: 1210,
    SubTotal: 1210,
    Iva: 21,
    Articulo: { Iva: { Porcentaje: 21 } },
  };

  const factura = (
    tipo: number,
    dni: string | null = "20123456786",
    condicion = "Responsable Inscripto",
  ) => ({
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: tipo,
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 0,
    Descuento: 0,
    Total: 1210,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: {
      ClienteId: 5n,
      Persona_Cliente: {
        CondicionIvaId: 1n,
        CondicionIva: { Descripcion: condicion },
        Persona: { Dni: dni },
      },
    },
    DetalleComprobante: [renglon],
  });

  it("R2: si ARCA aprueba, retoma la foto una vez, con el prisma global, el comprobante y el tenant, después de guardar el CAE", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(true);
    expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 1n, 1n);
    // el CAE se guarda en la consolidación: la foto va después
    expect(vi.mocked(consolidar).mock.calls[0][1].resultado.tipo).toBe("AUTORIZADO");
    expect(vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(consolidar).mock.invocationCallOrder[0],
    );
  });

  it("R2: usa el Id del comprobante y el tenant que recibe, no valores fijos", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...factura(1),
      Id: 77n,
      TenantId: 9n,
    } as any);

    await autorizarComprobante(77n, 9n, 1n);

    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 77n, 9n);
  });

  it("si ARCA rechaza el comprobante (R explícito), no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(autorizarVoucher).mockResolvedValue(
      arcaRechaza({ Errores: "Error 10015: documento inválido" }),
    );

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(vi.mocked(consolidar).mock.calls[0][1].resultado.tipo).toBe("RECHAZO_CONFIRMADO");
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("si falla la conexión con ARCA, no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("timeout"));

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("R3: un comprobante que ya tenía CAE devuelve éxito y no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({
      Id: 30n,
      Estado: "AUTORIZADO",
      EstadoTecnico: "AUTORIZADO",
      CAE: "75000000000001",
      CAEFchVto: new Date("2026-12-10T00:00:00Z"),
      CbteNumero: 12,
    } as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r).toMatchObject({
      success: true,
      cae: "75000000000001",
      cbteNumero: 12,
      facturaElectronicaId: 30n,
      estadoVisible: "Sí",
    });
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("R9: si la foto falla, devuelve el mismo éxito con CAE, no lanza y registra el error con el Id del comprobante", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...factura(1),
      Id: 4321n,
    } as any);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(new Error("la base se cayó"));

    try {
      const r = await autorizarComprobante(4321n, 1n, 1n);

      expect(r).toMatchObject({
        success: true,
        cae: "75123456789012",
        caeFchVto: "20261210",
        cbteNumero: 1,
        resultado: "A",
        facturaElectronicaId: FE_ID,
        estadoVisible: "Sí",
      });
      expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledTimes(1);
      const [mensaje, error] = consoleError.mock.calls[0];
      expect(String(mensaje)).toContain("4321");
      expect((error as Error).message).toBe("la base se cayó");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("T07: al recuperar el CAE de una solicitud incierta también se retoma la foto, después de guardar el CAE", async () => {
    prepararRecuperacion(consultaEncontrada(resultGetIgual()));

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({ success: true, accion: "CONSOLIDADO", estadoVisible: "Sí", cae: "75123456789012" });
    expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 1n, 1n);
    // el CAE se guarda en la consolidación: la foto va después
    expect(vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(consolidar).mock.invocationCallOrder[0],
    );
  });

  it("T07: si la foto falla al recuperar el CAE, el éxito se mantiene y no se revierte el CAE", async () => {
    prepararRecuperacion(consultaEncontrada(resultGetIgual()));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(new Error("la base se cayó"));

    try {
      const r = await recuperarAutorizacion(1n, 1n, 9n);

      expect(r).toMatchObject({ success: true, accion: "CONSOLIDADO", cae: "75123456789012" });
      expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
      // el CAE ya estaba guardado y no se deshizo nada
      expect(consolidar).toHaveBeenCalledTimes(1);
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(String(consoleError.mock.calls[0][0])).toContain("1");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("una letra que no corresponde al cliente no llega a ARCA ni retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "20123456786", "Monotributista") as any,
    );

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("un comprobante A sin CUIT no llega a ARCA ni retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, "12345678") as any,
    );

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(r.errores).toContain("requieren el CUIT");
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("sin configuración ARCA, sin punto de venta o sin comprobante no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(getArcaConfig).mockResolvedValueOnce(null as any);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    vi.mocked(getPuntoVentaSucursal).mockResolvedValueOnce(null as any);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    vi.mocked(prisma.comprobante.findFirst).mockResolvedValueOnce(null);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });
});


describe("autorizarComprobante — día del comprobante en hora Argentina (SPEC-COMP-002 D9, R8, E11)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 30711111111,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(3);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(76);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 90n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 90n,
      CbteNumero: 77,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ CAE: "75123456789012", CAEFchVto: "20261213" }));
  });

  const renglon = {
    Cantidad: 1,
    Precio: 1210,
    SubTotal: 1210,
    Iva: 21,
    Articulo: { Iva: { Porcentaje: 21 } },
  };

  const clienteRI = {
    ClienteId: 5n,
    Persona_Cliente: {
      CondicionIvaId: 1n,
      CondicionIva: { Descripcion: "Responsable Inscripto" },
      Persona: { Dni: "20123456786" },
    },
  };

  /**
   * Factura A, B o C emitida en `fecha`. La A va a un Responsable Inscripto; la B
   * y las notas sobre B, a un Consumidor Final (la letra tiene que corresponder
   * a la condición del cliente, RG 5003).
   */
  const factura = (tipo: number, fecha: Date | string) => ({
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: tipo,
    Numero: 1,
    Fecha: new Date(fecha),
    SubTotal: 0,
    Descuento: 0,
    Total: 1210,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: tipo === 2 ? null : clienteRI,
    DetalleComprobante: [renglon],
  });

  /** Nota de Crédito (6) o de Débito (10) sobre una Factura B autorizada. */
  const nota = (tipo: 6 | 10, fecha: Date | string) => {
    const facturaAsociada = {
      TipoComprobante: 2, // Factura B
      Comprobante_Factura: null, // Consumidor Final
      FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
    };
    return {
      ...factura(tipo, fecha),
      Comprobante_Factura: null,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante:
        tipo === 6
          ? {
              ComprobanteId: 3n,
              Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: facturaAsociada,
            }
          : null,
      Comprobante_NotaDebito:
        tipo === 10 ? { ComprobanteId: 3n, FacturaAsociada: facturaAsociada } : null,
    };
  };

  const cbteFchInformado = () =>
    vi.mocked(autorizarVoucher).mock.calls[0][1].CbteFch as string;

  /** Lo que lleva el QR que se imprime para esa misma factura, con el CAE y el número que devolvió ARCA. */
  const fechaDelQr = (fecha: Date | string, tipoCbte: number) => {
    const url = armarUrlQrArca({
      cuit: "30-71111111-1",
      puntoVenta: 3,
      cbteNro: 77,
      tipoCbte,
      importe: 1210,
      moneda: "PES",
      cae: "75123456789012",
      fechaEmision: fecha,
    });
    const p = new URL(url).searchParams.get("p")!;
    return JSON.parse(Buffer.from(p, "base64").toString()).fecha as string;
  };

  it("Factura emitida a la noche: a las 22:30 del 03/12/2026 se informa CbteFch 20261203 y el QR lleva 2026-12-03", async () => {
    // 22:30 en Argentina = 01:30 UTC del 04/12
    const fecha = "2026-12-04T01:30:00.000Z";
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(true);
    expect(cbteFchInformado()).toBe("20261203");
    expect(fechaDelQr(fecha, 6)).toBe("2026-12-03");
  });

  it("Corregir la fecha de una factura rechazada: guardada al mediodía de Argentina se informa CbteFch 20261201 y el QR lleva 2026-12-01", async () => {
    // Lo que guarda el PATCH para "2026-12-01"
    const fecha = new Date("2026-12-01T12:00:00-03:00");
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261201");
    expect(fechaDelQr(fecha, 6)).toBe("2026-12-01");
  });

  it.each([
    ["Factura A", 1, 1],
    ["Factura B", 2, 6],
    ["Factura C", 3, 11],
  ])("%s: el CbteFch es el día en hora Argentina, no el de UTC", async (_nombre, tipo, tipoCbte) => {
    const fecha = "2026-12-04T01:30:00.000Z";
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(tipo, fecha) as any);

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261203");
    // y es el mismo día que lleva el QR
    expect(fechaDelQr(fecha, tipoCbte).replace(/-/g, "")).toBe(cbteFchInformado());
  });

  describe("borde exacto de la medianoche argentina", () => {
    it.each([
      ["2026-12-04T02:59:59.999Z", "20261203"],
      ["2026-12-04T03:00:00.000Z", "20261204"],
    ])("fecha %s -> CbteFch %s, igual que el QR", async (fecha, esperado) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe(esperado);
      expect(fechaDelQr(fecha, 6).replace(/-/g, "")).toBe(esperado);
    });
  });

  it("a las 22:00 del 31/12 no se informa el año nuevo a ARCA", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "2027-01-01T01:00:00.000Z") as any,
    );

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261231");
  });

  describe("Notas de Crédito y de Débito informan el CbteFch en hora Argentina", () => {
    it("Nota de Crédito B emitida a las 22:30: CbteFch 20261203 (y el QR coincide)", async () => {
      const fecha = "2026-12-04T01:30:00.000Z";
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(6, fecha) as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteTipo).toBe(8); // NC B
      expect(cbteFchInformado()).toBe("20261203");
      expect(fechaDelQr(fecha, 8).replace(/-/g, "")).toBe(cbteFchInformado());
    });

    it("Nota de Débito B emitida a las 22:30: CbteFch 20261203 (y el QR coincide)", async () => {
      const fecha = "2026-12-04T01:30:00.000Z";
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(10, fecha) as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteTipo).toBe(7); // ND B
      expect(cbteFchInformado()).toBe("20261203");
      expect(fechaDelQr(fecha, 7).replace(/-/g, "")).toBe(cbteFchInformado());
    });

    it.each([
      [6, "2026-12-04T02:59:59.999Z", "20261203"],
      [6, "2026-12-04T03:00:00.000Z", "20261204"],
      [10, "2026-12-04T02:59:59.999Z", "20261203"],
      [10, "2026-12-04T03:00:00.000Z", "20261204"],
    ] as const)("tipo local %i, fecha %s -> CbteFch %s (borde de medianoche)", async (tipo, fecha, esperado) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(tipo, fecha) as any);

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe(esperado);
    });

    it("una Nota de Crédito con la fecha corregida al mediodía de Argentina informa ese día", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        nota(6, new Date("2026-12-01T12:00:00-03:00")) as any,
      );

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe("20261201");
    });
  });

  it("el formato de CbteFch es AAAAMMDD de 8 dígitos, sin guiones", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "2026-01-05T15:00:00.000Z") as any,
    );

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toMatch(/^\d{8}$/);
    expect(cbteFchInformado()).toBe("20260105");
  });
});

// ---------------------------------------------------------------------------
// SPEC-FISC-003 T06 — autorizarComprobante() por fases (§9.1 de la spec).
//
// Reemplaza a los bloques "resultado incierto y recuperación de CAE (A1, A2, D6, D7)" y
// "caracterización T01 (comportamiento actual que cambia)": ya no existen el borrado de la
// FE propia ni de la ajena (`feConflicto`), ni la recuperación por coincidencia parcial.
// La recuperación de CAE de una solicitud incierta la hace T07 (hay `it.todo` al final).
// ---------------------------------------------------------------------------
describe("autorizarComprobante por fases (SPEC-FISC-003 T06)", () => {
  const CBTE_TIPO_FACTURA_B = 6;

  beforeEach(() => {
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456786,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza());
    vi.mocked(tomarFotoComprobante).mockResolvedValue({} as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
  });

  /** Factura B de $1210 a Consumidor Final (DocTipo 99, DocNro 0). */
  const facturaB = {
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 2,
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 0,
    Descuento: 0,
    Total: 1210,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: null,
    DetalleComprobante: [
      {
        Cantidad: 1,
        Precio: 1210,
        SubTotal: 1210,
        Iva: 21,
        Articulo: { Iva: { Porcentaje: 21 } },
      },
    ],
  };

  /** Factura A de $1210 a un cliente con la condición y el documento indicados. */
  const facturaA = (condicion: string, dni: string | null) => ({
    ...facturaB,
    TipoComprobante: 1,
    Comprobante_Factura: {
      ClienteId: 5n,
      Persona_Cliente: {
        CondicionIvaId: 1n,
        CondicionIva: { Descripcion: condicion },
        Persona: { Dni: dni },
      },
    },
  });

  /** FE existente del comprobante, en el subestado indicado. */
  const fe = (extra: Record<string, unknown> = {}) => ({
    Id: 40n,
    Estado: "PENDIENTE",
    EstadoTecnico: "NO_SOLICITADA",
    CAE: null,
    CAEFchVto: null,
    CbteNumero: null,
    IntentoVigenteId: null,
    ...extra,
  });

  const conFe = (extra: Record<string, unknown> = {}) =>
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(fe(extra) as any);

  const orden = (fn: unknown, i = 0) =>
    (fn as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[i];

  /** Nada llegó a la coordinación fiscal ni a ARCA, y nada se escribió en la FE. */
  const sinTocarSerieNiArca = () => {
    expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
    expect(adquirirLease).not.toHaveBeenCalled();
    expect(reservarNumero).not.toHaveBeenCalled();
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(consolidar).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
    nadaSeBorro();
  };

  // =========================================================================
  describe("Fase 1 — lectura y prevalidación, sin locks", () => {
    it("un comprobante ya AUTORIZADO es idempotente: devuelve el CAE sin lease, sin número y sin ARCA", async () => {
      conFe({
        Estado: "AUTORIZADO",
        EstadoTecnico: "AUTORIZADO",
        CAE: "75000000000001",
        CAEFchVto: new Date("2026-12-10T00:00:00Z"),
        CbteNumero: 12,
        IntentoVigenteId: 33n,
      });

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({
        success: true,
        cae: "75000000000001",
        cbteNumero: 12,
        resultado: "A",
        facturaElectronicaId: 40n,
        estadoVisible: "Sí",
        intentoId: 33n,
      });
      sinTocarSerieNiArca();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("la lectura inicial es del comercio: el comprobante se busca por Id y TenantId", async () => {
      await autorizarComprobante(1n, 7n, 1n);

      expect(vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0]!.where).toEqual({
        Id: 1n,
        TenantId: 7n,
        EstaEliminado: false,
      });
    });

    it("un comprobante inexistente responde 'no encontrado' sin tocar nada", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: false, errores: "Comprobante no encontrado.", estadoVisible: "No" });
      sinTocarSerieNiArca();
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
    });

    describe("con una solicitud previa que no está resuelta: NUNCA se pide un número nuevo", () => {
      it("FE RESULTADO_INCIERTO con número: 'Por verificar', sin lease, sin ARCA y sin escribir nada", async () => {
        conFe({ EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 5 });
        vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
          Id: 300n,
          EstadoIntento: "RESULTADO_INCIERTO",
          SerieFiscal: { LeaseExpiraEn: null },
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({
          success: false,
          estadoVisible: "Por verificar",
          facturaElectronicaId: 40n,
          intentoId: 300n,
          motivo: "ESTADO_BLOQUEANTE",
        });
        expect(r.errores).toContain("no se pide otro número");
        sinTocarSerieNiArca();
        expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
        expect(tomarFotoComprobante).not.toHaveBeenCalled();
      });

      it("el intento vivo se busca por comercio y comprobante, solo entre los estados con dueño vivo", async () => {
        conFe({ EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 5 });

        await autorizarComprobante(1n, 7n, 1n);

        const args = vi.mocked(prisma.intentoFacturaElectronica.findFirst).mock.calls[0][0]!;
        expect(args.where).toEqual({
          TenantId: 7n,
          ComprobanteId: 1n,
          EstadoIntento: { in: ["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"] },
        });
      });

      it("FE SOLICITANDO con el lease de la serie vigente: 'Procesando'", async () => {
        conFe({ EstadoTecnico: "SOLICITANDO", CbteNumero: 5 });
        vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
          Id: 301n,
          EstadoIntento: "SOLICITANDO",
          SerieFiscal: { LeaseExpiraEn: new Date(Date.now() + 30_000) },
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Procesando", intentoId: 301n });
        expect(r.errores).toContain("se está autorizando");
        sinTocarSerieNiArca();
      });

      it("FE SOLICITANDO con el lease vencido (proceso caído o pausado): 'Por verificar'", async () => {
        conFe({ EstadoTecnico: "SOLICITANDO", CbteNumero: 5 });
        vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
          Id: 301n,
          EstadoIntento: "SOLICITANDO",
          SerieFiscal: { LeaseExpiraEn: new Date(Date.now() - 1_000) },
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Por verificar", intentoId: 301n });
        sinTocarSerieNiArca();
      });

      it("FE INCONSISTENTE: 'Inconsistente', sin escribir nada", async () => {
        conFe({ EstadoTecnico: "INCONSISTENTE", CbteNumero: 5 });
        vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
          Id: 302n,
          EstadoIntento: "INCONSISTENTE",
          SerieFiscal: { LeaseExpiraEn: null },
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Inconsistente", intentoId: 302n });
        expect(r.errores).toContain("resolución supervisada");
        sinTocarSerieNiArca();
      });

      it("un intento vivo manda aunque la FE diga otra cosa (FE desfasada): 'Por verificar'", async () => {
        conFe({ EstadoTecnico: "NO_SOLICITADA" });
        vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
          Id: 303n,
          EstadoIntento: "RESULTADO_INCIERTO",
          SerieFiscal: { LeaseExpiraEn: null },
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Por verificar", intentoId: 303n });
        sinTocarSerieNiArca();
      });

      it("una FE histórica PENDIENTE con número (sin subestado confiable) también es 'Por verificar'", async () => {
        conFe({ EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", Estado: "PENDIENTE", CbteNumero: 8 });

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Por verificar" });
        sinTocarSerieNiArca();
      });

      it("con una FE incierta nunca se pregunta a ARCA por un número ni se adopta un CAE por coincidencia parcial", async () => {
        conFe({ EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 4, DocTipo: 99, DocNro: "0" });

        await autorizarComprobante(1n, 1n, 1n);
        await autorizarComprobante(1n, 1n, 1n);

        expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
        expect(autorizarVoucher).not.toHaveBeenCalled();
        expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
        nadaSeBorro();
      });
    });

    describe("falla local: se registra ERROR_PREVALIDACION, sin lease ni número", () => {
      const intentoCreado = () =>
        vi.mocked(prisma.intentoFacturaElectronica.create).mock.calls[0][0].data as Record<string, any>;

      it("letra que no corresponde al cliente: intento ERROR_PREVALIDACION sin número, la FE inexistente no se crea", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({
          success: false,
          estadoVisible: "No",
          motivo: "PREVALIDACION",
          intentoId: 900n,
        });
        expect(r.errores).toContain("solo para clientes Responsables Inscriptos o monotributistas");
        const data = intentoCreado();
        expect(data).toMatchObject({
          TenantId: 1n,
          ComprobanteId: 1n,
          FacturaElectronicaId: null,
          IntentoNumero: 1,
          TipoAccion: "SOLICITUD_INICIAL",
          EstadoIntento: "ERROR_PREVALIDACION",
          CuitEmisor: "20123456786",
          EntornoProduccion: false,
          PuntoVenta: 1,
          CbteTipo: 1,
          ProcesoOrigen: "AUTORIZACION",
        });
        expect(data).not.toHaveProperty("CbteNumero");
        expect(data.Mensaje).toBe(r.errores);
        sinTocarSerieNiArca();
      });

      it("comprobante A sin CUIT: mismo registro, sin pedir número", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Responsable Inscripto", "12345678") as any,
        );

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.errores).toContain("requieren el CUIT");
        expect(intentoCreado()).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION" });
        sinTocarSerieNiArca();
      });

      it("el número de intento sigue al máximo del comprobante", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );
        vi.mocked(prisma.intentoFacturaElectronica.aggregate).mockResolvedValue({
          _max: { IntentoNumero: 3 },
        } as any);

        await autorizarComprobante(1n, 1n, 1n);

        expect(intentoCreado().IntentoNumero).toBe(4);
      });

      it("sin configuración ARCA: ERROR_PREVALIDACION sin identidad (no se conoce el CUIT)", async () => {
        vi.mocked(getArcaConfig).mockResolvedValue(null as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.errores).toContain("no está configurada");
        const data = intentoCreado();
        expect(data).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION" });
        expect(data).not.toHaveProperty("CuitEmisor");
        expect(data).not.toHaveProperty("PuntoVenta");
        sinTocarSerieNiArca();
      });

      it("sucursal sin punto de venta: ERROR_PREVALIDACION", async () => {
        vi.mocked(getPuntoVentaSucursal).mockResolvedValue(null);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.errores).toContain("no tiene un Punto de Venta AFIP");
        expect(intentoCreado()).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION" });
        sinTocarSerieNiArca();
      });

      it("tipo local sin mapeo AFIP: ERROR_PREVALIDACION", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
          ...facturaB,
          TipoComprobante: 999,
        } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.errores).toContain("no tiene mapeo AFIP");
        expect(intentoCreado()).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION" });
        sinTocarSerieNiArca();
      });

      it("si ya había una FE sin solicitar, pasa a ERROR_PREVALIDACION con el mensaje (sin tocar el resto)", async () => {
        conFe({ EstadoTecnico: "NO_SOLICITADA" });
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(intentoCreado()).toMatchObject({ FacturaElectronicaId: 40n, TipoAccion: "NUEVO_INTENTO" });
        expect(prisma.facturaElectronica.update).toHaveBeenCalledTimes(1);
        expect(prisma.facturaElectronica.update).toHaveBeenCalledWith({
          where: { Id: 40n },
          data: { EstadoTecnico: "ERROR_PREVALIDACION", Observaciones: r.errores },
        });
        expect(r.estadoVisible).toBe("No");
        expect(r.facturaElectronicaId).toBe(40n);
        nadaSeBorro();
      });

      it("una FE rechazada por ARCA no se pisa por un error local: sigue 'Rechazada'", async () => {
        conFe({ Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", Resultado: "R" });
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, estadoVisible: "Rechazada", motivo: "PREVALIDACION" });
        expect(prisma.intentoFacturaElectronica.create).toHaveBeenCalledTimes(1);
        expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
        nadaSeBorro();
      });

      it("el registro corre en una transacción corta, sin ARCA adentro", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        await autorizarComprobante(1n, 1n, 1n);

        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
      });

      it("si el registro falla, igual devuelve el mensaje claro y no lanza", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(prisma.intentoFacturaElectronica.aggregate).mockRejectedValue(new Error("base caída"));
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        try {
          const r = await autorizarComprobante(1n, 1n, 1n);

          expect(r).toMatchObject({ success: false, estadoVisible: "No", motivo: "PREVALIDACION" });
          expect(r.intentoId).toBeUndefined();
          expect(r.errores).toContain("solo para clientes");
          expect(consoleError).toHaveBeenCalled();
        } finally {
          consoleError.mockRestore();
        }
      });

      it("si dos operaciones crean a la vez el mismo número de intento (P2002), reintenta", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );
        vi.mocked(prisma.intentoFacturaElectronica.create)
          .mockRejectedValueOnce(Object.assign(new Error("único"), { code: "P2002" }))
          .mockResolvedValueOnce({ Id: 901n } as any);
        vi.mocked(prisma.intentoFacturaElectronica.aggregate)
          .mockResolvedValueOnce({ _max: { IntentoNumero: 0 } } as any)
          .mockResolvedValueOnce({ _max: { IntentoNumero: 1 } } as any);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.intentoId).toBe(901n);
        expect(prisma.intentoFacturaElectronica.create).toHaveBeenCalledTimes(2);
        expect(vi.mocked(prisma.intentoFacturaElectronica.create).mock.calls[1][0].data).toMatchObject({
          IntentoNumero: 2,
        });
      });
    });

    describe("FE propia no autorizada y de otros comprobantes: nunca se borran", () => {
      it("una FE propia RECHAZADA por ARCA se conserva: se pide un número nuevo y la FE vieja no se borra ni se toca", async () => {
        conFe({ Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CbteNumero: null });
        vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(9);

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r.success).toBe(true);
        expect(vi.mocked(reservarNumero).mock.calls[0][1]).toMatchObject({
          numero: 10,
          tipoAccion: "NUEVO_INTENTO",
        });
        expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
        expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
        nadaSeBorro();
      });

      it("el número siguiente ocupado por la FE de OTRO comprobante no se libera borrándola: se aborta sin llamar a ARCA", async () => {
        vi.mocked(reservarNumero).mockRejectedValue(new NumeroOcupadoError(5, "FE_PENDIENTE_HISTORICA"));

        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({ success: false, motivo: "NUMERO_OCUPADO", estadoVisible: "No" });
        expect(r.errores).toContain("número 5");
        expect(autorizarVoucher).not.toHaveBeenCalled();
        expect(consolidar).not.toHaveBeenCalled();
        // ni se busca la FE ajena para borrarla
        expect(prisma.facturaElectronica.findFirst).not.toHaveBeenCalled();
        nadaSeBorro();
      });

      it("una letra inválida ya no destruye evidencia ajena: no se busca ni se borra ninguna FE", async () => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaA("Consumidor Final", "20123456786") as any,
        );

        await autorizarComprobante(1n, 1n, 1n);

        expect(prisma.facturaElectronica.findFirst).not.toHaveBeenCalled();
        nadaSeBorro();
      });
    });
  });

  // =========================================================================
  describe("Fase 2 — lease de la serie fiscal", () => {
    it("pide el lease de la serie (CUIT, entorno, PV, tipo) SIN TenantId y con un owner único", async () => {
      await autorizarComprobante(1n, 42n, 1n);

      expect(adquirirLease).toHaveBeenCalledTimes(1);
      const [db, serie, owner] = vi.mocked(adquirirLease).mock.calls[0];
      expect(db).toBe(prisma);
      expect(serie).toEqual({
        cuitEmisor: "20123456786",
        entornoProduccion: false,
        puntoVenta: 1,
        cbteTipo: CBTE_TIPO_FACTURA_B,
      });
      expect(serie).not.toHaveProperty("tenantId");
      expect(typeof owner).toBe("string");
      expect(owner.length).toBeGreaterThan(0);
      expect(owner.length).toBeLessThanOrEqual(64);
    });

    it("cada autorización usa un owner distinto", async () => {
      await autorizarComprobante(1n, 1n, 1n);
      await autorizarComprobante(1n, 1n, 1n);

      const owners = vi.mocked(adquirirLease).mock.calls.map(([, , owner]) => owner);
      expect(new Set(owners).size).toBe(2);
    });

    it("la clave de la serie usa el entorno de producción de la configuración", async () => {
      vi.mocked(getArcaConfig).mockResolvedValue({
        cuit: 30711111111,
        cert: "c",
        key: "k",
        production: true,
      } as any);

      await autorizarComprobante(1n, 1n, 1n);

      expect(vi.mocked(adquirirLease).mock.calls[0][1]).toMatchObject({
        cuitEmisor: "30711111111",
        entornoProduccion: true,
      });
    });

    it("serie con la reserva de un intento previo: success:false, mensaje claro y sin tocar la FE", async () => {
      vi.mocked(adquirirLease).mockRejectedValue(new SerieConReservaActivaError(300n));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({
        success: false,
        estadoVisible: "No",
        motivo: "SERIE_CON_RESERVA_ACTIVA",
      });
      expect(r.errores).toContain("Serie fiscal aguardando verificación de un intento previo");
      expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
      expect(reservarNumero).not.toHaveBeenCalled();
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
      expect(prisma.intentoFacturaElectronica.create).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("serie con otra emisión en curso (lease vigente): success:false reintentable, sin tocar la FE", async () => {
      vi.mocked(adquirirLease).mockRejectedValue(new SerieOcupadaError());
      conFe({ EstadoTecnico: "PENDIENTE_PROCESAMIENTO" });

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({
        success: false,
        estadoVisible: "Pendiente",
        motivo: "SERIE_OCUPADA",
        facturaElectronicaId: 40n,
      });
      expect(r.errores).toContain("Otra emisión en curso");
      expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("un error inesperado al tomar el lease se propaga (no se confunde con una serie ocupada)", async () => {
      vi.mocked(adquirirLease).mockRejectedValue(new Error("conexión perdida"));

      await expect(autorizarComprobante(1n, 1n, 1n)).rejects.toThrow("conexión perdida");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  describe("Fase 3 — número, reserva durable y ARCA fuera de toda transacción", () => {
    it("pide el último a ARCA, reserva ultimo + 1 con el payload congelado y recién ahí envía a ARCA", async () => {
      await autorizarComprobante(1n, 1n, 3n, {
        tipoAccion: "REPROCESO",
        procesoOrigen: "COBRO",
        usuarioId: 9n,
        loteId: 4n,
      });

      expect(getUltimoComprobanteAutorizado).toHaveBeenCalledWith(expect.anything(), 1, CBTE_TIPO_FACTURA_B);
      const lease = vi.mocked(adquirirLease).mock.calls[0];
      const owner = lease[2];
      const params = vi.mocked(reservarNumero).mock.calls[0][1];
      expect(params).toMatchObject({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
        comprobanteId: 1n,
        tenantId: 1n,
        sucursalId: 3n,
        numero: 5,
        tipoAccion: "REPROCESO",
        procesoOrigen: "COBRO",
        usuarioId: 9n,
        loteId: 4n,
        identidad: {
          cuitEmisor: 20123456786,
          entornoProduccion: false,
          puntoVenta: 1,
          cbteTipo: CBTE_TIPO_FACTURA_B,
          cbteFch: "20261130",
        },
      });
      expect(params.payloadNormalizado).toMatchObject({
        CbteDesde: 5,
        CbteHasta: 5,
        CbteTipo: 6,
        DocTipo: 99,
        ImpTotal: 1210,
      });
      // lo que se reservó es exactamente lo que se envía
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1]).toEqual(params.payloadNormalizado);
    });

    it("sin opciones: SOLICITUD_INICIAL y origen AUTORIZACION", async () => {
      await autorizarComprobante(1n, 1n, 1n);

      expect(vi.mocked(reservarNumero).mock.calls[0][1]).toMatchObject({
        tipoAccion: "SOLICITUD_INICIAL",
        procesoOrigen: "AUTORIZACION",
        usuarioId: null,
        loteId: null,
      });
    });

    it("el orden es lease, último número, reserva, verificación del fence, SOAP y consolidación", async () => {
      await autorizarComprobante(1n, 1n, 1n);

      const secuencia = [
        orden(adquirirLease),
        orden(getUltimoComprobanteAutorizado),
        orden(reservarNumero),
        orden(renovarLease),
        orden(autorizarVoucher),
        orden(consolidar),
        orden(tomarFotoComprobante),
      ];
      expect(secuencia).toEqual([...secuencia].sort((a, b) => a - b));
    });

    it("la verificación del fence renueva con el mismo owner y fence, y va después de reservar", async () => {
      await autorizarComprobante(1n, 1n, 1n);

      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(renovarLease).toHaveBeenCalledTimes(1);
      expect(vi.mocked(renovarLease).mock.calls[0][1]).toEqual({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
      });
    });

    it("ninguna transacción de este servicio está abierta mientras se llama a ARCA", async () => {
      let abiertas = 0;
      vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) => {
        abiertas++;
        try {
          return await fn(prisma);
        } finally {
          abiertas--;
        }
      }) as any);
      const abiertasAlLlamar: number[] = [];
      vi.mocked(getUltimoComprobanteAutorizado).mockImplementation(async () => {
        abiertasAlLlamar.push(abiertas);
        return 4;
      });
      vi.mocked(autorizarVoucher).mockImplementation(async () => {
        abiertasAlLlamar.push(abiertas);
        return arcaAutoriza();
      });

      await autorizarComprobante(1n, 1n, 1n);

      expect(abiertasAlLlamar).toEqual([0, 0]);
    });

    it("si falla la consulta del último número: no reserva, libera el lease sin esperar al TTL y no toca la FE", async () => {
      vi.mocked(getUltimoComprobanteAutorizado).mockRejectedValue(new Error("WSAA caído"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: false, estadoVisible: "No", motivo: "ERROR_CONSULTA_ARCA" });
      expect(r.errores).toContain("Error al consultar último comprobante ARCA: WSAA caído");
      expect(reservarNumero).not.toHaveBeenCalled();
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(consolidar).not.toHaveBeenCalled();
      // liberación temprana dedicada y fenced (owner + fence); ya no es una renovación de 1 ms
      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(vi.mocked(liberarLease).mock.calls[0][1]).toEqual({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
      });
      expect(renovarLease).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("si falla liberar el lease (base caída) no lanza: el TTL lo vence solo", async () => {
      vi.mocked(getUltimoComprobanteAutorizado).mockRejectedValue(new Error("WSAA caído"));
      vi.mocked(liberarLease).mockRejectedValue(new Error("base caída"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: false, motivo: "ERROR_CONSULTA_ARCA" });
    });

    it("si reservar falla (número ocupado), el lease también se libera sin esperar al TTL", async () => {
      vi.mocked(reservarNumero).mockRejectedValue(new NumeroOcupadoError(5, "INTENTO_VIVO"));

      await autorizarComprobante(1n, 1n, 1n);

      expect(liberarLease).toHaveBeenCalledTimes(1);
      expect(renovarLease).not.toHaveBeenCalled();
    });

    it("si se perdió el lease al reservar (LeasePerdido): aborta sin llamar a ARCA ni consolidar", async () => {
      vi.mocked(reservarNumero).mockRejectedValue(new LeasePerdidoError());

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: false, motivo: "LEASE_PERDIDO", estadoVisible: "No" });
      expect(r.errores).toContain("No se envió nada");
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(consolidar).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("si el número ya está ocupado (NumeroOcupado): aborta sin llamar a ARCA", async () => {
      vi.mocked(reservarNumero).mockRejectedValue(new NumeroOcupadoError(5, "INTENTO_VIVO"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: false, motivo: "NUMERO_OCUPADO" });
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(consolidar).not.toHaveBeenCalled();
    });

    it("otra operación creó antes el intento del mismo comprobante y ya lo autorizó: devuelve el CAE (idempotente)", async () => {
      vi.mocked(reservarNumero).mockRejectedValue(new ComprobanteConIntentoVivoError("INTENTO_VIVO"));
      vi.mocked(prisma.facturaElectronica.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          fe({
            Estado: "AUTORIZADO",
            EstadoTecnico: "AUTORIZADO",
            CAE: "75000000000009",
            CbteNumero: 5,
          }) as any,
        );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: true, cae: "75000000000009", estadoVisible: "Sí" });
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("otra operación creó antes el intento del mismo comprobante y sigue en curso: 'Procesando', sin ARCA", async () => {
      vi.mocked(reservarNumero).mockRejectedValue(new ComprobanteConIntentoVivoError("INTENTO_VIVO"));
      vi.mocked(prisma.facturaElectronica.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(fe({ EstadoTecnico: "NO_SOLICITADA" }) as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({
        success: false,
        motivo: "COMPROBANTE_CON_INTENTO_VIVO",
        estadoVisible: "Procesando",
      });
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("antes del SOAP se vuelve a verificar el fence: si se perdió, NO se envía y el número queda reservado ('Por verificar')", async () => {
      vi.mocked(renovarLease).mockRejectedValue(new LeasePerdidoError());

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({
        success: false,
        estadoVisible: "Por verificar",
        motivo: "LEASE_PERDIDO",
        intentoId: INTENTO_ID,
        facturaElectronicaId: FE_ID,
      });
      expect(r.errores).toContain("queda reservado");
      expect(autorizarVoucher).not.toHaveBeenCalled();
      // la reserva se conserva: no se libera ni se consolida como rechazo
      expect(consolidar).not.toHaveBeenCalled();
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("la reserva ya es durable cuando se llama a ARCA (el intento SOLICITANDO existe antes del SOAP)", async () => {
      await autorizarComprobante(1n, 1n, 1n);

      expect(orden(reservarNumero)).toBeLessThan(orden(autorizarVoucher));
    });
  });

  // =========================================================================
  describe("Fase 4 — consolidación según la clasificación de ARCA", () => {
    const consolidacion = () => vi.mocked(consolidar).mock.calls[0][1];

    it("autorizado (A con CAE): consolida AUTORIZADO fenced y devuelve CAE, número, estado visible e intento", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue(
        arcaAutoriza({ Observaciones: "[10] algo", Errores: undefined }),
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(consolidacion()).toMatchObject({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
        intentoId: INTENTO_ID,
        resultado: { tipo: "AUTORIZADO", cae: "75123456789012", caeFchVto: "20261210" },
      });
      expect(r).toEqual({
        success: true,
        cae: "75123456789012",
        caeFchVto: "20261210",
        cbteNumero: 5,
        resultado: "A",
        observaciones: "[10] algo",
        errores: undefined,
        facturaElectronicaId: FE_ID,
        estadoVisible: "Sí",
        intentoId: INTENTO_ID,
      });
      expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
      nadaSeBorro();
    });

    it("rechazo explícito (R): consolida RECHAZO_CONFIRMADO (libera número y lease en el coordinador), 'Rechazada', sin foto", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue(
        arcaRechaza({ Errores: "[10015] Documento inválido", Observaciones: "obs" }),
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado).toMatchObject({
        tipo: "RECHAZO_CONFIRMADO",
        errores: "[10015] Documento inválido",
        observaciones: "obs",
      });
      expect(r).toMatchObject({
        success: false,
        resultado: "R",
        cbteNumero: 5,
        errores: "[10015] Documento inválido",
        observaciones: "obs",
        estadoVisible: "Rechazada",
        motivo: "RECHAZO_ARCA",
        facturaElectronicaId: FE_ID,
        intentoId: INTENTO_ID,
      });
      expect(r.cae).toBeUndefined();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      // el rechazo confirmado no pasa por la liberación con evidencia ni por un incierto
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("respuesta vacía o ambigua (clasificación INCIERTO): NO es un rechazo; queda 'Por verificar' con la reserva", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue({
        Resultado: "",
        clasificacion: "INCIERTO",
        CAE: "",
        CAEFchVto: "",
      } as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado).toMatchObject({ tipo: "INCIERTO", codigo: null });
      expect(r).toMatchObject({
        success: false,
        estadoVisible: "Por verificar",
        motivo: "RESULTADO_INCIERTO",
        facturaElectronicaId: FE_ID,
        intentoId: INTENTO_ID,
      });
      expect(r.resultado).toBeUndefined();
      expect(r.errores).toContain("número 5 queda reservado");
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("sin clasificación (respuesta que no se puede interpretar) se trata como INCIERTO, nunca como rechazo ni autorización", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue({ Resultado: "A", CAE: "123" } as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado.tipo).toBe("INCIERTO");
      expect(r.estadoVisible).toBe("Por verificar");
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("clasificación AUTORIZADO pero sin CAE: INCIERTO (no se inventa una autorización)", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ CAE: "" }));

      await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado.tipo).toBe("INCIERTO");
    });

    it("transporte caído (ArcaTransporteError) tras abrir el transporte: INCIERTO con código, 'Por verificar' y número reservado", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValue(
        new ArcaTransporteError("ARCA no respondió en 25 s (FECAESolicitar)", {
          code: "TIMEOUT",
          etapa: "WSFE",
          operacion: "FECAESolicitar",
        }),
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado).toEqual({
        tipo: "INCIERTO",
        motivo: "ARCA no respondió en 25 s (FECAESolicitar)",
        codigo: "TIMEOUT",
      });
      expect(r).toMatchObject({
        success: false,
        estadoVisible: "Por verificar",
        motivo: "RESULTADO_INCIERTO",
        facturaElectronicaId: FE_ID,
        intentoId: INTENTO_ID,
      });
      expect(r.errores).toContain("ARCA no respondió en 25 s");
      expect(r.errores).toContain("quedó por verificar en ARCA");
      expect(r.errores).toContain("número 5 queda reservado");
      expect(r.cae).toBeUndefined();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("cualquier otra excepción durante el envío también es INCIERTO (nunca RECHAZADO)", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValue(new Error("ETIMEDOUT contra ARCA"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(consolidacion().resultado).toEqual({
        tipo: "INCIERTO",
        motivo: "ETIMEDOUT contra ARCA",
        codigo: null,
      });
      expect(r.errores).toContain("ETIMEDOUT contra ARCA");
      expect(r.estadoVisible).toBe("Por verificar");
    });

    it("error de prevalidación del cliente: se libera la reserva con evidencia de NO ENVÍO, no se consolida y queda 'No'", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValue(
        new ArcaPrevalidacionError("Punto de venta inválido. Debe ser mayor a cero."),
      );

      const r = await autorizarComprobante(1n, 1n, 1n, { usuarioId: 9n });

      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(liberarReservaConEvidencia).toHaveBeenCalledTimes(1);
      const p = vi.mocked(liberarReservaConEvidencia).mock.calls[0][1];
      expect(p).toMatchObject({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
        intentoId: INTENTO_ID,
        usuarioId: 9n,
        evidencia: {
          tipo: "NO_ENVIO_DEMOSTRADO",
          detalle: { codigo: "PREVALIDACION", cbteNumero: 5 },
        },
      });
      expect(p.evidencia.motivo.length).toBeGreaterThanOrEqual(10);
      expect(consolidar).not.toHaveBeenCalled();
      expect(r).toMatchObject({
        success: false,
        errores: "Punto de venta inválido. Debe ser mayor a cero.",
        estadoVisible: "No",
        motivo: "PREVALIDACION",
        intentoId: INTENTO_ID,
        facturaElectronicaId: FE_ID,
      });
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("si no se puede liberar la reserva tras la prevalidación del cliente, se conserva como INCIERTO", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(autorizarVoucher).mockRejectedValue(new ArcaPrevalidacionError("Tipo de documento inválido."));
      vi.mocked(liberarReservaConEvidencia).mockRejectedValue(new LeasePerdidoError());

      try {
        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(consolidar).toHaveBeenCalledTimes(1);
        expect(consolidacion().resultado.tipo).toBe("INCIERTO");
        expect(r.estadoVisible).toBe("Por verificar");
      } finally {
        consoleError.mockRestore();
      }
    });

    it("falla el login WSAA (nada llegó a WSFE): se libera la reserva con evidencia de NO ENVÍO y queda 'No' con el error de autenticación", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValue(
        new ArcaTransporteError("El certificado AFIP cargado no es válido", {
          code: "AUTENTICACION",
          etapa: "WSAA",
          operacion: "WSAA loginCms",
        }),
      );

      const r = await autorizarComprobante(1n, 1n, 1n, { usuarioId: 9n });

      const owner = vi.mocked(adquirirLease).mock.calls[0][2];
      expect(liberarReservaConEvidencia).toHaveBeenCalledTimes(1);
      const p = vi.mocked(liberarReservaConEvidencia).mock.calls[0][1];
      expect(p).toMatchObject({
        serieId: SERIE_ID,
        owner,
        fence: FENCE,
        intentoId: INTENTO_ID,
        usuarioId: 9n,
        evidencia: {
          tipo: "NO_ENVIO_DEMOSTRADO",
          detalle: { codigo: "AUTENTICACION", etapa: "WSAA", cbteNumero: 5 },
        },
      });
      expect(p.evidencia.motivo.length).toBeGreaterThanOrEqual(10);
      // no es incierto: no se consolida nada y no queda "Por verificar"
      expect(consolidar).not.toHaveBeenCalled();
      expect(r).toMatchObject({
        success: false,
        estadoVisible: "No",
        motivo: "ERROR_AUTENTICACION_ARCA",
        intentoId: INTENTO_ID,
        facturaElectronicaId: FE_ID,
      });
      expect(r.errores).toContain("Error de autenticación con ARCA");
      expect(r.errores).toContain("El certificado AFIP cargado no es válido");
      expect(r.errores).toContain("No se envió nada");
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      nadaSeBorro();
    });

    it("WSAA caído por timeout también es no envío; el mismo error en la etapa WSFE sigue siendo INCIERTO", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(
        new ArcaTransporteError("ARCA no respondió en 25 s (WSAA loginCms)", {
          code: "TIMEOUT",
          etapa: "WSAA",
          operacion: "WSAA loginCms",
        }),
      );
      const wsaa = await autorizarComprobante(1n, 1n, 1n);
      expect(wsaa).toMatchObject({ estadoVisible: "No", motivo: "ERROR_AUTENTICACION_ARCA" });
      expect(consolidar).not.toHaveBeenCalled();

      vi.mocked(liberarReservaConEvidencia).mockClear();
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(
        new ArcaTransporteError("ARCA no respondió en 25 s (FECAESolicitar)", {
          code: "TIMEOUT",
          etapa: "WSFE",
          operacion: "FECAESolicitar",
        }),
      );
      const wsfe = await autorizarComprobante(1n, 1n, 1n);
      expect(wsfe).toMatchObject({ estadoVisible: "Por verificar", motivo: "RESULTADO_INCIERTO" });
      expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
      expect(consolidar).toHaveBeenCalledTimes(1);
    });

    it("si no se puede liberar la reserva tras el fallo de WSAA, se conserva como INCIERTO", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(autorizarVoucher).mockRejectedValue(
        new ArcaTransporteError("login caído", { code: "AUTENTICACION", etapa: "WSAA", operacion: "WSAA loginCms" }),
      );
      vi.mocked(liberarReservaConEvidencia).mockRejectedValue(new LeasePerdidoError());

      try {
        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(consolidar).toHaveBeenCalledTimes(1);
        expect(consolidacion().resultado.tipo).toBe("INCIERTO");
        expect(r.estadoVisible).toBe("Por verificar");
      } finally {
        consoleError.mockRestore();
      }
    });

    it("FchProceso de ARCA se guarda como FechaAutorizacionArca interpretado en hora Argentina (sin corrimiento de día)", async () => {
      vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ FchProceso: "20261211233015" }));

      await autorizarComprobante(1n, 1n, 1n);

      const r = consolidacion().resultado;
      expect(r.tipo).toBe("AUTORIZADO");
      const fecha = (r as { fechaAutorizacionArca: Date | null }).fechaAutorizacionArca!;
      // 23:30:15 en Argentina = 02:30:15 UTC del día siguiente: el día que ve el operador no se mueve
      expect(fecha.toISOString()).toBe("2026-12-12T02:30:15.000Z");
      expect(
        new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(fecha),
      ).toBe("2026-12-11");
    });

    it("sin FchProceso (o con uno inválido) la fecha de autorización queda null, no se inventa", async () => {
      await autorizarComprobante(1n, 1n, 1n);
      expect((consolidacion().resultado as { fechaAutorizacionArca: unknown }).fechaAutorizacionArca).toBeNull();

      vi.mocked(consolidar).mockClear();
      vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza({ FchProceso: "basura" }));
      await autorizarComprobante(1n, 1n, 1n);
      expect((consolidacion().resultado as { fechaAutorizacionArca: unknown }).fechaAutorizacionArca).toBeNull();
    });

    it("respuesta tardía (se perdió el fence mientras ARCA contestaba): evidencia registrada, 'Por verificar', no se marca éxito ni se toma la foto", async () => {
      vi.mocked(consolidar).mockResolvedValue({
        tardia: true,
        intentoId: INTENTO_ID,
        tenantId: 1n,
        comprobanteId: 1n,
        eventoId: 800n,
      });

      const r = await autorizarComprobante(1n, 1n, 1n);

      // aunque ARCA haya devuelto un CAE, la FE no se consolidó: no es un éxito para el llamador
      expect(r).toMatchObject({
        success: false,
        estadoVisible: "Por verificar",
        motivo: "RESPUESTA_TARDIA",
        intentoId: INTENTO_ID,
        facturaElectronicaId: FE_ID,
      });
      expect(r.cae).toBeUndefined();
      expect(r.errores).toContain("se había perdido el turno");
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      // el lease se suelta (fenced, inocuo si ya era de otro) y nunca la reserva
      expect(liberarLease).toHaveBeenCalledTimes(1);
    });

    it("si la consolidación falla (base caída), no lanza: 'Por verificar' con la reserva intacta", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(consolidar).mockRejectedValue(new Error("base caída"));

      try {
        const r = await autorizarComprobante(1n, 1n, 1n);

        expect(r).toMatchObject({
          success: false,
          estadoVisible: "Por verificar",
          motivo: "ERROR_GUARDADO",
          intentoId: INTENTO_ID,
        });
        expect(r.errores).toContain("No se pudo guardar la respuesta de ARCA");
        expect(tomarFotoComprobante).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalled();
      } finally {
        consoleError.mockRestore();
      }
    });

    it("el mensaje de ARCA que no se entiende pasa por interpretarErrorArca", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValue(new Error("cms.cert.untrusted"));

      await autorizarComprobante(1n, 1n, 1n);

      const arca = await import("./arca.service");
      expect(arca.interpretarErrorArca).toHaveBeenCalledWith("cms.cert.untrusted");
    });
  });

  // =========================================================================
  describe("Garantías transversales", () => {
    it("un incierto nunca pide número nuevo: tras un timeout, el reintento sobre el mismo comprobante no consulta el último ni reserva", async () => {
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("timeout"));

      const primero = await autorizarComprobante(1n, 1n, 1n);
      expect(primero.estadoVisible).toBe("Por verificar");

      // lo que dejó la consolidación incierta
      conFe({ EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 5 });
      vi.mocked(prisma.intentoFacturaElectronica.findFirst).mockResolvedValue({
        Id: INTENTO_ID,
        EstadoIntento: "RESULTADO_INCIERTO",
        SerieFiscal: { LeaseExpiraEn: null },
      } as any);

      const segundo = await autorizarComprobante(1n, 1n, 1n);

      expect(segundo).toMatchObject({ success: false, estadoVisible: "Por verificar", intentoId: INTENTO_ID });
      expect(getUltimoComprobanteAutorizado).toHaveBeenCalledTimes(1);
      expect(reservarNumero).toHaveBeenCalledTimes(1);
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
    });

    it("dos comprobantes que autorizan a la vez: la serie los serializa y el segundo no pide número a ARCA", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockImplementation((async (args: any) => ({
        ...facturaB,
        Id: args.where.Id,
      })) as any);
      vi.mocked(adquirirLease)
        .mockResolvedValueOnce({ serieId: SERIE_ID, fence: FENCE })
        .mockRejectedValueOnce(new SerieOcupadaError());

      const [a, b] = await Promise.all([
        autorizarComprobante(1n, 1n, 1n),
        autorizarComprobante(2n, 1n, 1n),
      ]);

      expect(a.success).toBe(true);
      expect(b).toMatchObject({ success: false, motivo: "SERIE_OCUPADA" });
      expect(getUltimoComprobanteAutorizado).toHaveBeenCalledTimes(1);
      expect(vi.mocked(autorizarVoucher).mock.calls.map(([, v]) => v.CbteDesde)).toEqual([5]);
    });

    it("el resultado siempre trae estadoVisible y, cuando hubo intento, intentoId", async () => {
      const autorizado = await autorizarComprobante(1n, 1n, 1n);
      expect(autorizado).toMatchObject({ estadoVisible: "Sí", intentoId: INTENTO_ID });

      vi.mocked(autorizarVoucher).mockResolvedValue(arcaRechaza());
      const rechazado = await autorizarComprobante(1n, 1n, 1n);
      expect(rechazado).toMatchObject({ estadoVisible: "Rechazada", intentoId: INTENTO_ID });
    });

    it("jamás se llama a un delete de factura, de IVA ni de intento, en ninguno de los desenlaces", async () => {
      const desenlaces: Array<() => void> = [
        () => vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza()),
        () => vi.mocked(autorizarVoucher).mockResolvedValue(arcaRechaza()),
        () => vi.mocked(autorizarVoucher).mockRejectedValue(new Error("timeout")),
        () => vi.mocked(autorizarVoucher).mockRejectedValue(new ArcaPrevalidacionError("x")),
        () => vi.mocked(adquirirLease).mockRejectedValueOnce(new SerieOcupadaError()),
        () => vi.mocked(reservarNumero).mockRejectedValueOnce(new NumeroOcupadoError(5, "INTENTO_VIVO")),
      ];
      for (const preparar of desenlaces) {
        vi.mocked(autorizarVoucher).mockResolvedValue(arcaAutoriza());
        preparar();
        await autorizarComprobante(1n, 1n, 1n);
      }
      nadaSeBorro();
    });

    // BUG hallado en T01 (la recuperación leía `ResultGet.*` en PascalCase y el SDK devuelve
    // camelCase): la recuperación vieja ya no existe. La nueva (cliente WSFEv1 propio, matching
    // canónico de §9.2) es de T07. Lo que se garantiza acá es que, con una FE incierta, NO se
    // reemite ni se borra, que era lo que provocaba el doble pedido de CAE.
    it("BUG T01 resuelto: con la FE PENDIENTE de un número que ARCA ya autorizó no se reemite ni se borra la FE", async () => {
      conFe({ EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 4, DocTipo: 99, DocNro: "0" });
      vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(r.estadoVisible).toBe("Por verificar");
      nadaSeBorro();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-FISC-003 T07 — Recuperar autorización (§9.2 de la spec) desde el servicio.
// El detalle de Verificar, Resolver y del matching está en `recuperacion.test.ts` y
// `matchingArca.test.ts`; acá se cubren los escenarios que antes eran `it.todo` de T06.
// ---------------------------------------------------------------------------
describe("recuperarAutorizacion (SPEC-FISC-003 T07)", () => {
  /** El que reservó el número es el intento 500; el que recupera toma el lease con `recuperarIntentoId`. */
  const leaseDeRecuperacion = () => vi.mocked(adquirirLease).mock.calls[0];

  it("Recuperar consolida el CAE solo si todos los campos devueltos por FECompConsultar coinciden: caso igual", async () => {
    prepararRecuperacion(consultaEncontrada(resultGetIgual()));

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({
      success: true,
      accion: "CONSOLIDADO",
      estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
      estadoVisible: "Sí",
      cae: "75123456789012",
      caeFchVto: "20261210",
      cbteNumero: 5,
      intentoId: INTENTO_ID,
      facturaElectronicaId: FE_ID,
    });
    // lease con la reserva de ESTE intento, consolidación fenced con FchProceso de ARCA
    expect(leaseDeRecuperacion()[3]).toEqual({ recuperarIntentoId: INTENTO_ID });
    const owner = leaseDeRecuperacion()[2];
    const c = vi.mocked(consolidar).mock.calls[0][1];
    expect(c).toMatchObject({ serieId: SERIE_ID, owner, fence: FENCE, intentoId: INTENTO_ID });
    expect(c.resultado).toMatchObject({ tipo: "AUTORIZADO", cae: "75123456789012", caeFchVto: "20261210" });
    expect((c.resultado as { fechaAutorizacionArca: Date }).fechaAutorizacionArca.toISOString()).toBe(
      "2026-12-01T13:15:00.000Z",
    );
    expect(marcarInconsistente).not.toHaveBeenCalled();
    expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
    // nunca se emite ni se borra
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
    nadaSeBorro();
  });

  it.each<[string, Record<string, unknown>]>([
    ["rango CbteHasta distinto", { CbteHasta: 6 }],
    ["rango CbteDesde distinto", { CbteDesde: 4 }],
    ["importe total con un centavo de más", { ImpTotal: 1210.01 }],
    ["neto distinto", { ImpNeto: 999 }],
    ["IVA total distinto", { ImpIVA: 200 }],
    ["fecha del comprobante distinta", { CbteFch: "20261201" }],
    ["fecha de servicio informada que no enviamos", { FchServDesde: "20261101" }],
    ["receptor distinto", { DocTipo: 80, DocNro: 20123456786 }],
    ["moneda distinta", { MonId: "DOL" }],
    ["alícuota de IVA distinta", { Iva: { AlicIva: [{ Id: 4, BaseImp: 1000, Importe: 210 }] } }],
    ["importe de IVA distinto", { Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 209.99 }] } }],
    ["IVA con una alícuota de más", { Iva: { AlicIva: [{ Id: 5, BaseImp: 1000, Importe: 210 }, { Id: 4, BaseImp: 0, Importe: 0 }] } }],
    ["tributo que no enviamos", { Tributos: { Tributo: { Id: 99, BaseImp: 10, Alic: 3, Importe: 0.3 } } }],
    ["comprobante asociado que no enviamos", { CbtesAsoc: { CbteAsoc: { Tipo: 6, PtoVta: 1, Nro: 2 } } }],
  ])("campo devuelto distinto (%s): NO consolida, queda INCONSISTENTE y no se adopta ningún CAE", async (_n, cambio) => {
    prepararRecuperacion(consultaEncontrada(resultGetIgual(cambio)));

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({ success: false, accion: "INCONSISTENTE", estadoVisible: "Inconsistente" });
    expect(r.cae).toBeUndefined();
    expect(consolidar).not.toHaveBeenCalled();
    expect(marcarInconsistente).toHaveBeenCalledTimes(1);
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
    nadaSeBorro();
  });

  it("Recuperar con la respuesta real del cliente WSFEv1 (cruda, PascalCase, números como texto y un solo ítem) reconoce el comprobante y no reemite", async () => {
    // Así deja `soap` una respuesta: valores como texto y, con un solo ítem, un objeto en vez de un arreglo
    prepararRecuperacion(
      consultaEncontrada(
        resultGetIgual({
          Concepto: "1",
          DocTipo: "99",
          DocNro: "0",
          CbteDesde: "5",
          CbteHasta: "5",
          ImpTotal: "1210.00",
          ImpNeto: "1000.00",
          ImpIVA: "210.00",
          ImpTrib: "0.00",
          MonCotiz: "1.000000",
          Iva: { AlicIva: { Id: "5", BaseImp: "1000.00", Importe: "210.00" } },
          Observaciones: undefined,
        }),
      ),
    );

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({ success: true, accion: "CONSOLIDADO", estadoVisible: "Sí" });
    // no reemite: ni pide el último autorizado ni vuelve a solicitar un CAE
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(getUltimoComprobanteAutorizado).not.toHaveBeenCalled();
    expect(reservarNumero).not.toHaveBeenCalled();
    expect(consultarComprobanteCrudo).toHaveBeenCalledTimes(1);
    // consulta con la identidad congelada del intento (PV 1, tipo 6, número 5)
    expect(vi.mocked(consultarComprobanteCrudo).mock.calls[0].slice(1)).toEqual([1, 6, 5]);
    nadaSeBorro();
  });

  it("Recuperar con un comprobante distinto en ese número lo marca INCONSISTENTE y no adopta el CAE ajeno", async () => {
    prepararRecuperacion(
      consultaEncontrada(
        resultGetIgual({ DocTipo: 80, DocNro: 30712345678, ImpTotal: 9999, CodAutorizacion: "70000000000000" }),
      ),
    );

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({
      success: false,
      accion: "INCONSISTENTE",
      estadoObservado: "DISTINTO_EN_ARCA",
      estadoVisible: "Inconsistente",
      intentoId: INTENTO_ID,
    });
    expect(r.cae).toBeUndefined();
    expect(r.detalle?.diferencias).toEqual(expect.arrayContaining(["DocTipo", "DocNro", "ImpTotal"]));
    const owner = leaseDeRecuperacion()[2];
    expect(vi.mocked(marcarInconsistente).mock.calls[0][1]).toMatchObject({
      serieId: SERIE_ID,
      owner,
      fence: FENCE,
      intentoId: INTENTO_ID,
    });
    // la reserva queda: no se libera ni se consolida, y el CAE ajeno no aparece en ninguna escritura del servicio
    expect(consolidar).not.toHaveBeenCalled();
    expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
    expect(autorizarVoucher).not.toHaveBeenCalled();
    nadaSeBorro();
  });

  it("Recuperar con 'inexistente' mantiene RESULTADO_INCIERTO y la reserva, aunque el último autorizado sea menor que el número", async () => {
    prepararRecuperacion(consultaInexistente());
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4); // 4 < 5

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({
      success: false,
      accion: "SIGUE_INCIERTO",
      estadoObservado: "NO_FIGURA",
      estadoVisible: "Por verificar",
      ultimoAutorizado: 4,
    });
    expect(consolidar).not.toHaveBeenCalled();
    expect(marcarInconsistente).not.toHaveBeenCalled();
    // NO libera la reserva ni habilita reemitir un número nuevo
    expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(reservarNumero).not.toHaveBeenCalled();
    // sí suelta el lease, fenced (la reserva no se toca)
    expect(liberarLease).toHaveBeenCalledTimes(1);
    expect(vi.mocked(liberarLease).mock.calls[0][1]).toMatchObject({ serieId: SERIE_ID, fence: FENCE });
    nadaSeBorro();
  });

  it.each([
    ["timeout", new ArcaTransporteError("ARCA no respondió en 25 s (FECompConsultar)", { code: "TIMEOUT", etapa: "WSFE", operacion: "FECompConsultar" })],
    ["HTTP 503", new ArcaTransporteError("HTTP 503", { code: "HTTP", etapa: "WSFE", operacion: "FECompConsultar", httpStatus: 503 })],
    ["WSAA caído", new ArcaTransporteError("login caído", { code: "AUTENTICACION", etapa: "WSAA", operacion: "WSAA loginCms" })],
    ["error genérico", new Error("socket hang up")],
  ])("Recuperar con un error transitorio (%s) mantiene RESULTADO_INCIERTO y la reserva, sin pasar a INCONSISTENTE", async (_n, error) => {
    prepararRecuperacion(consultaInexistente());
    vi.mocked(consultarComprobanteCrudo).mockRejectedValue(error);

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({
      success: false,
      accion: "ERROR_CONSULTA",
      estadoObservado: "ERROR_CONSULTA",
      estadoVisible: "Por verificar",
    });
    expect(marcarInconsistente).not.toHaveBeenCalled();
    expect(consolidar).not.toHaveBeenCalled();
    expect(liberarReservaConEvidencia).not.toHaveBeenCalled();
    expect(autorizarVoucher).not.toHaveBeenCalled();
    // el lease se suelta aunque falle la consulta
    expect(liberarLease).toHaveBeenCalledTimes(1);
    nadaSeBorro();
  });

  it("un comprobante ya autorizado es idempotente: no consulta ARCA ni toma el lease", async () => {
    prepararRecuperacion(
      consultaEncontrada(resultGetIgual()),
      intentoIncierto({ EstadoIntento: "AUTORIZADO" }),
      feIncierta({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "75000000000001" }),
    );

    const r = await recuperarAutorizacion(1n, 1n, 9n);

    expect(r).toMatchObject({ success: true, accion: "YA_AUTORIZADO", estadoVisible: "Sí", cae: "75000000000001" });
    expect(adquirirLease).not.toHaveBeenCalled();
    expect(consultarComprobanteCrudo).not.toHaveBeenCalled();
  });
});
